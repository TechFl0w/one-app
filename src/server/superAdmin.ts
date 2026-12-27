import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getClaims, verifiedEmail } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isSuperAdminWith, platformAdmins } from "./superAdminRule";

export { platformAdmins } from "./superAdminRule";

/**
 * Super admins run Tailor Waves itself: the control center (every shop, invites, pricing, AI markup)
 * and the platform tools inside a shop's settings (the AI cost behind the shop's price, the AI apps
 * connection test). Everything that is a business's own setting, the assistant's model and API keys
 * included, belongs to that business's owners and admins, and whoever creates a business is its owner.
 * Two ways in, either is enough:
 * - a verified email in PLATFORM_ADMIN_EMAILS (set per server in Vercel), or
 * - a row in public.platform_admins (by sign-in user id), so super admins can be added without a redeploy.
 * Roles inside a business (owner, admin, staff) are separate and unchanged.
 */
export const superAdmin = cache(async (): Promise<{ userId: string; email: string } | null> => {
  const { data } = await getClaims();
  const userId = data?.claims.sub as string | undefined;
  if (!userId) return null;
  const envEmails = platformAdmins();
  // Side by side so settings pages don't wait twice: the table (fast) and, only when there's a list
  // to match, the verified email (a call to the sign-in service).
  const [listed, verified] = await Promise.all([
    listedInTable(),
    envEmails.length ? verifiedEmail().catch(() => null) : Promise.resolve(null),
  ]);
  const email = String(verified ?? "").toLowerCase();
  return isSuperAdminWith({ userId, email, envEmails, listed }) ? { userId, email } : null;
});

async function listedInTable(): Promise<boolean> {
  try {
    // The signed-in person's own client: the function only says whether *they* are listed.
    const { data, error } = await (await createClient()).rpc("is_platform_admin");
    return !error && data === true;
  } catch {
    // No table yet (a server before the migration): the email list still works.
    return false;
  }
}

/** True when the signed-in person is a super admin. */
export const isSuperAdmin = async () => !!(await superAdmin());

/** The signed-in super admin, or a 404 for everyone else (the page doesn't exist for them). */
export async function requireSuperAdmin(): Promise<{ userId: string; email: string }> {
  const me = await superAdmin();
  if (!me) notFound();
  return me;
}

/** For server actions: stops with a plain message unless a super admin is signed in. */
export async function assertSuperAdmin(): Promise<void> {
  if (!(await superAdmin())) throw new Error("Only Tailor Waves super admins can change this.");
}
