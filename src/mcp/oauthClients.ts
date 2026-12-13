/**
 * Sign-in details (an OAuth client ID and secret) for AI apps that won't register themselves, like Muse.
 * Each is a Clerk OAuth application named after the business, so Clerk itself is the list: no table,
 * and owners never see Clerk.
 */
const PREFIX = "Tailor Waves · ";

/** Clerk's name for a business's client: "Tailor Waves · Muse · <businessId>". */
export const oauthClientName = (label: string, businessId: string) => `${PREFIX}${label.replace(/·/g, "-").trim().slice(0, 60)} · ${businessId}`;

/** The label of a client that belongs to this business, or null when it isn't one of its clients. */
export function oauthClientLabel(name: string, businessId: string): string | null {
  const end = ` · ${businessId}`;
  return name.startsWith(PREFIX) && name.endsWith(end) ? name.slice(PREFIX.length, -end.length) : null;
}

/** Most clients a business can have at once. */
export const MAX_OAUTH_CLIENTS = 10;

/** A callback (redirect) address an app gave: https, a real host, no fragment. Returns it cleaned, or null. */
export function cleanCallbackUrl(input: string): string | null {
  try {
    const u = new URL(input.trim());
    if (u.protocol !== "https:" || !u.hostname.includes(".") || u.hash || u.username || u.password || u.href.length > 500) return null;
    return u.href;
  } catch {
    return null;
  }
}
