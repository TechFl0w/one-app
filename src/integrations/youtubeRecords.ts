/**
 * Keeps a business's own posts and channels up to date from its connected YouTube channel, so the
 * owner's pages (totals, charts, top posts) show today's numbers without anyone running a sync.
 *
 * Nothing is configured: the tables are recognised by what they hold. Posts are a table with a
 * "Views" number and a link field (text or url, labelled link/url); likes, comments, a publish date,
 * a "Published" stage, a short/long format and a link to channels are filled when the table has them.
 * Channels are the table those posts link to (or any table) with a "Followers"/"Subscribers" number.
 * Pure: the server part (src/server/youtube.ts) reads the records and writes the plan.
 */
import type { Blueprint, Field, Table } from "@/schema/blueprint";
import { videoIdFrom, videoUrl, type VideoStats } from "./youtube";

type Option = { id: string; label: string };
const opts = (f: Field | undefined): Option[] => ((f as { options?: Option[] } | undefined)?.options ?? []);
const label = (f: Field) => f.label.trim().toLowerCase();

export interface PostTables {
  posts: {
    table: string;
    title: string;
    url: string;
    views: string;
    likes?: string;
    comments?: string;
    published?: string;
    publishedType?: "date" | "datetime";
    stage?: { field: string; option: string };
    format?: { field: string; short: string; long?: string };
    channels?: { field: string; multiple: boolean };
  };
  channels?: {
    table: string;
    name?: string;
    followers: string;
    platform?: { field: string; option: string; multiple: boolean };
    text: string[];
  };
}

const isNumber = (f: Field) => f.type === "number";
const isLinkText = (f: Field) => (f.type === "text" || (f.type as string) === "url") && /\b(link|url|live link|video)\b/.test(label(f));

function findPosts(t: Table) {
  const views = t.fields.find((f) => isNumber(f) && /^(total )?views?$/.test(label(f)));
  const url = t.fields.find(isLinkText);
  return views && url ? { views, url } : null;
}

/** The posts (and channels) tables this business keeps YouTube numbers in, or null. */
export function youtubePostTables(bp: Pick<Blueprint, "tables">): PostTables | null {
  const candidates = bp.tables.map((t) => ({ t, hit: findPosts(t) })).filter((x) => x.hit);
  if (!candidates.length) return null;
  // The one with the most of the other numbers wins (a "Content" table beats a stray "Links" one).
  const score = (t: Table) => t.fields.filter((f) => isNumber(f) && /^(likes?|comments?)$/.test(label(f))).length;
  candidates.sort((a, b) => score(b.t) - score(a.t));
  const { t, hit } = candidates[0];
  const title = t.primaryField ?? t.fields.find((f) => f.type === "text" && f.id !== hit!.url.id)?.id;
  if (!title) return null;
  const num = (re: RegExp) => t.fields.find((f) => isNumber(f) && re.test(label(f)))?.id;
  const published = t.fields.find((f) => (f.type === "date" || f.type === "datetime") && /publish|posted|release|live|go(es)? out/.test(label(f)));
  const stageField = t.fields.find((f) => (f.type === "status" || f.type === "choice") && !(f as { multiple?: boolean }).multiple && opts(f).some((o) => /^(published|posted|live)$/i.test(o.label.trim())));
  const formatField = t.fields.find((f) => f.type === "choice" && !(f as { multiple?: boolean }).multiple && opts(f).some((o) => /\bshorts?\b/i.test(o.label)));
  const short = opts(formatField).find((o) => /\bshorts?\b/i.test(o.label));
  const long = opts(formatField).find((o) => o !== short && /\b(long|video|full)\b/i.test(o.label));

  const followers = (x: Table) => x.fields.find((f) => isNumber(f) && /^(followers|subscribers|subs)$/.test(label(f)));
  const linkFields = t.fields.filter((f) => f.type === "link");
  const linked = linkFields.map((f) => ({ f, to: bp.tables.find((x) => x.id === (f as { to: string }).to) })).find((x) => x.to && followers(x.to));
  const chTable = linked?.to ?? bp.tables.find((x) => x.id !== t.id && followers(x));
  let channels: PostTables["channels"];
  if (chTable) {
    const platform = chTable.fields.find((f) => (f.type === "choice" || f.type === "status") && opts(f).some((o) => /^youtube$/i.test(o.label.trim())));
    channels = {
      table: chTable.id,
      name: chTable.primaryField,
      followers: followers(chTable)!.id,
      platform: platform ? { field: platform.id, option: opts(platform).find((o) => /^youtube$/i.test(o.label.trim()))!.id, multiple: !!(platform as { multiple?: boolean }).multiple } : undefined,
      text: chTable.fields.filter((f) => f.type === "text" || (f.type as string) === "url").map((f) => f.id),
    };
  }

  return {
    posts: {
      table: t.id,
      title,
      url: hit!.url.id,
      views: hit!.views.id,
      likes: num(/^likes?$/),
      comments: num(/^comments?$/),
      published: published?.id,
      publishedType: published?.type as "date" | "datetime" | undefined,
      stage: stageField ? { field: stageField.id, option: opts(stageField).find((o) => /^(published|posted|live)$/i.test(o.label.trim()))!.id } : undefined,
      format: formatField && short ? { field: formatField.id, short: short.id, long: long?.id } : undefined,
      channels: linked && chTable ? { field: linked.f.id, multiple: !!(linked.f as { multiple?: boolean }).multiple } : undefined,
    },
    channels,
  };
}

