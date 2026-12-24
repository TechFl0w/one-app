import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The private preview link of a hidden website: /s/<slug>?preview=<key>. Anyone with the link can
 * look at the whole site before it is published (an owner sends it to a client, say); nobody else
 * can. The key is worked out from the business id with a server secret, so nothing is stored and
 * nothing in the setup gives it away. Once the site is published the link simply shows the live site.
 */
const LABEL = "tailorwaves:site-preview:v1";

function secret(): string | null {
  return process.env.SUPABASE_SECRET_KEY || process.env.CLERK_SECRET_KEY || null;
}

export function sitePreviewKey(businessId: string): string | null {
  const s = secret();
  if (!s || !businessId) return null;
  return createHmac("sha256", s).update(`${LABEL}:${businessId}`).digest("base64url").slice(0, 32);
}

export function isSitePreviewKey(businessId: string, key: string | undefined | null): boolean {
  const want = sitePreviewKey(businessId);
  if (!want || !key || key.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(key), Buffer.from(want));
}

/** The cookie that keeps the preview open on every page of /s/<slug> after the link is opened. */
export const SITE_PREVIEW_COOKIE = "tw_site_preview";

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");

export function sitePreviewUrl(slug: string, businessId: string): string | null {
  const key = sitePreviewKey(businessId);
  return key ? `${appUrl()}/s/${slug}?preview=${key}` : null;
}
