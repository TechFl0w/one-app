# Design

Visual system: **Ledger in Teal and Sand.** Ledger (`docs/design-screens/Ledger.html`) is the reference
for look and components: Today, record page, new-booking modal, calendar, phone, component sheet; light
and dark. The approved brand ("Final · Teal and Sand", Dec 13) changes its forest accent to teal and
adds the Tailor Waves mark, fabric and brand type (below).
Older layout mockups in `docs/design-screens/` still describe layout and copy, but their styling (pills,
20px cards, Plus Jakarta) is superseded by Ledger. They use a canvas runtime, so read the markup.

Files: Main (AI builder) · Salon (nail salon calendar) · Mechanic (bay board) · Ornaments (orders) ·
EditMode · NewBoard (new page) · ConnectStripe · Connections · LayoutEditor · LayoutVariants · Ledger

## Look: Ledger
Precise and calm: thin lines instead of shadows, tight corners, real type hierarchy, figures that line up.
Tokens live in `src/app/globals.css`; use them (`bg-card`, `text-muted`, `border-line`…), never hex values.

| Token | Light | Dark | Use |
|---|---|---|---|
| ground | `#FAFAF8` | `#111312` | page background |
| rail | `#F4F3EF` | `#0C0E0D` | sidebar |
| card | `#FFFFFF` | `#171A18` | cards, inputs, modals |
| line / line-soft | `#E7E5DF` / `#F0EFEB` | `#282C29` / `#1F2321` | borders / row dividers |
| ink / muted / faint | `#18191A` / `#6A6862` / `#9B9890` | `#E9EAE6` / `#9A9E98` / `#6D716B` | text levels |
| accent (teal) | `#0E4F63` | `#5BB8CC` | primary actions, active state |
| accent-tint / on-accent | `#E3EFF2` / white | `#12323C` / `#07161B` | selected chips / text on accent |
| sand | `#E6D5B8` | `#2B2822` | the second cloth: fabric, onboarding |
| thread (coral) | `#FF8A6B` | `#FF9E85` | stitches and small highlights only, never text |
| ok · info · warn · bad | `#17694F` `#2C5AA8` `#A0660A` `#B4352A` | lifted versions | status only, never decoration |

- **Brand type:** Inter Tight 600 for brand headlines and the wordmark (`font-display`), with one or
  two words in Instrument Serif italic (`font-serif`): "Your business, *made to measure.*" The
  wordmark is always "Tailor" in Inter Tight + "Waves" in Instrument Serif italic (`Wordmark`).
- **Type:** Inter (UI) and Geist Mono for figures (money, times, counts: the `num` utility). Page title
  22px semibold, section titles 13–14px semibold, body 14px, labels 12–13px muted (sentence case).
- **Shape:** cards 8px, buttons/inputs 6px, badges 4px. `rounded-full` only for avatars, dots and switches.
- **Depth:** cards get a 1px border, no shadow. Only floating things (modals, menus, toasts) get `shadow-pop`.
- **Buttons:** primary = accent fill; secondary = card with border; quiet = text only. 6px corners, medium weight.
- **Badges:** small square-cornered tint of the choice's colour, with a 6px square dot; text mixed towards ink.
- **Figures strip:** KPI numbers in mono, label above in muted, no coloured bars on cards.
- **Light and dark:** both are first-class. Each person picks Light / Dark / Match device (sidebar footer;
  stored per device). Customer-facing pages (website, booking, shared documents) stay light.
- **Ledger is the default, not a cage.** Owners change the look in Settings › Appearance (accent colour,
  text and heading font, corners, button shape, menu position, reset to standard) or by asking the
  assistant (`setTheme`, e.g. "match our shop's colours"). Both write the same blueprint theme through a
  change set, so it's logged and undoable. Light mode uses all theme colours; dark mode keeps its own
  palette and carries only the accent over, lifted so it reads on dark. Every screen must therefore use
  tokens, never fixed colours, fonts or radii.
