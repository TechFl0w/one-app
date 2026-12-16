# Launch plan — from "works" to live

Written 7 Dec 2026 from an audit of the code as of `b7c7622`. Work the phases in order; Phase 1 blocks
launch, nothing in Phase 4 does. Each item ends with tests and a short PR, as in `roadmap.md`.

## Where we stand
- **Isolation is mostly sound.** Every table has RLS; server-only tables have no policies and `revoke all`;
  definer functions check membership or are service-role only; agent/MCP tools never take a business id;
  webhooks verify signatures; public tokens are 24 random bytes; no cross-request caches keyed without host/business.
- **Stripe Connect works** (businesses charge their customers). The platform itself charges nothing except AI credit packs:
  no plans, trial, paywall or customer portal.
- **No production domain.** `NEXT_PUBLIC_APP_URL` drives most links; email falls back to `buildingwaves.tech`;
  `<slug>.tailorwaves.site` is coded (`SITE_DOMAIN`) but not set up.
- **Ops gaps:** no error monitoring, no rate limiting, no staging, migrations applied by hand, e2e not in CI,
  no terms/privacy, no account deletion or data export.

---

## Phase 1 — Tenant isolation (launch blocker)
A leak between businesses ends the product, so this comes first and stays enforced by CI afterwards.

**Fix what the audit found**
1. **Custom-domain takeover (high).** `site_for_host` (`20261221…_site_for_host_landing_home.sql`) matches
   several rows with `limit 1`, no order, and ignores `site_domain_status`; `site_domain` is only unique per exact
   string, and `connectSiteDomain` treats Vercel's 409 "already in use" as success. Business A can claim
   `www.` / `go.` of business B's domain and receive B's traffic, and A's disconnect deletes B's host from Vercel.
   → A `site_hosts` table with one row per served host (`host` unique, `business_id`, `verified_at`); route only verified
   hosts; verify ownership with a TXT record before adding to Vercel; never treat 409 as success; only delete hosts
   the business owns.
2. **Owners can write domain/slug columns directly** (`booking_pages` policy is `for all`). → Revoke UPDATE on
   `slug`, `site_domain*`; write them only from the server after checks. Same for `businesses.is_test`.
3. **Control center trusts an unverified email** (`src/server/control.ts:25`). → Use `verifiedEmail()`, require
   Clerk 2FA for platform admins, log every control-center read.
4. **Spoofable `x-one-source` header** (`request_source()`) lets any client mark writes as `automation`/`import`
   (skips automations, fakes audit). → Only honour it for the service role.
5. **Member vs owner:** calendar-feed tokens for all staff are created/shown before the role check
   (`settings/integrations/page.tsx:54`); any member can run owner-agent turns (`chat-actions.ts` `session()`).
   → Role checks first.
6. Constant-time compare for `CRON_SECRET`.

**Make leaks structurally hard**
7. **Scoped admin client.** Replace bare `createAdminClient()` in business code with `tenantDb(businessId)` that
   can only touch business tables and adds `business_id` to every query, so a forgotten `.eq("business_id")`
   cannot leak. Generated server code (`/api/fn/kit`) gets this, never the raw service role. Bare admin client
   allowed only in an allow-listed set of files (cron, webhooks, control center) — enforced by an ESLint rule.
8. **Isolation test suite** (`src/db/isolation.dbtest.ts`): two businesses, two users; for **every** table, view,
   RPC and storage path, assert user B sees/changes nothing of A's. The test reads the table list from the catalog,
   so a new table without a test fails CI.
9. **CI schema check:** fail if any `public` table lacks RLS, has a policy without a business-membership check, or
   a security-definer function is granted to `anon`/`authenticated` without being on a reviewed list.
10. **App-layer tests** for the service-role call sites, server actions (`requireManager`) and `/api/mcp` business binding.
11. **External penetration test** on staging before launch (focus: cross-tenant, custom domains, sandbox escape
    of generated code, customer agent → admin tools).

