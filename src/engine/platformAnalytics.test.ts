import { describe, expect, it } from "vitest";
import {
  analyticsLocation,
  analyticsPath,
  analyticsTitle,
  asksConsentOn,
  consentCookie,
  consentCookieDomain,
  consentState,
  gaMeasurementId,
  isPlatformHost,
  readConsent,
  tracksPath,
} from "./platformAnalytics";

const app = "https://app.tailorwaves.com";

describe("platform analytics", () => {
  it("takes only a GA4 measurement id", () => {
    expect(gaMeasurementId(" g-ab12cd34ef ")).toBe("G-AB12CD34EF");
    for (const bad of [undefined, "", "UA-12345-1", "AW-123456789", "G-", "G-abc def", "<script>"]) expect(gaMeasurementId(bad)).toBeUndefined();
  });

  it("runs on our own addresses only, never a business's domain or site address", () => {
    for (const h of ["app.tailorwaves.com", "tailorwaves.com", "www.tailorwaves.com", "APP.tailorwaves.com:443"]) expect(isPlatformHost(h, app)).toBe(true);
    for (const h of ["mila.tailorwaves.site", "denmanchiro.com", "go.denmanchiro.com", "staging.example.com", "tailorwaves.com.evil.com"]) expect(isPlatformHost(h, app)).toBe(false);
    // Staging: its own app address.
    expect(isPlatformHost("one-app-git-staging-building-waves-tech.vercel.app", "https://one-app-git-staging-building-waves-tech.vercel.app")).toBe(true);
    // Local development without an app address.
    expect(isPlatformHost("localhost:3000", undefined)).toBe(true);
    expect(isPlatformHost("example.com", undefined)).toBe(false);
  });

  it("leaves out pages that belong to a business or its customers", () => {
    for (const p of ["/", "/welcome", "/login", "/sign-up", "/start", "/legal/privacy", "/b/abc", "/b/abc/p/customers", "/invite/xyz", "/demo", "/controls-help"]) expect(tracksPath(p), p).toBe(true);
    for (const p of ["/s/mila", "/s/mila/about", "/book/mila", "/c/tok", "/d/tok", "/texts/tok", "/texts/demo", "/paid", "/site-preview", "/start/preview", "/control", "/control/ai", "/api/health"]) expect(tracksPath(p), p).toBe(false);
  });

  it("keeps the cookie question off the full-screen demo", () => {
    expect(asksConsentOn("/welcome")).toBe(true);
    expect(asksConsentOn("/b/abc")).toBe(true);
    expect(asksConsentOn("/demo")).toBe(false);
    expect(asksConsentOn("/demo/p/jobs")).toBe(false);
    expect(asksConsentOn("/s/mila")).toBe(false);
  });

  it("takes ids and tokens out of the path", () => {
    expect(analyticsPath("/b/0b7c6a0e-1f2d-4c3b-9a8e-123456789abc/p/customers")).toBe("/b/[business]/p/customers");
    expect(analyticsPath("/b/0b7c6a0e-1f2d-4c3b-9a8e-123456789abc/p/customers/r/5d1e2f3a-4b5c-4d6e-8f70-0123456789ab")).toBe("/b/[business]/p/customers/r/[id]");
    expect(analyticsPath("/invite/abc")).toBe("/invite/[token]");
    expect(analyticsPath("/legal/privacy")).toBe("/legal/privacy");
    expect(analyticsPath("/b/x/settings/ads-and-tracking")).toBe("/b/[business]/settings/ads-and-tracking");
    expect(analyticsPath("/b/x/p/a1B2c3D4e5F6g7H8i9")).toBe("/b/[business]/p/[id]");
    expect(analyticsPath("/")).toBe("/");
  });

  it("sends only campaign parameters", () => {
    expect(analyticsLocation("https://tailorwaves.com", "/", "?utm_source=tiktok&utm_campaign=day1&q=john+smith&build=a+salon")).toBe("https://tailorwaves.com/?utm_source=tiktok&utm_campaign=day1");
    expect(analyticsLocation("https://app.tailorwaves.com", "/start", "?gclid=abc&resume=1")).toBe("https://app.tailorwaves.com/start?gclid=abc");
    expect(analyticsLocation("https://app.tailorwaves.com", "/login", "")).toBe("https://app.tailorwaves.com/login");
  });

  it("sends no titles from inside the app", () => {
    expect(analyticsTitle("/b/x/p/customers/r/y", "Jane Smith · Customers")).toBe("Tailor Waves app");
    expect(analyticsTitle("/welcome", "Small business booking | Tailor Waves")).toBe("Small business booking | Tailor Waves");
  });

  it("shares the visitor's choice between tailorwaves.com and the app", () => {
    expect(consentCookieDomain("app.tailorwaves.com", app)).toBe("tailorwaves.com");
    expect(consentCookieDomain("tailorwaves.com", app)).toBe("tailorwaves.com");
    expect(consentCookieDomain("localhost:3000", undefined)).toBeUndefined();
    expect(consentCookieDomain("one-app-git-staging-x.vercel.app", "https://one-app-git-staging-x.vercel.app")).toBeUndefined();
  });

  it("reads and writes the choice", () => {
    expect(readConsent("a=1; tw_analytics=yes; b=2")).toBe("yes");
    expect(readConsent("tw_analytics=no")).toBe("no");
    expect(readConsent("tw_analytics=maybe")).toBeNull();
    expect(readConsent("xtw_analytics=yes")).toBeNull();
    expect(consentCookie("yes", "tailorwaves.com")).toBe("tw_analytics=yes; Path=/; Max-Age=31536000; SameSite=Lax; Domain=tailorwaves.com; Secure");
    expect(consentCookie("no", undefined, false)).toBe("tw_analytics=no; Path=/; Max-Age=31536000; SameSite=Lax");
  });

  it("grants analytics cookies only after a yes, and advertising never", () => {
    expect(consentState(null)).toEqual({ analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    expect(consentState("no").analytics_storage).toBe("denied");
    expect(consentState("yes")).toEqual({ analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  });
});
