import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FILES_BUCKET, isBusinessFilePath } from "@/lib/files";
import { bookingPageUrl } from "./bookingPage";
import {
  postProblems,
  provider as providerDef,
  SocialError,
  type AccountRef,
  type AccountStats,
  type CheckResult,
  type FoundAccount,
  type PostMedia,
  type SocialProvider,
} from "@/integrations/social";

/**
 * Connected social accounts for a business: saving sign-ins, keeping tokens fresh, posting
 * (now or scheduled; videos finish in the background) and daily stats. Tokens never leave the
 * server — the app reads accounts through `listAccounts`, which leaves them out.
 */

type Row = {
  id: string;
  business_id: string;
  provider: SocialProvider;
  external_id: string;
  name: string;
  handle: string | null;
  picture_url: string | null;
  url: string | null;
  access_token: string;
  refresh_token: string | null;
  expires_at: string | null;
  refresh_expires_at: string | null;
  meta: Record<string, unknown>;
  status: "ok" | "error";
  last_error: string | null;
};

export interface SocialAccount {
  id: string;
  provider: SocialProvider;
  name: string;
  handle: string | null;
  pictureUrl: string | null;
  url: string | null;
  ok: boolean;
  error: string | null;
  /** The sign-in runs out soon and can't be renewed by itself (LinkedIn). */
  expiresSoon: boolean;
  meta: { reviewUrl?: string | null; bookingLinkSet?: boolean; kind?: string };
}

export interface PostMediaRef {
  path: string;
  mime: string;
  name?: string;
}

export type PostResult = { status: "done" | "processing" | "failed"; id?: string; url?: string | null; ref?: string; error?: string; note?: string; at: string };

export interface SocialPost {
  id: string;
  text: string;
  link: string | null;
  media: PostMediaRef[];
  accountIds: string[];
  scheduledAt: string | null;
  status: "scheduled" | "publishing" | "done" | "partly" | "failed" | "cancelled";
  results: Record<string, PostResult>;
  createdAt: string;
}

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
export const socialRedirectUri = (p: SocialProvider, origin = appUrl()) => `${origin}/api/integrations/social/${p}/callback`;
const at = (secs: number | null | undefined) => (secs ? new Date(Date.now() + (secs - 60) * 1000).toISOString() : null);

// ---------- the sign-in round trip ----------

type State = { businessId: string; userId: string; origin: string; provider: SocialProvider };
/** Signed with the network's own app secret, so it can't be swapped or replayed after 15 minutes. */
export function signState(v: State): string {
  const body = Buffer.from(JSON.stringify({ ...v, at: Date.now() })).toString("base64url");
  const sig = createHmac("sha256", providerDef(v.provider)?.secret() ?? "").update(body).digest("base64url");
  return `${body}.${sig}`;
}
export function readState(p: SocialProvider, state: string): State | null {
  const secret = providerDef(p)?.secret();
  const [body, sig] = state.split(".");
  if (!body || !sig || !secret) return null;
  const want = createHmac("sha256", secret).update(body).digest("base64url");
  if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as State & { at: number };
    if (v.provider !== p || Date.now() - v.at > 15 * 60_000) return null;
    return { businessId: v.businessId, userId: v.userId, origin: v.origin, provider: v.provider };
  } catch {
    return null;
  }
}

// ---------- accounts ----------

export async function saveAccounts(admin: SupabaseClient, v: { businessId: string; userId: string; provider: SocialProvider; found: FoundAccount[] }): Promise<string[]> {
  const now = new Date().toISOString();
  const rows = v.found.map((a) => ({
    business_id: v.businessId,
    provider: v.provider,
    external_id: a.externalId,
    name: a.name.slice(0, 200),
    handle: a.handle ?? null,
    picture_url: a.pictureUrl ?? null,
    url: a.url ?? null,
    access_token: a.accessToken,
    refresh_token: a.refreshToken ?? null,
    expires_at: at(a.expiresIn),
    refresh_expires_at: at(a.refreshExpiresIn),
    meta: a.meta ?? {},
    status: "ok",
    last_error: null,
    connected_by: v.userId,
    updated_at: now,
  }));
  if (!rows.length) return [];
  const { data, error } = await admin.from("social_accounts").upsert(rows, { onConflict: "business_id,provider,external_id" }).select("id");
  if (error) throw new Error(`Couldn’t save the connection: ${error.message}`);
  return (data ?? []).map((r) => r.id as string);
}

