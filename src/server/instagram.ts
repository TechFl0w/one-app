import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tenantDb } from "@/lib/supabase/tenant";
import { exchangeInstagramCode, tokenGrant, liveStories, mediaInsights, MetaError, recentMedia, sharedInstagramAccounts, storyInsightsChange, subscribeInstagram, type IgMedia, type MediaKind } from "@/integrations/metaLogin";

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
/** Which connection a sign-in round trip is for; both share one callback URL. */
export type MetaProduct = "instagram" | "facebook";

/** The sign-in round trip carries who is connecting which business, signed with the app secret. */
export function signInstagramState(v: State, p: MetaProduct = "instagram"): string {
  const body = Buffer.from(JSON.stringify({ ...v, p, at: Date.now() })).toString("base64url");
  const sig = createHmac("sha256", process.env.META_APP_SECRET ?? "").update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readInstagramState(state: string): State | null {
  const v = readMetaState(state);
  return v?.p === "instagram" ? { businessId: v.businessId, userId: v.userId, origin: v.origin } : null;
}

/** The signed state of either sign-in (Instagram or Facebook Page), with which one it was. */
export function readMetaState(state: string): (State & { p: MetaProduct }) | null {
  const [body, sig] = state.split(".");
  // No secret, no state: an HMAC with an empty key could be forged by anyone.
  if (!body || !sig || !process.env.META_APP_SECRET) return null;
  const want = createHmac("sha256", process.env.META_APP_SECRET).update(body).digest("base64url");
  if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as State & { p?: MetaProduct; at: number };
    if ((v.p !== "instagram" && v.p !== "facebook") || Date.now() - v.at > 15 * 60_000) return null;
    return { businessId: v.businessId, userId: v.userId, origin: v.origin, p: v.p };
  } catch {
    return null;
  }
}

export class NoInstagramAccount extends Error {}

/** Shown when the account's sign-in didn't grant instagram_manage_insights. */
const INSIGHTS_MISSING = "Stats aren’t allowed yet: Meta didn’t grant the insights permission. Disconnect, then connect Instagram again and allow everything.";

