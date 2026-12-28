import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tenantDb } from "@/lib/supabase/tenant";
import { exchangeInstagramCode, MetaError, tokenGrant } from "@/integrations/metaLogin";
import { pagePostInsights, recentPagePosts, sharedPages, subscribePage, type PagePost } from "@/integrations/metaPages";

/**
 * A business's Facebook Page, through the Tailor Waves Meta app: connect with Facebook's dialog
 * (configuration META_PAGE_CONFIG_ID), keep the Page's own token in Vault, sign the Page up for the
 * Meta webhook (Messenger messages and comments reach /api/webhooks/meta) and read its posts' stats.
 * Every call goes through tenantDb(businessId). Same callback URL and state as Instagram.
 */

export class NoFacebookPage extends Error {}

/** After Facebook's dialog: the shared Page, its token (in Vault) and the webhook subscription. */
export async function connectFacebookPage(db: SupabaseClient, v: { businessId: string; userId: string; code: string; redirectUri: string }): Promise<{ page: string; others: number }> {
  // The code swap is the same for every Facebook Login for Business configuration.
  const token = await exchangeInstagramCode(v.code, v.redirectUri);
  const grant = await tokenGrant(token).catch(() => null);
  const pages = await sharedPages(token);
  const p = pages[0];
  if (!p) throw new NoFacebookPage("No Facebook Page was shared");
  const now = new Date().toISOString();
  const { data: old } = await db.from("social_connections").select("id, account_id").eq("business_id", v.businessId).eq("platform", "facebook").maybeSingle();
  if (old && old.account_id !== p.id) await db.from("social_connections").delete().eq("id", old.id);
  // Messenger in the inbox isn't built yet, so a refused webhook sign-up (no pages_manage_metadata or
  // pages_messaging approved) is kept in details for later, not shown as a problem on the card.
  let fields: string[] = [];
  let webhookError: string | null = null;
  try {
    fields = (await subscribePage(p.id, p.token)).fields;
  } catch (e) {
    webhookError = e instanceof MetaError ? e.message.slice(0, 300) : "Couldn’t sign the Page up for messages";
  }
  const row = {
    business_id: v.businessId,
    platform: "facebook",
    account_id: p.id,
    account_name: p.name,
    account_handle: null,
    details: { shared: pages.length, link: p.link, webhook_fields: fields, ...(webhookError ? { webhook_error: webhookError } : {}), ...(grant ? { token_type: grant.type, scopes: grant.scopes } : {}) },
    access_token: null,
    expires_at: null,
    status: "ok",
    last_error: null,
    last_sync_error: null,
    connected_by: v.userId,
    updated_at: now,
  };
  const { data, error } = await db.from("social_connections").upsert(row, { onConflict: "business_id,platform" }).select("id").single();
  if (error || !data) throw new Error(`Couldn’t save the connection: ${error?.message ?? "no row"}`);
  const { error: e2 } = await db.rpc("set_social_token", { p_business_id: v.businessId, p_connection: data.id, p_token: p.token });
  if (e2) throw new Error(`Couldn’t keep the Page access safely: ${e2.message}`);
  return { page: p.name ?? p.id, others: pages.length - 1 };
}

/** Removes the Page from the app. Nothing changes on Facebook. */
export async function disconnectFacebookPage(db: SupabaseClient, businessId: string) {
  await db.from("social_connections").delete().eq("business_id", businessId).eq("platform", "facebook");
}

export type FacebookPageStatus = { name: string | null; link: string | null; ok: boolean; problem: string | null; connectedAt: string; statsAt: string | null };

export async function facebookPageStatus(db: SupabaseClient, businessId: string): Promise<FacebookPageStatus | null> {
  const { data } = await db.from("social_connections").select("account_name, details, status, last_error, last_sync_error, updated_at, stats_synced_at").eq("business_id", businessId).eq("platform", "facebook").maybeSingle();
  if (!data) return null;
  const link = (data.details as { link?: string } | null)?.link ?? null;
  return { name: data.account_name, link, ok: data.status === "ok", problem: data.last_error ?? data.last_sync_error, connectedAt: data.updated_at, statsAt: data.stats_synced_at };
}

// ---------- Stats ----------

const STATS_EVERY_MS = 60 * 60_000;
/** Posts older than this keep their last numbers. */
const POST_STATS_DAYS = 30;

type Conn = { id: string; business_id: string; account_id: string };

async function pageConnection(db: SupabaseClient, businessId: string): Promise<Conn | null> {
  const { data } = await db.from("social_connections").select("id, business_id, account_id").eq("business_id", businessId).eq("platform", "facebook").eq("status", "ok").maybeSingle();
  return (data as Conn | null) ?? null;
}

