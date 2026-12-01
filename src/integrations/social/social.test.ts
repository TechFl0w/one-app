import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { postProblems, PROVIDERS } from ".";
import { facebook, instagram, withLink } from "./meta";
import { callToAction, google } from "./google";
import { pickPrivacy, tiktok } from "./tiktok";
import { escapeCommentary, linkedin } from "./linkedin";
import { SocialError } from "./types";

type Call = { url: string; init?: RequestInit };
/** A fetch that answers by URL substring, in order, and records what was asked. */
function fake(routes: [string, unknown, number?, Record<string, string>?][]) {
  const calls: Call[] = [];
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, init });
    const i = routes.findIndex(([m]) => u.includes(m));
    if (i < 0) return new Response(JSON.stringify({ error: { message: "no route" } }), { status: 404 });
    const [, body, status = 200, headers = {}] = routes[i];
    routes.splice(i, 1);
    return new Response(JSON.stringify(body), { status, headers });
  });
  return { f: f as unknown as typeof fetch, calls };
}
const bodyOf = (c: Call) => (typeof c.init?.body === "string" ? c.init.body : String(c.init?.body ?? ""));

beforeEach(() => {
  vi.stubEnv("META_APP_ID", "app");
  vi.stubEnv("META_APP_SECRET", "secret");
  vi.stubEnv("INSTAGRAM_APP_ID", "ig");
  vi.stubEnv("INSTAGRAM_APP_SECRET", "igsecret");
  vi.stubEnv("GOOGLE_CLIENT_ID", "g");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "gs");
  vi.stubEnv("TIKTOK_CLIENT_KEY", "tk");
  vi.stubEnv("TIKTOK_CLIENT_SECRET", "ts");
  vi.stubEnv("LINKEDIN_CLIENT_ID", "li");
  vi.stubEnv("LINKEDIN_CLIENT_SECRET", "ls");
});
afterEach(() => vi.unstubAllEnvs());

describe("post rules per network", () => {
  const photo = { mime: "image/jpeg" };
  const video = { mime: "video/mp4" };
  it("Instagram and TikTok need a photo or video; text alone is fine elsewhere", () => {
    expect(postProblems(PROVIDERS.instagram.limits, "Instagram", { text: "Hi", media: [] })).toContain("Instagram needs a photo or video");
    expect(postProblems(PROVIDERS.tiktok.limits, "TikTok", { text: "Hi", media: [] })).toContain("TikTok needs a photo or video");
    expect(postProblems(PROVIDERS.facebook.limits, "Facebook", { text: "Hi", media: [] })).toEqual([]);
    expect(postProblems(PROVIDERS.google.limits, "Google", { text: "Hi", media: [photo] })).toEqual([]);
  });
  it("counts the link in the length, and knows video and photo limits", () => {
    const long = "x".repeat(1495);
    expect(postProblems(PROVIDERS.google.limits, "Google", { text: long, link: "https://a.co/b", media: [] })[0]).toMatch(/1,500 characters/);
    expect(postProblems(PROVIDERS.google.limits, "Google", { text: "Hi", media: [video] })).toContain("Google posts from here can’t have a video");
    expect(postProblems(PROVIDERS.facebook.limits, "Facebook", { text: "Hi", media: [photo, photo] })).toContain("Facebook takes one photo");
    expect(postProblems(PROVIDERS.instagram.limits, "Instagram", { text: "", media: [photo, video] })).toEqual([]);
    expect(postProblems(PROVIDERS.tiktok.limits, "TikTok", { text: "", media: [photo, video] })).toContain("TikTok can’t mix photos and a video");
    expect(postProblems(PROVIDERS.facebook.limits, "Facebook", { text: " ", media: [] })).toContain("Write something or add a photo");
  });
  it("puts the link at the end once", () => {
    expect(withLink("Hello", "https://x.co")).toBe("Hello\n\nhttps://x.co");
    expect(withLink("See https://x.co", "https://x.co")).toBe("See https://x.co");
  });
});

