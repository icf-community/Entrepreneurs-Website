import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildCsp } from "./csp";
import { THEME_KEY, THEME_SCRIPT, THEME_SCRIPT_HASH } from "./theme";

// The theme script runs inline before the first paint. Under the nonce policy it is allowed by its hash, so the hash must be the script's.

describe("the theme script", () => {
  it("is allowed by the hash the CSP carries", () => {
    const hash = `sha256-${createHash("sha256").update(THEME_SCRIPT, "utf8").digest("base64")}`;
    expect(THEME_SCRIPT_HASH, "THEME_SCRIPT changed: put this hash in THEME_SCRIPT_HASH").toBe(hash);
    expect(buildCsp("nonce-for-test")).toContain(`'${THEME_SCRIPT_HASH}'`);
  });

  it("reads the key the switch writes", () => {
    expect(THEME_SCRIPT).toContain(`"${THEME_KEY}"`);
  });

  it("sets a sky on the page from a stored choice or the device, and keeps following both", () => {
    const attrs: Record<string, string> = {};
    const listeners: Record<string, () => void> = {};
    let stored: string | null = null;
    let deviceLight = false;
    const run = new Function("document", "window", "localStorage", THEME_SCRIPT);
    const doc = { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } };
    const win = {
      matchMedia: () => ({ get matches() { return deviceLight; }, addEventListener: (_: string, fn: () => void) => (listeners.media = fn) }),
      addEventListener: (_: string, fn: (e: { key: string }) => void) => (listeners.storage = () => fn({ key: THEME_KEY })),
    };
    const ls = { getItem: () => stored };
    run(doc, win, ls);
    expect(attrs).toEqual({ "data-theme": "dark", "data-theme-choice": "system" });
    deviceLight = true;
    listeners.media();
    expect(attrs["data-theme"]).toBe("light");
    stored = "dark";
    listeners.storage();
    expect(attrs).toEqual({ "data-theme": "dark", "data-theme-choice": "dark" });
    stored = "nonsense";
    listeners.storage();
    expect(attrs).toEqual({ "data-theme": "light", "data-theme-choice": "system" });
  });
});
