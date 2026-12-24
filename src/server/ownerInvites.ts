import "server-only";
import { clerkClient, currentUser } from "@clerk/nextjs/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClaims, verifiedEmail } from "@/lib/auth";
import { log } from "@/lib/log";
import { emailDomains } from "@/email/compose";
import {
  acceptErrorText,
  hashInviteToken,
  INVITE_VALID_DAYS,
  inviteEmail,
  inviteState,
  inviteUrl,
  isInviteToken,
  newInviteToken,
  normalizeEmail,
  type InviteInput,
  type InviteRow,
  type InviteState,
} from "@/engine/ownerInvite";
import { requirePlatformAdmin } from "./control";
import { resendClient } from "./email";
import { clearEntitlements } from "./billing";

/**
 * Shop-owner invites (server side). The control center (platform admins only) invites a shop's
 * owner to a business the admin built and owns; the invite page (/invite/<token>) signs the owner
 * in as themselves and hands the business over. Raw service-role client: invites are found by
 * their token before the business is known, and the control center works across businesses.
 */

const COLUMNS = "id, business_id, email, owner_name, role, free_days, created_at, expires_at, sent_at, send_error, accepted_at, revoked_at";
const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");

export interface Shop {
  id: string;
  name: string;
  createdAt: string;
  invite: (InviteRow & { state: InviteState }) | null;
}

/** The businesses the signed-in admin owns (the ones they can hand over), newest first, with their latest invite. */
export async function listShops(): Promise<Shop[]> {
  const { userId } = await requirePlatformAdmin();
  const admin = createAdminClient();
  const { data: mine, error } = await admin.from("memberships").select("business_id").eq("user_id", userId).eq("role", "owner").limit(500);
  if (error) throw new Error(error.message);
  const ids = (mine ?? []).map((m) => m.business_id as string);
  if (!ids.length) return [];
  const [{ data: biz, error: e1 }, { data: invites, error: e2 }] = await Promise.all([
    admin.from("businesses").select("id, name, created_at").in("id", ids).order("created_at", { ascending: false }),
    // Shop-owner handovers only; team invites (Settings › Team) live in the same table with another role.
    admin.from("owner_invites").select(COLUMNS).in("business_id", ids).eq("role", "owner").order("created_at", { ascending: false }),
  ]);
  if (e1 || e2) throw new Error((e1 ?? e2)!.message);
  const latest = new Map<string, InviteRow>();
  for (const i of (invites ?? []) as InviteRow[]) if (!latest.has(i.business_id)) latest.set(i.business_id, i);
  return (biz ?? []).map((b) => {
    const inv = latest.get(b.id);
    return { id: b.id, name: b.name, createdAt: b.created_at, invite: inv ? { ...inv, state: inviteState(inv) } : null };
  });
}

/** The admin must own the business themselves: they can only hand over what they hold. */
async function assertAdminOwns(admin: ReturnType<typeof createAdminClient>, userId: string, businessId: string): Promise<{ name: string }> {
  const [{ data: m }, { data: b }] = await Promise.all([
    admin.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId).maybeSingle(),
    admin.from("businesses").select("name").eq("id", businessId).maybeSingle(),
  ]);
  if (!b || m?.role !== "owner") throw new Error("You can only invite an owner to a shop you own.");
  return { name: b.name as string };
}

export type InviteResult = { ok: true; email: string; link: string; sent: boolean; reason?: string } | { ok: false; error: string };

