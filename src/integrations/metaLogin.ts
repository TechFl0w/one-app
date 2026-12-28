/**
 * Instagram API with Unified Login (Tailor Waves Meta app). The owner signs in on Facebook's
 * dialog with our saved Facebook Login for Business configuration (META_IG_CONFIG_ID); we get a
 * code, swap it for a business-integration system-user token (doesn't expire) and read which
 * Instagram professional accounts they shared. All calls go to graph.facebook.com.
 */

export const META_GRAPH = "https://graph.facebook.com/v26.0";

/** Webhook fields each connected Instagram account is subscribed to. */
export const INSTAGRAM_WEBHOOK_FIELDS = ["messages", "messaging_postbacks", "comments"] as const;

export class MetaError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message);
  }
}

export const metaAppId = () => process.env.NEXT_PUBLIC_META_APP_ID ?? "";
export const instagramLoginConfigured = () => !!(metaAppId() && process.env.META_APP_SECRET && process.env.META_IG_CONFIG_ID);

/** Facebook's sign-in dialog for our configuration. No scope: the permissions live in the configuration. */
export function instagramLoginUrl(v: { appId: string; configId: string; redirectUri: string; state: string }): string {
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

/** Swaps the dialog's code for the token, with our app id and secret (server side only). */
export async function exchangeInstagramCode(code: string, redirectUri: string, f: Fetch = fetch): Promise<string> {
  const q = new URLSearchParams({ client_id: metaAppId(), client_secret: process.env.META_APP_SECRET ?? "", redirect_uri: redirectUri, code });
  const t = await graph<{ access_token?: string }>(f, `${META_GRAPH}/oauth/access_token?${q}`);
  if (!t.access_token) throw new MetaError("Meta gave no access token");
  return t.access_token;
}

export type InstagramAccount = { id: string; username: string | null; name: string | null };

/** The Instagram accounts the owner shared in the dialog (not /me: that's the system user). */
export async function sharedInstagramAccounts(token: string, f: Fetch = fetch): Promise<InstagramAccount[]> {
  const out: InstagramAccount[] = [];
  let url: string | null = `${META_GRAPH}/me/assigned_instagram_accounts?fields=id,username,name&limit=50`;
  for (let page = 0; url && page < 5; page++) {
    const r: { data?: { id: string; username?: string; name?: string }[]; paging?: { next?: string } } = await graph(f, url, { headers: { authorization: `Bearer ${token}` } });
    for (const a of r.data ?? []) out.push({ id: String(a.id), username: a.username ?? null, name: a.name ?? null });
    url = r.paging?.next ?? null;
  }
  return out;
}

/** Signs the account up for our webhook (messages and comments arrive at /api/webhooks/meta). */
export async function subscribeInstagram(accountId: string, token: string, f: Fetch = fetch): Promise<void> {
  const body = new URLSearchParams({ subscribed_fields: INSTAGRAM_WEBHOOK_FIELDS.join(",") });
  const r = await graph<{ success?: boolean }>(f, `${META_GRAPH}/${encodeURIComponent(accountId)}/subscribed_apps`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body });
  if (!r.success) throw new MetaError("Meta didn’t confirm the webhook subscription");
}
