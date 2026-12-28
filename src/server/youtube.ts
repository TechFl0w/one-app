import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { alertConnectionBroken } from "./connectionAlerts";
import { tenantDb } from "@/lib/supabase/tenant";
import { log } from "@/lib/log";
import { emailFromIdToken, exchangeCode, GoogleError, refreshAccess } from "@/integrations/googleCalendar";
import { allUploads, channelDays, CHUNK_BYTES, manyVideoStats, checkVideoMeta, commentThreads, commentUrl, myChannel, QuotaError, recentUploads, replyToComment, sendChunk, setModeration, startUpload, UploadExpired, uploadProgress, videoStats, videoUrl, youtubeConfigured, type Comment, type VideoMeta } from "@/integrations/youtube";
import { getCurrentBlueprint } from "./blueprints";
import { createRecord, updateRecord } from "./records";
import { findChannelRecord, planPosts, youtubePostTables, type Rec } from "@/integrations/youtubeRecords";
import { FILES_BUCKET, isBusinessFilePath, isVideoFile, MAX_STORED_VIDEO_BYTES, sizeLabel } from "@/lib/files";
import { LinkError, probeVideoLink, readLinkPiece, type LinkedVideo } from "@/integrations/videoLink";

/**
 * YouTube for a business (one channel): connect, upload videos a piece at a time from the
 * 5-minute job, copy comments in and answer them, and keep daily stats. Every call for a business
 * goes through tenantDb(businessId), so it can't touch another business's rows.
 */

type Conn = {
  id: string;
  business_id: string;
  account_id: string;
  account_name: string | null;
  details: { uploads?: string | null };
  access_token: string | null;
  expires_at: string | null;
  status: string;
  comments_synced_at: string | null;
  stats_synced_at: string | null;
};

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
export const youtubeRedirectUri = (origin = appUrl()) => `${origin}/api/integrations/youtube/callback`;

/** Comments are copied this often; stats once a day. */
const COMMENTS_EVERY_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;

const now = () => new Date().toISOString();

/** After Google's consent screen: the channel, its tokens, and a fresh start if it's another channel. */
export async function connectYoutube(db: SupabaseClient, v: { businessId: string; userId: string; code: string; redirectUri: string }): Promise<{ channel: string }> {
  const t = await exchangeCode(v.code, v.redirectUri);
  if (!t.refresh_token) throw new GoogleError("no_offline_access");
  const ch = await myChannel(t.access_token);
  const { data: old } = await db.from("social_connections").select("id, account_id").eq("business_id", v.businessId).eq("platform", "youtube").maybeSingle();
  // Another channel: its comments, posts and stats belong to the old one and go with it.
  if (old && old.account_id !== ch.id) await db.from("social_connections").delete().eq("id", old.id);
  const row = {
    business_id: v.businessId,
    platform: "youtube",
    account_id: ch.id,
    account_name: ch.title,
    account_handle: ch.handle,
    account_email: emailFromIdToken(t.id_token),
    details: { uploads: ch.uploads },
    access_token: t.access_token,
    expires_at: new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString(),
    status: "ok",
    last_error: null,
    last_sync_error: null,
    connected_by: v.userId,
    updated_at: now(),
  };
  const { data, error } = await db.from("social_connections").upsert(row, { onConflict: "business_id,platform" }).select("id").single();
  if (error || !data) throw new Error(`Couldn’t save the connection: ${error?.message ?? "no row"}`);
  const { error: e2 } = await db.rpc("set_social_token", { p_business_id: v.businessId, p_connection: data.id, p_token: t.refresh_token });
  if (e2) throw new Error(`Couldn’t keep the YouTube access safely: ${e2.message}`);
  return { channel: ch.title };
}

/** Removes the channel from the app (its copied comments, stats and upload queue too). Nothing changes on YouTube. */
export async function disconnectYoutube(db: SupabaseClient, businessId: string) {
  await db.from("social_connections").delete().eq("business_id", businessId).eq("platform", "youtube");
}

async function connection(db: SupabaseClient, businessId: string): Promise<Conn | null> {
  const { data } = await db.from("social_connections").select("id, business_id, account_id, account_name, details, access_token, expires_at, status, comments_synced_at, stats_synced_at").eq("business_id", businessId).eq("platform", "youtube").maybeSingle();
  return (data as Conn | null) ?? null;
}

