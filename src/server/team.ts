import "server-only";
import { clerkClient, currentUser } from "@clerk/nextjs/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { log } from "@/lib/log";
import { emailDomains } from "@/email/compose";
import { hashInviteToken, INVITE_VALID_DAYS, inviteState, inviteUrl, newInviteToken, type InviteRow } from "@/engine/ownerInvite";
import { teamChangeAllowed, teamInviteEmail, type Role, type TeamRole } from "@/engine/teamAccess";
import { requireRole } from "./access";
import { resendClient } from "./email";

/**
 * Settings › Team (server side). Everyone in a shop sees who's on it; only the owner invites people
 * (by email, as admin or staff), changes their role or removes them. Memberships go through the
 * owner's own client (RLS: "owners manage memberships"); invites through the shop's tenant client.
 * The invite link is the same one shop owners get (/invite/<token>), with the role on the invite.
 */

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
const MEMBERS = ["owner", "admin", "staff"] as const;

export interface TeamMember {
  userId: string;
  role: Role;
  name: string | null;
  email: string | null;
  you: boolean;
  /** Created the shop: always stays at least an admin (see teamChangeAllowed). */
  creator: boolean;
}

export interface TeamInvite {
  id: string;
  email: string;
  name: string | null;
  role: TeamRole;
  state: "sent" | "not_sent" | "expired";
  expiresAt: string;
  sendError: string | null;
}

export interface Team {
  myRole: Role;
  members: TeamMember[];
  invites: TeamInvite[];
}

/** Names and emails from the sign-in service (ids only live in the database). */
async function people(ids: string[]): Promise<Map<string, { name: string | null; email: string | null }>> {
  const out = new Map<string, { name: string | null; email: string | null }>();
  if (!ids.length) return out;
  try {
    const clerk = await clerkClient();
    const { data } = await clerk.users.getUserList({ userId: ids, limit: 100 });
    for (const u of data) {
      const name = [u.firstName, u.lastName].filter(Boolean).join(" ") || null;
      out.set(u.id, { name, email: u.primaryEmailAddress?.emailAddress ?? u.emailAddresses[0]?.emailAddress ?? null });
    }
  } catch (e) {
    log.error("team.people_lookup_failed", {}, e);
  }
  return out;
}

const ORDER: Record<Role, number> = { owner: 0, admin: 1, staff: 2 };

/** The team as the signed-in member sees it; open invites only for the owner. */
export async function loadTeam(businessId: string): Promise<Team> {
  const { supabase, userId, role } = await requireRole(businessId, MEMBERS);
  const [{ data, error }, creatorId] = await Promise.all([supabase.from("memberships").select("user_id, role").eq("business_id", businessId), shopCreator(supabase, businessId)]);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { user_id: string; role: Role }[];
  const who = await people(rows.map((r) => r.user_id));
  const members = rows
    .map((r) => ({ userId: r.user_id, role: r.role, name: who.get(r.user_id)?.name ?? null, email: who.get(r.user_id)?.email ?? null, you: r.user_id === userId, creator: r.user_id === creatorId }))
    .sort((a, b) => ORDER[a.role] - ORDER[b.role] || (a.name ?? a.email ?? "").localeCompare(b.name ?? b.email ?? ""));
  let invites: TeamInvite[] = [];
  if (role === "owner") {
    const { data: inv } = await tenantDb(businessId)
      .from("owner_invites")
      .select("id, email, owner_name, role, created_at, expires_at, sent_at, send_error, accepted_at, revoked_at")
      .neq("role", "owner")
      .is("accepted_at", null)
      .is("revoked_at", null)
      .order("created_at", { ascending: false });
    invites = ((inv ?? []) as (InviteRow & { role: TeamRole })[]).map((i) => ({
      id: i.id,
      email: i.email,
      name: i.owner_name,
      role: i.role,
      state: inviteState(i) as TeamInvite["state"],
      expiresAt: i.expires_at,
      sendError: i.send_error,
    }));
  }
  return { myRole: role, members, invites };
}

export type TeamInviteResult = { ok: true; email: string; link: string; sent: boolean; reason?: string } | { ok: false; error: string };

