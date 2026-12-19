import { test, expect } from "@playwright/test";
import { TURNSTILE_SCRIPT_SRC } from "../src/lib/turnstileLoader";

// ─── Public routes: render without auth (the "endpoints are alive" proof) ──
const PUBLIC_ROUTES = ["/", "/login", "/contact", "/waitlist", "/privacy", "/terms"];

for (const path of PUBLIC_ROUTES) {
  test(`public route ${path} renders a 2xx/3xx page`, async ({ page }) => {
    const res = await page.goto(path, { waitUntil: "domcontentloaded" });
    expect(res, `no response for ${path}`).not.toBeNull();
    expect(res!.status(), `status for ${path}`).toBeLessThan(400);
    await expect(page.locator("body")).toBeVisible();
  });
}

test("login page exposes an auth entry point", async ({ page }) => {
  await page.goto("/login");
  // Don't over-couple to copy: any interactive control (role buttons, Google,
  // email field) proves the auth UI mounted.
  await expect(page.locator("button, input").first()).toBeVisible();
});

test("contact form renders its inputs when logged out", async ({ page }) => {
  await page.goto("/contact");
  await expect(page.locator("#email")).toBeVisible();
  await expect(page.locator("#subject")).toBeVisible();
  await expect(page.locator("#message")).toBeVisible();
});

