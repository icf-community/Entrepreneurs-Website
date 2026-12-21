# The app shell

The signed-in frame (`components/app/AppShell.tsx` and `Sidebar.tsx`, styled by `design-system/shell.css`). Desktop: a labelled rail on the left, sticky at full height. Below `lg` (1024 px):
an app bar with a menu control and the roundel, and the same rail as a drawer from the left.

**The idea: the ring is the cursor.** Every row of the rail has a ring's worth of room at its left, empty until the row is the page you are on (or is pointed at); then the ring draws round
the icon and lights. It is the landing page's roundel cursor, kept for an app that needs words beside its marks. Nothing else in the rail is lit, so the one lit ring is what you see.
While a navigation is in flight the row's ring turns (and a hairline sweeps the top of the viewport): `LinkPending`.

## Anatomy

- **Brand**: the roundel alone, 48 px (never a word beside it; the lockup does not fit a rail with a control beside it). It links to `/home`.
- **Primary rows** (Home, Community, Meet the Committee, Members, Foundry AI, Connections, Messaging when enabled, Opportunities, Events, Grants & VCs), a hairline, **secondary rows** (Notifications, Calendar,
  My activity, My submissions, Settings). A member still in review sees "Return to home" and Settings only.
- **Footer**: Admin (admins only, an outlined row), the profile row (initial in a ring, name, "View profile"), Sign out.
- **Collapsed** (desktop, remembered in `localStorage` under `foundry.nav.collapsed`): a column of rings, 92 px wide. Labels stay in the page, only drawn away, so every destination keeps its accessible name; `title` is the pointer's tooltip.
- **Phone**: the app bar is 76 px (a 45 px ring plus a quarter of the mark's height clear). The drawer is the same rail, opaque, never collapsed, with a "Close navigation" control that takes focus when it opens;
  While it is open the page behind it (rail, app bar, content) is `inert`, so focus cannot leave it and a screen reader does not read what it covers. Escape and the scrim close it, focus returns to the menu control, and it closes by itself if the window grows to a desktop. On a short screen (a phone on its side, under 30rem tall) the whole drawer scrolls as one with its head pinned, and the current page's row is scrolled into view as it opens. While it is open the skip link is hidden, so Tab cannot leave the drawer for it.

## The page inside it

Every page opens with `<Page>` (`components/ui/Page.tsx`; `.lm-page` and `.lm-col` in `components.css`), so its head starts in the same place on each one: the side margin is `--gutter`, the space above is `--page-top` (a little more from `sm`), the space below `--page-bottom`, and the column grows to `--content-max` and is centred on a very wide screen. A page of one column is narrower, and it starts at the frame's left edge (not in its middle), so a title does not move sideways as you go from page to page.

| `width` | Column | Use |
|---|---|---|
| `wide` (default) | up to `--content-max` | lists, dashboards, settings, the admin queues |
| `page` | `--col-page`, 820 px | one column: a feed, a detail, a form, the admin forms |
| `narrow` | `--col-narrow`, 640 px | a short form (contact) |

`align="center"` centres a narrow column on a page with no rail beside it (a visitor's contact page). `as="main"` is for the admin pages, which have no `AppShell` around them (and so no `<main>`). A loading skeleton uses the same `<Page>` as its page. Compositions of their own (the sign-in card, the error pages, onboarding, intake, the legal documents) do not use it; `tokens.guard.test.ts` lists them, and fails on any other page that writes its own `px-[var(--gutter)]` wrapper or a `mx-auto max-w-[…]` column.

Grids and rows that sit in a page take their columns from the room they have, not from the window (beside the 280 px rail a 1024 px window leaves 670 px, and `lg:grid-cols-3` put three 210 px cards in it): `.lm-cards` (cards, at least 15rem each and at most three across, `--_gap`/`--_min`/`--_cols` to change that), `.lm-tiles` (a strip of five tiles: 2 + 2 + 1, 3 + 2 or 5, never 4 + 1; a named container, so below 24rem a member tile, `.lm-membertile`, turns into a row with its face at the start, as a list of people reads on a phone), `.lm-filters` (the groups of an open filter panel, as many columns as fit), and `.lm-actionrow` (the buttons of a card or a detail block in equal cells of at least 12rem, instead of a ragged run of pills). A viewport breakpoint inside the signed-in column is a bug waiting for the rail: use these, or `xl`.

Pages a visitor reaches without the rail (sign-in, contact, IdeaForge, the four legal documents, the 404, and the members' own onboarding, intake, pending and rejected pages) share one bar and one foot: `PublicHeader` (`app/login/PublicHeader.tsx`: the lockup at the left, whatever the page offers at the right (a way home, Sign out, Skip for now); `sticky` holds it at the top from a tablet up while a long form scrolls under it) and `PublicFooter` (`components/PublicFooter.tsx`: Privacy, Terms and Contact, and an optional line under them). Both are server components that read no request data, so the static legal pages can carry them. A page between them sits in `Page` (a narrow, centred column where no rail is beside it), so its head is the same distance under the bar on every one of them.

A page's head is its title and, only where it earns it, one lede (a count or a state, never an explanation) and its actions. A top-level page (one the rail links to) carries no context line: the rail already says where you are. What a page is for, or how it works, goes behind an `info` tip after the title (`<PageHead info="…" infoLabel="About this page">`: a small ring with an "i" that opens on hover, focus or tap), not in a line under it. The tip's label is the question it answers ("What a connection is", "How this list works").

A page that has a parent says so in its head with `<Trail href label current>` (`components/ui/Trail.tsx`): a drawn left arrow and the parent's name (the character stays as hidden text, so the link is still named "← Settings"), then a chevron and the page's own name. One arrow, one separator, one spacing everywhere. On a phone a page head's actions fill the width: two that fit share one row, and a pair that does not wraps to a full-width button each (a quiet button stays as wide as its words). A list page (`ListingPageShell`) takes the same `info` as `PageHead`, so its title stays the section's plain name ("Events", "Grants & VCs") and what the list is goes behind the tip.

The head's actions sit level with the title (not with the foot of the lede) and the title wraps at 22rem before they drop under it; a quiet button at the head's edge hangs its padding out so its words line up with the title and the rule. The rail gives height back on a short window (rows of 40, then 36 px for a mouse; a finger keeps 44) and fades the edge that has more behind it.

A page's head carries the system's quiet character, so no page writes it: a faint pool of amber behind the trail and title (`.lm-pagehead__context::after`; an absolute box that is never wider than the screen's content, with a gradient that fades to nothing before any edge, so it can neither scroll the page nor show a rim), and a 6 px dot before the trail that breathes (`dot-glow`, 11 s). The sidebar's profile chip takes its light from `hueOf(name)`, like any face (`.lm-navitem__mark[data-person][data-hue]`, not on the current page's lit ring).

## Contract (tests and users rely on it)

One `<nav aria-label="Main">`; link names and hrefs fixed; `aria-current="page"` on the active row (the lit ring is drawn from it: `.lm-navitem[aria-current="page"]`); buttons "Collapse navigation" / "Expand navigation" /
"Open navigation" / "Close navigation"; the count badges (`PendingBadge`, `UnreadBadge`) fail to nothing. `AppShell` draws no background: the atmosphere shows behind every member page, so never give a page wrapper an opaque one.

## Changing it

- Add or rename a destination: `PRIMARY` / `SECONDARY` in `Sidebar.tsx` (pick an `Icon` name from `icons/names.ts`); keep the `NavKey` list in step with the pages that pass `active`.
- Widths and the bar height are tokens (`--rail-width`, `--rail-width-collapsed`, `--appbar-height`).
- How a row, the ring or the bar looks: `shell.css`, which reads only tokens.
