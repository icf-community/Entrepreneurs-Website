# The landing page (Lumen)

Route `/`. One page, one scene: the star-built roundel at the centre, six audience orbits, a member ring, three satellites, a calendar dial, a visitor who spirals in through three gates; the words scroll past
at 1x in native columns; the only navigation is an altitude rail on the right edge with the real roundel as its cursor. The design note is `design/phase-2/directions/09-lumen/LUMEN.md` (in the owner's local design workspace, which is not in this repository); this page
is how that mock runs as the live route. Code: `frontend/src/components/landing/` (markup, stylesheet, scene) and `frontend/src/lib/landing/content.ts` (the words).

## How it is built

**The page is the server's.** Every word is real markup in the static HTML, in order: hero, who we are, community, opportunities, events, apply, footer (`Landing.tsx` composes `Nav`, `Hero`, `Who`, `Community`,
`Opportunities`, `Events`, `Apply`, `Footer`, all server components, all rendering from `content.ts`). Every anchor works without JavaScript. `/` is statically rendered and listed in `csp.ts`'s `STATIC_CSP_ROUTES`:
nothing under `components/landing` or `lib/landing` may read cookies, headers, the query string (but for the test hooks below), the database or the network, or add a form field or an `innerHTML`. Two unit tests
scan every `.ts`/`.tsx` there (`lib/staticRoutes.test.ts`, `lib/csp.test.ts`); a third guard (`design-system/tokens.guard.test.ts`) keeps raw colours out of it.

**The scene is an island that attaches to that markup.** `LandingFrame.tsx` is the one client component (a `div.lumen` around the server's children). Its effect calls `scene/boot.ts`, which sets `data-mode`
(`live`, or `static` when motion is reduced), waits for the page to paint and the browser to idle, and only then imports `scene/engine.ts`. The engine reads the DOM (where each entry's words are, where the rail
is), builds the world, and returns when it is running. An `AbortSignal` releases everything it made, at whatever stage: the renderer (geometries, materials, textures, context), listeners, observers, timers,
the animation frame. React StrictMode's second mount, and a round trip to `/login` and back, each start a fresh scene on the same markup (checked: one GL context made and one lost per visit).

| Module (`scene/`) | What it is |
|---|---|
| `boot.ts` | the only scene code in the page's own bundle (about 4 KB with the frame): mode, idle start, teardown |
| `engine.ts` | start / stop; the live loop (masks, entries, leader lines, the signal to the visitor) and the static runner |
| `stage.ts` | the scroll engine: smoothed scroll, `active` section, anchors, the page clock. Never calls `preventDefault` but on a plain click of an in-page anchor |
| `director.ts` | scroll to frame: poses, bodies, rings, the hero formation. A pure function of (scroll, geometry, clock) |
| `world.ts`, `cam.ts`, `sample.ts`, `rand.ts` | the point clouds (the mark is the roundel's path sampled into 16 000 stars), orbit geometry, the one camera |
| `gl.ts`, `palette.ts` | the WebGL painter (one canvas, a handful of draw calls) and the colour tokens it reads |
| `poster.ts` | the 2D painter for the static page: one still per station into canvases the server already placed |
| `glyph-art.ts` | reads the page's own glyphs (the design system's `Glyph`, tagged `data-glyph`) and rasterises them: the body in the scene and the glyph beside the words are one drawing |
| `nav.ts`, `cta.ts`, `ui.ts`, `who.ts` | the rail's gauge and cursor and the phone menu; the closing action's orbit ring; the skills picker; the audience row |

Three.js is imported by name (tree-shaken). The renderer chunk loads only in live mode.

## Modes

- **Live** (WebGL, motion allowed): a fixed canvas behind the words, scroll-driven. The canvas fades in over the atmosphere once its first frame is drawn.
- **Static** (`prefers-reduced-motion`, or no WebGL): `data-mode="static"`, the canvas never exists, one painted poster per station sits beside its words, the cursor sits at the current station's tick (set once per station
  change, nothing tied to the scroll). The scene decides this itself if WebGL fails.
- **No JavaScript**, and the server's page before the scene starts: no `data-mode`, the live layout with its gaps compacted (`--k`), every word readable, the picker laid out open, the rail's ticks placed by CSS,
  Sign in visible. If the scene never starts (a failed chunk) Sign in and the ticks still arrive after five seconds (`lumen-arrive`).

## The day sky

The page wears whichever sky the visitor's device or choice gives it (the switch is the first thing in the bar's end, `Nav.tsx`), and the server's page is the same for both: the theme is set on `<html>` by the root layout's script, never read on the server, so `/` stays static. The scene takes its colours from the tokens at runtime (`readSky()` in `scene/palette.ts`: by day `colorScheme` is `light`) and repaints in place when `data-theme` changes (a `MutationObserver` in `engine.ts`): `gl.setSky()` re-reads the palette and recolours every material, `poster.setSky()` repaints the static posters. By day the scene is a star chart on paper: bodies and dust are ink, the core and halos lay their light on with normal blending (additive light vanishes on paper), and a lit word or ring is `--lit` (`landing.css`: `--sun` by night, the burnt amber `--color-lit` by day). Focus and the rail's pressed tag stay `--sun`. Check both skies, live and static (`?still&p=…` with `colorScheme: "light"`).

## Motion rules

The scene must never snap. What keeps it fluid, so a change does not undo it:

