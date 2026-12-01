import "server-only";
import { alertConnectionBroken } from "./connectionAlerts";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Blueprint } from "@/schema/blueprint";
import {
  contactSource,
  listAudiences,
  mailchimpConfigured,
  MailchimpError,
  memberFor,
  unsubscribeMember,
  upsertMember,
  upsertMembers,
  withdrewConsent,
  type Account,
  type Audience,
  type AudienceMode,
  type MemberPayload,
} from "@/integrations/mailchimp";

/**
 * Mailchimp for a business: one connected account, one chosen audience. Clients are added there
 * (only those who agreed to marketing, unless the owner chose everyone) when they're saved, and
 * all at once with "Sync now". A failure never stops the owner's save: it's kept for the health badge.
 */

type Conn = { business_id: string; access_token: string; api_endpoint: string; list_id: string | null; audience_mode: AudienceMode; status: string; account_name: string | null };

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
export const mailchimpRedirectUri = (origin = appUrl()) => `${origin}/api/integrations/mailchimp/callback`;

type State = { businessId: string; userId: string; origin: string };
/** The sign-in round trip carries who is connecting which business, signed so it can't be swapped. */
export function signState(v: State): string {
  const body = Buffer.from(JSON.stringify({ ...v, at: Date.now() })).toString("base64url");
  const sig = createHmac("sha256", process.env.MAILCHIMP_CLIENT_SECRET ?? "").update(body).digest("base64url");
  return `${body}.${sig}`;
}
export function readState(state: string): State | null {
  const [body, sig] = state.split(".");
  if (!body || !sig || !process.env.MAILCHIMP_CLIENT_SECRET) return null;
  const want = createHmac("sha256", process.env.MAILCHIMP_CLIENT_SECRET).update(body).digest("base64url");
  if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as State & { at: number };
    return Date.now() - v.at < 15 * 60_000 ? { businessId: v.businessId, userId: v.userId, origin: v.origin } : null;
  } catch {
    return null;
  }
}

export async function saveConnection(admin: SupabaseClient, v: { businessId: string; userId: string; token: string; account: Account }) {
  const { data: old } = await admin.from("mailchimp_connections").select("dc, account_name").eq("business_id", v.businessId).maybeSingle();
  // Connecting the same account again keeps the chosen audience; another account starts over.
  const same = old && old.dc === v.account.dc && old.account_name === v.account.accountName;
  const row = {
    business_id: v.businessId,
    access_token: v.token,
    dc: v.account.dc,
    api_endpoint: v.account.apiEndpoint,
    account_name: v.account.accountName,
    account_email: v.account.email,
    status: "ok",
    last_error: null,
    connected_by: v.userId,
    updated_at: new Date().toISOString(),
    ...(same ? {} : { list_id: null, list_name: null, last_synced_at: null, last_sync_count: null, last_sync_error: null }),
  };
  const { error } = await admin.from("mailchimp_connections").upsert(row, { onConflict: "business_id" });
  if (error) throw new Error(`Couldn’t save the connection: ${error.message}`);
}

export async function removeConnection(admin: SupabaseClient, businessId: string) {
  await admin.from("mailchimp_connections").delete().eq("business_id", businessId);
}

export interface MailchimpStatus {
  ok: boolean;
  account: string | null;
  error: string | null;
  listId: string | null;
  listName: string | null;
  mode: AudienceMode;
  syncedAt: string | null;
  syncCount: number | null;
  syncError: string | null;
}

/** For Settings › Integrations: how the connection is doing (never the token). */
export async function getStatus(admin: SupabaseClient, businessId: string): Promise<MailchimpStatus | null> {
  const { data: c } = await admin.from("mailchimp_connections").select("status, account_name, account_email, last_error, list_id, list_name, audience_mode, last_synced_at, last_sync_count, last_sync_error").eq("business_id", businessId).maybeSingle();
  if (!c) return null;
  return {
    ok: c.status === "ok",
    account: (c.account_name as string | null) ?? (c.account_email as string | null),
    error: c.last_error as string | null,
    listId: c.list_id as string | null,
    listName: c.list_name as string | null,
    mode: c.audience_mode as AudienceMode,
    syncedAt: c.last_synced_at as string | null,
    syncCount: c.last_sync_count as number | null,
    syncError: c.last_sync_error as string | null,
  };
}

async function connection(admin: SupabaseClient, businessId: string): Promise<Conn | null> {
  if (!mailchimpConfigured()) return null;
  const { data } = await admin.from("mailchimp_connections").select("business_id, access_token, api_endpoint, list_id, audience_mode, status, account_name").eq("business_id", businessId).maybeSingle();
  return (data as Conn | null) ?? null;
}

