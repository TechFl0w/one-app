# Generated code

The AI can write code for a business, not only configure building blocks: custom screens and
whole pages, public websites, and server functions that run automations and call outside APIs.
Building blocks stay as ready-made parts the AI can reuse.

What does not change: the data model (tables, records, RLS, audit log), change sets with
preview → keep / undo, and confirmations for risky actions — decided by our code, never by
generated code.

## Where code lives

Generated code is part of the blueprint (`components[]`, later `functions[]`), so it is versioned,
diffed and undone like any other change. Each entry keeps the TypeScript **source** the AI wrote
and the **compiled** JavaScript our server produced from it. The AI never supplies compiled code.

```jsonc
"components": [{ "id": "cmp_booking_hub", "label": "Booking hub",
  "source": "import { useRecords, Card } from \"@one/kit\"; export default function …",
  "compiled": "…" }]
```

A page shows a component with a `custom` block: `{ type: "custom", options: { component: "cmp_…", props: {…} } }`.
A page whose only block is a full-width custom block is a fully custom page.

## Compiling

`src/codegen/compile.ts` (server only): TypeScript type-checks the source against the kit's
declarations (`src/codegen/kitTypes.ts`), then transpiles TSX → CommonJS. Only `react` and
`@one/kit` may be imported. Errors go back to the AI, which fixes and retries before anything is
shown to the owner. Size limits keep bundles small.

## Browser sandbox (screens, pages, websites)

- Rendered in `<iframe sandbox="allow-scripts">` (no `allow-same-origin`): the frame gets an opaque
  origin, so it cannot read our cookies, session or the app's DOM.
- CSP inside the frame: scripts only from our `/sandbox/` files, `connect-src 'none'` (no network).
  Pictures: our origin, data/blob, and the platforms' own thumbnail hosts (`MEDIA_IMAGE_HOSTS`:
  YouTube, Instagram/Facebook, TikTok, Vimeo CDNs), so a post list can show thumbnails. Not any https
  address: an image request could carry record data out.
- Outside links: `<a href="https://…">` (and `mailto:`/`tel:`) or `openLink(url)` ask the host
  (`link.open`), which opens a new tab. A click opens it straight away; a link the screen opens by
  itself is shown to the owner first (the host checks `navigator.userActivation`).
- The runtime (`public/sandbox/runtime.js`, built by `scripts/build-sandbox.mjs`) contains React,
  the kit and Tailwind (browser build), and is cached across businesses. A component is a few KB.
- The only way out is `postMessage` to the host. The host (`SandboxFrame`) checks every request and
  runs it as the signed-in user (RLS applies) — or against the demo store. Risky requests (delete)
  show Tailor Waves' own confirmation outside the frame.
- The frame reports its height; the host sizes it. A crash shows an error inside that block only.

## Websites in any look