async function markBroken(db: SupabaseClient, c: Conn, why: string) {
  if (c.status !== "ok") return;
  c.status = "error";
  await db.from("social_connections").update({ status: "error", last_error: why, updated_at: now() }).eq("id", c.id);
  await alertConnectionBroken(db, c.business_id, "youtube", c.account_name);
}

/** A working access token: the stored one, or a fresh one. Access removed at Google marks the connection. */
async function token(db: SupabaseClient, c: Conn): Promise<string> {
  if (c.access_token && c.expires_at && Date.parse(c.expires_at) > Date.now()) return c.access_token;
  const { data: refresh, error } = await db.rpc("social_token", { p_business_id: c.business_id, p_connection: c.id });
  if (error || typeof refresh !== "string" || !refresh) {
    await markBroken(db, c, "The saved YouTube access is missing — connect again");
    throw new GoogleError("YouTube access is missing — connect again", true);
  }
  try {
    const t = await refreshAccess(refresh);
    const expires = new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString();
    await db.from("social_connections").update({ access_token: t.access_token, expires_at: expires, updated_at: now() }).eq("id", c.id);
    c.access_token = t.access_token;
    c.expires_at = expires;
    return t.access_token;
  } catch (e) {
    if (e instanceof GoogleError && e.revoked) await markBroken(db, c, "YouTube access was removed — connect again");
    throw e;
  }
}

/** Runs a YouTube call; a 401 or a refused refresh marks the connection so the owner hears about it. */
async function withToken<T>(db: SupabaseClient, c: Conn, run: (token: string) => Promise<T>): Promise<T> {
  try {
    return await run(await token(db, c));
  } catch (e) {
    if (e instanceof GoogleError && e.revoked) await markBroken(db, c, e.message);
    throw e;
  }
}

async function connected(db: SupabaseClient, businessId: string): Promise<Conn> {
  const c = await connection(db, businessId);
  if (!c) throw new Error("YouTube isn’t connected yet. Connect your channel in Settings › Integrations › YouTube.");
  if (c.status !== "ok") throw new Error("YouTube needs connecting again (access was removed). Do it in Settings › Integrations › YouTube.");
  return c;
}

// ---------- Status, for Settings and the assistant ----------

export interface YoutubeStatus {
  ok: boolean;
  channel: string | null;
  handle: string | null;
  email: string | null;
  error: string | null;
  syncError: string | null;
  commentsSyncedAt: string | null;
  statsSyncedAt: string | null;
  subscribers: number | null;
  newComments: number;
  waitingUploads: number;
}

export async function youtubeStatus(db: SupabaseClient, businessId: string): Promise<YoutubeStatus | null> {
  const { data: c } = await db.from("social_connections").select("id, status, account_name, account_handle, account_email, last_error, last_sync_error, comments_synced_at, stats_synced_at").eq("business_id", businessId).eq("platform", "youtube").maybeSingle();
  if (!c) return null;
  const [subs, fresh, waiting] = await Promise.all([
    db.from("social_stats").select("subscribers").eq("connection_id", c.id).eq("subject", "channel").not("subscribers", "is", null).order("day", { ascending: false }).limit(1).maybeSingle(),
    db.from("social_comments").select("id", { count: "exact", head: true }).eq("connection_id", c.id).eq("status", "new").eq("is_own", false),
    db.from("social_posts").select("id", { count: "exact", head: true }).eq("connection_id", c.id).in("status", ["queued", "uploading"]),
  ]);
  return {
    ok: c.status === "ok",
    channel: c.account_name as string | null,
    handle: c.account_handle as string | null,
    email: c.account_email as string | null,
    error: c.last_error as string | null,
    syncError: c.last_sync_error as string | null,
    commentsSyncedAt: c.comments_synced_at as string | null,
    statsSyncedAt: c.stats_synced_at as string | null,
    subscribers: subs.data?.subscribers === undefined || subs.data?.subscribers === null ? null : Number(subs.data.subscribers),
    newComments: fresh.count ?? 0,
    waitingUploads: waiting.count ?? 0,
  };
}

// ---------- Uploads ----------

export interface PostInput extends VideoMeta {
  file: { path: string; name: string; size?: number; mime?: string };
  recordTable?: string;
  recordId?: string;
  userId?: string | null;
}

