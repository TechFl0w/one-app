import { describe, expect, it } from "vitest";
import { cleanLandingLabel, cleanSiteDomain, domainHosts, sitePath, siteUrls } from "./siteAddress";

const env = { appUrl: "https://app.oneapp.com/" };
const custom = { domain: "vanchiro.com", landing: "go", root: true, verified: true };

describe("siteUrls", () => {
  it("uses the app's own address by default", () => {
    const u = siteUrls("van-chiro", env);
    expect(u.home).toBe("https://app.oneapp.com/s/van-chiro");
    expect(u.landing("headaches")).toBe("https://app.oneapp.com/s/van-chiro/headaches");
  });
  it("uses the site domain when set", () => {
    const u = siteUrls("van-chiro", { ...env, siteDomain: "oneapp.site" });
    expect(u.home).toBe("https://van-chiro.oneapp.site");
    expect(u.landing("headaches")).toBe("https://van-chiro.oneapp.site/headaches");
  });
  it("puts landing pages on the owner's subdomain once verified", () => {
    const u = siteUrls("van-chiro", env, custom);
    expect(u.home).toBe("https://vanchiro.com");
    expect(u.landing("headaches")).toBe("https://go.vanchiro.com/headaches");
  });
  it("keeps the One App address for the website when it lives elsewhere", () => {
    const u = siteUrls("van-chiro", env, { ...custom, root: false });
    expect(u.home).toBe("https://app.oneapp.com/s/van-chiro");
    expect(u.landing("headaches")).toBe("https://go.vanchiro.com/headaches");
  });
  it("ignores a domain that isn't working yet", () => {
    expect(siteUrls("van-chiro", env, { ...custom, verified: false }).landing("x")).toBe("https://app.oneapp.com/s/van-chiro/x");
  });
});

describe("domains", () => {
  it("lists the hosts to connect", () => {
    expect(domainHosts(custom).map((h) => h.host)).toEqual(["vanchiro.com", "www.vanchiro.com", "go.vanchiro.com"]);
    expect(domainHosts({ ...custom, root: false })).toEqual([{ host: "go.vanchiro.com", kind: "landing" }]);
  });
  it("cleans what owners type", () => {
    expect(cleanSiteDomain(" https://www.VanChiro.com/about ")).toBe("vanchiro.com");
    expect(cleanSiteDomain("not a domain")).toBeNull();
    expect(cleanLandingLabel(" Offers ")).toBe("offers");
    expect(cleanLandingLabel("www")).toBeNull();
    expect(cleanLandingLabel("a.b")).toBeNull();
  });
});

describe("sitePath", () => {
  it("serves the website and its pages", () => {
    expect(sitePath("home", "van-chiro", "/", "https://vanchiro.com")).toEqual({ rewrite: "/s/van-chiro" });
    expect(sitePath("home", "van-chiro", "/headaches", "https://vanchiro.com")).toEqual({ rewrite: "/s/van-chiro/headaches" });
  });
  it("sends the bare landing subdomain to the website", () => {
    expect(sitePath("landing", "van-chiro", "/", "https://vanchiro.com")).toEqual({ redirect: "https://vanchiro.com" });
    expect(sitePath("landing", "van-chiro", "/headaches", "https://vanchiro.com")).toEqual({ rewrite: "/s/van-chiro/headaches" });
  });
});
