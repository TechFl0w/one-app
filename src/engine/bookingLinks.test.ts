import { describe, expect, it } from "vitest";
import { bookingHref, bookingLinkOp, cleanBookingUrl, isExternalHref, newTab, ownBookingUrl, takesBookings } from "./bookingLinks";
import { applyChangeSet, undoChangeSet } from "./changeSet";
import { defaultSite, siteData } from "./site";
import { siteCta } from "./siteStart";
import { classifyClick } from "./siteClicks";
import { salonBlueprint } from "./__tests__/fixtures";
import { Blueprint } from "@/schema/blueprint";

const JANE = "https://lee-chiro.janeapp.com";
const DR_LEE = "https://lee-chiro.janeapp.com/#/staff_member/3";
const biz = (b: Partial<Blueprint["business"]> = {}) => ({ business: { ...b } });

describe("bookingHref", () => {
  it("uses Tailor Waves' booking page when there's no booking site", () => {
    expect(bookingHref(biz(), { internal: "/book/lee" })).toBe("/book/lee");
    expect(bookingHref(biz())).toBeNull();
    expect(bookingHref(biz(), { internal: null, serviceId: "svc1" })).toBeNull();
  });

  it("puts the business's booking site in its place, even with online booking here off", () => {
    expect(bookingHref(biz({ bookingUrl: JANE }), { internal: "/book/lee" })).toBe(JANE);
    expect(bookingHref(biz({ bookingUrl: JANE }), { internal: null })).toBe(JANE);
  });

  it("gives a service or team member with a link of their own that link, the rest the main one", () => {
    const bp = biz({ bookingUrl: JANE, bookingUrls: { lee: DR_LEE } });
    expect(bookingHref(bp, { memberId: "lee" })).toBe(DR_LEE);
    expect(bookingHref(bp, { memberId: "kim" })).toBe(JANE);
    expect(bookingHref(bp, { serviceId: "adjust" })).toBe(JANE);
    // An own link works without a main one, beside the booking page here.
    expect(bookingHref(biz({ bookingUrls: { lee: DR_LEE } }), { internal: "/book/lee", memberId: "lee" })).toBe(DR_LEE);
    expect(bookingHref(biz({ bookingUrls: { lee: DR_LEE } }), { internal: "/book/lee", memberId: "kim" })).toBe("/book/lee");
    expect(ownBookingUrl(bp, "lee")).toBe(DR_LEE);
    expect(ownBookingUrl(bp, "kim")).toBeUndefined();
  });

  it("opens another site in a new tab, and the booking page here in the same one", () => {
    expect(isExternalHref(JANE)).toBe(true);
    expect(isExternalHref("/book/lee")).toBe(false);
    expect(newTab(JANE)).toEqual({ target: "_blank", rel: "noopener noreferrer" });
    expect(newTab("/book/lee")).toEqual({});
    expect(newTab(null)).toEqual({});
  });

  it("still counts a click on the booking site as a booking", () => {
    expect(classifyClick(DR_LEE, "Book with Dr Lee")).toEqual({ kind: "book", label: "Book with Dr Lee" });
    expect(classifyClick(JANE, "Book online")?.kind).toBe("book");
  });
});

describe("cleanBookingUrl", () => {
  it("takes what owners paste", () => {
    expect(cleanBookingUrl(` ${JANE} `)).toEqual({ url: JANE });
    expect(cleanBookingUrl("lee-chiro.janeapp.com")).toEqual({ url: JANE });
    expect(cleanBookingUrl("http://lee-chiro.janeapp.com")).toEqual({ url: JANE });
    expect(cleanBookingUrl(DR_LEE)).toEqual({ url: DR_LEE });
    expect(cleanBookingUrl("")).toEqual({ url: null });
    expect(cleanBookingUrl(null)).toEqual({ url: null });
  });

  it("refuses what isn't a web page", () => {
    for (const bad of ["javascript:alert(1)", "ftp://x.janeapp.com", "jane app", "https://localhost", "mailto:a@b.co"]) expect(cleanBookingUrl(bad)).toHaveProperty("error");
  });
});

