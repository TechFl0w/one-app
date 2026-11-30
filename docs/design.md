# Design

Visual system: **Ledger** (`docs/design-screens/Ledger.html`, the reference for look and components:
Today, record page, new-booking modal, calendar, phone, component sheet; light and dark).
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
| accent (forest) | `#17694F` | `#4FB98E` | primary actions, active state |
| accent-tint / on-accent | `#E8F1EC` / white | `#163027` / `#07130E` | selected chips / text on accent |
| ok · info · warn · bad | `#17694F` `#2C5AA8` `#A0660A` `#B4352A` | lifted versions | status only, never decoration |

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

## Shell
Business switcher · sidebar of modules (renamable, reorderable, hideable) · main page (block grid) ·
"Ask the assistant" panel available on every page · Edit mode bar (Done / Discard).

## Must work on phone
Owners use it between clients: responsive, installable (PWA), push notifications for approvals and alerts.
