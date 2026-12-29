"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ROUNDEL } from "@/design-system/logo/logo-data";

// ════════════════════════════════════════════════════════════════════
// Foundry · the cast plate (the waiting list's one object)
//
// A cast-iron nameplate, drawn in SVG with real light. The name a visitor
// types pours into its recess as molten metal, fed by a thin stream from
// above while they type; when they join, a few sparks fly, the plate takes
// the blow, and the letters cool to polished metal.
//
//   firstName, surname  what the form holds now (two lines on the plate)
//   pouring             a name field has focus: the stream runs
//   cast                they joined: the letters set
//
// The bevels are SVG lighting (feSpecularLighting) from one distant light.
// On a mouse or trackpad that light follows the pointer across the page, so
// the edges catch it as you move; nothing on the page moves with it.
//
// Decorative (aria-hidden): the form and the confirmation carry the words.
// Every colour is a material token (7c in tokens.css); the look is .wl-plate
// in design-system/waitlist.css. Under reduced motion the stream stands
// still, there are no sparks, and the letters set at once.
// ════════════════════════════════════════════════════════════════════

const W = 720;
const H = 488;
// The plate, its recess (a bead 36 wide all round), and where things sit in it.
const PLATE = { x: 24, y: 64, w: 672, h: 396, r: 30 };
const RECESS = { x: 60, y: 100, w: 600, h: 324, r: 14 };
const NAME = { size: 84, maxW: 520, line1: 246, line2: 330 };
const RIVETS: [number, number][] = [[42, 82], [678, 82], [42, 442], [678, 442]];
// Sparks: where each one flies (px in the plate's units) and how late it leaves.
const SPARKS: [number, number, number][] = [
  [-210, -120, 0], [-150, -190, 40], [-60, -230, 10], [20, -250, 70], [110, -215, 20], [190, -160, 50],
  [240, -80, 30], [-250, -40, 60], [170, -240, 90], [-110, -250, 80], [60, -180, 0], [-20, -150, 110],
  [260, -190, 120], [-190, -200, 100],
];

// The Imperial Entrepreneurs roundel as a hologram behind the name.
const HOLO_H = 264;
const HOLO_S = HOLO_H / ROUNDEL.h;
const HOLO_X = W / 2 - (ROUNDEL.w * HOLO_S) / 2;
const HOLO_Y = RECESS.y + (RECESS.h - HOLO_H) / 2;

const clean = (s: string) => s.trim().replace(/\s+/g, " ");

function useFittedSize(text: string, measure: React.RefObject<SVGTextElement | null>): number {
  const [size, setSize] = useState(NAME.size);
  useLayoutEffect(() => {
    const fit = () => {
      const el = measure.current;
      if (!el || !text) return setSize(NAME.size);
      const w = el.getComputedTextLength();
      setSize(w > NAME.maxW ? Math.max(24, (NAME.size * NAME.maxW) / w) : NAME.size);
    };
    fit();
    // The display face arrives after first paint (next/font swaps it in): measure again once it has.
    let live = true;
    document.fonts?.ready.then(() => live && fit());
    return () => {
      live = false;
    };
  }, [text, measure]);
  return size;
}

