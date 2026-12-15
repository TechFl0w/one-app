import { describe, expect, it } from "vitest";
import { checkPage, checkSite, googleProfileGuide, openingHours, parseAddress, photoAlt, readPage, robotsBlocksAll, robotsTxt, schemaType, siteJsonLd, sitemapEntries, sitemapXml } from "./seo";
import type { Blueprint } from "@/schema/blueprint";

const bp = {
  business: { name: "Bright Eyes Optical", type: "glasses_shop", timezone: "America/Vancouver", address: "2150 Main St, Vancouver, BC V5T 3C9", phone: "604-555-0100" },
  scheduling: { hours: { mon: [["09:00", "17:00"]], tue: [["09:00", "17:00"]], sat: [["10:00", "14:00"]] } },
  site: {
    enabled: true,
    title: "Bright Eyes Optical",
    description: "Bright Eyes Optical: Get in touch",
    sections: [{ id: "sec_hero", type: "hero", title: "Bright Eyes" }],
    pages: [
      { id: "lp_offer", slug: "offer", title: "Frames offer", sections: [] },
      { id: "lp_ad", slug: "ad", title: "Ad only", sections: [], noindex: true },
    ],
  },
} as unknown as Blueprint;

describe("schemaType", () => {
  it("names the business the way Google does", () => {
    const t = (type: string, name: string) => schemaType({ business: { ...bp.business, type, name } });
    expect(t("glasses_shop", "Bright Eyes")).toBe("Optician");
    expect(t("appointments", "Back in Line Chiropractic")).toBe("MedicalBusiness");
    expect(t("appointments", "Mila Hair Studio")).toBe("HairSalon");
    expect(t("mechanic", "Joe's")).toBe("AutoRepair");
    expect(t("other", "Acme")).toBe("LocalBusiness");
  });
});

describe("parseAddress", () => {
  it("splits street, city, province and postal code", () => {
    expect(parseAddress("2150 Main St, Vancouver, BC V5T 3C9")).toEqual({ "@type": "PostalAddress", streetAddress: "2150 Main St", addressLocality: "Vancouver", addressRegion: "BC", postalCode: "V5T 3C9", addressCountry: "CA" });
    expect(parseAddress("123 Pike St, Seattle, WA 98101, USA")).toMatchObject({ addressRegion: "WA", postalCode: "98101", addressCountry: "US" });
    expect(parseAddress("10 Downing St, London SW1A 2AA, UK")).toMatchObject({ addressLocality: "London", postalCode: "SW1A 2AA", addressCountry: "GB" });
    expect(parseAddress("45 Railway Ave, Dauphin, MB")).toMatchObject({ addressLocality: "Dauphin", addressRegion: "MB" });
  });
  it("leaves an address it can't read alone", () => {
    expect(parseAddress("Main St")).toBeNull();
    expect(parseAddress(undefined)).toBeNull();
  });
});

