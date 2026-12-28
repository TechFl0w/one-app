# Meta app review: what to enter and record

Everything to fill in for the Meta developer app (Instagram + Facebook Pages) and to record for App Review.
Checked against Meta's docs on 2026-12-12 (sources at the end). Nothing here has been submitted.

Business verification: done (Building Waves).

> **Tailor Waves Meta app (Dec 28):** see `tailor-waves-app.md`. It adds WhatsApp and Messenger, moves Instagram
> to Unified Login and brings messages into scope; this file stays as the One App plan.

## 0. Before you start

- **The Instagram and Facebook connection has to exist in the app before you can record.** Meta wants a screen
  recording of *our app* using each permission, plus at least one successful API call per permission in the
  30 days before you submit. YouTube is being built first; Instagram and Facebook follow the same pattern.
  Everything in sections 1–3 can be entered now.
- Keep the Meta app in **Development mode** until review passes. In Development mode everyone with a role on the
  app (you as admin, plus testers you add) can use every permission, so the build and the recordings work
  before approval.
- **Instagram:** the account must be a *professional* account (Creator or Business). A personal account can't
  be connected. Switching is free and can be undone, in Instagram's settings under the account type. No
  Facebook Page is needed for Instagram Login.
- **Facebook:** the API works with **Pages**, not personal profiles. Use a Page you manage (for example
  History Bites or Building Waves). Posting to a personal profile isn't possible through the API.
- **TikTok** isn't part of Meta's review. It has its own app review on TikTok for Developers, later.

## 1. App settings (Settings › Basic)

| Field | Value |
|---|---|
| Display name | **Tailor Waves** (matches the privacy policy and the brand you'll promote). No "Facebook", "FB", "Insta" or Meta logos. |
| App icon | `app-icon-1024-T.png` (1024 × 1024 PNG, white T on forest green) |
| Category | **Business and Pages** |
| App purpose | **Clients** (other businesses and creators use it, not only Building Waves) |
| Privacy policy URL | `https://<app address>/legal/privacy` |
| User data deletion | Choose **Data deletion instructions URL**: `https://<app address>/legal/data-deletion` |
| Terms of service URL | `https://<app address>/legal/terms` |
| App domains | the app's domain (for example `app.tailorwaves.com`) |
| Contact email | an inbox you read; review results go there |

`<app address>` is the live production address. Meta's crawler must get a 200 from these pages (test with
Meta's Sharing Debugger before submitting).

Instagram (Instagram API setup with Instagram business login › Business login settings): use the same deletion
instructions URL for "Data deletion request URL". A signed deletion callback can come with the connection build;
the instructions page is accepted in the meantime.

## 2. Use cases and permissions

Add two use cases in the app dashboard:

1. **Manage messaging & content on Instagram** (Instagram API with Instagram Login)
2. **Manage everything on your Page** (Facebook Login for Business, Pages API)

Request only these. We don't do Instagram or Messenger messages, ads or Business Manager, so we leave those out
(asking for unused permissions gets the whole review rejected).

| # | Permission | What One App does with it |
|---|---|---|
| 1 | `instagram_business_basic` | Show the connected account's name, username, picture and posts |
| 2 | `instagram_business_content_publish` | Publish photos, carousels and Reels the creator scheduled |
| 3 | `instagram_business_manage_comments` | Comment inbox: read, reply to, hide and delete comments |
| 4 | `instagram_business_manage_insights` | Stats: reach, views, likes, saves, followers, per post and per day |
| 5 | `pages_show_list` | List the Pages the person manages so they pick which to connect |
| 6 | `pages_read_engagement` | Read the Page's posts, follower count and metadata |
| 7 | `pages_manage_posts` | Publish and schedule posts, photos and videos to the Page |
| 8 | `pages_read_user_content` | Read visitors' comments on the Page's posts; delete abusive ones |
| 9 | `pages_manage_engagement` | Reply to comments as the Page, like comments |
| 10 | `read_insights` | Page and post stats (with `pages_read_engagement`) |

Dependencies Meta checks: `pages_read_engagement` needs `pages_show_list`; `pages_manage_posts` needs both;
`pages_manage_engagement` needs `pages_read_user_content` and `pages_show_list`. Request them together.

### Descriptions to paste (one per permission, each written separately as Meta asks)

**instagram_business_basic**
Tailor Waves is a workspace for small businesses and creators. After a creator connects their Instagram
professional account, we use instagram_business_basic to show which account is connected (name, username,
profile picture) and to list the account's recent posts, so the creator can see their content next to their
plans, pick a post to check its comments or stats, and confirm a scheduled post went out. We store the account
ID, name and username with their business in Tailor Waves and delete them when they disconnect. Without this
permission the creator couldn't see which account is connected or browse their posts inside the app.

**instagram_business_content_publish**
Creators plan and schedule their posts in Tailor Waves. When a scheduled post is due, or when the creator presses
"Post now", we use instagram_business_content_publish to publish the photo, carousel or Reel and caption they
prepared to their own professional account. We never post anything the creator didn't write or approve and
schedule. The post's media ID is kept so the creator sees it was published. Without this permission creators
would have to leave the app and post by hand, which is the main job the app does for them.

**instagram_business_manage_comments**
Tailor Waves gathers comments from the creator's posts into one inbox. We use instagram_business_manage_comments
to read new comments on the creator's own media, post the replies the creator writes (or drafts with our AI
assistant and approves), and hide or delete comments the creator chooses to remove, such as spam. Comments are
stored with the business so the creator can search them and mark them done, and are deleted when the account is
disconnected. Without this permission the creator couldn't see or answer their comments from the inbox.

