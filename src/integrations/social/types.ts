/**
 * Social accounts the owner connects (sign in once), then posts to and reads stats from, inside
 * the app. One file per network; each speaks plain HTTPS (no SDKs) so it's testable with a fake fetch.
 */

export type SocialProvider = "google" | "facebook" | "instagram" | "tiktok" | "linkedin";
export const SOCIAL_PROVIDERS: SocialProvider[] = ["google", "instagram", "facebook", "tiktok", "linkedin"];

/** What a sign-in gives back: tokens for the person who signed in. */
export interface GrantTokens {
  accessToken: string;
  refreshToken?: string | null;
  /** Seconds until the access token expires; null when it doesn't. */
  expiresIn?: number | null;
  refreshExpiresIn?: number | null;
  /** Provider-specific extras from the sign-in (TikTok's open_id, Instagram's user id). */
  extra?: Record<string, string>;
}

/** One postable thing behind a sign-in: a Google location, a Facebook Page, a LinkedIn page… */
export interface FoundAccount {
  externalId: string;
  name: string;
  handle?: string | null;
  pictureUrl?: string | null;
  url?: string | null;
  /** The token to use for this account (Facebook Pages have their own). */
  accessToken: string;
  refreshToken?: string | null;
  expiresIn?: number | null;
  refreshExpiresIn?: number | null;
  meta?: Record<string, unknown>;
}

/** A connected account, as the provider code needs it. */
export interface AccountRef {
  externalId: string;
  accessToken: string;
  meta: Record<string, unknown>;
}

export interface PostMedia {
  /** A link the network can download the file from (valid for at least an hour). */
  url: string;
  mime: string;
  /** For networks that need the bytes uploaded (LinkedIn). */
  fetchBytes?: () => Promise<ArrayBuffer>;
}

export interface PostInput {
  text: string;
  link?: string | null;
  media: PostMedia[];
}

export type PublishResult =
  | { status: "done"; id: string; url?: string | null; note?: string }
  /** The network is still processing (videos): `ref` is passed to `check` later. */
  | { status: "processing"; ref: string; note?: string };

export type CheckResult = PublishResult | { status: "failed"; error: string };

export interface StatMetric {
  key: string;
  label: string;
  value: number;
}

export interface AccountStats {
  followers: number | null;
  /** Totals over the last 28 days, where the network gives them. */
  metrics: StatMetric[];
  /** Why there's nothing (e.g. LinkedIn personal profiles have no stats). */
  note?: string;
}

export interface Refreshed {
  accessToken: string;
  refreshToken?: string | null;
  expiresIn?: number | null;
  refreshExpiresIn?: number | null;
}

export interface SocialProviderDef {
  id: SocialProvider;
  name: string;
  /** What can be posted, for the composer and checks. */
  limits: PostLimits;
  configured(): boolean;
  /** Secret used to sign the sign-in round trip. */
  secret(): string;
  authUrl(redirectUri: string, state: string): string;
  exchange(code: string, redirectUri: string, f?: typeof fetch): Promise<GrantTokens>;
  /** Everything this sign-in can post to. */
  accounts(t: GrantTokens, f?: typeof fetch): Promise<FoundAccount[]>;
  /** A fresh access token, when the network's tokens expire. */
  refresh?(refreshToken: string | null, accessToken: string, f?: typeof fetch): Promise<Refreshed>;
  publish(a: AccountRef, p: PostInput, f?: typeof fetch): Promise<PublishResult>;
  check?(a: AccountRef, ref: string, f?: typeof fetch): Promise<CheckResult>;
  stats(a: AccountRef, f?: typeof fetch): Promise<AccountStats>;
}

export interface PostLimits {
  maxChars: number;
  /** Needs at least one photo or video (Instagram, TikTok). */
  needsMedia: boolean;
  maxPhotos: number;
  video: boolean;
  /** Photos and a video in the same post. */
  mixed: boolean;
}

export class SocialError extends Error {
  /** Access was removed or ran out for good: the owner needs to connect again. */
  constructor(message: string, readonly reconnect = false) {
    super(message);
  }
}

/** JSON from a response, or a SocialError with the network's own words. */
export async function json<T>(r: Response, what: string): Promise<T> {
  const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (r.ok && !body.error) return body as T;
  const err = body.error as { message?: string; error_user_msg?: string; code?: number | string; type?: string } | string | undefined;
  const msg =
    (typeof err === "object" && (err?.error_user_msg || err?.message)) ||
    (body.error_description as string) ||
    (body.message as string) ||
    (typeof err === "string" ? err : "") ||
    `${r.status} ${r.statusText}`;
  const code = typeof err === "object" ? err?.code : undefined;
  const reconnect = r.status === 401 || code === 190 || code === "access_token_invalid" || code === "access_token_expired" || err === "invalid_grant";
  throw new SocialError(`${what}: ${String(msg).trim()}`, reconnect);
}

export const isVideo = (m: { mime: string }) => m.mime.startsWith("video/");
export const days = (n: number) => n * 86_400_000;
export const sum = (xs: (number | null | undefined)[]) => xs.reduce<number>((a, b) => a + (Number(b) || 0), 0);