export interface PostRow {
  id: string;
  status: string;
  title: string;
  privacy: string;
  publish_at: string | null;
  file_name: string;
  file_size: number;
  uploaded_bytes: number;
  external_url: string | null;
  error: string | null;
  created_at: string;
  uploaded_at: string | null;
}
const POST_COLS = "id, status, title, privacy, publish_at, file_name, file_size, uploaded_bytes, external_url, error, created_at, uploaded_at";

export interface LinkPostInput extends VideoMeta {
  url: string;
  recordTable?: string;
  recordId?: string;
  userId?: string | null;
}

/** Opens a video link and says what's there (name and size), or why it can't be used. */
export async function checkVideoLink(url: string): Promise<LinkedVideo & { sizeText: string }> {
  const v = await probeVideoLink(url);
  return { ...v, sizeText: v.size >= 1024 ** 3 ? `${(v.size / 1024 ** 3).toFixed(1)} GB` : sizeLabel(v.size) };
}

/**
 * Queues a video from a link (Google Drive, Dropbox, a direct download link). Nothing is stored in
 * the app: the 5-minute job reads it from the link a piece at a time, so any size YouTube takes works.
 * Only after the owner confirmed.
 */
export async function queueVideoLink(db: SupabaseClient, businessId: string, input: LinkPostInput): Promise<PostRow> {
  const c = await connected(db, businessId);
  const problems = checkVideoMeta(input);
  if (problems.length) throw new Error(problems.join(" "));
  const v = await probeVideoLink(input.url);
  const { data, error } = await db
    .from("social_posts")
    .insert({
      connection_id: c.id,
      platform: "youtube",
      title: input.title.trim(),
      description: input.description ?? "",
      tags: input.tags ?? [],
      privacy: input.privacy,
      publish_at: input.publishAt ? new Date(input.publishAt).toISOString() : null,
      made_for_kids: typeof input.madeForKids === "boolean" ? input.madeForKids : null,
      source_url: v.url,
      file_path: null,
      file_name: v.name,
      file_size: v.size,
      file_mime: v.mime,
      record_table: input.recordTable ?? null,
      record_id: input.recordId ?? null,
      created_by: input.userId ?? null,
    })
    .select(POST_COLS)
    .single();
  if (error || !data) throw new Error(`Couldn’t queue the video: ${error?.message ?? "no row"}`);
  return data as PostRow;
}

/** Puts a video in the upload queue (the 5-minute job sends it). Only after the owner confirmed. */
export async function queueVideo(db: SupabaseClient, businessId: string, input: PostInput): Promise<PostRow> {
  const c = await connected(db, businessId);
  const problems = checkVideoMeta(input);
  if (problems.length) throw new Error(problems.join(" "));
  if (!isBusinessFilePath(businessId, input.file.path)) throw new Error("That file isn’t one of this business’s files.");
  if (!isVideoFile(input.file)) throw new Error("That file isn’t a video.");
  // The stored size is what counts (the record's copy could be stale).
  const folder = input.file.path.split("/").slice(0, 3).join("/");
  const leaf = input.file.path.split("/")[3];
  const { data: listed } = await db.storage.from(FILES_BUCKET).list(folder, { search: leaf, limit: 5 });
  const stored = listed?.find((f) => f.name === leaf) as { metadata?: { size?: number; mimetype?: string } } | undefined;
  const size = Number(stored?.metadata?.size ?? input.file.size ?? 0);
  if (!stored || !size) throw new Error("The video file can’t be found any more — upload it again.");
  if (size > MAX_STORED_VIDEO_BYTES) throw new Error(`The video is bigger than ${sizeLabel(MAX_STORED_VIDEO_BYTES)}.`);
  const { data, error } = await db
    .from("social_posts")
    .insert({
      connection_id: c.id,
      platform: "youtube",
      title: input.title.trim(),
      description: input.description ?? "",
      tags: input.tags ?? [],
      privacy: input.privacy,
      publish_at: input.publishAt ? new Date(input.publishAt).toISOString() : null,
      made_for_kids: typeof input.madeForKids === "boolean" ? input.madeForKids : null,
      file_path: input.file.path,
      file_name: input.file.name,
      file_size: size,
      file_mime: [stored.metadata?.mimetype, input.file.mime].find((m) => m?.startsWith("video/")) ?? "video/mp4",
      record_table: input.recordTable ?? null,
      record_id: input.recordId ?? null,
      created_by: input.userId ?? null,
    })
    .select(POST_COLS)
    .single();
  if (error || !data) throw new Error(`Couldn’t queue the video: ${error?.message ?? "no row"}`);
  return data as PostRow;
}

