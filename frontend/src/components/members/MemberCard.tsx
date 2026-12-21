"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Panel } from "@/components/ui/Panel";
import { MemberPhoto } from "./MemberPhoto";
import { memberSubtitle } from "./memberSubtitle";
import type { DirectoryMember } from "@/lib/data/directory";

const MAX_LOOKING_FOR = 3;

// ════════════════════════════════════════════════════════════════════
// Foundry · Member card — directory grid, the "newest members" strip and the
// committee gallery
//
// Shared rather than three bespoke cards: a person in a ring, then who they are.
// `dense` is the only real difference: a tile (the ring above the name, centred)
// so five can sit in a row, without the bio or "Looking for".
//
// S8 gap 21: the primary action is a real <button>, stretched over the
// whole card with `absolute inset-0`, rather than a div with role="button"
// (which native keyboard handling, focus styling and the accessibility
// tree all treat as a second-class button). The "Looking for" links are
// its DOM SIBLINGS, not children — nesting an <a> inside a <button> is
// invalid HTML — stacked above it with `z-10` so they stay independently
// clickable and tab-reachable, while the name/bio block sits below
// them in the stack with `pointer-events-none` so clicks there fall
// through to the card button beneath. The button takes no state class (a
// spec compares its outerHTML before and after the dialog opens); its focus
// ring is drawn inside the card's edge.
// ════════════════════════════════════════════════════════════════════

export function MemberCard({
  member: m,
  onClick,
  dense = false,
  footer,
}: {
  // A committee member carries a title (e.g. "President"); every other card passes none.
  member: DirectoryMember & { committeeRole?: string | null };
  onClick: () => void;
  dense?: boolean;
  /** What you can do with this person (a connection's address, a request's Accept): the card's foot, above its button like the
   *  "Looking for" links, under a hairline. One card per person, not a card with a second box under it. */
  footer?: ReactNode;
}) {
  const name = `${m.firstName} ${m.surname}`;
  // The card is the panel; the button is its target. Nothing about either changes with state.
  return (
    <Panel as="article" interactive className={footer ? "flex flex-col" : undefined}>
      <button
        type="button"
        onClick={onClick}
        aria-label={`View ${m.firstName} ${m.surname}'s profile`}
        className="absolute inset-0 z-0 h-full w-full cursor-pointer rounded-[inherit] [--focus-offset:-3px]"
      />

      {dense ? (
        // the tile's layout is .lm-membertile (components.css): a ring above the name, or beside it in a strip as narrow as a phone's
        <div className="lm-membertile pointer-events-none relative z-[1]" data-titled={m.committeeRole ? "" : undefined}>
          <MemberPhoto member={m} size="xl" />
          <div className="w-full min-w-0">
            <p className="truncate font-display text-lead text-text-primary">{name}</p>
            <p className="break-words text-small text-text-muted">{memberSubtitle(m)}</p>
            {m.course && <p className="mt-0.5 line-clamp-2 break-words text-small text-text-secondary">{m.course}</p>}
          </div>
          {m.committeeRole ? <Badge tone="lit">{m.committeeRole}</Badge> : null}
        </div>
      ) : (
        <div className="pointer-events-none relative z-[1] grid grid-cols-1 gap-4 p-5">
          <div className="flex items-center gap-4">
            <MemberPhoto member={m} size="lg" />
            <div className="min-w-0">
              <p className="truncate font-display text-lead text-text-primary">{name}</p>
              {/* wraps rather than truncates, as the tile's does: a cut here took the year off "class of 2025" */}
              <p className="break-words text-small text-text-muted">{memberSubtitle(m)}</p>
              {m.course && <p className="mt-0.5 line-clamp-2 break-words text-small text-text-secondary">{m.course}</p>}
            </div>
          </div>

          {/* what they do outside of that is in the profile the card opens (MemberDialog): a card is who they are and what they are building */}
          {m.bioPreview && (
            <p className="line-clamp-2 break-words text-body text-text-secondary">{m.bioPreview}</p>
          )}
        </div>
      )}

      {!dense && m.lookingFor.length > 0 && (
        // the label has a line of its own, so a long role never pushes it about (it sat beside a short one and above a long one)
        <div className="relative z-10 flex flex-wrap items-center gap-x-2 px-5 pb-3 text-small text-text-muted">
          <span className="w-full">Looking for</span>
          {m.lookingFor.slice(0, MAX_LOOKING_FOR).map((lf) => (
            // The pill is small to look at and 40 px to hit: the link carries the padding.
            <Link key={lf.id} href={`/opportunities/${lf.id}`} className="group/role inline-flex min-w-0 max-w-full items-center py-2 no-underline">
              {/* a role this member is hiring for is a link, not a light: a directory of lit pills had a dozen lit things per screen */}
              <Badge className="min-w-0 max-w-full transition-colors duration-150 group-hover/role:bg-tint-3">
                <span className="truncate">{lf.role}</span>
              </Badge>
            </Link>
          ))}
        </div>
      )}

      {footer && (
        <div className="relative z-10 mt-auto border-t border-border-subtle p-3">{footer}</div>
      )}
    </Panel>
  );
}