**instagram_business_manage_insights**
Tailor Waves shows creators how their content performs so they can plan what to make next. We use
instagram_business_manage_insights to read account insights (reach, views, follower count over time) and media
insights (views, likes, comments, saves, shares) for the creator's own account and posts. We store daily
figures with the business to draw charts and compare posts, and delete them on disconnect. Data is only shown
to the creator and their team; it is never sold or used for advertising. Without it the stats page would be
empty.

**pages_show_list**
When a business connects Facebook, Tailor Waves uses pages_show_list to list the Pages the person manages, so
they can choose which Page to connect. We store only the chosen Page's ID and name. Without this permission the
person couldn't pick their Page.

**pages_read_engagement**
After a Page is connected, Tailor Waves uses pages_read_engagement to show the Page's own posts and basic details
(name, picture, follower count) in the app, so the business can see what was published, open a post's comments
or stats, and confirm scheduled posts went out. Data is stored with the business and deleted on disconnect.
Without it the business couldn't see their Page's posts in the app.

**pages_manage_posts**
Businesses plan and schedule Facebook posts in Tailor Waves. We use pages_manage_posts to publish the text,
photos or videos they prepared to their Page at the time they chose, or straight away when they press "Post now",
and to delete a post they remove from their plan. We never post anything they didn't write or approve. Without
this permission they'd have to post to the Page by hand.

**pages_read_user_content**
Tailor Waves gathers comments on the Page's posts into the business's comment inbox. We use
pages_read_user_content to read comments visitors leave on the Page's own posts (name and text) so the business
can answer them, and to delete a comment the business chooses to remove, such as spam or abuse. Comments are
stored with the business and deleted on disconnect. Without it the business wouldn't see visitor comments.

**pages_manage_engagement**
From the comment inbox, a business replies to visitors. We use pages_manage_engagement to post the reply the
business wrote (or approved after the AI assistant drafted it) as the Page, and to like a comment when they press
Like. We only act when the business asks. Without it they couldn't answer comments from Tailor Waves.

**read_insights**
Tailor Waves shows the business how their Page and posts perform. We use read_insights (with
pages_read_engagement) to read Page insights such as reach, views and follower changes, and post insights such as
reach and reactions, for Pages the person manages. Daily figures are stored with the business to draw charts and
deleted on disconnect. Without it the Facebook stats page would be empty.

## 3. Testing instructions for reviewers (App Review › Testing)

Reviewers use **their own** Meta test accounts. Never give them your personal Instagram or Facebook password.
They do need a way into Tailor Waves:

