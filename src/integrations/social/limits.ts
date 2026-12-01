import type { PostLimits } from "./types";

export interface DraftMedia {
  mime: string;
}

/**
 * What stops a post going to a network, in plain words (empty when it's fine). Checked in the
 * composer as the owner types, and again on the server before anything is sent.
 */
export function postProblems(limits: PostLimits, name: string, p: { text: string; link?: string | null; media: DraftMedia[] }): string[] {
  const out: string[] = [];
  const videos = p.media.filter((m) => m.mime.startsWith("video/")).length;
  const photos = p.media.length - videos;
  const chars = p.text.trim().length + (p.link && !p.text.includes(p.link) ? p.link.length + 2 : 0);
  if (!p.text.trim() && !p.media.length) out.push("Write something or add a photo");
  if (chars > limits.maxChars) out.push(`${name} allows ${limits.maxChars.toLocaleString("en")} characters (this is ${chars.toLocaleString("en")})`);
  if (limits.needsMedia && !p.media.length) out.push(`${name} needs a photo or video`);
  if (videos && !limits.video) out.push(`${name} posts from here can’t have a video`);
  if (videos > 1) out.push("Only one video per post");
  if (photos > limits.maxPhotos) out.push(`${name} takes ${limits.maxPhotos === 1 ? "one photo" : `up to ${limits.maxPhotos} photos`}`);
  if (videos && photos && !limits.mixed) out.push(`${name} can’t mix photos and a video`);
  return out;
}