describe("sign-in links", () => {
  it("each network asks for posting and stats access and carries the state", () => {
    expect(facebook.authUrl("https://app/cb", "st")).toMatch(/facebook\.com\/v[\d.]+\/dialog\/oauth\?.*pages_manage_posts.*read_insights/);
    expect(instagram.authUrl("https://app/cb", "st")).toContain("instagram_business_content_publish");
    expect(google.authUrl("https://app/cb", "st")).toContain(encodeURIComponent("https://www.googleapis.com/auth/business.manage"));
    expect(tiktok.authUrl("https://app/cb", "st")).toContain("client_key=tk");
    expect(linkedin.authUrl("https://app/cb", "st")).toContain("w_member_social");
    for (const p of Object.values(PROVIDERS)) expect(p.authUrl("https://app/cb", "st")).toContain("state=st");
  });
  it("LinkedIn asks for company pages only once they're approved", () => {
    expect(linkedin.authUrl("https://app/cb", "st")).not.toContain("w_organization_social");
    vi.stubEnv("LINKEDIN_PAGES", "on");
    expect(linkedin.authUrl("https://app/cb", "st")).toContain("w_organization_social");
  });
});

describe("Facebook Pages", () => {
  it("swaps for a long-lived token and lists Pages with their own tokens", async () => {
    const { f, calls } = fake([
      ["oauth/access_token?client_id", { access_token: "short" }],
      ["fb_exchange_token", { access_token: "long", expires_in: 5_000_000 }],
      ["/me/accounts", { data: [{ id: "p1", name: "Polished", access_token: "pagetok", username: "polished", picture: { data: { url: "https://pic" } } }] }],
    ]);
    const t = await facebook.exchange("code", "https://app/cb", f);
    expect(t.accessToken).toBe("long");
    const [a] = await facebook.accounts(t, f);
    expect(a).toMatchObject({ externalId: "p1", name: "Polished", accessToken: "pagetok", handle: "polished", expiresIn: null });
    expect(calls[2].url).toContain("access_token=long");
  });
  it("posts text with a link to the feed, a photo to photos", async () => {
    const { f, calls } = fake([["/p1/feed", { id: "p1_9" }], ["/p1/photos", { id: "ph", post_id: "p1_10" }]]);
    const a = { externalId: "p1", accessToken: "tok", meta: {} };
    expect(await facebook.publish(a, { text: "Open late Friday", link: "https://book.me", media: [] }, f)).toMatchObject({ status: "done", id: "p1_9" });
    expect(bodyOf(calls[0])).toContain("link=https%3A%2F%2Fbook.me");
    expect(await facebook.publish(a, { text: "New look", media: [{ url: "https://img", mime: "image/jpeg" }] }, f)).toMatchObject({ id: "p1_10" });
    expect(bodyOf(calls[1])).toContain("url=https%3A%2F%2Fimg");
  });
  it("keeps the stats that answer and skips renamed metrics", async () => {
    const { f } = fake([
      ["?fields=followers_count", { followers_count: 812 }],
      ["metric=page_impressions_unique", { data: [{ values: [{ value: 10 }, { value: 5 }] }] }],
      ["metric=page_media_view", { error: { message: "invalid metric" } }, 400],
      ["metric=page_post_engagements", { data: [{ values: [{ value: 3 }] }] }],
      ["metric=page_views_total", { data: [] }],
    ]);
    const s = await facebook.stats({ externalId: "p1", accessToken: "t", meta: {} }, f);
    expect(s.followers).toBe(812);
    expect(s.metrics).toEqual([
      { key: "page_impressions_unique", label: "Reach", value: 15 },
      { key: "page_post_engagements", label: "Engagements", value: 3 },
    ]);
  });
  it("an expired token says to connect again", async () => {
    const { f } = fake([["/p1/feed", { error: { message: "Session expired", code: 190 } }, 400]]);
    const e = await facebook.publish({ externalId: "p1", accessToken: "t", meta: {} }, { text: "x", media: [] }, f).catch((x) => x);
    expect(e).toBeInstanceOf(SocialError);
    expect(e.reconnect).toBe(true);
    expect(e.message).toBe("Facebook: Session expired");
  });
});

