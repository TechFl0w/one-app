/**
 * Instagram API with Unified Login (Tailor Waves Meta app). The owner signs in on Facebook's
 * dialog with our saved Facebook Login for Business configuration (META_IG_CONFIG_ID); we get a
 * code, swap it for a business-integration system-user token (doesn't expire) and read which
 * Instagram professional accounts they shared. All calls go to graph.facebook.com.
 */

export const META_GRAPH = "https://graph.facebook.com/v26.0";

/** Webhook fields each connected Instagram account is subscribed to. */
export const INSTAGRAM_WEBHOOK_FIELDS = ["messages", "messaging_postbacks", "comments", "story_insights"] as const;

export class MetaError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message);
  }
}

export const metaAppId = () => process.env.NEXT_PUBLIC_META_APP_ID ?? "";
export const instagramLoginConfigured = () => !!(metaAppId() && process.env.META_APP_SECRET && process.env.META_IG_CONFIG_ID);

/** Facebook's sign-in dialog for our configuration. No scope: the permissions live in the configuration. */
export function instagramLoginUrl(v: { appId: string; configId: string; redirectUri: string; state: string }): string {
  const q = new URLSearchParams({
    client_id: v.appId,
    config_id: v.configId,
    redirect_uri: v.redirectUri,
    response_type: "code",
    override_default_response_type: "true",
    state: v.state,
    // Without it, someone already signed in to Facebook in that browser isn't offered "Log in with
    // Instagram", which is how a professional account with no Facebook connects (Meta's Unified Login docs).
    prompt: "login",
  });
  return `https://www.facebook.com/dialog/oauth?${q}`;
}

type Fetch = typeof fetch;

async function graph<T>(f: Fetch, url: string, init?: RequestInit): Promise<T> {
  const res = await f(url, init);
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } } & T;
  if (!res.ok || body.error) throw new MetaError(body.error?.message ?? `Meta answered ${res.status}`, body.error?.code);
  return body;
}

/** Swaps the dialog's code for the token, with our app id and secret (server side only). */
export async function exchangeInstagramCode(code: string, redirectUri: string, f: Fetch = fetch): Promise<string> {
  const q = new URLSearchParams({ client_id: metaAppId(), client_secret: process.env.META_APP_SECRET ?? "", redirect_uri: redirectUri, code });
  const t = await graph<{ access_token?: string }>(f, `${META_GRAPH}/oauth/access_token?${q}`);
  if (!t.access_token) throw new MetaError("Meta gave no access token");
  return t.access_token;
}

/**
 * What Meta granted a token: its type and permission names (debug_token, read with the app's own
 * id|secret on the server). Only the names are kept, never the token.
 */
export async function tokenGrant(token: string, f: Fetch = fetch): Promise<{ type: string | null; scopes: string[] }> {
  const app = `${metaAppId()}|${process.env.META_APP_SECRET ?? ""}`;
  const q = new URLSearchParams({ input_token: token, access_token: app });
  const r = await graph<{ data?: { type?: string; scopes?: string[] } }>(f, `${META_GRAPH}/debug_token?${q}`);
  return { type: r.data?.type ?? null, scopes: [...(r.data?.scopes ?? [])].sort() };
}

export type InstagramAccount = { id: string; username: string | null; name: string | null };

/** The Instagram accounts the owner shared in the dialog (not /me: that's the system user). */
export async function sharedInstagramAccounts(token: string, f: Fetch = fetch): Promise<InstagramAccount[]> {
  const out: InstagramAccount[] = [];
  let url: string | null = `${META_GRAPH}/me/assigned_instagram_accounts?fields=id,username,name&limit=50`;
  for (let page = 0; url && page < 5; page++) {
    const r: { data?: { id: string; username?: string; name?: string }[]; paging?: { next?: string } } = await graph(f, url, { headers: { authorization: `Bearer ${token}` } });
    for (const a of r.data ?? []) out.push({ id: String(a.id), username: a.username ?? null, name: a.name ?? null });
    url = r.paging?.next ?? null;
  }
  return out;
}

/** Webhook fields that need instagram_manage_insights; the rest work without it. */
const INSIGHTS_FIELDS = new Set<string>(["story_insights"]);

/**
 * Signs the account up for our webhook (messages and comments arrive at /api/webhooks/meta).
 * Each call replaces the account's whole field list, and one field the token may not use fails it,
 * so when the insights permission is missing it signs up for the other fields and says so.
 */
