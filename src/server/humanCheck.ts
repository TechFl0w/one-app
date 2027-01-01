import "server-only";
import { headers } from "next/headers";
import { turnstileCoversHost } from "@/lib/humanCheckHosts";

/**
 * Cloudflare Turnstile: proof that a public form was sent by a person, not a bot. One widget for
 * the whole platform (TURNSTILE_SITE_KEY + TURNSTILE_SECRET_KEY), so every business's public forms
 * are covered without any setup per shop: the website contact form (built-in, landing pages and
 * AI-built custom sections), the booking page and the staff text sign-up page. Invisible for most
 * visitors; Cloudflare shows a tick box only when it's unsure.
 *
 * The page asks `humanCheckSiteKey()` whether to run the widget, and the form's server action
 * calls `humanCheck()`; both decide by the same address, so they always agree. Without the keys,
 * or on an address the widget doesn't list (src/lib/humanCheckHosts.ts), the check is off and the
 * hidden trap field and rate limits still apply.
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** The forms that run the check; the name also goes to Cloudflare, so a token from one can't be used on another. */
export type HumanCheckAction = "contact" | "booking" | "staff_signup";
export type HumanCheckResult = "ok" | "failed";

type Env = Record<string, string | undefined>;
const siteKeyOf = (env: Env) => (env.TURNSTILE_SITE_KEY ?? env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim();

async function requestHost(): Promise<string> {
  try {
    const h = await headers();
    return (h.get("host") ?? "").split(",")[0].trim();
  } catch {
    return "";
  }
}

/** Whether the check runs for a page on this address (both keys set and the widget lists it). */
export function humanCheckOnFor(host: string, env: Env = process.env): boolean {
  const siteKey = siteKeyOf(env);
  if (!siteKey || !env.TURNSTILE_SECRET_KEY?.trim()) return false;
  return turnstileCoversHost(host, { siteKey, appUrl: env.NEXT_PUBLIC_APP_URL, siteDomain: env.SITE_DOMAIN, extra: env.TURNSTILE_HOSTNAMES });
}

/** For a public page: the site key its forms use, or null when the check is off here. */
export async function humanCheckSiteKey(env: Env = process.env): Promise<string | null> {
  return humanCheckOnFor(await requestHost(), env) ? siteKeyOf(env) : null;
}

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
 * Checks a form's Turnstile token. Each token works once and only for its own form (`action`).
 * If Cloudflare can't be reached, or our own key is wrong, the form goes through and it's logged:
 * an outage or setup slip must never stop a business's bookings or enquiries, and the rate limits
 * still hold. A missing or rejected token fails.
 */
export async function humanCheck(
  token: string | null | undefined,
  action: HumanCheckAction,
  opts: { env?: Env; host?: string; ip?: string | null; fetchImpl?: typeof fetch } = {},
): Promise<HumanCheckResult> {
  const env = opts.env ?? process.env;
  if (!humanCheckOnFor(opts.host ?? (await requestHost()), env)) return "ok";
  if (!token || token.length > 2048) return "failed";
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY!.trim(), response: token });
  const ip = opts.ip === undefined ? await visitorIp() : opts.ip;
  if (ip) body.set("remoteip", ip);
  try {
    const res = await (opts.fetchImpl ?? fetch)(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { success?: boolean; action?: string; "error-codes"?: string[] };
    if (!data.success) {
      const codes = data["error-codes"] ?? [];
      if (codes.some((c) => c === "missing-input-secret" || c === "invalid-input-secret" || c === "internal-error")) {
        console.error("Turnstile: our setup or Cloudflare failed, letting the form through", codes);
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
export const HUMAN_CHECK_FAILED = "We couldn’t confirm this was sent by a person. Please try again, or refresh the page first.";
