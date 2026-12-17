#!/usr/bin/env bash
#
# Behaviour test for the edge container (infra/edge). Needs Docker and curl.
#
#   infra/edge/test.sh                  build foundry-edge:ci, then test it
#   IMAGE=my/edge:tag infra/edge/test.sh   test an image you already built
#
# It starts the edge with a stand-in gateway on 127.0.0.1:8000 in the SAME
# network namespace, which is exactly how the two containers sit in a
# Container Apps replica, then checks what the VM's nginx did that has to
# survive the move: the real visitor address reaching the gateway, the flood
# guard being per visitor, the body cap, and the config being valid.
#
# The "peer" nginx sees here is Docker's bridge, a private address, standing
# in for the Container Apps ingress. What this cannot prove is the ingress's
# real address range; that is spike 1 in docs/ops/container-apps-migration.md.
set -euo pipefail

cd "$(dirname "$0")"

IMAGE="${IMAGE:-}"
if [[ -z "$IMAGE" ]]; then
  IMAGE="foundry-edge:ci"
  docker build -t "$IMAGE" . >/dev/null
fi

SUFFIX="$$"
EDGE="foundry-edge-test-$SUFFIX"
UPSTREAM="foundry-edge-upstream-$SUFFIX"
WORK="$(mktemp -d)"
FAILED=0

say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
pass() { printf '    \033[0;32mPASS\033[0m %s\n' "$*"; }
fail() { printf '    \033[0;31mFAIL\033[0m %s\n' "$*"; FAILED=1; }
check() { # check "label" "actual" "expected"
  if [[ "$2" == "$3" ]]; then pass "$1"; else fail "$1 (got '$2', want '$3')"; fi
}

cleanup() {
  docker rm -f "$UPSTREAM" "$EDGE" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

# ─── The stand-in gateway ────────────────────────────────────────────────
# Echoes the headers the edge sent it, and reads the whole request body the
# way the real gateway does, so large uploads behave realistically.
cat > "$WORK/upstream.py" <<'PY'
import http.server


class Handler(http.server.BaseHTTPRequestHandler):
    def _respond(self):
        remaining = int(self.headers.get("Content-Length") or 0)
        total = remaining
        while remaining:
            remaining -= len(self.rfile.read(min(65536, remaining)))
        lines = [
            "x-real-ip=%s" % self.headers.get("X-Real-IP"),
            "xff=%s" % self.headers.get("X-Forwarded-For"),
            "proto=%s" % self.headers.get("X-Forwarded-Proto"),
            "host=%s" % self.headers.get("Host"),
            "read=%d" % total,
        ]
        body = "\n".join(lines).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    do_GET = do_POST = do_PUT = _respond

    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    # The default backlog is 5, which a few hundred requests at once overflow.
    request_queue_size = 512


Server(("127.0.0.1", 8000), Handler).serve_forever()
PY

say "Config is valid"
if docker run --rm --entrypoint nginx "$IMAGE" -t >/dev/null 2>"$WORK/nginx-t.log"; then
  pass "nginx -t"
else
  fail "nginx -t"; cat "$WORK/nginx-t.log"
fi

say "Start the edge with a stand-in gateway beside it"
docker run -d --name "$EDGE" -p 127.0.0.1::8080 "$IMAGE" >/dev/null
docker run -d --name "$UPSTREAM" --network "container:$EDGE" \
  -v "$WORK/upstream.py:/upstream.py:ro" python:3.12-alpine python /upstream.py >/dev/null
PORT="$(docker port "$EDGE" 8080/tcp | head -1 | sed 's/.*://')"
BASE="http://127.0.0.1:$PORT"

for _ in $(seq 1 60); do
  if curl -fs --max-time 2 "$BASE/health" >/dev/null 2>&1; then break; fi
  sleep 0.5
done
curl -fs --max-time 2 "$BASE/health" >/dev/null || { fail "edge never became ready"; docker logs "$EDGE"; exit 1; }
pass "edge is up on $BASE and reaches the gateway on 127.0.0.1:8000"

field() { sed -n "s/^$1=//p"; }

say "The gateway sees the real visitor, not the platform"
OUT="$(curl -s --max-time 10 -H 'CF-Connecting-IP: 203.0.113.7' "$BASE/x")"
check "X-Real-IP is the Cloudflare-reported visitor" "$(field x-real-ip <<<"$OUT")" "203.0.113.7"
check "X-Forwarded-For is exactly that address" "$(field xff <<<"$OUT")" "203.0.113.7"
check "X-Forwarded-Proto is https" "$(field proto <<<"$OUT")" "https"

OUT="$(curl -s --max-time 10 -H 'X-Forwarded-For: 1.2.3.4' -H 'CF-Connecting-IP: 203.0.113.8' "$BASE/x")"
check "a client-supplied X-Forwarded-For is replaced, not appended to" "$(field xff <<<"$OUT")" "203.0.113.8"

OUT="$(curl -s --max-time 10 -H 'Host: api.example.test' -H 'CF-Connecting-IP: 203.0.113.9' "$BASE/x")"
check "Host is passed through" "$(field host <<<"$OUT")" "api.example.test"

OUT="$(curl -s --max-time 10 "$BASE/x")"
PEER="$(field x-real-ip <<<"$OUT")"
if [[ "$PEER" =~ ^(10\.|127\.|172\.|192\.168\.|100\.) ]]; then
  pass "with no Cloudflare header the visitor is the (private) peer: $PEER"
else
  fail "with no Cloudflare header the visitor should be the private peer, got '$PEER'"
fi

say "Health probes reach the gateway and stay out of the log"
check "GET /health through the edge" "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/health")" "200"
LOG="$(docker logs "$EDGE" 2>&1)"
if grep -q '"GET /x' <<<"$LOG"; then pass "ordinary requests are logged"; else fail "ordinary requests are not in the log"; fi
# Access-log lines only: the error log may mention /health while the stand-in
# gateway is still starting.
if grep 'peer=' <<<"$LOG" | grep '/health' >/dev/null; then fail "/health is in the access log"; else pass "/health is not in the access log"; fi
if grep -q 'peer=.* cf=203.0.113.7' <<<"$LOG"; then pass "the log shows peer and Cloudflare-reported address"; else fail "log line lacks peer=/cf="; fi

