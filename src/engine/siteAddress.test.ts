import { describe, expect, it } from "vitest";
import { cleanLandingLabel, cleanSiteDomain, domainHosts, guessApex, hasOwnershipToken, ownershipRecord, pointingRecord, sitePath, siteUrls } from "./siteAddress";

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
