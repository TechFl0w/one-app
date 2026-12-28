import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MetaError } from "./metaLogin";
import { pageInsightNumbers, pageLoginUrl, pagePostInsights, recentPagePosts, sharedPages, subscribePage } from "./metaPages";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const asFetch = (f: unknown) => f as typeof fetch;

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_META_APP_ID", "1809368330296888");
  vi.stubEnv("META_APP_SECRET", "sekret");
});
afterEach(() => vi.unstubAllEnvs());

describe("pageLoginUrl", () => {
  it("uses the Pages configuration and doesn't force a new sign-in", () => {
    const u = new URL(pageLoginUrl({ appId: "1", configId: "99", redirectUri: "https://x/cb", state: "s" }));
    expect(u.searchParams.get("config_id")).toBe("99");
    expect(u.searchParams.get("prompt")).toBeNull();
  });
});

describe("sharedPages", () => {
  it("lists /me/accounts with each Page's token", async () => {
    const f = vi.fn(async () => json({ data: [{ id: "123", name: "Shop", link: "https://facebook.com/shop", access_token: "PAGE" }] }));
    await expect(sharedPages("SUAT", asFetch(f))).resolves.toEqual([{ id: "123", name: "Shop", link: "https://facebook.com/shop", token: "PAGE" }]);
    expect(new URL((f.mock.calls[0] as unknown as [string])[0]).pathname).toBe("/v26.0/me/accounts");
  });
  it("falls back to assigned_pages, and fetches a missing Page token", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json({ data: [] }))
      .mockResolvedValueOnce(json({ data: [{ id: 456, name: "Other" }] }))
      .mockResolvedValueOnce(json({ access_token: "PT", id: "456" }));
    await expect(sharedPages("SUAT", asFetch(f))).resolves.toEqual([{ id: "456", name: "Other", link: null, token: "PT" }]);
    expect(new URL(f.mock.calls[1][0]).pathname).toBe("/v26.0/me/assigned_pages");
    expect(new URL(f.mock.calls[2][0]).pathname).toBe("/v26.0/456");
  });
});

describe("subscribePage", () => {
  it("subscribes messages and feed", async () => {
    const f = vi.fn(async () => json({ success: true }));
    await expect(subscribePage("123", "PT", asFetch(f))).resolves.toEqual({ fields: ["messages", "messaging_postbacks", "feed"] });
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(init.body)).toBe("subscribed_fields=messages%2Cmessaging_postbacks%2Cfeed");
  });
  it("falls back to messages only when feed isn't allowed", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json({ error: { message: "(#200) feed needs pages_read_engagement", code: 200 } }, 403))
      .mockResolvedValueOnce(json({ success: true }));
    await expect(subscribePage("123", "PT", asFetch(f))).resolves.toEqual({ fields: ["messages", "messaging_postbacks"] });
  });
  it("throws when nothing can be subscribed", async () => {
    const f = vi.fn(async () => json({ error: { message: "nope", code: 200 } }, 403));
    await expect(subscribePage("123", "PT", asFetch(f))).rejects.toBeInstanceOf(MetaError);
    expect(f).toHaveBeenCalledTimes(3);
  });
});

describe("recentPagePosts", () => {
  it("maps posts and their counts", async () => {
    const f = vi.fn(async () => json({ data: [{ id: "1_2", message: "Hi", permalink_url: "https://fb/p", full_picture: "https://img", created_time: "2026-12-01T10:00:00+0000", reactions: { summary: { total_count: 4 } }, comments: { summary: { total_count: 2 } } }] }));
    const [p] = await recentPagePosts("1", "PT", 25, asFetch(f));
    expect(p).toEqual({ id: "1_2", message: "Hi", permalink: "https://fb/p", picture: "https://img", postedAt: "2026-12-01T10:00:00+0000", counts: { reactions: 4, comments: 2, shares: 0 } });
  });
});

describe("recentPagePosts without the counts", () => {
  it("reads the posts without comments and reactions when those are refused", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json({ error: { message: "(#10) needs pages_read_user_content", code: 10 } }, 403))
      .mockResolvedValueOnce(json({ data: [{ id: "1_3", message: "Plain", shares: { count: 2 } }] }));
    await expect(recentPagePosts("1", "PT", 25, asFetch(f))).resolves.toEqual([{ id: "1_3", message: "Plain", permalink: null, picture: null, postedAt: null, counts: { shares: 2 } }]);
    expect(new URL(f.mock.calls[1][0]).searchParams.get("fields")).toBe("id,message,permalink_url,full_picture,created_time,shares");
  });
});

describe("pageInsightNumbers", () => {
  it("renames metrics and totals reactions by type", () => {
    expect(
      pageInsightNumbers([
        { name: "post_media_view", values: [{ value: 120 }] },
        { name: "post_total_media_view_unique", values: [{ value: 90 }] },
        { name: "post_reactions_by_type_total", values: [{ value: { like: 3, love: 2 } }] },
        { name: "post_clicks", values: [{ value: "x" }] },
      ]),
    ).toEqual({ views: 120, viewers: 90, reactions: 5 });
  });
});

describe("pagePostInsights", () => {
  it("asks for each metric alone when one is refused", async () => {
    const f = vi.fn(async (url: string) => {
      const m = new URL(url).searchParams.get("metric")!;
      if (m.includes(",") || m === "post_clicks") return json({ error: { message: "(#100) invalid metric", code: 100 } }, 400);
      return json({ data: [{ name: m, values: [{ value: 7 }] }] });
    });
    await expect(pagePostInsights("1_2", "PT", asFetch(f))).resolves.toEqual({ views: 7, viewers: 7, reactions: 7 });
  });
  it("passes permission errors on", async () => {
    const f = vi.fn(async () => json({ error: { message: "(#10) needs read_insights", code: 10 } }, 403));
    await expect(pagePostInsights("1_2", "PT", asFetch(f))).rejects.toBeInstanceOf(MetaError);
  });
});
