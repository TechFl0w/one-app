import { describe, expect, it } from "vitest";
import { cleanLandingLabel, cleanSiteDomain, domainHosts, explainDomain, forwardedHosts, forwardUrl, guessApex, hasOwnershipToken, isAppAddress, isOwnAddress, MAX_FORWARDS, ownershipRecord, pointingRecord, sitePath, siteRoute, siteUrls } from "./siteAddress";

const env = { appUrl: "https://app.tailorwaves.com/" };
const custom = { domain: "vanchiro.com", landing: "go", root: true, verified: true };

describe("siteUrls", () => {
  it("uses the app's own address by default", () => {
    const u = siteUrls("van-chiro", env);
    expect(u.home).toBe("https://app.tailorwaves.com/s/van-chiro");
    expect(u.landing("headaches")).toBe("https://app.tailorwaves.com/s/van-chiro/headaches");
  });
  it("uses the site domain when set", () => {
    const u = siteUrls("van-chiro", { ...env, siteDomain: "tailorwaves.site" });
    expect(u.home).toBe("https://van-chiro.tailorwaves.site");
    expect(u.landing("headaches")).toBe("https://van-chiro.tailorwaves.site/headaches");
  });
  it("puts landing pages on the owner's subdomain once verified", () => {
    const u = siteUrls("van-chiro", env, custom);
    expect(u.home).toBe("https://vanchiro.com");
    expect(u.landing("headaches")).toBe("https://go.vanchiro.com/headaches");
  });
  it("keeps the Tailor Waves address for the website when it lives elsewhere", () => {
    const u = siteUrls("van-chiro", env, { ...custom, root: false });
    expect(u.home).toBe("https://app.tailorwaves.com/s/van-chiro");
    expect(u.landing("headaches")).toBe("https://go.vanchiro.com/headaches");
  });
  it("ignores a domain that isn't working yet", () => {
    expect(siteUrls("van-chiro", env, { ...custom, verified: false }).landing("x")).toBe("https://app.tailorwaves.com/s/van-chiro/x");
  });
});

describe("domains", () => {
  it("lists the hosts to connect", () => {
    expect(domainHosts(custom).map((h) => h.host)).toEqual(["vanchiro.com", "www.vanchiro.com", "go.vanchiro.com"]);
    expect(domainHosts({ ...custom, root: false })).toEqual([{ host: "go.vanchiro.com", kind: "landing" }]);
  });
  it("puts landing pages on a subdomain of a site that lives elsewhere (Wix)", () => {
    const d = { domain: "headaches.vanchiro.com", landing: "", root: false, verified: true };
    expect(domainHosts(d)).toEqual([{ host: "headaches.vanchiro.com", kind: "landing" }]);
    expect(siteUrls("van-chiro", env, d).landing("quiz")).toBe("https://headaches.vanchiro.com/quiz");
    // Not www.headaches… nor go.headaches…
    expect(domainHosts({ ...d, landing: "go", root: true }).map((h) => h.host)).toEqual(["headaches.vanchiro.com", "go.headaches.vanchiro.com"]);
  });
  it("serves landing pages next to the website when they share the domain", () => {
    expect(domainHosts({ ...custom, landing: "" }).map((h) => h.host)).toEqual(["vanchiro.com", "www.vanchiro.com"]);
    expect(siteUrls("van-chiro", env, { ...custom, landing: "" }).landing("x")).toBe("https://vanchiro.com/x");
  });
  it("asks for records named from the registered domain", () => {
    expect(guessApex("go.headaches.vanchiro.com")).toBe("vanchiro.com");
    expect(guessApex("offers.vanchiro.co.uk")).toBe("vanchiro.co.uk");
    expect(pointingRecord("vanchiro.com")).toEqual({ type: "A", name: "@", value: "76.76.21.21" });
    expect(pointingRecord("headaches.vanchiro.com")).toEqual({ type: "CNAME", name: "headaches", value: "cname.vercel-dns.com" });
    expect(pointingRecord("go.headaches.vanchiro.com")).toEqual({ type: "CNAME", name: "go.headaches", value: "cname.vercel-dns.com" });
  });
  it("cleans what owners type", () => {
    expect(cleanSiteDomain(" https://www.VanChiro.com/about ")).toBe("vanchiro.com");
    expect(cleanSiteDomain("not a domain")).toBeNull();
    expect(cleanLandingLabel(" Offers ")).toBe("offers");
    expect(cleanLandingLabel("www")).toBeNull();
    expect(cleanLandingLabel("  ")).toBe("");
    expect(cleanLandingLabel("a.b")).toBeNull();
  });
});

