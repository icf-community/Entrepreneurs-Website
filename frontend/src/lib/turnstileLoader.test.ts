import { describe, expect, it } from "vitest";
import {
  loadTurnstile,
  TURNSTILE_SCRIPT_SRC,
  TurnstileLoadError,
  type LoaderEnv,
  type TurnstileApi,
} from "./turnstileLoader";

// A page, a script tag and a clock that a test can drive by hand.
function fakePage() {
  const win: { turnstile?: TurnstileApi } = {};
  const scripts: { src: string; load: () => void; error: () => void; removed: boolean }[] = [];
  const timers: { fire: () => void; ms: number; cleared: boolean }[] = [];
  const env: LoaderEnv = {
    win,
    inject: (src, onLoad, onError) => {
      const tag = { src, load: onLoad, error: onError, removed: false };
      scripts.push(tag);
      return () => {
        tag.removed = true;
      };
    },
    setTimeout: (fn, ms) => {
      const timer = { fire: fn, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (id) => {
      (id as { cleared: boolean }).cleared = true;
    },
  };
  return { env, win, scripts, timers };
}

const api = { render: () => "w1", reset: () => {}, remove: () => {} } satisfies TurnstileApi;

describe("loadTurnstile", () => {
  it("resolves at once, without a second script, when Turnstile is already on the page", async () => {
    const page = fakePage();
    page.win.turnstile = api;
    await expect(loadTurnstile(page.env)).resolves.toBe(api);
    expect(page.scripts).toHaveLength(0);
  });

  it("injects one script for any number of widgets and resolves when it defines the global", async () => {
    const page = fakePage();
    const first = loadTurnstile(page.env);
    const second = loadTurnstile(page.env);
    expect(page.scripts).toHaveLength(1);
    expect(page.scripts[0].src).toBe(TURNSTILE_SCRIPT_SRC);
    page.win.turnstile = api;
    page.scripts[0].load();
    await expect(first).resolves.toBe(api);
    await expect(second).resolves.toBe(api);
    expect(page.timers[0].cleared).toBe(true);
  });

  it("asks for explicit rendering, so the script does not also render widgets of its own", () => {
    expect(TURNSTILE_SCRIPT_SRC).toContain("render=explicit");
  });

  it("rejects when the script errors, and takes the dead tag out of the page", async () => {
    const page = fakePage();
    const attempt = loadTurnstile(page.env);
    page.scripts[0].error();
    await expect(attempt).rejects.toBeInstanceOf(TurnstileLoadError);
    await expect(attempt).rejects.toMatchObject({ reason: "script-error" });
    expect(page.scripts[0].removed).toBe(true);
  });

  it("can be retried after a failure, rather than waiting on the dead tag (the old behaviour)", async () => {
    const page = fakePage();
    const failed = loadTurnstile(page.env);
    page.scripts[0].error();
    await expect(failed).rejects.toBeInstanceOf(TurnstileLoadError);

    const retry = loadTurnstile(page.env);
    expect(page.scripts).toHaveLength(2);
    page.win.turnstile = api;
    page.scripts[1].load();
    await expect(retry).resolves.toBe(api);
  });

  it("rejects with a timeout when the script neither loads nor errors", async () => {
    const page = fakePage();
    const attempt = loadTurnstile(page.env, 5_000);
    expect(page.timers[0].ms).toBe(5_000);
    page.timers[0].fire();
    await expect(attempt).rejects.toMatchObject({ reason: "timeout" });
    expect(page.scripts[0].removed).toBe(true);
  });

  it("rejects when the script loads but never defines turnstile", async () => {
    const page = fakePage();
    const attempt = loadTurnstile(page.env);
    page.scripts[0].load();
    await expect(attempt).rejects.toMatchObject({ reason: "no-global" });
  });

  it("settles once: a load that arrives after the timeout changes nothing", async () => {
    const page = fakePage();
    const attempt = loadTurnstile(page.env);
    page.timers[0].fire();
    await expect(attempt).rejects.toMatchObject({ reason: "timeout" });
    page.win.turnstile = api;
    page.scripts[0].load();
    await expect(attempt).rejects.toMatchObject({ reason: "timeout" });
  });

  it("recovers by itself if a slow script does arrive after a failure", async () => {
    const page = fakePage();
    const attempt = loadTurnstile(page.env);
    page.timers[0].fire();
    await expect(attempt).rejects.toBeInstanceOf(TurnstileLoadError);
    page.win.turnstile = api;
    await expect(loadTurnstile(page.env)).resolves.toBe(api);
    expect(page.scripts).toHaveLength(1);
  });
});
