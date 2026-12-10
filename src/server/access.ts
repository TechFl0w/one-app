import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getClaims } from "@/lib/auth";

export type Role = "owner" | "admin" | "staff";

/**
 * Checks, as the signed-in person, that they have one of `roles` in this business. Call it before
 * any service-role work (tenantDb) in a server action: RLS can't protect what the service role does.
 */
export async function requireRole(businessId: string, roles: readonly Role[], message = "You don’t have access to this.") {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const userId = claims?.claims.sub;
  if (!userId) throw new Error("Please sign in again.");
  const { data } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId).maybeSingle();
  if (!data || !roles.includes(data.role as Role)) throw new Error(message);
  return { supabase, userId, role: data.role as Role };
}
