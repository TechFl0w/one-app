"use server";

import { revalidatePath } from "next/cache";
import { newStaffSignupLink, removeStaffPhone, sendStaffText, type StaffSendResult } from "@/server/staffTexts";

/** Settings › Team › Staff texts (owner/admin checks in src/server/staffTexts.ts). */

const page = (businessId: string) => `/b/${businessId}/settings/team`;
const fail = (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "Something went wrong. Try again." });

/** A new sign-up link for staff (the old one stops working). */
export async function newStaffSignupLinkAction(businessId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await newStaffSignupLink(businessId);
    revalidatePath(page(businessId));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function removeStaffPhoneAction(businessId: string, phoneId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await removeStaffPhone(businessId, String(phoneId));
    revalidatePath(page(businessId));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function sendStaffTextAction(businessId: string, input: { to: "all" | string[]; body: string }): Promise<({ ok: true } & StaffSendResult) | { ok: false; error: string }> {
  const to = input.to === "all" ? "all" : Array.isArray(input.to) ? input.to.map(String).slice(0, 200) : [];
  try {
    const r = await sendStaffText(businessId, { to, body: String(input.body ?? "") });
    revalidatePath(page(businessId));
    return { ok: true, ...r };
  } catch (e) {
    return fail(e);
  }
}
