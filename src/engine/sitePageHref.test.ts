import { describe, expect, it } from "vitest";
import { sitePageHref, type SitePageLinks } from "./sitePages";

describe("sitePageHref", () => {
  const onHome: SitePageLinks = { home: null, pages: { gallery: "/s/acme/gallery", about: "/s/acme/about" } };
  const onGallery: SitePageLinks = { home: "/s/acme", pages: { gallery: null, about: "/s/acme/about" } };

  it("sends a link to another page to that page's address, keeping the #part", () => {
    expect(sitePageHref("/gallery", onHome)).toBe("/s/acme/gallery");
    expect(sitePageHref("/About/#team", onHome)).toBe("/s/acme/about#team");
  });
  it("sends / to the home page from another page, and leaves it on the home page", () => {
    expect(sitePageHref("/", onGallery)).toBe("/s/acme");
    expect(sitePageHref("/#contact", onGallery)).toBe("/s/acme#contact");
    expect(sitePageHref("/", onHome)).toBeNull();
  });
  it("leaves the page it's on, unknown pages and other addresses to the frame", () => {
    expect(sitePageHref("/gallery", onGallery)).toBeNull();
    expect(sitePageHref("/nope", onHome)).toBeNull();
    expect(sitePageHref("/a/b", onHome)).toBeNull();
    expect(sitePageHref("https://example.com", onHome)).toBeNull();
  });
  it("is plain data, so a server-rendered page can pass it to the frame", () => {
    expect(JSON.parse(JSON.stringify(onGallery))).toEqual(onGallery);
  });
});
