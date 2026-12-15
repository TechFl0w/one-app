# Ad sources and server events

Adds to the browser pixels in docs/generated-code.md › Ad tracking.

## Where each lead and booking came from

- The browser keeps the link's campaign tags (`utm_source`, `utm_medium`, `utm_campaign`) and ad
  click ids (`gclid`, `gbraid`, `wbraid`, `fbclid`, `ttclid`) for the tab (`rememberLanding`, called
  by `SiteTracking` on every public page), so they still count when the visitor books on `/book`.
- A contact form or booking sends them with `visitTags()` (`src/components/site/visit.ts`): the tags,
  the page (no query), a new event id, the ad platforms' own browser ids (`_fbp`, `_fbc`, `_ttp`
  cookies) and the visitor's cookie choice.
- The server checks every value (`readVisit`, `src/engine/adEvents.ts`, tested) and saves one
  `public.ad_sources` row per lead or booking record that came from a tagged link or an ad. Owners
  and admins can read it; only the server writes it. The user agent is kept only when the event may
  go to the ad platforms.

## Server events (Meta Conversions API, TikTok Events API)

- The owner pastes a token in Settings › Website › Ads & tracking › Server events. It is saved in
  Vault as a business secret (`META_CONVERSIONS_TOKEN` for graph.facebook.com, `TIKTOK_EVENTS_TOKEN`
  for business-api.tiktok.com); `website/tracking-actions.ts` (owners and admins only).
- A lead sends `Lead`; a confirmed booking sends `Schedule` with the service price; a booking held
  for a deposit sends `Schedule` when Stripe reports the deposit paid (`applyStripeEvent`), with the
  deposit as its value. Sent after the visitor has their answer (`after()`), never blocking it.
- Each goes only with the pixel id, the token, the visitor's yes (or `askConsent: false`) and
  something the platform can match by (click id or browser id): `planSends`. The outcome per platform
  is kept in `ad_sources.sent`; a platform already sent is never sent again.
- The browser pixel sends the same event name with the same event id (`eventID` for Meta,
  `event_id` for TikTok), so each platform counts it once. A paid deposit brings the id back on the
  return address (`?paid=1&e=…`).
- Never sent: names, emails, phone numbers, IP addresses or hashed versions of them.
