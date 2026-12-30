"use server";

import { staffSignupShop } from "@/server/staffSignup";
import { signUpForStaffTexts, type StaffSignupResult } from "@/server/staffTexts";
import { publicAllowed } from "@/server/rateLimit";
import { parseStaffSignup } from "@/engine/staffTexts";

/** The staff sign-up form (public, no account). "demo" is the sample page: it checks the form and saves nothing. */
export async function signUpAction(token: string, input: { name: string; phone: string; agreed: boolean }): Promise<StaffSignupResult & { demo?: boolean }> {
  const fields = { name: input?.name, phone: input?.phone, agreed: input?.agreed === true };
  if (token === "demo") {
    const parsed = parseStaffSignup(fields);
    return parsed.ok ? { ok: true, already: false, demo: true } : parsed;
  }
  const shop = await staffSignupShop(String(token));
  if (!shop) return { ok: false, error: "This sign-up link doesn’t work anymore. Ask your manager for the new one." };
  if (!(await publicAllowed(shop.businessId, "staff-signup", { limit: 6, windowSeconds: 600 }, { limit: 100, windowSeconds: 3600 }))) {
    return { ok: false, error: "Too many tries. Wait a few minutes and try again." };
  }
  return signUpForStaffTexts(shop.businessId, fields);
}