- No purple, no gradients, no accent bars on cards.
- **Connected apps show their own icon.** Every integration card, list row and catalog tile uses
  `AppIcon` (`src/components/ui/AppIcon.tsx`): the brand's mark on its brand colour, so owners spot
  Instagram or Stripe at a glance. These are the only fixed colours allowed. A new integration adds its
  mark to `appMarks.ts` (from simple-icons); things with no brand (Email, Website, an export) pass a plain
  `fallback` icon.
- **Every click answers.** Press a button and it shows it's working (a spinner in its place, no double
  presses), then a tick when it worked or a red shake when it didn't; a network or server error also gets
  a toast. Copy buttons tick and toast "Copied". Links light a thin bar at the top while the page loads.
  `ClickFeedback` (root layout) does this for every button by watching the requests a click starts
  (`src/lib/clickFeedback.ts`), so new screens get it for free. Opt out with `data-no-feedback` only where
  a screen shows its own progress. For a note after an action, call `toast()` from `@/components/ui/ClickFeedback`.

## Brand: mark and fabric
`src/components/brand/Brand.tsx`, drawn from `src/brand/` (the mark's paths come from the approved design).
- **Mark** (`BrandMark`, `Logo`): teal denim twill sewn to sand linen along a pinked wave, top-stitched in
  coral above the seam and teal below. Below 40px the stitches drop out and the teeth get bigger (simple
  mark; also the browser-tab icon). Clear space at least a quarter of its width. Never recolour the
  fabrics or draw the wave as a plain line.
- **Fabric** goes on the welcome banner (`FabricBanner`, used by the page header block), the mark and the loader (`StitchLoader`). Text on fabric is light
  (`text-on-fabric`); buttons on it turn sand cloth (`on-fabric`).
- **Cloth in the app.** The app always wears Tailor Waves' look, whatever colours a business picks (those
  style only its website and booking page). `ThemeStyle` renders a hidden `#tw-cloth` marker and `globals.css` (`:root:has(#tw-cloth)`) turns on: main buttons in teal
  twill with a sand stitch (`btn-primary`), sand-cloth buttons (`btn-sand`), stitched tick boxes, switches
  with a sewing-button knob (`.tw-switch`), stitched progress fills (`.tw-progress-fill`), dashed coral
  focus rings, the coral running stitch (`.tw-stitch-x`: the calendar's now line, the menu's open page),
  a pinked swatch in empty states and the stitched loader on page loads. Without the marker every one
  of these falls back to plain Ledger, so customer pages (website, booking, documents) never change.
  Reading text and fields stay flat; coral is thread only, never text.
- **Sewing icons** (`src/components/brand/SewingIcons.tsx`, lucide-style): needle for Edit and New chat,
  unpicker for Undo, scissors (lucide) for delete, stitched tick for "sewn in", spool for Settings, tape
  measure for Analytics, sewing button for the booking page. Owner app only; customer pages keep lucide.
- A business that picks its own accent gets a plain card header and plain Ledger controls instead: the
  fabric is Tailor Waves' own.
- **Images** (PNG, drawn from the same paths): the share card for tailorwaves.com
  (`src/app/welcome/opengraph-image.png`, 1200×630) and the home-screen icon (`public/tw-apple-icon.png`,
  180×180, full-bleed: iOS rounds it). Not `/apple-touch-icon.png`: that path is fetched on every host,
  business domains too. The tab icon is the SVG route plus PNGs (`public/tw-icon-32|192|512.png`) for
  browsers that don't show SVG, and `public/tw-favicon.ico` (16/32/48), which `/favicon.ico` sends on
  our own hosts only. Redraw them with `scripts/draw-icons.py` when the mark changes; never hand-edit the colours.

## Shell
Business switcher · sidebar of modules (renamable, reorderable, hideable) · main page (block grid) ·
"Ask the assistant" panel available on every page · Edit mode bar (Done / Discard).

## Must work on phone
Owners use it between clients: responsive, installable (PWA), push notifications for approvals and alerts.