export type Rec = { id: string; data: Record<string, unknown> };

export interface ChannelInfo {
  title: string;
  handle: string | null;
  id: string | null;
  subscribers: number | null;
}

/** The channel record that stands for this YouTube channel, if one can be told apart. */
export function findChannelRecord(t: NonNullable<PostTables["channels"]>, records: Rec[], ch: ChannelInfo): Rec | null {
  const isYoutube = (r: Rec) => {
    if (!t.platform) return false;
    const v = r.data[t.platform.field];
    return Array.isArray(v) ? v.includes(t.platform.option) : v === t.platform.option;
  };
  const texts = (r: Rec) => t.text.map((f) => r.data[f]).filter((v): v is string => typeof v === "string").map((v) => v.toLowerCase());
  const handle = ch.handle?.toLowerCase().replace(/^@?/, "@");
  const mentions = (r: Rec) => texts(r).some((v) => (handle && v.includes(handle)) || (ch.id && v.includes(ch.id.toLowerCase())) || v === ch.title.toLowerCase());
  const yt = records.filter((r) => isYoutube(r) || texts(r).some((v) => v.includes("youtube.com") || v.includes("youtu.be")));
  return yt.find(mentions) ?? (yt.length === 1 ? yt[0] : null) ?? records.find(mentions) ?? null;
}

export interface PostPlan {
  update: { id: string; data: Record<string, unknown> }[];
  create: Record<string, unknown>[];
}

const norm = (s: unknown) => (typeof s === "string" ? s.trim().toLowerCase().replace(/\s+/g, " ") : "");

/**
 * What to change: numbers on posts that already link to a video (or were uploaded from a post, or
 * share its title and have no link yet), and a new post for every other upload.
 */
export function planPosts(t: PostTables, records: Rec[], videos: VideoStats[], o: { channelRecord?: string | null; uploadedFrom?: Map<string, string> } = {}): PostPlan {
  const p = t.posts;
  const byVideo = new Map<string, Rec>();
  for (const r of records) {
    const v = videoIdFrom(r.data[p.url]);
    if (v && !byVideo.has(v)) byVideo.set(v, r);
  }
  const byId = new Map(records.map((r) => [r.id, r]));
  const unlinkedByTitle = new Map<string, Rec>();
  for (const r of records) if (!videoIdFrom(r.data[p.url]) && norm(r.data[p.title]) && !unlinkedByTitle.has(norm(r.data[p.title]))) unlinkedByTitle.set(norm(r.data[p.title]), r);

  const isPublic = (v: VideoStats) => v.privacy === null || v.privacy === "public";
  const numbers = (v: VideoStats) => {
    const d: Record<string, unknown> = { [p.views]: v.views };
    if (p.likes) d[p.likes] = v.likes;
    if (p.comments) d[p.comments] = v.comments;
    return d;
  };
  const extras = (v: VideoStats, r: Rec | null) => {
    const d: Record<string, unknown> = {};
    if (p.published && v.publishedAt && (!r || r.data[p.published] == null || r.data[p.published] === "")) d[p.published] = p.publishedType === "date" ? v.publishedAt.slice(0, 10) : v.publishedAt;
    if (p.stage && isPublic(v) && (!r || r.data[p.stage.field] !== p.stage.option)) d[p.stage.field] = p.stage.option;
    if (p.format && v.seconds !== null && (!r || r.data[p.format.field] == null || r.data[p.format.field] === "")) {
      const pick = v.seconds <= 180 ? p.format.short : p.format.long;
      if (pick) d[p.format.field] = pick;
    }
    if (p.channels && o.channelRecord) {
      const cur = r?.data[p.channels.field];
      const has = Array.isArray(cur) ? cur.includes(o.channelRecord) : cur === o.channelRecord;
      if (!has && (p.channels.multiple || cur == null || cur === "")) d[p.channels.field] = p.channels.multiple ? [...(Array.isArray(cur) ? cur : []), o.channelRecord] : o.channelRecord;
    }
    return d;
  };

  const plan: PostPlan = { update: [], create: [] };
  const used = new Set<string>();
  for (const v of videos) {
    let r = byVideo.get(v.id) ?? null;
    let link = false;
    if (!r) {
      const fromUpload = o.uploadedFrom?.get(v.id);
      const viaUpload = fromUpload ? byId.get(fromUpload) : undefined;
      const viaTitle = unlinkedByTitle.get(norm(v.title));
      r = (viaUpload && !videoIdFrom(viaUpload.data[p.url]) ? viaUpload : null) ?? viaTitle ?? null;
      link = !!r;
    }
    if (r && used.has(r.id)) r = null;
    if (r) {
      used.add(r.id);
      // Its stage moves to Published only once the video is public (a scheduled one stays as it is).
      const change: Record<string, unknown> = { ...extras(v, r), ...numbers(v) };
      if (link) change[p.url] = videoUrl(v.id);
      const diff = Object.fromEntries(Object.entries(change).filter(([k, val]) => JSON.stringify(r!.data[k] ?? null) !== JSON.stringify(val)));
      if (Object.keys(diff).length) plan.update.push({ id: r.id, data: diff });
    } else if (isPublic(v)) {
      // Private and unlisted videos (drafts, scheduled ones) get a post only once they're public.
      plan.create.push({ [p.title]: (v.title || "YouTube video").slice(0, 500), [p.url]: videoUrl(v.id), ...extras(v, null), ...numbers(v) });
    }
  }
  return plan;
}
