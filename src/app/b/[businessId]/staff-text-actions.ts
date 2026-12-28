"use server";

import { revalidatePath } from "next/cache";
import { parseStaffPhones } from "@/engine/staffTexts";
import { addStaffPhones, removeStaffPhone, resendStaffInvite, sendStaffText, type AddStaffPhonesResult, type StaffSendResult } from "@/server/staffTexts";

/** Settings › Team › Staff texts (owner/admin checks in src/server/staffTexts.ts). */

const page = (businessId: string) => `/b/${businessId}/settings/team`;
const fail = (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "Something went wrong. Try again." });

export type AddPhonesResult = ({ ok: true } & AddStaffPhonesResult & { problems: { line: string; reason: string }[] }) | { ok: false; error: string; problems?: { line: string; reason: string }[] };

export async function addStaffPhonesAction(businessId: string, text: string): Promise<AddPhonesResult> {
  const { people, problems } = parseStaffPhones(String(text ?? "").slice(0, 20_000));
  if (!people.length) return { ok: false, error: problems.length ? "None of those lines had a name and a mobile number." : "Add at least one person.", problems };
  if (people.length > 100) return { ok: false, error: "Add up to 100 people at a time." };
  try {
    const r = await addStaffPhones(businessId, people);
    revalidatePath(page(businessId));
    return { ok: true, ...r, problems };
  } catch (e) {
    return { ...fail(e), problems };
  }
}

export async function resendStaffInviteAction(businessId: string, phoneId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await resendStaffInvite(businessId, String(phoneId));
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
