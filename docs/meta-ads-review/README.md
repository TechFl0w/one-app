# Meta ads review: what to enter and record (later review)

Permission write-ups for the **ads** part of Tailor Waves: owners see how their Facebook and Instagram ads are
doing, pause or resume them, change a budget and boost a post. This is a **second, later** App Review. The first
review (Instagram and Pages, `docs/meta-app-review/`) stays as it is and does not include anything here.

Checked against Meta's docs on 2026-12-13 (sources at the end). Nothing here has been submitted, and the ads
feature is not built yet. Submit this only once the feature below works, because Meta rejects permissions the
app doesn't visibly use.

## 0. Before you start

- **Money rule.** Tailor Waves never spends ad money on its own. Every step that can start or raise spending
  (boost a post, resume an ad, raise a budget, create an ad) shows the amount, the dates and the most it can
  cost, and runs only after the owner presses **Confirm**. The AI assistant can draft these but cannot confirm
  them, and automations can't run them. Pausing is always one tap. Payment stays in the owner's own Meta
  billing: Tailor Waves never sees or stores a card.
- **Facebook Login for Business is needed for ads.** Meta's Instagram ads guide works through an Instagram
  account that is connected to a Facebook Page, and every ad needs the Page ID. The Instagram Login connection
  from the first review doesn't cover ads. So the "Connect Facebook" button asks for the Pages permissions and,
  for owners who turn on ads, the ads permissions below, in one Meta login (a Facebook Login for Business
  configuration).
- **The owner needs, on Meta's side:** a Facebook Page, an ad account with a payment method, and (for
  Instagram) their Instagram professional account connected to that Page. Tailor Waves can't add a payment
  method; Meta only allows that in its own billing screens.
- **Two separate approvals.** (1) App Review gives *Advanced access* to each permission, which is what lets
  the app work on other businesses' ad accounts. (2) The **Marketing API Access Tier** feature (called
  "Ads Management Standard Access" before May 2026) moves from *Limited* to *Full* by usage alone: at least
  500 Marketing API calls in the last 15 days with under 15% errors over the last 500. Limited access is
  heavily rate limited and meant for development. Passing one doesn't pass the other.
- Keep the app in **Development mode** until review passes. Everyone with a role on the app can use every
  permission there, on ad accounts they manage, so the build, the 500 calls and the recordings all happen
  with your own Page and ad account.
- Business verification: done (Building Waves). After approval, Meta asks for a **Data Use Checkup** once a
  year; missing it switches the app off.

## 1. Use cases

