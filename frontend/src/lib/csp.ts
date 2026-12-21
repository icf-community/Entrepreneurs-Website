// ════════════════════════════════════════════════════════════════════
// Content-Security-Policy — built per request in the middleware (proxy.ts)
// with a fresh nonce. The policy is derived from the SAME env the app uses
// (Supabase, PostHog, Sentry) so it can never drift from what actually
// loads, and no origin is hardcoded. Turnstile is a fixed Cloudflare host.
//
// Modern browsers enforce `'nonce-…' 'strict-dynamic'` for scripts; the
// `https:` and `'unsafe-inline'` tokens are ignored by CSP3 browsers when
// strict-dynamic is present and serve only as a fallback for older ones.
// ════════════════════════════════════════════════════════════════════

import { THEME_SCRIPT_HASH } from "./theme";

function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

// Edge-runtime-safe nonce: Web Crypto + btoa (no Node Buffer).
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

// The routes served a nonce-FREE policy from next.config, and skipped by
// the middleware entirely. Kept in one exported list so the header rule
// and the matcher can never drift apart — a route in one but not the
// other either loses its CSP or keeps paying for an Auth round trip.
//
// Membership here is deliberately narrow. A page qualifies only if it
// (a) is reachable while signed out, (b) needs no session, and (c)
// renders NO user-supplied content — so the weaker script-src below has
// nothing to be exploited through. /login and /contact are deliberately
// NOT on this list even though they are public: they take user input and
// are the highest-value phishing/XSS targets in the app, so they keep the
// strict nonce policy and the middleware.
//
// "/" joined the list on 2026-09-08 (C2 Finding 6). It is the app's
// most-requested route and measured its slowest — 12.3 s p95 at 500 VUs,
// all of it render cost, none of it data. Its whole component tree
// (everything under components/landing and lib/landing) was checked against
// the three criteria above before adding it: no component reads a session or
// the database, and none renders a form or an input, so there is no path by
// which attacker-controlled bytes reach the HTML. (The scene reads the query
// string in client code only, as flags and numbers, never as a string into
// the DOM; staticRoutes.test.ts pins that to one file.) LandingFrame is the
// one client component holding state, and the WebGL scene is a lazily
// imported chunk that draws a canvas.
//
// This is the whole of what "static rendering" costs, and it is worth
// being explicit that the two are inseparable: a statically rendered page
// CANNOT carry a per-request nonce, and under `strict-dynamic` a script
// without a nonce is blocked even when it is our own bundle from 'self'
// (strict-dynamic drops host allowlists by design). So a route is either
// dynamic-with-strict-CSP or static-with-unsafe-inline. There is no third
// option short of hashing Next.js's per-build inline bootstrap, which
// changes every build. Anything rendering user content must therefore
// stay dynamic — which is why the listing pages are not here.
//
// "/ideaforge" joined on 2026-11-15. The page came in from main (PR #122) as a prerendered
// route that nobody had listed here, so the proxy gave it the nonce policy and strict-dynamic
// blocked Next's own bundle: it painted, and nothing on it ever ran. It meets the three
// criteria: it is public, it reads no session and no database, and it renders no user-supplied
// content (its words and its programme are constants in the page file; the application form is
// a Tally iframe, which runs on Tally's origin, and tally.so is already in frame-src).
// staticRoutes.test.ts scans its sources.
export const STATIC_CSP_ROUTES = ["/", "/privacy", "/terms", "/cookies", "/ai-notice", "/ideaforge"] as const;

const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