**Record integrity** — a business's data is one row per record with the values as JSONB (`records.data`).
Storage and backups are as durable as plain columns; the rules about what a value may be live in the app,
so the database must enforce them too.
12. **Direct record writes are checked too.** Any signed-in member can write `records` (and call `patch_record`)
    through PostgREST with their own token, skipping `validateRecordInput`. Server code writes with that same token
    on purpose, so RLS backs up every write; moving writes to the service role would weaken isolation. Instead the
    database validates every write (item 13), so the direct path can only store what the app would accept — and only
    inside the member's own business, as today.
13. **Database-level validation.** A trigger checks `records.data` against the business's current blueprint on every
    write: only known field ids, value types match field types, choice values exist, links point at records of the
    same business and the linked table. A bug in the app can then not store bad data.
14. **Unique rules.** `field.unique` in the blueprint, enforced by the database (per business + table + field), with a
    friendly error.
15. **Integrity check.** A nightly job (and a control-center view) that reports values that don't match their field,
    broken links and orphaned files per business.
16. **Data conversions in change sets.** Changing a field's type, splitting or merging fields converts existing
    values in batches inside the same change set (undo restores them); values that can't convert are listed for
    the owner instead of silently kept.
17. **Blueprint format versions.** A `formatVersion` on every blueprint and an ordered list of upgrade steps run on
    read and by a one-off job, so changing the blueprint schema never breaks older businesses.

**Status (8 Dec):**
- **Done:**
  - 1 and 2: custom domains need DNS ownership proof, at most one business per host, and owners can't write the domain columns (`site_hosts`).
  - 3: the control center needs a verified email. Two-factor sign-in for platform admins is still to switch on in Clerk.
  - 4: only server code can mark writes as automation, function or MCP.
  - 5: the owner assistant and calendar feeds are owners/admins only.
  - 6: the cron secret is compared in constant time.
  - 7: service-role work goes through `tenantDb(businessId)` wherever the business is known. ESLint allows the raw client only in 22 files (webhooks, cron, lookups before the business is known, the control center).
  - 8 and 9: `src/db/isolation.dbtest.ts` covers both.
  - 10: every owner server action is tested as owner, admin, staff and outsider (`src/server/actionAccess.test.ts`), and MCP's business binding is tested (`src/server/mcpHttp.test.ts`). This found and fixed `deleteBusiness`, which read with the service role before checking for the owner.
  - 11: the scope brief is ready (`docs/pentest-scope.md`). **To do:** book the testers once staging is up (Phase 2).
  - 12 and 13: `records_values_check` + `record_fields`.
  - 14: `field.unique`, enforced by the database, with friendly errors.
  - 15: the nightly `/api/cron/integrity` job and **Control center › Integrity**.
  - 16: a field type change converts stored values in the same commit; values that can't convert are listed before confirming, and undo restores them.
  - 17: `formatVersion` plus `UPGRADES` (`src/schema/blueprintFormat.ts`).
- **To do (outside the code):** turn on two-step sign-in for admins in Clerk; book the pen test.

## Phase 2 — Production infrastructure and our own domain
18. **Choose the domains** (decision needed), e.g. `oneapp.<tld>` marketing, `app.` the app, `<slug>.<site-domain>`
    for business sites (a separate domain keeps customer sites off our cookie scope), `mail.` / `in.` for email.
19. **Environments:** production and staging, each with its own Supabase project, Clerk instance, Stripe mode,
    Resend domain, Vercel environment. Previews use staging; never production keys.
20. **Wire the domain:** Vercel project domains + wildcard for `*.<site-domain>` (needs Vercel nameservers for the
    wildcard cert); set `NEXT_PUBLIC_APP_URL`, `SITE_DOMAIN`, `EMAIL_SEND_DOMAIN`, `EMAIL_INBOUND_DOMAIN`; delete the
    `buildingwaves.tech` fallbacks (`src/email/compose.ts`, `src/demo/current.ts`) so a missing env fails loudly.
21. **Clerk production instance** on our domain (DNS records), Supabase third-party auth pointed at it, OAuth apps
    for MCP re-registered.
22. **Re-register every callback** on the new domain: Stripe webhooks (Connect + platform), Resend, Twilio,
    Google (and start Google OAuth verification — it takes weeks), Mailchimp, Meta.
23. **Migrations by CI:** `supabase db push` to staging on merge, to production on release, with a version check
    at boot. Complete `.env.example` (missing: `SITE_DOMAIN`, `GOOGLE_*`, `ONE_VISITOR_SALT`, …) and an env
    validation at startup (zod).
