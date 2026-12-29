import { isEmail, safeDisplayName, safeSubject, type EmailDomains } from "@/email/compose";
import { INVITE_VALID_DAYS, normalizeEmail } from "./ownerInvite";

/**
 * Who can do what in a shop, and the team invite (pure parts). Roles inside a business:
 * - owner: everything, including the team, billing and deleting the business (one per shop);
 * - admin: runs the business and its setup, but not the team, billing or deleting it;
 * - staff: day-to-day work (records, bookings, messages), not settings or payments, and only the
 *   tables and fields the owner allows (src/engine/staffAccess.ts).
 * The owner manages the team in Settings › Team. Ownership itself moves only through the
 * control center's owner invite. Super admins (Tailor Waves itself) are separate: src/server/superAdmin.ts.
 */

export type TeamRole = "admin" | "staff";
export type Role = "owner" | TeamRole;

export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", admin: "Admin", staff: "Staff" };
export const ROLE_HINT: Record<Role, string> = {
  owner: "Everything, including the team, billing and deleting the shop.",
  admin: "Runs the shop and its setup. Not the team, billing or deleting the shop.",
  staff: "Day-to-day work: clients, bookings and messages. No settings, payments or books, and only what you allow under What staff can see.",
};

export const isTeamRole = (v: unknown): v is TeamRole => v === "admin" || v === "staff";

/** What the owner typed to invite someone: cleaned, or the first problem in words. */
export function parseTeamInvite(raw: { email?: unknown; name?: unknown; role?: unknown }): { ok: true; value: { email: string; name?: string; role: TeamRole } } | { ok: false; error: string } {
  const email = normalizeEmail(String(raw.email ?? ""));
  if (!isEmail(email) || email.length > 254) return { ok: false, error: "Enter their email address." };
  const name = String(raw.name ?? "").replace(/[\r\n]+/g, " ").trim();
  if (name.length > 80) return { ok: false, error: "Keep the name under 80 characters." };
  if (!isTeamRole(raw.role)) return { ok: false, error: "Pick Admin or Staff." };
  return { ok: true, value: { email, ...(name ? { name } : {}), role: raw.role } };
}

/**
 * Whether `actor` may change `target`'s access. Only the owner manages the team; nobody changes
 * the owner here (ownership moves by invite) or their own access (no locking yourself out).
 * Whoever created the shop always stays at least an admin: nobody else can remove them or make
 * them staff (they can still step away themselves, e.g. when they hand the shop to its owner).
 */
export function teamChangeAllowed(p: { actorRole: Role | null; targetRole: Role; targetIsSelf: boolean; targetIsCreator?: boolean; change?: "remove" | TeamRole }): { ok: true } | { ok: false; error: string } {
  if (p.actorRole !== "owner") return { ok: false, error: "Only the shop’s owner can change who has access." };
  if (p.targetIsSelf) return { ok: false, error: "You can’t change your own access." };
  if (p.targetRole === "owner") return { ok: false, error: "The owner can’t be changed here." };
  if (p.targetIsCreator && (p.change === "remove" || p.change === "staff")) return { ok: false, error: "Whoever created the shop always stays an admin." };
  return { ok: true };
}

/** The team invite email: plain text, from Tailor Waves, replies to the owner who sent it. */
export function teamInviteEmail(opts: { to: string; businessName: string; name?: string | null; role: TeamRole; inviterName?: string | null; replyTo?: string | null; link: string; domains: EmailDomains }) {
  const hi = opts.name ? `Hi ${opts.name.split(" ")[0]},` : "Hi,";
  const who = opts.inviterName ? `${opts.inviterName} added you` : "You’ve been added";
  const as = opts.role === "admin" ? "an admin" : "staff";
  const text =
    `${hi}\n\n` +
    `${who} to ${opts.businessName} on Tailor Waves as ${as}. Join with this link:\n\n${opts.link}\n\n` +
    `You’ll sign in with this email address (${opts.to}). No password needed.\n\n` +
    `The link works for ${INVITE_VALID_DAYS} days and only for you, so please don’t forward it.\n\n` +
    `Tailor Waves`;
  return {
    from: `"Tailor Waves" <hello@${opts.domains.send}>`,
    to: opts.to,
    ...(opts.replyTo && isEmail(opts.replyTo) ? { replyTo: opts.replyTo } : {}),
    subject: safeSubject(`Join ${safeDisplayName(opts.businessName)} on Tailor Waves`),
    text,
  };
}
