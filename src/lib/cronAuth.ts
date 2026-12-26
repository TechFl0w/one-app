import { createHash, timingSafeEqual } from "node:crypto";

/** True when the request carries `Authorization: Bearer $CRON_SECRET` (constant-time compare). */
export function isCronRequest(authorization: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(authorization ?? ""), digest(`Bearer ${secret}`));
}

/** True when the request carries `Authorization: Bearer $BUG_FIXER_SECRET` (Claude Code's bug fixer). */
export function isBugFixerRequest(authorization: string | null): boolean {
  const secret = process.env.BUG_FIXER_SECRET;
  if (!secret || secret.length < 24) return false;
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(authorization ?? ""), digest(`Bearer ${secret}`));
}