24. **Backups:** Supabase PITR on production; a tested restore drill; nightly logical dump to separate storage.
25. **Observability:** Sentry (with PII scrubbing — no record data in events), structured logs carrying
    `business_id`, uptime checks, alerts on webhook failures and cron lag.
26. **Abuse limits:** rate limits on sign-up, public booking/forms, public AI, webhooks and MCP; bot protection on
    public forms; per-business caps on outbound email/SMS.
27. **E2E in CI** against staging (add `playwright` as a devDependency).

**Status (code done; accounts and DNS next — the checklist is `docs/go-live.md`):**
- 20, 23: `src/lib/env.ts` stops a production deployment that's missing a setting or mixes test and live keys;
  `.env.example` is complete; the `buildingwaves.tech` fallbacks are gone.
- 23: `.github/workflows/database.yml` migrates staging on push to `main` and production on release.
- 24: `.github/workflows/backup.yml` — nightly encrypted dump (and uploaded files) to outside storage;
  restore drill in `docs/backups.md`. **To do:** PITR, bucket, keys, first drill.
- 25: `/api/health` (database, migration version, cron lag), cron heartbeats, JSON logs with `business_id`,
  optional Sentry with scrubbing (`src/lib/errorReport.ts`). **To do:** Sentry project, uptime monitor.
- 26: `hit_rate_limit` + `src/server/rateLimit.ts` on public booking/forms/uploads, webhooks and MCP; daily
  email/WhatsApp caps per business. **To do:** Clerk bot protection on sign-up.
- 27: Playwright e2e runs in CI (`scripts/e2e-local.sh`).
- 18, 19, 21, 22: account work — `docs/go-live.md`.

## Phase 3 — Stripe: charging for Tailor Waves
Connect already lets businesses take payments; what's missing is our own billing.
28. **Plans and trial** (decision needed: prices, limits, trial length). Stripe Products/Prices; `subscriptions`
    table (one per business), written only by the webhook.
29. **Checkout + Customer Portal** for sign-up, upgrade, card change, cancel; Settings › Billing tab.
30. **Entitlements:** one `entitlements(businessId)` server function used by UI and tools (AI allowance, seats,
    custom domain, WhatsApp, records); read-only mode when unpaid, never data deletion.
31. **Webhook hardening:** a `stripe_events` table to dedupe by event id; check `livemode` matches the deployment;
    handle `customer.subscription.*`, `invoice.payment_failed` (dunning emails), `account.application.deauthorized`.
32. **AI credits** fold into plans (monthly allowance per plan + top-up packs as today).
33. **Stripe Tax** for our subscriptions; Connect platform profile, live-mode activation, and the
    `PLATFORM_FEE_PERCENT` decision.

**Status (code done; decisions and Stripe setup next — `docs/go-live.md` step 5):**
- 28: `src/billing/plans.ts` — Starter and Pro with **placeholder limits** and a 14-day trial, no card needed.
  Prices come from Stripe by lookup key. `subscriptions` (one per business, server-written) and `stripe_events`.
  Billing is off until `ONE_BILLING=on`.
- 29: Settings › Billing — plan cards, Checkout (trial days carry over), the Customer Portal. Owner only.
- 30: `entitlements` (`src/billing/entitlements.ts`, derived on read) and the guards in `src/server/billing.ts`:
  a lapsed plan makes the business **read-only** (records, setup, imports, messages, automations) — never
  deleted; customer payments still land. Pro-only: own website domain, WhatsApp. A banner across the app.
- 31: the webhook skips handled events, refuses the other mode, syncs plan subscriptions out-of-order safely,
  notifies the owner of failed payments, and turns payments off on `account.application.deauthorized`.
- 32: the plan's monthly AI amount, then bought credit (`src/billing/allowance.ts`).
- 33: Stripe Tax on our subscriptions with `ONE_STRIPE_TAX=on`.
- Add-ons: extra lines on the same subscription (one card, one invoice), priced in Stripe by lookup key like
  the plans. **Connect AI apps** (`one_ai_apps_monthly`) turns on the MCP server for a plan that doesn't
  include it (Starter); Pro and the trial include it. Without it the MCP endpoint answers 403 and new
  tokens can't be made. Owners pick it at Checkout or add/remove it in Settings › Billing (prorated).
