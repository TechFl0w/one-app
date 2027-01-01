# Go-live runbook

The account and DNS work for launch plan Phase 2, in order. The code side is done: a production
deployment **refuses to start** while a required setting is missing or wrong (the list comes from
`src/lib/env.ts`; the Vercel build log or the first request shows what to fix), and `/api/health`
turns red while the database, migrations or cron jobs are off.

Placeholders below: `tailorwaves.com` = our domain, `app.tailorwaves.com` = the app, `tailorwaves.site` = business
websites (must be a **separate registrable domain**, not a subdomain of the app — keeps customer sites
off our cookies). Replace with the real names.

Tick each box as you go. Do **staging first**, check it works end to end, then repeat for production.

## 0. Decisions
- [ ] App domain, site domain, mail subdomains (`mail.` to send, `in.` to receive).
- [ ] Who are the platform admins (`PLATFORM_ADMIN_EMAILS`).
- [x] Legal details: Building Waves Tech Ltd trading as Tailor Waves, BC law (defaults in `src/legal/company.ts`). Optional:
      `LEGAL_COMPANY_NUMBER` (BC incorporation number), `LEGAL_ADDRESS` — both left off the pages when unset.
- [ ] Hosting regions: Supabase region = Vercel function region (e.g. both `us-east-1` / `iad1`, or both Canada).

## 1. Supabase (one project per environment)
- [ ] Create `one-app-staging` and `one-app-prod` (Pro plan for prod). Same region as Vercel functions.
- [ ] Prod: Database → Backups → turn on **PITR** (7 days+). See `docs/backups.md`.
- [ ] Settings → API: note the URL, **publishable** key and **secret** key for each.
- [ ] Settings → Database → connection string (session pooler, port 5432) for each → GitHub secret (step 8).
- [ ] Auth → Third-party auth → add Clerk with the Clerk domain from step 2 (per environment).
- [ ] Auth → turn off email sign-ups and Supabase's own OAuth server (Clerk does sign-in).
- [ ] Settings → Network restrictions: optional, but leave GitHub Actions able to connect (or use a self-hosted runner).

## 2. Clerk
- [ ] Staging: the current development instance is fine.
- [ ] Production: **Create production instance** on `tailorwaves.com`. Add the DNS records Clerk lists
      (`clerk.`, `accounts.`, `clkmail.`, DKIM) and wait for them to verify.
- [ ] Sign-in methods: Google, Apple, email code. Paths: sign-in `/login`, sign-up `/sign-up`.
      Production Google/Apple sign-in need **our own** OAuth credentials (Clerk shows the redirect URI).
- [ ] Integrations → **Supabase**: activate (adds `role: authenticated`); copy the Clerk domain into Supabase (step 1).
- [ ] Configure → OAuth applications → **client ID metadata documents** on (Claude.ai / ChatGPT register themselves with the MCP server). Then run **Test the connection** on Connect AI apps.
- [ ] Security: **bot protection** on sign-up; block disposable emails; require **two-step sign-in**
      at least for the platform admins (Clerk → Multi-factor).
- [ ] Legal → **require express consent** to legal documents: Terms `https://app.tailorwaves.com/legal/terms`,
      Privacy `https://app.tailorwaves.com/legal/privacy`.
- [ ] User & authentication → turn **off** "Allow users to delete their accounts" (ours in Settings checks for owned businesses first).
- [ ] Webhooks → endpoint `https://app.tailorwaves.com/api/webhooks/clerk`, event `user.deleted` → `CLERK_WEBHOOK_SIGNING_SECRET`.
- [ ] Keys: `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` (`pk_live_…` in prod — a `pk_test_` key stops prod) and `CLERK_SECRET_KEY`.

## 3. Vercel
- [ ] Domains: `app.tailorwaves.com` (production). `tailorwaves.com` and `www.tailorwaves.com` on the same project
      with **no redirect**: the app shows the landing page there and sends every other path to `app.` (`src/engine/frontDoor.ts`).
      The app itself moves `www.` to the bare domain (308) and serves `tailorwaves.com/robots.txt` and `/sitemap.xml`.
      Search: see `docs/marketing-seo.md` (Search Console, optional `GOOGLE_SITE_VERIFICATION`).
