# Integrations

Goal: most businesses need **zero connections on day one**; others are one click, asked for at the moment
they're needed (inside the "what I'll build" checklist), with visible health status.

## Built in
- **Email — Resend.** Send from a shared subdomain, e.g. `From: "Polished Nail Bar" <bookings@mail.buildingwaves.tech>`.
  `Reply-To` = owner's own address (Gmail fine) or `<slug>@in.buildingwaves.tech` (Resend inbound → webhook →
  app Inbox → forwarded to owner). Inbound webhook carries metadata only; fetch body via the Receiving API.
  Never send *from* the owner's Gmail address. Optional later: custom domain wizard (DNS records).
- **Calendar.** Bookings live in-app; customers get .ics invites.
- **Inbound forwarding address** per business, so owners can forward order/booking emails without granting inbox access.

## Turning Stripe on (once, for the platform)
1. Stripe dashboard → Connect → get started. Connected accounts use the **full Stripe dashboard** and pay
   their own fees (`controller` settings in `src/server/payments.ts`).
2. Vercel env: `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`,
   `STRIPE_DEFAULT_COUNTRY` (e.g. `CA`), optional `PLATFORM_FEE_PERCENT`. Test-mode keys first.
3. Stripe → Developers → Webhooks → add a **Connect** endpoint (events on connected accounts) at
   `https://<app>/api/webhooks/stripe` with: `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `charge.refunded`,
   `account.updated`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`,
   `customer.subscription.deleted`. Its signing secret is `STRIPE_WEBHOOK_SECRET`.
Owners then connect in one step: "Get paid online" right after the app is built, or Settings › Payments.

## Turning Mailchimp on (once, for the platform)
1. Mailchimp → Profile → Extras → **Registered apps** → Register an app (use the platform's own
   Mailchimp account). Redirect URI: `https://<app>/api/integrations/mailchimp/callback` — Mailchimp
   allows one per app, so preview deployments need their own registered app (or test on production).
2. Vercel env: `MAILCHIMP_CLIENT_ID`, `MAILCHIMP_CLIENT_SECRET`. Without them the card says "Coming soon".
Owners then connect in Settings › Integrations › Mailchimp: sign in, pick an audience, choose who goes in.
- Tokens don't expire; the account's data centre comes from `/oauth2/metadata` (`api_endpoint`). Stored in
  `mailchimp_connections` (service role only), with the chosen audience, mode and last sync / error.
- **Who goes in:** the clients table (`scheduling.clients`, else the website contact table, else a
  Clients/Customers table with an email field) — `contactSource` in `src/integrations/mailchimp.ts`.
  Default "only clients who agreed": a marketing tick box on that table (label like "OK to email offers",
  "Newsletter", "Marketing"); the card offers to add one. "Everyone with an email" needs the owner to
  confirm they have permission, and an unticked box still keeps a client out.
- **How:** `PUT /lists/{id}/members/{md5(lowercase email)}` with `status_if_new: "subscribed"`, so people
  who unsubscribed stay unsubscribed. Unticking the box unsubscribes them. Deleting a client doesn't remove
  them from Mailchimp. Sync runs right after a save (`after()`) and in the 5-minute job; "Sync now" sends
  everyone (up to 5,000, five at a time). Failures never block a save; they show on the card.

## Social accounts (post + stats)
Owners connect each network once (OAuth) in Settings › Integrations › Social accounts, then post to any of
them at once — now or scheduled — on the **Social** page (or ask the owner agent: `social_post`, which always
waits for their OK) and see followers plus 28-day numbers (Stats tab, `social_stats`).
- Code: `src/integrations/social/` (one file per network, plain HTTPS, tested with a fake fetch),
  `src/server/social.ts` (tokens, publishing, stats), routes `/api/integrations/social/<network>/start|callback`.
- Tables: `social_accounts` (tokens, service role only), `social_posts` (text, media paths, per-account
  results), `social_stats` (a daily snapshot per account, so follower change can be shown).