/** Stops a queued or half-sent upload. A video already on YouTube is left alone. */
export async function cancelPost(db: SupabaseClient, postId: string): Promise<PostRow> {
  const { data } = await db.from("social_posts").update({ status: "cancelled", upload_url: null, updated_at: now() }).eq("id", postId).in("status", ["queued", "uploading", "failed"]).select(POST_COLS).maybeSingle();
  if (!data) throw new Error("That upload isn’t waiting any more (it’s already on YouTube, or cancelled).");
  return data as PostRow;
}

export async function listPosts(db: SupabaseClient, businessId: string, limit = 20): Promise<PostRow[]> {
  const { data } = await db.from("social_posts").select(POST_COLS).eq("business_id", businessId).neq("status", "cancelled").order("created_at", { ascending: false }).limit(limit);
  return (data ?? []) as PostRow[];
}

type PostJob = { id: string; title: string; description: string; tags: string[]; privacy: VideoMeta["privacy"]; publish_at: string | null; made_for_kids: boolean | null; file_path: string | null; source_url: string | null; file_size: number; file_mime: string; upload_url: string | null; uploaded_bytes: number; attempts: number };

/** Reads bytes [start, end] of a stored file (a signed link with a Range request: no full download). */
async function readPiece(db: SupabaseClient, path: string, start: number, end: number): Promise<Uint8Array> {
  const { data, error } = await db.storage.from(FILES_BUCKET).createSignedUrl(path, 15 * 60);
  if (error || !data?.signedUrl) throw new Error("The video file can’t be found any more");
  const r = await fetch(data.signedUrl, { headers: { range: `bytes=${start}-${end}` } });
  if (r.status === 404 || r.status === 400) throw new Error("The video file can’t be found any more");
  if (r.status !== 206 && !(r.status === 200 && start === 0)) throw new Error(`Couldn’t read the video file (${r.status})`);
  const buf = new Uint8Array(await r.arrayBuffer());
  // A 200 is the whole file: keep only the piece asked for.
  return r.status === 200 ? buf.subarray(start, end + 1) : buf;
}

/** Sends as much of one video as time allows. Returns true when it's on YouTube. */
async function sendVideo(db: SupabaseClient, c: Conn, p: PostJob, deadline: number): Promise<boolean> {
  const done = async (videoId: string) => {
    await db.from("social_posts").update({ status: "uploaded", external_id: videoId, external_url: videoUrl(videoId), uploaded_bytes: p.file_size, upload_url: null, uploaded_at: now(), error: null, updated_at: now() }).eq("id", p.id);
    return true;
  };
  let offset = 0;
  if (p.upload_url) {
    try {
      const step = await uploadProgress(p.upload_url, p.file_size);
      if (step.done) return done(step.videoId);
      offset = step.next;
    } catch (e) {
      if (!(e instanceof UploadExpired)) throw e;
      p.upload_url = null;
    }
  }
  if (!p.upload_url) {
    const meta: VideoMeta = { title: p.title, description: p.description, tags: p.tags, privacy: p.privacy, publishAt: p.publish_at, madeForKids: p.made_for_kids };
    // A publish time that passed while it waited: publish straight away instead.
    if (meta.publishAt && Date.parse(meta.publishAt) < Date.now() + 120_000) meta.publishAt = null;
    p.upload_url = await withToken(db, c, (t) => startUpload(t, meta, p.file_size, p.file_mime));
    offset = 0;
    await db.from("social_posts").update({ status: "uploading", upload_url: p.upload_url, uploaded_bytes: 0, updated_at: now() }).eq("id", p.id);
  }
  while (offset < p.file_size && Date.now() < deadline) {
    const end = Math.min(offset + CHUNK_BYTES, p.file_size) - 1;
    const piece = p.source_url ? await readLinkPiece(p.source_url, offset, end, p.file_size) : await readPiece(db, p.file_path ?? "", offset, end);
    const step = await sendChunk(p.upload_url, piece, offset, p.file_size);
    if (step.done) return done(step.videoId);
    offset = step.next;
    await db.from("social_posts").update({ uploaded_bytes: offset, updated_at: now() }).eq("id", p.id);
  }
  return false;
}

