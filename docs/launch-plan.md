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
  `<slug>.oneapp.site` is coded (`SITE_DOMAIN`) but not set up.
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

## Phase 2 — Production infrastructure and our own domain
12. **Choose the domains** (decision needed), e.g. `oneapp.<tld>` marketing, `app.` the app, `<slug>.<site-domain>`
    for business sites (a separate domain keeps customer sites off our cookie scope), `mail.` / `in.` for email.
13. **Environments:** production and staging, each with its own Supabase project, Clerk instance, Stripe mode,
    Resend domain, Vercel environment. Previews use staging; never production keys.
14. **Wire the domain:** Vercel project domains + wildcard for `*.<site-domain>` (needs Vercel nameservers for the
    wildcard cert); set `NEXT_PUBLIC_APP_URL`, `SITE_DOMAIN`, `EMAIL_SEND_DOMAIN`, `EMAIL_INBOUND_DOMAIN`; delete the
    `buildingwaves.tech` fallbacks (`src/email/compose.ts`, `src/demo/current.ts`) so a missing env fails loudly.
15. **Clerk production instance** on our domain (DNS records), Supabase third-party auth pointed at it, OAuth apps
    for MCP re-registered.
16. **Re-register every callback** on the new domain: Stripe webhooks (Connect + platform), Resend, Twilio,
    Google (and start Google OAuth verification — it takes weeks), Mailchimp, Meta.
17. **Migrations by CI:** `supabase db push` to staging on merge, to production on release, with a version check
    at boot. Complete `.env.example` (missing: `SITE_DOMAIN`, `GOOGLE_*`, `ONE_VISITOR_SALT`, …) and an env
    validation at startup (zod).
18. **Backups:** Supabase PITR on production; a tested restore drill; nightly logical dump to separate storage.
19. **Observability:** Sentry (with PII scrubbing — no record data in events), structured logs carrying
    `business_id`, uptime checks, alerts on webhook failures and cron lag.
20. **Abuse limits:** rate limits on sign-up, public booking/forms, public AI, webhooks and MCP; bot protection on
    public forms; per-business caps on outbound email/SMS.
21. **E2E in CI** against staging (add `playwright` as a devDependency).

## Phase 3 — Stripe: charging for One App
Connect already lets businesses take payments; what's missing is our own billing.
22. **Plans and trial** (decision needed: prices, limits, trial length). Stripe Products/Prices; `subscriptions`
    table (one per business), written only by the webhook.
23. **Checkout + Customer Portal** for sign-up, upgrade, card change, cancel; Settings › Billing tab.
24. **Entitlements:** one `entitlements(businessId)` server function used by UI and tools (AI allowance, seats,
    custom domain, WhatsApp, records); read-only mode when unpaid, never data deletion.
25. **Webhook hardening:** a `stripe_events` table to dedupe by event id; check `livemode` matches the deployment;
    handle `customer.subscription.*`, `invoice.payment_failed` (dunning emails), `account.application.deauthorized`.
26. **AI credits** fold into plans (monthly allowance per plan + top-up packs as today).
27. **Stripe Tax** for our subscriptions; Connect platform profile, live-mode activation, and the
    `PLATFORM_FEE_PERCENT` decision.

## Phase 4 — Legal and trust (before public sign-up)
28. Terms, privacy policy, DPA for businesses (we process their customers' data), sub-processor list.
29. Cookie consent for sites that load tracking pixels (`SiteTracking.tsx`).
30. **Data export** (whole business: records, files, blueprint as JSON/CSV) and **account deletion**; deleted
    businesses purged from backups after the retention period.
31. Status page, support address, security contact (`/.well-known/security.txt`).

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
1. Product domain and business-site domain names.
2. Plans: prices, what each includes, trial length, platform fee on Connect payments.
3. Bring-your-own Supabase: confirm it comes after launch as a premium option (recommended), or required at launch.