describe("Instagram", () => {
  const a = { externalId: "17841", accessToken: "t", meta: {} };
  it("publishes a photo: container, ready, publish, permalink", async () => {
    const { f, calls } = fake([
      ["/17841/media?", { id: "c1" }],
      ["/17841/media", { id: "c1" }],
      ["/c1?fields=status_code", { status_code: "FINISHED" }],
      ["/media_publish", { id: "m1" }],
      ["/m1?fields=permalink", { permalink: "https://instagram.com/p/abc" }],
    ]);
    const r = await instagram.publish(a, { text: "Fresh nails", link: "https://book.me", media: [{ url: "https://img", mime: "image/jpeg" }] }, f);
    expect(r).toEqual({ status: "done", id: "m1", url: "https://instagram.com/p/abc" });
    expect(bodyOf(calls[0])).toContain("caption=Fresh+nails%0A%0Ahttps%3A%2F%2Fbook.me");
  });
  it("a carousel makes a child per photo", async () => {
    const { f, calls } = fake([
      ["/17841/media", { id: "k1" }],
      ["/17841/media", { id: "k2" }],
      ["/17841/media", { id: "car" }],
      ["/car?fields=status_code", { status_code: "FINISHED" }],
      ["/media_publish", { id: "m2" }],
      ["/m2?fields", {}],
    ]);
    await instagram.publish(a, { text: "Before and after", media: [{ url: "https://1", mime: "image/png" }, { url: "https://2", mime: "image/png" }] }, f);
    expect(bodyOf(calls[2])).toContain("media_type=CAROUSEL");
    expect(bodyOf(calls[2])).toContain("children=k1%2Ck2");
  });
  it("a video that's still processing finishes later", async () => {
    vi.useFakeTimers();
    const { f } = fake([
      ["/17841/media", { id: "v1" }],
      ["/v1?fields=status_code", { status_code: "IN_PROGRESS" }],
      ["/v1?fields=status_code", { status_code: "IN_PROGRESS" }],
      ["/v1?fields=status_code", { status_code: "IN_PROGRESS" }],
    ]);
    const p = instagram.publish(a, { text: "Reel", media: [{ url: "https://v", mime: "video/mp4" }] }, f);
    await vi.runAllTimersAsync();
    expect(await p).toMatchObject({ status: "processing", ref: "v1" });
    vi.useRealTimers();
    const later = fake([["/v1?fields=status_code", { status_code: "FINISHED" }], ["/media_publish", { id: "m3" }], ["/m3?fields", {}]]);
    expect(await instagram.check!(a, "v1", later.f)).toMatchObject({ status: "done", id: "m3" });
    const bad = fake([["/v1?fields=status_code", { status_code: "ERROR" }]]);
    expect(await instagram.check!(a, "v1", bad.f)).toMatchObject({ status: "failed" });
  });
  it("won't post without a photo or video", async () => {
    await expect(instagram.publish(a, { text: "Hi", media: [] })).rejects.toThrow("needs a photo or a video");
  });
});