async function sendWaiting(db: SupabaseClient, c: Conn, deadline: number) {
  const { data } = await db.from("social_posts").select("id, title, description, tags, privacy, publish_at, made_for_kids, file_path, source_url, file_size, file_mime, upload_url, uploaded_bytes, attempts").eq("connection_id", c.id).in("status", ["queued", "uploading"]).order("created_at").limit(3);
  for (const p of (data ?? []) as PostJob[]) {
    if (Date.now() > deadline) return;
    try {
      await sendVideo(db, c, { ...p, file_size: Number(p.file_size), uploaded_bytes: Number(p.uploaded_bytes) }, deadline);
    } catch (e) {
      if (e instanceof QuotaError || (e instanceof GoogleError && e.revoked)) throw e;
      const why = e instanceof Error ? e.message.slice(0, 300) : "Couldn’t upload the video";
      const attempts = p.attempts + 1;
      const gone = why.includes("can’t be found") || (e instanceof LinkError && e.gone);
      await db.from("social_posts").update({ attempts, error: why, ...(gone || attempts >= MAX_ATTEMPTS ? { status: "failed", upload_url: null } : {}), updated_at: now() }).eq("id", p.id);
      log.error("youtube.upload.failed", { businessId: c.business_id, postId: p.id }, e);
    }
  }
}

// ---------- Comments ----------

export interface CommentRow {
  id: string;
  external_id: string;
  thread_id: string | null;
  parent_id: string | null;
  video_id: string | null;
  video_title: string | null;
  author_name: string | null;
  is_own: boolean;
  body: string;
  like_count: number;
  reply_count: number;
  published_at: string | null;
  status: string;
}
const COMMENT_COLS = "id, external_id, thread_id, parent_id, video_id, video_title, author_name, is_own, body, like_count, reply_count, published_at, status";

/** Copies the newest comments in (top comments and replies); keeps what the owner already did with them. */
async function syncComments(db: SupabaseClient, c: Conn) {
  const pages = c.comments_synced_at ? 1 : 5;
  const all: Comment[] = [];
  let next: string | undefined;
  for (let i = 0; i < pages; i++) {
    const r = await withToken(db, c, (t) => commentThreads(t, c.account_id, next));
    all.push(...r.comments);
    if (!r.next) break;
    next = r.next;
  }
  if (all.length) {
    const videoIds = [...new Set(all.map((x) => x.videoId).filter((v): v is string => !!v))];
    const { data: known } = await db.from("social_comments").select("video_id, video_title").eq("connection_id", c.id).in("video_id", videoIds).not("video_title", "is", null);
    const titles = new Map((known ?? []).map((k) => [k.video_id as string, k.video_title as string]));
    const missing = videoIds.filter((v) => !titles.has(v));
    if (missing.length) for (const v of await withToken(db, c, (t) => videoStats(t, missing))) titles.set(v.id, v.title);
    const unique = [...new Map(all.map((x) => [x.id, x])).values()];
    const rows = unique.map((x) => ({
      connection_id: c.id,
      platform: "youtube",
      external_id: x.id,
      thread_id: x.threadId,
      parent_id: x.parentId,
      video_id: x.videoId,
      video_title: x.videoId ? (titles.get(x.videoId) ?? null) : null,
      author_name: x.author,
      author_channel_id: x.authorChannelId,
      is_own: x.own,
      body: x.text,
      like_count: x.likes,
      reply_count: x.replies,
      published_at: x.publishedAt,
      updated_at: now(),
    }));
    // No status in the rows: a comment the owner answered or hid keeps that.
    const { error } = await db.from("social_comments").upsert(rows, { onConflict: "connection_id,external_id" });
    if (error) throw new Error(`Couldn’t save the comments: ${error.message}`);
    await db.from("social_comments").update({ status: "done" }).eq("connection_id", c.id).eq("is_own", true).eq("status", "new");
    // A thread the channel replied in (here or in YouTube Studio) is answered.
    const answered = [...new Set(all.filter((x) => x.own && x.parentId).map((x) => x.threadId))];
    if (answered.length) await db.from("social_comments").update({ status: "answered", updated_at: now() }).eq("connection_id", c.id).in("external_id", answered).eq("status", "new");
  }
  await db.from("social_connections").update({ comments_synced_at: now(), last_sync_error: null }).eq("id", c.id);
}

