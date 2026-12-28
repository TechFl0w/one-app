import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Meta webhooks (Instagram, Messenger and Page) for the Tailor Waves Meta app.
 * WhatsApp doesn't come here: it runs through Twilio (/api/webhooks/twilio).
 */

/**
 * Meta's subscribe handshake: GET ?hub.mode=subscribe&hub.verify_token=…&hub.challenge=….
 * Returns the challenge to echo back, or null when the token doesn't match.
 */
export function verifySubscription(params: URLSearchParams, verifyToken: string | undefined): string | null {
  // A value pasted into Vercel can carry a stray space or newline; Meta's field doesn't.
  const want = verifyToken?.trim();
  if (!want) return null;
  if (params.get("hub.mode") !== "subscribe") return null;
  const given = (params.get("hub.verify_token") ?? "").trim();
  if (!sameText(given, want)) return null;
  return params.get("hub.challenge");
}

/**
 * Why a subscribe handshake was refused, in words that never show the token: shown to whoever runs
 * "Verify and save" (or tests the link) so a missing variable and a mismatch can be told apart.
 */
export function subscriptionProblem(params: URLSearchParams, verifyToken: string | undefined): string | null {
  if (!verifyToken?.trim()) return "META_WEBHOOK_VERIFY_TOKEN isn't set on this deployment (set it, then redeploy)";
  if (params.get("hub.mode") !== "subscribe") return "hub.mode must be subscribe";
  if (!params.has("hub.challenge")) return "hub.challenge is missing";
  const given = (params.get("hub.verify_token") ?? "").trim();
  if (!given) return "hub.verify_token is missing";
  if (verifySubscription(params, verifyToken) === null) return `hub.verify_token doesn't match META_WEBHOOK_VERIFY_TOKEN (the token sent has ${given.length} characters)`;
  return null;
}

/** Every event POST is signed with the app secret: X-Hub-Signature-256: sha256=<hex of HMAC-SHA256(raw body)>. */
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  return sameText(header.slice("sha256=".length), expected);
}

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export type MetaObject = "instagram" | "page";

/** One row per entry: which account it's for and which kinds of change it carries. */
export type MetaEventRow = { object: MetaObject; account_id: string; fields: string[]; payload: unknown };

/** Splits a webhook body into one row per entry (an Instagram account or a Page). Unknown objects are dropped. */
export function eventRows(body: unknown): MetaEventRow[] {
  if (!body || typeof body !== "object") return [];
  const { object, entry } = body as { object?: unknown; entry?: unknown };
  if (object !== "instagram" && object !== "page") return [];
  if (!Array.isArray(entry)) return [];
  const rows: MetaEventRow[] = [];
  for (const e of entry) {
    if (!e || typeof e !== "object") continue;
    const id = (e as { id?: unknown }).id;
    if (typeof id !== "string" && typeof id !== "number") continue;
    const fields = new Set<string>();
    const changes = (e as { changes?: unknown }).changes;
    if (Array.isArray(changes)) for (const c of changes) if (c && typeof (c as { field?: unknown }).field === "string") fields.add((c as { field: string }).field);
    // Messages (Messenger and Instagram) arrive as `messaging`, not `changes`.
    if (Array.isArray((e as { messaging?: unknown }).messaging)) fields.add("messages");
    rows.push({ object, account_id: String(id), fields: [...fields].sort(), payload: e });
  }
  return rows;
}
