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

/**
 * Deleting a person's account (launch plan item 36). Businesses they own must be deleted (or handed
 * over) first, so nothing is left without an owner. Their access, chats, pending approvals and API
 * tokens go; history and usage keep the bare Clerk id for attribution. `admin` work only: callers
 * are the signed-in person themselves, or Clerk's user.deleted webhook.
 */
export async function ownedBusinesses(userId: string): Promise<{ id: string; name: string }[]> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("memberships").select("business_id, businesses(name)").eq("user_id", userId).eq("role", "owner");
  if (error) throw new Error(`Could not check your businesses: ${error.message}`);
  return (data ?? []).map((m) => ({ id: m.business_id as string, name: ((m.businesses as { name?: string } | null)?.name ?? "A business") as string }));
}

export async function removeAccountData(userId: string, opts: { via: "settings" | "clerk" }): Promise<{ businesses: number; ownerless: string[] }> {
  const admin = createAdminClient();
  // Owned businesses stay with their owner row when Clerk deleted the person directly: support decides.
  const ownerless = opts.via === "clerk" ? (await ownedBusinesses(userId)).map((b) => b.id) : [];
  const { data: memberships } = await admin.from("memberships").select("business_id").eq("user_id", userId).neq("role", "owner");
  for (const table of ["owner_conversations", "agent_pending_actions", "api_tokens"]) {
    const { error } = await admin.from(table).delete().eq("user_id", userId);
    if (error) throw new Error(`Could not remove your ${table.replace(/_/g, " ")}: ${error.message}`);
  }
  const { error } = await admin.from("memberships").delete().eq("user_id", userId).neq("role", "owner");
  if (error) throw new Error(`Could not remove your access: ${error.message}`);
  await admin.from("deletion_log").insert({ kind: "account", subject_id: userId, details: { via: opts.via, businesses: memberships?.length ?? 0, ownerless } });
  return { businesses: memberships?.length ?? 0, ownerless };
}
