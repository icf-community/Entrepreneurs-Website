import { test, expect, type Page } from "@playwright/test";

// ═══════════════════════════════════════════════════════
// Foundry · Turnstile (captcha) widget E2E, logged out
//
// What a visitor met before: a form that said "complete the verification
// challenge below" with nothing visible below it. The check sat under the
// whole card (off the screen on a laptop or phone), a refused attempt reset it
// and restarted its challenge, and a script that failed to load, or a site key
// Cloudflare rejected, left an empty box with no message.
//
// Cloudflare's script is replaced by a fake that a test can steer into each
// state, so nothing here depends on Cloudflare being reachable. The sign-in
// request is mocked at the network boundary, as in auth.spec.ts, so no email is
// ever sent.
//
// Needs a build made with NEXT_PUBLIC_TURNSTILE_SITE_KEY set (Cloudflare's
// public test key, 1x00000000000000000000AA, is fine). On a build without one
// the widget does not exist and every test here skips itself, which is the
// state of the default E2E build.
// ═══════════════════════════════════════════════════════

const NEEDS_KEY = "this build has no NEXT_PUBLIC_TURNSTILE_SITE_KEY, so there is no widget to test";

type Mode = "success" | "interactive" | "error" | "throw";

declare global {
  interface Window {
    __tsMode?: Mode;
    __tsRenders?: number;
  }
}

// A stand-in for https://challenges.cloudflare.com/turnstile/v0/api.js. Each
// render() makes a visible 300x65 box and, by mode, solves, asks for a tick,
// reports an error, or throws (what Turnstile does with a malformed site key).
// Every render issues token "fake-token-<n>", so a test can tell a re-used
// token from a freshly solved one.
const FAKE_TURNSTILE = `
(function () {
  var n = 0;
  window.__tsRenders = 0;
  window.turnstile = {
    render: function (el, o) {
      var mode = window.__tsMode || "success";
      if (mode === "throw") throw new Error('Invalid input for parameter "sitekey"');
      var id = "w" + (++n);
      window.__tsRenders = n;
      var token = "fake-token-" + n;
      var box = document.createElement("div");
      box.setAttribute("data-fake-turnstile", id);
      box.style.cssText = "width:300px;height:65px;border:1px solid #888;display:flex;align-items:center;justify-content:center;color:#fff;font:14px sans-serif";
      el.appendChild(box);
      if (mode === "interactive") {
        box.innerHTML = '<label><input type="checkbox"> Verify you are human</label>';
        box.querySelector("input").addEventListener("change", function () {
          o["after-interactive-callback"]();
          box.textContent = "Success!";
          o.callback(token);
        });
        setTimeout(function () { o["before-interactive-callback"](); }, 30);
      } else if (mode === "error") {
        box.textContent = "Error";
        setTimeout(function () { o["error-callback"]("110200"); }, 30);
      } else {
        box.textContent = "Verifying...";
        setTimeout(function () { box.textContent = "Success!"; o.callback(token); }, 120);
      }
      return id;
    },
    reset: function () {},
    remove: function (id) {
      var box = document.querySelector('[data-fake-turnstile="' + id + '"]');
      if (box) box.remove();
    },
  };
})();
`;

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js**";

async function stubTurnstile(page: Page, mode: Mode = "success") {
  await page.addInitScript((m) => {
    window.__tsMode = m;
  }, mode);
  await page.route(SCRIPT_URL, (route) =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: FAKE_TURNSTILE }),
  );
}

// The sign-in request, answered with an empty success. Resolves the bodies
// that reached it, so a test can read the captcha token that went with each.
async function captureOtp(page: Page) {
  const bodies: Array<{ gotrue_meta_security?: { captcha_token?: string } }> = [];
  await page.route("**/auth/v1/otp**", async (route) => {
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "*",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    bodies.push(JSON.parse(route.request().postData() ?? "{}"));
    await route.fulfill({
      status: 200,
      headers: { ...cors, "content-type": "application/json" },
      body: "{}",
    });
  });
  return bodies;
}

// /login to the student form. Signing in needs only an email; signing up also
// needs a name and the terms. Skips the test when the build has no widget.
async function openStudentDoor(page: Page, mode: "signin" | "signup") {
  await page.goto("/login");
  // A site key makes the layout preconnect to Cloudflare; no key, no widget, nothing to test.
  const keyed = (await page.locator('link[rel="preconnect"][href^="https://challenges.cloudflare.com"]').count()) > 0;
  test.skip(!keyed, NEEDS_KEY);

  const widget = page.locator("[data-turnstile]");
  // A click that lands before React has hydrated the page does nothing, so click until the form opens.
  await expect(async () => {
    if (mode === "signin") await page.getByRole("button", { name: "Log in" }).click();
    await page.getByRole("button", { name: /Current student/i }).click();
    await expect(widget).toBeAttached({ timeout: 1500 });
  }).toPass({ timeout: 20_000 });
  return widget;
}

async function fillSignup(page: Page, email: string) {
  await page.locator("#first-name").fill("Ada");
  await page.locator("#surname").fill("Lovelace");
  await page.locator("#email").fill(email);
  await page.getByRole("checkbox").check();
}

const ready = (page: Page) => page.locator('[data-turnstile-status="ready"]');

