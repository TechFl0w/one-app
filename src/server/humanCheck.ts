import "server-only";
import { headers } from "next/headers";

/**
 * Cloudflare Turnstile: proof that a public form (contact, booking) was sent by a person. One key
 * pair for the whole platform (TURNSTILE_SECRET_KEY + NEXT_PUBLIC_TURNSTILE_SITE_KEY), so every
 * business's forms are covered, built-in or generated. Without the keys the check is off (local,
 * previews without test keys); the honeypot and rate limits still apply.
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type HumanCheckResult = "ok" | "failed";

/** The visitor's address, for Cloudflare's own scoring. */
async function visitorIp(): Promise<string | undefined> {
  try {
    const h = await headers();
    return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Checks a Turnstile token for one form (`action`: "contact" or "booking", the same name the page
 * gave the widget, so a token from one form can't be replayed on another). Each token works once.
 * If Cloudflare can't be reached the form goes through (logged): an outage of theirs must not stop
 * a business's bookings, and the rate limits still hold.
 */
export async function humanCheck(
  token: string | null | undefined,
  action: "contact" | "booking",
  opts: { secret?: string; ip?: string | null; fetchImpl?: typeof fetch } = {},
): Promise<HumanCheckResult> {
  const secret = opts.secret ?? process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return "ok";
  if (!token || token.length > 2048) return "failed";
  const body = new URLSearchParams({ secret, response: token });
  const ip = opts.ip === undefined ? await visitorIp() : opts.ip;
  if (ip) body.set("remoteip", ip);
  try {
    const res = await (opts.fetchImpl ?? fetch)(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { success?: boolean; action?: string; "error-codes"?: string[] };
    if (!data.success) {
      // Our own setup problems (wrong secret) let people through and shout in the logs.
      const codes = data["error-codes"] ?? [];
      if (codes.some((c) => c === "missing-input-secret" || c === "invalid-input-secret")) {
        console.error("Turnstile: the secret key is wrong (TURNSTILE_SECRET_KEY)", codes);
        return "ok";
      }
      return "failed";
    }
    // Cloudflare's test keys report no action; real tokens must be for this form.
    if (data.action && data.action !== action) return "failed";
    return "ok";
  } catch (e) {
    console.error("Turnstile check unavailable (letting the form through):", e instanceof Error ? e.message : e);
    return "ok";
  }
}

/** What a visitor sees when the check fails. */
export const HUMAN_CHECK_FAILED = "We couldn’t confirm this was sent by a person. Please refresh the page and try again.";
