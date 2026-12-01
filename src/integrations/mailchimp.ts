import { createHash } from "node:crypto";
import type { Blueprint, Table } from "@/schema/blueprint";

/**
 * Mailchimp, over plain HTTPS (no SDK): sign-in links, tokens, audiences, and keeping a
 * business's clients in one audience. Pure functions plus a small fetch wrapper, so it's testable.
 * Mailchimp's OAuth tokens don't expire; each account lives in one data centre (`api_endpoint`).
 */

export const mailchimpConfigured = () => !!(process.env.MAILCHIMP_CLIENT_ID && process.env.MAILCHIMP_CLIENT_SECRET);

const LOGIN = "https://login.mailchimp.com/oauth2";

/** Mailchimp's sign-in page; `state` comes back to the callback unchanged. */
export function authUrl(redirectUri: string, state: string): string {
  const q = new URLSearchParams({ response_type: "code", client_id: process.env.MAILCHIMP_CLIENT_ID ?? "", redirect_uri: redirectUri, state });
  return `${LOGIN}/authorize?${q}`;
}

export class MailchimpError extends Error {
  /** The owner removed access: they need to connect again. */
  constructor(message: string, readonly revoked = false) {
    super(message);
  }
}

export async function exchangeCode(code: string, redirectUri: string, fetcher: typeof fetch = fetch): Promise<string> {
  const r = await fetcher(`${LOGIN}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", client_id: process.env.MAILCHIMP_CLIENT_ID ?? "", client_secret: process.env.MAILCHIMP_CLIENT_SECRET ?? "", redirect_uri: redirectUri, code }),
  });
  const json = (await r.json().catch(() => ({}))) as { access_token?: string; error?: string; error_description?: string };
  if (!r.ok || !json.access_token) throw new MailchimpError(json.error_description ?? json.error ?? `Mailchimp said ${r.status}`);
  return json.access_token;
}

export interface Account {
  /** Data centre, e.g. "us21". */
  dc: string;
  /** Base for API calls, e.g. https://us21.api.mailchimp.com. */
  apiEndpoint: string;
  accountName: string | null;
  email: string | null;
}

/** Which data centre the account is in (every API call goes there) and whose account it is. */
export async function accountMetadata(token: string, fetcher: typeof fetch = fetch): Promise<Account> {
  const r = await fetcher(`${LOGIN}/metadata`, { headers: { authorization: `OAuth ${token}`, accept: "application/json" } });
  if (!r.ok) throw new MailchimpError(`Couldn’t read the Mailchimp account (${r.status})`, r.status === 401);
  const j = (await r.json()) as { dc?: string; api_endpoint?: string; accountname?: string; login?: { login_email?: string; email?: string } };
  const endpoint = j.api_endpoint ?? (j.dc ? `https://${j.dc}.api.mailchimp.com` : "");
  // Only ever call Mailchimp's own API hosts with the token.
  if (!/^https:\/\/[a-z0-9-]+\.api\.mailchimp\.com$/.test(endpoint)) throw new MailchimpError("Mailchimp didn’t say where the account lives");
  return { dc: j.dc ?? endpoint.slice(8).split(".")[0], apiEndpoint: endpoint, accountName: j.accountname ?? null, email: j.login?.login_email ?? j.login?.email ?? null };
}

/** Mailchimp's member id: the MD5 of the lowercase email address. */
export const subscriberHash = (email: string) => createHash("md5").update(email.trim().toLowerCase()).digest("hex");

async function api(token: string, endpoint: string, path: string, init: RequestInit = {}, fetcher: typeof fetch = fetch) {
  const r = await fetcher(`${endpoint}/3.0${path}`, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) } });
  if (r.status === 401) throw new MailchimpError("Mailchimp access was removed — connect again", true);
  return r;
}

/** Mailchimp's own words for an error ("Your merge fields were invalid", "… is in a compliance state"). */
async function mailchimpMessage(r: Response): Promise<string> {
  const j = (await r.json().catch(() => null)) as { title?: string; detail?: string } | null;
  return `${j?.detail ?? j?.title ?? r.statusText ?? "error"}`.trim() || `error ${r.status}`;
}

export interface Audience {
  id: string;
  name: string;
  members: number;
}

export async function listAudiences(token: string, endpoint: string, fetcher?: typeof fetch): Promise<Audience[]> {
  const r = await api(token, endpoint, "/lists?count=100&fields=lists.id,lists.name,lists.stats.member_count", {}, fetcher);
  if (!r.ok) throw new MailchimpError(`Couldn’t load your audiences: ${await mailchimpMessage(r)}`);
  const j = (await r.json()) as { lists?: { id: string; name: string; stats?: { member_count?: number } }[] };
  return (j.lists ?? []).map((l) => ({ id: l.id, name: l.name, members: l.stats?.member_count ?? 0 }));
}

// ---------- which clients go to Mailchimp ----------

/** The business's people with an email: which table, and which fields hold name, email and marketing consent. */
export interface ContactSource {
  table: string;
  label: string;
  email: string;
  name?: string;
  /** A tick box meaning "agreed to marketing emails", when the table has one. */
  consent?: string;
}

const PEOPLE = /\b(clients?|customers?|contacts?|guests?|patients?|students?|tenants?|renters?|leads?)\b/i;
const PEOPLE_ID = /^tbl_(client|customer|contact|guest|patient|student|tenant|renter|lead)/;
/** A tick box about marketing ("OK to email offers", "Newsletter"), not any consent (photo consent isn't). */
const CONSENT = /marketing|newsletter|mailing.?list|promotion|\boffers\b/i;

