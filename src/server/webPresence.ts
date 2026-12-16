import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Blueprint } from "@/schema/blueprint";
import { bookingPageUrl } from "./bookingPage";
import { siteUrlsFor } from "./siteDomain";
import type { StripeProfile } from "./payments";

/**
 * The address a business can give Stripe (and anyone else) as its website: the live website, else
 * the live booking page, else none. Stripe checks the page is reachable, so a hidden site doesn't count.
 */
export async function webPresence(db: SupabaseClient, bp: Blueprint, businessId: string): Promise<{ url: string | null; kind: "website" | "booking" | null }> {
  if (bp.site?.enabled) {
    const urls = await siteUrlsFor(db, businessId).catch(() => null);
    if (urls?.home) return { url: urls.home, kind: "website" };
  }
  if (bp.scheduling) {
    const { data } = await db.from("booking_pages").select("slug, enabled").eq("business_id", businessId).maybeSingle();
    if (data?.enabled) return { url: bookingPageUrl(data.slug as string), kind: "booking" };
  }
  return { url: null, kind: null };
}

/**
 * What the business sells and how it charges, in Stripe's words ("the type of products being sold and
 * how the business charges its customers"): Stripe takes this in place of a website.
 */
export function productDescription(bp: Blueprint): string {
  const kind = bp.business.type.replace(/_/g, " ");
  const what = bp.scheduling ? "appointments and services" : bp.documents?.some((d) => d.kind === "invoice") ? "services billed by invoice" : "products and services";
  const how = [bp.scheduling ? "deposits when clients book online" : null, bp.documents?.some((d) => d.kind === "invoice") ? "invoices paid by card from a link" : null, "payment links"].filter(Boolean).join(", ");
  return `${bp.business.name} (${kind}) sells ${what}. Clients pay by card through ${how}, and in person.`;
}

/** Everything Stripe's form would otherwise ask the owner to type about the business itself. */
export async function stripeProfile(db: SupabaseClient, bp: Blueprint, businessId: string): Promise<StripeProfile> {
  const { url } = await webPresence(db, bp, businessId);
  // Stripe only accepts public https addresses; a local test server's never goes.
  const usable = url && /^https:\/\/[^/]+\.[^/]+/.test(url) ? url : null;
  return { name: bp.business.name, ...(usable ? { url: usable } : { productDescription: productDescription(bp) }) };
}
