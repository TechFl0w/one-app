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

## Health
Settings › Integrations lists every connection with a status pill (Connected / Not connected / Needs
attention / Coming soon) and what uses it, with a "needs attention" summary on top. When a connection
breaks and needs the owner — Google Calendar, YouTube or Mailchimp access removed, Stripe pausing card payments,
the WhatsApp number going offline — they get a notification (Notifications in the menu) once a day per
connection while it stays broken (`src/integrations/health.ts`, `src/server/connectionAlerts.ts`).
Passing sync errors only show on the card.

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

## Turning YouTube on (once, for the platform)
Uses the same Google Cloud project and OAuth client as Google Calendar (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).
1. Google Cloud → APIs & Services → Library: enable **YouTube Data API v3** and **YouTube Analytics API**.
2. OAuth client → Authorised redirect URIs: add `https://<app>/api/integrations/youtube/callback`.
3. OAuth consent screen → scopes: `youtube.force-ssl` and `yt-analytics.readonly` (plus `openid`, `email`).
   Both are **sensitive**: Google has to verify the app before strangers can connect (a demo video of the
   flow, up to ~10 days). Until then add each tester under Test users (100 max).
4. Vercel → that environment (Preview for staging, Production for live): set `YOUTUBE_ENABLED=true` and redeploy.
   Until then YouTube is hidden from Integrations (the card says "Coming soon") while Calendar keeps working,
   so shops never see a Connect button that ends on Google's `redirect_uri_mismatch` page. Set it per
   environment, only after that environment's redirect URI from step 2 is added.
Owners then connect in Settings › Integrations › YouTube (or Marketing, beside Instagram and Facebook) and work in `/b/<id>/youtube` (or ask the assistant).
- **One channel per business** (`social_connections`, token in Vault). Connecting another channel drops the
  old one's copied comments and stats. Disconnect deletes our copy only; the Google token isn't revoked,
  because that would also cut a Calendar connection made with the same Google account.
- **Quota:** 10,000 units a day for the whole app, shared by every business. An upload costs about 100,
  a reply 50, a comment page 1. The 5-minute job (`/api/cron/social`) sends waiting uploads, copies comments
  every 15 minutes and stats once a day, and stops for the day when YouTube says the quota is used up.
  Ask Google for more quota (the audit form) before many businesses use it.
- **The business's own posts and channels** (`integrations/youtubeRecords.ts`): with the daily stats, every
  upload's views, likes and comments go onto its post, each public video the business has no post for gets
  one, and the YouTube channel record gets the subscriber count. Nothing is configured: posts are the table
  with a "Views" number and a link field, channels the table with "Followers"/"Subscribers". A post matches
  by the video link, by the upload it was sent from, or by title when it has no link yet. About 2 quota
  units per 50 videos a day.
- **Uploads** come from a file in a record (video fields, up to 200 MB) or from a link (`youtube_post_video`'s
  `video_url`, or a record field holding one): a Google Drive or Dropbox share link, or any direct https download
  link, up to YouTube's own 256 GB. Either way they go to YouTube's resumable upload in 16 MB pieces across job
  runs; a link is read a piece at a time with Range requests (`src/integrations/videoLink.ts`) and never stored.
  The link is checked before the owner confirms (a video, size known, Range works; Drive files must be shared
  "Anyone with the link"). Every hop must be https on port 443 and connect to a public address (checked at
  connect time). A scheduled video goes up private with `publishAt`. Videos on a channel that isn't
  phone-verified are capped at 15 minutes by YouTube.
- **Comments:** YouTube has no comment webhook, so they're polled. "Hide" holds a comment for review in
  YouTube Studio (it can be approved again); nothing here deletes comments.
- The assistant has `youtube_overview`, `youtube_comments`, `youtube_comment_action`, `youtube_post_video`
  and `youtube_cancel_upload`; replies, hiding and posting wait for the owner's confirmation.

## Turning CNH FieldOps on (once, for the platform)
For farms on the Farm Hub module (tables `tbl_equipment` with `fld_eq_serial`, and `tbl_hours`): Case IH, New Holland
and Steyr machines and their hours come in from CNH FieldOps. The Integrations row only shows on such businesses.
1. CNH Developer Portal (develop.cnh.com, company email): register the app in **Staging**, callback
   `https://<staging app>/api/integrations/cnh/callback`. Production is a separate app, promoted on request, with its own keys.
