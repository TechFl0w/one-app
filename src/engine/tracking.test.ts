import { describe, expect, it } from "vitest";
import { googleTagId, hasTracking, parseTracking, trackingCalls } from "./tracking";
import { SiteTracking } from "@/schema/blueprint";

describe("ad tracking", () => {
  it("sends nothing without ids", () => {
    expect(hasTracking(undefined)).toBe(false);
    expect(hasTracking({ askConsent: false })).toBe(false);
    expect(trackingCalls({}, "lead")).toEqual([]);
  });

  it("maps page views, leads and bookings to each platform's standard events", () => {
    const t = { metaPixel: "123456789012345", googleTag: "G-ABC1234", googleAdsConversion: "AW-123456789/AbC-d_1", tiktokPixel: "C4ABCDEF1234567890" };
    expect(trackingCalls(t, "page")).toEqual([
      { platform: "meta", args: ["track", "PageView"] },
      { platform: "tiktok", args: ["page"] },
    ]);
    expect(trackingCalls(t, "lead")).toEqual([
      { platform: "meta", args: ["track", "Lead"] },
      { platform: "google", args: ["event", "generate_lead"] },
      { platform: "google", args: ["event", "conversion", { send_to: "AW-123456789/AbC-d_1" }] },
      { platform: "tiktok", args: ["track", "Lead"] },
    ]);
    expect(trackingCalls(t, "booking").map((c) => c.args[1])).toEqual(["Schedule", "book_appointment", "conversion", "Schedule"]);
  });

  it("loads Google Ads from the conversion when there's no Google tag", () => {
    expect(googleTagId({ googleAdsConversion: "AW-123456789/AbCdEf" })).toBe("AW-123456789");
    expect(trackingCalls({ googleAdsConversion: "AW-123456789/AbCdEf" }, "lead")).toHaveLength(2);
  });

  it("cleans pasted ids and rejects anything that isn't one", () => {
    expect(parseTracking({ metaPixel: " 1234 5678 9012 ", googleTag: "g-abc1234", googleAdsConversion: "aw-123456789/AbC-d_1", tiktokPixel: "c4abcdef1234567890", askConsent: true })).toEqual({
      tracking: { metaPixel: "123456789012", googleTag: "G-ABC1234", googleAdsConversion: "AW-123456789/AbC-d_1", tiktokPixel: "C4ABCDEF1234567890" },
    });
    expect(parseTracking({ metaPixel: "fbq('init','1')" })).toHaveProperty("error");
    expect(parseTracking({ googleTag: "UA-1234-1" })).toHaveProperty("error");
    expect(parseTracking({ googleAdsConversion: "AW-123456789" })).toHaveProperty("error");
    expect(parseTracking({ tiktokPixel: "<script>" })).toHaveProperty("error");
    expect(parseTracking({ askConsent: false })).toEqual({ tracking: undefined });
    expect(parseTracking({ metaPixel: "1234567", askConsent: false })).toEqual({ tracking: { metaPixel: "1234567", askConsent: false } });
  });

  it("the blueprint only accepts ids (nothing that could run as script)", () => {
    expect(SiteTracking.safeParse({ metaPixel: "123456');alert(1);//" }).success).toBe(false);
    expect(SiteTracking.safeParse({ googleTag: "G-ABC\"><script>" }).success).toBe(false);
    expect(SiteTracking.safeParse({ metaPixel: "123456789", googleTag: "GT-ABCD12" }).success).toBe(true);
  });
});
