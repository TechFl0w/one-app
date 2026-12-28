import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { exchangeInstagramCode, MetaError, sharedInstagramAccounts, subscribeInstagram } from "@/integrations/metaLogin";

/**
 * Instagram for a business (one professional account), through the Tailor Waves Meta app:
 * connect with Facebook's sign-in dialog, keep the system-user token in Vault, and sign the
 * account up for the Meta webhook so its messages and comments reach /api/webhooks/meta.
 * Every call goes through tenantDb(businessId).
 */

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
/** Must match a redirect URL saved in the Meta app's Instagram configuration exactly. */
export const instagramRedirectUri = (origin = appUrl()) => `${origin}/api/integrations/meta/callback`;

type State = { businessId: string; userId: string; origin: string };

/** The sign-in round trip carries who is connecting which business, signed with the app secret. */
export function signInstagramState(v: State): string {
  const body = Buffer.from(JSON.stringify({ ...v, p: "instagram", at: Date.now() })).toString("base64url");
  const sig = createHmac("sha256", process.env.META_APP_SECRET ?? "").update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readInstagramState(state: string): State | null {
  const [body, sig] = state.split(".");
  // No secret, no state: an HMAC with an empty key could be forged by anyone.
  if (!body || !sig || !process.env.META_APP_SECRET) return null;
  const want = createHmac("sha256", process.env.META_APP_SECRET).update(body).digest("base64url");
  if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as State & { p?: string; at: number };
    if (v.p !== "instagram" || Date.now() - v.at > 15 * 60_000) return null;
    return { businessId: v.businessId, userId: v.userId, origin: v.origin };
  } catch {
    return null;
  }
}

export class NoInstagramAccount extends Error {}

/** After Facebook's dialog: the shared account, its token (in Vault) and the webhook subscription. */
export async function connectInstagram(db: SupabaseClient, v: { businessId: string; userId: string; code: string; redirectUri: string }): Promise<{ account: string; others: number }> {
  const token = await exchangeInstagramCode(v.code, v.redirectUri);
  const accounts = await sharedInstagramAccounts(token);
  const acc = accounts[0];
  if (!acc) throw new NoInstagramAccount("No Instagram account was shared");
  const now = new Date().toISOString();
  const { data: old } = await db.from("social_connections").select("id, account_id").eq("business_id", v.businessId).eq("platform", "instagram").maybeSingle();
  if (old && old.account_id !== acc.id) await db.from("social_connections").delete().eq("id", old.id);
  // Without the subscription nothing arrives, so a failure here is kept on the connection.
  let problem: string | null = null;
  try {
    await subscribeInstagram(acc.id, token);
  } catch (e) {
    problem = e instanceof MetaError ? e.message.slice(0, 300) : "Couldn’t sign the account up for messages";
  }
  const row = {
    business_id: v.businessId,
    platform: "instagram",
    account_id: acc.id,
    account_name: acc.name ?? acc.username,
    account_handle: acc.username ? `@${acc.username}` : null,
    details: { shared: accounts.length },
    access_token: null,
    expires_at: null,
    status: "ok",
    last_error: null,
    last_sync_error: problem,
    connected_by: v.userId,
    updated_at: now,
  };
  const { data, error } = await db.from("social_connections").upsert(row, { onConflict: "business_id,platform" }).select("id").single();
  if (error || !data) throw new Error(`Couldn’t save the connection: ${error?.message ?? "no row"}`);
  const { error: e2 } = await db.rpc("set_social_token", { p_business_id: v.businessId, p_connection: data.id, p_token: token });
  if (e2) throw new Error(`Couldn’t keep the Instagram access safely: ${e2.message}`);
  return { account: row.account_handle ?? row.account_name ?? acc.id, others: accounts.length - 1 };
}

/** Removes the account from the app. Nothing changes on Instagram. */
export async function disconnectInstagram(db: SupabaseClient, businessId: string) {
  await db.from("social_connections").delete().eq("business_id", businessId).eq("platform", "instagram");
}

export type InstagramStatus = { name: string | null; handle: string | null; ok: boolean; problem: string | null; connectedAt: string };

export async function instagramStatus(db: SupabaseClient, businessId: string): Promise<InstagramStatus | null> {
  const { data } = await db.from("social_connections").select("account_name, account_handle, status, last_error, last_sync_error, updated_at").eq("business_id", businessId).eq("platform", "instagram").maybeSingle();
  if (!data) return null;
  return { name: data.account_name, handle: data.account_handle, ok: data.status === "ok", problem: data.last_error ?? data.last_sync_error, connectedAt: data.updated_at };
}
