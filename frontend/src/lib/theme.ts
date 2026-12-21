// ════════════════════════════════════════════════════════════════════
// Foundry · the two skies
//
// The page wears the night (the default) or the day (tokens.css,
// `:root[data-theme="light"]`). Which one is decided before the first paint
// by THEME_SCRIPT, an inline script in the root layout's <head>:
//
//   - the visitor's own choice, kept in localStorage under THEME_KEY
//     ("light" or "dark"), or, if they have made none,
//   - their device's setting (prefers-color-scheme), followed live.
//
// It writes the resolved sky to <html data-theme> and the choice itself to
// <html data-theme-choice> ("light", "dark" or "system"), and keeps both in
// step when the device changes or another tab chooses. Nothing else reads
// localStorage: the switch (ThemeToggle) and the setting (ThemeChoice) call
// setThemeChoice, and read the page through useTheme.
//
// The script is inline because it must run before anything paints. Static
// routes are served `'unsafe-inline'` (lib/csp.ts), and every other route
// allows it by its hash, THEME_SCRIPT_HASH, which theme.test.ts recomputes:
// change one character of the script and the test names the new hash.
// ════════════════════════════════════════════════════════════════════

export const THEME_KEY = "foundry-theme";

export type Theme = "light" | "dark";
export type ThemeChoice = Theme | "system";

export const THEME_SCRIPT =
  '(function(){var d=document.documentElement,k="foundry-theme",m=window.matchMedia("(prefers-color-scheme: light)");' +
  'function a(){var c=null;try{c=localStorage.getItem(k)}catch(e){}if(c!=="light"&&c!=="dark")c="system";' +
  'd.setAttribute("data-theme",c==="system"?(m.matches?"light":"dark"):c);d.setAttribute("data-theme-choice",c)}' +
  'a();m.addEventListener("change",a);window.addEventListener("storage",function(e){if(e.key===k)a()})})()';

/** sha256 of THEME_SCRIPT, base64: the CSP source that lets it run under the nonce policy. theme.test.ts pins it to the script. */
export const THEME_SCRIPT_HASH = "sha256-q82MFJVcgHPXE9za5rsi45hSEg992PV/hTabztTBGjY=";

const html = (): HTMLElement => document.documentElement;

/** The sky the page is wearing now. */
export function currentTheme(): Theme {
  return html().getAttribute("data-theme") === "light" ? "light" : "dark";
}

/** What the visitor chose: a sky, or their device's. */
export function currentChoice(): ThemeChoice {
  const c = html().getAttribute("data-theme-choice");
  return c === "light" || c === "dark" ? c : "system";
}

const deviceTheme = (): Theme => (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");

/** Subscribe to the page changing sky (for useSyncExternalStore). */
export function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(html(), { attributes: true, attributeFilter: ["data-theme", "data-theme-choice"] });
  return () => observer.disconnect();
}

/**
 * Choose a sky (or the device's) and put the page in it. With `from` (where the press was) the new sky opens out of that point, as light
 * spreading from a lamp; without it, or where the browser has no view transitions, or under reduced motion, it simply changes.
 */
export function setThemeChoice(choice: ThemeChoice, from?: { x: number; y: number }): void {
  try {
    if (choice === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Private mode, or site data blocked: the choice holds for this page and is not remembered.
  }
  const next: Theme = choice === "system" ? deviceTheme() : choice;
  const apply = (): void => {
    html().setAttribute("data-theme", next);
    html().setAttribute("data-theme-choice", choice);
  };
  if (next === currentTheme()) {
    apply();
    return;
  }
  // While the sky changes, nothing eases its own colour over (motion.css): every surface changes at once, together, instead of each one
  // fading at its own speed.
  html().setAttribute("data-theme-switching", "");
  const done = (): void => html().removeAttribute("data-theme-switching");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!from || still || typeof document.startViewTransition !== "function") {
    apply();
    requestAnimationFrame(() => requestAnimationFrame(done));
    return;
  }
  const transition = document.startViewTransition(apply);
  transition.ready
    .then(() => {
      const r = Math.hypot(Math.max(from.x, window.innerWidth - from.x), Math.max(from.y, window.innerHeight - from.y));
      html().animate(
        { clipPath: [`circle(0px at ${from.x}px ${from.y}px)`, `circle(${r}px at ${from.x}px ${from.y}px)`] },
        { duration: 680, easing: "cubic-bezier(0.16, 1, 0.3, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    })
    .catch(() => {});
  transition.finished.finally(done);
}

/** The quick switch: to the other sky. If that is the device's own, the page goes back to following the device. */
export function toggleTheme(from?: { x: number; y: number }): void {
  const next: Theme = currentTheme() === "dark" ? "light" : "dark";
  setThemeChoice(next === deviceTheme() ? "system" : next, from);
}