const touch = (admin: SupabaseClient, businessId: string, patch: Record<string, unknown>) =>
  admin.from("mailchimp_connections").update({ ...patch, updated_at: new Date().toISOString() }).eq("business_id", businessId);

/** Access was removed in Mailchimp: show "Needs attention" until the owner connects again. */
async function markBroken(admin: SupabaseClient, businessId: string) {
  await touch(admin, businessId, { status: "error", last_error: "Mailchimp access was removed — connect again" });
  await alertConnectionBroken(admin, businessId, "mailchimp");
}

/** The account's audiences, for the picker. Empty when not connected or Mailchimp can't be reached. */
export async function audiences(admin: SupabaseClient, businessId: string): Promise<Audience[]> {
  const c = await connection(admin, businessId);
  if (!c || c.status !== "ok") return [];
  try {
    return await listAudiences(c.access_token, c.api_endpoint);
  } catch (e) {
    if (e instanceof MailchimpError && e.revoked) await markBroken(admin, businessId);
    return [];
  }
}

/** Picks the audience clients go to (it must be one of the account's own). */
export async function chooseAudience(admin: SupabaseClient, businessId: string, listId: string): Promise<void> {
  const list = (await audiences(admin, businessId)).find((a) => a.id === listId);
  if (!list) throw new Error("That audience isn’t in your Mailchimp account.");
  await touch(admin, businessId, { list_id: list.id, list_name: list.name, last_sync_error: null });
}

export async function setAudienceMode(admin: SupabaseClient, businessId: string, mode: AudienceMode): Promise<void> {
  await touch(admin, businessId, { audience_mode: mode });
}

/**
 * One client saved (created, changed): add them to the audience if they may get marketing,
 * unsubscribe them if they just took their "yes" back. Never throws; errors go on the connection.
 */
export async function syncContact(admin: SupabaseClient, bp: Blueprint, businessId: string, tableId: string, data: Record<string, unknown> | null, before: Record<string, unknown> | null): Promise<void> {
  const src = contactSource(bp);
  if (!src || src.table !== tableId || !data) return;
  const c = await connection(admin, businessId).catch(() => null);
  if (!c || c.status !== "ok" || !c.list_id) return;
  try {
    const m = memberFor(src, data, c.audience_mode);
    if ("member" in m) await upsertMember(c.access_token, c.api_endpoint, c.list_id, m.member);
    else if (withdrewConsent(src, before, data) && typeof data[src.email] === "string") await unsubscribeMember(c.access_token, c.api_endpoint, c.list_id, String(data[src.email]).trim());
    else return;
    await touch(admin, businessId, { last_synced_at: new Date().toISOString(), last_sync_error: null });
  } catch (e) {
    if (e instanceof MailchimpError && e.revoked) await markBroken(admin, businessId);
    else await touch(admin, businessId, { last_sync_error: e instanceof Error ? e.message.slice(0, 300) : "Couldn’t reach Mailchimp" });
    console.error("mailchimp sync", businessId, e);
  }
}

const MAX_SYNC = 5000;

/** "Sync now": every client who may get marketing, sent to the audience. */
export async function syncAll(admin: SupabaseClient, bp: Blueprint, businessId: string): Promise<{ sent: number; skipped: number; errors: string[] }> {
  const src = contactSource(bp);
  const c = await connection(admin, businessId);
  if (!src) throw new Error("There’s no clients list with email addresses to send.");
  if (!c || c.status !== "ok") throw new Error("Connect Mailchimp first.");
  if (!c.list_id) throw new Error("Choose an audience first.");
  const members: MemberPayload[] = [];
  let skipped = 0;
  for (let from = 0; from < MAX_SYNC; from += 1000) {
    const { data, error } = await admin.from("records").select("data").eq("business_id", businessId).eq("table_id", src.table).order("created_at").range(from, from + 999);
    if (error) throw new Error(`Couldn’t load clients: ${error.message}`);
    for (const r of data ?? []) {
      const m = memberFor(src, (r.data ?? {}) as Record<string, unknown>, c.audience_mode);
      if ("member" in m) members.push(m.member);
      else skipped++;
    }
    if ((data ?? []).length < 1000) break;
  }
  try {
    const r = await upsertMembers(c.access_token, c.api_endpoint, c.list_id, members);
    await touch(admin, businessId, { last_synced_at: new Date().toISOString(), last_sync_count: r.sent, last_sync_error: r.errors[0] ?? null });
    return { sent: r.sent, skipped, errors: r.errors };
  } catch (e) {
    if (e instanceof MailchimpError && e.revoked) await markBroken(admin, businessId);
    throw e;
  }
}