export async function listComments(db: SupabaseClient, businessId: string, q: { status?: "new" | "answered" | "hidden" | "done" | "all"; videoId?: string; limit?: number } = {}): Promise<CommentRow[]> {
  let query = db.from("social_comments").select(COMMENT_COLS).eq("business_id", businessId).eq("is_own", false);
  if (q.status && q.status !== "all") query = query.eq("status", q.status);
  if (q.videoId) query = query.eq("video_id", q.videoId);
  const { data } = await query.order("published_at", { ascending: false }).limit(Math.min(q.limit ?? 30, 100));
  return (data ?? []) as CommentRow[];
}

export async function getComment(db: SupabaseClient, businessId: string, id: string): Promise<CommentRow | null> {
  const { data } = await db.from("social_comments").select(COMMENT_COLS).eq("business_id", businessId).eq("id", id).maybeSingle();
  return (data as CommentRow | null) ?? null;
}

/** Answers a comment as the channel. Replies go on the thread's top comment (YouTube has one level). */
export async function replyComment(db: SupabaseClient, businessId: string, commentId: string, text: string): Promise<{ url: string | null }> {
  const body = text.trim();
  if (!body || body.length > 10_000) throw new Error("The reply is empty or too long.");
  const c = await connected(db, businessId);
  const target = await getComment(db, businessId, commentId);
  if (!target) throw new Error("That comment isn’t in the inbox.");
  const parent = target.thread_id ?? target.external_id;
  const r = await withToken(db, c, (t) => replyToComment(t, parent, body));
  await db.from("social_comments").upsert({ connection_id: c.id, platform: "youtube", external_id: r.id, thread_id: parent, parent_id: parent, video_id: target.video_id, video_title: target.video_title, author_name: c.account_name, author_channel_id: c.account_id, is_own: true, body, published_at: now(), status: "done" }, { onConflict: "connection_id,external_id" });
  await db.from("social_comments").update({ status: "answered", updated_at: now() }).eq("id", target.id);
  return { url: target.video_id ? commentUrl(target.video_id, r.id) : null };
}

/** Hides a comment from viewers (held for review in YouTube Studio, where it can be approved again). */
export async function hideComment(db: SupabaseClient, businessId: string, commentId: string): Promise<void> {
  const c = await connected(db, businessId);
  const target = await getComment(db, businessId, commentId);
  if (!target) throw new Error("That comment isn’t in the inbox.");
  await withToken(db, c, (t) => setModeration(t, target.external_id, "heldForReview"));
  await db.from("social_comments").update({ status: "hidden", updated_at: now() }).eq("id", target.id);
}

/** Marks comments handled in the inbox only (nothing changes on YouTube). */
export async function markCommentsDone(db: SupabaseClient, businessId: string, ids: string[]): Promise<number> {
  const { data } = await db.from("social_comments").update({ status: "done", updated_at: now() }).eq("business_id", businessId).in("id", ids).eq("status", "new").select("id");
  return data?.length ?? 0;
}

