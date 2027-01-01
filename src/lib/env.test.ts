import { describe, expect, it } from "vitest";
import { checkEnv } from "./env";

const PROD = {
  VERCEL_ENV: "production",
  NODE_ENV: "production",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_abc",
  CLERK_SECRET_KEY: "sk_live_abc",
  NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  SUPABASE_SECRET_KEY: "sb_secret_x",
  CRON_SECRET: "c".repeat(40),
  NEXT_PUBLIC_APP_URL: "https://app.example.com",
  SITE_DOMAIN: "example.site",
  EMAIL_SEND_DOMAIN: "mail.example.com",
  EMAIL_INBOUND_DOMAIN: "in.example.com",
  ONE_VISITOR_SALT: "s".repeat(40),
  PLATFORM_ADMIN_EMAILS: "a@example.com, b@example.com",
  ANTHROPIC_API_KEY: "sk-ant-x",
  STRIPE_SECRET_KEY: "sk_live_x",
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_x",
  STRIPE_WEBHOOK_SECRET: "whsec_x",
  STRIPE_PLATFORM_WEBHOOK_SECRET: "whsec_y",
};

describe("environment check", () => {
  it("a complete production setup passes", () => {
    expect(checkEnv(PROD).errors).toEqual([]);
  });

  it("production refuses missing, malformed and unsafe settings", () => {
    const errs = (o: Record<string, string | undefined>) => checkEnv({ ...PROD, ...o }).errors.join("\n");
    expect(errs({ SITE_DOMAIN: undefined })).toMatch(/SITE_DOMAIN is not set/);
    expect(errs({ NEXT_PUBLIC_APP_URL: "http://app.example.com/" })).toMatch(/NEXT_PUBLIC_APP_URL should be/);
    expect(errs({ CRON_SECRET: "short" })).toMatch(/CRON_SECRET/);
    expect(errs({ STRIPE_SECRET_KEY: "sk_test_x", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_x" })).toMatch(/test keys in production/);
    expect(errs({ STRIPE_SECRET_KEY: "sk_test_x" })).toMatch(/one key is live and the other test/);
    expect(errs({ STRIPE_WEBHOOK_SECRET: undefined })).toMatch(/Stripe: STRIPE_WEBHOOK_SECRET missing/);
    expect(errs({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x" })).toMatch(/Clerk: a development instance/);
    expect(errs({ TEST_API_TOKEN: "x" })).toMatch(/TEST_API_TOKEN/);
    expect(errs({ SITE_DOMAIN: "example.com" })).toMatch(/SITE_DOMAIN must not be the app's domain/);
  });

  it("previews and local runs only warn about what's missing, but never accept live payment keys", () => {
    const r = checkEnv({ NODE_ENV: "development" });
    expect(r.errors).toEqual([]);
    expect(r.warnings.length).toBeGreaterThan(5);
    expect(checkEnv({ VERCEL_ENV: "preview", STRIPE_SECRET_KEY: "sk_live_x", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_x", STRIPE_WEBHOOK_SECRET: "a", STRIPE_PLATFORM_WEBHOOK_SECRET: "b" }).errors).toEqual([
      expect.stringMatching(/live keys outside production/),
    ]);
  });

  it("billing needs Stripe; production without billing only warns", () => {
    expect(checkEnv({ ...PROD, ONE_BILLING: "on" }).warnings.join()).not.toMatch(/Billing is off/);
    expect(checkEnv(PROD).warnings).toContain("Billing is off (ONE_BILLING): every business has everything for free");
    expect(checkEnv({ ...PROD, ONE_BILLING: "yes" }).errors).toContain("ONE_BILLING should be on, or not set");
    expect(checkEnv({ VERCEL_ENV: "preview", ONE_BILLING: "on" }).errors).toContain("ONE_BILLING is on but Stripe isn't set up (STRIPE_SECRET_KEY)");
  });

  it("production warns while the legal pages are drafts", () => {
    expect(checkEnv(PROD).warnings.join("\n")).toMatch(/LEGAL_REVIEWED/);
    const done = checkEnv({ ...PROD, LEGAL_REVIEWED: "on" }).warnings.join();
    expect(done).not.toMatch(/Legal/);
    expect(checkEnv({ VERCEL_ENV: "preview" }).warnings.join()).not.toMatch(/Legal/);
  });

  it("warns when business sites sit under the app's own domain", () => {
    const base = { ...PROD, NEXT_PUBLIC_APP_URL: "https://app.tailorwaves.com" };
    expect(checkEnv({ ...base, SITE_DOMAIN: "sites.tailorwaves.com" }).warnings.join()).toMatch(/shares the app's domain/);
    expect(checkEnv({ ...base, SITE_DOMAIN: "tailorwaves.site" }).warnings.join()).not.toMatch(/shares the app's domain/);
    expect(checkEnv({ ...base, SITE_DOMAIN: undefined, SITE_DOMAIN_PREVIOUS: "sites.tailorwaves.com" }).errors).toContain("SITE_DOMAIN_PREVIOUS needs SITE_DOMAIN (where the old addresses redirect to)");
  });
  it("Turnstile needs both keys, and never Cloudflare's test keys in production", () => {
    expect(checkEnv({ ...PROD, TURNSTILE_SECRET_KEY: "0x4AAA" }).errors.join()).toMatch(/Turnstile: TURNSTILE_SITE_KEY missing/);
    expect(checkEnv({ ...PROD, TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" }).errors.join()).toMatch(/test keys in production/);
    expect(checkEnv({ ...PROD, TURNSTILE_SITE_KEY: "0x4AAAAAAA", TURNSTILE_SECRET_KEY: "0x4AAAAAAA-secret" }).errors).toEqual([]);
    expect(checkEnv(PROD).warnings.join()).toMatch(/Turnstile is off/);
  });
});
