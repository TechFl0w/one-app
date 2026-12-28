import { describe, expect, it, vi } from "vitest";
import { MetaError } from "./metaLogin";
import { instagramCaption, postProblems, publishToInstagram, publishToPage } from "./metaPublish";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const asFetch = (f: unknown) => f as typeof fetch;

describe("postProblems", () => {
  it("needs a place and something to post", () => {
    expect(postProblems({ text: "", photo: false, facebook: false, instagram: false })).toEqual(["Pick Facebook, Instagram or both.", "Write something or add a photo."]);
  });
  it("needs a photo for Instagram", () => {
    expect(postProblems({ text: "Hi", photo: false, facebook: true, instagram: true })).toEqual(["Instagram posts need a photo."]);
  });
  it("checks the link and hashtags", () => {
    expect(postProblems({ text: Array.from({ length: 31 }, (_, i) => `#t${i}`).join(" "), link: "http://x", photo: true, facebook: true, instagram: false })).toHaveLength(2);
  });
  it("passes a normal post", () => {
    expect(postProblems({ text: "Open Saturday", link: "https://shop.example", photo: true, facebook: true, instagram: true })).toEqual([]);
  });
});

describe("instagramCaption", () => {
  it("puts the link at the end", () => {
    expect(instagramCaption(" Hi ", "https://x")).toBe("Hi\n\nhttps://x");
    expect(instagramCaption("", "https://x")).toBe("https://x");
    expect(instagramCaption("Hi")).toBe("Hi");
  });
});

describe("publishToPage", () => {
  it("posts text with a link to the feed", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json({ id: "1_2" }))
      .mockResolvedValueOnce(json({ permalink_url: "https://facebook.com/1/posts/2" }));
    await expect(publishToPage("1", "PT", { text: "Hi", link: "https://x" }, asFetch(f))).resolves.toEqual({ id: "1_2", url: "https://facebook.com/1/posts/2" });
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/v26.0/1/feed");
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({ message: "Hi", link: "https://x" });
  });
  it("posts a photo with its text", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json({ id: "9", post_id: "1_9" }))
      .mockResolvedValueOnce(json({}));
    await expect(publishToPage("1", "PT", { text: "New", photoUrl: "https://files/p.jpg" }, asFetch(f))).resolves.toEqual({ id: "1_9", url: null });
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/v26.0/1/photos");
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({ url: "https://files/p.jpg", message: "New", published: "true" });
  });
});

describe("publishToInstagram", () => {
  it("makes the container, waits for it, then publishes", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json({ id: "c1" }))
      .mockResolvedValueOnce(json({ status_code: "IN_PROGRESS" }))
      .mockResolvedValueOnce(json({ status_code: "FINISHED" }))
      .mockResolvedValueOnce(json({ id: "m1" }))
      .mockResolvedValueOnce(json({ permalink: "https://instagram.com/p/x" }));
    const wait = vi.fn(async () => {});
    await expect(publishToInstagram("178", "T", { caption: "Hi", photoUrl: "https://files/p.jpg" }, asFetch(f), wait)).resolves.toEqual({ id: "m1", url: "https://instagram.com/p/x" });
    expect(wait).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries((f.mock.calls[3] as [string, RequestInit])[1].body as URLSearchParams)).toEqual({ creation_id: "c1" });
  });
  it("stops when Instagram can't use the photo", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json({ id: "c1" }))
      .mockResolvedValueOnce(json({ status_code: "ERROR", status: "Unsupported image" }));
    await expect(publishToInstagram("178", "T", { caption: "", photoUrl: "https://p" }, asFetch(f), async () => {})).rejects.toBeInstanceOf(MetaError);
  });
});