/** The clients table and its email/name/consent fields, or null when the setup has none. */
export function contactSource(bp: Blueprint): ContactSource | null {
  const byId = (id: string | undefined) => bp.tables.find((t) => t.id === id);
  const emailOf = (t: Table, preferred?: string) => (preferred && t.fields.some((f) => f.id === preferred && f.type === "email") ? preferred : t.fields.find((f) => f.type === "email")?.id);
  const make = (t: Table | undefined, name?: string, email?: string): ContactSource | null => {
    const e = t && emailOf(t, email);
    if (!t || !e) return null;
    const n = name && t.fields.some((f) => f.id === name) ? name : (t.primaryField ?? t.fields.find((f) => f.type === "text")?.id);
    const consent = t.fields.find((f) => f.type === "checkbox" && (CONSENT.test(f.label) || CONSENT.test(f.id)))?.id;
    return { table: t.id, label: t.label, email: e, ...(n ? { name: n } : {}), ...(consent ? { consent } : {}) };
  };
  const sc = bp.scheduling?.clients;
  const site = bp.site?.contact;
  return (
    (sc && make(byId(sc.table), sc.name, sc.email)) ||
    (site && make(byId(site.table), site.name, site.email)) ||
    make(bp.tables.find((t) => (PEOPLE.test(t.label) || PEOPLE_ID.test(t.id)) && t.fields.some((f) => f.type === "email"))) ||
    null
  );
}

/** "Only clients who agreed to marketing" (the safe default) or "everyone with an email". */
export type AudienceMode = "consent" | "everyone";

export interface MemberPayload {
  email_address: string;
  /** Only used when the person isn't in the audience yet: an unsubscribed person stays unsubscribed. */
  status_if_new: "subscribed";
  merge_fields: { FNAME?: string; LNAME?: string };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Splits "Ana María Lima" into first and last name for Mailchimp's FNAME / LNAME. */
export function splitName(name: unknown): { FNAME?: string; LNAME?: string } {
  if (typeof name !== "string" || !name.trim()) return {};
  const [first, ...rest] = name.trim().split(/\s+/);
  return { FNAME: first.slice(0, 255), ...(rest.length ? { LNAME: rest.join(" ").slice(0, 255) } : {}) };
}

/** Did this client agree to marketing? Without a consent field, only "everyone" mode lets them through. */
export function mayMarketTo(src: ContactSource, data: Record<string, unknown>, mode: AudienceMode): boolean {
  if (src.consent) return data[src.consent] === true;
  return mode === "everyone";
}

/**
 * What to send Mailchimp for one client record, or why it's skipped. With a consent field, that
 * tick always decides (even in "everyone" mode: an explicit "no" is respected).
 */
export function memberFor(src: ContactSource, data: Record<string, unknown>, mode: AudienceMode): { member: MemberPayload } | { skip: "no_email" | "no_consent" } {
  const raw = data[src.email];
  const email = typeof raw === "string" ? raw.trim() : "";
  if (!EMAIL_RE.test(email)) return { skip: "no_email" };
  if (!mayMarketTo(src, data, mode)) return { skip: "no_consent" };
  return { member: { email_address: email, status_if_new: "subscribed", merge_fields: splitName(src.name ? data[src.name] : undefined) } };
}

/** A client's tick went from yes to no: they're unsubscribed in Mailchimp (if they're there). */
export function withdrewConsent(src: ContactSource, before: Record<string, unknown> | null, after: Record<string, unknown> | null): boolean {
  return !!src.consent && !!before && !!after && before[src.consent] === true && after[src.consent] !== true;
}

/** Adds the client, or updates their name; never changes the status of someone already there. */
export async function upsertMember(token: string, endpoint: string, listId: string, m: MemberPayload, fetcher?: typeof fetch): Promise<void> {
  const r = await api(token, endpoint, `/lists/${encodeURIComponent(listId)}/members/${subscriberHash(m.email_address)}`, { method: "PUT", body: JSON.stringify(m) }, fetcher);
  if (r.ok) return;
  // Mailchimp keeps people who were deleted or reported spam out; that's theirs to decide.
  const why = await mailchimpMessage(r);
  if (r.status === 400 && /forgotten|permanently deleted|compliance state|fake or invalid/i.test(why)) return;
  throw new MailchimpError(`Couldn’t add ${m.email_address}: ${why}`);
}

/** Marks a member unsubscribed; someone who isn't in the audience is fine. */
export async function unsubscribeMember(token: string, endpoint: string, listId: string, email: string, fetcher?: typeof fetch): Promise<void> {
  const r = await api(token, endpoint, `/lists/${encodeURIComponent(listId)}/members/${subscriberHash(email)}`, { method: "PATCH", body: JSON.stringify({ status: "unsubscribed" }) }, fetcher);
  if (!r.ok && r.status !== 404) throw new MailchimpError(`Couldn’t unsubscribe ${email}: ${await mailchimpMessage(r)}`);
}

/**
 * Sends many members, a few at a time (Mailchimp allows 10 connections per account). Returns how
 * many went through and the distinct errors. Stops at the first revoked-access error.
 */
export async function upsertMembers(token: string, endpoint: string, listId: string, members: MemberPayload[], opts: { concurrency?: number; fetcher?: typeof fetch } = {}): Promise<{ sent: number; errors: string[] }> {
  const errors = new Set<string>();
  let sent = 0;
  let next = 0;
  let revoked: MailchimpError | null = null;
  const worker = async () => {
    while (next < members.length && !revoked) {
      const m = members[next++];
      try {
        await upsertMember(token, endpoint, listId, m, opts.fetcher);
        sent++;
      } catch (e) {
        if (e instanceof MailchimpError && e.revoked) revoked = e;
        else errors.add(e instanceof Error ? e.message.slice(0, 300) : "Mailchimp error");
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 5, Math.max(members.length, 1)) }, worker));
  if (revoked) throw revoked;
  return { sent, errors: [...errors] };
}
