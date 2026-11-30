import "server-only";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClaims, verifiedEmail } from "@/lib/auth";

/**
 * One-time move from Supabase Auth to Clerk: someone signing in with Clerk who belongs to no
 * business yet, but whose verified email matches an account made before the switch, gets that
 * account's businesses (and history) moved to their Clerk id. Only a verified email counts.
 * Runs at most once per request; afterwards they have memberships and it's a single cheap query.
 */
export const claimLegacyAccount = cache(async (supabase: SupabaseClient): Promise<boolean> => {
  const { data } = await getClaims();
  const userId = data?.claims.sub;
  if (!userId) return false;
  const { count } = await supabase.from("memberships").select("business_id", { count: "exact", head: true }).eq("user_id", userId);
  if (count) return false;
  const email = await verifiedEmail();
  if (!email || !process.env.SUPABASE_SECRET_KEY) return false;
  const admin = createAdminClient();
  const { data: legacy } = await admin.rpc("legacy_user_id_for_email", { p_email: email });
  if (typeof legacy !== "string" || !legacy) return false;
  const { data: moved, error } = await admin.rpc("claim_legacy_account", { p_old: legacy, p_new: userId });
  if (error) {
    console.error("claim_legacy_account failed", error.message);
    return false;
  }
  return (moved ?? 0) > 0;
});