/** Sends the invite email; records whether it went. Never throws for a send problem. */
async function sendInvite(admin: ReturnType<typeof createAdminClient>, row: { id: string; email: string; owner_name: string | null; free_days: number }, businessName: string, token: string, inviter: { email: string }): Promise<{ sent: boolean; reason?: string }> {
  const resend = resendClient();
  const mark = (patch: Record<string, unknown>) => admin.from("owner_invites").update(patch).eq("id", row.id);
  if (!resend) {
    await mark({ send_error: "Email sending isn’t set up (RESEND_API_KEY)" });
    return { sent: false, reason: "Email sending isn’t set up on this server, so share the link or QR code instead." };
  }
  const u = await currentUser().catch(() => null);
  const msg = inviteEmail({ to: row.email, businessName, ownerName: row.owner_name, inviterName: u?.firstName ?? null, replyTo: inviter.email, link: inviteUrl(appUrl(), token), freeDays: row.free_days, domains: emailDomains() });
  try {
    const { error } = await resend.emails.send({ from: msg.from, to: msg.to, subject: msg.subject, text: msg.text, ...(msg.replyTo ? { replyTo: msg.replyTo } : {}) }, { idempotencyKey: `owner-invite-${row.id}-${hashInviteToken(token).slice(0, 16)}` });
    if (error) throw new Error(error.message);
    await mark({ sent_at: new Date().toISOString(), send_error: null });
    return { sent: true };
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 300) : "Could not send";
    log.error("owner_invite.send_failed", { businessId: row.id }, e);
    await mark({ send_error: reason });
    return { sent: false, reason: `The email didn’t go out (${reason}). Share the link or QR code instead, or try again.` };
  }
}

/** Invites the owner: cancels any open invite for the shop, makes a fresh link and emails it. */
export async function createOwnerInvite(input: InviteInput): Promise<InviteResult> {
  const me = await requirePlatformAdmin();
  const admin = createAdminClient();
  const { name } = await assertAdminOwns(admin, me.userId, input.businessId);
  if (normalizeEmail(input.email) === me.email) return { ok: false, error: "That’s your own email. Enter the shop owner’s." };
  const now = new Date();
  await admin.from("owner_invites").update({ revoked_at: now.toISOString() }).eq("business_id", input.businessId).eq("role", "owner").is("accepted_at", null).is("revoked_at", null);
  const token = newInviteToken();
  const { data: row, error } = await admin
    .from("owner_invites")
    .insert({
      business_id: input.businessId,
      email: normalizeEmail(input.email),
      owner_name: input.ownerName ?? null,
      token_hash: hashInviteToken(token),
      invited_by: me.userId,
      keep_inviter_as: input.keepInviterAs,
      free_days: input.freeDays,
      expires_at: new Date(now.getTime() + INVITE_VALID_DAYS * 86_400_000).toISOString(),
    })
    .select("id, email, owner_name, free_days")
    .single();
  if (error || !row) return { ok: false, error: `Could not save the invite: ${error?.message ?? "unknown error"}` };
  const sent = await sendInvite(admin, row, name, token, me);
  return { ok: true, email: row.email, link: inviteUrl(appUrl(), token), ...sent };
}

/** A fresh link for an open invite (the old link stops working), sent again. */
export async function resendOwnerInvite(inviteId: string): Promise<InviteResult> {
  const me = await requirePlatformAdmin();
  const admin = createAdminClient();
  const { data: inv } = await admin.from("owner_invites").select(COLUMNS).eq("id", inviteId).eq("role", "owner").maybeSingle();
  if (!inv) return { ok: false, error: "That invite no longer exists." };
  const { name } = await assertAdminOwns(admin, me.userId, inv.business_id);
  const state = inviteState(inv as InviteRow);
  if (state === "accepted" || state === "revoked") return { ok: false, error: "That invite is closed. Send a new one." };
  const token = newInviteToken();
  const { error } = await admin
    .from("owner_invites")
    .update({ token_hash: hashInviteToken(token), expires_at: new Date(Date.now() + INVITE_VALID_DAYS * 86_400_000).toISOString(), sent_at: null, send_error: null })
    .eq("id", inviteId)
    .is("accepted_at", null);
  if (error) return { ok: false, error: error.message };
  const sent = await sendInvite(admin, inv as InviteRow, name, token, me);
  return { ok: true, email: inv.email, link: inviteUrl(appUrl(), token), ...sent };
}

export async function revokeOwnerInvite(inviteId: string): Promise<{ ok: boolean; error?: string }> {
  const me = await requirePlatformAdmin();
  const admin = createAdminClient();
  const { data: inv } = await admin.from("owner_invites").select("business_id").eq("id", inviteId).eq("role", "owner").maybeSingle();
  if (!inv) return { ok: false, error: "That invite no longer exists." };
  await assertAdminOwns(admin, me.userId, inv.business_id);
  const { error } = await admin.from("owner_invites").update({ revoked_at: new Date().toISOString() }).eq("id", inviteId).is("accepted_at", null);
  return error ? { ok: false, error: error.message } : { ok: true };
}