say "Body cap"
head -c $((9 * 1024 * 1024)) /dev/zero > "$WORK/9mb.bin"
head -c $((11 * 1024 * 1024)) /dev/zero > "$WORK/11mb.bin"
CODE="$(curl -s -o "$WORK/out" -w '%{http_code}' --max-time 30 -H 'CF-Connecting-IP: 203.0.113.10' --data-binary @"$WORK/9mb.bin" "$BASE/upload")"
check "a 9 MB upload goes through" "$CODE" "200"
check "and the gateway read all of it" "$(field read < "$WORK/out")" "$((9 * 1024 * 1024))"
check "an 11 MB upload is refused with 413" \
  "$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 -H 'CF-Connecting-IP: 203.0.113.10' --data-binary @"$WORK/11mb.bin" "$BASE/upload")" "413"

say "Flood guard: 10 r/s sustained, burst 300, per visitor"
# curl exits non-zero if any one transfer fails; count what came back instead.
curl -s -o /dev/null -w '%{http_code}\n' --parallel --parallel-max 100 --max-time 60 \
  -H 'CF-Connecting-IP: 198.51.100.1' "$BASE/f?[1-400]" > "$WORK/codes" || true
printf '    answers: %s\n' "$(sort "$WORK/codes" | uniq -c | awk '{printf "%s x %s  ", $1, $2}')"
N200="$(grep -c '^200$' "$WORK/codes" || true)"
N429="$(grep -c '^429$' "$WORK/codes" || true)"
# Burst 300 plus the first request is 301 served on a fast machine; a slow one
# refills a few more tokens while the 400 go through, so assert the shape, not
# the exact count.
if (( N200 >= 250 )); then pass "burst absorbed: $N200 of 400 served"; else fail "expected the burst to be absorbed (about 300 served), got $N200"; fi
if (( N429 >= 20 )); then pass "excess refused with 429: $N429 of 400"; else fail "expected the excess to get 429, got $N429"; fi
if (( N200 + N429 >= 390 )); then pass "every request got an answer"; else fail "only $((N200 + N429)) of 400 got a 200 or 429"; fi
check "a different visitor is unaffected during the flood" \
  "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -H 'CF-Connecting-IP: 198.51.100.2' "$BASE/f")" "200"

echo
if (( FAILED )); then
  printf '\033[0;31mEdge test failed.\033[0m\n'
  exit 1
fi
printf '\033[0;32mEdge test passed.\033[0m\n'
