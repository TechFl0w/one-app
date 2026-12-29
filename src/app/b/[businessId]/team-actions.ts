"use server";

import { revalidatePath } from "next/cache";
import { isTeamRole, parseTeamInvite } from "@/engine/teamAccess";
import { saveStaffAccess, type StaffAccessChange } from "@/server/staffAccess";
import { cancelTeamInvite, changeMemberRole, inviteTeamMember, removeMember, type TeamInviteResult } from "@/server/team";

/** Settings › Team: the owner invites people, changes roles and removes them (owner checks in src/server/team.ts). */

const page = (businessId: string) => `/b/${businessId}/settings/team`;
const fail = (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "Something went wrong. Try again." });

export async function inviteToTeam(businessId: string, form: { email: string; name?: string; role: string }): Promise<TeamInviteResult> {
  const parsed = parseTeamInvite(form);
  if (!parsed.ok) return parsed;
  try {
    const r = await inviteTeamMember(businessId, parsed.value);
    revalidatePath(page(businessId));
    return r;
  } catch (e) {
    return fail(e);
  }
}

export async function cancelTeamInviteAction(businessId: string, inviteId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await cancelTeamInvite(businessId, String(inviteId));
    revalidatePath(page(businessId));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function changeRoleAction(businessId: string, memberId: string, role: string): Promise<{ ok: boolean; error?: string }> {
  if (!isTeamRole(role)) return { ok: false, error: "Pick Admin or Staff." };
  try {
    await changeMemberRole(businessId, String(memberId), role);
    revalidatePath(page(businessId));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function removeMemberAction(businessId: string, memberId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await removeMember(businessId, String(memberId));
    revalidatePath(page(businessId));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function saveStaffAccessAction(businessId: string, changes: StaffAccessChange[]): Promise<{ ok: boolean; error?: string }> {
  try {
    await saveStaffAccess(businessId, changes);
    revalidatePath(`/b/${businessId}`, "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
