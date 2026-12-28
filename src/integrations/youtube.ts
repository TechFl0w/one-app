/**
 * YouTube, over plain HTTPS (no SDK): the connected channel, resumable video uploads, comments
 * and stats. Sign-in and tokens are Google's (googleCalendar.ts), asked with YouTube's scopes.
 * Pure functions plus a fetch parameter, so it's testable.
 *
 * Quota (per Google Cloud project, shared by every business): 10,000 units a day. Reads cost 1,
 * a reply or a hide 50, an upload has its own daily count. See docs/integrations.md.
 */
import { googleConfigured, GoogleError } from "./googleCalendar";

/** youtube.force-ssl covers uploads, comments (read, reply, hide) and channel data. */
export const YOUTUBE_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/youtube.force-ssl", "https://www.googleapis.com/auth/yt-analytics.readonly"];

/**
 * Same Google Cloud client as the calendar, but off until YOUTUBE_ENABLED=true is set for that environment:
 * the client alone doesn't show that the YouTube APIs, this environment's redirect URI and the scopes are set
 * up in Google Cloud, and without them Connect ends on Google's error page.
 */
export const youtubeConfigured = () => googleConfigured() && process.env.YOUTUBE_ENABLED === "true";

const API = "https://www.googleapis.com/youtube/v3";
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos";
const ANALYTICS = "https://youtubeanalytics.googleapis.com/v2/reports";

/** Upload pieces must be a multiple of 256 KiB (all but the last). 16 MiB keeps memory low. */
export const CHUNK_BYTES = 64 * 256 * 1024;

/** YouTube's daily limit for this app is used up: try again after midnight Pacific. */
export class QuotaError extends GoogleError {}