The public website (`blueprint.site`) has quick fixed sections (hero, services, team…) and
**custom sections**: `{ type: "custom", component: "cmp_…", props?, images?, fonts? }`, written by the
assistant with `write_component` + `site: { section, wholePage?, after?, images?, fonts? }`. With
`wholePage` the component is the whole site and `site.chrome: "none"` hides Tailor Waves' top bar and
footer, so a design (e.g. a landing page mockup) is reproduced as it is, not squeezed into templates.
To change one part (the owner's comment on the header, a button), the assistant uses `edit_component`
(exact find/replace edits, compiled and checked like `write_component`) instead of rewriting the
page; `read_component` returns the whole source (up to 60,000 characters), never a cut-off one.
Website components skip the app's screen rules (exact colours, their own Google Fonts) and use:

- `useSite()`: only what the public site already shows — business details, live services/prices,
  team, hours, and the section's own photos (signed URLs). No records: they can't read or write data,
  except `lists`: tables the owner shows on the website (`site.lists`, Website › Settings › Shown on the
  website), loaded live on every page view. Only the listed fields go out, only records the list's
  `show` rule lets through (a "Show on website" tick box, or chosen choice/status options), and links
  keep only ids the linked list shows. Practitioners, fees, menus and products live in the app's tables
  and the website reads them from here, so editing a record in the app changes the site
  (`src/engine/siteLists.ts`). A section's saved search copy is keyed on what the lists show, so a
  changed price never stays in an old copy.
- `sendContact({ name?, email?, phone?, message? })`: the same contact form as the standard site (adds a lead). The page around the section runs the Cloudflare Turnstile check for it (`src/components/site/useHumanCheck.tsx`), so every generated form is covered without code of its own.
- `SiteText` / `SitePhoto` (website components): every word a visitor reads sits in `<SiteText id>` and
  every photo in `<SitePhoto id src alt>`, so the owner changes them in the editor (Website › Pages:
  click to type; click a photo for the picker). The owner's words and photos live on the custom
  section (`content`, `slots`, by id) and reach the frame as `useSite().content` / `.slots`; the code's
  own words show until then. `useSiteText` / `useSitePhoto` / `sitePhotoSpot` cover alt text, background
  photos and library props. `write_component` refuses a website section with words outside SiteText
  (`codegen/siteText.ts`); a library part gets a warning.
- `useSiteItems(id, items)` / `siteItem(id, key)` (website components): repeating items (cards, seasons,
  steps) the owner adds to, removes from and reorders in the editor (a small bar over each item: move,
  "+ Copy", "Remove"). The owner's order is the section's `order` (by id, item keys: "2" is the code's
  second item, "c2x1" a copy of it; `src/sandbox/siteItems.ts`). Item ids carry the key
  ("season_" + key + "_title"), so a copy starts with the item's words and keeps its own after.
- `trackEvent(name)`: counts a moment that isn't a click ("Quiz started"); every link and button click is
  counted automatically (kind + visible text), once per visitor per visit. Shown on Landing pages; the
  assistant reads it with `site_activity`. Generated code never builds its own visitor counters.
- Links: `#id` scrolls the visitor's page to that element, `#book` opens booking, `tel:`/`mailto:`/`https:` work.

The host is `SiteFrame` (no records bridge; `allow-scripts allow-forms`, CSP `form-action 'none'`,
images from `https:`). Visitors get only the compiled code of the site's own sections (`siteCode`).
The self-check pictures it in Settings › Website.

- **Full page:** a whole-page site (`chrome: "none"`, one custom section) is a full-screen frame that
  is the visitor's scrolling window, so sticky headers and `#anchor` links work inside it.
- **Search engines and first paint:** whenever Settings › Website shows a section whose saved copy
  is missing or old, the preview asks the frame for its rendered HTML and saves it
  (`saveSiteSnapshot` → `site_snapshots`). The server sanitizes it (`engine/siteSanitize.ts`: no
  scripts, style elements, frames, handlers or `javascript:`), and keeps it only for the section's
  current version (`key` = hash of code, CSS, props, photos, fonts). Photos are stored by path and
  re-signed when served. The public page renders it as real HTML in a declarative shadow root
  (styles isolated) with the section's CSS; the live frame covers it once running, and it stays as
  the fallback if the section fails.

### Website library

One source for the site's look (Settings › Website › Library), so new pages match and a redesign
lands everywhere at once.

- **Style** (`site.style`): colours by role (brand, dark, background, soft, text, highlight), heading
  and body fonts, corner radius and button shape. The sandbox turns it into `--site-*` CSS variables
  behind Tailwind classes (`bg-site-brand`, `text-site-text`, `font-site-heading`,
  `rounded-site-button`, …) that fall back to the business theme. Saved from the Library tab
  (`saveSiteStyle`) or `setSite`; the assistant's `setSite` keeps the saved style when it leaves it out.
- **Parts**: a website component with `library: { kind, name, description }`. Other website
  components `import { Name } from "@site/library"`; the compiler checks the names against the
  library and records them in `uses` (parts may use parts, no loops; app screens can't). Changing a
  part changes every page that imports it (`partUsage` lists them).
- **Speed:** `siteCode` sends each section only the parts it uses (transitively), compiled, and the
  sandbox loads them lazily. A section without parts is sent exactly as before.
- **Search copies:** a section's snapshot key covers its parts' code and the style, so changing either
  makes the copies of the pages that use them old; sections without parts or style keep their old key.

### Website drafts

Changes worked out before they go live, for sites people already visit.

- **Preview first:** once a website is published, every change to its words, pages, lists or website
  components waits in the draft, whoever makes it (the editors, the assistant, AI apps).
  `routeSiteChanges` (`engine/sitePreview.ts`) runs in `commitChangeSet`, the one path every change
  takes: it starts a draft when there's none and moves the website part of the change into it; app
  changes in the same change set apply live. Not routed: a hidden website, settings (published or
  hidden, tracking, icon), undo, system changes, changes that already manage the draft (publish,
  drop) and Website › Versions restores (`{ live: true }`). The assistant says the change is in the
  preview; the chat shows the preview link and Publish (`SitePreviewCard`), and `publish_website`
  (risky: the owner confirms) publishes when the owner asks in words.

- **Where:** `site.draft` (`SiteDraft`): a full copy of the site content, the website components that
  differ from the live ones, the theme when it changes, `from` (the version it started from), `rev`
  and `checked` (a fingerprint per page of what the owner looked over). Op `setSiteDraft` (safe,
  undoable); `setSite` keeps an open draft, so the assistant's changes don't wipe it.
- **Editing:** Pages and Design show `draftBlueprint(bp)` (the draft laid over the live setup). The
  editors send their usual ops; `saveSiteDraft` applies them to that virtual setup (checked like any
  change) and folds the result back with `draftFromVirtual`. Website components changed while a
  draft is open live in `draft.components`; `read_component` and `edit_component` read that version. Settings (published or hidden, tracking, icon, domain) always change the live site.
- **Check and publish:** every page the draft adds, changes or removes, shown as the draft makes it
  and as it is live; each changed page needs "Looks good" (changing it again needs a new look). A
  style or theme change touches every page. `publishOps` makes it live in one change set (one undo
  puts the old site back) and keeps the live settings. The check view warns when the live site
  changed after the draft started (Landing pages, the assistant).
- **Visitors and the browser** never get the draft: `publicSite` and `forBrowser` drop it.
- **Versions:** Settings › Versions lists changes to the live site (`siteVersions`); `restoreSite`
  puts an older one back as a new change, keeping today's settings and any open draft.

### Landing pages

`site.pages[]`: `{ id: "lp_…", slug, title, description?, image?, sections, chrome?, noindex?, endsOn? }`, at
`/s/<site>/<slug>` (or `<site>.tailorwaves.site/<slug>`). Ops `putSitePage` / `removeSitePage` (safe,
undoable); `write_component` with `site.page` designs one (a new page is made). Section ids are unique
across the whole site. Each page has its own title, link-preview text and picture (`/s/<site>/og?page=…`
redirects to a freshly signed photo, because social apps fetch it whenever they like). Forms send the
page and the visitor's `utm_*` tags; the lead gets them in a "Source"-like field or under its message.
Visits (counted by the visitor's browser, once per session) and leads per page per day are in
`site_page_stats`; Settings › Website › Landing pages shows the last 30 days and copies tagged links.
`endsOn` (a date) ends an offer: from the day after, in the business's timezone, the page shows an
"offer has ended" view with links home and to booking, and isn't indexed. It's computed when the page
is read (`offerState`), never stored. Pages can be duplicated (new slug and section ids, no end date)
and the share dialog has a QR code for flyers (tagged `utm_source=flyer`).

### Ad tracking

`site.tracking`: `{ metaPixel?, googleTag?, googleAdsConversion?, tiktokPixel?, askConsent? }` — ids only,
each checked against its platform's exact format, so nothing else can reach the page's scripts. Set in
Settings › Website › Ads & tracking (or by the assistant with `setSite`). `SiteTracking` loads the
platforms' scripts on the website, its landing pages and the booking page (never in the editor or the
demo) and sends a page view; `track("lead")` after a contact form (built-in or a custom section's
`sendContact`) and `track("booking")` after a booking (or a paid deposit) send Lead / generate_lead /
Lead and Schedule / book_appointment / Schedule, plus the Google Ads conversion. No visitor details are
sent. With `askConsent` (on unless turned off) nothing loads until the visitor accepts; the choice is
kept in their browser. Mapping: `src/engine/tracking.ts` (tested).

## Server sandbox (automations, API connections, webhooks)

- `blueprint.functions[]`: `{ id: "fn_…", label, source, compiled, hosts[], webhook? }`. Saving one is
  a risky change (needs the owner's confirmation); so is a test run.
- Each run is a fresh Vercel Sandbox micro-VM (`src/functions/runner.ts`) running the harness
  (`src/functions/harness.ts`). Its firewall allows only Tailor Waves and the function's `hosts`.
- **No secrets inside the VM.** Calls to Tailor Waves' kit API (`/api/fn/kit`) get the run's one-time
  token added by the firewall; it maps to one business and expires with the run. API keys the
  owner saved are encrypted in Supabase Vault (`business_secrets` holds name/host/header/prefix and
  the Vault id; `set_business_secret` / `business_secret_values` are service-role only) and swapped
  in by the firewall:
  code sends `secret("SHIPPO")` (a placeholder) in a header, and only requests to that key's host
  get the real value.
- Triggers: automation step `{ type: "run_function", function }` (queue, retries, run log; a step
  that succeeded isn't re-run), webhooks at `/api/hooks/<business>/<fn>` for functions with
  `webhook: true`, and test runs from the assistant. Kit writes trigger automations like any other
  change (source `function`), carrying a chain depth (`x-one-depth` → `record_events.depth` →
  `automation_jobs.depth` → `function_runs.depth`). From `MAX_CHAIN_DEPTH` (3) hops on, writes are
  tagged `automation` and trigger nothing, so code → automation → code loops end.
- A run gets 30 seconds. `timeLeft()` says what's left (a few seconds under the hard limit), so
  long syncs do a batch and return how far they got. Log lines are printed as they happen, so a run
  that is stopped keeps its log; a stopped run (exit 137) reports "ran past the time limit or out of memory".
- Runs are logged in `function_runs` (owners see status, logs, errors under Settings → API keys & code).
- Locally, `ONE_LOCAL_FUNCTION_RUNNER=1` runs functions in a plain Node process (no firewall) for dev/tests.

## The kit (`@one/kit`)

One small typed API for generated code — the same surface as the owner agent's tools:
records (list/get/create/update/delete), the business's tables and fields, navigation, toasts,
current user, and UI primitives (Card, Button, Badge, Collapsible, Tabs, Field inputs…).
Generated code calls the kit; the kit calls Tailor Waves; Tailor Waves enforces permissions.

Add/edit screens: `openRecordForm({ table, recordId?, fields?, defaults? })` asks Tailor Waves to
open its own modal form over the whole page (a frame can only draw inside its own box). Kit
dropdowns and calendars close on selection, outside click, Escape, and only one is open at a time.
Rules every generated screen follows (modals for add/edit, clickable rows, empty states…):
`docs/app-rules.md`.

## Theme and designs

- `blueprint.theme`: colours (hex), font and heading font (from `THEME_FONTS`, Google Fonts), card
  radius, square buttons, menu position (`side` | `top` | `minimal`). Changed with the `setTheme` op (safe, undoable). `ThemeStyle` applies it to
  the app as CSS variables; sandbox frames get the same values (`sandboxSrcdoc(origin, theme)`).
- The chat accepts up to 3 images (pasted, dropped or picked; resized to 1280px JPEG in the
  browser). They go to the model for that turn only; stored history keeps a note instead.
  Given a design, the assistant sets the theme, then rebuilds pages as components.

## Self-check

After the assistant writes a component (`AgentResponse.verify`), the chat panel opens the page that
shows it, asks the frame for a picture (`capture` message; the runtime renders itself to JPEG with
html-to-image — inside the sandbox, so nothing else leaves it) and sends it back as an
"[Automatic check]" message, with the owner's design images if the request had any. The assistant
compares and fixes (same component id) or confirms. At most 2 rounds per owner request. Pictures use
fallback fonts (the frame can't fetch web fonts for the capture).