const COLS = "id, provider, name, handle, picture_url, url, status, last_error, expires_at, refresh_token, meta";
function toAccount(r: Pick<Row, "id" | "provider" | "name" | "handle" | "picture_url" | "url" | "status" | "last_error" | "expires_at" | "refresh_token" | "meta">): SocialAccount {
  const exp = r.expires_at ? Date.parse(r.expires_at) : null;
  const renews = r.provider === "instagram" || !!r.refresh_token;
  return {
    id: r.id,
    provider: r.provider,
    name: r.name,
    handle: r.handle,
    pictureUrl: r.picture_url,
    url: r.url,
    ok: r.status === "ok" && !(exp && exp < Date.now() && !renews),
    error: r.status === "error" ? r.last_error : exp && exp < Date.now() && !renews ? "The sign-in ran out — connect again" : null,
    expiresSoon: !!exp && !renews && exp - Date.now() < 7 * 86_400_000,
    meta: { reviewUrl: (r.meta?.reviewUrl as string | null) ?? null, bookingLinkSet: !!r.meta?.bookingLinkSet, kind: r.meta?.kind as string | undefined },
  };
}

export async function listAccounts(admin: SupabaseClient, businessId: string): Promise<SocialAccount[]> {
  const { data } = await admin.from("social_accounts").select(COLS).eq("business_id", businessId).order("created_at");
  return ((data ?? []) as Row[]).map(toAccount);
}

export async function removeAccount(admin: SupabaseClient, businessId: string, id: string) {
  await admin.from("social_accounts").delete().eq("business_id", businessId).eq("id", id);
}

async function rowsFor(admin: SupabaseClient, businessId: string, ids: string[]): Promise<Row[]> {
  if (!ids.length) return [];
  const { data } = await admin.from("social_accounts").select("*").eq("business_id", businessId).in("id", ids);
  return (data ?? []) as Row[];
}

async function markError(admin: SupabaseClient, id: string, message: string) {
  await admin.from("social_accounts").update({ status: "error", last_error: message.slice(0, 300), updated_at: new Date().toISOString() }).eq("id", id);
}

/** A working token for the account: the stored one, or a renewed one. */
async function ref(admin: SupabaseClient, r: Row, opts: { renewEarly?: boolean } = {}): Promise<AccountRef> {
  const def = providerDef(r.provider)!;
  const exp = r.expires_at ? Date.parse(r.expires_at) : null;
  // Instagram renews itself well before its 60 days; others when the access token ran out.
  const due = exp !== null && (exp < Date.now() + 60_000 || (opts.renewEarly && r.provider === "instagram" && exp < Date.now() + 10 * 86_400_000));
  if (due && def.refresh && (r.refresh_token || r.provider === "instagram")) {
    try {
      const t = await def.refresh(r.refresh_token, r.access_token);
      const patch = { access_token: t.accessToken, refresh_token: t.refreshToken ?? r.refresh_token, expires_at: at(t.expiresIn), ...(t.refreshExpiresIn ? { refresh_expires_at: at(t.refreshExpiresIn) } : {}), status: "ok", last_error: null, updated_at: new Date().toISOString() };
      await admin.from("social_accounts").update(patch).eq("id", r.id);
      // Accounts from the same sign-in (Google locations, LinkedIn pages) share the token.
      if (r.refresh_token) await admin.from("social_accounts").update(patch).eq("business_id", r.business_id).eq("provider", r.provider).eq("refresh_token", r.refresh_token);
      return { externalId: r.external_id, accessToken: t.accessToken, meta: r.meta ?? {} };
    } catch (e) {
      if (e instanceof SocialError && e.reconnect) await markError(admin, r.id, "Access was removed or ran out — connect again");
      throw e;
    }
  }
  if (exp !== null && exp < Date.now()) {
    await markError(admin, r.id, "The sign-in ran out — connect again");
    throw new SocialError(`${def.name}: the sign-in ran out — connect again`, true);
  }
  return { externalId: r.external_id, accessToken: r.access_token, meta: r.meta ?? {} };
}

// ---------- media ----------