export const videoUrl = (id: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
export const commentUrl = (videoId: string, commentId: string) => `${videoUrl(videoId)}&lc=${encodeURIComponent(commentId)}`;

type Fetch = typeof fetch;

async function fail(r: Response, what: string): Promise<never> {
  const j = (await r.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
  const reason = j?.error?.errors?.[0]?.reason;
  if (r.status === 401) throw new GoogleError("YouTube access was removed — connect again", true);
  if (reason === "quotaExceeded" || reason === "dailyLimitExceeded" || reason === "uploadLimitExceeded") throw new QuotaError(`${what}: YouTube’s daily limit for this app is reached; it carries on tomorrow`);
  if (reason === "insufficientPermissions" || reason === "ACCESS_TOKEN_SCOPE_INSUFFICIENT") throw new GoogleError(`${what}: YouTube access is missing a permission — connect again and tick every box`);
  throw new GoogleError(`${what}: ${`${r.status} ${j?.error?.message ?? r.statusText}`.trim()}`);
}

async function get<T>(token: string, url: string, what: string, fetcher: Fetch): Promise<T> {
  const r = await fetcher(url, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) await fail(r, what);
  return (await r.json()) as T;
}

const num = (v: unknown) => (v === undefined || v === null || v === "" ? 0 : Number(v) || 0);

export interface Channel {
  id: string;
  title: string;
  handle: string | null;
  uploads: string | null;
  subscribers: number;
  views: number;
  videos: number;
}

/** The channel of the signed-in Google account. */
export async function myChannel(token: string, fetcher: Fetch = fetch): Promise<Channel> {
  const q = new URLSearchParams({ part: "snippet,statistics,contentDetails", mine: "true" });
  const j = await get<{ items?: { id: string; snippet?: { title?: string; customUrl?: string }; statistics?: Record<string, string>; contentDetails?: { relatedPlaylists?: { uploads?: string } } }[] }>(token, `${API}/channels?${q}`, "Couldn’t read the channel", fetcher);
  const c = j.items?.[0];
  if (!c) throw new GoogleError("This Google account has no YouTube channel — sign in with the account that owns the channel");
  return {
    id: c.id,
    title: c.snippet?.title ?? "YouTube channel",
    handle: c.snippet?.customUrl ?? null,
    uploads: c.contentDetails?.relatedPlaylists?.uploads ?? null,
    subscribers: num(c.statistics?.subscriberCount),
    views: num(c.statistics?.viewCount),
    videos: num(c.statistics?.videoCount),
  };
}

export interface VideoMeta {
  title: string;
  description?: string;
  tags?: string[];
  privacy: "public" | "unlisted" | "private";
  /** ISO time; in the future, YouTube keeps it private and publishes it then. */
  publishAt?: string | null;
  /** Only sent when the owner said so; otherwise YouTube uses the channel's setting. */
  madeForKids?: boolean | null;
}

/** What YouTube refuses before we try: too long, angle brackets, too many tags, a past time. */
export function checkVideoMeta(m: VideoMeta, now = Date.now()): string[] {
  const out: string[] = [];
  const title = m.title.trim();
  if (!title) out.push("The title is empty.");
  if ([...title].length > 100) out.push("The title is longer than 100 characters.");
  if (/[<>]/.test(m.title) || /[<>]/.test(m.description ?? "")) out.push("YouTube doesn’t allow < or > in the title or description.");
  if (Buffer.byteLength(m.description ?? "", "utf8") > 5000) out.push("The description is longer than 5,000 bytes.");
  const tags = m.tags ?? [];
  // YouTube counts a tag with a space as if it were in quotes (2 more characters), plus commas.
  if (tags.reduce((n, t) => n + t.length + (t.includes(" ") ? 2 : 0), 0) + Math.max(0, tags.length - 1) > 500) out.push("The tags are longer than 500 characters together.");
  if (m.publishAt) {
    const at = Date.parse(m.publishAt);
    if (!Number.isFinite(at)) out.push("The publish time isn’t a valid date.");
    else if (at < now - 60_000) out.push("The publish time is in the past.");
  }
  return out;
}

/** The video resource sent when the upload starts. */
export function videoResource(m: VideoMeta, now = Date.now()): { snippet: Record<string, unknown>; status: Record<string, unknown> } {
  const later = m.publishAt && Date.parse(m.publishAt) > now + 60_000;
  return {
    snippet: { title: m.title.trim(), description: m.description ?? "", ...(m.tags?.length ? { tags: m.tags } : {}) },
    status: {
      // A scheduled video has to be private until YouTube publishes it.
      privacyStatus: later ? "private" : m.privacy,
      ...(later ? { publishAt: new Date(m.publishAt!).toISOString() } : {}),
      ...(typeof m.madeForKids === "boolean" ? { selfDeclaredMadeForKids: m.madeForKids } : {}),
    },
  };
}

/** Starts a resumable upload; returns the session address to send the video to (valid about a week). */
export async function startUpload(token: string, m: VideoMeta, size: number, mime: string, fetcher: Fetch = fetch): Promise<string> {
  const r = await fetcher(`${UPLOAD}?uploadType=resumable&part=snippet,status`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8", "x-upload-content-length": String(size), "x-upload-content-type": mime },
    body: JSON.stringify(videoResource(m)),
  });
  if (!r.ok) await fail(r, "Couldn’t start the upload");
  const at = r.headers.get("location");
  if (!at?.startsWith("https://")) throw new GoogleError("Couldn’t start the upload: YouTube sent no upload address");
  return at;
}

export type UploadStep = { done: false; next: number } | { done: true; videoId: string };

/** The session is gone (expired or cancelled): start the upload again. */
export class UploadExpired extends GoogleError {}

async function uploadAnswer(r: Response): Promise<UploadStep> {
  if (r.status === 308) {
    // "bytes=0-1234": YouTube has everything up to and including byte 1234.
    const m = /bytes=0-(\d+)/.exec(r.headers.get("range") ?? "");
    return { done: false, next: m ? Number(m[1]) + 1 : 0 };
  }
  if (r.status === 200 || r.status === 201) {
    const j = (await r.json().catch(() => ({}))) as { id?: string };
    if (!j.id) throw new GoogleError("YouTube finished the upload but sent no video id");
    return { done: true, videoId: j.id };
  }
  if (r.status === 404 || r.status === 410) throw new UploadExpired("The upload session expired");
  return fail(r, "Couldn’t upload the video");
}

/** Sends one piece, starting at byte `start` of `total`. */
export async function sendChunk(uploadUrl: string, piece: Uint8Array, start: number, total: number, fetcher: Fetch = fetch): Promise<UploadStep> {
  const end = start + piece.byteLength - 1;
  const r = await fetcher(uploadUrl, { method: "PUT", headers: { "content-range": `bytes ${start}-${end}/${total}` }, body: piece as unknown as BodyInit });
  return uploadAnswer(r);
}

/** Asks how far an upload got (after a cut-off connection or a new run). */
export async function uploadProgress(uploadUrl: string, total: number, fetcher: Fetch = fetch): Promise<UploadStep> {
  const r = await fetcher(uploadUrl, { method: "PUT", headers: { "content-range": `bytes */${total}` } });
  return uploadAnswer(r);
}

export interface Comment {
  id: string;
  threadId: string;
  parentId: string | null;
  videoId: string | null;
  author: string | null;
  authorChannelId: string | null;
  own: boolean;
  text: string;
  likes: number;
  replies: number;
  publishedAt: string | null;
}

type RawComment = { id: string; snippet?: { videoId?: string; parentId?: string; authorDisplayName?: string; authorChannelId?: { value?: string }; textOriginal?: string; textDisplay?: string; likeCount?: number; publishedAt?: string } };

function toComment(c: RawComment, threadId: string, channelId: string, videoId: string | null, replies = 0): Comment {
  const s = c.snippet ?? {};
  const author = s.authorChannelId?.value ?? null;
  return {
    id: c.id,
    threadId,
    parentId: s.parentId ?? null,
    videoId: s.videoId ?? videoId,
    author: s.authorDisplayName ?? null,
    authorChannelId: author,
    own: author === channelId,
    text: s.textOriginal ?? s.textDisplay ?? "",
    likes: num(s.likeCount),
    replies,
    publishedAt: s.publishedAt ?? null,
  };
}

/** Newest comment threads on all the channel's videos, top comments and their replies flattened. */
export async function commentThreads(token: string, channelId: string, pageToken?: string, fetcher: Fetch = fetch): Promise<{ comments: Comment[]; next: string | null }> {
  const q = new URLSearchParams({ part: "snippet,replies", allThreadsRelatedToChannelId: channelId, maxResults: "100", order: "time", textFormat: "plainText", ...(pageToken ? { pageToken } : {}) });
  const j = await get<{ nextPageToken?: string; items?: { id: string; snippet?: { videoId?: string; totalReplyCount?: number; topLevelComment?: RawComment }; replies?: { comments?: RawComment[] } }[] }>(token, `${API}/commentThreads?${q}`, "Couldn’t read the comments", fetcher);
  const comments: Comment[] = [];
  for (const t of j.items ?? []) {
    const videoId = t.snippet?.videoId ?? null;
    if (t.snippet?.topLevelComment) comments.push(toComment(t.snippet.topLevelComment, t.id, channelId, videoId, num(t.snippet.totalReplyCount)));
    for (const r of t.replies?.comments ?? []) comments.push(toComment(r, t.id, channelId, videoId));
  }
  return { comments, next: j.nextPageToken ?? null };
}

/** Replies to a top comment as the channel (50 units). */
export async function replyToComment(token: string, parentId: string, text: string, fetcher: Fetch = fetch): Promise<{ id: string }> {
  const r = await fetcher(`${API}/comments?part=snippet`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ snippet: { parentId, textOriginal: text } }),
  });
  if (!r.ok) await fail(r, "Couldn’t post the reply");
  const j = (await r.json()) as { id?: string };
  if (!j.id) throw new GoogleError("YouTube sent no id for the reply");
  return { id: j.id };
}