export async function subscribeInstagram(accountId: string, token: string, f: Fetch = fetch): Promise<{ insights: boolean }> {
  const send = async (fields: readonly string[]) => {
    const body = new URLSearchParams({ subscribed_fields: fields.join(",") });
    const r = await graph<{ success?: boolean }>(f, `${META_GRAPH}/${encodeURIComponent(accountId)}/subscribed_apps`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body });
    if (!r.success) throw new MetaError("Meta didn’t confirm the webhook subscription");
  };
  try {
    await send(INSTAGRAM_WEBHOOK_FIELDS);
    return { insights: true };
  } catch (e) {
    if (!(e instanceof MetaError && /insights/i.test(e.message))) throw e;
    await send(INSTAGRAM_WEBHOOK_FIELDS.filter((x) => !INSIGHTS_FIELDS.has(x)));
    return { insights: false };
  }
}

// ---------- Posts, Reels and stories, with their stats (instagram_manage_insights) ----------

export type MediaKind = "post" | "reel" | "story";
export type IgMedia = { id: string; kind: MediaKind; mediaType: string | null; caption: string | null; permalink: string | null; thumbnail: string | null; postedAt: string | null };

/** Metrics asked for each kind. One unknown metric fails the whole call, so only ones Meta lists for that kind. */
export const MEDIA_METRICS: Record<MediaKind, string[]> = {
  post: ["views", "reach", "likes", "comments", "saved", "shares", "total_interactions"],
  reel: ["views", "reach", "likes", "comments", "saved", "shares", "total_interactions", "ig_reels_avg_watch_time"],
  story: ["views", "reach", "replies", "shares", "follows", "profile_visits", "total_interactions"],
};

type RawMedia = { id: string; media_type?: string; media_product_type?: string; caption?: string; permalink?: string; thumbnail_url?: string; media_url?: string; timestamp?: string };
const MEDIA_FIELDS = "id,media_type,media_product_type,caption,permalink,thumbnail_url,media_url,timestamp";

export function mediaKind(m: { media_type?: string; media_product_type?: string }): MediaKind {
  if (m.media_product_type === "STORY") return "story";
  if (m.media_product_type === "REELS") return "reel";
  return "post";
}

const toMedia = (m: RawMedia, kind = mediaKind(m)): IgMedia => ({
  id: String(m.id),
  kind,
  mediaType: m.media_type ?? null,
  caption: m.caption ?? null,
  permalink: m.permalink ?? null,
  // Videos have a thumbnail; photos only their own address.
  thumbnail: m.thumbnail_url ?? (m.media_type === "VIDEO" ? null : m.media_url ?? null),
  postedAt: m.timestamp ?? null,
});

/** The account's latest posts and Reels (newest first). */
export async function recentMedia(accountId: string, token: string, limit = 25, f: Fetch = fetch): Promise<IgMedia[]> {
  const r = await graph<{ data?: RawMedia[] }>(f, `${META_GRAPH}/${encodeURIComponent(accountId)}/media?fields=${MEDIA_FIELDS}&limit=${limit}`, { headers: { authorization: `Bearer ${token}` } });
  return (r.data ?? []).map((m) => toMedia(m));
}

/** Stories that are live now (the last 24 hours). */
export async function liveStories(accountId: string, token: string, f: Fetch = fetch): Promise<IgMedia[]> {
  const r = await graph<{ data?: RawMedia[] }>(f, `${META_GRAPH}/${encodeURIComponent(accountId)}/stories?fields=${MEDIA_FIELDS}`, { headers: { authorization: `Bearer ${token}` } });
  return (r.data ?? []).map((m) => toMedia(m, "story"));
}

type InsightRow = { name: string; values?: { value?: unknown }[]; total_value?: { value?: unknown } };

/** Reads one media's stats as metric → number. */
export async function mediaInsights(mediaId: string, kind: MediaKind, token: string, f: Fetch = fetch): Promise<Record<string, number>> {
  const r = await graph<{ data?: InsightRow[] }>(f, `${META_GRAPH}/${encodeURIComponent(mediaId)}/insights?metric=${MEDIA_METRICS[kind].join(",")}`, { headers: { authorization: `Bearer ${token}` } });
  return insightNumbers(r.data ?? []);
}

export function insightNumbers(rows: InsightRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    const v = row.total_value?.value ?? row.values?.[0]?.value;
    if (typeof v === "number" && Number.isFinite(v)) out[row.name] = v;
  }
  return out;
}

/**
 * A story_insights webhook change: { media_id, reach, replies, … } → the media id and its numbers.
 * Anything that isn't a number (or the id) is dropped.
 */
export function storyInsightsChange(value: unknown): { mediaId: string; metrics: Record<string, number> } | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const id = v.media_id;
  if (typeof id !== "string" && typeof id !== "number") return null;
  const metrics: Record<string, number> = {};
  for (const [k, n] of Object.entries(v)) if (k !== "media_id" && typeof n === "number" && Number.isFinite(n)) metrics[k] = n;
  return { mediaId: String(id), metrics };
}
