import { BookingUrl, type Blueprint } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";

/**
 * Where the website's Book buttons go. A business that books on another site (Jane App,
 * Calendly…) sets business.bookingUrl, and every Book button opens it. A service or a team member
 * can have a link of its own (business.bookingUrls, by record id): their card opens that one.
 * Otherwise Tailor Waves' own booking page (`internal`), when online booking is on. Pure: the
 * public site, the editor and the previews all use it, so they always agree.
 */

type Links = { business: Pick<Blueprint["business"], "bookingUrl" | "bookingUrls"> };

/** The Book link for the whole site, or for one service or team member (their own link first). Null: no booking anywhere. */
export function bookingHref(bp: Links, o: { internal?: string | null; serviceId?: string; memberId?: string } = {}): string | null {
  const b = bp.business;
  const own = (id?: string) => (id ? b.bookingUrls?.[id] : undefined);
  return own(o.serviceId) ?? own(o.memberId) ?? b.bookingUrl ?? o.internal ?? null;
}

/** A service's or team member's own booking link (not the main one), if it has one. */
export const ownBookingUrl = (bp: Links, id: string): string | undefined => bp.business.bookingUrls?.[id];

/** An address on another site (a booking site): it opens in a new tab. */
export const isExternalHref = (href: string | null | undefined): href is string => !!href && /^https?:\/\//i.test(href);

/** Link attributes for a booking link: another site opens in a new tab, without access back to the page. */
export const newTab = (href: string | null | undefined): { target?: "_blank"; rel?: string } => (isExternalHref(href) ? { target: "_blank", rel: "noopener noreferrer" } : {});

/** The business takes bookings somewhere: in Tailor Waves, or on its own booking site. */
export const takesBookings = (bp: Links & Pick<Blueprint, "scheduling">): boolean => !!bp.scheduling || !!bp.business.bookingUrl;

/**
 * A booking link as the owner typed or pasted it ("clinic.janeapp.com", "http://…"): a clean
 * https address, `null` for an empty box (take the link away), or a plain-words error.
 */
export function cleanBookingUrl(input: unknown): { url: string | null } | { error: string } {
  let s = typeof input === "string" ? input.trim() : "";
  if (!s) return { url: null };
  if (/^http:\/\//i.test(s)) s = `https://${s.slice(7)}`;
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s.replace(/^\/+/, "")}`;
  const r = BookingUrl.safeParse(s);
  return r.success ? { url: r.data } : { error: "That doesn’t look like a web address. Paste the link to your booking page, like https://yourclinic.janeapp.com" };
}

/**
 * The change that sets a booking link, or takes it away (url null): the main one (no id), or one
 * service's or team member's (by record id). One updateBusiness, so it's undoable like any change.
 */
export function bookingLinkOp(bp: Links, id: string | null, url: string | null): Extract<Operation, { op: "updateBusiness" }> {
  if (!id) return url ? { op: "updateBusiness", business: { bookingUrl: url } } : { op: "updateBusiness", business: {}, clear: ["bookingUrl"] };
  const next = { ...(bp.business.bookingUrls ?? {}) };
  if (url) next[id] = url;
  else delete next[id];
  return Object.keys(next).length ? { op: "updateBusiness", business: { bookingUrls: next } } : { op: "updateBusiness", business: {}, clear: ["bookingUrls"] };
}
