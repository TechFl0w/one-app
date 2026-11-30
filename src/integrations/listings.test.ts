import { describe, expect, it } from "vitest";
import { salonBlueprint } from "@/engine/__tests__/fixtures";
import { applyChangeSet } from "@/engine/changeSet";
import { Blueprint } from "@/schema/blueprint";
import { listingProgress, looksLikeGoogleReviewLink, withListing } from "./listings";

describe("guided listings", () => {
  it("Google is done with the booking link ticked and a review link saved", () => {
    const bp = salonBlueprint();
    expect(listingProgress(bp).google).toEqual({ bookingLink: false, reviewLink: false, done: false });
    bp.business.listings = { google: true };
    expect(listingProgress(bp).google.done).toBe(false);
    bp.business.reviewUrl = "https://g.page/r/abc/review";
    expect(listingProgress(bp).google.done).toBe(true);
  });

  it("Instagram & Facebook are done when both are ticked", () => {
    const bp = salonBlueprint();
    bp.business.listings = { instagram: true };
    expect(listingProgress(bp).social).toEqual({ instagram: true, facebook: false, done: false });
    bp.business.listings = withListing(bp, "facebook", true);
    expect(listingProgress(bp).social.done).toBe(true);
    expect(withListing(bp, "instagram", false)).toEqual({ facebook: true });
  });

  it("the tick is stored through a change set, validates, and undoes", () => {
    const bp = salonBlueprint();
    const r = applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: [{ op: "updateBusiness", business: { listings: withListing(bp, "google", true) } }] });
    expect(r.blueprint.business.listings).toEqual({ google: true });
    expect(Blueprint.safeParse(r.blueprint).success).toBe(true);
    const undone = applyChangeSet(r.blueprint, r.inverse);
    expect(undone.blueprint.business.listings).toBeUndefined();
  });

  it("rejects unknown listings", () => {
    const bp = salonBlueprint() as unknown as { business: Record<string, unknown> };
    bp.business.listings = { tiktok: true };
    expect(Blueprint.safeParse(bp).success).toBe(false);
  });

  it("recognises Google review links", () => {
    expect(looksLikeGoogleReviewLink("https://g.page/r/CabcDEF/review")).toBe(true);
    expect(looksLikeGoogleReviewLink("https://search.google.com/local/writereview?placeid=abc")).toBe(true);
    expect(looksLikeGoogleReviewLink("https://www.yelp.com/biz/x")).toBe(false);
    expect(looksLikeGoogleReviewLink("not a link")).toBe(false);
  });
});