/** Hides a comment (held for review, where the owner can still approve it in YouTube Studio), or shows it again. */
export async function setModeration(token: string, commentId: string, status: "heldForReview" | "published", fetcher: Fetch = fetch): Promise<void> {
  const q = new URLSearchParams({ id: commentId, moderationStatus: status });
  const r = await fetcher(`${API}/comments/setModerationStatus?${q}`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) await fail(r, status === "published" ? "Couldn’t show the comment again" : "Couldn’t hide the comment");
}

export interface VideoStats {
  id: string;
  title: string;
  publishedAt: string | null;
  views: number;
  likes: number;
  comments: number;
  /** Length in seconds (null when YouTube doesn't say). */
  seconds: number | null;
  /** public, unlisted or private (a scheduled video is private until its time); null when unknown. */
  privacy: string | null;
}

/** "PT1H2M3S" → 3723 seconds (null when it isn't a duration). */
export function isoSeconds(d: string | undefined | null): number | null {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d ?? "");
  if (!m || d === "P" || d === "PT") return null;
  return Number(m[1] ?? 0) * 86_400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}

/** Titles and running totals for up to 50 videos. */
export async function videoStats(token: string, ids: string[], fetcher: Fetch = fetch): Promise<VideoStats[]> {
  const list = [...new Set(ids)].slice(0, 50);
  if (!list.length) return [];
  const q = new URLSearchParams({ part: "snippet,statistics,contentDetails,status", id: list.join(","), maxResults: "50" });
  const j = await get<{ items?: { id: string; snippet?: { title?: string; publishedAt?: string }; statistics?: Record<string, string>; contentDetails?: { duration?: string }; status?: { privacyStatus?: string } }[] }>(token, `${API}/videos?${q}`, "Couldn’t read the videos", fetcher);
  return (j.items ?? []).map((v) => ({ id: v.id, title: v.snippet?.title ?? "", publishedAt: v.snippet?.publishedAt ?? null, views: num(v.statistics?.viewCount), likes: num(v.statistics?.likeCount), comments: num(v.statistics?.commentCount), seconds: isoSeconds(v.contentDetails?.duration), privacy: v.status?.privacyStatus ?? null }));
}