/** After Facebook's dialog: the shared account, its token (in Vault) and the webhook subscription. */
export async function connectInstagram(db: SupabaseClient, v: { businessId: string; userId: string; code: string; redirectUri: string }): Promise<{ account: string; others: number }> {
  const token = await exchangeInstagramCode(v.code, v.redirectUri);
  // Which permissions Meta actually granted (names only), so a missing one can be told apart.
  const grant = await tokenGrant(token).catch(() => null);
  const accounts = await sharedInstagramAccounts(token);
  const acc = accounts[0];
  if (!acc) throw new NoInstagramAccount("No Instagram account was shared");
  const now = new Date().toISOString();
  const { data: old } = await db.from("social_connections").select("id, account_id").eq("business_id", v.businessId).eq("platform", "instagram").maybeSingle();
  if (old && old.account_id !== acc.id) await db.from("social_connections").delete().eq("id", old.id);
  // Without the subscription nothing arrives, so a failure here is kept on the connection.
  let problem: string | null = null;
  try {
    const sub = await subscribeInstagram(acc.id, token);
    if (!sub.insights) problem = INSIGHTS_MISSING;
  } catch (e) {
    problem = e instanceof MetaError ? e.message.slice(0, 300) : "Couldn’t sign the account up for messages";
  }
  const row = {
    business_id: v.businessId,
    platform: "instagram",
    account_id: acc.id,
    account_name: acc.name ?? acc.username,
    account_handle: acc.username ? `@${acc.username}` : null,
    details: { shared: accounts.length, ...(grant ? { token_type: grant.type, scopes: grant.scopes } : {}) },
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

export type InstagramStatus = { name: string | null; handle: string | null; ok: boolean; problem: string | null; connectedAt: string; statsAt: string | null };

export async function instagramStatus(db: SupabaseClient, businessId: string): Promise<InstagramStatus | null> {
  const { data } = await db.from("social_connections").select("account_name, account_handle, status, last_error, last_sync_error, updated_at, stats_synced_at").eq("business_id", businessId).eq("platform", "instagram").maybeSingle();
  if (!data) return null;
  return { name: data.account_name, handle: data.account_handle, ok: data.status === "ok", problem: data.last_error ?? data.last_sync_error, connectedAt: data.updated_at, statsAt: data.stats_synced_at };
}

// ---------- Stats: posts, Reels and stories ----------

/** Stats are read this often per account; a story lives 24 hours, so it gets a few reads before it ends. */
const STATS_EVERY_MS = 60 * 60_000;
/** Posts older than this keep their last numbers. */
const POST_STATS_DAYS = 30;

type Conn = { id: string; business_id: string; account_id: string; details?: { scopes?: string[] } | null };

async function instagramConnection(db: SupabaseClient, businessId: string): Promise<Conn | null> {
  const { data } = await db.from("social_connections").select("id, business_id, account_id, details").eq("business_id", businessId).eq("platform", "instagram").eq("status", "ok").maybeSingle();
  return (data as Conn | null) ?? null;
}

async function tokenFor(db: SupabaseClient, c: Conn): Promise<string> {
  const { data, error } = await db.rpc("social_token", { p_business_id: c.business_id, p_connection: c.id });
  if (error || !data) throw new Error("The Instagram access is missing — connect again");
  return data as string;
}

/** Meta's answer when the account didn't grant instagram_manage_insights (connected before stats were added). */
const noInsightsPermission = (e: unknown) => e instanceof MetaError && (e.code === 10 || e.code === 200 || /permission/i.test(e.message));

function mediaRow(c: Conn, m: IgMedia) {
  return { business_id: c.business_id, connection_id: c.id, media_id: m.id, kind: m.kind, media_type: m.mediaType, caption: m.caption?.slice(0, 2000) ?? null, permalink: m.permalink, thumbnail_url: m.thumbnail, posted_at: m.postedAt, updated_at: new Date().toISOString() };
}

/** Copies the latest posts and live stories and reads their stats. Returns the problem, if any. */
export async function syncInstagram(db: SupabaseClient, businessId: string, now = Date.now()): Promise<{ media: number; error: string | null }> {
  const c = await instagramConnection(db, businessId);
  if (!c) return { media: 0, error: "Instagram isn’t connected" };
  let problem: string | null = null;
  let count = 0;
  try {
    const token = await tokenFor(db, c);
    // Accounts connected before the permission names were kept: read them once (names only).
    if (!c.details?.scopes) {
      const grant = await tokenGrant(token).catch(() => null);
      if (grant) await db.from("social_connections").update({ details: { ...(c.details ?? {}), token_type: grant.type, scopes: grant.scopes } }).eq("id", c.id);
    }
    const [posts, stories] = await Promise.all([recentMedia(c.account_id, token), liveStories(c.account_id, token)]);
    const all = [...stories, ...posts];
    if (all.length) {
      const { error } = await db.from("instagram_media").upsert(all.map((m) => mediaRow(c, m)), { onConflict: "connection_id,media_id" });
      if (error) throw new Error(`Couldn’t save the posts: ${error.message}`);
    }
    const fresh = all.filter((m) => m.kind === "story" || !m.postedAt || now - Date.parse(m.postedAt) < POST_STATS_DAYS * 86_400_000);
    for (const m of fresh) {
      try {
        const metrics = await mediaInsights(m.id, m.kind as MediaKind, token);
        await db.from("instagram_media").update({ metrics, metrics_at: new Date(now).toISOString() }).eq("connection_id", c.id).eq("media_id", m.id);
        count++;
      } catch (e) {
        if (noInsightsPermission(e)) {
          problem = INSIGHTS_MISSING;
          break;
        }
        // One media can fail (e.g. a story that just ended); the rest still count.
        problem = e instanceof Error ? e.message.slice(0, 300) : "Couldn’t read some stats";
      }
    }
    // Stories that left the live list have ended: their last numbers are final.
    const liveIds = new Set(stories.map((s) => s.id));
    const { data: open } = await db.from("instagram_media").select("media_id, posted_at").eq("connection_id", c.id).eq("kind", "story").eq("final", false);
    const ended = (open ?? []).filter((r) => !liveIds.has(r.media_id as string)).map((r) => r.media_id as string);
    if (ended.length) await db.from("instagram_media").update({ final: true }).eq("connection_id", c.id).in("media_id", ended);
  } catch (e) {
    problem = noInsightsPermission(e) ? INSIGHTS_MISSING : e instanceof Error ? e.message.slice(0, 300) : "Instagram sync failed";
  }
  await db.from("social_connections").update({ stats_synced_at: new Date(now).toISOString(), last_sync_error: problem }).eq("id", c.id);
  return { media: count, error: problem };
}

/** The 5-minute job: every connected Instagram account whose stats are over an hour old. */
export async function instagramTick(admin: SupabaseClient, deadline: number): Promise<{ accounts: number; errors: number }> {
  const before = new Date(Date.now() - STATS_EVERY_MS).toISOString();
  const { data } = await admin.from("social_connections").select("business_id").eq("platform", "instagram").eq("status", "ok").or(`stats_synced_at.is.null,stats_synced_at.lt.${before}`).order("stats_synced_at", { ascending: true, nullsFirst: true }).limit(100);
  let accounts = 0;
  let errors = 0;
  for (const row of data ?? []) {
    if (Date.now() > deadline) break;
    const r = await syncInstagram(tenantDb(row.business_id as string), row.business_id as string).catch((e) => ({ media: 0, error: String(e) }));
    accounts++;
    if (r.error) errors++;
  }
  return { accounts, errors };
}

/**
 * story_insights webhook entries (Meta sends them when a story ends): keep the numbers as final.
 * `admin` only finds which business the account belongs to; the write goes through tenantDb.
 */
export async function applyStoryInsights(admin: SupabaseClient, entries: { account_id: string; payload: unknown }[]): Promise<number> {
  let n = 0;
  for (const e of entries) {
    const changes = (e.payload as { changes?: { field?: string; value?: unknown }[] }).changes ?? [];
    const stories = changes.filter((ch) => ch.field === "story_insights").map((ch) => storyInsightsChange(ch.value)).filter((x): x is NonNullable<typeof x> => !!x);
    if (!stories.length) continue;
    const { data: conn } = await admin.from("social_connections").select("id, business_id").eq("platform", "instagram").eq("account_id", e.account_id).maybeSingle();
    if (!conn) continue;
    const db = tenantDb(conn.business_id as string);
    for (const s of stories) {
      const { data: old } = await db.from("instagram_media").select("metrics").eq("connection_id", conn.id).eq("media_id", s.mediaId).maybeSingle();
      const metrics = { ...((old?.metrics as Record<string, number> | undefined) ?? {}), ...s.metrics };
      const now = new Date().toISOString();
      const { error } = await db.from("instagram_media").upsert({ business_id: conn.business_id, connection_id: conn.id, media_id: s.mediaId, kind: "story", metrics, metrics_at: now, final: true, updated_at: now }, { onConflict: "connection_id,media_id" });
      if (!error) n++;
    }
  }
  return n;
}

export type InstagramMediaRow = { mediaId: string; kind: MediaKind; caption: string | null; permalink: string | null; thumbnail: string | null; postedAt: string | null; metrics: Record<string, number>; metricsAt: string | null; final: boolean };

export async function listInstagramMedia(db: SupabaseClient, businessId: string, kind: "story" | "posts", limit = 30): Promise<InstagramMediaRow[]> {
  let q = db.from("instagram_media").select("media_id, kind, caption, permalink, thumbnail_url, posted_at, metrics, metrics_at, final").eq("business_id", businessId);
  q = kind === "story" ? q.eq("kind", "story") : q.in("kind", ["post", "reel"]);
  const { data } = await q.order("posted_at", { ascending: false, nullsFirst: false }).limit(limit);
  return (data ?? []).map((r) => ({ mediaId: r.media_id, kind: r.kind, caption: r.caption, permalink: r.permalink, thumbnail: r.thumbnail_url, postedAt: r.posted_at, metrics: (r.metrics ?? {}) as Record<string, number>, metricsAt: r.metrics_at, final: r.final }));
}
