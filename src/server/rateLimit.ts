import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tenantDb } from "@/lib/supabase/tenant";
import { visitorKey } from "./publicAi";

/**
 * Abuse limits (launch plan item 26): fixed windows counted in the database (hit_rate_limit), per
 * business and key. A database hiccup lets the request through (logged): limits protect against
 * abuse, they mustn't take the product down.
 */
export const LIMITS = {
  /** A visitor booking on one business's page. */
  bookingPerVisitor: { limit: 8, windowSeconds: 600 },
  /** All bookings on one business's page (a flood from many addresses). */
  bookingPerBusiness: { limit: 300, windowSeconds: 3600 },
  /** A visitor sending the website's contact form. */
  contactPerVisitor: { limit: 5, windowSeconds: 600 },
  contactPerBusiness: { limit: 200, windowSeconds: 3600 },
  /** Uploads for booking requirements. */
  uploadPerVisitor: { limit: 20, windowSeconds: 600 },
  /** MCP calls for one business (AI apps loop). */
  mcpPerBusiness: { limit: 600, windowSeconds: 60 },
  /** Inbound webhooks to one generated function. */
  hookPerFunction: { limit: 120, windowSeconds: 60 },
  /** Whole-business exports (heavy). */
  exportsPerBusiness: { limit: 6, windowSeconds: 3600 },
  /** Outbound messages per business per day. */
  emailsPerDay: { limit: Number(process.env.ONE_MAX_EMAILS_PER_DAY ?? 500), windowSeconds: 86400 },
  messagesPerDay: { limit: Number(process.env.ONE_MAX_MESSAGES_PER_DAY ?? 300), windowSeconds: 86400 },
} as const;

export class RateLimited extends Error {}

/** Counts one hit; true while within the limit. Pass a service-role client scoped to the business. */
export async function allow(db: SupabaseClient, businessId: string, key: string, l: { limit: number; windowSeconds: number }): Promise<boolean> {
  try {
    const { data, error } = await db.rpc("hit_rate_limit", { p_business_id: businessId, p_key: key, p_limit: l.limit, p_window_seconds: l.windowSeconds });
    if (error) throw new Error(error.message);
    return data !== false;
  } catch (e) {
    console.error("rate limit check failed (letting it through):", key, e instanceof Error ? e.message : e);
    return true;
  }
}

/** Same, but throws RateLimited with a message for the person. */
export async function enforce(db: SupabaseClient, businessId: string, key: string, l: { limit: number; windowSeconds: number }, message = "Too many tries — please wait a few minutes and try again.") {
  if (!(await allow(db, businessId, key, l))) throw new RateLimited(message);
}

/** A public page's action (signed-out visitor): per visitor (hashed address), then per business. */
export async function publicAllowed(businessId: string, what: string, perVisitor: { limit: number; windowSeconds: number }, perBusiness?: { limit: number; windowSeconds: number }): Promise<boolean> {
  const db = tenantDb(businessId, "public");
  if (!(await allow(db, businessId, `${what}:v:${await visitorKey()}`, perVisitor))) return false;
  return perBusiness ? allow(db, businessId, what, perBusiness) : true;
}
