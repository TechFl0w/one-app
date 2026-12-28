import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exchangeInstagramCode, instagramLoginUrl, MetaError, sharedInstagramAccounts, subscribeInstagram } from "./metaLogin";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_META_APP_ID", "1809368330296888");
  vi.stubEnv("META_APP_SECRET", "sekret");
});
afterEach(() => vi.unstubAllEnvs());

describe("instagramLoginUrl", () => {
  it("matches the login URL Meta gives for the configuration", () => {
    const u = new URL(instagramLoginUrl({ appId: "1809368330296888", configId: "1158764410323816", redirectUri: "https://app.tailorwaves.com/api/integrations/meta/callback", state: "s.t" }));
    expect(u.origin + u.pathname).toBe("https://www.facebook.com/dialog/oauth");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      client_id: "1809368330296888",
      config_id: "1158764410323816",
      redirect_uri: "https://app.tailorwaves.com/api/integrations/meta/callback",
      response_type: "code",
      override_default_response_type: "true",
      state: "s.t",
      prompt: "login",
    });
  });
});

describe("exchangeInstagramCode", () => {
  it("sends the app id, secret, redirect and code, and returns the token", async () => {
    const f = vi.fn(async () => json({ access_token: "SUAT", token_type: "bearer" }));
    await expect(exchangeInstagramCode("c0de", "https://x/cb", f as unknown as typeof fetch)).resolves.toBe("SUAT");
    const url = new URL((f.mock.calls[0] as unknown as [string])[0]);
    expect(url.pathname).toBe("/v26.0/oauth/access_token");
    expect(url.searchParams.get("client_secret")).toBe("sekret");
    expect(url.searchParams.get("code")).toBe("c0de");
  });
  it("throws Meta's message", async () => {
    const f = vi.fn(async () => json({ error: { message: "Invalid verification code format.", code: 100 } }, 400));
    await expect(exchangeInstagramCode("x", "https://x/cb", f as unknown as typeof fetch)).rejects.toThrow(new MetaError("Invalid verification code format.", 100));
  });
});

describe("sharedInstagramAccounts", () => {
  it("follows pages", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json({ data: [{ id: "1784", username: "shop" }], paging: { next: "https://graph.facebook.com/next" } }))
      .mockResolvedValueOnce(json({ data: [{ id: 1785, username: "shop2", name: "Shop 2" }] }));
    await expect(sharedInstagramAccounts("tok", f as unknown as typeof fetch)).resolves.toEqual([
      { id: "1784", username: "shop", name: null },
      { id: "1785", username: "shop2", name: "Shop 2" },
    ]);
    expect(f.mock.calls[0][1]).toEqual({ headers: { authorization: "Bearer tok" } });
  });
});

describe("subscribeInstagram", () => {
  it("subscribes messages and comments", async () => {
    const f = vi.fn(async () => json({ success: true }));
    await subscribeInstagram("1784", "tok", f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v26.0/1784/subscribed_apps");
    expect(String(init.body)).toBe("subscribed_fields=messages%2Cmessaging_postbacks%2Ccomments%2Cstory_insights");
  });
  it("still subscribes messages and comments when the insights permission is missing", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json({ error: { message: "(#200) Requires instagram_manage_insights permission to manage the object", code: 200 } }, 403))
      .mockResolvedValueOnce(json({ success: true }));
    await expect(subscribeInstagram("1784", "tok", f as unknown as typeof fetch)).resolves.toEqual({ insights: false });
    expect(String((f.mock.calls[1] as unknown as [string, RequestInit])[1].body)).toBe("subscribed_fields=messages%2Cmessaging_postbacks%2Ccomments");
  });
  it("passes other errors on", async () => {
    const f = vi.fn(async () => json({ error: { message: "Invalid OAuth access token", code: 190 } }, 400));
    await expect(subscribeInstagram("1784", "tok", f as unknown as typeof fetch)).rejects.toThrow("Invalid OAuth access token");
  });
});

describe("posts, stories and stats", () => {
  it("names the kind from Meta's product type", async () => {
    const { mediaKind } = await import("./metaLogin");
    expect(mediaKind({ media_product_type: "STORY" })).toBe("story");
    expect(mediaKind({ media_product_type: "REELS", media_type: "VIDEO" })).toBe("reel");
    expect(mediaKind({ media_product_type: "FEED", media_type: "CAROUSEL_ALBUM" })).toBe("post");
  });
  it("asks only the story metrics for a story, and reads both value shapes", async () => {
    const { mediaInsights } = await import("./metaLogin");
    const f = vi.fn(async () => json({ data: [{ name: "views", values: [{ value: 120 }] }, { name: "reach", total_value: { value: 90 } }, { name: "replies", values: [{ value: "x" }] }] }));
    await expect(mediaInsights("179", "story", "tok", f as unknown as typeof fetch)).resolves.toEqual({ views: 120, reach: 90 });
    const url = new URL((f.mock.calls[0] as unknown as [string])[0]);
    expect(url.pathname).toBe("/v26.0/179/insights");
    expect(url.searchParams.get("metric")).toBe("views,reach,replies,shares,follows,profile_visits,total_interactions");
  });
  it("reads live stories as stories", async () => {
    const { liveStories } = await import("./metaLogin");
    const f = vi.fn(async () => json({ data: [{ id: "1", media_type: "IMAGE", media_url: "https://cdn/x.jpg", timestamp: "2026-12-28T01:00:00+0000" }] }));
    await expect(liveStories("1784", "tok", f as unknown as typeof fetch)).resolves.toEqual([
      { id: "1", kind: "story", mediaType: "IMAGE", caption: null, permalink: null, thumbnail: "https://cdn/x.jpg", postedAt: "2026-12-28T01:00:00+0000" },
    ]);
  });
  it("reads a story_insights change", async () => {
    const { storyInsightsChange } = await import("./metaLogin");
    expect(storyInsightsChange({ media_id: "1795", reach: 44, replies: 1, taps_forward: 9, exits: "?" })).toEqual({ mediaId: "1795", metrics: { reach: 44, replies: 1, taps_forward: 9 } });
    expect(storyInsightsChange({ reach: 1 })).toBeNull();
  });
});

describe("tokenGrant", () => {
  it("reads the type and permission names with the app's id|secret", async () => {
    const { tokenGrant } = await import("./metaLogin");
    const f = vi.fn(async () => json({ data: { type: "SYSTEM_USER", scopes: ["instagram_manage_messages", "instagram_basic"], app_id: "1" } }));
    await expect(tokenGrant("tok", f as unknown as typeof fetch)).resolves.toEqual({ type: "SYSTEM_USER", scopes: ["instagram_basic", "instagram_manage_messages"] });
    const url = new URL((f.mock.calls[0] as unknown as [string])[0]);
    expect(url.pathname).toBe("/v26.0/debug_token");
    expect(url.searchParams.get("access_token")).toBe("1809368330296888|sekret");
  });
});
