"use server";

import { parseStaffSignup } from "@/engine/staffTexts";

/** The example sign-up form: checks what was typed, saves nothing and sends nothing. */
export async function demoSignUpAction(input: { name: string; phone: string; agreed: boolean }): Promise<{ ok: true; already: boolean; demo: true } | { ok: false; error: string }> {
  const parsed = parseStaffSignup({ name: input?.name, phone: input?.phone, agreed: input?.agreed === true });
  return parsed.ok ? { ok: true, already: false, demo: true } : parsed;
}