test.describe("captcha widget on the login page", () => {
  test("the check sits above the send button, and on screen at laptop size", async ({ page }) => {
    await stubTurnstile(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    const widget = await openStudentDoor(page, "signin");
    await expect(widget).toBeVisible();

    const box = (await widget.boundingBox())!;
    const send = (await page.getByRole("button", { name: "Send sign-in code" }).boundingBox())!;
    expect(box.y + box.height, "the check ends above the button").toBeLessThanOrEqual(send.y);
    expect(box.y + box.height, "the check is on screen without scrolling").toBeLessThanOrEqual(768);
    expect(send.y + send.height, "so is the button").toBeLessThanOrEqual(768);
  });

  test("the check sits above the send button on a phone too", async ({ page }) => {
    await stubTurnstile(page);
    await page.setViewportSize({ width: 390, height: 844 });
    const widget = await openStudentDoor(page, "signin");
    await expect(widget).toBeVisible();

    const box = (await widget.boundingBox())!;
    const send = (await page.getByRole("button", { name: "Send sign-in code" }).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(send.y);
  });

  test("the sign-in request carries the token the check produced", async ({ page }) => {
    await stubTurnstile(page);
    const otp = await captureOtp(page);
    await openStudentDoor(page, "signup");
    await fillSignup(page, "ada@imperial.ac.uk");
    await expect(ready(page)).toBeVisible();

    await page.getByRole("button", { name: "Send verification code" }).click();

    await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
    expect(otp).toHaveLength(1);
    expect(otp[0].gotrue_meta_security?.captcha_token).toBe("fake-token-1");
  });

  test("a refused attempt leaves the check alone; a sent one gets a fresh one", async ({ page }) => {
    await stubTurnstile(page);
    const otp = await captureOtp(page);
    await openStudentDoor(page, "signup");
    await fillSignup(page, "someone@gmail.com");
    await expect(ready(page)).toBeVisible();

    // Refused client-side (not an Imperial address): no request, so no token is spent.
    await page.getByRole("button", { name: "Send verification code" }).click();
    await expect(page.getByText(/use your Imperial email/i)).toBeVisible();
    expect(await page.evaluate(() => window.__tsRenders), "the check was not restarted").toBe(1);
    await expect(ready(page), "and is still solved").toBeVisible();

    // Corrected: the same, still-valid token goes out with it.
    await page.locator("#email").fill("ada@imperial.ac.uk");
    await page.getByRole("button", { name: "Send verification code" }).click();
    await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
    expect(otp).toHaveLength(1);
    expect(otp[0].gotrue_meta_security?.captcha_token).toBe("fake-token-1");

    // The token is spent now, so the code panel's resend gets a fresh check.
    expect(await page.evaluate(() => window.__tsRenders)).toBeGreaterThanOrEqual(2);
  });

  test("on the code panel the check sits above the resend button", async ({ page }) => {
    await stubTurnstile(page);
    await captureOtp(page);
    await openStudentDoor(page, "signup");
    await fillSignup(page, "ada@imperial.ac.uk");
    await expect(ready(page)).toBeVisible();
    await page.getByRole("button", { name: "Send verification code" }).click();
    await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();

    const widget = page.locator("[data-turnstile]");
    await expect(widget).toBeVisible();
    const box = (await widget.boundingBox())!;
    const resend = (await page.getByRole("button", { name: /Resend/ }).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(resend.y);
  });

  test("a script that cannot load says so, and Try again recovers", async ({ page }) => {
    let blocked = true;
    await page.addInitScript(() => {
      window.__tsMode = "success";
    });
    await page.route(SCRIPT_URL, (route) =>
      blocked
        ? route.abort("failed")
        : route.fulfill({ status: 200, contentType: "application/javascript", body: FAKE_TURNSTILE }),
    );
    await openStudentDoor(page, "signup");

    await expect(page.locator('[data-turnstile-status="error"]')).toBeVisible();
    await expect(page.getByText(/couldn.t load/i)).toBeVisible();

    blocked = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(ready(page)).toBeVisible();
    await expect(page.getByText(/couldn.t load/i)).toHaveCount(0);
  });

  test("a site key Cloudflare rejects shows a message, not an empty box", async ({ page }) => {
    await stubTurnstile(page, "throw");
    await openStudentDoor(page, "signup");

    await expect(page.locator('[data-turnstile-status="error"]')).toBeVisible();
    await expect(page.getByText(/security check hit a problem/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  test("an error from the check names its code", async ({ page }) => {
    await stubTurnstile(page, "error");
    await openStudentDoor(page, "signup");

    await expect(page.getByText(/code 110200/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  test("a check that needs a tick scrolls itself into view and says so", async ({ page }) => {
    await stubTurnstile(page, "interactive");
    await page.emulateMedia({ reducedMotion: "reduce" });
    // Short enough that the form runs off the bottom, as it does on a small laptop or a phone on its side.
    await page.setViewportSize({ width: 1280, height: 420 });
    const widget = await openStudentDoor(page, "signin");

    await expect(page.getByText("Tick the box above to continue.")).toBeVisible();
    await expect
      .poll(async () => {
        const box = await widget.boundingBox();
        return box !== null && box.y >= 0 && box.y + box.height <= 420;
      })
      .toBe(true);

    // click, not check(): the fake swaps its own checkbox for "Success!" the moment it is ticked.
    await page.getByRole("checkbox").click();
    await expect(ready(page)).toBeVisible();
    await expect(page.getByText("Tick the box above to continue.")).toHaveCount(0);
  });
});