Add in the app dashboard (in addition to the first review's two):

1. **Measure ad performance data with Marketing API**
2. **Create & manage ads with Marketing API**

Both carry `ads_management`, `ads_read`, `business_management`, `pages_show_list`, `pages_read_engagement` and
the Marketing API Access Tier feature. Request for review only the permissions the build uses at that point.
Don't request `leads_retrieval`, `catalog_management`, `page_manage_metadata` or `threads_business_basic`:
we don't do lead forms, catalogs or Threads.

## 2. Permissions to request (Advanced access)

| # | Permission | What Tailor Waves does with it | Needed from |
|---|---|---|---|
| 1 | `ads_read` | Ad results: spend, reach, clicks, results and cost per result, per ad and per day | Phase 1 |
| 2 | `business_management` | List the ad accounts in the owner's business portfolio so they pick which one to connect | Phase 1 |
| 3 | `ads_management` | Pause, resume and change budgets of the owner's ads; boost a post as an ad | Phase 2 |
| 4 | `pages_manage_ads` | Run ads with the connected Page as the advertiser | Phase 3, only if test calls show it's needed |
| 5 | `instagram_basic` | List the Page-connected Instagram account's posts so the owner picks one to boost | Phase 3, only if test calls show it's needed |

`pages_show_list` and `pages_read_engagement` are already in the first review; `ads_management` depends on
both, and `pages_manage_ads` on `pages_show_list`. Rows 4 and 5: try boosting in Development mode without them
first, and request them only if Meta's API asks for them, because each unused permission risks the review.

### Descriptions to paste (one per permission)

**ads_read**
Tailor Waves is a workspace for small businesses and creators, such as a local glasses shop. After the owner
connects Facebook and chooses their ad account, we use ads_read to show how their own ads are doing: amount
spent, reach, impressions, clicks, results and cost per result, per ad and per day, next to their bookings and
sales in Tailor Waves. We store the daily figures with their business to draw charts, show them only to the
owner and their team, and delete them when the owner disconnects. We never use this data for our own
advertising or share it. Without this permission the Ads page would be empty and owners would have to open Ads
Manager to see their results.

**business_management**
Many small businesses keep their ad account inside a Meta business portfolio. We use business_management to
list the ad accounts in the portfolios the owner chose when connecting, so they can pick the one Tailor Waves
should show and manage. We store only the chosen ad account's ID, name, currency and time zone. We don't create,
claim or change business assets, people or permissions. Without this permission owners whose ad account sits in
a business portfolio couldn't pick it.

**ads_management**
From the Ads page, owners manage their own running ads. We use ads_management to pause and resume an ad, to
change its daily or total budget, and to boost one of their own Facebook or Instagram posts as an ad with a
budget, dates and a local audience they set. Every action that can spend money shows the amount, the dates and
the most it can cost, and runs only after the owner presses Confirm; our AI assistant can suggest a change but
can't confirm it. We store the IDs, names, status and budgets of the ads the owner manages and delete them on
disconnect. Without this permission owners could only look at results and would have to switch to Ads Manager
for every change.

**pages_manage_ads** (only if requested)
When an owner boosts a post, the ad runs in the name of their connected Facebook Page. We use pages_manage_ads
to create that ad for the Page the owner chose, only when they press Confirm on the boost. We store nothing new
beyond the ad's ID and status. Without it the owner couldn't boost their Page's posts from Tailor Waves.

**instagram_basic** (only if requested)
To boost an Instagram post, the owner picks the post in Tailor Waves. We use instagram_basic to list the recent
posts of the Instagram professional account connected to their Facebook Page (thumbnail, caption, date), so they
can choose one. We keep only the chosen post's ID with the ad. Without it the owner couldn't pick which
Instagram post to boost.

## 3. Testing instructions for reviewers (App Review › Testing)

Reviewers use their own Meta test accounts, Page and ad account. Never give them your own Facebook password.

> 1. Go to https://app.tailorwaves.com/login and sign in with email `<reviewer test login>` and password `<…>`.
> 2. Open Settings › Integrations. Press **Connect Facebook**, sign in with your test account, choose your
>    business portfolio, Page and ad account, and allow the requested permissions.
> 3. Back in Tailor Waves, choose the ad account under **Ads account** (business_management).
> 4. Results: open Ads. Each ad shows spend, reach, clicks and cost per result; click one for its daily chart
>    (ads_read).
> 5. Manage: on an ad, press Pause, then Resume, then Change budget › enter a new daily budget › Confirm
>    (ads_management).
> 6. Boost: open Social › Posts, pick a post › Boost › goal, area, daily budget and days › Confirm. The new ad
>    shows "In review" on the Ads page (ads_management).
> 7. To remove access: Settings › Integrations › Disconnect. Data deletion instructions:
>    https://app.tailorwaves.com/legal/data-deletion

Reviewers may spend a little from their test ad account in step 6. Say so in the notes, and suggest the lowest
daily budget and one day. Adjust menu names to match the build.

## 4. Screen recordings (one per permission)

Same rules as the first review: 1080p or better, window 1440 px wide or less, English UI, no audio, enlarged
cursor, captions where a button isn't obvious. Start every recording with the Meta login.

**Common opening:** signed-out browser › Tailor Waves › sign in › Settings › Integrations › Connect Facebook ›
Meta's login shows the business portfolio, Page and ad account choices and the permission list › Allow › back in
Tailor Waves the card shows "Connected to <Page name>" and the ad account name.
Caption: "The owner connects their own Page and ad account and grants access."

1. **business_management:** after connecting, open the Ads account picker: the portfolio's ad accounts are
   listed › pick one › "Ads account: <name>" shows. Caption: "We list the owner's ad accounts so they pick one."
2. **ads_read:** open Ads › the ads list with spend, reach, clicks and cost per result › click one ad › the
   daily chart. Then open Ads Manager in another tab and show the same figures for that ad.
   Caption: "Results of the owner's own ads, shown only to them."
3. **ads_management:** on a running ad press Pause › status Paused › show it paused in Ads Manager › Resume ›
   the confirmation shows the daily budget and the most it can spend › Confirm › Active in Ads Manager. Then
   Change budget › new amount › Confirm › show the new budget in Ads Manager. Then boost a post: pick post ›
   Boost › set budget and days › the confirmation shows the total › Confirm › the new ad appears in Ads Manager
   as in review. Caption the confirmation: "Nothing that spends money happens without the owner's Confirm."
4. **pages_manage_ads** (if requested): the boost from recording 3, pointing at the Page name shown as the
   advertiser in the confirmation and in Ads Manager.
5. **instagram_basic** (if requested): Boost › choose Instagram › the Instagram posts list loads › pick one ›
   continue to the confirmation.

Before submitting, check App Review › Permissions shows a successful call for each permission in the last 30
days. Check the Marketing API Access Tier under App Review › Features too; if it still says Limited, the
usage (500 calls in 15 days, under 15% errors) hasn't been reached yet.

## 5. Submit

App Review › Requests › add the permissions above that the build uses › paste each description › upload each
recording › add the testing instructions › answer the data handling questions › submit. Keep the app live for
the first review's permissions; ads permissions stay Standard until this review passes.

## Sources

- Marketing API authorization and access levels: https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization
- Marketing API Access Tier rename and thresholds: https://developers.meta.com/blog/updates-to-ads-management-standard-access-feature/
- Marketing API use cases: https://developers.facebook.com/documentation/development/create-an-app/marketing-api-use-cases
- Permissions reference: https://developers.facebook.com/docs/permissions
- Instagram ads get started: https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/instagramads/get-started
- Use posts as Instagram ads: https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/use-posts-as-ads
- Campaign creation: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/campaigns
- Special ad categories: https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category
- Ad account (spend cap, payment method): https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account
- Facebook Login for Business: https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business
- Tech Provider access verification retired (Oct 2026): https://developers.facebook.com/blog/post/2026/10/09/retiring-access-verification-for-tech-provider-apps/