test("public contact form submits anonymously and confirms success", async ({ page, browserName }) => {
  // gap 27: the contact form's post-submit confirmation also hit WebKit's
  // auto-HTTPS-upgrade — same category as auth.spec.ts's auth/confirm
  // case. See e2e/hstsStripProxy.ts.
  test.skip(browserName === "webkit", "known gap: see hstsStripProxy.ts");

  // Turnstile is unconfigured in CI, so the anonymous path submits straight
  // through to the server action, which enqueues to outbound_email via the
  // service client — a real write, all on the ephemeral stack.
  await page.goto("/contact");
  await page.locator("#email").fill("e2e-visitor@example.com");
  await page.locator("#subject").fill("E2E hello");
  await page.locator("#message").fill("Automated contact submission from the E2E suite.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText(/we[’']ve received your message/i)).toBeVisible();
});

test("the home page's Join button leads to the waiting list, which takes a join", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "known gap: see hstsStripProxy.ts");

  // Started from "/" and clicked through, as a visitor arrives: an in-app link
  // keeps the home page's (static) security policy, so a direct visit alone
  // would not prove the form works for them.
  await page.goto("/");
  await page.getByRole("link", { name: "Join the waiting list" }).first().click();
  await expect(page).toHaveURL(/\/waitlist$/);

  // A unique address per run: a repeat would also succeed (it keeps its
  // place), but a fresh one proves a real row was written.
  const email = `e2e-waitlist-${Date.now()}@imperial.ac.uk`;
  await page.locator("#firstName").fill("E2E");
  await page.locator("#surname").fill("Visitor");
  await page.locator("#email").fill(email);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Join the waiting list" }).click();

  await expect(page.getByRole("heading", { name: /you[’']re on the list, e2e/i })).toBeVisible();
  await expect(page.getByText(/^No\. \d+/)).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
});

test("the waiting list refuses a non-Imperial email beside the field", async ({ page }) => {
  await page.goto("/waitlist");
  await page.locator("#firstName").fill("E2E");
  await page.locator("#surname").fill("Visitor");
  await page.locator("#email").fill("someone@example.com");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Join the waiting list" }).click();
  await expect(page.getByText("Use your @imperial.ac.uk or @ic.ac.uk email.")).toBeVisible();
  await expect(page.locator("#email")).toBeFocused();
});

// ─── CSP: both policies are served, and the app hydrates clean under each ──
// This is the pre-deploy gate for enforce-mode CSP: if a directive were too
// strict, Next's inline hydration scripts would be refused and we'd see a
// "Content Security Policy" console violation here before it ever ships.
//
// There are TWO policies, and which one a route gets is a security decision,
// so both are asserted rather than whichever one happens to be easier to
// satisfy. lib/csp.ts's STATIC_CSP_ROUTES get the nonce-free policy so they
// can be statically rendered; everything else keeps 'nonce-…'
// 'strict-dynamic'. The pairing is not cosmetic — a static page cannot carry
// a per-request nonce, and under strict-dynamic a script without one is
// blocked even when it is our own bundle. So a route is either
// dynamic-with-strict-CSP or static-with-unsafe-inline, and the test that
// only checked "/" was silently checking the weaker half after "/" moved.
function watchForCspViolations(page: import("@playwright/test").Page): string[] {
  const violations: string[] = [];
  const isCspViolation = (text: string) =>
    /content security policy|refused to (execute|load|connect|apply|create)/i.test(text);
  page.on("console", (msg) => {
    if (msg.type() === "error" && isCspViolation(msg.text())) violations.push(msg.text());
  });
  page.on("pageerror", (err) => {
    if (isCspViolation(err.message)) violations.push(err.message);
  });
  return violations;
}

test("home page carries the static CSP and hydrates with zero violations", async ({ page }) => {
  // "/" is the app's single heaviest route by measurement (C2 Finding 6:
  // 12.3s p95, all render cost — Hero/WhoWeAre/Community/Opportunities/
  // Events/Apply/Footer all in one tree) and the only page.goto in this
  // file that flaked on the default 30s budget under CI runner
  // contention — confirmed by rerunning with zero code changes and
  // getting a clean pass. /login uses the identical `networkidle` wait
  // and has never flaked, so the fix is this route's own timeout
  // headroom, not the wait strategy.
  test.setTimeout(60_000);

  const violations = watchForCspViolations(page);

  const res = await page.goto("/", { waitUntil: "networkidle" });
  const csp = res?.headers()["content-security-policy"];
  expect(csp, "CSP header present").toBeTruthy();
  // "/" is on STATIC_CSP_ROUTES, so it is prerendered and has no nonce.
  expect(csp!, "static route carries no nonce").not.toMatch(/'nonce-/);
  expect(csp!, "static route falls back to unsafe-inline").toContain("'unsafe-inline'");
  // Every non-script protection must be identical to the strict policy —
  // that is the whole basis on which the weaker script-src was accepted.
  expect(csp!).toContain("object-src 'none'");
  expect(csp!).toContain("base-uri 'self'");
  expect(csp!).toContain("form-action 'self'");
  expect(csp!).toContain("frame-ancestors 'none'");

  expect(violations, `CSP violations on /: ${violations.join(" | ")}`).toEqual([]);
});

test("the captcha's script still loads after clicking Sign in on the home page", async ({ page }) => {
  // An in-app link keeps the document, so on /login the home page's static CSP is still the one in
  // force. It left out Cloudflare's host: the captcha loaded on a direct visit to /login and was
  // blocked for everyone who clicked through. This build has no site key and so no widget, so the
  // test adds the script tag the widget would.
  test.setTimeout(60_000); // "/" is slow under contention: see the test above.
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: "" }),
  );

  // networkidle, so the click lands after hydration. Before it, the link is a plain one that loads
  // /login afresh under its own policy, and this would pass without testing anything.
  await page.goto("/", { waitUntil: "networkidle" });
  await page.evaluate(() => document.documentElement.setAttribute("data-started-at-home", ""));
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.waitForURL("**/login");
  await expect(page.locator("html[data-started-at-home]"), "still the home page's document").toHaveCount(1);

  const loaded = await page.evaluate(
    (src) =>
      new Promise<boolean>((resolve) => {
        const script = document.createElement("script");
        script.src = src;
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.head.appendChild(script);
      }),
    TURNSTILE_SCRIPT_SRC,
  );
  expect(loaded, "the home page's CSP lets the captcha's script run on /login").toBe(true);
});

test("the IdeaForge page carries the static CSP, hydrates with zero violations and may frame Tally", async ({ page }) => {
  // /ideaforge is prerendered, so like "/" it has to be on STATIC_CSP_ROUTES: under the nonce policy
  // its own bundle is blocked and nothing on the page runs. It is also the one page that embeds a
  // third party, so this pins tally.so in frame-src on the policy the page is actually served.
  const violations = watchForCspViolations(page);

  const res = await page.goto("/ideaforge", { waitUntil: "networkidle" });
  const csp = res?.headers()["content-security-policy"];
  expect(csp, "CSP header present").toBeTruthy();
  expect(csp!, "static route carries no nonce").not.toMatch(/'nonce-/);
  expect(csp!, "static route falls back to unsafe-inline").toContain("'unsafe-inline'");
  expect(csp!, "the Tally form may be framed").toMatch(/frame-src [^;]*https:\/\/tally\.so/);

  expect(violations, `CSP violations on /ideaforge: ${violations.join(" | ")}`).toEqual([]);
});

test("a dynamic public route carries a nonce-based CSP and hydrates clean", async ({ page }) => {
  const violations = watchForCspViolations(page);

  // /login is deliberately NOT on STATIC_CSP_ROUTES: it takes user input and
  // is the highest-value phishing target in the app, so it keeps the strict
  // policy. That makes it the right route to prove the nonce path still works.
  const res = await page.goto("/login", { waitUntil: "networkidle" });
  const csp = res?.headers()["content-security-policy"];
  expect(csp, "CSP header present").toBeTruthy();
  expect(csp!, "CSP carries a per-request nonce").toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
  expect(csp!).toContain("'strict-dynamic'");

  expect(violations, `CSP violations on /login: ${violations.join(" | ")}`).toEqual([]);
});

// ─── Access control: gated routes bounce logged-out visitors to /login ─────
const GATED_ROUTES = [
  "/members",
  "/opportunities",
  "/events",
  "/vcs",
  "/my-submissions",
  "/my-bookmarks",
  "/settings",
];

for (const path of GATED_ROUTES) {
  test(`gated route ${path} redirects to /login when logged out`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  });
}

// /admin is deliberately different: the admin layout calls notFound() for
// non-admins, so its very existence is hidden behind a 404 rather than a
// login redirect. Assert that, and that no admin content leaks.
test("/admin is hidden behind a 404 when logged out (no content leak)", async ({ page }) => {
  const res = await page.goto("/admin");
  expect(res?.status()).toBe(404);
  await expect(page.getByText("Foundry control panel")).toHaveCount(0);
});
