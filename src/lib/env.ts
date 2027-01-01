import { z } from "zod";
import { isTurnstileTestKey } from "./humanCheckHosts";

/**
 * Environment check (launch plan item 23). Run at server start (src/instrumentation.ts): in a
 * production deployment a missing or wrong setting stops the server with a list of what to fix,
 * instead of a feature quietly not working (or a test key taking real customers' payments).
 * Elsewhere the same problems are printed as warnings.
 */

type Env = Record<string, string | undefined>;
export interface EnvReport {
  errors: string[];
  warnings: string[];
}

const set = (v: string | undefined) => typeof v === "string" && v.trim() !== "";
const domain = z.string().regex(/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/, "a bare domain like mail.example.com");
const httpsUrl = z.string().regex(/^https:\/\/[^/]+$/, "an https URL without a trailing slash");

/** Required in every production deployment. */
const REQUIRED: Record<string, z.ZodType<string> | null> = {
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z.string().startsWith("pk_"),
  CLERK_SECRET_KEY: z.string().startsWith("sk_"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().regex(/^https:\/\//),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: null,
  SUPABASE_SECRET_KEY: null,
  CRON_SECRET: z.string().min(32, "at least 32 random characters"),
  NEXT_PUBLIC_APP_URL: httpsUrl,
  SITE_DOMAIN: domain,
  EMAIL_SEND_DOMAIN: domain,
  EMAIL_INBOUND_DOMAIN: domain,
  ONE_VISITOR_SALT: z.string().min(32, "at least 32 random characters"),
  PLATFORM_ADMIN_EMAILS: z.string().regex(/^[^,\s@]+@[^,\s@]+(\s*,\s*[^,\s@]+@[^,\s@]+)*$/, "comma-separated emails"),
};

/** Each group works only when all of its settings are there; half a group is an error. */
const GROUPS: Record<string, string[]> = {
  Stripe: ["STRIPE_SECRET_KEY", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PLATFORM_WEBHOOK_SECRET"],
  Resend: ["RESEND_API_KEY", "RESEND_WEBHOOK_SECRET"],
  Twilio: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"],
  Google: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  Mailchimp: ["MAILCHIMP_CLIENT_ID", "MAILCHIMP_CLIENT_SECRET"],
  "Vercel domains": ["VERCEL_API_TOKEN", "VERCEL_PROJECT_ID"],
  /** Cloudflare Turnstile: the "sent by a person" check on every public form (src/server/humanCheck.ts). */
  Turnstile: ["TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"],
};

/** Production (Vercel's production environment) or anything else (preview, local, CI). */
export const isProductionDeploy = (env: Env = process.env) => env.VERCEL_ENV === "production" || (env.NODE_ENV === "production" && env.ONE_ENV === "production");

export function checkEnv(env: Env = process.env): EnvReport {
  const prod = isProductionDeploy(env);
  const errors: string[] = [];
  const warnings: string[] = [];
  const need = prod ? errors : warnings;

  for (const [name, schema] of Object.entries(REQUIRED)) {
    const v = env[name];
    if (!set(v)) need.push(`${name} is not set`);
    else if (schema) {
      const r = schema.safeParse(v!.trim());
      if (!r.success) errors.push(`${name} should be ${r.error.issues[0].message}`);
    }
  }
  for (const [group, names] of Object.entries(GROUPS)) {
    const missing = names.filter((n) => !set(env[n]));
    if (missing.length && missing.length < names.length) errors.push(`${group}: ${missing.join(", ")} missing (the others are set)`);
    else if (missing.length && prod) warnings.push(`${group} is off (${names.join(", ")} not set)`);
  }

  if (!set(env.ANTHROPIC_API_KEY) && !set(env.ANTHROPIC_AUTH_TOKEN)) need.push("ANTHROPIC_API_KEY is not set (the assistant is off)");

  // Live and test keys never mix; production uses live keys only.
  const stripeModes = ["STRIPE_SECRET_KEY", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY"].filter((n) => set(env[n])).map((n) => (/_live_/.test(env[n]!) ? "live" : "test"));
  if (new Set(stripeModes).size > 1) errors.push("Stripe: one key is live and the other test");
  if (prod && stripeModes.includes("test")) errors.push("Stripe: test keys in production");
  if (!prod && stripeModes.includes("live")) errors.push("Stripe: live keys outside production — use test keys in previews and locally");
  if (prod && /^pk_test_/.test(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "")) errors.push("Clerk: a development instance in production");
  // Cloudflare's test keys (always pass) belong in previews and staging, never in production.
  if (prod && [env.TURNSTILE_SITE_KEY, env.TURNSTILE_SECRET_KEY].some(isTurnstileTestKey)) errors.push("Turnstile: Cloudflare's test keys in production — use the real widget's keys");
  if (prod && set(env.TEST_API_TOKEN)) errors.push("TEST_API_TOKEN must not be set in production (it opens the test API)");
  // Tailor Waves' own billing needs Stripe; production without it gives everything away (a warning, so a soft launch can run free).
  if (set(env.ONE_BILLING) && env.ONE_BILLING !== "on") errors.push("ONE_BILLING should be on, or not set");
  if (env.ONE_BILLING === "on" && !set(env.STRIPE_SECRET_KEY)) errors.push("ONE_BILLING is on but Stripe isn't set up (STRIPE_SECRET_KEY)");
  if (prod && env.ONE_BILLING !== "on") warnings.push("Billing is off (ONE_BILLING): every business has everything for free");
  // Legal pages (src/legal/company.ts) carry a draft notice until a lawyer has reviewed them.
  if (prod) {
    if (env.LEGAL_REVIEWED !== "on") warnings.push("Legal pages are drafts (LEGAL_REVIEWED): have them reviewed, then set LEGAL_REVIEWED=on");
  }
  if (prod && set(env.ONE_LOCAL_FUNCTION_RUNNER)) errors.push("ONE_LOCAL_FUNCTION_RUNNER must not be set in production (generated code would run outside the sandbox)");

  if (set(env.NEXT_PUBLIC_APP_URL) && set(env.SITE_DOMAIN)) {
    const app = env.NEXT_PUBLIC_APP_URL!.replace(/^https?:\/\//, "").toLowerCase();
    const site = env.SITE_DOMAIN!.toLowerCase();
    if (app === site || app.endsWith(`.${site}`)) errors.push("SITE_DOMAIN must not be the app's domain or a parent of it (business sites would share the app's cookies)");
    else if (app.split(".").slice(-2).join(".") === site.split(".").slice(-2).join("."))
      warnings.push("SITE_DOMAIN shares the app's domain: sign-in cookies on that domain reach business sites — use a separate domain (e.g. tailorwaves.site)");
  }
  if (set(env.SITE_DOMAIN_PREVIOUS) && !set(env.SITE_DOMAIN)) errors.push("SITE_DOMAIN_PREVIOUS needs SITE_DOMAIN (where the old addresses redirect to)");
  return { errors, warnings };
}

/** Called once at server start. */
export function assertEnv(env: Env = process.env) {
  const { errors, warnings } = checkEnv(env);
  for (const w of warnings) console.warn(`[env] ${w}`);
  if (!errors.length) return;
  // Logged, never thrown: a missing setting must not take every page (and every customer's
  // website) offline. The features that need it fail on their own; /api/health reports the list.
  console.error(`[env] Fix these settings:\n- ${errors.join("\n- ")}`);
}
