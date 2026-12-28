"use server";

import { revalidatePath } from "next/cache";
import { parseInviteInput } from "@/engine/ownerInvite";
import { createOwnerInvite, resendOwnerInvite, revokeOwnerInvite, type InviteResult } from "@/server/ownerInvites";
import { setOwnNumberRegistered } from "@/server/staffTexts";

/** Control center › Shops: invite a shop's owner, send a fresh link, or cancel. Platform admins only (checked in the server functions). */

export async function inviteOwner(form: { businessId: string; email: string; ownerName?: string; keepInviterAs?: string; freeDays?: string }): Promise<InviteResult> {
  const parsed = parseInviteInput(form);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  try {
    const r = await createOwnerInvite(parsed.value);
    revalidatePath("/control/shops");
    return r;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not send the invite" };
  }
}

export async function resendInvite(inviteId: string): Promise<InviteResult> {
  try {
    const r = await resendOwnerInvite(String(inviteId));
    revalidatePath("/control/shops");
    return r;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not send the invite" };
  }
}

export async function cancelInvite(inviteId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await revokeOwnerInvite(String(inviteId));
    revalidatePath("/control/shops");
    return r;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not cancel the invite" };
  }
}

/** Control center › Shops › Own numbers: mark a shop's own number registered with the carriers (staff texts move to it), or back. */
export async function setNumberRegistered(businessId: string, registered: boolean): Promise<{ ok: boolean; error?: string }> {
  try {
    await setOwnNumberRegistered(String(businessId), !!registered);
    revalidatePath("/control/shops");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not change it" };
  }
}