- **Nothing switches at a threshold.** Which entry is lit, how much a ring or body is lit, and when a station lets go are weights that ramp with the scroll (`lead`, `litK`, `lit()` in `director.ts`; the
  entries' `--a` and `--on` in `engine.ts`). The focus index starts at -0.5 at every station's start, where the handoff into it left the formation, so nothing jumps as a station begins.
- **Words fade with the scroll, never on a timer.** Blocks in the lower band carry `--m` (0 to 1) from where their top is; the scene gives way to them in proportion. Only the closing action is staged.
- **Bodies give way over an edge as wide as themselves**, measured from the words' own box (their lines, glyphs and controls, not the block's padding) and from the mark's disc. The live loop then eases each
  body's light over a few frames; `?still` shows where it settles.
- **Each station's scene is fitted to its words** (`fitStation`): on a shorter or narrower screen it moves away from them, and shrinks only if moving would push it off the screen, so the body an entry is about
  is visible beside it the whole time that entry is read. The hero's formation also keeps out of the room the headline climbs into on the first scroll.
- **A phone's page does not re-space as its address bar slides**: on a touch screen `--vh` is the initial containing block's height (the screen with the bar shown), which only a real resize moves, the stations' fits are solved at that height too, and the scene projects onto the stage's real height (`Geometry.sh`).

## The stylesheet

`landing.css` is the mock's `lumen.css` scoped under `.lumen` (native nesting), on the design-system tokens: `--void` is `--color-void`, and so on (aliases at the top). `rem` in the mock is 16 px (20 px at 2560);
the app's root is 125 %, so every length is `calc(N * var(--r))` with `--r` the mock's root size. The design system's `.lm-btn` (via `ButtonLink`), `OrbitGlyph`, `Roundel`, `Lockup`, `Glyph` and `Icon`
are used as they are; the comet-ring action, the rail, the picker, the stations' layout and the poster layout are landing-only. Every `color-mix` is `in oklab`. Keyframes the design system owns (`breathe`,
`swell`, `orbit-spin`, `orbit-lap`) are used by name; the landing's own are `lumen-*`.

## Test hooks (inert unless you add them)

Read once at start, in client code only, by `scene/motion.ts` `readParams`: flags and numbers, never a string into the DOM (a unit test feeds it hostile input).

| Param | Effect |
|---|---|
| `?still` | the settled composition: no entrance, no smoothing, no loop |
| `?still&p=<0..1>` | scroll to that fraction of the page, still (how the port is compared with the mock, frame by frame) |
| `?t=<s>` | freeze the page clock (0.3 empty, 1 converging, 1.8 forming, 2.8 arrived; the nav's entrance follows it) |
| `?who=<0-5>` | select an audience glyph (lights its orbit) |
| `?joined` | the finished orbit insertion, the button included |
| `?prof` | per-frame timing in `window.__prof`, the frame in `window.__F` |

On `window`: `__ready` (true when the first frame is drawn), `__stage`, `__mark()` (the circle that holds ring and rocket, for clear-space checks), `__stops()` (scroll offsets worth looking at). All removed on teardown.

## Changing it

- **A word**: `lib/landing/content.ts`. Labels that belong to the design system's glyph families (the audiences, listing kinds, event types, sign-up steps) are its (`design-system/icons/glyphs.ts`).
  What the live page said that this one does not is in [landing-extras.md](landing-extras.md).
- **A drawing**: the design system's `Glyph` / `Icon`. The scene follows (it reads the page's glyphs).
- **A colour, a size, a duration**: the tokens; the scene reads `--void --cool --warm --sun --star` at start.
- **A station**: the markup (a `section[data-section]` with its entries), `ENTRY_SEL` and the poses in `director.ts`, and the station's CSS. The director keeps the bodies clear of the words by measuring them,
  and fits each pose to them (see Motion rules): a pose is the composition for a tall screen, not a promise of where the scene sits on every screen.
- **After any change**: compare with `?still&p=` frames at 1440x900 and 390x844 (and 768x1024, 1024x768, 667x375, 320x568 for the hero and the closing action), check reduced motion, no WebGL and no JavaScript,
  run axe, and `node design/site-port/tools/snapshot.mjs --roles anon --only '^/$'` then `compare.mjs` (the owner's local content-contract tools, which are not in this repository).

## Known limits

- The hero's lede (`.hero-lede`) is visually hidden on phones and short windows (under 880 px tall at 899 px wide and below, under 641 px tall above it). The director fits the hero's mark into the room above the words, so every line added to the stack shrinks it (measured with `window.__mark()` in CSS pixels: radius 119 to 102 at 844 px tall, 107 to 63 at 741 px, 82 to 33 at 631 px; untouched from 889 px up). The words stay in the page for screen readers and search. To show it on phones, give the mark that room first.

- A Playwright `fullPage` capture can catch the page mid-resize (the rail's cursor on the wrong station, a poster repainting at a transient size); shoot the viewport, or retake.
- Frame rate on a real GPU, Safari and Firefox WebGL, and real phones are unmeasured (software GL on a shared machine only).
- The static layout reaches a reduced-motion visitor when the page hydrates; before that the server's page is the (compacted) live layout. The mock decided before first paint with an inline script, which the static-CSP
  tests forbid here.
- The small tick-ring before the closing action's small print is drawn at 18 px (the mock's mark), under the design system's 28 px glyph minimum; the equity wedge and the picker's plus are bespoke marks.
