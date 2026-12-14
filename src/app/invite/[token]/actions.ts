"use server";

import { redirect } from "next/navigation";
import { acceptInvite, startInviteSignIn } from "@/server/ownerInvites";

/** "Open my shop" while signed out: an account for the invited email, then back here signed in. */
export async function openShopSignedOut(token: string): Promise<{ error: string }> {
  let to: string;
  try {
    const r = await startInviteSignIn(String(token));
    if ("error" in r) return r;
    to = r.redirect;
  } catch {
    return { error: "Something went wrong opening your shop. Try again in a minute." };
  }
  redirect(to);
}

/** Signed in: take the shop over, then open it. */
export async function acceptShop(token: string): Promise<{ error: string }> {
  let businessId: string;
  try {
    const r = await acceptInvite(String(token));
    if ("error" in r) return r;
    businessId = r.businessId;
  } catch {
    return { error: "Something went wrong opening your shop. Try again in a minute." };
  }
  redirect(`/b/${businessId}`);
}