export function buildCsp(nonce: string): string {
  const supabaseOrigin = originOf(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const supabaseWs = supabaseOrigin ? supabaseOrigin.replace(/^https:/, "wss:") : null;

  const posthogOrigin = originOf(process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com");
  // PostHog serves its JS bundle/array from a sibling "-assets" host.
  const posthogAssets = posthogOrigin ? posthogOrigin.replace(".i.posthog.com", "-assets.i.posthog.com") : null;

  const sentryOrigin = originOf(process.env.NEXT_PUBLIC_SENTRY_DSN);

  // The IdeaForge application form (/ideaforge) is a Tally embed. frame-src
  // only: the iframe runs on Tally's origin, so nothing here lets Tally run
  // script in our pages.
  const tally = "https://tally.so";

  // Community post images. Served straight from Azure Blob over a
  // short-expiry SAS, so the browser fetches them from the storage account
  // host rather than from us. Derived from the same env the URL signer
  // uses — a literal here would drift the moment the account is renamed.
  //
  // Built by hand rather than through originOf(): AZURE_STORAGE_ACCOUNT is
  // an account name, not a URL. This module runs in the edge runtime, so it
  // cannot import lib/storage/blobRead.ts (server-only, pulls in the SDK).
  const azureAccount = process.env.AZURE_STORAGE_ACCOUNT;
  const blobOrigin = azureAccount ? `https://${azureAccount}.blob.core.windows.net` : null;

  // The upload gateway belongs in connect-src, not img-src: the browser
  // POSTs image bytes to it and never renders anything from it.
  const gatewayOrigin = originOf(process.env.UPLOAD_GATEWAY_URL);

  const connectSrc = [
    "'self'", supabaseOrigin, supabaseWs, posthogOrigin, posthogAssets, sentryOrigin, TURNSTILE_ORIGIN, gatewayOrigin,
  ].filter(Boolean);
  const imgSrc = ["'self'", "data:", "blob:", supabaseOrigin, blobOrigin].filter(Boolean);

  const isDev = process.env.NODE_ENV === "development";
  // React uses eval() in development for richer error stacks; not needed in prod.
  const devEval = isDev ? " 'unsafe-eval'" : "";

  // strict-dynamic is PRODUCTION ONLY, and dropping it in development is a
  // deliberate, narrow concession rather than a loosening of the real policy.
  //
  // In production Next renders the bootstrap script itself, stamps it with the
  // nonce above, and strict-dynamic then extends that trust to every chunk it
  // loads. That chain is what makes the policy strong, and it is untouched.
  //
  // In development Turbopack injects its own HMR and chunk scripts through the
  // dev runtime rather than through Next's SSR, so they never receive a nonce.
  // Under strict-dynamic the host allowlist is disabled by design, so 'self'
  // cannot cover them either and the browser blocks them — every page load in
  // dev produced console errors like:
  //
  //   Loading the script '…/_next/static/chunks/src_app_members_loading_tsx…'
  //   violates the following Content Security Policy directive: script-src …
  //
  // Those were noise, not a real finding: the same pages are clean in a
  // production build. But constant false errors in the dev console are how a
  // genuine CSP violation goes unnoticed, which is the actual cost.
  //
  // Without strict-dynamic, 'self' becomes effective again and same-origin dev
  // chunks load. The nonce is still emitted, so the production path stays
  // exercised locally; what dev no longer catches on its own is a chunk that
  // fails ONLY under strict-dynamic. csp.test.ts pins that production keeps
  // strict-dynamic so this can't silently leak out of development.
  const strictDynamic = isDev ? "" : " 'strict-dynamic'";

  const directives = [
    `default-src 'self'`,
    // The theme script (lib/theme.ts) runs inline in <head> before the first paint, on routes whose HTML may be prerendered, so it cannot carry
    // the nonce: it is allowed by its hash instead. A hash, like a nonce, survives strict-dynamic, and allows those exact bytes and nothing else.
    `script-src 'self' 'nonce-${nonce}' '${THEME_SCRIPT_HASH}'${strictDynamic} https: 'unsafe-inline'${devEval}`,
    // style-src has no nonce plumbing (Tailwind's inline `style=` usage is
    // app-wide and would all need it), so unlike script-src's unsafe-inline
    // above, this one isn't neutralized by strict-dynamic — it's a real
    // allowance. Accepted because nothing renders unsanitized HTML into
    // style anywhere in the app: no dangerouslySetInnerHTML touches styles,
    // no markdown renderer exists, and PostBody renders community post text
    // as text, never interpreted HTML.
    `style-src 'self' 'unsafe-inline'`,
    `img-src ${imgSrc.join(" ")}`,
    `font-src 'self' data:`,
    `connect-src ${connectSrc.join(" ")}`,
    `frame-src ${TURNSTILE_ORIGIN} ${tally}`,
    `worker-src 'self' blob:`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    `upgrade-insecure-requests`,
  ];

  return directives.join("; ");
}

/**
 * Nonce-free CSP for STATIC_CSP_ROUTES.
 *
 * A per-request nonce is, by construction, per-request — which is what
 * forces those pages to be dynamically rendered and to pay for a
 * middleware invocation (and, before this, a Supabase Auth round trip)
 * on every anonymous hit. During a traffic spike, anonymous hits to
 * content pages are most of the traffic.
 *
 * The trade, stated plainly: `script-src` here is
 * `'self' 'unsafe-inline'` instead of `'nonce-…' 'strict-dynamic'`,
 * because Next.js emits inline bootstrap scripts that would otherwise be
 * blocked. That IS a weaker policy — an HTML injection on one of these
 * pages would execute. It is acceptable only because these pages render
 * no user-supplied content of any kind: they are static prose with no
 * form, no query-parameter echo, and no database read. The moment one of
 * them gains any of those, it must come off STATIC_CSP_ROUTES.
 *
 * Turnstile is the one outside script allowed. An in-app link keeps the
 * document, and with it this policy, so a visitor who starts on "/" is
 * still under it on /login and every other form with a captcha. It was
 * missing until 2026-12-17: the captcha worked on a direct visit to
 * /login and was blocked for everyone who clicked through. With
 * 'unsafe-inline' already here, it gives an injection nothing new.
 *
 * Every other directive is identical to the strict policy, so the
 * framing, connect-src allow-list and frame-ancestors protections are
 * unchanged.
 */
export function buildStaticCsp(): string {
  return buildCsp("__static__")
    .split("; ")
    .map((directive) =>
      directive.startsWith("script-src ")
        ? `script-src 'self' 'unsafe-inline' ${TURNSTILE_ORIGIN}${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`
        : directive,
    )
    .join("; ");
}