/** A link to the file on our own address (TikTok only pulls from verified domains). */
export function mediaProxyUrl(path: string, ttlSecs = 86_400): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSecs;
  const sig = createHmac("sha256", mediaSecret()).update(`${path}:${exp}`).digest("base64url");
  return `${appUrl()}/api/social/media?${new URLSearchParams({ p: path, e: String(exp), s: sig })}`;
}
export function readMediaProxy(p: string, e: string, s: string): string | null {
  const exp = Number(e);
  if (!p || !Number.isFinite(exp) || exp < Date.now() / 1000) return null;
  const want = createHmac("sha256", mediaSecret()).update(`${p}:${exp}`).digest("base64url");
  return s.length === want.length && timingSafeEqual(Buffer.from(s), Buffer.from(want)) ? p : null;
}
const mediaSecret = () => `social-media:${process.env.SUPABASE_SECRET_KEY ?? ""}`;

async function mediaFor(admin: SupabaseClient, businessId: string, media: PostMediaRef[], forProvider: SocialProvider): Promise<PostMedia[]> {
  const out: PostMedia[] = [];
  for (const m of media) {
    if (!isBusinessFilePath(businessId, m.path)) throw new Error("That file isn’t this business’s");
    const { data, error } = await admin.storage.from(FILES_BUCKET).createSignedUrl(m.path, 86_400);
    if (error || !data) throw new Error("Couldn’t open the photo");
    const signed = data.signedUrl;
    out.push({ url: forProvider === "tiktok" ? mediaProxyUrl(m.path) : signed, mime: m.mime, fetchBytes: async () => (await fetch(signed)).arrayBuffer() });
  }
  return out;
}

// ---------- posts ----------

export interface NewPost {
  text: string;
  link?: string | null;
  media: PostMediaRef[];
  accountIds: string[];
  /** ISO time; empty means now. */
  scheduledAt?: string | null;
}

/** Problems per account (by name) for this post; empty when it can go. */
export async function checkPost(admin: SupabaseClient, businessId: string, p: NewPost): Promise<string[]> {
  const rows = await rowsFor(admin, businessId, p.accountIds);
  if (!rows.length) return ["Pick at least one account"];
  const out: string[] = [];
  if (p.link && !/^https?:\/\/\S+$/i.test(p.link)) out.push("The link should start with https://");
  for (const r of rows) {
    const def = providerDef(r.provider)!;
    if (r.status !== "ok") out.push(`${r.name}: connect it again first`);
    out.push(...postProblems(def.limits, `${def.name}`, { text: p.text, link: p.link, media: p.media }));
  }
  return [...new Set(out)];
}

export async function createPost(admin: SupabaseClient, businessId: string, userId: string | null, p: NewPost): Promise<{ post?: SocialPost; problems?: string[] }> {
  const problems = await checkPost(admin, businessId, p);
  if (problems.length) return { problems };
  const when = p.scheduledAt ? new Date(p.scheduledAt) : null;
  if (when && Number.isNaN(when.getTime())) return { problems: ["That date isn’t valid"] };
  if (when && when.getTime() < Date.now() - 5 * 60_000) return { problems: ["That time has passed — pick a later one, or post now"] };
  const later = when && when.getTime() > Date.now() + 60_000;
  const { data, error } = await admin
    .from("social_posts")
    .insert({ business_id: businessId, text: p.text.trim(), link: p.link || null, media: p.media, account_ids: p.accountIds, scheduled_at: later ? when!.toISOString() : null, status: later ? "scheduled" : "publishing", created_by: userId })
    .select("*")
    .single();
  if (error || !data) throw new Error(`Couldn’t save the post: ${error?.message}`);
  if (later) return { post: toPost(data) };
  return { post: await publishPost(admin, businessId, data.id as string) };
}

function toPost(r: Record<string, unknown>): SocialPost {
  return {
    id: r.id as string,
    text: r.text as string,
    link: r.link as string | null,
    media: (r.media as PostMediaRef[]) ?? [],
    accountIds: (r.account_ids as string[]) ?? [],
    scheduledAt: r.scheduled_at as string | null,
    status: r.status as SocialPost["status"],
    results: (r.results as SocialPost["results"]) ?? {},
    createdAt: r.created_at as string,
  };
}

export async function listPosts(admin: SupabaseClient, businessId: string, limit = 100): Promise<SocialPost[]> {
  const { data } = await admin.from("social_posts").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(limit);
  return (data ?? []).map(toPost);
}

export async function cancelPost(admin: SupabaseClient, businessId: string, id: string): Promise<boolean> {
  const { data } = await admin.from("social_posts").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("business_id", businessId).eq("id", id).eq("status", "scheduled").select("id");
  return !!data?.length;
}

