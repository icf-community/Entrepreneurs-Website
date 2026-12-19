# The waiting list (`/waitlist`)

The page the landing page's "Join" buttons lead to until Foundry opens to everyone. It is deliberately not built like the rest of the app:
it has one object, and the object is the point.

## The idea

A foundry casts metal. The page is a cast-iron nameplate (`components/waitlist/CastPlate.tsx`) and the visitor's name pours into its
recess as they type it: molten, fed by a thin stream from above while a name field has focus. When they join, a handful of sparks leave
the letters, the plate takes the blow, and the letters cool to polished metal. Behind the name, in the back of the recess, the Imperial
Entrepreneurs roundel floats as a hologram: a foil of the cold light, cream and amber, cut into scan lines, whose colours slide as the
pointer moves (the same pointer that moves the light). The place someone holds in the list is never shown.

## How it is drawn

- **SVG with real light.** The bevels are `feSpecularLighting` from one `feDistantLight`; on a mouse or trackpad the light follows the
  pointer across the whole page (azimuth towards it, lower as it moves away), so the edges catch it as you move. Nothing moves with it.
- **Raised and sunk.** `#wl-bevel` raises the plate, the rivets and the cast name; `#wl-emboss` is the same light with a shorter slope for
  the small lettering, so it stays sharp; `#wl-sunk` is an inner shadow with a catch of light on the far lip, for the recess, the sprue and
  the empty mould's "Your name".
- **Heat.** `#wl-heat` (and `#wl-glow` for the small moving things, on a region the size of the drawing) is the molten metal lighting the
  iron round it. It is the material's own light, the only glow on the page.
- **Colours** are the material tokens (`7c` in `tokens.css`: iron, metal, molten). Nothing else may use them.
- **Names fit.** Each line is measured at full size and shrunk only when it would run past the recess; measured again once the display face
  has loaded.

## The page round it

Quiet on purpose: the plate is the only light. Funnel Display at 600 for the headline (no thin display type here), Host Grotesk at body
size for everything else, labels in primary ink, the plain Lumen fields with one signature (a focused field shows the pour: a molten line
along its foot, in place of the usual halo), and the one cream button with no halo.

## Motion

The stream's streaks run only while it pours; the cooling is an opacity cross-fade (2.8 s); the sparks and the blow happen once. Under
reduced motion the stream stands still, there are no sparks and no blow, and the letters set at once.