describe("booking links in the blueprint", () => {
  const errors = (business: Record<string, unknown>) => {
    const bp = salonBlueprint();
    const r = Blueprint.safeParse({ ...bp, business: { ...bp.business, ...business } });
    return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
  };

  it("takes https links on a real host, for the site and by record id", () => {
    expect(errors({ bookingUrl: JANE, bookingUrls: { "0b7c3f9e-1d2a-4c3b-9f8e-7a6b5c4d3e2f": DR_LEE } })).toEqual([]);
  });

  it("refuses other links", () => {
    expect(errors({ bookingUrl: "http://lee-chiro.janeapp.com" })).toContain("business.bookingUrl");
    expect(errors({ bookingUrl: "javascript:alert(1)" })).toContain("business.bookingUrl");
    expect(errors({ bookingUrl: "https://janeapp" })).toContain("business.bookingUrl");
    expect(errors({ bookingUrls: { lee: "not a link" } }).some((p) => p.startsWith("business.bookingUrls"))).toBe(true);
    expect(errors({ bookingUrls: { "bad id!": JANE } }).some((p) => p.startsWith("business.bookingUrls"))).toBe(true);
  });

  it("sets and takes away links in one undoable change", () => {
    const bp = salonBlueprint();
    const set = applyChangeSet(bp, { baseVersion: bp.version, source: "ai", ops: [bookingLinkOp(bp, null, JANE)] });
    expect(set.blueprint.business.bookingUrl).toBe(JANE);
    const own = applyChangeSet(set.blueprint, { baseVersion: set.blueprint.version, source: "ai", ops: [bookingLinkOp(set.blueprint, "lee", DR_LEE)] });
    expect(own.blueprint.business.bookingUrls).toEqual({ lee: DR_LEE });
    const back = undoChangeSet(own.blueprint, own.inverse);
    expect(back.blueprint.business.bookingUrls).toBeUndefined();
    expect(back.blueprint.business.bookingUrl).toBe(JANE);
    const gone = applyChangeSet(own.blueprint, { baseVersion: own.blueprint.version, source: "ui", ops: [bookingLinkOp(own.blueprint, "lee", null), bookingLinkOp(own.blueprint, null, null)] });
    expect(gone.blueprint.business.bookingUrls).toBeUndefined();
    expect(gone.blueprint.business.bookingUrl).toBeUndefined();
  });

  it("makes a business without bookings here a booking business on its website", () => {
    const bp = { ...salonBlueprint(), scheduling: undefined };
    expect(takesBookings(bp)).toBe(false);
    const jane = { ...bp, business: { ...bp.business, bookingUrl: JANE } };
    expect(takesBookings(jane)).toBe(true);
    expect(defaultSite(jane).sections[0]).toMatchObject({ type: "hero", cta: "book" });
    expect(siteCta(jane, "shop", true)).toBe("book");
    expect(siteCta(bp, "shop", true)).toBe("contact");
  });

  it("hands custom website sections each service's and person's booking link", () => {
    const bp = salonBlueprint();
    const cat = { services: [{ id: "adjust", name: "Adjustment", price: 80, durationMin: 30 }], practitioners: [{ id: "lee", name: "Dr Lee" }, { id: "kim", name: "Dr Kim" }] };
    const plain = siteData(bp, cat, {}, { booking: true, contact: false, currency: "CAD" });
    expect(plain.services[0].bookUrl).toBeUndefined();
    const jane = siteData({ ...bp, business: { ...bp.business, bookingUrl: JANE, bookingUrls: { lee: DR_LEE } } }, cat, {}, { booking: true, contact: false, currency: "CAD" });
    expect(jane.services[0].bookUrl).toBe(JANE);
    expect(jane.team.map((p) => p.bookUrl)).toEqual([DR_LEE, JANE]);
  });
});
