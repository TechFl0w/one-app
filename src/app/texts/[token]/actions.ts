"use server";

import { staffSignupShop } from "@/server/staffSignup";
import { signUpForStaffTexts, type StaffSignupResult } from "@/server/staffTexts";
import { publicAllowed } from "@/server/rateLimit";
import { HUMAN_CHECK_FAILED, humanCheck } from "@/server/humanCheck";

/** The staff sign-up form (public, no account). */
export async function signUpAction(token: string, input: { name: string; phone: string; agreed: boolean; human?: string }): Promise<StaffSignupResult> {
  const fields = { name: input?.name, phone: input?.phone, agreed: input?.agreed === true };
  const shop = await staffSignupShop(String(token));
  if (!shop) return { ok: false, error: "This sign-up link doesn’t work anymore. Ask your manager for the new one." };
  if ((await humanCheck(input?.human, "staff_signup")) !== "ok") return { ok: false, error: HUMAN_CHECK_FAILED };
  if (!(await publicAllowed(shop.businessId, "staff-signup", { limit: 6, windowSeconds: 600 }, { limit: 100, windowSeconds: 3600 }))) {
    return { ok: false, error: "Too many tries. Wait a few minutes and try again." };
  }
  return signUpForStaffTexts(shop.businessId, fields);
}