/** The owner invites someone by email as admin or staff: a fresh link (an older one for the same email stops working), emailed. */
export async function inviteTeamMember(businessId: string, input: { email: string; name?: string; role: TeamRole }): Promise<TeamInviteResult> {
  const { supabase, userId } = await requireRole(businessId, ["owner"], "Only the shop’s owner can invite people.");
  const db = tenantDb(businessId);
  // Already on the team? (The sign-in service knows emails; memberships know ids.)
  const { data: rows } = await supabase.from("memberships").select("user_id").eq("business_id", businessId);
  const who = await people(((rows ?? []) as { user_id: string }[]).map((r) => r.user_id));
  if ([...who.values()].some((p) => p.email?.toLowerCase() === input.email)) return { ok: false, error: "They’re already on the team. Change their role in the list instead." };
  const { data: biz } = await db.from("businesses").select("name").maybeSingle();
  const now = new Date();
  await db.from("owner_invites").update({ revoked_at: now.toISOString() }).eq("email", input.email).neq("role", "owner").is("accepted_at", null).is("revoked_at", null);
  const token = newInviteToken();
  const { data: row, error } = await db
    .from("owner_invites")
    .insert({
      email: input.email,
      owner_name: input.name ?? null,
      role: input.role,
      token_hash: hashInviteToken(token),
      invited_by: userId,
      free_days: 0,
      expires_at: new Date(now.getTime() + INVITE_VALID_DAYS * 86_400_000).toISOString(),
    })
    .select("id, email")
    .single();
  if (error || !row) return { ok: false, error: `Couldn’t save the invite: ${error?.message ?? "unknown error"}` };
  const link = inviteUrl(appUrl(), token);
  const mark = (patch: Record<string, unknown>) => db.from("owner_invites").update(patch).eq("id", row.id);
  const resend = resendClient();
  if (!resend) {
    await mark({ send_error: "Email sending isn’t set up (RESEND_API_KEY)" });
    return { ok: true, email: row.email, link, sent: false, reason: "Email sending isn’t set up on this server, so send them the link yourself." };
  }
  const me = await currentUser().catch(() => null);
  const msg = teamInviteEmail({
    to: row.email,
    businessName: (biz?.name as string | undefined) ?? "the shop",
    name: input.name ?? null,
    role: input.role,
    inviterName: me?.firstName ?? null,
    replyTo: me?.primaryEmailAddress?.emailAddress ?? null,
    link,
    domains: emailDomains(),
  });
  try {
    const { error: sendError } = await resend.emails.send({ from: msg.from, to: msg.to, subject: msg.subject, text: msg.text, ...(msg.replyTo ? { replyTo: msg.replyTo } : {}) }, { idempotencyKey: `team-invite-${row.id}` });
    if (sendError) throw new Error(sendError.message);
    await mark({ sent_at: new Date().toISOString(), send_error: null });
    return { ok: true, email: row.email, link, sent: true };
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 300) : "Could not send";
    log.error("team_invite.send_failed", { businessId }, e);
    await mark({ send_error: reason });
    return { ok: true, email: row.email, link, sent: false, reason: `The email didn’t go out (${reason}). Send them the link yourself, or try again.` };
  }
}

/** The owner cancels an open team invite (its link stops working). */
export async function cancelTeamInvite(businessId: string, inviteId: string): Promise<void> {
  await requireRole(businessId, ["owner"], "Only the shop’s owner can cancel invites.");
  const { error } = await tenantDb(businessId).from("owner_invites").update({ revoked_at: new Date().toISOString() }).eq("id", inviteId).neq("role", "owner").is("accepted_at", null);
  if (error) throw new Error(error.message);
}

/** Who created the shop (businesses.created_by), read with the member's own client. */
async function shopCreator(supabase: Awaited<ReturnType<typeof requireRole>>["supabase"], businessId: string): Promise<string | null> {
  const { data } = await supabase.from("businesses").select("created_by").eq("id", businessId).maybeSingle();
  return (data?.created_by as string | null | undefined) ?? null;
}

async function target(businessId: string, memberId: string, change: "remove" | TeamRole) {
  const { supabase, userId, role } = await requireRole(businessId, MEMBERS);
  const [{ data }, creatorId] = await Promise.all([supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", memberId).maybeSingle(), shopCreator(supabase, businessId)]);
  if (!data) throw new Error("They’re not on the team anymore.");
  const allowed = teamChangeAllowed({ actorRole: role, targetRole: data.role as Role, targetIsSelf: memberId === userId, targetIsCreator: memberId === creatorId, change });
  if (!allowed.ok) throw new Error(allowed.error);
  return supabase;
}

/** The owner changes an admin or staff member's role. */
export async function changeMemberRole(businessId: string, memberId: string, role: TeamRole): Promise<void> {
  const supabase = await target(businessId, memberId, role);
  const { error } = await supabase.from("memberships").update({ role }).eq("business_id", businessId).eq("user_id", memberId);
  if (error) throw new Error(error.message);
}

/** The owner takes someone off the team: they lose access to this shop straight away. */
export async function removeMember(businessId: string, memberId: string): Promise<void> {
  const supabase = await target(businessId, memberId, "remove");
  const { error } = await supabase.from("memberships").delete().eq("business_id", businessId).eq("user_id", memberId);
  if (error) throw new Error(error.message);
}
