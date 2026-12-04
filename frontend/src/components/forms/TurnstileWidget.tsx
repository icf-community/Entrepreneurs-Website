"use client";

import { useEffect, useRef, useState } from "react";
import * as Sentry from "@sentry/nextjs";
import { Button } from "@/components/ui/Button";
import { FieldError } from "@/components/forms/Field";
import { TURNSTILE_SITE_KEY as SITE_KEY } from "@/lib/turnstileConfig";
import { loadTurnstile, TurnstileLoadError, type TurnstileApi } from "@/lib/turnstileLoader";

// Cloudflare Turnstile widget. Renders nothing unless
// NEXT_PUBLIC_TURNSTILE_SITE_KEY is set, so the forms work unchanged in
// local dev. When configured, it loads the Turnstile script, renders the
// challenge, and calls onToken with the solved token (or "" on
// error/expiry so the parent can require a fresh solve).
//
// It never fails silently. Before, a blocked script, a rotated or wrong site
// key, or a browser that cannot run the check all left an empty box and a
// form that said "complete the challenge below" with nothing below it. Now:
//   * a failure shows what happened and a "Try again" button;
//   * a check that is slow to finish says so, and offers the same button;
//   * a check that needs a tick scrolls itself into view and says so;
//   * every failure is reported to Sentry, so a broken key reaches the team
//     before a member has to tell them.

type Status = "loading" | "verifying" | "ready" | "interactive" | "error";

// How long to wait for a token before saying that it is taking a while.
const SLOW_AFTER_MS = 8_000;

const LOAD_FAILED =
  "The security check couldn't load. Check your connection, or turn off any content blocker for this site, then try again.";
const LOAD_TIMED_OUT = "The security check is taking too long to load. Check your connection, then try again.";
const UNSUPPORTED = "This browser can't run the security check. Try a different browser.";
const widgetFailed = (code?: string) =>
  `The security check hit a problem${code ? ` (code ${code})` : ""}. Try again, and contact us if it keeps happening.`;

export function TurnstileWidget({ onToken }: { onToken: (token: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onToken);
  const [status, setStatus] = useState<Status>("loading");
  const [errorText, setErrorText] = useState("");
  const [slow, setSlow] = useState(false);
  // Bumped by "Try again": re-runs the effect below against a clean container.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    cb.current = onToken;
  }, [onToken]);

  useEffect(() => {
    // Copied to a local so the check below still holds inside the callbacks.
    const siteKey = SITE_KEY;
    if (!siteKey) return;

    let cancelled = false;
    let api: TurnstileApi | undefined;
    let widgetId: string | undefined;
    let reported = false;

    const fail = (message: string, reason: string, code?: string) => {
      cb.current("");
      setSlow(false);
      setErrorText(message);
      setStatus("error");
      if (reported) return;
      reported = true;
      Sentry.captureMessage(`Turnstile ${reason}`, { level: "warning", tags: { area: "turnstile", reason }, extra: { code } });
    };

    loadTurnstile().then(
      (loaded) => {
        const host = ref.current;
        if (cancelled || !host) return;
        api = loaded;
        try {
          widgetId = loaded.render(host, {
            sitekey: siteKey,
            // the app is dark-only: without this the widget follows the visitor's system theme and lands as a white slab on the night
            theme: "dark",
            callback: (token) => {
              cb.current(token);
              setSlow(false);
              setStatus("ready");
            },
            "error-callback": (code) => fail(widgetFailed(code), "widget-error", code),
            "expired-callback": () => {
              cb.current("");
              setSlow(false);
              setStatus("verifying");
            },
            "timeout-callback": () => {
              cb.current("");
              setStatus("verifying");
            },
            // The check needs the visitor to tick a box. It is usually below the fold, so bring it to them.
            "before-interactive-callback": () => {
              setStatus("interactive");
              const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
              ref.current?.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
            },
            "after-interactive-callback": () => setStatus("verifying"),
            "unsupported-callback": () => fail(UNSUPPORTED, "unsupported"),
          });
          // Only out of "loading": a callback may already have moved it on.
          setStatus((now) => (now === "loading" ? "verifying" : now));
        } catch (err) {
          // Turnstile throws on a malformed site key: no widget, no callback, nothing on screen.
          fail(widgetFailed(), "render-threw", err instanceof Error ? err.message : undefined);
        }
      },
      (err: unknown) => {
        if (cancelled) return;
        const reason = err instanceof TurnstileLoadError ? err.reason : "script-error";
        fail(reason === "timeout" ? LOAD_TIMED_OUT : LOAD_FAILED, `load-${reason}`);
      },
    );

    return () => {
      cancelled = true;
      if (api && widgetId !== undefined) {
        try {
          api.remove(widgetId);
        } catch {
          // the container may already be gone with its form
        }
      }
    };
  }, [attempt]);

  const waiting = status === "loading" || status === "verifying";
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, attempt]);

  const retry = () => {
    cb.current("");
    setErrorText("");
    setSlow(false);
    setStatus("loading");
    setAttempt((n) => n + 1);
  };

  if (!SITE_KEY) return null;

  const failed = status === "error";
  return (
    <div className="grid max-w-full gap-2" data-turnstile="" data-turnstile-status={status}>
      {/* Space is held while it loads so the form does not jump when the box appears. */}
      <div ref={ref} className={failed ? "hidden" : "my-1 min-h-[65px]"} />
      {status === "interactive" && (
        <p role="status" className="text-small text-text-secondary">
          Tick the box above to continue.
        </p>
      )}
      {waiting && slow && (
        <p role="status" className="text-small text-text-muted">
          Still checking. If this doesn&apos;t finish, check your connection or turn off any content blocker for this site.
        </p>
      )}
      {failed && <FieldError>{errorText}</FieldError>}
      {(failed || (waiting && slow)) && (
        <div>
          <Button type="button" variant="ghost" size="sm" onClick={retry}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}