- The 5-minute cron publishes scheduled posts, finishes videos the network was still processing, renews
  tokens (Instagram before its 60 days, Google/TikTok when expired) and refreshes stats older than 12 h.
- Photos/videos go to the business's folder in `record-files`; networks get a 24 h signed link
  (TikTok gets `/api/social/media`, a signed proxy on our domain, because it only pulls from verified domains).
- Redirect URI for every network: `https://<app>/api/integrations/social/<network>/callback`
  (`google`, `instagram`, `facebook`, `tiktok`, `linkedin`). A network without its env vars shows "Coming soon".

| Network | Env vars | Platform setup / review needed |
|---|---|---|
| Google Business Profile | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (same app as Calendar; `GOOGLE_BUSINESS_PROFILE=off` hides it) | Request Business Profile API access for the Cloud project, enable My Business Account Management, Business Information, Performance, Place Actions and the v4 My Business API; `business.manage` scope on the consent screen (verification). |
| Instagram | `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` | Meta app with "Instagram API with Instagram Login"; App Review for `instagram_business_content_publish` and `instagram_business_manage_insights`. Professional (business/creator) accounts only. |
| Facebook Pages | `META_APP_ID`, `META_APP_SECRET` (optional `META_GRAPH_VERSION`) | Facebook Login for Business; App Review + business verification for `pages_manage_posts`, `pages_read_engagement`, `read_insights`. |
| TikTok | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | Login Kit + Content Posting API (Direct Post) with `video.publish`, `user.info.stats`, `video.list`; verify the app domain (URL prefix `https://<app>/api/social/media`). Until TikTok audits the app, posts are private ("Only me") — the post says so. |
| LinkedIn | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` (optional `LINKEDIN_VERSION`) | "Sign In with LinkedIn (OpenID)" + "Share on LinkedIn" posts to the owner's profile. Company pages and their stats need the Community Management API (application), then set `LINKEDIN_PAGES=on`. Tokens last 60 days; the card warns a week before. |

What each posts: Google — text (≤1,500) + one photo + a Book/Learn more button; Instagram — photo, carousel
(≤10) or reel; Facebook — text, link, one photo or a video; TikTok — one video or photos; LinkedIn — text +
one photo (video later). The composer checks every network's rules while the owner types.

## One-click
- **Stripe Connect** (embedded components, networked onboarding for existing Stripe users). Deposits, payment
  links, recurring rent/memberships, refunds; platform fee possible. Fallback: "use payment links for now".
- **Google / Outlook calendar sync** for staff busy times (Google calendar scopes: verification, no security assessment).
- **Gmail send-as** (`gmail.send`, sensitive scope, no assessment). Avoid inbox **read** scopes in v1 —
  restricted, require yearly CASA assessment.

## Long tail
Integration service (Nango / Composio / Pipedream Connect) for Etsy, Shopify, QuickBooks, Square, etc.,
plus generic webhook in/out. Every connector is described once (auth, triggers, actions, fields) and used by the
automation builder, the agents and the MCP server alike.

## Competitor imports
Square has a real Bookings API (two-way possible; seller-level writes need a paid Square plan). Vagaro API is
gated (card processing + approval). Fresha has no public API (reporting-only data connector). Strategy: CSV/API
**import + switch-day flow**, optional short run-in sync for Square only.

## WhatsApp
- **Customer line per business** (phase 3): Meta Tech Provider via Twilio. Buy number via API (Twilio handles
  the verification code), owner completes one Embedded Signup popup (pre-filled), then register sender, submit
  starter templates, route to customer agent. Or connect/migrate an existing number (coexistence with the
  WhatsApp Business app supported). Display name approval and template approval take time.
- **Owner line**: not in v1. Owners use in-app chat. If added later: one shared platform number, routed by
  verified phone; note Meta's Jan 2026 rule against AI-as-primary-product on the Business API.
- Test a Canadian Twilio number end to end before committing to them.