describe("openingHours", () => {
  it("groups days with the same times", () => {
    expect(openingHours(bp.scheduling!.hours)).toEqual([
      { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday"], opens: "09:00", closes: "17:00" },
      { "@type": "OpeningHoursSpecification", dayOfWeek: ["Saturday"], opens: "10:00", closes: "14:00" },
    ]);
  });
});

describe("siteJsonLd", () => {
  it("describes the business with what the owner entered", () => {
    const ld = siteJsonLd(bp, { home: "https://brighteyes.com", logo: "https://app/s/x/icon?logo=1", services: [{ name: "Eye exam", price: 95 }, { name: "Frames", price: null }], currency: "CAD" });
    expect(ld).toMatchObject({ "@type": "Optician", "@id": "https://brighteyes.com/#business", url: "https://brighteyes.com", telephone: "604-555-0100", logo: "https://app/s/x/icon?logo=1", image: "https://app/s/x/icon?logo=1" });
    expect((ld.address as { addressLocality: string }).addressLocality).toBe("Vancouver");
    const offers = (ld.hasOfferCatalog as { itemListElement: Record<string, unknown>[] }).itemListElement;
    expect(offers[0]).toEqual({ "@type": "Offer", itemOffered: { "@type": "Service", name: "Eye exam" }, price: "95.00", priceCurrency: "CAD" });
    expect(offers[1]).not.toHaveProperty("price");
    expect(ld).not.toHaveProperty("aggregateRating");
  });
  it("leaves out an address on the app's own path", () => {
    expect(siteJsonLd(bp, { home: "/s/bright" })).not.toHaveProperty("url");
  });
});

describe("sitemap and robots", () => {
  const urls = { home: "https://brighteyes.com", landing: (s: string) => `https://go.brighteyes.com/${s}` };
  it("lists this host's indexable pages", () => {
    expect(sitemapEntries(bp, urls, { host: "brighteyes.com" })).toEqual(["https://brighteyes.com"]);
    expect(sitemapEntries(bp, urls, { host: "go.brighteyes.com" })).toEqual(["https://go.brighteyes.com/offer"]);
    expect(sitemapEntries(bp, urls, { host: "app.tailorwaves.com" })).toEqual(["https://brighteyes.com", "https://go.brighteyes.com/offer"]);
    expect(sitemapEntries(bp, urls, { host: "go.brighteyes.com", endedIds: new Set(["lp_offer"]) })).toEqual(["https://brighteyes.com", "https://go.brighteyes.com/offer"].slice(0, 1));
  });
  it("is empty for a site that's off", () => {
    expect(sitemapEntries({ site: { ...bp.site!, enabled: false } }, urls)).toEqual([]);
  });
  it("writes escaped XML and a robots file that points at it", () => {
    expect(sitemapXml(["https://a.com/?a=1&b=2"])).toContain("<loc>https://a.com/?a=1&amp;b=2</loc>");
    expect(robotsTxt("https://a.com")).toContain("Sitemap: https://a.com/sitemap.xml");
    expect(robotsTxt(null)).not.toContain("Sitemap");
  });
  it("spots a robots file that shuts every crawler out", () => {
    expect(robotsBlocksAll("User-agent: *\nDisallow: /")).toBe(true);
    expect(robotsBlocksAll("User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin")).toBe(false);
    expect(robotsBlocksAll(null)).toBe(false);
  });
});

describe("checkSite", () => {
  it("lists what to fix first, with the city", () => {
    const r = checkSite(bp, { starterDescription: "Bright Eyes Optical: Get in touch" });
    const titles = r.findings.map((f) => f.title);
    expect(titles).toContain("The search title is only the business name");
    expect(titles).toContain("The search description is still the starter text");
    expect(titles).toContain("The title and description don't mention Vancouver");
    expect(titles).toContain("1 landing page has no description");
    expect(r.findings.find((f) => f.title.startsWith("The search title"))!.detail).toContain("Bright Eyes Optical · Eyeglasses & eye exams in Vancouver");
    expect(r.findings[r.findings.length - 1].level).toBe("good");
    expect(r.score).toBeLessThan(80);
  });
  it("flags a missing address and phone as problems", () => {
    const r = checkSite({ ...bp, business: { ...bp.business, address: undefined, phone: undefined } });
    expect(r.findings.slice(0, 2).map((f) => f.level)).toEqual(["problem", "problem"]);
  });
  it("praises a well set-up site", () => {
    const good = {
      ...bp,
      business: { ...bp.business, logo: { path: "b/logo.png", name: "logo.png" }, cover: { path: "b/c.jpg", name: "c.jpg" }, reviewUrl: "https://g.page/r/x/review", listings: { google: true } },
      site: {
        ...bp.site!,
        title: "Bright Eyes Optical · Eyeglasses in Vancouver",
        description: "Eye exams, prescription glasses and sunglasses on Main Street in Vancouver, with frames from Ray-Ban and Oakley.",
        sections: [
          { id: "sec_hero", type: "hero", title: "Bright Eyes" },
          { id: "sec_about", type: "about", text: "word ".repeat(200) },
          { id: "sec_reviews", type: "reviews", quotes: [{ text: "Great", name: "Ann" }] },
          { id: "sec_gallery", type: "gallery", images: [{ path: "b/1.jpg", name: "1.jpg" }] },
        ],
        pages: [],
      },
    } as unknown as Blueprint;
    const r = checkSite(good, { customDomain: true });
    expect(r.findings.filter((f) => f.level !== "good")).toEqual([]);
    expect(r.score).toBe(100);
  });
  it("offers to make a website when there's none", () => {
    expect(checkSite({ ...bp, site: undefined }).findings[0].title).toBe("No website yet");
  });
});

describe("checkPage", () => {
  const html = `<!doctype html><html lang="en"><head><title>Bright Eyes &amp; Co</title>
    <meta name="description" content="Eyeglasses and eye exams in Vancouver since 1998, with frames from Ray-Ban and more.">
    <meta name="viewport" content="width=device-width"><meta property="og:image" content="x.jpg"><link rel="canonical" href="https://b.com/">
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":"Optician","name":"B"}]}</script></head>
    <body><h1>Hi</h1><img src=a.jpg><img src=b.jpg alt="x"><a href="tel:604">call</a><script>var x = "not counted"</script><p>Short text</p></body></html>`;
  it("reads what Google reads", () => {
    const p = readPage(html);
    expect(p).toMatchObject({ title: "Bright Eyes & Co", lang: "en", h1s: ["Hi"], images: 2, imagesWithoutAlt: 1, telLink: true, ldTypes: ["WebSite", "Optician"], canonical: "https://b.com/" });
    expect(p.words).toBeLessThan(10);
  });
  it("finds what's missing", () => {
    const r = checkPage({ url: "b.com", finalUrl: "https://b.com/", status: 200, html, ms: 400, robotsTxt: null, sitemap: false });
    const titles = r.findings.map((f) => f.title);
    expect(titles).toEqual(expect.arrayContaining(["1 of 2 images have no description (alt text)", "Little text on the page", "No sitemap found"]));
    expect(r.findings.find((f) => f.title === "Business details for Google")?.level).toBe("good");
  });
  it("calls out noindex, no https and a blocked robots file as problems", () => {
    const r = checkPage({ url: "b.com", finalUrl: "http://b.com/", status: 200, html: html.replace("<head>", '<head><meta name="robots" content="noindex">'), robotsTxt: "User-agent: *\nDisallow: /" });
    expect(r.findings.filter((f) => f.level === "problem").map((f) => f.title)).toEqual(expect.arrayContaining(["Not secure (no https)", "The page tells Google not to list it", "robots.txt blocks the whole site"]));
  });
});

describe("photoAlt", () => {
  it("uses a file name that says something, else the fallback", () => {
    expect(photoAlt("red-frames_ray-ban.jpg", "x")).toBe("red frames ray ban");
    expect(photoAlt("storefront.png", "x")).toBe("storefront");
    for (const n of ["IMG_1234.jpg", "DSC0042.JPG", "PXL_20261201_123456.jpg", "WhatsApp Image 2026-12-01 at 10.22.33.jpeg", "a1b2c3d4e5.jpg", undefined]) expect(photoAlt(n, "fallback")).toBe("fallback");
  });
});

describe("googleProfileGuide", () => {
  it("uses the website's exact name, address and phone", () => {
    const g = googleProfileGuide(bp, { website: "https://brighteyes.com" });
    expect(g.consistent).toEqual({ name: "Bright Eyes Optical", address: "2150 Main St, Vancouver, BC V5T 3C9", phone: "604-555-0100" });
    expect(g.steps.join(" ")).toContain("https://brighteyes.com");
    expect(g.steps.join(" ")).toContain('"Optician"');
  });
});