- **Control center › Pricing** sets the plan and add-on prices from the app: it creates the products and
  monthly prices (CAD) in Stripe, and a change makes a new price, moves the lookup key to it (new checkouts
  use it at once) and archives the old one. Current subscribers stay on their price unless that change's
  "move current subscribers" box is ticked (new price from their next bill, no charge now). It also keeps
  Tailor Waves' own billing portal settings (card, invoices, cancel at period end, Starter ↔ Pro) on the
  current prices. Test keys always; a live key only with `ONE_PRICING_LIVE=on`.
- `scripts/stripe-catalog.mjs` does the same from a terminal (test mode by default; refuses a live key
  without `--live`).
- **Decisions needed:** plan names, prices, limits (people, AI per month, which features), trial length,
  `PLATFORM_FEE_PERCENT`. **Not built yet:** seat limits apply once team invites exist (`assertSeatFree` is
  ready); one trial per owner (today each new business gets its own trial).

## Phase 4 — Legal and trust (before public sign-up)
34. Terms, privacy policy, DPA for businesses (we process their customers' data), sub-processor list.
35. Cookie consent for sites that load tracking pixels (`SiteTracking.tsx`).
36. **Data export** (whole business: records, files, blueprint as JSON/CSV) and **account deletion**; deleted
    businesses purged from backups after the retention period.
37. Status page, support address, security contact (`/.well-known/security.txt`).

**Status:** built. Draft legal pages at `/legal` (terms, privacy, DPA, sub-processors, security) read the company
details from env and say "draft" until `LEGAL_REVIEWED=on`; sign-up shows the agreement line. Visitors can change
their cookie choice on business sites. Settings › Download everything (zip of records, files, blueprint, messages);
business deletion cancels the plan, removes files and logs the deletion so a restored backup can be re-purged
(`docs/backups.md`); account deletion in Settings and via Clerk's `user.deleted` webhook. Left for go-live
(`docs/go-live.md`): lawyer review, company details, mailboxes, status page.

## Phase 5 — Bring your own Supabase (after launch)
**Recommendation:** don't ship this at launch. Isolation in the shared database, enforced by Phase 1's tests, is
the stronger guarantee for most businesses. Each separate database adds a project we have to migrate,
monitor and secure, and the customer can change its schema or policies under us. Offer it later as a premium
"dedicated database" option, for businesses that need data residency or ownership.

How it would work:
- **Split control plane / data plane.** A central database keeps what routes and bills: `businesses`, `memberships`,
  subscriptions, AI usage, slugs, custom hosts, booking/MCP/webhook tokens, Stripe/Twilio account ids. Business
  data (records, blueprints, files, automations, chats, secrets) moves to the data plane.
- **A `dataPlane(businessId)` resolver** replaces the global clients (`src/lib/supabase/*`, ~30 admin call sites,
  `proxy.ts`). The default resolves to our shared project; dedicated tenants resolve to theirs.
- **We provision, they own:** connect via Supabase OAuth (Management API); we create the project in their org,
  set up Clerk third-party auth, run our migrations and own the schema. Their keys go in our vault. A schema-drift
  check runs before each deploy, and that tenant is blocked if it fails.
- **Fan-out:** the automation cron and control center loop over data planes; signed storage URLs and CSP allow the
  tenant's host.
- Doing the split now as an internal refactor (even with one shared project) is cheap insurance; the
  user-facing option can follow.

## Launch checklist
- [ ] Phase 1 merged; isolation suite and schema check green in CI; pen test findings fixed
- [ ] Production + staging environments on our domain; all callbacks re-registered
- [ ] Billing live in Stripe live mode; one real end-to-end payment, refund and cancellation
- [ ] Backups verified by a restore; Sentry and uptime alerts firing to someone
- [ ] Terms, privacy, DPA published; export and deletion work
- [ ] `TEST_API_TOKEN` unset in production; no test keys in production env

## Decisions needed
7. Product domain and business-site domain names.
8. Plans: prices, what each includes, trial length, platform fee on Connect payments.
9. Bring-your-own Supabase: confirm it comes after launch as a premium option (recommended), or required at launch.
