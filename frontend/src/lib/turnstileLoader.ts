// Loads Cloudflare's Turnstile script, and tells the caller when it could not.
//
// Kept out of the widget component so the failure handling can be tested
// without a browser. The old inline version had three gaps, all of which
// looked to a visitor like "the captcha isn't there":
//   * no error handler — a blocked or failed script left nothing on screen;
//   * the failed <script> stayed in <head>, so every later mount found it and
//     waited for a `load` that would never come, until a full page reload;
//   * no timeout, so a script that hung looked the same as one still loading.

export type TurnstileRenderOptions = {
  sitekey: string;
  theme?: "light" | "dark" | "auto";
  callback?: (token: string) => void;
  "error-callback"?: (errorCode?: string) => void;
  "expired-callback"?: () => void;
  "timeout-callback"?: () => void;
  "before-interactive-callback"?: () => void;
  "after-interactive-callback"?: () => void;
  "unsupported-callback"?: () => void;
};

export type TurnstileApi = {
  render: (el: HTMLElement, opts: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

// `render=explicit`: we call render() ourselves, so the script must not also
// go looking for `.cf-turnstile` elements to render on its own.
export const TURNSTILE_SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
export const TURNSTILE_LOAD_TIMEOUT_MS = 15_000;

export type TurnstileLoadFailure = "script-error" | "timeout" | "no-global";

export class TurnstileLoadError extends Error {
  readonly reason: TurnstileLoadFailure;
  constructor(reason: TurnstileLoadFailure) {
    super(`Turnstile script did not load (${reason})`);
    this.name = "TurnstileLoadError";
    this.reason = reason;
  }
}

/** The few browser capabilities the loader needs, so a test can supply fakes. */
export type LoaderEnv = {
  win: { turnstile?: TurnstileApi };
  /** Adds the script to the page. Returns a function that takes it out again. */
  inject: (src: string, onLoad: () => void, onError: () => void) => () => void;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
};

export function browserEnv(): LoaderEnv {
  return {
    win: window,
    inject: (src, onLoad, onError) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.defer = true;
      script.addEventListener("load", onLoad);
      script.addEventListener("error", onError);
      document.head.appendChild(script);
      return () => script.remove();
    },
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id as number),
  };
}

// One attempt in flight per window: every widget on the page shares it.
const inflight = new WeakMap<object, Promise<TurnstileApi>>();

export function loadTurnstile(env: LoaderEnv = browserEnv(), timeoutMs: number = TURNSTILE_LOAD_TIMEOUT_MS): Promise<TurnstileApi> {
  const loaded = env.win.turnstile;
  if (loaded) return Promise.resolve(loaded);

  const pending = inflight.get(env.win);
  if (pending) return pending;

  const attempt = new Promise<TurnstileApi>((resolve, reject) => {
    let settled = false;
    let removeScript = () => {};
    const timer = env.setTimeout(() => fail("timeout"), timeoutMs);

    function settle() {
      settled = true;
      env.clearTimeout(timer);
      inflight.delete(env.win);
    }
    function fail(reason: TurnstileLoadFailure) {
      if (settled) return;
      settle();
      // A dead tag must not linger: the next attempt would find it and wait on it forever.
      removeScript();
      reject(new TurnstileLoadError(reason));
    }

    removeScript = env.inject(
      TURNSTILE_SCRIPT_SRC,
      () => {
        if (settled) return;
        const api = env.win.turnstile;
        if (!api) {
          fail("no-global");
          return;
        }
        settle();
        resolve(api);
      },
      () => fail("script-error"),
    );
  });

  inflight.set(env.win, attempt);
  return attempt;
}
