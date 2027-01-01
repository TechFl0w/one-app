# Search (SEO) for tailorwaves.com

Tailor Waves' own marketing site, not the business websites it builds (those: `src/app/s/[slug]/render.tsx`).

## Audit (Dec 15, 2026, live site read)

| Check | Before | Now (PR "SEO for tailorwaves.com") |
|---|---|---|
| Title | "Tailor Waves: your business, made to measure" (brand line, no search words) | "Small business booking, invoices and website \| Tailor Waves" |
| Description | Brand-led | Names booking, client records, quotes, invoices, website and the free trial |
| One address | Same page on `tailorwaves.com`, `www.tailorwaves.com` and `app.tailorwaves.com/welcome`, no canonical | `www` moves to the bare domain (308); canonical `https://tailorwaves.com/` on the page |
| Share card | `og:image` on `app.tailorwaves.com`, no `og:url` | Both on `tailorwaves.com` |
| robots.txt | Redirected to the app's sign-in page | `tailorwaves.com/robots.txt`: allow all, points at the sitemap |
| sitemap.xml | Redirected to sign-in | `tailorwaves.com/sitemap.xml` lists the home page |
| Structured data | None | Organization, WebSite, SoftwareApplication (JSON-LD) |
| Search Console | Not set up | Needs Daan's Google account (below) |
| Headings | One H1, four H2s, real text in the HTML | Unchanged (fine) |
| Images | `next/image`, WebP, alt text | Unchanged (fine) |

Not checked: real page speed (PageSpeed Insights couldn't be reached from the build environment). Run
<https://pagespeed.web.dev/> on `https://tailorwaves.com` once this is live.

Left for later:
- **Speed:** the landing page loads Clerk (sign-in) and four font families through the root layout although
  it signs no one in. Moving it into its own route group without `ClerkProvider` would cut JavaScript; do it
  if PageSpeed shows a slow LCP or high blocking time.
- **app.tailorwaves.com/robots.txt** answers with the sign-in page. Settle it together with business-site
  robots/sitemaps (sites also live at `app.tailorwaves.com/s/<slug>`), so the two don't fight.
- Legal pages answer on both addresses; they're left out of the sitemap for that reason.
- `offers` (price) in the SoftwareApplication data once the price's currency is settled in Stripe.

## Search terms to aim for

A starting list from what the product does and who it's sold to. Not yet checked against search volumes:
check in Google Keyword Planner (free with a Google Ads account) and, after a few weeks, in Search Console.

- **What it is:** small business management software · all-in-one app for small business · booking and
  invoicing software · CRM and booking for small business · AI business assistant.
- **By trade (one page each):** salon booking software · auto repair shop software · landscaping quote and
  invoice software · chiropractor booking software · optical store / glasses store inventory software.
- **Websites:** website builder for small business with online booking · website for local business.
- **Local:** small business software Vancouver / British Columbia / Canada (smaller, easier to win).
- **Later, once social features are live:** social media management for small business · post to Instagram,
  TikTok and YouTube from one app.

## Content ideas

1. **Trade pages** (`/salons`, `/auto-repair`, `/landscaping`, `/chiropractors`, `/optical-stores`): the
   matching demo, screenshots and what Tailor Waves sets up for that trade. Highest value; each targets one
   group of searches above. Add each to `FRONT_DOOR_PAGES` in `src/engine/frontDoorSeo.ts` and let the front
   door pass its path (`src/engine/frontDoor.ts`).
2. **"Day 1 to a million" series:** a page per episode on tailorwaves.com with the video embedded, a short
   write-up of what was built that day and a link to try it. Pages keep earning searches after the video's
   first week; add `VideoObject` data.
3. **Build stories** (with the owner's permission, real numbers only): "A booking site for a Vancouver
   chiropractor in one afternoon", "Stock and orders for a glasses store".
4. **Pricing page** (`/pricing`): people search "<product> price"; one clear page with the trial and the plans.
5. **Comparisons**, only with checked, current facts: Tailor Waves vs Square Appointments, Jobber, Vagaro, Fresha.
6. **Templates and blueprints** (the business-social idea): each public template as its own page.
7. **Google Business Profile** for Tailor Waves itself (BC), linking to tailorwaves.com.

## Google Search Console (Daan's account)

1. Sign in at <https://search.google.com/search-console> with the Google account that should own it.
2. Add a **Domain** property: `tailorwaves.com` (covers www, app and every subdomain).
3. Google shows a `google-site-verification=…` TXT record. Add it where tailorwaves.com's DNS is managed
   (Vercel → Domains → tailorwaves.com → DNS records, if the nameservers are Vercel's), then press Verify.
   Alternative: a URL-prefix property for `https://tailorwaves.com/` with the HTML tag method; put the code in
   the Vercel variable `GOOGLE_SITE_VERIFICATION` and redeploy.
4. Sitemaps → submit `https://tailorwaves.com/sitemap.xml`.
5. URL inspection → `https://tailorwaves.com/` → Request indexing.
6. Optional: Bing Webmaster Tools can import the property from Search Console in one step.

## Google Analytics (Daan's account)

Counts visits to Tailor Waves' own pages: tailorwaves.com, sign-in and onboarding, the legal pages, the
demo and the app. Never a business's website, booking page or customer links (a business adds its own
Google tag in Settings › Website › Ads & tracking). Code: `src/components/analytics/PlatformAnalytics.tsx`,
rules in `src/engine/platformAnalytics.ts`.

- **Consent:** Google's Consent Mode. Analytics cookies only after the visitor accepts the banner (asked
  once, shared by tailorwaves.com and app.tailorwaves.com; "Cookie settings" on the landing page footer and
  the privacy page asks again). Before that Google gets cookieless pings, so visits still count. Advertising
  consent is always denied. No banner on the full-screen demo.
- **What Google gets:** page addresses with ids and tokens replaced (`/b/[business]/p/customers`,
  `/invite/[token]`), only campaign parameters (utm_*, gclid…), no page titles from inside the app, and one
  event, `create_app`, when someone builds their app at the end of onboarding.

Setup, once per environment (a separate property for staging keeps test visits out of the real numbers):
1. <https://analytics.google.com> → Admin → Create → Property ("Tailor Waves", time zone and currency) →
   Business details → Create.
2. Data collection → Web → website URL `tailorwaves.com`, stream name "Tailor Waves" → Create.
3. In the stream: Enhanced measurement → gear → Page views → Show advanced settings → turn off **Page changes
   based on browser history events** (the app sends its own page views, with ids taken out) → Save.
4. Copy the Measurement ID (G-…) into Vercel → Settings → Environment Variables as
   `NEXT_PUBLIC_GA_MEASUREMENT_ID` (Production for live, Preview for staging), then redeploy.
5. Optional: Admin → Events → mark `create_app` as a key event; Admin → Data settings → Data retention → 14 months.