// ---------- Stats ----------

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Today's totals (channel and newest videos) and the last few days from YouTube Analytics. */
async function syncStats(db: SupabaseClient, c: Conn): Promise<string | null> {
  const today = new Date();
  const day = ymd(today);
  const ch = await withToken(db, c, (t) => myChannel(t));
  const base = { business_id: c.business_id, connection_id: c.id, platform: "youtube", day, updated_at: now() };
  const rows: Record<string, unknown>[] = [{ ...base, subject: "channel", title: ch.title, subscribers: ch.subscribers, total_views: ch.views }];
  const uploads = c.details?.uploads ?? ch.uploads;
  if (uploads) {
    const ids = await withToken(db, c, (t) => recentUploads(t, uploads, 25));
    for (const v of await withToken(db, c, (t) => videoStats(t, ids))) rows.push({ ...base, subject: v.id, title: v.title, total_views: v.views, total_likes: v.likes, total_comments: v.comments });
  }
  const { error } = await db.from("social_stats").upsert(rows, { onConflict: "connection_id,day,subject" });
  if (error) throw new Error(`Couldn’t save the stats: ${error.message}`);
  // Analytics settles after a day or two: refresh the last week each day.
  let problem: string | null = null;
  try {
    const from = ymd(new Date(today.getTime() - 7 * 86_400_000));
    const days = await withToken(db, c, (t) => channelDays(t, from, ymd(new Date(today.getTime() - 86_400_000))));
    if (days.length) {
      const daily = days.map((d) => ({ business_id: c.business_id, connection_id: c.id, platform: "youtube", subject: "channel", day: d.day, views: d.views, watch_minutes: d.watchMinutes, likes: d.likes, comments: d.comments, subscribers_gained: d.subscribersGained, subscribers_lost: d.subscribersLost, updated_at: now() }));
      await db.from("social_stats").upsert(daily, { onConflict: "connection_id,day,subject" });
    }
  } catch (e) {
    if (e instanceof QuotaError || (e instanceof GoogleError && e.revoked)) throw e;
    problem = e instanceof Error ? e.message.slice(0, 300) : "Couldn’t read YouTube Analytics";
  }
  let records: { updated: number; created: number } | null = null;
  try {
    records = await syncPostRecords(db, c, ch);
  } catch (e) {
    if (e instanceof QuotaError || (e instanceof GoogleError && e.revoked)) throw e;
    log.error("youtube.records.failed", { businessId: c.business_id }, e);
    problem = problem ?? `Couldn’t update your posts: ${e instanceof Error ? e.message.slice(0, 250) : "unknown error"}`;
  }
  await db.from("social_connections").update({ stats_synced_at: now(), account_name: ch.title, account_handle: ch.handle, details: { uploads: ch.uploads, ...(records ? { records: { ...records, at: now() } } : {}) }, last_sync_error: problem }).eq("id", c.id);
  return problem;
}

