import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Files allowed to use the raw service-role client (it bypasses RLS and sees every business).
 * New code uses `tenantDb(businessId)` (src/lib/supabase/tenant.ts) or the signed-in user's
 * client. This list only shrinks: move a file to tenantDb, then take it off. What's left finds
 * the business first (tokens, slugs, webhooks), works across businesses (cron, control center),
 * or is the test API (off in production). (Brackets are
 * escaped: these are glob patterns.)
 */
const RAW_ADMIN_CLIENT = [
  "src/lib/supabase/tenant.ts",
  "src/app/api/cron/ai-check/route.ts",
  "src/app/api/cron/automations/route.ts",
  "src/app/api/cron/integrity/route.ts",
  "src/app/api/cron/social/route.ts",
  "src/app/api/fn/kit/route.ts",
  "src/app/api/health/route.ts",
  "src/app/api/test/businesses/\\[id\\]/clock/route.ts",
  "src/app/api/test/businesses/\\[id\\]/outbox/route.ts",
  "src/app/api/test/businesses/\\[id\\]/route.ts",
  "src/app/api/test/businesses/route.ts",
  "src/app/api/webhooks/meta/route.ts",
  "src/app/api/webhooks/resend/route.ts",
  "src/app/api/webhooks/stripe/route.ts",
  "src/app/api/webhooks/twilio/route.ts",
  "src/app/control/page.tsx",
  "src/server/account.ts",
  "src/server/bookingLinks.ts",
  "src/server/bookingPage.ts",
  "src/server/calendarFeeds.ts",
  "src/server/bugReports.ts",
  "src/server/control.ts",
  "src/server/documents.ts",
  "src/server/mcpHttp.ts",
  "src/server/ownerInvites.ts",
  "src/server/portal.ts",
  "src/server/staffSignup.ts",
  "src/server/preview.ts",
  "src/server/publicAi.ts",
  "src/server/site.ts",
  "src/server/zapier.ts",
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  // Plain Node scripts (CommonJS so they can use the globally installed Playwright).
  { files: ["e2e/**/*.cjs"], rules: { "@typescript-eslint/no-require-imports": "off" } },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [...RAW_ADMIN_CLIENT, "src/**/*.test.ts", "src/**/*.dbtest.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "@/lib/supabase/admin", message: "The service-role client sees every business. Use tenantDb(businessId) from @/lib/supabase/tenant, or the user's client (see eslint.config.mjs)." }] }],
    },
  },
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Built sandbox runtime (scripts/build-sandbox.mjs).
    "public/sandbox/**",
    // The Zapier app (CommonJS, its own package; Zapier runs it, not Next).
    "integrations/zapier-app/**",
  ]),
]);

export default eslintConfig;