const overall = (ids: string[], results: Record<string, PostResult>): SocialPost["status"] => {
  const s = ids.map((id) => results[id]?.status);
  if (s.some((x) => x === "processing" || x === undefined)) return "publishing";
  if (s.every((x) => x === "done")) return "done";
  if (s.every((x) => x === "failed")) return "failed";
  return "partly";
};

/** Sends the post to every account that hasn't had it yet; failures stay on that account. */
export async function publishPost(admin: SupabaseClient, businessId: string, postId: string): Promise<SocialPost> {
  const { data } = await admin.from("social_posts").select("*").eq("business_id", businessId).eq("id", postId).single();
  const post = toPost(data!);
  const results = { ...post.results };
  const rows = await rowsFor(admin, businessId, post.accountIds);
  const bookingUrl = await admin.from("booking_pages").select("slug, enabled").eq("business_id", businessId).maybeSingle().then(({ data: b }) => (b?.enabled ? bookingPageUrl(b.slug as string) : null), () => null);
  await Promise.all(
    post.accountIds.map(async (id) => {
      if (results[id] && results[id].status !== "failed") return;
      const r = rows.find((x) => x.id === id);
      const now = new Date().toISOString();
      if (!r) return void (results[id] = { status: "failed", error: "That account was disconnected", at: now });
      const def = providerDef(r.provider)!;
      try {
        const a = await ref(admin, r);
        const out = await def.publish({ ...a, meta: { ...a.meta, bookingUrl } }, { text: post.text, link: post.link, media: await mediaFor(admin, businessId, post.media, r.provider) });
        results[id] = out.status === "done" ? { status: "done", id: out.id, url: out.url ?? null, note: out.note, at: now } : { status: "processing", ref: out.ref, note: out.note, at: now };
      } catch (e) {
        if (e instanceof SocialError && e.reconnect) await markError(admin, r.id, e.message);
        results[id] = { status: "failed", error: e instanceof Error ? e.message.slice(0, 300) : "It didn’t go", at: now };
      }
    }),
  );
  const status = overall(post.accountIds, results);
  await admin.from("social_posts").update({ results, status, updated_at: new Date().toISOString() }).eq("id", postId);
  return { ...post, results, status };
}

/** Videos the networks were still processing: publish them once ready. */
async function finishProcessing(admin: SupabaseClient, post: SocialPost, businessId: string) {
  const results = { ...post.results };
  const rows = await rowsFor(admin, businessId, post.accountIds);
  for (const [id, res] of Object.entries(results)) {
    if (res.status !== "processing" || !res.ref) continue;
    const r = rows.find((x) => x.id === id);
    const def = r && providerDef(r.provider);
    if (!r || !def?.check) continue;
    let out: CheckResult;
    try {
      out = await def.check(await ref(admin, r), res.ref);
    } catch (e) {
      out = { status: "failed", error: e instanceof Error ? e.message : "It didn’t go" };
    }
    const now = new Date().toISOString();
    // Give up after a day of "processing".
    if (out.status === "processing" && Date.now() - Date.parse(res.at) > 86_400_000) out = { status: "failed", error: `${def.name} never finished processing it` };
    results[id] = out.status === "done" ? { status: "done", id: out.id, url: out.url ?? null, note: res.note, at: now } : out.status === "failed" ? { status: "failed", error: out.error, at: now } : res;
  }
  await admin.from("social_posts").update({ results, status: overall(post.accountIds, results), updated_at: new Date().toISOString() }).eq("id", post.id);
}

// ---------- stats ----------

export interface StatsView {
  accountId: string;
  followers: number | null;
  /** Followers about 28 days ago, when we have a snapshot from then. */
  followersBefore: number | null;
  metrics: AccountStats["metrics"];
  note: string | null;
  fetchedAt: string | null;
  error?: string;
}

export async function refreshStats(admin: SupabaseClient, businessId: string, accountId: string): Promise<{ ok: boolean; error?: string }> {
  const [r] = await rowsFor(admin, businessId, [accountId]);
  if (!r) return { ok: false, error: "Not connected" };
  try {
    const s = await providerDef(r.provider)!.stats(await ref(admin, r, { renewEarly: true }));
    const day = new Date().toISOString().slice(0, 10);
    await admin.from("social_stats").upsert({ account_id: r.id, business_id: businessId, day, followers: s.followers, metrics: s.metrics, note: s.note ?? null, fetched_at: new Date().toISOString() }, { onConflict: "account_id,day" });
    if (r.status === "error") await admin.from("social_accounts").update({ status: "ok", last_error: null }).eq("id", r.id);
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Couldn’t read the stats";
    if (e instanceof SocialError && e.reconnect) await markError(admin, r.id, msg);
    return { ok: false, error: msg };
  }
}

