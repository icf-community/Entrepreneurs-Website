"use client";

import { useSyncExternalStore } from "react";
import { currentChoice, setThemeChoice, subscribeTheme, type ThemeChoice as Choice } from "@/lib/theme";
import { Radio } from "./Radio";

// ════════════════════════════════════════════════════════════════════
// Foundry · ThemeChoice (Lumen)
//
// The whole choice of sky, for Settings: follow the device, or always the
// day, or always the night. Three radio cards in one named group; choosing
// one changes the page at once (lib/theme.ts) and is remembered on this
// browser. The quick switch in the rail (ThemeToggle) only flips between the
// two skies; this is where a member goes back to following their device.
// ════════════════════════════════════════════════════════════════════

// The labels say it all: no line under each.
const OPTIONS: { value: Choice; label: string }[] = [
  { value: "system", label: "Match my device" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function ThemeChoice() {
  const choice = useSyncExternalStore(subscribeTheme, currentChoice, (): Choice => "system");
  return (
    <fieldset className="lm-themechoice">
      <legend className="sr-only">Theme</legend>
      {OPTIONS.map((o) => (
        <Radio
          key={o.value}
          card
          name="theme"
          value={o.value}
          checked={choice === o.value}
          onChange={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setThemeChoice(o.value, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
          }}
          label={o.label}
        />
      ))}
    </fieldset>
  );
}
