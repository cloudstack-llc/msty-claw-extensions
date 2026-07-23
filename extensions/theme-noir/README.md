# Noir

A black-and-white detective film for your app: deep grayscale, dramatic depth, and a single spotlit accent.

## What it does

Noir reskins the whole app as a film noir frame. The palette is built from near-black and newsprint grays, lit by one accent color you choose: gold, blood, or ice. A smoky dark mode and a high-key light mode each ship with their own cinematic artwork, complete with venetian-blind shadows and film grain. You can dial the grain, the drop-shadow depth, the corner sharpness, and the interface font to taste, so the look ranges from a hard-cut crime drama to a softer, quieter cut.

## Where it shows up

Appears in Settings > Appearance as a selectable theme named Noir. Its options live in the theme's settings, under "Noir options."

## How to use it

1. Open Settings > Appearance and select Noir.
2. Open the theme's settings to adjust the spotlight color, depth, grain, font, and edges.
3. Switch your app between light and dark mode as usual. Noir provides both, each with its own background artwork.

## Settings

- Show grain: turns the venetian-blind shadow and film-grain artwork on or off.
- Grain strength: how strong the grain artwork reads, from 0 to 100. Shown only when grain is on.
- Spotlight: the one accent color in the frame. Gold, Blood, or Ice. This drives the primary color, focus rings, and text selection.
- Depth: the cinematic drop-shadow under the composer and menus. Soft, Sharp, or Hard.
- Font: the typeface for the whole interface. Inter, Work Sans, Playfair Display, Libre Baskerville, or Cinzel. All options load automatically.
- Edges: how square the frame feels, from hard-cut (Cut) to gently rounded (Rounded), with Clean in between.

## Permissions

- `themes.provide`: lets the extension add the Noir theme you can apply in Settings.

## How it's built

A pure theme extension: a single `themes` contribution (`id: "noir"`) in `manifest.json`, no JavaScript entry point and no host API calls.

- Token map: `tokens` defines per-mode (`dark`/`light`) values for app surfaces, text, and accent colors. It leans on `color-mix(in oklch, ...)` for translucent sidebar, assistant, and composer surfaces, and references core variables like `var(--card)` and `var(--border)` so derived surfaces track the base palette. Single-value tokens (radii, backdrops) apply to both modes.
- Fonts: `font.google` lists the Google Fonts to fetch (Inter, Work Sans, Playfair Display, Libre Baskerville, Cinzel, JetBrains Mono with their weights), while `font.ui`, `font.serif`, and `font.mono` set the CSS font stacks.
- Background artwork: `assets.backgroundImageDark` / `backgroundImageLight` point at `static/noir-dark.jpg` and `static/noir-light.jpg`; `previewImage` uses the dark shot.
- Settings bindings: the `settings.schema` properties drive live CSS variables through `x-msty-theme`. Each control maps an enum or value to one or more variables: the spotlight enum rewrites `--primary`, `--ring`, and `--selection`; depth rewrites the `--composer-shadow*` and `--popover-shadow` variables; the font picker rewrites `--font-sans`; and edges rewrites `--radius`. The grain toggle binds `--app-background-image` (using the `{{backgroundImage}}` placeholder) and `--app-bg-overlay`, and the grain slider binds `--app-background-opacity` with a `calc({{value}} / 100)` expression. Control hints like `x-msty-control: "segmented"` / `"slider"`, `x-msty-order`, `x-msty-enum-labels`, and `x-msty-visibleWhen` (hiding grain strength unless grain is on) shape how the options render.
- Static `variables`: fixed `--pill-radius`, `--composer-radius`, `--bubble-radius`, `--popover-radius`, and a default per-mode `--selection`.