2. Vercel env for that environment: `CNH_CLIENT_ID`, `CNH_CLIENT_SECRET`, `CNH_SUBSCRIPTION_KEY`, and `CNH_ENV=production`
   for the live app only. Without the keys the card says "Coming soon".
3. Optional: webhook subscriptions in the portal (Webhooks → Add New Subscription) to `https://<app>/api/webhooks/cnh`
   with `CNH_WEBHOOK_TOKEN` as the token. The route answers CNH's validation check; reading the notices comes later.
Owners then connect in Settings › Integrations › CNH FieldOps: they sign in with their FieldOps account (it needs the
Farm Manager title and one earlier sign-in to FieldOps) and allow Tailor Waves.
- Sign-in is OAuth 2.0 with `offline_access` at CNH's identity server (`stg.identity.cnhind.com` / `identity.cnhind.com`);
  the refresh token is in Vault (`cnh_connections`, service role only). Data calls go to `stg.api-data.cnh.com/v1` /
  `api-data.cnh.com/v1` with the bearer token and the `Ocp-Apim-Subscription-Key` header.
- **Bring in machines** reads the fleet snapshot (ISO 15143-3), adds machines Equipment doesn't have (matched by serial
  or VIN, never overwritten) and adds an Hours reading where the meter went up. Telemetry needs the machine's data
  licence (EULA) accepted in FieldOps.
- Disconnect revokes the refresh token at CNH; machines and hours already brought in stay.
- Next: fields and boundaries, operations as draft farm jobs, webhooks driving the sync.

## Guided (no API)
- **Google Business Profile:** copy the booking link → business.google.com → Edit profile → Booking
  (or Contact › Appointment links); the review link (Ask for reviews) is `business.reviewUrl`, used by
  review requests. The owner ticks "I've added it" → `business.listings.google` (a change set).
- **Instagram & Facebook:** booking link in the bio / "Book now" action button and the page's Book now
  button; ticks in `business.listings.instagram` / `.facebook`. Messages in the Inbox need Meta app review: later.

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

## Zapier
Owners make a key under Settings › Integrations › Zapier (an ordinary business token named "Zapier key";
owners and admins only, not part of the AI apps add-on). The Zapier app (`integrations/zapier-app`,
README there has the publishing steps) calls `/api/zapier/*` with it: `me` (connection test), `tables`,
`fields?table=&mode=create|update|output|status`, `records?table=&event=new|changed|status` (polling
triggers, newest first), `POST records`, `GET|PATCH records/<id>`, `search?table=&field=&value=`.
`table` takes an id or `@enquiries`, `@bookings`, `@clients`, `@quotes`, `@invoices`. Logic is pure in
`src/integrations/zapier.ts`. Sensitive fields never go out or in; price changes are refused (they need
the owner's confirmation in the app). Writes are source "mcp" ("A connected app" in the activity log) and
start automations. `ZAPIER_INVITE_URL` (optional) links the private Zapier app from the settings page.
Next: REST hooks (instant triggers) using `record_events`.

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

## Staff texts (Twilio)
A shop texts its own employees from Settings › Team (`src/server/staffTexts.ts`). Every shop has it with no
setup: texts go from Tailor Waves' verified toll-free number (`TWILIO_STAFF_FROM`) starting with the shop's
name, or from the shop's own number once it has one (WhatsApp & texts). Each person replies YES to an invite
text before they get anything; STOP/START are handled by the carrier and Twilio and mirrored in
`staff_phones.status`. Replies from a staff phone go to the shop's notifications and never to the customer
assistant. `staff_phones.user_id` links a phone to a team member, for roles and permissions later.
Own number: the "Your own local number" add-on (Stripe lookup key `one_local_number_monthly`; Pro includes
it) lets the shop buy a number in Settings › WhatsApp & texts, in its own sub-account. A local Canadian
number needs Canada 10DLC registration (a US one, A2P 10DLC) in Twilio before carriers deliver its texts;
a super admin marks it registered in Control center › Shops, and staff texts move to it then.
Public consent page (Twilio's opt-in proof): `/legal/staff-texts`, built from the same texts the app sends.
Not yet: texting staff from automations or the assistant, charging shops per text, and releasing a
number when the add-on ends.