async function tableRows(db: SupabaseClient, businessId: string, tableId: string): Promise<Rec[]> {
  const out: Rec[] = [];
  for (let from = 0; from < 10_000; from += 1000) {
    const { data, error } = await db.from("records").select("id, data").eq("business_id", businessId).eq("table_id", tableId).order("created_at").range(from, from + 999);
    if (error) throw new Error(`Couldn’t load records: ${error.message}`);
    out.push(...((data ?? []) as Rec[]));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

/**
 * The business's own posts and channels (when it keeps them: see integrations/youtubeRecords): every
 * upload's views, likes and comments on its post, a new post for each video it doesn't have yet,
 * and the channel's follower count. Runs with the daily stats. Null when there's nothing to fill.
 */
async function syncPostRecords(db: SupabaseClient, c: Conn, ch: Awaited<ReturnType<typeof myChannel>>): Promise<{ updated: number; created: number } | null> {
  const bp = await getCurrentBlueprint(db, c.business_id).catch(() => null);
  const t = bp && youtubePostTables(bp);
  const uploads = c.details?.uploads ?? ch.uploads;
  if (!t || !uploads) return null;
  let updated = 0;
  let channelRecord: string | null = null;
  if (t.channels) {
    const chRec = findChannelRecord(t.channels, await tableRows(db, c.business_id, t.channels.table), { title: ch.title, handle: ch.handle, id: ch.id, subscribers: ch.subscribers });
    if (chRec) {
      channelRecord = chRec.id;
      if (Number(chRec.data[t.channels.followers]) !== ch.subscribers) {
        await updateRecord(db, c.business_id, t.channels.table, chRec.id, { [t.channels.followers]: ch.subscribers });
        updated++;
      }
    }
  }
  const ids = await withToken(db, c, (tk) => allUploads(tk, uploads, 500));
  const videos = await withToken(db, c, (tk) => manyVideoStats(tk, ids));
  const { data: sent } = await db.from("social_posts").select("external_id, record_id").eq("connection_id", c.id).eq("record_table", t.posts.table).not("external_id", "is", null).not("record_id", "is", null);
  const uploadedFrom = new Map((sent ?? []).map((r) => [r.external_id as string, r.record_id as string]));
  const plan = planPosts(t, await tableRows(db, c.business_id, t.posts.table), videos, { channelRecord, uploadedFrom });
  for (const u of plan.update) {
    await updateRecord(db, c.business_id, t.posts.table, u.id, u.data);
    updated++;
  }
  // Oldest first, so the newest video is also the newest post.
  for (const data of [...plan.create].reverse()) await createRecord(db, c.business_id, t.posts.table, data);
  return { updated, created: plan.create.length };
}

export interface YoutubeStats {
  channel: string | null;
  subscribers: number | null;
  totalViews: number | null;
  days: { day: string; views: number; watchMinutes: number; subscribersGained: number; subscribersLost: number; likes: number; comments: number }[];
  videos: { id: string; title: string | null; views: number; likes: number; comments: number; url: string }[];
}

/** What's stored: the newest totals, the daily numbers for `days` days, and the newest videos. */
export async function youtubeStats(db: SupabaseClient, businessId: string, days = 28): Promise<YoutubeStats> {
  const c = await connection(db, businessId);
  if (!c) throw new Error("YouTube isn’t connected yet. Connect your channel in Settings › Integrations › YouTube.");
  const since = ymd(new Date(Date.now() - days * 86_400_000));
  const { data } = await db.from("social_stats").select("day, subject, title, views, watch_minutes, likes, comments, subscribers_gained, subscribers_lost, subscribers, total_views, total_likes, total_comments").eq("connection_id", c.id).gte("day", since).order("day", { ascending: false }).limit(2000);
  const rows = data ?? [];
  const latestChannel = rows.find((r) => r.subject === "channel" && r.subscribers !== null);
  const lastDay = rows.find((r) => r.subject !== "channel")?.day;
  return {
    channel: c.account_name,
    subscribers: latestChannel ? Number(latestChannel.subscribers) : null,
    totalViews: latestChannel?.total_views === null || latestChannel?.total_views === undefined ? null : Number(latestChannel.total_views),
    days: rows
      .filter((r) => r.subject === "channel" && r.views !== null)
      .map((r) => ({ day: r.day as string, views: Number(r.views), watchMinutes: Number(r.watch_minutes ?? 0), subscribersGained: Number(r.subscribers_gained ?? 0), subscribersLost: Number(r.subscribers_lost ?? 0), likes: Number(r.likes ?? 0), comments: Number(r.comments ?? 0) }))
      .reverse(),
    videos: rows
      .filter((r) => r.subject !== "channel" && r.day === lastDay)
      .map((r) => ({ id: r.subject as string, title: r.title as string | null, views: Number(r.total_views ?? 0), likes: Number(r.total_likes ?? 0), comments: Number(r.total_comments ?? 0), url: videoUrl(r.subject as string) })),
  };
}

// ---------- The 5-minute job ----------

/**
 * For every connected channel: send waiting videos, copy new comments (every 15 minutes) and
 * stats (once a day). The quota is the app's, shared by everyone: once it's used up, stop.
 */
export async function youtubeTick(admin: SupabaseClient, deadline: number): Promise<{ channels: number; quota: boolean; errors: number }> {
  if (!youtubeConfigured()) return { channels: 0, quota: false, errors: 0 };
  const { data } = await admin.from("social_connections").select("id, business_id").eq("platform", "youtube").eq("status", "ok").order("updated_at").limit(500);
  let errors = 0;
  for (const row of data ?? []) {
    if (Date.now() > deadline) break;
    const db = tenantDb(row.business_id as string);
    const c = await connection(db, row.business_id as string);
    if (!c || c.status !== "ok") continue;
    try {
      await sendWaiting(db, c, deadline - 30_000);
      if (!c.comments_synced_at || Date.now() - Date.parse(c.comments_synced_at) > COMMENTS_EVERY_MS) await syncComments(db, c);
      if (!c.stats_synced_at || c.stats_synced_at.slice(0, 10) !== ymd(new Date())) await syncStats(db, c);
    } catch (e) {
      if (e instanceof QuotaError) {
        await db.from("social_connections").update({ last_sync_error: e.message }).eq("id", c.id);
        return { channels: data?.length ?? 0, quota: true, errors };
      }
      errors++;
      if (!(e instanceof GoogleError && e.revoked)) await db.from("social_connections").update({ last_sync_error: e instanceof Error ? e.message.slice(0, 300) : "YouTube sync failed" }).eq("id", c.id);
      log.error("youtube.tick.failed", { businessId: c.business_id }, e);
    }
  }
  return { channels: data?.length ?? 0, quota: false, errors };
}

/** "Sync now" in Settings: comments and stats right away. */
export async function syncYoutubeNow(db: SupabaseClient, businessId: string): Promise<{ error: string | null }> {
  const c = await connected(db, businessId);
  try {
    await syncComments(db, c);
    return { error: await syncStats(db, c) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "YouTube sync failed" };
  }
}