- [ ] Site domain (bought): add `tailorwaves.site` (no redirect — **not** the www redirect Vercel suggests) **and**
      `*.tailorwaves.site`; remove `www.tailorwaves.site`. The app sends the bare domain to the app itself.
      Moving from `sites.tailorwaves.com`: set `SITE_DOMAIN=tailorwaves.site` and `SITE_DOMAIN_PREVIOUS=sites.tailorwaves.com`
      (old addresses redirect); keep the old domains in Vercel until search engines and links have caught up. The wildcard certificate needs the
      domain's **nameservers moved to Vercel** (`ns1.vercel-dns.com`, `ns2.vercel-dns.com`).
- [ ] Settings → Deployment Protection: protect **Preview** deployments (Vercel auth).
- [ ] Settings → Functions: region matching Supabase.
- [ ] A Vercel token that can add domains to this project → `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`,
      `VERCEL_TEAM_ID` (owners' own website domains).
- [ ] Environment variables — **Production** gets production keys; **Preview** gets staging keys
      (live Stripe keys outside production stop the app). The full list is `.env.example`; generate
      the random ones with `openssl rand -hex 32`:

| Variable | Production | Preview (staging) |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | `https://app.tailorwaves.com` | staging URL |
| `SITE_DOMAIN` | `tailorwaves.site` | leave unset (staging sites at `<staging URL>/s/<slug>`) |
| `EMAIL_SEND_DOMAIN` / `EMAIL_INBOUND_DOMAIN` | `mail.tailorwaves.com` / `in.tailorwaves.com` | staging subdomains |
| `CRON_SECRET`, `ONE_VISITOR_SALT` | new random | different random |
| `PLATFORM_ADMIN_EMAILS` | admins | admins |
| Clerk, Supabase, Anthropic | prod keys | staging keys |
| Stripe | `sk_live_` / `pk_live_` | `sk_test_` / `pk_test_` |
| `SENTRY_DSN` | prod project | staging project (optional) |
| `TEST_API_TOKEN` | **never** | only if running e2e against staging |

- [ ] Deploy. If it doesn't start, the log lists each missing/wrong variable.

## 4. Email (Resend)
- [ ] Domains → add `mail.tailorwaves.com`; add its SPF, DKIM and return-path records; verify.
- [ ] DMARC on `tailorwaves.com`: `_dmarc TXT "v=DMARC1; p=quarantine; rua=mailto:dmarc@tailorwaves.com"`.
- [ ] Inbound: add `in.tailorwaves.com` as a receiving domain (MX records Resend lists).
- [ ] Webhooks → `https://app.tailorwaves.com/api/webhooks/resend`, event `email.received` → `RESEND_WEBHOOK_SECRET`.
- [ ] API key (sending access) → `RESEND_API_KEY`.
- [ ] Per-business daily cap: `ONE_MAX_EMAILS_PER_DAY` (default 500).

## 4b. Spam protection (Cloudflare Turnstile)
One widget covers every public form of every business: website contact forms (built-in, landing
pages and AI-built custom sections), booking pages and staff text sign-up pages. Invisible for most
visitors; Cloudflare shows a tick box only when it's unsure. Without the keys the check is off and
forms rely on the hidden trap field and rate limits. Code: `src/server/humanCheck.ts`,
`src/components/site/useHumanCheck.tsx`, `src/lib/humanCheckHosts.ts`.
- [ ] Cloudflare dashboard → **Turnstile** → **Add widget**. Name `Tailor Waves forms`, widget mode **Managed**,
      pre-clearance **No**.
- [ ] Hostnames: `tailorwaves.com` (covers `app.`) and `tailorwaves.site` (covers every `<slug>.tailorwaves.site`).
- [ ] Copy the **site key** → `TURNSTILE_SITE_KEY` and the **secret key** → `TURNSTILE_SECRET_KEY`
      (Vercel, **Production** only).
- [ ] **Preview** (staging): Cloudflare's test keys, which always pass and work on any address —
      `TURNSTILE_SITE_KEY=1x00000000000000000000AA`, `TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA`.
      (Test keys in production are flagged by the settings check.)
- [ ] Owners' own domains (www.theirclinic.com): the check runs there only once the domain is added to the
      widget's hostnames in Cloudflare **and** to `TURNSTILE_HOSTNAMES` (comma-separated, Production). Until
      then forms on that domain skip it, so nothing breaks for visitors. (Free plan: 10 hostnames per widget.)
- [ ] Redeploy. Check: send the contact form on a business site and a booking; Turnstile → Analytics shows solved checks.

## 5. Stripe
- [ ] Staging uses test mode; production uses live mode (activate the account, Connect platform profile).
- [ ] Connect → settings: platform name, icon, branding colour; country `STRIPE_DEFAULT_COUNTRY`.
- [ ] Webhook 1 — **Connected accounts**, URL `https://app.tailorwaves.com/api/webhooks/stripe`, events:
      `account.updated`, `account.application.deauthorized`, `checkout.session.completed`,
      `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `charge.refunded`,
      `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`,
      `customer.subscription.deleted` → `STRIPE_WEBHOOK_SECRET`.
- [ ] Webhook 2 — **Your account**, same URL, events `checkout.session.completed`,
      `checkout.session.async_payment_succeeded` (AI credit), `customer.subscription.created`,
      `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`,
      `customer.subscription.resumed`, `invoice.payment_failed` (plans) → `STRIPE_PLATFORM_WEBHOOK_SECRET`.
- [ ] **Our plans** (Settings › Billing; `src/billing/plans.ts`): Product catalog → a product per plan with a
      monthly price whose **lookup key** is `one_starter_monthly` / `one_pro_monthly`. Change a price by
      making a new price and moving the lookup key to it ("transfer lookup key").
- [ ] Settings → Billing → **Customer portal**: allow updating payment method, viewing invoices,
      cancelling (at period end), and switching between the plan products.
- [ ] Settings → Billing → **Subscriptions and emails**: Smart Retries on; after all retries fail, mark the
      subscription **unpaid** (the business turns read-only — never deleted); send emails for failed
      payments and expiring cards.
- [ ] Tax: Stripe Tax → register where we must collect, then `ONE_STRIPE_TAX=on`.
- [ ] Turn billing on: `ONE_BILLING=on`. Every business without a plan gets a fresh 14-day trial from
      that moment (the first time it's opened, or the next nightly job).
- [ ] Keys → `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`. Decide `PLATFORM_FEE_PERCENT`.
- [ ] Test: a booking deposit end to end in staging; send a test event from the dashboard to prod.

## 6. WhatsApp (Twilio + Meta) — can follow after launch
- [ ] Twilio: production account, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`.
- [ ] The app sets each sender's webhook to `https://app.tailorwaves.com/api/webhooks/twilio`; senders made
      before the domain change need it updated in Twilio (Messaging → Senders → WhatsApp).
- [ ] Meta: app on the production domain (App domains, privacy policy URL), WhatsApp Embedded Signup
      configuration → `NEXT_PUBLIC_META_APP_ID`, `NEXT_PUBLIC_META_CONFIG_ID` (+ Twilio partner solution id).
- [ ] Daily cap: `ONE_MAX_MESSAGES_PER_DAY` (default 300).
- [ ] Staff texts (Settings › Team): one toll-free number in the main Twilio account (paid account; trial
      accounts can't send from toll-free). Submit Toll-Free Verification (Twilio Console → the number →
      Regulatory information; 3–5 business days; unverified numbers can't text the US or Canada at all).
      Set the number's "A message comes in" webhook to `https://<app>/api/webhooks/twilio` (POST), then
      `TWILIO_STAFF_FROM=+1…` in that Vercel environment. Staging and production can share the number only
      if both point the webhook at one app, so use one number per environment or staging first.

## 7. Google Calendar, YouTube and Mailchimp
- [ ] Google Cloud: OAuth client (web), redirect URI `https://app.tailorwaves.com/api/integrations/google/callback`,
      authorised domain `tailorwaves.com`, scopes for Calendar. **Start OAuth verification now** — it takes
      weeks; until then only listed test users can connect. → `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
- [ ] YouTube (same Google project): enable YouTube Data API v3 and YouTube Analytics API, add redirect URI
      `https://app.tailorwaves.com/api/integrations/youtube/callback`, add the YouTube scopes to the consent
      screen and include them in the verification. Request more quota before launch (10,000 units/day shared).
      Then set `YOUTUBE_ENABLED=true` in Vercel Production; YouTube stays hidden from shops until it is set.
- [ ] Mailchimp: register an app, redirect URI `https://app.tailorwaves.com/api/integrations/mailchimp/callback`
      → `MAILCHIMP_CLIENT_ID`, `MAILCHIMP_CLIENT_SECRET`.

## 8. GitHub
- [ ] Settings → Environments → `staging` and `production`, each with secret `SUPABASE_DB_URL`.
- [ ] `production`: **required reviewers** (you), so migrations and backups to prod wait for a click.
- [ ] Branch protection on `main`: CI must pass (lint, tests, DB tests, e2e).
- [ ] First migration run: Actions → Database migrations → Run workflow → `staging`, then `production`.
      (After this, pushes to `main` migrate staging and publishing a release migrates production.)
- [ ] Backups: the secrets in `docs/backups.md`, then run **Nightly backup** once by hand.

## 9. Monitoring
- [ ] Sentry: create a project (platform: Node) → `SENTRY_DSN`. Only the error, route and scrubbed
      path are sent — no headers, bodies or tokens (`src/lib/errorReport.ts`). Set an alert on new issues.
- [ ] Uptime monitor (Better Stack, UptimeRobot, …): `GET https://app.tailorwaves.com/api/health` every
      1–5 min, alert on non-200. It's red when the database is unreachable, migrations are behind the
      deployed code, or a cron job is late (automations > 20 min, integrity > 26 h).
      For details: `curl -H "Authorization: Bearer $CRON_SECRET" https://app.tailorwaves.com/api/health`.
- [ ] Public status page on the same monitor (e.g. `status.tailorwaves.com`) → `STATUS_PAGE_URL`.
- [ ] Mailboxes: all default to hello@buildingwaves.tech. Set `PRIVACY_EMAIL` / `SECURITY_EMAIL` to split them later.
      `/.well-known/security.txt` gives the security address and expires yearly: redeploy at least once a year.
- [ ] Vercel → Cron Jobs: both jobs listed and running. Vercel → Logs: lines are JSON with `business_id`.
- [ ] Control center › Integrity after the first nightly run: no findings.

## 10. Final checks before opening sign-up
- [ ] `/api/health` 200 on production.
- [ ] Sign up a fresh account on production, build an app, make a booking with a real card (refund it),
      receive and reply to an email.
- [ ] A business website at `<slug>.tailorwaves.site` loads over https; a custom domain connects.
- [ ] Connect Claude.ai to a business's MCP server (OAuth).
- [ ] Restore drill done once (`docs/backups.md`).
- [ ] Pen test booked against staging (`docs/pentest-scope.md`).
- [ ] Legal texts (`src/app/legal/*`) reviewed by a lawyer for our jurisdiction — DPA transfer terms (SCCs) included —
      then `LEGAL_REVIEWED=on` (removes the draft notice). Add the backup storage provider to `SUBPROCESSORS`
      (`src/legal/company.ts`). The pages are built at deploy time: redeploy after changing these variables.
- [ ] No `[placeholder]` left on `/legal/*`; production start logs no "Legal" warnings.

## Incident basics
- Roll back: Vercel → Deployments → previous → **Promote**. Migrations are additive, so the old app runs on the new schema.
- Rotate a leaked key: replace it in the provider and Vercel, redeploy. `CRON_SECRET` rotation also needs nothing else.
- Data damaged: `docs/backups.md` → Real incident.
