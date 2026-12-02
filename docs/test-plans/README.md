# AI test plans

Plain-English plans Claude follows when testing a business through its MCP tools:

```
ONE_MCP_URL=https://<app>/api/mcp/<businessId> ONE_MCP_TOKEN=one_… npm run ai-explore -- docs/test-plans/screens.md
```

Writes `ai-explore-report.md` (steps, problems, suggestions; exits 1 on FAIL). Use a test business.

The fixed checks (`src/testing/scenarios.ts`) run in CI on every template in memory, and against a
live business with `npm run ai-test` (same env vars; writes `ai-test-report.txt`).

Add a plan: a goal line, then numbered steps saying what to do and what should happen.

**Browser plans** (what MCP tools can't reach: the setup wizard, forms, calendar, Stripe Checkout)
are for an AI with a browser — Claude in Chrome, computer use or Playwright: hand it the file and
the app's address. `browser-onboarding.md` covers onboarding, previews, forms, the calendar and
buying AI credit (Stripe test mode only). `browser-full.md` is the whole app, in 20 sections you can
run one at a time: sign-in, every template, records, boards and calendars, edit mode, the assistant,
automations, online booking, quotes and invoices, payments, website, inbox, connections, import,
activity, settings and dark/phone sweeps, the public demo, keeping businesses apart, and cleanup.