/** Every upload (video ids, newest first), up to `max`, page by page (1 quota unit a page of 50). */
export async function allUploads(token: string, uploadsPlaylist: string, max = 500, fetcher: Fetch = fetch): Promise<string[]> {
  const out: string[] = [];
  let page: string | undefined;
  do {
    const q = new URLSearchParams({ part: "contentDetails", playlistId: uploadsPlaylist, maxResults: "50" });
    if (page) q.set("pageToken", page);
    const j = await get<{ nextPageToken?: string; items?: { contentDetails?: { videoId?: string } }[] }>(token, `${API}/playlistItems?${q}`, "Couldn’t read the uploads", fetcher);
    for (const i of j.items ?? []) if (i.contentDetails?.videoId) out.push(i.contentDetails.videoId);
    page = j.nextPageToken;
  } while (page && out.length < max);
  return out.slice(0, max);
}

/** Every video's stats, 50 per call. */
export async function manyVideoStats(token: string, ids: string[], fetcher: Fetch = fetch): Promise<VideoStats[]> {
  const list = [...new Set(ids)];
  const out: VideoStats[] = [];
  for (let i = 0; i < list.length; i += 50) out.push(...(await videoStats(token, list.slice(i, i + 50), fetcher)));
  return out;
}

/** The video id in a YouTube link (watch, youtu.be, shorts, embed, live), or null. */
export function videoIdFrom(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const m = /(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/i.exec(text);
  return m ? m[1] : null;
}

/** The newest uploads (video ids), from the channel's uploads playlist. */
export async function recentUploads(token: string, uploadsPlaylist: string, max = 25, fetcher: Fetch = fetch): Promise<string[]> {
  const q = new URLSearchParams({ part: "contentDetails", playlistId: uploadsPlaylist, maxResults: String(Math.min(50, max)) });
  const j = await get<{ items?: { contentDetails?: { videoId?: string } }[] }>(token, `${API}/playlistItems?${q}`, "Couldn’t read the uploads", fetcher);
  return (j.items ?? []).map((i) => i.contentDetails?.videoId).filter((v): v is string => !!v);
}

export interface ChannelDay {
  day: string;
  views: number;
  watchMinutes: number;
  likes: number;
  comments: number;
  subscribersGained: number;
  subscribersLost: number;
}

/** Day-by-day numbers from YouTube Analytics (they settle after a day or two). Dates are YYYY-MM-DD. */
export async function channelDays(token: string, from: string, to: string, fetcher: Fetch = fetch): Promise<ChannelDay[]> {
  const metrics = ["views", "estimatedMinutesWatched", "likes", "comments", "subscribersGained", "subscribersLost"];
  const q = new URLSearchParams({ ids: "channel==MINE", startDate: from, endDate: to, metrics: metrics.join(","), dimensions: "day", sort: "day" });
  const j = await get<{ columnHeaders?: { name: string }[]; rows?: (string | number)[][] }>(token, `${ANALYTICS}?${q}`, "Couldn’t read YouTube Analytics", fetcher);
  const cols = (j.columnHeaders ?? []).map((c) => c.name);
  const at = (row: (string | number)[], name: string) => num(row[cols.indexOf(name)]);
  return (j.rows ?? []).map((row) => ({
    day: String(row[cols.indexOf("day")]),
    views: at(row, "views"),
    watchMinutes: at(row, "estimatedMinutesWatched"),
    likes: at(row, "likes"),
    comments: at(row, "comments"),
    subscribersGained: at(row, "subscribersGained"),
    subscribersLost: at(row, "subscribersLost"),
  }));
}
