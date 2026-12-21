"use client";

import { useSyncExternalStore } from "react";
import { currentTheme, subscribeTheme, toggleTheme, type Theme } from "@/lib/theme";

// ════════════════════════════════════════════════════════════════════
// Foundry · ThemeToggle (Lumen)
//
// The quick switch between the two skies: a 44 px ring like every icon
// button, drawn with the sky it would take you to (a sun by night, a moon by
// day), each with the family's one opening (the sun's disc breaks where a ray
// leaves it, the moon's tip is left open). Pressing it opens the other sky
// out of the button (lib/theme.ts); going back to the device's own sky puts
// the page back to following the device. Settings has the full choice
// (ThemeChoice). The drawings turn over in components.css (.lm-theme).
//
// The server cannot know the sky, so it renders the night's switch and the
// client corrects it on its first render (useSyncExternalStore's server
// snapshot), with no hydration mismatch.
// ════════════════════════════════════════════════════════════════════

const serverTheme = (): Theme => "dark";

export function ThemeToggle({ className = "" }: { className?: string }) {
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, serverTheme);
  const label = theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme";
  return (
    <button
      type="button"
      className={`lm-iconbtn lm-theme ${className}`}
      data-sky={theme}
      aria-label={label}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        toggleTheme({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }}
    >
      <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <g className="lm-theme__sun">
          <path d="M15.2 10.15A3.7 3.7 0 1 1 13.27 8.52" />
          <path d="M18.3 12h2.3M16.45 16.45l1.63 1.63M12 18.3v2.3M7.55 16.45l-1.63 1.63M5.7 12H3.4M7.55 7.55 5.92 5.92M12 5.7V3.4M16.45 7.55l1.63-1.63" />
        </g>
        <g className="lm-theme__moon">
          <path d="M11.1 4.05A8 8 0 1 0 19.95 12.9 6.6 6.6 0 0 1 10.58 5.46" />
        </g>
      </svg>
    </button>
  );
}