async function tokenFor(db: SupabaseClient, c: Conn): Promise<string> {
  const { data, error } = await db.rpc("social_token", { p_business_id: c.business_id, p_connection: c.id });
  if (error || !data) throw new Error("The Page access is missing — connect again");
  return data as string;
}

/** Meta's answer when a permission wasn't granted (read_insights or pages_read_engagement). */
const noPermission = (e: unknown) => e instanceof MetaError && (e.code === 10 || e.code === 200 || /permission/i.test(e.message));
const STATS_MISSING = "Views and clicks aren’t allowed yet: Meta didn’t grant the Page insights permission (read_insights). Disconnect, then connect the Page again and allow everything.";
/** A permission refusal, with Meta's own words so the missing permission can be seen. */
const refused = (e: unknown, what: string) => `${what} Meta said: ${e instanceof Error ? e.message.slice(0, 200) : "no reason given"}`;

function postRow(c: Conn, p: PagePost) {
  return { business_id: c.business_id, connection_id: c.id, post_id: p.id, message: p.message?.slice(0, 2000) ?? null, permalink: p.permalink, picture_url: p.picture, posted_at: p.postedAt, updated_at: new Date().toISOString() };
}

/** Copies the Page's latest posts and reads their stats. Returns the problem, if any. */
export async function syncFacebookPage(db: SupabaseClient, businessId: string, now = Date.now()): Promise<{ posts: number; error: string | null }> {
  const c = await pageConnection(db, businessId);
  if (!c) return { posts: 0, error: "No Facebook Page is connected" };
  let problem: string | null = null;
  let count = 0;
  try {
    const token = await tokenFor(db, c);
    const posts = await recentPagePosts(c.account_id, token);
    if (posts.length) {
      const { error } = await db.from("facebook_posts").upsert(posts.map((p) => postRow(c, p)), { onConflict: "connection_id,post_id" });
      if (error) throw new Error(`Couldn’t save the posts: ${error.message}`);
    }
    const fresh = posts.filter((p) => !p.postedAt || now - Date.parse(p.postedAt) < POST_STATS_DAYS * 86_400_000);
    for (const p of posts) {
      let metrics: Record<string, number> = { ...p.counts };
      if (fresh.includes(p) && problem !== STATS_MISSING) {
        try {
          // Insights' reaction total wins over the field count when both are there.
          metrics = { ...metrics, ...(await pagePostInsights(p.id, token)) };
        } catch (e) {
          problem = noPermission(e) ? STATS_MISSING : e instanceof Error ? e.message.slice(0, 300) : "Couldn’t read some stats";
        }
      }
      await db.from("facebook_posts").update({ metrics, metrics_at: new Date(now).toISOString() }).eq("connection_id", c.id).eq("post_id", p.id);
      count++;
    }
  } catch (e) {
    problem = noPermission(e) ? refused(e, "Tailor Waves couldn’t read the Page’s posts.") : e instanceof Error ? e.message.slice(0, 300) : "Facebook sync failed";
  }
  await db.from("social_connections").update({ stats_synced_at: new Date(now).toISOString(), last_sync_error: problem }).eq("id", c.id);
  return { posts: count, error: problem };
}

/** The 5-minute job: every connected Page whose stats are over an hour old. */
export async function facebookTick(admin: SupabaseClient, deadline: number): Promise<{ pages: number; errors: number }> {
  const before = new Date(Date.now() - STATS_EVERY_MS).toISOString();
  const { data } = await admin.from("social_connections").select("business_id").eq("platform", "facebook").eq("status", "ok").or(`stats_synced_at.is.null,stats_synced_at.lt.${before}`).order("stats_synced_at", { ascending: true, nullsFirst: true }).limit(100);
  let pages = 0;
  let errors = 0;
  for (const row of data ?? []) {
    if (Date.now() > deadline) break;
    const r = await syncFacebookPage(tenantDb(row.business_id as string), row.business_id as string).catch((e) => ({ posts: 0, error: String(e) }));
    pages++;
    if (r.error) errors++;
  }
  return { pages, errors };
}

export type FacebookPostRow = { postId: string; message: string | null; permalink: string | null; picture: string | null; postedAt: string | null; metrics: Record<string, number>; metricsAt: string | null };

export async function listFacebookPosts(db: SupabaseClient, businessId: string, limit = 30): Promise<FacebookPostRow[]> {
  const { data } = await db.from("facebook_posts").select("post_id, message, permalink, picture_url, posted_at, metrics, metrics_at").eq("business_id", businessId).order("posted_at", { ascending: false, nullsFirst: false }).limit(limit);
  return (data ?? []).map((r) => ({ postId: r.post_id, message: r.message, permalink: r.permalink, picture: r.picture_url, postedAt: r.posted_at, metrics: (r.metrics ?? {}) as Record<string, number>, metricsAt: r.metrics_at }));
}
