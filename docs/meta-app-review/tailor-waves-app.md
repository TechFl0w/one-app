# Tailor Waves Meta app: setup and App Review (Dec 28, 2026)

The Tailor Waves Meta app (app id 1809368330296888) has four use cases: WhatsApp, Instagram messaging &
content (Instagram API with Unified Login), Messenger, and Manage everything on your Page. This replaces the
One App plan in `README.md` for this app: messages are now in scope, and Instagram uses Unified Login
(`instagram_*` permissions, a system-user token), not Instagram Login (`instagram_business_*`).
Nothing here has been submitted. Keep the app in Development mode until review passes, except the short
Live window Twilio needs (WhatsApp, step 3 below).

## 1. Dashboard settings

| Where | Value |
|---|---|
| Instagram › configuration | Unified Login, system-user access token, id `1158764410323816` (env `META_IG_CONFIG_ID`). Assets: Instagram accounts only. Permissions: the five `instagram_*` (incl. `instagram_manage_insights`) |
| Facebook Login for Business › Configurations (Pages) | General, system-user access token (never expires). Assets: Pages (required). Permissions: `pages_show_list`, `pages_manage_metadata`, `pages_messaging`, `pages_read_engagement`, `read_insights`, `business_management`. Id goes in env `META_PAGE_CONFIG_ID`; same callback URL as Instagram |
| Instagram › Redirect URL | `https://app.tailorwaves.com/api/integrations/meta/callback` (add the staging address's `/api/integrations/meta/callback` too, to test there) |
| Instagram, Messenger, Page › Configure webhooks | Callback `https://<app>/api/webhooks/meta`, verify token = env `META_WEBHOOK_VERIFY_TOKEN` |
| Instagram webhook fields | `messages`, `messaging_postbacks`, `comments`, `story_insights` (the app subscribes each account on connect) |
| Messenger (Page) webhook fields | `messages`, `messaging_postbacks`, `feed` (the app subscribes each Page on connect) |
| WhatsApp › Configure Webhooks | Leave empty. Twilio sets each sender's webhook (`/api/webhooks/twilio`). |
| Env (Vercel) | `NEXT_PUBLIC_META_APP_ID`, `META_APP_SECRET`, `META_IG_CONFIG_ID`, `META_PAGE_CONFIG_ID`, `META_WEBHOOK_VERIFY_TOKEN` |

## 2. What to request, and when it can be recorded

Meta wants a screen recording of Tailor Waves using each permission and a successful API call for each in
the 30 days before submitting. Request only what the app uses: unused permissions get the whole request rejected.
The configuration's default `ads_management` and `ads_read` are **not** requested.

| Permission | Use case | Used for | Can be recorded |
|---|---|---|---|
| `whatsapp_business_messaging` | WhatsApp | Send and receive a shop's WhatsApp messages (via Twilio) | Now, with a shop's WhatsApp line |
| `whatsapp_business_management` | WhatsApp | Create message templates, read the WhatsApp account | Now (Settings › WhatsApp templates) |
| `instagram_basic` | Instagram | Show the connected account; list shared accounts | Now (Connect Instagram, after #201) |
| `instagram_manage_messages` | Instagram | Instagram DMs in the shop's inbox, and replies | After Instagram messages reach the inbox |
| `instagram_manage_comments` | Instagram | Comments on the shop's posts, replies, hide | After comments are built |
| `instagram_manage_insights` | Instagram | Post, Reel and story stats on the Instagram page; story_insights webhook | Now (Instagram › stats, after the stats PR) |
| `pages_show_list` | Page / Messenger | Pick the Page to connect | Now (Connect Facebook Page) |
| `pages_manage_metadata` | Page / Messenger | Sign the Page up for message webhooks | Round two, with Messenger in the inbox (the webhook can't be shown working before that) |
| `pages_read_engagement` | Page | Read the Page's posts with reaction, comment and share counts | Now (Facebook Page › stats) |
| `read_insights` | Page | Post views, viewers, reactions and clicks on the Facebook Page stats | Now (Facebook Page › stats) |
| `pages_read_user_content` | Page | Comment counts on the Page's posts | Now (Facebook Page › stats) |
| `pages_manage_posts` | Page | New post: publish text, link and photo posts to the business's Page | Now (New post) |
| `instagram_content_publish` | Instagram | New post: publish photo posts to the business's Instagram | Now (New post) |
| `pages_messaging` | Messenger | Messenger conversations in the inbox, and replies | Round two, after Messenger reaches the inbox |
| Business Asset User Profile Access | Messenger | Show the customer's name and picture in the inbox | Round two |
| Human Agent | Messenger | Staff reply up to 7 days after the customer's message | Round two |

Submit in two rounds. **Round one (now):** WhatsApp (2), `instagram_basic`, `instagram_manage_insights`,
`instagram_content_publish`, `pages_show_list`, `pages_read_engagement`, `pages_read_user_content`, `read_insights`,
`pages_manage_posts`. **Round two (after the inbox shows Instagram and Messenger conversations):**
`instagram_manage_messages`, `instagram_manage_comments`, `pages_manage_metadata`, `pages_messaging`, Business Asset
User Profile Access, Human Agent. `business_management` isn't requested: the system-user token works without it.

## 3. WhatsApp (Twilio Tech Provider), round one

1. App Review › request advanced access for `whatsapp_business_messaging` and `whatsapp_business_management`.
2. After approval: Access Verification (about 5 business days).
3. Switch the app to Live, open a Twilio support ticket "Part 2: Connect your Meta app to the Twilio Partner
   Solution" with the app id, accept the Partner Solution under WhatsApp › Partner Solutions, put its id in
   `NEXT_PUBLIC_META_SOLUTION_ID`, then switch back to Development until launch.

**whatsapp_business_messaging**
Tailor Waves is a workspace for small businesses (clinics, farms, shops). Each business connects its own
WhatsApp Business number. We use whatsapp_business_messaging so the business's customers can message it on
WhatsApp and get answers from the business (or its assistant, under the owner's rules), such as booking an
appointment or asking about opening hours, and so the business can send the replies its staff write in the
Tailor Waves inbox. Messages are only sent in conversations the customer started, or with templates the business
created and the customer agreed to receive. Without this permission the business couldn't talk to its customers
on WhatsApp from Tailor Waves.

**whatsapp_business_management**
When a business connects its WhatsApp number through Embedded Signup, we use whatsapp_business_management to read
its WhatsApp Business Account and phone number, so we can show which number is connected and whether it's
ready, and to create and check the message templates the business uses (for example an appointment reminder).
We only manage the WhatsApp Business Account the business shared with us. Without this permission the business
couldn't finish setting up WhatsApp or manage its templates in Tailor Waves.

Recordings (no audio, English, 1080p, captions on non-obvious clicks):
1. *Messaging:* sign in to Tailor Waves › Inbox › a WhatsApp conversation › type a reply › Send › show the reply
   arriving on the phone. Then send a message from the phone and show it appear in the inbox.
2. *Management:* Settings › WhatsApp › the connected number and its status › templates list › create a
   template › show its status from Meta.

## 4. Instagram, Messenger and Page, round two (descriptions)

**instagram_basic**
Tailor Waves is a workspace for small businesses. When a business connects its own Instagram professional
account in Settings › Integrations › Marketing, we use instagram_basic to show which account is connected (name and
username) and to read its posts and Reels, so the owner can see them with their stats and post updates from Tailor
Waves. We only read the account the business connected, and delete what we stored when it disconnects.

**instagram_manage_messages**
Tailor Waves gathers a business's customer conversations in one inbox. We use instagram_manage_messages to
receive the Instagram Direct messages customers send to the business's own account and to send the replies its
staff write (or approve from a draft by our assistant). We only reply within Meta's messaging window and never
message people who haven't written first. Without this permission the business would have to leave Tailor Waves
to answer customers on Instagram.

**instagram_manage_insights**
Tailor Waves shows a business how its own Instagram content is doing, next to the rest of its work. We use
instagram_manage_insights to read the views, reach, likes, comments, saves and shares of the business's own posts
and Reels, and the views, reach, replies, shares, profile visits and follows of its stories. Because Instagram keeps
story stats for 24 hours only, we also use the story_insights webhook to keep a story's final numbers when it ends.
The stats are shown only to the business's owners and admins, and deleted when it disconnects. Without this
permission the business couldn't see how its posts and stories perform inside Tailor Waves.

**instagram_manage_comments**
We use instagram_manage_comments to bring new comments on the business's own posts into its inbox, post the
replies its staff write, and hide comments the business marks as spam or abusive. Without this permission the
business couldn't answer or moderate comments from Tailor Waves.

**pages_show_list**
When a business connects its Facebook Page, we use pages_show_list so the person can pick their business's Page
in Meta's dialog. We store only the chosen Page's ID and name.

**pages_manage_metadata**
After the business picks its Page, we use pages_manage_metadata to subscribe that Page to our webhook, so new
Messenger messages reach the business's Tailor Waves inbox as they arrive. We unsubscribe it when the business
disconnects.

**pages_read_engagement**
Tailor Waves shows a business how its own Facebook Page posts are doing. We use pages_read_engagement to read the
Page's latest posts with their reaction, comment and share counts, shown on the Facebook Page screen in Tailor
Waves. We only read the Page the business connected.

**pages_read_user_content**
We use pages_read_user_content to read how many comments each of the business's own Page posts has, shown with
the post's other stats. We read the count only, not the comments themselves.

**read_insights**
We use read_insights to read the views, viewers, reactions and clicks of the business's own Page posts, shown next
to each post on the Facebook Page screen, so the owner can see what works without leaving Tailor Waves.

**pages_manage_posts**
Small businesses use Tailor Waves to keep their customers up to date. On the New post screen the owner writes a
post once, adds a photo or link if they want, and picks their Facebook Page. We use pages_manage_posts to publish
that post to the business's own Page when the owner presses Post. We never post on our own.

**instagram_content_publish**
On the same New post screen the owner can also pick their Instagram account. We use instagram_content_publish to
publish the photo and caption to the business's own Instagram account when the owner presses Post.

**pages_messaging**
We use pages_messaging to receive the Messenger messages customers send to the business's Page and to send the
replies its staff write in the Tailor Waves inbox, within Messenger's standard messaging window.

**Business Asset User Profile Access**
We use it to show the name and profile picture of the customer writing to the business's Page or Instagram
account, so staff know who they're answering. We don't store pictures; names are kept with the conversation.

**Human Agent**
Some customers write late in the day and staff answer the next business day. We use the human_agent tag only
for replies a staff member writes personally in the Tailor Waves inbox, up to 7 days after the customer's last
message. The assistant never uses it.

### Round one recordings (staging, Dec 2026)

Recorded Dec 28, 2026 (test posts to Facebook and Instagram went through). The texts above are the ones submitted.

No audio, English, 1080p, a short caption on any click that isn't obvious. Record on staging as the owner of a
test business. Disconnect the account first, so Meta's dialog is on camera. Upload the same video to every
permission it covers. **Pressing Post publishes for real**, so use a photo and text that may be public.

1. **Instagram** (`instagram_basic`, `instagram_manage_insights`, `instagram_content_publish`): Settings ›
   Integrations › Marketing › Connect Instagram › Meta's dialog lists the permissions › Save › the card shows
   "Connected to @handle" › Stats › a Reel's views, reach, likes and saves › Refresh now › New post › text and a
   photo › tick Instagram › Post › "Posted on Instagram" › Open it › the post on Instagram.
2. **Facebook Page** (`pages_show_list`, `pages_read_engagement`, `pages_read_user_content`, `read_insights`,
   `pages_manage_posts`): Connect Facebook Page › pick the Page in Meta's dialog › Confirm › the card shows
   "Connected to <Page>" › Stats › a post's views, reactions and comments › New post › text (and a photo or link) ›
   tick Facebook Page › Post › Open it › the post on the Page.
3. **WhatsApp messaging** and 4. **WhatsApp management**: as in section 3.

### Round two recordings (later)

`instagram_manage_messages` a DM from another account appears in the inbox › reply › show it in Instagram;
`instagram_manage_comments` a comment appears › reply › hide one › show both on Instagram;
`pages_manage_metadata` + `pages_messaging` a Messenger message appears › reply › show it in Messenger; profile
access: the customer's name and picture in the conversation; Human Agent: a reply sent the day after the
customer's message, labelled as a staff reply.

## 5. Testing instructions for reviewers (staging)

Reviewers test on staging, so nothing has to go live first. Before submitting:

- Open `https://one-app-git-staging-building-waves-tech.vercel.app` in a private window. If Vercel asks for a
  login, turn off Deployment Protection for previews (Vercel › Settings › Deployment Protection) or make a
  protection bypass link and use that address below.
- Make a reviewer login on staging (sign up with a new email; staging uses Clerk's development instance, so a small
  "development mode" note shows) and a test business for it. Never share your own logins.
- Keep staging working for the whole review: nothing merged that breaks Connect Instagram, Connect Facebook Page,
  the stats pages or New post.

Paste into Meta's "testing instructions" (fill in the login):

> Tailor Waves is a workspace for small businesses. The business owner connects their own Instagram professional
> account and Facebook Page, sees how their posts are doing, and posts updates to their customers.
>
> 1. Go to https://one-app-git-staging-building-waves-tech.vercel.app/login and sign in with
>    `<reviewer email>` / `<password>`. You land in the test business "<business name>".
> 2. Open Settings › Integrations › Marketing.
> 3. Instagram: press Connect Instagram, sign in with your Instagram test account (a professional account) and
>    allow access. The card shows the connected account. Press Stats to see the posts, Reels and stories with their
>    views, reach, likes, comments, saves and shares (instagram_basic, instagram_manage_insights).
> 4. Facebook Page: press Connect Facebook Page, pick your test Page and confirm. Press Stats to see the Page's
>    posts with views, reactions, comments and shares (pages_show_list, pages_read_engagement,
>    pages_read_user_content, read_insights).
> 5. Posting: press New post, write a short text, add a photo, tick Facebook Page and Instagram, and press Post.
>    Each place shows "Posted" with a link to open it (pages_manage_posts, instagram_content_publish).
> 6. Disconnect on either card removes the account and its data from Tailor Waves. Data deletion:
>    https://app.tailorwaves.com/legal/data-deletion

## Sources

- Instagram API with Unified Login, get started: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started
- Twilio WhatsApp Tech Provider integration guide: https://www.twilio.com/docs/whatsapp/isv/tech-provider-program/integration-guide
- Unified Login API calls (`me/assigned_instagram_accounts`, `subscribed_apps`), third-party write-up, check against Meta's own page: https://www.tryadeli.com/blog/instagram-api-unified-login-integration