describe("Google Business Profile", () => {
  it("finds every location under every account, with its review link", async () => {
    const { f } = fake([
      ["/v1/accounts", { accounts: [{ name: "accounts/1" }] }],
      ["/accounts/1/locations", { locations: [{ name: "locations/9", title: "Polished Nail Bar", metadata: { mapsUri: "https://maps/x", newReviewUri: "https://g.page/r/x/review" } }] }],
    ]);
    const [l] = await google.accounts({ accessToken: "t", refreshToken: "r", expiresIn: 3600 }, f);
    expect(l).toMatchObject({ externalId: "accounts/1/locations/9", name: "Polished Nail Bar", url: "https://maps/x", refreshToken: "r", meta: { reviewUrl: "https://g.page/r/x/review" } });
  });
  it("posts an update with a Book button when the link is the booking page", async () => {
    const { f, calls } = fake([["/localPosts", { name: "accounts/1/locations/9/localPosts/5", searchUrl: "https://g/post" }]]);
    const r = await google.publish({ externalId: "accounts/1/locations/9", accessToken: "t", meta: { bookingUrl: "https://book.me/polished" } }, { text: "Spring offer", link: "https://book.me/polished", media: [{ url: "https://img", mime: "image/jpeg" }] }, f);
    expect(r).toMatchObject({ status: "done", url: "https://g/post" });
    expect(calls[0].url).toBe("https://mybusiness.googleapis.com/v4/accounts/1/locations/9/localPosts");
    expect(JSON.parse(bodyOf(calls[0]))).toMatchObject({ summary: "Spring offer", topicType: "STANDARD", media: [{ mediaFormat: "PHOTO", sourceUrl: "https://img" }], callToAction: { actionType: "BOOK" } });
    expect(callToAction("https://elsewhere.com", "https://book.me")).toEqual({ actionType: "LEARN_MORE", url: "https://elsewhere.com" });
  });
  it("adds up views across Search and Maps, and reads reviews", async () => {
    const { f, calls } = fake([
      [":fetchMultiDailyMetricsTimeSeries", { multiDailyMetricTimeSeries: [{ dailyMetricTimeSeries: [
        { dailyMetric: "BUSINESS_IMPRESSIONS_MOBILE_MAPS", timeSeries: { datedValues: [{ value: "10" }, {}] } },
        { dailyMetric: "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH", timeSeries: { datedValues: [{ value: "4" }] } },
        { dailyMetric: "CALL_CLICKS", timeSeries: { datedValues: [{ value: "2" }] } },
      ] }] }],
      ["/reviews", { averageRating: 4.86, totalReviewCount: 41 }],
    ]);
    const s = await google.stats({ externalId: "accounts/1/locations/9", accessToken: "t", meta: {} }, f);
    expect(calls[0].url).toContain("https://businessprofileperformance.googleapis.com/v1/locations/9:fetchMultiDailyMetricsTimeSeries");
    expect(s.metrics).toEqual([
      { key: "views", label: "Views", value: 14 },
      { key: "calls", label: "Calls", value: 2 },
      { key: "reviews", label: "Reviews", value: 41 },
      { key: "rating", label: "Rating", value: 4.9 },
    ]);
  });
});

describe("TikTok", () => {
  const a = { externalId: "open1", accessToken: "t", meta: {} };
  it("posts as publicly as the account is allowed, and says when it's private", async () => {
    expect(pickPrivacy(["SELF_ONLY", "PUBLIC_TO_EVERYONE"])).toBe("PUBLIC_TO_EVERYONE");
    const { f, calls } = fake([
      ["creator_info/query", { data: { privacy_level_options: ["SELF_ONLY"] }, error: { code: "ok" } }],
      ["video/init", { data: { publish_id: "pub1" }, error: { code: "ok" } }],
    ]);
    const r = await tiktok.publish(a, { text: "Watch this", media: [{ url: "https://app/api/social/media?p=x", mime: "video/mp4" }] }, f);
    expect(r).toMatchObject({ status: "processing", ref: "pub1" });
    expect(r.note).toMatch(/private/);
    expect(JSON.parse(bodyOf(calls[1]))).toMatchObject({ post_info: { privacy_level: "SELF_ONLY", title: "Watch this" }, source_info: { source: "PULL_FROM_URL", video_url: "https://app/api/social/media?p=x" } });
  });
  it("photo posts use the content endpoint", async () => {
    const { f, calls } = fake([
      ["creator_info/query", { data: { privacy_level_options: ["PUBLIC_TO_EVERYONE"] }, error: { code: "ok" } }],
      ["content/init", { data: { publish_id: "pub2" }, error: { code: "ok" } }],
    ]);
    await tiktok.publish(a, { text: "Two looks", media: [{ url: "https://1", mime: "image/jpeg" }, { url: "https://2", mime: "image/jpeg" }] }, f);
    expect(JSON.parse(bodyOf(calls[1]))).toMatchObject({ media_type: "PHOTO", post_mode: "DIRECT_POST", source_info: { photo_images: ["https://1", "https://2"] } });
  });
  it("checks on a post until it's live", async () => {
    const done = fake([["status/fetch", { data: { status: "PUBLISH_COMPLETE", publicaly_available_post_id: [7311] }, error: { code: "ok" } }]]);
    expect(await tiktok.check!(a, "pub1", done.f)).toEqual({ status: "done", id: "7311", url: "https://www.tiktok.com/video/7311" });
    const failed = fake([["status/fetch", { data: { status: "FAILED", fail_reason: "file_format_check_failed" }, error: { code: "ok" } }]]);
    expect(await tiktok.check!(a, "pub1", failed.f)).toEqual({ status: "failed", error: "TikTok: file_format_check_failed" });
  });
  it("a bad token asks to connect again", async () => {
    const { f } = fake([["creator_info/query", { error: { code: "access_token_invalid", message: "The access token is invalid" } }, 401]]);
    const e = await tiktok.publish(a, { text: "x", media: [{ url: "u", mime: "video/mp4" }] }, f).catch((x) => x);
    expect(e.reconnect).toBe(true);
  });
});