export function CastPlate({
  firstName,
  surname,
  pouring,
  cast,
  className = "",
}: {
  firstName: string;
  surname: string;
  pouring: boolean;
  cast: boolean;
  className?: string;
}) {
  const first = clean(firstName);
  const last = clean(surname);
  const state = cast ? "cast" : first || last ? "molten" : "empty";

  const svgRef = useRef<SVGSVGElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const m1 = useRef<SVGTextElement>(null);
  const m2 = useRef<SVGTextElement>(null);
  const s1 = useFittedSize(first, m1);
  const s2 = useFittedSize(last, m2);

  // The light follows a fine pointer: azimuth towards it, lower as it moves away.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    if (!matchMedia("(pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lights = svg.querySelectorAll("feDistantLight");
    const holo = svg.querySelector("#wl-holo");
    let frame = 0;
    let px = 0;
    let py = 0;
    const root = rootRef.current;
    const apply = () => {
      frame = 0;
      const r = svg.getBoundingClientRect();
      const dx = px - (r.left + r.width / 2);
      const dy = py - (r.top + r.height / 2);
      // the plate turns a little towards the pointer (at most 9° either way) and its sheen slides to where the light falls
      const clamp = (v: number) => Math.max(-1, Math.min(1, v));
      const nx = clamp(dx / (r.width * 0.9));
      const ny = clamp(dy / (r.height * 1.2));
      root?.style.setProperty("--wl-ry", `${(nx * 9).toFixed(2)}deg`);
      root?.style.setProperty("--wl-rx", `${(-ny * 7).toFixed(2)}deg`);
      root?.style.setProperty("--wl-sx", `${(50 + nx * 45).toFixed(1)}%`);
      root?.style.setProperty("--wl-sy", `${(40 + ny * 40).toFixed(1)}%`);
      const azimuth = (Math.atan2(dy, dx) * 180) / Math.PI;
      const elevation = Math.max(24, 62 - Math.hypot(dx, dy) / 24);
      lights.forEach((l) => {
        l.setAttribute("azimuth", azimuth.toFixed(1));
        l.setAttribute("elevation", elevation.toFixed(1));
      });
      // a hologram's colours slide with the angle you see it from
      holo?.setAttribute("gradientTransform", `rotate(${(azimuth * 0.6).toFixed(1)} 0.5 0.5)`);
    };
    const onMove = (e: PointerEvent) => {
      px = e.clientX;
      py = e.clientY;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const line = (text: string, y: number, size: number, ghost: string, key: string) =>
    text ? (
      <g key={key}>
        <text className="wl-plate__molten" x={W / 2} y={y} fontSize={size} filter="url(#wl-heat)" fill="url(#wl-molten)">
          {text}
        </text>
        <text className="wl-plate__cast" x={W / 2} y={y} fontSize={size} filter="url(#wl-bevel)" fill="url(#wl-metal)">
          {text}
        </text>
      </g>
    ) : (
      <text key={key} className="wl-plate__ghost" x={W / 2} y={y} fontSize={NAME.size} filter="url(#wl-sunk)">
        {ghost}
      </text>
    );

  return (
    <div ref={rootRef} className={`wl-plate ${className}`} data-state={state} data-pouring={(pouring && !cast) || undefined} aria-hidden="true">
      <div className="wl-plate__tilt">
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} focusable="false">
        <defs>
          <linearGradient id="wl-iron" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: "var(--color-iron-hi)" }} />
            <stop offset="0.38" style={{ stopColor: "var(--color-iron)" }} />
            <stop offset="1" style={{ stopColor: "var(--color-iron-lo)" }} />
          </linearGradient>
          <linearGradient id="wl-slab" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0.7" style={{ stopColor: "var(--color-iron-lo)" }} />
            <stop offset="1" style={{ stopColor: "var(--color-iron-deep)" }} />
          </linearGradient>
          <linearGradient id="wl-recess" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0.2" style={{ stopColor: "var(--color-recess)" }} />
            <stop offset="1" style={{ stopColor: "var(--color-recess-deep)" }} />
          </linearGradient>
          <linearGradient id="wl-molten" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0.1" style={{ stopColor: "var(--color-molten-core)" }} />
            <stop offset="0.55" style={{ stopColor: "var(--color-molten)" }} />
            <stop offset="1" style={{ stopColor: "var(--color-molten-deep)" }} />
          </linearGradient>
          <linearGradient id="wl-metal" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0.05" style={{ stopColor: "var(--color-metal-hi)" }} />
            <stop offset="0.6" style={{ stopColor: "var(--color-metal)" }} />
            <stop offset="1" style={{ stopColor: "var(--color-iron-hi)" }} />
          </linearGradient>
          <radialGradient id="wl-spill" cx="0.5" cy="0.62" r="0.6">
            <stop offset="0" style={{ stopColor: "var(--color-molten)", stopOpacity: 0.34 }} />
            <stop offset="1" style={{ stopColor: "var(--color-molten-deep)", stopOpacity: 0 }} />
          </radialGradient>
          <radialGradient id="wl-rivet" cx="0.35" cy="0.3" r="0.8">
            <stop offset="0" style={{ stopColor: "var(--color-metal)" }} />
            <stop offset="0.45" style={{ stopColor: "var(--color-iron-hi)" }} />
            <stop offset="1" style={{ stopColor: "var(--color-iron-lo)" }} />
          </radialGradient>
          <linearGradient id="wl-stream" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" style={{ stopColor: "var(--color-molten-deep)" }} />
            <stop offset="0.45" style={{ stopColor: "var(--color-molten-core)" }} />
            <stop offset="1" style={{ stopColor: "var(--color-molten)" }} />
          </linearGradient>
          {/* the hologram: a foil of the cold light, cream and amber, cut into scan lines */}
          <linearGradient id="wl-holo" x1="0" y1="0" x2="1" y2="1" gradientTransform="rotate(-80 0.5 0.5)">
            <stop offset="0" style={{ stopColor: "var(--color-holo-cold)" }} />
            <stop offset="0.3" style={{ stopColor: "var(--color-holo-cream)" }} />
            <stop offset="0.5" style={{ stopColor: "var(--color-holo-amber)" }} />
            <stop offset="0.72" style={{ stopColor: "var(--color-holo-cold)" }} />
            <stop offset="1" style={{ stopColor: "var(--color-holo-cream)" }} />
          </linearGradient>
          <pattern id="wl-scan" width="8" height="5" patternUnits="userSpaceOnUse">
            <rect x="0" y="0" width="8" height="3" style={{ fill: "var(--color-mask)" }} />
          </pattern>
          <mask id="wl-scan-mask" maskUnits="userSpaceOnUse" x={RECESS.x} y={RECESS.y} width={RECESS.w} height={RECESS.h}>
            <rect x={RECESS.x} y={RECESS.y} width={RECESS.w} height={RECESS.h} fill="url(#wl-scan)" />
          </mask>
          <pattern id="wl-flow" width="12" height="36" patternUnits="userSpaceOnUse">
            <rect x="0" y="0" width="12" height="10" className="wl-plate__flow-streak" />
          </pattern>
          {/* the stream comes out of the dark above: fully there only as it nears the plate */}
          <linearGradient id="wl-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--color-mask)", stopOpacity: 0 }} />
            <stop offset="0.55" style={{ stopColor: "var(--color-mask)", stopOpacity: 1 }} />
          </linearGradient>
          <mask id="wl-stream-mask" maskUnits="userSpaceOnUse" x={W / 2 - 40} y="-40" width="80" height="140">
            <rect x={W / 2 - 40} y="0" width="80" height="84" fill="url(#wl-fade)" />
          </mask>

          {/* Raised: the edge of the alpha, blurred into a slope, lit by one distant light (the pointer moves it). */}
          <filter id="wl-bevel" x="-4%" y="-8%" width="108%" height="116%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceAlpha" stdDeviation="2.4" result="slope" />
            <feSpecularLighting in="slope" surfaceScale="4" specularConstant="0.85" specularExponent="18" result="shine" className="wl-plate__light">
              <feDistantLight azimuth="225" elevation="44" />
            </feSpecularLighting>
            <feComposite in="shine" in2="SourceAlpha" operator="in" result="edge" />
            <feComposite in="SourceGraphic" in2="edge" operator="arithmetic" k1="0" k2="1" k3="0.75" k4="0" />
          </filter>
          {/* Sunk: an inner shadow from the light's side and a thin catch of light on the far lip. */}
          <filter id="wl-sunk" x="-4%" y="-8%" width="108%" height="116%" colorInterpolationFilters="sRGB">
            <feComponentTransfer in="SourceAlpha" result="inverse">
              <feFuncA type="table" tableValues="1 0" />
            </feComponentTransfer>
            <feGaussianBlur in="inverse" stdDeviation="3.5" result="soft" />
            <feOffset in="soft" dx="3" dy="5" result="down" />
            <feFlood className="wl-plate__shade" result="shade" />
            <feComposite in="shade" in2="down" operator="in" result="shadow" />
            <feComposite in="shadow" in2="SourceAlpha" operator="in" result="inner" />
            <feOffset in="soft" dx="-1.5" dy="-2" result="up" />
            <feFlood className="wl-plate__catch" result="catch" />
            <feComposite in="catch" in2="up" operator="in" result="lip" />
            <feComposite in="lip" in2="SourceAlpha" operator="in" result="lipIn" />
            <feMerge>
              <feMergeNode in="SourceGraphic" />
              <feMergeNode in="inner" />
              <feMergeNode in="lipIn" />
            </feMerge>
          </filter>
          {/* Heat: molten metal lights the iron round it. */}
          <filter id="wl-heat" x="-20%" y="-60%" width="140%" height="220%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="near" />
            <feGaussianBlur in="SourceGraphic" stdDeviation="20" result="far" />
            <feMerge>
              <feMergeNode in="far" />
              <feMergeNode in="near" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          {/* The same heat for small things that move (the stream, its splash, the sparks): a region the size of the whole drawing, so
              a blur never meets the edge of a box drawn round a small or moving shape. */}
          <filter id="wl-glow" filterUnits="userSpaceOnUse" x="0" y="-60" width={W} height={H + 120}>
            <feGaussianBlur in="SourceGraphic" stdDeviation="4" result="near" />
            <feGaussianBlur in="SourceGraphic" stdDeviation="12" result="far" />
            <feMerge>
              <feMergeNode in="far" />
              <feMergeNode in="near" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="wl-ground" x="-20%" y="-200%" width="140%" height="500%">
            <feGaussianBlur stdDeviation="12" />
          </filter>
          <clipPath id="wl-stream-clip">
            <path d={`M ${W / 2 - 3} 0 L ${W / 2 + 3} 0 L ${W / 2 + 5} 84 L ${W / 2 - 5} 84 Z`} />
          </clipPath>
          <clipPath id="wl-recess-clip">
            <rect x={RECESS.x} y={RECESS.y} width={RECESS.w} height={RECESS.h} rx={RECESS.r} />
          </clipPath>
        </defs>

        {/* the plate's shadow on whatever it rests against */}
        <ellipse className="wl-plate__ground" cx={W / 2} cy={PLATE.y + PLATE.h + 10} rx={PLATE.w / 2 - 20} ry="12" filter="url(#wl-ground)" />

        <g className="wl-plate__body">
          {/* the plate's thickness: its lower edge, seen because the plate leans back */}
          <rect className="wl-plate__slab" x={PLATE.x} y={PLATE.y + 12} width={PLATE.w} height={PLATE.h} rx={PLATE.r} fill="url(#wl-slab)" />
          <rect x={PLATE.x} y={PLATE.y} width={PLATE.w} height={PLATE.h} rx={PLATE.r} fill="url(#wl-iron)" filter="url(#wl-bevel)" />
          <rect x={RECESS.x} y={RECESS.y} width={RECESS.w} height={RECESS.h} rx={RECESS.r} fill="url(#wl-recess)" filter="url(#wl-sunk)" />
          <rect className="wl-plate__spill" x={RECESS.x} y={RECESS.y} width={RECESS.w} height={RECESS.h} rx={RECESS.r} fill="url(#wl-spill)" />

          {/* the Imperial Entrepreneurs roundel, a hologram in the back of the recess: a soft halo, then the foil in scan lines */}
          <g className="wl-plate__holo" clipPath="url(#wl-recess-clip)">
            {/* filter and mask sit on plain groups: their regions are in the plate's units, not the scaled roundel's */}
            <g className="wl-plate__holo-halo" filter="url(#wl-glow)">
              <path d={ROUNDEL.d} fillRule="evenodd" fill="url(#wl-holo)" transform={`translate(${HOLO_X} ${HOLO_Y}) scale(${HOLO_S})`} />
            </g>
            <g className="wl-plate__holo-foil" mask="url(#wl-scan-mask)">
              <path d={ROUNDEL.d} fillRule="evenodd" fill="url(#wl-holo)" transform={`translate(${HOLO_X} ${HOLO_Y}) scale(${HOLO_S})`} />
            </g>
          </g>

          {RIVETS.map(([cx, cy]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="8" fill="url(#wl-rivet)" filter="url(#wl-bevel)" />
          ))}

          {/* the sprue: where the metal goes in */}
          <ellipse className="wl-plate__sprue" cx={W / 2} cy={PLATE.y + 14} rx="17" ry="7" filter="url(#wl-sunk)" />


          <g className="wl-plate__name" textAnchor="middle" clipPath="url(#wl-recess-clip)">
            {line(first, NAME.line1, s1, "Your", "first")}
            {line(last, NAME.line2, s2, "name", "last")}
          </g>

          {/* measuring copies at the full size, never painted */}
          <g className="wl-plate__measure">
            <text ref={m1} fontSize={NAME.size}>
              {first}
            </text>
            <text ref={m2} fontSize={NAME.size}>
              {last}
            </text>
          </g>
        </g>

        {/* the stream from the ladle into the sprue, and the glow where it lands */}
        <g className="wl-plate__stream" mask="url(#wl-stream-mask)">
          <g clipPath="url(#wl-stream-clip)" filter="url(#wl-glow)">
            <rect x={W / 2 - 6} y="0" width="12" height="84" fill="url(#wl-stream)" />
            <rect className="wl-plate__flow" x={W / 2 - 6} y="-36" width="12" height="120" fill="url(#wl-flow)" />
          </g>
        </g>
        <ellipse className="wl-plate__splash" cx={W / 2} cy={PLATE.y + 14} rx="15" ry="5" fill="url(#wl-molten)" filter="url(#wl-glow)" />

        {/* no filter on the sparks: a filter region round shapes that have all faded out can paint as a black box in Chrome */}
        <g className="wl-plate__sparks">
          {SPARKS.map(([dx, dy, delay], i) => {
            // a short streak pointing the way it flies, longer for the faster ones
            const len = Math.hypot(dx, dy);
            const tail = 14 + (len / 260) * 16;
            const x = W / 2 + (i % 5) * 14 - 28;
            const y = NAME.line1 + 6;
            return (
              <g key={i} className="wl-plate__spark" style={{ "--dx": `${dx}px`, "--dy": `${dy}px`, "--d": `${delay}ms` } as CSSProperties}>
                <line className="wl-plate__spark-glow" x1={x} y1={y} x2={x - (dx / len) * tail} y2={y - (dy / len) * tail} strokeWidth={(i % 3 === 0 ? 5 : 3.6) * 3} />
                <line x1={x} y1={y} x2={x - (dx / len) * tail} y2={y - (dy / len) * tail} strokeWidth={i % 3 === 0 ? 5 : 3.6} />
              </g>
            );
          })}
        </g>
      </svg>
      {/* the light on the plate's face, sliding with the pointer: a soft sheen laid over the metal (see waitlist.css) */}
      <span className="wl-plate__sheen" />
      </div>
    </div>
  );
}
