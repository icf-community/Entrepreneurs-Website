import type { ReactNode } from "react";
import { InfoTip } from "./Tooltip";

// ════════════════════════════════════════════════════════════════════
// Foundry · PageHead (Lumen)
//
// A page's own opening: where you are (context), what it is (the title,
// Funnel Display light), one sentence about it (lede), and what you can do
// (actions). A hairline rule draws across the top as it scrolls into view and
// lights its end (motion.css, .rule-draw); the content rises behind it.
//
// This replaces about 36 hand-copied mastheads whose eyebrow, spacing and
// h1 clamp() had drifted apart. The title is the page's one <h1>.
//
// `context` is a trail, not a kicker: where this page sits (a breadcrumb or a
// back link). It is plain inline content; pass links as you would anywhere. A
// top-level page needs none: the rail already says where you are.
//
// `info` is what a page would otherwise explain under its title (how long posts
// last, who can see what): one press away, in an InfoTip after the title's last
// word. Keep `lede` for what people need on the page to act.
// ════════════════════════════════════════════════════════════════════

export function PageHead({
  title,
  lede,
  context,
  actions,
  info,
  infoLabel = "About this page",
  as: Heading = "h1",
  className = "",
}: {
  title: ReactNode;
  lede?: ReactNode;
  context?: ReactNode;
  actions?: ReactNode;
  /** The sentence behind the "i" after the title. */
  info?: ReactNode;
  /** The "i" button's accessible name. */
  infoLabel?: string;
  as?: "h1" | "h2";
  className?: string;
}) {
  return (
    <header className={`lm-pagehead rule-draw ${className}`}>
      {context ? <div className="lm-pagehead__context">{context}</div> : null}
      <div className="lm-pagehead__row">
        <div className="grid min-w-0 gap-3">
          {info ? (
            <div className="lm-pagehead__titleline">
              <Heading className="lm-pagehead__title">{title}</Heading>
              <InfoTip label={infoLabel} placement="bottom">
                {info}
              </InfoTip>
            </div>
          ) : (
            <Heading className="lm-pagehead__title">{title}</Heading>
          )}
          {/* a sentence is a paragraph; anything richer (a Suspense count streaming in, a skeleton <div>) cannot sit inside a <p> without breaking hydration */}
          {lede ? (typeof lede === "string" ? <p className="lm-pagehead__lede">{lede}</p> : <div className="lm-pagehead__lede">{lede}</div>) : null}
        </div>
        {actions ? <div className="lm-pagehead__actions">{actions}</div> : null}
      </div>
    </header>
  );
}