describe("sitePath", () => {
  it("shows a landing-only domain's one landing page at its front", () => {
    expect(sitePath("landing", "van-chiro", "/", "https://app/s/van-chiro", { landingHome: "headache" })).toEqual({ rewrite: "/s/van-chiro/headache" });
    // Several pages and the main site elsewhere: the website, on the owner's domain (no redirect to Tailor Waves).
    expect(sitePath("landing", "van-chiro", "/", "https://app/s/van-chiro", { root: false })).toEqual({ rewrite: "/s/van-chiro" });
  });
  it("serves the website and its pages", () => {
    expect(sitePath("home", "van-chiro", "/", "https://vanchiro.com")).toEqual({ rewrite: "/s/van-chiro" });
    expect(sitePath("home", "van-chiro", "/headaches", "https://vanchiro.com")).toEqual({ rewrite: "/s/van-chiro/headaches" });
  });
  it("sends the bare landing subdomain to the website", () => {
    expect(sitePath("landing", "van-chiro", "/", "https://vanchiro.com", { root: true })).toEqual({ redirect: "https://vanchiro.com" });
    expect(sitePath("landing", "van-chiro", "/headaches", "https://vanchiro.com")).toEqual({ rewrite: "/s/van-chiro/headaches" });
  });
});

describe("domain ownership", () => {
  const token = "0123456789abcdef0123456789abcdef";
  it("asks for a TXT record named relative to the registered domain", () => {
    expect(ownershipRecord("vanchiro.com", token)).toEqual({ type: "TXT", name: "_one-verify", value: `one-verify=${token}` });
    expect(ownershipRecord("offers.vanchiro.co.uk", token)).toEqual({ type: "TXT", name: "_one-verify.offers", value: `one-verify=${token}` });
  });
  it("accepts only this business's token, also when split into chunks", () => {
    expect(hasOwnershipToken([["v=spf1 -all"], ["one-verify=", token]], token)).toBe(true);
    expect(hasOwnershipToken([[`one-verify=${token}`]], "ffffffffffffffffffffffffffffffff")).toBe(false);
    expect(hasOwnershipToken([[`one-verify=${token}x`]], token)).toBe(false);
    expect(hasOwnershipToken([], token)).toBe(false);
    expect(hasOwnershipToken([["one-verify="]], "")).toBe(false);
  });
});

describe("reserved site addresses", () => {
  it("keeps platform-looking names off the site domain", async () => {
    const { isReservedSiteSlug } = await import("./siteAddress");
    for (const s of ["www", "login", "Support", "tailorwaves", "status"]) expect(isReservedSiteSlug(s)).toBe(true);
    expect(isReservedSiteSlug("van-chiro")).toBe(false);
  });
});

describe("forwardedHosts", () => {
  const headaches = { domain: "headaches.dralexadykun.com", landing: "", root: false };
  const go = { domain: "dralexadykun.com", landing: "go", root: false };
  it("keeps the old landing address when it changes", () => {
    expect(forwardedHosts(headaches, go)).toEqual(["headaches.dralexadykun.com"]);
  });
  it("keeps earlier ones, newest first, without duplicates", () => {
    expect(forwardedHosts(go, { ...go, landing: "offers" }, ["headaches.dralexadykun.com"])).toEqual(["go.dralexadykun.com", "headaches.dralexadykun.com"]);
    expect(forwardedHosts(headaches, go, ["headaches.dralexadykun.com"])).toEqual(["headaches.dralexadykun.com"]);
  });
  it("drops an address that's in use again", () => {
    expect(forwardedHosts(go, headaches, ["headaches.dralexadykun.com"])).toEqual(["go.dralexadykun.com"]);
  });
  it("keeps nothing when nothing moved, and never website hosts", () => {
    expect(forwardedHosts(go, go)).toEqual([]);
    expect(forwardedHosts({ domain: "vanchiro.com", landing: "go", root: true }, { domain: "vanchiro.com", landing: "go", root: false })).toEqual([]);
    expect(forwardedHosts(null, go)).toEqual([]);
  });
  it("keeps at most MAX_FORWARDS", () => {
    const many = Array.from({ length: 20 }, (_, i) => `l${i}.example.com`);
    expect(forwardedHosts(headaches, go, many)).toHaveLength(MAX_FORWARDS);
  });
});

describe("forwardUrl", () => {
  it("keeps the page and the ad's tracking parameters", () => {
    expect(forwardUrl("go.dralexadykun.com", "/headache", "?utm_source=fb&fbclid=1")).toBe("https://go.dralexadykun.com/headache?utm_source=fb&fbclid=1");
    expect(forwardUrl("go.dralexadykun.com", "/")).toBe("https://go.dralexadykun.com/");
  });
});