// ---------- the invite page (anyone holding the link) ----------

/** "daan@example.com" → "d•••@example.com": enough for the owner to recognise, not to read off a forwarded link. */
export const maskEmail = (e: string) => e.replace(/^(.)[^@]*(@.*)$/, "$1•••$2");

export interface InviteView {
  state: InviteState;
  /** owner: the shop is handed over; admin or staff: they join its team. */
  role: "owner" | "admin" | "staff";
  businessName: string;
  maskedEmail: string;
  freeDays: number;
}

async function findByToken(token: string) {
  if (!isInviteToken(token)) return null;
  const { data } = await createAdminClient().from("owner_invites").select(`${COLUMNS}, businesses(name)`).eq("token_hash", hashInviteToken(token)).maybeSingle();
  return data as (InviteRow & { businesses: { name: string } | null }) | null;
}

export async function loadInvite(token: string): Promise<InviteView | null> {
  const inv = await findByToken(token);
  if (!inv) return null;
  return { state: inviteState(inv), role: inv.role ?? "owner", businessName: inv.businesses?.name ?? "Your shop", maskedEmail: maskEmail(inv.email), freeDays: inv.free_days };
}

/**
 * Signed out, "Open my shop": someone new gets an account for the invited email (no password; the
 * link in their inbox is the proof) and a one-time sign-in ticket; someone who already has an
 * account signs in the usual way. Either way they come back to the invite page.
 */
export async function startInviteSignIn(token: string): Promise<{ redirect: string } | { error: string }> {
  const inv = await findByToken(token);
  const open = inv && ["sent", "not_sent"].includes(inviteState(inv));
  if (!inv || !open) return { error: "This invite link doesn’t work anymore. Ask for a new one." };
  const back = `/invite/${token}`;
  const clerk = await clerkClient();
  // emailAddress matches partially, so keep exact matches only.
  const found = await clerk.users.getUserList({ emailAddress: [inv.email], limit: 10 });
  const existing = found.data.filter((u) => u.emailAddresses.some((e) => e.emailAddress.toLowerCase() === inv.email));
  if (existing.length) return { redirect: `/login?next=${encodeURIComponent(back)}` };
  const [firstName, ...rest] = (inv.owner_name ?? "").split(" ");
  const user = await clerk.users.createUser({
    emailAddress: [inv.email],
    ...(firstName ? { firstName } : {}),
    ...(rest.length ? { lastName: rest.join(" ") } : {}),
    skipPasswordRequirement: true,
    // They agreed on the invite page by pressing the button under the terms line.
    legalAcceptedAt: new Date(),
  });
  const ticket = await clerk.signInTokens.createSignInToken({ userId: user.id, expiresInSeconds: 600 });
  log.info("owner_invite.account_created", { businessId: inv.business_id });
  return { redirect: `/login?__clerk_ticket=${encodeURIComponent(ticket.token)}&next=${encodeURIComponent(back)}` };
}

/** Signed in: hands the business over if their verified email is the invited one. */
export async function acceptInvite(token: string): Promise<{ businessId: string } | { error: string }> {
  const inv = await findByToken(token);
  if (!inv) return { error: "This invite link doesn’t work. Ask for a new one." };
  const [{ data }, email] = await Promise.all([getClaims(), verifiedEmail()]);
  const userId = data?.claims.sub;
  if (!userId) return { error: "Sign in first." };
  if (!email) return { error: "Verify your email address first (Settings › Your account), then open the link again." };
  const { data: businessId, error } = await createAdminClient().rpc("accept_owner_invite", { p_token_hash: hashInviteToken(token), p_user_id: userId, p_email: email });
  if (error) {
    log.info("owner_invite.refused", { businessId: inv.business_id, reason: error.message });
    return { error: acceptErrorText(error.message) };
  }
  clearEntitlements(businessId as string);
  log.info("owner_invite.accepted", { businessId: businessId as string });
  return { businessId: businessId as string };
}
