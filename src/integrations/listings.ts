import type { Blueprint } from "@/schema/blueprint";

/**
 * Guided (no API) marketing set-ups: the owner puts their booking link on Google, Instagram and
 * Facebook themselves, following our steps, and ticks it off. What's done is in the blueprint
 * (business.listings, business.reviewUrl).
 */

export type Listing = "google" | "instagram" | "facebook";

export interface ListingProgress {
  /** Google: the booking link is on the profile and the review link is saved. */
  google: { bookingLink: boolean; reviewLink: boolean; done: boolean };
  /** Instagram & Facebook: the link is in the bio / on the page's Book button. */
  social: { instagram: boolean; facebook: boolean; done: boolean };
}

export function listingProgress(bp: Blueprint): ListingProgress {
  const l = bp.business.listings ?? {};
  const google = { bookingLink: !!l.google, reviewLink: !!bp.business.reviewUrl };
  const social = { instagram: !!l.instagram, facebook: !!l.facebook };
  return { google: { ...google, done: google.bookingLink && google.reviewLink }, social: { ...social, done: social.instagram && social.facebook } };
}

/** The business.listings value after ticking (or unticking) one of them. */
export function withListing(bp: Blueprint, which: Listing, done: boolean): NonNullable<Blueprint["business"]["listings"]> {
  const next = { ...(bp.business.listings ?? {}) };
  if (done) next[which] = true;
  else delete next[which];
  return next;
}

/**
 * Is this a link a customer can leave a Google review at? Google's share links
 * (g.page/r/…/review), search.google.com/local/writereview?placeid=…, or a Maps link.
 */
export function looksLikeGoogleReviewLink(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    return /(^|\.)g\.page$|(^|\.)google\.[a-z.]+$|^maps\.app\.goo\.gl$|^goo\.gl$/.test(u.hostname);
  } catch {
    return false;
  }
}
