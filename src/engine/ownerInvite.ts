import { createHash, randomBytes } from "node:crypto";
import { isEmail, safeDisplayName, safeSubject, type EmailDomains } from "@/email/compose";

/**
 * Shop-owner invites (pure parts). A platform admin builds a business for a shop, then invites its
 * owner by email; the owner opens the link, signs in as themselves and becomes the owner. The
 * admin stays signed in to their own account the whole time. Server side: src/server/ownerInvites.ts.
 */

export const INVITE_VALID_DAYS = 14;
export const DEFAULT_FREE_DAYS = 30;

/** 32 random bytes, URL-safe. Only the email carries it; the database keeps its hash. */
export const newInviteToken = () => randomBytes(32).toString("base64url");
export const hashInviteToken = (token: string) => createHash("sha256").update(token).digest("hex");
/** Tokens we hand out look like this; anything else is refused before touching the database. */
export const isInviteToken = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);

export const normalizeEmail = (s: string) => s.trim().toLowerCase();

export interface InviteInput {
  businessId: string;
  email: string;
  ownerName?: string;
  keepInviterAs: "admin" | "none";
  freeDays: number;
}

/** Checks what the admin typed; returns the cleaned input or the first problem, in words. */
export function parseInviteInput(raw: { businessId?: unknown; email?: unknown; ownerName?: unknown; keepInviterAs?: unknown; freeDays?: unknown }): { ok: true; value: InviteInput } | { ok: false; error: string } {
  const businessId = String(raw.businessId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) return { ok: false, error: "Pick the shop to invite them to." };
  const email = normalizeEmail(String(raw.email ?? ""));
  if (!isEmail(email) || email.length > 254) return { ok: false, error: "Enter the owner’s email address." };
  const name = String(raw.ownerName ?? "").replace(/[\r\n]+/g, " ").trim();
  if (name.length > 80) return { ok: false, error: "Keep the owner’s name under 80 characters." };
  const keepInviterAs = raw.keepInviterAs === "none" ? "none" : "admin";
  const days = raw.freeDays === undefined || raw.freeDays === "" ? DEFAULT_FREE_DAYS : Number(raw.freeDays);
  if (!Number.isInteger(days) || days < 0 || days > 90) return { ok: false, error: "Free days must be a whole number from 0 to 90." };
  return { ok: true, value: { businessId, email, ownerName: name || undefined, keepInviterAs, freeDays: days } };
}

export interface InviteRow {
  id: string;
  business_id: string;
  email: string;
  owner_name: string | null;
  /** owner (shop handover from the control center), or admin / staff (Settings › Team). Older rows: owner. */
  role?: "owner" | "admin" | "staff";
  free_days: number;
  created_at: string;
  expires_at: string;
  sent_at: string | null;
  send_error: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
}

export type InviteState = "accepted" | "revoked" | "expired" | "not_sent" | "sent";

export function inviteState(r: Pick<InviteRow, "accepted_at" | "revoked_at" | "expires_at" | "sent_at">, now = new Date()): InviteState {
  if (r.accepted_at) return "accepted";
  if (r.revoked_at) return "revoked";
  if (new Date(r.expires_at).getTime() <= now.getTime()) return "expired";
  return r.sent_at ? "sent" : "not_sent";
}

export const INVITE_STATE_LABEL: Record<InviteState, string> = {
  accepted: "Joined",
  revoked: "Cancelled",
  expired: "Expired",
  not_sent: "Not sent",
  sent: "Invited",
};

/** The database's refusal, in words for the person opening the link. */
export function acceptErrorText(message: string): string {
  if (/already used/.test(message)) return "This invite has already been used. Sign in with the email it was sent to.";
  if (/revoked/.test(message)) return "This invite was cancelled. Ask for a new one.";
  if (/expired/.test(message)) return "This invite has expired. Ask for a new one.";
  if (/wrong email/.test(message)) return "This invite was sent to a different email address. Sign out and open the link again.";
  return "This invite link doesn’t work. Ask for a new one.";
}

export const inviteUrl = (appUrl: string, token: string) => `${appUrl.replace(/\/$/, "")}/invite/${token}`;

/** The invite email: plain text, from Tailor Waves, replies to the admin who sent it. */
export function inviteEmail(opts: { to: string; businessName: string; ownerName?: string | null; inviterName?: string | null; replyTo?: string | null; link: string; freeDays: number; domains: EmailDomains }) {
  const hi = opts.ownerName ? `Hi ${opts.ownerName.split(" ")[0]},` : "Hi,";
  const from = opts.inviterName ? `${opts.inviterName} set up` : "We set up";
  const free = opts.freeDays > 0 ? `It’s free for the first ${opts.freeDays === 30 ? "month" : `${opts.freeDays} days`}, starting when you open it. Nothing is charged unless you choose a plan later.\n\n` : "";
  const text =
    `${hi}\n\n` +
    `${from} ${opts.businessName} on Tailor Waves for you. Open it with this link:\n\n${opts.link}\n\n` +
    `You’ll sign in with this email address (${opts.to}). No password needed.\n\n` +
    free +
    `The link works for ${INVITE_VALID_DAYS} days and only for you, so please don’t forward it.\n\n` +
    `Tailor Waves`;
  return {
    from: `"Tailor Waves" <hello@${opts.domains.send}>`,
    to: opts.to,
    ...(opts.replyTo && isEmail(opts.replyTo) ? { replyTo: opts.replyTo } : {}),
    subject: safeSubject(`${safeDisplayName(opts.businessName)} is ready for you on Tailor Waves`),
    text,
  };
}
