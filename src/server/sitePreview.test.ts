import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { isSitePreviewKey, sitePreviewKey, sitePreviewUrl } from "./sitePreview";

const env = { ...process.env };
beforeEach(() => {
  process.env.SUPABASE_SECRET_KEY = "test-secret";
  process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com/";
});
afterEach(() => {
  process.env = { ...env };
});

describe("site preview links", () => {
  it("gives each business its own stable key", () => {
    const a = sitePreviewKey("biz-a");
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(sitePreviewKey("biz-a")).toBe(a);
    expect(sitePreviewKey("biz-b")).not.toBe(a);
  });

  it("accepts only that business's key", () => {
    const a = sitePreviewKey("biz-a")!;
    expect(isSitePreviewKey("biz-a", a)).toBe(true);
    expect(isSitePreviewKey("biz-b", a)).toBe(false);
    expect(isSitePreviewKey("biz-a", a.slice(0, -1) + (a.endsWith("A") ? "B" : "A"))).toBe(false);
    expect(isSitePreviewKey("biz-a", "")).toBe(false);
    expect(isSitePreviewKey("biz-a", undefined)).toBe(false);
  });

  it("changes when the server secret changes", () => {
    const a = sitePreviewKey("biz-a");
    process.env.SUPABASE_SECRET_KEY = "other-secret";
    expect(sitePreviewKey("biz-a")).not.toBe(a);
  });

  it("gives no key and no link without a secret", () => {
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.CLERK_SECRET_KEY;
    expect(sitePreviewKey("biz-a")).toBeNull();
    expect(isSitePreviewKey("biz-a", "anything")).toBe(false);
    expect(sitePreviewUrl("my-shop", "biz-a")).toBeNull();
  });

  it("builds the link on the site's address", () => {
    expect(sitePreviewUrl("my-shop", "biz-a")).toBe(`https://app.example.com/s/my-shop?preview=${sitePreviewKey("biz-a")}`);
  });
});