describe("LinkedIn", () => {
  it("escapes the reserved characters in post text", () => {
    expect(escapeCommentary("50% off (today) #nails @ 3*")).toBe("50% off \\(today\\) \\#nails \\@ 3\\*");
  });
  it("posts as the person, with the new post's id from the header", async () => {
    const { f, calls } = fake([["/rest/posts", {}, 201, { "x-restli-id": "urn:li:share:123" }]]);
    const r = await linkedin.publish({ externalId: "urn:li:person:abc", accessToken: "t", meta: {} }, { text: "Hiring (part-time)", link: "https://x.co", media: [] }, f);
    expect(r).toEqual({ status: "done", id: "urn:li:share:123", url: "https://www.linkedin.com/feed/update/urn:li:share:123/" });
    const body = JSON.parse(bodyOf(calls[0]));
    expect(body).toMatchObject({ author: "urn:li:person:abc", visibility: "PUBLIC", lifecycleState: "PUBLISHED", commentary: "Hiring \\(part-time\\)\n\nhttps://x.co" });
    expect((calls[0].init?.headers as Record<string, string>)["LinkedIn-Version"]).toMatch(/^\d{6}$/);
  });
  it("uploads a photo first", async () => {
    const { f, calls } = fake([
      ["images?action=initializeUpload", { value: { uploadUrl: "https://upload.li/x", image: "urn:li:image:9" } }],
      ["upload.li", {}],
      ["/rest/posts", {}, 201, { "x-restli-id": "urn:li:share:1" }],
    ]);
    await linkedin.publish({ externalId: "urn:li:organization:5", accessToken: "t", meta: {} }, { text: "Hi", media: [{ url: "https://img", mime: "image/png", fetchBytes: async () => new ArrayBuffer(3) }] }, f);
    expect(calls[1].init?.method).toBe("PUT");
    expect(JSON.parse(bodyOf(calls[2])).content).toEqual({ media: { id: "urn:li:image:9" } });
  });
  it("personal profiles have no stats; pages have followers", async () => {
    expect((await linkedin.stats({ externalId: "urn:li:person:a", accessToken: "t", meta: {} })).note).toMatch(/personal profiles/);
    const { f } = fake([["networkSizes", { firstDegreeSize: 230 }], ["organizationalEntityShareStatistics", { elements: [{ totalShareStatistics: { impressionCount: 900, clickCount: 12, likeCount: 5, commentCount: 1, shareCount: 2 } }] }]]);
    const s = await linkedin.stats({ externalId: "urn:li:organization:5", accessToken: "t", meta: {} }, f);
    expect(s.followers).toBe(230);
    expect(s.metrics).toContainEqual({ key: "interactions", label: "Interactions", value: 8 });
  });
});
