/** Emails in PLATFORM_ADMIN_EMAILS (comma-separated), lower-cased. */
export const platformAdmins = () =>
  (process.env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

/**
 * The rule on its own (no sign-in, no database), so it can be tested: a signed-in person is a super
 * admin when their *verified* email is on the list, or their user id is in platform_admins.
 */
export function isSuperAdminWith(p: { userId?: string | null; email?: string | null; envEmails: string[]; listed: boolean }): boolean {
  if (!p.userId) return false;
  const email = (p.email ?? "").trim().toLowerCase();
  if (email && p.envEmails.includes(email)) return true;
  return p.listed;
}
