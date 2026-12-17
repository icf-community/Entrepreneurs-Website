#!/usr/bin/env python3
"""Smoke test for a running gateway (the Container App or the VM), from outside.

    UPLOAD_TICKET_SECRET=... SERVICE_TOKEN=... \\
      python3 infra/azure/smoke-gateway.py https://api-next.imperialentrepreneurs.com

It checks what a member's upload depends on, end to end: the service is up, it
refuses an unticketed upload, it answers CORS for the site's origin, it accepts
a ticket signed with the shared secret and writes the image through the
gateway's own Azure identity, it refuses a replay of the same ticket (the
create-only write), and it can delete what it wrote (the service token).

The test image goes to the post-images container, which expires blobs after 30
days, and is deleted again here when SERVICE_TOKEN is given. Nothing else is
touched. The secrets are read from the environment, never from arguments.

Standard library only. Exits 0 when every check passes.
"""
import base64
import hashlib
import hmac
import json
import os
import struct
import sys
import time
import urllib.error
import urllib.request
import uuid
import zlib

ORIGIN = os.environ.get("SMOKE_ORIGIN", "https://www.imperialentrepreneurs.com")
AUDIENCE, ISSUER = "foundry-gateway-upload", "foundry-web"   # server/app/auth.py

failed = 0


def check(label, ok, detail=""):
    global failed
    if not ok:
        failed += 1
    print("    %s %s%s" % ("PASS" if ok else "FAIL", label, "" if ok else "  (%s)" % detail))


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=")


def ticket(secret, key):
    """An HS256 upload ticket, as the web app's issue_upload_ticket mints it."""
    now = int(time.time())
    claims = {
        "sub": "00000000-0000-0000-0000-000000000000",
        "purpose": "post_image",
        "key": key,
        "max_bytes": 8 * 1024 * 1024,
        "aud": AUDIENCE,
        "iss": ISSUER,
        "iat": now,
        "exp": now + 120,
    }
    head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    body = b64(json.dumps(claims, separators=(",", ":")).encode())
    sig = b64(hmac.new(secret.encode(), head + b"." + body, hashlib.sha256).digest())
    return (head + b"." + body + b"." + sig).decode()


def png(size=32):
    """A small valid PNG (the gateway rejects anything under 16 px)."""
    def chunk(kind, data):
        raw = kind + data
        return struct.pack(">I", len(data)) + raw + struct.pack(">I", zlib.crc32(raw) & 0xFFFFFFFF)
    rows = b"".join(
        b"\x00" + b"".join(bytes((x * 8 % 256, y * 8 % 256, 128)) for x in range(size))
        for y in range(size)
    )
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def call(method, url, headers=None, body=None):
    """(status, headers, body) for any response, error statuses included."""
    req = urllib.request.Request(url, data=body, method=method, headers=dict(headers or {}, **{"User-Agent": "foundry-smoke/1"}))
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()
    except (urllib.error.URLError, OSError) as e:      # DNS, refused, timed out, TLS
        return 0, {}, str(getattr(e, "reason", e)).encode()


def multipart(filename, content):
    boundary = uuid.uuid4().hex
    body = (("--%s\r\nContent-Disposition: form-data; name=\"file\"; filename=\"%s\"\r\nContent-Type: image/png\r\n\r\n"
             % (boundary, filename)).encode() + content + ("\r\n--%s--\r\n" % boundary).encode())
    return {"Content-Type": "multipart/form-data; boundary=" + boundary}, body


def main():
    # https only, except loopback (a gateway you are running on this machine).
    if len(sys.argv) != 2 or not sys.argv[1].startswith(("https://", "http://127.0.0.1", "http://localhost")):
        sys.exit("usage: UPLOAD_TICKET_SECRET=... [SERVICE_TOKEN=...] smoke-gateway.py https://<gateway host>")
    base = sys.argv[1].rstrip("/")
    secret = os.environ.get("UPLOAD_TICKET_SECRET")
    service_token = os.environ.get("SERVICE_TOKEN")
    if not secret:
        sys.exit("UPLOAD_TICKET_SECRET is not set (the gateway's, which must equal the web app's).")

    print("\n==> %s" % base)
    status, _, body = call("GET", base + "/health")
    check("GET /health", status == 200 and b'"ok"' in body, "got %s %r" % (status, body[:80]))
    if status == 0:
        sys.exit("\nCould not reach %s: %s" % (base, body.decode(errors="replace")))

    status, _, _ = call("POST", base + "/v1/images")
    check("an upload with no ticket is refused", status in (401, 422), "got %s" % status)

    status, headers, _ = call("OPTIONS", base + "/v1/images", {
        "Origin": ORIGIN, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization"})
    check("CORS allows %s" % ORIGIN, headers.get("Access-Control-Allow-Origin") == ORIGIN,
          "got %s, allow-origin %r" % (status, headers.get("Access-Control-Allow-Origin")))

    key = "%s.webp" % uuid.uuid4()
    headers, body = multipart("smoke.png", png())
    headers["Authorization"] = "Bearer " + ticket(secret, key)
    status, _, out = call("POST", base + "/v1/images", headers, body)
    uploaded = status == 200 and json.loads(out or b"{}").get("key") == key
    check("a ticketed upload is written to storage", uploaded, "got %s %r" % (status, out[:120]))

    if uploaded:
        status, _, _ = call("POST", base + "/v1/images", headers, body)
        check("the same ticket cannot be used twice (create-only write)", status == 409, "got %s" % status)

    if not service_token:
        print("    SKIP deleting the test image (SERVICE_TOKEN not set; it expires in 30 days)")
    elif uploaded:
        status, _, out = call("POST", base + "/v1/blobs/delete", {
            "Authorization": "Bearer " + service_token, "Content-Type": "application/json"},
            json.dumps({"items": [{"container": os.environ.get("SMOKE_CONTAINER", "post-images"), "key": key}]}).encode())
        check("the service token can delete it again", status == 200 and json.loads(out or b"{}").get("deleted") == 1,
              "got %s %r" % (status, out[:120]))

    print("\n%s" % ("Smoke test FAILED." if failed else "Smoke test passed."))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
