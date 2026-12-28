/**
 * Facebook Pages through the Tailor Waves Meta app (Facebook Login for Business, configuration
 * META_PAGE_CONFIG_ID). The owner picks their Page on Facebook's dialog; the code becomes a
 * business-integration system-user token, and from it each shared Page's own access token, which
 * reads the Page's posts and stats and signs the Page up for the webhook (Messenger messages,
 * comments). Everything goes to graph.facebook.com, like Instagram's.
 */
import { META_GRAPH, MetaError, metaAppId } from "@/integrations/metaLogin";

/** Webhook fields each connected Page is subscribed to. */
export const PAGE_WEBHOOK_FIELDS = ["messages", "messaging_postbacks", "feed"] as const;

export const pageLoginConfigured = () => !!(metaAppId() && process.env.META_APP_SECRET && process.env.META_PAGE_CONFIG_ID);

/** Facebook's dialog for the Pages configuration. The permissions live in the configuration. */
export function pageLoginUrl(v: { appId: string; configId: string; redirectUri: string; state: string }): string {
  const q = new URLSearchParams({
    client_id: v.appId,
    config_id: v.configId,
    redirect_uri: v.redirectUri,
    response_type: "code",
    override_default_response_type: "true",
    state: v.state,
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

const bearer = (token: string): RequestInit => ({ headers: { authorization: `Bearer ${token}` } });

export type SharedPage = { id: string; name: string | null; link: string | null; token: string };
type RawPage = { id: string | number; name?: string; link?: string; access_token?: string };

async function pageList(f: Fetch, token: string, first: string): Promise<RawPage[]> {
  const out: RawPage[] = [];
  let url: string | null = first;
  for (let page = 0; url && page < 5; page++) {
    const r: { data?: RawPage[]; paging?: { next?: string } } = await graph(f, url, bearer(token));
    out.push(...(r.data ?? []));
    url = r.paging?.next ?? null;
  }
  return out;
}

/**
 * The Pages the owner shared on the dialog, each with its own Page token. The system user lists
 * them at /me/accounts; if that's empty it tries /me/assigned_pages, and a Page that came without
 * a token gets one from GET /{page}?fields=access_token.
 */
export async function sharedPages(token: string, f: Fetch = fetch): Promise<SharedPage[]> {
  const fields = "id,name,link,access_token";
  let raw = await pageList(f, token, `${META_GRAPH}/me/accounts?fields=${fields}&limit=50`);
  if (!raw.length) raw = await pageList(f, token, `${META_GRAPH}/me/assigned_pages?fields=${fields}&limit=50`).catch(() => []);
  const out: SharedPage[] = [];
  for (const p of raw) {
    let pageToken = p.access_token;
    if (!pageToken) {
      const r = await graph<{ access_token?: string }>(f, `${META_GRAPH}/${encodeURIComponent(String(p.id))}?fields=access_token`, bearer(token)).catch(() => null);
      pageToken = r?.access_token;
    }
    if (pageToken) out.push({ id: String(p.id), name: p.name ?? null, link: p.link ?? null, token: pageToken });
  }
  return out;
}

/**
 * Signs the Page up for the webhook. Each call replaces the whole field list and one field the
 * token may not use fails it, so it falls back to messages only, then feed only, and says which.
 */
export async function subscribePage(pageId: string, pageToken: string, f: Fetch = fetch): Promise<{ fields: string[] }> {
  const send = async (fields: readonly string[]) => {
    const body = new URLSearchParams({ subscribed_fields: fields.join(",") });
    const r = await graph<{ success?: boolean }>(f, `${META_GRAPH}/${encodeURIComponent(pageId)}/subscribed_apps`, { method: "POST", ...bearer(pageToken), body });
    if (!r.success) throw new MetaError("Meta didn’t confirm the webhook subscription");
  };
  const tries: (readonly string[])[] = [PAGE_WEBHOOK_FIELDS, ["messages", "messaging_postbacks"], ["feed"]];
  let last: unknown;
  for (const fields of tries) {
    try {
      await send(fields);
      return { fields: [...fields] };
    } catch (e) {
      if (!(e instanceof MetaError)) throw e;
      last = e;
    }
  }
  throw last;
}

// ---------- The Page's posts and their stats ----------

export type PagePost = { id: string; message: string | null; permalink: string | null; picture: string | null; postedAt: string | null; counts: Record<string, number> };

/**
 * Post metrics (lifetime). Meta removed post_impressions* in 2025; these are the ones that replaced
 * them. One unknown metric fails the whole call, so on that error each is asked for alone.
 */
export const POST_METRICS = ["post_media_view", "post_total_media_view_unique", "post_reactions_by_type_total", "post_clicks"] as const;
/** Meta's metric names → the short names kept in facebook_posts.metrics. */
const METRIC_NAMES: Record<string, string> = { post_media_view: "views", post_total_media_view_unique: "viewers", post_reactions_by_type_total: "reactions", post_clicks: "clicks" };

type RawPost = {
  id: string;
  message?: string;
  permalink_url?: string;
  full_picture?: string;
  created_time?: string;
  shares?: { count?: number };
  comments?: { summary?: { total_count?: number } };
  reactions?: { summary?: { total_count?: number } };
};

const POST_FIELDS = "id,message,permalink_url,full_picture,created_time,shares,comments.summary(true).limit(0),reactions.summary(true).limit(0)";
/** Without comments and reactions: comment counts need pages_read_user_content, which a Page may not have granted. */
const BASIC_POST_FIELDS = "id,message,permalink_url,full_picture,created_time,shares";

export function toPagePost(p: RawPost): PagePost {
  const counts: Record<string, number> = {};
  if (typeof p.reactions?.summary?.total_count === "number") counts.reactions = p.reactions.summary.total_count;
  if (typeof p.comments?.summary?.total_count === "number") counts.comments = p.comments.summary.total_count;
  counts.shares = typeof p.shares?.count === "number" ? p.shares.count : 0;
  return { id: String(p.id), message: p.message ?? null, permalink: p.permalink_url ?? null, picture: p.full_picture ?? null, postedAt: p.created_time ?? null, counts };
}

/** The Page's latest posts, newest first, with reaction, comment and share counts. */
export async function recentPagePosts(pageId: string, pageToken: string, limit = 25, f: Fetch = fetch): Promise<PagePost[]> {
  const ask = (fields: string) => graph<{ data?: RawPost[] }>(f, `${META_GRAPH}/${encodeURIComponent(pageId)}/published_posts?fields=${encodeURIComponent(fields)}&limit=${limit}`, bearer(pageToken));
  try {
    return ((await ask(POST_FIELDS)).data ?? []).map(toPagePost);
  } catch (e) {
    // Refused over the counts: read the posts without them (insights fill most of it in).
    if (!(e instanceof MetaError && (e.code === 10 || e.code === 200 || e.code === 100))) throw e;
    return ((await ask(BASIC_POST_FIELDS)).data ?? []).map(toPagePost);
  }
}

type InsightRow = { name: string; values?: { value?: unknown }[]; total_value?: { value?: unknown } };

/** Insight rows → short name → number. A by-type value ({ like: 3, love: 1 }) becomes its total. */
export function pageInsightNumbers(rows: InsightRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    const v = row.total_value?.value ?? row.values?.[0]?.value;
    const name = METRIC_NAMES[row.name] ?? row.name;
    if (typeof v === "number" && Number.isFinite(v)) out[name] = v;
    else if (v && typeof v === "object") {
      const nums = Object.values(v as Record<string, unknown>).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
      if (nums.length) out[name] = nums.reduce((a, b) => a + b, 0);
    }
  }
  return out;
}

/** One post's stats. Metrics Meta won't give for this post are left out rather than failing the rest. */
export async function pagePostInsights(postId: string, pageToken: string, f: Fetch = fetch): Promise<Record<string, number>> {
  const ask = (metrics: readonly string[]) => graph<{ data?: InsightRow[] }>(f, `${META_GRAPH}/${encodeURIComponent(postId)}/insights?metric=${metrics.join(",")}&period=lifetime`, bearer(pageToken));
  try {
    return pageInsightNumbers((await ask(POST_METRICS)).data ?? []);
  } catch (e) {
    // 100 = invalid parameter (an unknown or unsupported metric); anything else is real.
    if (!(e instanceof MetaError && e.code === 100)) throw e;
    const out: Record<string, number> = {};
    for (const m of POST_METRICS) {
      const r = await ask([m]).catch(() => null);
      if (r) Object.assign(out, pageInsightNumbers(r.data ?? []));
    }
    return out;
  }
}