> 1. Go to https://<app address>/login and sign in with email `<reviewer test login>` and password `<…>`.
> 2. Open Settings › Integrations. Press **Connect Instagram** (or **Connect Facebook**) and sign in with your
>    test account. Allow the requested permissions.
> 3. Posts: open Social › New post, choose the account, add a photo and caption, press Post now.
> 4. Comments: open Social › Comments. Reply to a comment, hide one, delete one.
> 5. Stats: open Social › Stats.
> 6. To remove access: Settings › Integrations › Disconnect. Data deletion instructions:
>    https://<app address>/legal/data-deletion

Make a separate Tailor Waves login just for reviewers (not your own), with a test business in it. Adjust the menu
names in steps 3–5 to match the build.

## 4. Screen recordings (one per permission)

Meta's rules: 1080p or better, window 1440 px wide or less, English UI, no audio (reviewers don't listen), use the
mouse, enlarge the cursor, add captions where a button isn't obvious. Every recording starts with the sign-in so
the reviewer sees the permission being granted. Record in Development mode with your own accounts.

Your test accounts: your Instagram switched to a Creator account, and a Facebook Page you manage.

**Common opening (start every recording with it):** signed-out browser › open Tailor Waves › sign in › Settings ›
Integrations › Connect Instagram (or Facebook) › Meta's login window shows › sign in › the permission screen lists
the permissions › Allow › back in Tailor Waves, the card shows "Connected as @yourhandle".
Caption: "The creator connects their own account and grants access."

1. **instagram_business_basic:** after connecting, point at the account name, username and picture on the card.
   Open the Instagram page in Tailor Waves: the recent posts list loads. Click one post to open it.
   Caption: "We show the connected account and its posts."
2. **instagram_business_content_publish:** New post › choose the Instagram account › upload a photo › type a
   caption › Post now › status turns Published › open instagram.com in another tab and show the same post on the
   profile. Caption: "Publishes the post the creator wrote, only when they press Post now or schedule it."
3. **instagram_business_manage_comments:** from another account, comment on that post first. In Tailor Waves open
   Comments › the new comment appears › type a reply › Send › show the reply on instagram.com. Then hide a comment
   and delete a spam comment, showing each on Instagram. Caption each action.
4. **instagram_business_manage_insights:** open Stats › account reach, views and followers chart › click a post ›
   its views, likes and saves. Caption: "Stats for the creator's own account, shown only to them."
5. **pages_show_list:** Connect Facebook › after Allow, the "Choose your Page" list shows the Pages you manage ›
   pick one › card shows "Connected to <Page name>".
6. **pages_read_engagement:** open the Facebook page in Tailor Waves: the Page's name, picture, follower count and
   recent posts load. Click a post.
7. **pages_manage_posts:** New post › choose the Facebook Page › text + photo › Post now › Published › show it on
   the Page on facebook.com. Then delete it from Tailor Waves and show it's gone on Facebook.
8. **pages_read_user_content:** from another profile, comment on a Page post first. In Tailor Waves open Comments ›
   the visitor's comment shows with their name › delete a spam comment › show it's gone on Facebook.
9. **pages_manage_engagement:** in Comments, reply to the visitor's comment › Send › show the reply as the Page on
   facebook.com › press Like on a comment › show the like.
10. **read_insights:** open Stats › Page reach, views and follower changes › click a post › its reach and
    reactions.

Before submitting, check App Review › Permissions shows at least one successful call for each permission in the
last 30 days (the recordings make them). Graph API Explorer calls count too.

## 5. Submit

App Review › Requests › add the ten permissions above › paste each description › upload each recording › add the
testing instructions › confirm the data handling questions › submit. Don't switch the app to Live until it's
approved.

## Sources

- App Review for Instagram API: https://developers.facebook.com/docs/instagram-platform/app-review
- App Review submission guide: https://developers.facebook.com/docs/resp-plat-initiatives/individual-processes/app-review/submission-guide
- Instagram API with Instagram Login: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login
- Insights permission on Instagram Login: https://developers.facebook.com/blog/post/2025/03/24/user-and-media-insights-on-instagram-api-with-instagram-login/
- Permissions reference: https://developers.facebook.com/docs/permissions
- Page insights: https://developers.facebook.com/documentation/pages-api/platforminsights/page
- App categories: https://developers.facebook.com/documentation/development/create-an-app/app-dashboard/app-categories
- Privacy policy expectations: https://developers.facebook.com/docs/development/terms-and-policies/privacy-policy/
- Data deletion callback: https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback
