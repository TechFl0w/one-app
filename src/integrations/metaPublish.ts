/**
 * Posting to a business's Facebook Page (pages_manage_posts) and Instagram account
 * (instagram_content_publish) through the Tailor Waves Meta app. Photos go by a short-lived link to
 * the business's own file, which Meta fetches while the call runs.
 */
import { META_GRAPH, MetaError } from "@/integrations/metaLogin";

type Fetch = typeof fetch;

async function graph<T>(f: Fetch, url: string, init?: RequestInit): Promise<T> {
  const res = await f(url, init);
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_user_msg?: string } } & T;
  if (!res.ok || body.error) throw new MetaError(body.error?.error_user_msg ?? body.error?.message ?? `Meta answered ${res.status}`, body.error?.code);
  return body;
}

const post = (token: string, fields: Record<string, string>): RequestInit => ({ method: "POST", headers: { authorization: `Bearer ${token}` }, body: new URLSearchParams(fields) });
const get = (token: string): RequestInit => ({ headers: { authorization: `Bearer ${token}` } });

/** Instagram captions are cut at 2,200 characters and Facebook posts at 63,206; the composer keeps to Instagram's. */
export const MAX_POST_TEXT = 2200;
/** Instagram allows 30 hashtags in a caption. */
export const MAX_HASHTAGS = 30;

export type Published = { id: string; url: string | null };

/** What the composer checks before anything is sent. */
export function postProblems(v: { text: string; link?: string | null; photo: boolean; facebook: boolean; instagram: boolean }): string[] {
  const out: string[] = [];
  const text = v.text.trim();
  if (!v.facebook && !v.instagram) out.push("Pick Facebook, Instagram or both.");
  if (!text && !v.photo && !v.link) out.push("Write something or add a photo.");
  if (text.length > MAX_POST_TEXT) out.push(`Keep it to ${MAX_POST_TEXT.toLocaleString("en-CA")} characters (Instagram’s limit).`);
  if ((text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length > MAX_HASHTAGS) out.push(`Instagram allows ${MAX_HASHTAGS} hashtags at most.`);
  if (v.link && !/^https:\/\/\S+$/.test(v.link)) out.push("The link has to start with https://");
  if (v.instagram && !v.photo) out.push("Instagram posts need a photo.");
  return out;
}

/** Instagram doesn't make links clickable, so the link goes at the end of the caption. */
export function instagramCaption(text: string, link?: string | null): string {
  const t = text.trim();
  return link ? (t ? `${t}\n\n${link}` : link) : t;
}

/** A post on the Page: a photo with its text, or text with an optional link. */
export async function publishToPage(pageId: string, pageToken: string, v: { text: string; link?: string | null; photoUrl?: string | null }, f: Fetch = fetch): Promise<Published> {
  const page = encodeURIComponent(pageId);
  if (v.photoUrl) {
    // A link in a photo post isn't a preview card, so it stays in the text.
    const message = instagramCaption(v.text, v.link);
    const r = await graph<{ id?: string; post_id?: string }>(f, `${META_GRAPH}/${page}/photos`, post(pageToken, { url: v.photoUrl, ...(message ? { message } : {}), published: "true" }));
    const id = r.post_id ?? r.id;
    if (!id) throw new MetaError("Facebook didn’t say the photo was posted");
    return { id, url: await permalink(id, pageToken, "permalink_url", f) };
  }
  const r = await graph<{ id?: string }>(f, `${META_GRAPH}/${page}/feed`, post(pageToken, { message: v.text.trim(), ...(v.link ? { link: v.link } : {}) }));
  if (!r.id) throw new MetaError("Facebook didn’t say the post was made");
  return { id: r.id, url: await permalink(r.id, pageToken, "permalink_url", f) };
}

async function permalink(id: string, token: string, field: "permalink_url" | "permalink", f: Fetch): Promise<string | null> {
  const r = await graph<Record<string, string | undefined>>(f, `${META_GRAPH}/${encodeURIComponent(id)}?fields=${field}`, get(token)).catch(() => null);
  return r?.[field] ?? null;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A photo post on Instagram: make the container, wait until Instagram has fetched the photo, then
 * publish it. Instagram takes JPEG only, between 4:5 and 1.91:1 (the composer prepares it).
 */
export async function publishToInstagram(accountId: string, token: string, v: { caption: string; photoUrl: string }, f: Fetch = fetch, wait = pause): Promise<Published> {
  const acc = encodeURIComponent(accountId);
  const c = await graph<{ id?: string }>(f, `${META_GRAPH}/${acc}/media`, post(token, { image_url: v.photoUrl, ...(v.caption ? { caption: v.caption } : {}) }));
  if (!c.id) throw new MetaError("Instagram didn’t take the photo");
  for (let i = 0; i < 10; i++) {
    const s = await graph<{ status_code?: string; status?: string }>(f, `${META_GRAPH}/${encodeURIComponent(c.id)}?fields=status_code,status`, get(token));
    if (s.status_code === "FINISHED") break;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new MetaError(`Instagram couldn’t use the photo${s.status ? `: ${s.status}` : ""}`);
    if (i === 9) throw new MetaError("Instagram is still working on the photo. Try again in a minute.");
    await wait(1500);
  }
  const p = await graph<{ id?: string }>(f, `${META_GRAPH}/${acc}/media_publish`, post(token, { creation_id: c.id }));
  if (!p.id) throw new MetaError("Instagram didn’t say the post was published");
  return { id: p.id, url: await permalink(p.id, token, "permalink", f) };
}