export async function statsFor(admin: SupabaseClient, businessId: string): Promise<StatsView[]> {
  const since = new Date(Date.now() - 35 * 86_400_000).toISOString().slice(0, 10);
  const { data } = await admin.from("social_stats").select("account_id, day, followers, metrics, note, fetched_at").eq("business_id", businessId).gte("day", since).order("day", { ascending: false });
  const byAccount = new Map<string, NonNullable<typeof data>>();
  for (const s of data ?? []) byAccount.set(s.account_id as string, [...(byAccount.get(s.account_id as string) ?? []), s]);
  const target = Date.now() - 28 * 86_400_000;
  return [...byAccount].map(([accountId, rows]) => {
    const latest = rows[0];
    // The snapshot closest to 28 days ago (at least 7 days old, or there's no comparison).
    const old = rows.filter((x) => Date.parse(x.day as string) < Date.now() - 7 * 86_400_000).sort((a, b) => Math.abs(Date.parse(a.day as string) - target) - Math.abs(Date.parse(b.day as string) - target))[0];
    return { accountId, followers: latest.followers as number | null, followersBefore: (old?.followers as number | null) ?? null, metrics: (latest.metrics as StatsView["metrics"]) ?? [], note: latest.note as string | null, fetchedAt: latest.fetched_at as string };
  });
}

// ---------- Google extras ----------

/** Puts the Book button on the Google profile, pointing at the booking page. */
export async function setGoogleBookingLink(admin: SupabaseClient, businessId: string, accountId: string, url: string) {
  const [r] = await rowsFor(admin, businessId, [accountId]);
  if (!r || r.provider !== "google") throw new Error("Not a Google profile");
  const { setBookingLink } = await import("@/integrations/social/google");
  await setBookingLink((await ref(admin, r)).accessToken, r.external_id, url);
  await admin.from("social_accounts").update({ meta: { ...r.meta, bookingLinkSet: true } }).eq("id", r.id);
}

// ---------- background ----------

/** Every 5 minutes: scheduled posts, videos still processing, and stale stats (a few per run). */
export async function socialTick(admin: SupabaseClient): Promise<{ posted: number; checked: number; stats: number }> {
  const now = new Date().toISOString();
  const { data: due } = await admin.from("social_posts").select("id, business_id").eq("status", "scheduled").lte("scheduled_at", now).limit(20);
  for (const p of due ?? []) {
    // Claim it first, so two runs never post twice.
    const { data: claimed } = await admin.from("social_posts").update({ status: "publishing", updated_at: now }).eq("id", p.id).eq("status", "scheduled").select("id");
    if (claimed?.length) await publishPost(admin, p.business_id as string, p.id as string).catch((e) => console.error("social post", e));
  }
  const { data: busy } = await admin.from("social_posts").select("*").eq("status", "publishing").lt("updated_at", new Date(Date.now() - 60_000).toISOString()).limit(20);
  for (const p of busy ?? []) {
    const post = toPost(p);
    // A post stuck in "publishing" with no answer from a network (a crash mid-send) is sent again for those.
    if (post.accountIds.some((id) => !post.results[id])) await publishPost(admin, p.business_id as string, post.id).catch((e) => console.error("social post", e));
    else await finishProcessing(admin, post, p.business_id as string).catch((e) => console.error("social check", e));
  }
  // Stats older than 12 hours, oldest first.
  const { data: accounts } = await admin.from("social_accounts").select("id, business_id").eq("status", "ok").order("updated_at").limit(200);
  const today = new Date().toISOString().slice(0, 10);
  const { data: fresh } = await admin.from("social_stats").select("account_id, fetched_at").eq("day", today).in("account_id", (accounts ?? []).map((a) => a.id as string));
  const recent = new Set((fresh ?? []).filter((s) => Date.parse(s.fetched_at as string) > Date.now() - 12 * 3_600_000).map((s) => s.account_id as string));
  let stats = 0;
  for (const a of (accounts ?? []).filter((x) => !recent.has(x.id as string)).slice(0, 8)) {
    await refreshStats(admin, a.business_id as string, a.id as string);
    stats++;
  }
  return { posted: due?.length ?? 0, checked: busy?.length ?? 0, stats };
}
