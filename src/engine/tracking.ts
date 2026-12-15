import type { SiteTracking } from "@/schema/blueprint";
import { AD_EVENT } from "./adEvents";

/**
 * Ad and analytics tags on the public website (docs/generated-code.md › Ad tracking). Pure: which
 * calls each platform gets for a page view, a lead (the contact form) or a booking. The browser
 * side (components/site/SiteTracking.tsx) loads the platforms' scripts and makes these calls.
 * Nothing about the visitor (name, email, phone) is ever sent: only that the event happened. A lead
 * or booking carries an event id; the server sends the same event with the same id
 * (engine/adEvents.ts), so Meta and TikTok count it once.
 */

export type TrackEvent = "page" | "lead" | "booking";
export type TrackCall = { platform: "meta" | "google" | "tiktok"; args: unknown[] };

export const hasTracking = (t: SiteTracking | undefined): t is SiteTracking => !!(t && (t.metaPixel || t.googleTag || t.googleAdsConversion || t.tiktokPixel));

/** The Google tag to load: the one given, else the Ads account of the conversion. */
export const googleTagId = (t: SiteTracking): string | undefined => t.googleTag ?? t.googleAdsConversion?.split("/")[0];

export function trackingCalls(t: SiteTracking | undefined, event: TrackEvent, eventId?: string): TrackCall[] {
  if (!hasTracking(t)) return [];
  const calls: TrackCall[] = [];
  const google = googleTagId(t);
  if (event === "page") {
    if (t.metaPixel) calls.push({ platform: "meta", args: ["track", "PageView"] });
    if (t.tiktokPixel) calls.push({ platform: "tiktok", args: ["page"] });
    // Google counts the page view itself when it's configured (gtag("config", id)).
    return calls;
  }
  const lead = event === "lead";
  const name = AD_EVENT[event];
  if (t.metaPixel) calls.push({ platform: "meta", args: eventId ? ["track", name, {}, { eventID: eventId }] : ["track", name] });
  if (google) calls.push({ platform: "google", args: ["event", lead ? "generate_lead" : "book_appointment"] });
  if (t.googleAdsConversion) calls.push({ platform: "google", args: ["event", "conversion", { send_to: t.googleAdsConversion }] });
  if (t.tiktokPixel) calls.push({ platform: "tiktok", args: eventId ? ["track", name, {}, { event_id: eventId }] : ["track", name] });
  return calls;
}

/**
 * What the owner typed or pasted into Settings › Website › Ads & tracking → tracking settings, or
 * the first problem. Forgiving about spaces and case; strict about the format (ids only).
 */
export function parseTracking(input: { metaPixel?: string; googleTag?: string; googleAdsConversion?: string; tiktokPixel?: string; askConsent?: boolean }): { tracking: SiteTracking | undefined } | { error: string } {
  const clean = (v: string | undefined, upper: boolean) => {
    const s = (v ?? "").replace(/\s+/g, "");
    return upper ? s.toUpperCase() : s;
  };
  const metaPixel = clean(input.metaPixel, false);
  const googleTag = clean(input.googleTag, true);
  // The conversion label after the "/" is case-sensitive.
  const conv = clean(input.googleAdsConversion, false);
  const googleAdsConversion = conv.replace(/^aw-/i, "AW-");
  const tiktokPixel = clean(input.tiktokPixel, true);
  if (metaPixel && !/^\d{6,20}$/.test(metaPixel)) return { error: "A Meta Pixel id is only numbers (Meta Events Manager › Data sources)." };
  if (googleTag && !/^(G|AW|GT)-[A-Z0-9]{4,20}$/.test(googleTag)) return { error: "A Google tag looks like G-XXXXXXXXXX (Analytics) or AW-1234567890 (Ads)." };
  if (googleAdsConversion && !/^AW-\d{6,15}\/[A-Za-z0-9_-]{4,40}$/.test(googleAdsConversion)) return { error: "A Google Ads conversion looks like AW-1234567890/AbC-D_efG (Google Ads › Goals › Conversions › Tag setup)." };
  if (tiktokPixel && !/^[A-Z0-9]{10,30}$/.test(tiktokPixel)) return { error: "A TikTok Pixel id is letters and numbers, like C4ABCDEF1234567890 (TikTok Events Manager)." };
  const t: SiteTracking = {
    ...(metaPixel ? { metaPixel } : {}),
    ...(googleTag ? { googleTag } : {}),
    ...(googleAdsConversion ? { googleAdsConversion } : {}),
    ...(tiktokPixel ? { tiktokPixel } : {}),
    ...(input.askConsent === false ? { askConsent: false } : {}),
  };
  return { tracking: hasTracking(t) ? t : undefined };
}
