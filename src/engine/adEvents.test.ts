import { describe, expect, it } from "vitest";
import { AD_EVENT, cleanPageUrl, fbcFor, hasAdSource, mayShare, metaPayload, planSends, readVisit, sourceFromRow, sourceRow, tiktokPayload } from "./adEvents";
import { trackingCalls } from "./tracking";

const NOW = Date.parse("2026-12-15T18:00:00Z");
const form = (o: Record<string, string>) => (k: string) => o[k];
const id = () => "server-made-id-1";

describe("ad sources", () => {
  it("keeps the campaign tags and ad click ids, checked", () => {
    const s = readVisit(
      form({
        utm_source: " instagram ",
        utm_medium: "paid\u0000",
        utm_campaign: "x".repeat(300),
        gclid: "Cj0KCQiA-abc_123",
        fbclid: "IwAR3abc-def_ghi",
        ttclid: "E.C.P.abc123",
        gbraid: "<script>",
        event_id: "0f8fad5b-d9cb-469f-a165-70867728950e",
        page_url: "https://glasses.example.com/lp/winter?fbclid=IwAR3abc&email=a@b.c#top",
        landed_at: String(NOW - 3_600_000),
        fbp: "fb.1.1765800000000.1234567890",
        ttp: "abcDEF123_-",
        consent: "yes",
      }),
      NOW,
      id,
    );
    expect(s.utm).toEqual({ utm_source: "instagram", utm_medium: "paid", utm_campaign: "x".repeat(100) });
    expect(s.clicks).toEqual({ gclid: "Cj0KCQiA-abc_123", fbclid: "IwAR3abc-def_ghi", ttclid: "E.C.P.abc123" });
    expect(s.eventId).toBe("0f8fad5b-d9cb-469f-a165-70867728950e");
    expect(s.pageUrl).toBe("https://glasses.example.com/lp/winter");
    expect(s.clickedAt).toBe(new Date(NOW - 3_600_000).toISOString());
    expect(s.consent).toBe(true);
    expect(hasAdSource(s)).toBe(true);
  });

  it("drops anything that isn't what the platform documents", () => {
    const s = readVisit(form({ event_id: "x", fbp: "fb.1.abc", fbc: "javascript:1", ttp: "a b", landed_at: String(NOW + 86_400_000), page_url: "javascript:alert(1)", consent: "true" }), NOW, id);
    expect(s).toEqual({ eventId: "server-made-id-1", utm: {}, clicks: {}, consent: false });
    expect(hasAdSource(s)).toBe(false);
    expect(cleanPageUrl("ftp://x.com/a")).toBeUndefined();
  });

  it("builds Meta's click cookie from the ad click when the pixel didn't set one", () => {
    const s = readVisit(form({ fbclid: "IwAR3abc", landed_at: String(NOW - 1000) }), NOW, id);
    expect(fbcFor(s, NOW)).toBe(`fb.1.${NOW - 1000}.IwAR3abc`);
    expect(fbcFor({ ...s, fbc: "fb.1.1765800000000.IwARzzz" }, NOW)).toBe("fb.1.1765800000000.IwARzzz");
    expect(fbcFor(readVisit(form({}), NOW, id), NOW)).toBeUndefined();
  });
});

describe("server events", () => {
  const t = { metaPixel: "123456789012345", tiktokPixel: "C4ABCDEF1234567890" };
  const visitor = readVisit(form({ fbclid: "IwAR3abc", ttclid: "E.C.P.abc", event_id: "evt-12345678", page_url: "https://shop.example.com/book/shop", landed_at: String(NOW - 1000), consent: "yes" }), NOW, id);

  it("sends only with the pixel, the owner's token, the visitor's yes and something to match", () => {
    expect(planSends(t, visitor, { meta: true, tiktok: true }, NOW)).toEqual({ meta: { send: true }, tiktok: { send: true } });
    expect(planSends(t, visitor, { meta: true }, NOW).tiktok).toEqual({ send: false, why: "no server token" });
    expect(planSends({ tiktokPixel: t.tiktokPixel }, visitor, { meta: true, tiktok: true }, NOW).meta).toEqual({ send: false, why: "no pixel" });
    const no = { ...visitor, consent: false };
    expect(planSends(t, no, { meta: true, tiktok: true }, NOW).meta).toEqual({ send: false, why: "no consent" });
    // The owner turned the question off: the visitor wasn't asked, so it may go.
    expect(planSends({ ...t, askConsent: false }, no, { meta: true, tiktok: true }, NOW).meta).toEqual({ send: true });
    const unmatched = readVisit(form({ utm_source: "flyer", consent: "yes" }), NOW, id);
    expect(planSends(t, unmatched, { meta: true, tiktok: true }, NOW)).toEqual({ meta: { send: false, why: "nothing to match" }, tiktok: { send: false, why: "nothing to match" } });
    expect(mayShare(undefined, visitor)).toBe(false);
  });

  it("Meta gets the same event name and id as the browser pixel, and no personal details", () => {
    const p = metaPayload(visitor, "booking", { eventTime: NOW / 1000, userAgent: "Mozilla/5.0", value: { amount: 40, currency: "CAD" } });
    expect(p).toEqual({
      data: [
        {
          event_name: "Schedule",
          event_time: NOW / 1000,
          event_id: "evt-12345678",
          action_source: "website",
          event_source_url: "https://shop.example.com/book/shop",
          user_data: { fbc: `fb.1.${NOW - 1000}.IwAR3abc`, client_user_agent: "Mozilla/5.0" },
          custom_data: { value: 40, currency: "CAD" },
        },
      ],
    });
    expect(JSON.stringify(p)).not.toMatch(/"em"|"ph"|email|phone/);
  });

  it("TikTok gets the same event name and id as the browser pixel", () => {
    expect(tiktokPayload(t.tiktokPixel, visitor, "lead", { eventTime: 1765821600 })).toEqual({
      event_source: "web",
      event_source_id: "C4ABCDEF1234567890",
      data: [{ event: "Lead", event_time: 1765821600, event_id: "evt-12345678", user: { ttclid: "E.C.P.abc" }, page: { url: "https://shop.example.com/book/shop" } }],
    });
  });

  it("the browser pixels send the same event names, with the same id to count once", () => {
    const calls = trackingCalls(t, "lead", "evt-12345678");
    expect(calls).toContainEqual({ platform: "meta", args: ["track", AD_EVENT.lead, {}, { eventID: "evt-12345678" }] });
    expect(calls).toContainEqual({ platform: "tiktok", args: ["track", AD_EVENT.lead, {}, { event_id: "evt-12345678" }] });
    expect(trackingCalls(t, "booking").map((c) => c.args)).toEqual([
      ["track", AD_EVENT.booking],
      ["track", AD_EVENT.booking],
    ]);
  });

  it("a saved row reads back as the same source", () => {
    const row = sourceRow(visitor, { tableId: "tbl_bookings", recordId: "r1", kind: "booking" }, "Mozilla/5.0");
    expect(row).toMatchObject({ table_id: "tbl_bookings", kind: "booking", event_id: "evt-12345678", fbclid: "IwAR3abc", ttclid: "E.C.P.abc", gclid: null, consent: true, user_agent: "Mozilla/5.0" });
    expect(sourceFromRow(row)).toEqual(visitor);
    expect(sourceRow(visitor, { tableId: "tbl_leads", recordId: "r2", kind: "lead" }, undefined).user_agent).toBeNull();
  });
});
