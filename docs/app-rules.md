# App rules

Defaults every screen the assistant builds follows, so a generated app is usable right away.
The owner can ask for something else; the rules are in the owner agent's prompt
(`src/agent/ownerAgent.ts`, "App rules") — keep this file and that section in sync.

- **Add and edit in a modal.** "Add …" opens `openRecordForm({ table, fields, defaults })`; edit
  opens it with `recordId`. Standard pages get a "+ New …" button at the top right by themselves.
  No permanent add forms on a page (no "form" block for adding), no separate add pages — even when a
  screenshot being recreated shows one. Inline `RecordForm` only when the design is the form.
- **Sensible forms:** name/title first, required fields early, at most ~8 fields, prefilled from
  context (the client/room/date being viewed).
- **Edit and delete everywhere:** every record shown can be opened, changed and deleted (the
  record pop-up has Delete; amount changes are confirmed by Tailor Waves). Standard tables too.
- **Rows open details.** Clicking a row or card shows the record. No dead buttons or links.
- **Interaction:** everything clickable is a button or link (never `onClick` on a div, image or
  row), shows the hand cursor, has a hover state and a keyboard focus ring, looks switched off when
  disabled, and the selected item stands out. The sandbox frame gives buttons, links and any other
  element with an `onClick` the hand, a not-allowed cursor when disabled and a focus ring by itself
  (`INTERACTION_CSS` in `src/components/sandbox/srcdoc.ts`, `markClickable` in the runtime); hover
  states are the screen's own job and are checked.
- **Every press answers.** A button whose click starts work (kit calls, saving, a server request)
  shows a spinner and can't be pressed twice until it ends, then a tick, or a red shake when it failed
  or was refused; copying shows "Copied". This comes by itself, in the app and in the sandbox frame
  (`src/lib/clickFeedback.ts`), so screens don't build their own; they still say why something was refused.
- **Lists:** search when there can be more than ~10 items, a sensible default sort, a friendly
  empty state with the add button, a spinner while loading.
- **Formatting:** statuses/choices as coloured badges (option colours), money with
  `formatMoney`, dates with `formatDate`, links with `recordLabel` — never raw ids.
  An amount that isn't known yet shows as — / "No price yet", never 0 (`formatMoney(null)` gives
  —; `formatMoney(amount, "USD")` for a record priced in another currency).
- **Quantities:** things bought, used up or sold in amounts (parts, materials, supplies, order
  lines) have Quantity, Unit when amounts vary, a price each and a Total formula
  (`round(coalesce(qty, 1) * price, 2)`); totals add up Total. Shown as "5 gallon" beside the
  price each and the total. The data-rule check flags a parts or materials table with a price
  and no quantity.
- **Real data:** totals and counts from records, never hardcoded; sample data goes in records.
- **Safe changes:** deleting via `records.remove` (Tailor Waves confirms); feedback via toast; lists
  refresh themselves.
- **One primary action** per screen, top right; destructive actions secondary and red.
- **Phones:** columns stack below `md`, tables become cards or scroll, tap targets ≥ 40px.
- **Business rules in the data:** derived/synced values (a room's status from its tenant, an
  open-maintenance flag, totals) are rollup/formula fields or automations — never block code that
  updates other tables, which tables, imports and the API would bypass.
- **Hierarchy:** records always show their parent for context (rooms with their building, tenants
  with room and building). Lists group by parent or show it in a column; details show the path
  (Building › Room). Children link to their parent rather than copying names.
- **Plain language:** the assistant talks about what the owner will notice, never about code,
  functions, fields or automations; work that waits on a confirmation continues by itself.
- **Ids, not labels:** compare choices to option ids, never label text.
- **Inputs:** only the kit's Select / DateTimeInput (never native, never hand-made popovers).
- **Files:** photos, agreements, receipts are file fields. Forms upload them; screens show them
  with `FileImage` (thumbnails in lists, large in details, a grid for photo collections).
- **It works, not just looks right:** every add form can be completed (required fields included,
  files too), every button does something, and whatever the owner adds shows up afterwards.

Checked in code before a screen is saved (`src/codegen/standards.ts`): inline forms, add forms
missing a required field, file inputs that don't upload (errors); labels compared as text, child
records without their parent, file fields never shown, clickable divs or images, clickable things
without a hover state or set to the plain arrow (warnings back to the assistant).
