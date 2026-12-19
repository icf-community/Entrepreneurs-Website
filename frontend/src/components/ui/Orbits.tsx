import type { CSSProperties } from "react";
import { Roundel } from "@/design-system/logo/Roundel";
import { Glyph } from "@/design-system/icons/Glyph";
import { AUDIENCES } from "@/design-system/icons/glyphs";
import { Avatar } from "@/components/ui/Avatar";

// ════════════════════════════════════════════════════════════════════
// Foundry · Orbits (Lumen)
//
// The community as the landing page draws it, without WebGL: the roundel
// at the centre, the six audiences on two orbits that turn slowly the
// opposite ways, and an outer orbit with one opening at the top, like the
// logo's ring. In the opening waits a single point of warm light: the
// visitor.
//
//   joined   the visitor is in. The point becomes their face (initials, in
//            their person light), a ring leaves it once, and the outer
//            orbit closes round them.
//   name     whose face, when joined.
//
// Decorative (aria-hidden): the page's words say what happened. Each orbit
// turns once every few minutes and stops under reduced motion; the moment
// of joining is a fade and a scale, so it lands on its end state there.
// The look is `.lm-orbits` in overlays.css, beside the empty state's orbit.
// ════════════════════════════════════════════════════════════════════

// Three audiences per orbit, a third of a turn apart, the outer set offset so no two bodies line up.
const INNER = AUDIENCES.slice(0, 3);
const MIDDLE = AUDIENCES.slice(3);
const angle = (i: number, offset: number) => ({ "--a": `${offset + i * 120}deg` }) as CSSProperties;

export function Orbits({ joined = false, name = "", className = "" }: { joined?: boolean; name?: string; className?: string }) {
  return (
    <div className={`lm-orbits ${className}`} data-joined={joined || undefined} aria-hidden="true">
      <svg className="lm-orbits__paths" viewBox="0 0 100 100" focusable="false">
        <circle cx="50" cy="50" r="21" />
        <circle cx="50" cy="50" r="34" />
        {/* the outer orbit with its opening at the top (pathLength 100: a 10-unit gap centred on 12 o'clock) */}
        <circle className="lm-orbits__open" cx="50" cy="50" r="46" pathLength="100" strokeDasharray="90 10" strokeDashoffset="-5" transform="rotate(-90 50 50)" />
        <circle className="lm-orbits__closed" cx="50" cy="50" r="46" />
      </svg>

      <span className="lm-orbits__core">
        <Roundel />
      </span>

      <span className="lm-orbits__ring" data-ring="inner">
        {INNER.map((a, i) => (
          <span key={a.id} className="lm-orbits__body" style={angle(i, 20)}>
            <span className="lm-orbits__upright">
              <Glyph name={a.glyph} />
            </span>
          </span>
        ))}
      </span>
      <span className="lm-orbits__ring" data-ring="middle">
        {MIDDLE.map((a, i) => (
          <span key={a.id} className="lm-orbits__body" style={angle(i, 80)}>
            <span className="lm-orbits__upright">
              <Glyph name={a.glyph} />
            </span>
          </span>
        ))}
      </span>

      <span className="lm-orbits__you">
        <span className="lm-orbits__point" />
        {joined ? <Avatar name={name} size="md" className="lm-orbits__face" /> : null}
      </span>
    </div>
  );
}
