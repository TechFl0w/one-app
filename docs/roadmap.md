# Roadmap

Work top to bottom. Each task should end with tests passing and a short PR.

## Priority — Integrations (owner feedback, 27 Nov 2026)
Owners judge the app by whether it plugs into what they already use. Do these before more templates.
Each one: offered during setup when the business needs it, a health status in Settings, and the AI asks
for it at the moment it's needed ("Connect Stripe so Sarah can pay this invoice online"). See docs/integrations.md.
25. **Stripe** — Connect, onboarding step, invoice-page prompt and recurring charges (payment links) exist;
    the assistant now sees what's connected and asks for Stripe / the business number exactly when needed.
26. **Calendar sync** — two-way Google / Outlook, Apple via iCal subscribe; jobs, site visits and bookings out, busy times in.
27. **Twilio** — SMS reminders and replies (WhatsApp settings exist), one number per business.
28. **Accounting** — QuickBooks Online and Xero: push invoices, payments and clients; map tax (GST/PST).
29. **Connection health** — one Settings page listing every connection, its status and what uses it.
30. **Marketing** — Mailchimp (clients → one audience, consent respected, sync on save + "Sync now");
    guided Google Business Profile (Book button, review link) and Instagram/Facebook (Book now) with a done tick.
    "Send me news and offers" tick on the booking page and contact form (when the table has a marketing box).
    Next: Instagram/Facebook messages in the Inbox (needs Meta app review).

## Phase 0 — Foundation
1. Next.js + TypeScript + Supabase project, auth, `businesses` + `memberships`, RLS policies.
2. zod schemas for the blueprint (`src/schema/`) + `blueprints` / `blueprint_history` tables.
3. `previewChangeSet` / `applyChangeSet` / undo, with unit tests.

## Phase 1 — Configurable app shell
4. Generic records store + CRUD API respecting the blueprint.
5. App shell: sidebar from blueprint (labels, order, hidden), page renderer for a 12-col block grid.
6. Blocks v1: table, board, calendar, form, number, list.
7. Edit mode: rename/reorder/hide menu items, rename/add/remove fields, drag/resize blocks, add page (blank / layout).
8. Layout overrides per device and per user.

## Phase 2 — AI builder & owner chat (in-app)
9. Owner agent with typed tools over blueprint + records; structured responses (text/preview/buttons/confirm).
10. Chat panel on every page, page-aware; preview → Keep/Undo. Separate chats per topic (New chat, a
    searchable list, rename, delete); each chat has its own model history. A long chat (40 messages or
    about 50K tokens, `src/agent/longChat.ts`) offers a fresh chat that starts with short notes of it;
    past 60 messages the notes are carried over by themselves.
11. Onboarding interview + 3 templates: nail salon (bookings), chair rental, maker shop (orders).
12. Risky-action confirmations + audit log.

## Phase 3 — Automations
13. Trigger/condition/action engine, job queue, retries, idempotency, run log, test mode.
14. Resend email (shared subdomain, Reply-To, inbound address → Inbox).

## Phase 4 — Bookings
15. Resources, practitioners, services, slot finder (tested), bookings lifecycle, public booking page.
16. Stripe Connect (embedded onboarding), deposits, payment links, recurring charges.
17. Reminders, rebooking nudges, review requests.

## Phase 5 — Customer WhatsApp
18. Twilio Tech Provider flow: buy number / connect existing, Embedded Signup, templates.
19. Customer agent with limited toolset; escalation to owner.

## Phase 6 — Reach
20. MCP server per business. 21. Import tool (CSV + Square API). 22. Calendar sync. 23. Integration service for long tail.
24. Mechanic template (capacity mode, quotes, vehicles).

## Owner-testing plan 3 (Nov 27) — status
Built: trust bugs (theme-aware alert colours, stale approvals cleared, multi-link saves); hierarchy
(pickers narrow by parent in pop-up and page forms, + New inline, parent shown, record breadcrumbs);
booking for a pet/car (`scheduling.for`), size variants, requirements with uploads, redesigned
phone-first booking page, manage/cancel link; recurring work (plans → visits, skips stay skipped);
calendar overlaps, all-day row, multi-day spans; rate card (`field.fill`), crew charge/pay rates and
margin, invoice a period (`document.bill`), only sent invoices owed, Stripe prompts; board column
editing, grouped automations, private fields, starter icons; one-page website (`blueprint.site`,
`/s/<slug>`); Integrations page, calendar feeds, accounting CSV, SMS; test API (docs/testing-api.md).

Still to do: design studio; `<business>.tailorwaves.site` (needs the domain);
two-way Google/Outlook sync and QuickBooks/Xero sync (need OAuth apps). Done since: editing site text in place
(Settings › Website › On the page), and commenting on it — click anything, also inside custom sections, pin a
comment, send them all to the assistant with the section id, element and CSS path; the same on app pages (Comment next to Edit: Point at anything, also inside custom screens, or draw a Box around an area; `src/components/page/PageComments.tsx`, message in `src/engine/pageComments.ts` asks the assistant to change only what was commented on); websites in any look (custom sections from a design, crawlable
snapshots); landing pages for offers, posts and ads (`site.pages`, `/s/<slug>/<page>`, link previews,
leads tagged with page and UTM). Website and Landing pages are their own menu items; the owner's own
domain (Website › Domain): website on example.com + www, landing pages on go.example.com/<page>, hosts
added to the Vercel project (`VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`), served by
`src/proxy.ts` via `site_for_host()`; links switch over once DNS works (`src/engine/siteAddress.ts`).