describe("isAppAddress", () => {
  const env = { appUrl: "https://app.tailorwaves.com", siteDomain: "sites.tailorwaves.com" };
  it("is the app on its own domain, previews and local dev", () => {
    for (const h of ["app.tailorwaves.com", "tailorwaves.com", "www.tailorwaves.com", "sites.tailorwaves.com", "van-chiro.sites.tailorwaves.com", "one-app-git-main.vercel.app", "localhost", "127.0.0.1", ""]) expect(isAppAddress(h, env)).toBe(true);
  });
  it("never treats an owner's domain as the app", () => {
    for (const h of ["go.dralexadykun.com", "dralexadykun.com", "headaches.dralexadykun.com", "tailorwaves.com.evil.com"]) expect(isAppAddress(h, env)).toBe(false);
  });
});

describe("explainDomain", () => {
  const pages = [{ id: "lp_headache", slug: "headache", title: "Headaches" }, { id: "lp_west", slug: "westendchiro", title: "West End" }];
  const base = { domain: "dralexadykun.com", landing: "go", root: false, verified: true, automatic: true, front: "lp_headache", hosts: [{ host: "go.dralexadykun.com", kind: "landing" as const, ok: true, records: [] }], forwards: [{ host: "headaches.dralexadykun.com", ok: true }] };
  it("describes a working setup with its front page, old address and links", () => {
    const e = explainDomain(base, pages);
    expect(e.summary).toContain("live");
    expect(e.problems).toEqual([]);
    expect(e.addresses[0].does).toContain('"Headaches"');
    expect(e.addresses[1].does).toContain("forwards each visit");
    expect(e.landing_links.headache).toBe("https://go.dralexadykun.com/headache");
  });
  it("flags missing records, no front page with several pages, and broken old addresses", () => {
    const e = explainDomain({ ...base, verified: false, front: null, hosts: [{ ...base.hosts[0], ok: false, records: [{ type: "CNAME", name: "go", value: "cname.vercel-dns.com" }] }], forwards: [{ host: "headaches.dralexadykun.com", ok: false }] }, pages);
    expect(e.addresses[0].add_records).toEqual([{ type: "CNAME", name: "go", value: "cname.vercel-dns.com" }]);
    expect(e.problems.join(" ")).toMatch(/Not working yet: go\.dralexadykun\.com/);
    expect(e.problems.join(" ")).toMatch(/Front page of the landing address/);
    expect(e.problems.join(" ")).toMatch(/no longer point here/);
  });
  it("warns when landing pages would take over a main website that lives elsewhere", () => {
    expect(explainDomain({ ...base, landing: "", hosts: [] }, pages).problems.join(" ")).toMatch(/would move their main website/);
  });
  it("says when nothing is connected", () => {
    expect(explainDomain(null, pages).summary).toMatch(/No domain connected/);
  });
});

describe("isOwnAddress", () => {
  const withSites = { appUrl: "https://app.tailorwaves.com/", siteDomain: "tailorwaves.site" };
  it("is Tailor Waves' own pages", () => {
    for (const h of ["app.tailorwaves.com", "tailorwaves.com", "www.tailorwaves.com", "tailorwaves.site", "www.tailorwaves.site", "one-app-git-main.vercel.app", "localhost"]) expect(isOwnAddress(h, withSites)).toBe(true);
  });
  it("is not a business's site", () => {
    for (const h of ["mila.tailorwaves.site", "go.dralexadykun.com", "dralexadykun.com", "tailorwaves.com.evil.com"]) expect(isOwnAddress(h, withSites)).toBe(false);
  });
});

describe("siteRoute", () => {
  it("serves a website's sitemap from its own route", () => {
    expect(siteRoute("/s/van-chiro/sitemap.xml")).toBe("/s/van-chiro/site-map.xml");
    expect(sitePath("home", "van-chiro", "/sitemap.xml", "https://vanchiro.com")).toEqual({ rewrite: "/s/van-chiro/site-map.xml" });
  });

  it("leaves other paths alone", () => {
    expect(siteRoute("/s/van-chiro/robots.txt")).toBe("/s/van-chiro/robots.txt");
    expect(siteRoute("/s/van-chiro/sitemap-offer")).toBe("/s/van-chiro/sitemap-offer");
    expect(siteRoute("/welcome/sitemap.xml")).toBe("/welcome/sitemap.xml");
  });
});
