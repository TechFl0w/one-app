#!/usr/bin/env node
/**
 * The usual way to set prices is in the app: Control center › Pricing (src/server/stripeCatalog.ts).
 * This script does the same from a terminal.
 *
 * Sets up Tailor Waves' plans and add-ons in Stripe: one product each, with a monthly price that
 * carries the lookup key the app looks for (src/billing/plans.ts). Safe to run again: a price that
 * already matches is left alone; a changed amount gets a new price and the lookup key moves to it
 * (subscribers keep their old price until moved in Stripe).
 *
 *   STRIPE_SECRET_KEY=sk_test_… node scripts/stripe-catalog.mjs            # test mode
 *   STRIPE_SECRET_KEY=sk_test_… node scripts/stripe-catalog.mjs --dry-run  # show what it would do
 *   STRIPE_SECRET_KEY=sk_live_… node scripts/stripe-catalog.mjs --live     # live mode, only on purpose
 *
 * Amounts are in cents of CATALOG_CURRENCY (default cad). Override one with e.g. STARTER_CENTS=5900.
 */
import Stripe from "stripe";

const args = new Set(process.argv.slice(2));
const key = process.env.STRIPE_SECRET_KEY ?? "";
const live = /^(sk|rk)_live_/.test(key);
if (!/^(sk|rk)_(test|live)_/.test(key)) {
  console.error("Set STRIPE_SECRET_KEY to a Stripe secret key first.");
  process.exit(1);
}
if (live && !args.has("--live")) {
  console.error("That's a LIVE key. Live prices are only set up on purpose: add --live once the prices are agreed.");
  process.exit(1);
}
const dryRun = args.has("--dry-run");
const currency = (process.env.CATALOG_CURRENCY ?? "cad").toLowerCase();
const cents = (name, fallback) => {
  const v = Number(process.env[name]);
  return Number.isInteger(v) && v > 0 ? v : fallback;
};

// Keep the lookup keys in step with src/billing/plans.ts.
const CATALOG = [
  { lookupKey: "one_starter_monthly", name: "Tailor Waves Starter", amount: cents("STARTER_CENTS", 4900) },
  { lookupKey: "one_pro_monthly", name: "Tailor Waves Pro", amount: cents("PRO_CENTS", 9900) },
  { lookupKey: "one_ai_apps_monthly", name: "Tailor Waves: Connect AI apps", amount: cents("AI_APPS_CENTS", 1900) },
];

const stripe = new Stripe(key);
const money = (n) => new Intl.NumberFormat("en", { style: "currency", currency }).format(n / 100);

console.log(`Stripe ${live ? "LIVE" : "test"} mode, ${currency.toUpperCase()}${dryRun ? " (dry run)" : ""}`);
for (const item of CATALOG) {
  const existing = (await stripe.prices.list({ lookup_keys: [item.lookupKey], active: true, limit: 1, expand: ["data.product"] })).data[0];
  if (existing && existing.unit_amount === item.amount && existing.currency === currency && existing.recurring?.interval === "month") {
    console.log(`= ${item.lookupKey}: ${money(item.amount)} / month already set`);
    continue;
  }
  const productId = existing ? (typeof existing.product === "string" ? existing.product : existing.product.id) : null;
  console.log(`${existing ? "~" : "+"} ${item.lookupKey}: ${money(item.amount)} / month${existing ? ` (was ${existing.unit_amount / 100} ${existing.currency.toUpperCase()})` : ""}`);
  if (dryRun) continue;
  const product = productId ?? (await stripe.products.create({ name: item.name, metadata: { kind: "one_plan", lookup_key: item.lookupKey } }, { idempotencyKey: `one-catalog-product-${item.lookupKey}` })).id;
  await stripe.prices.create({
    product,
    currency,
    unit_amount: item.amount,
    recurring: { interval: "month" },
    lookup_key: item.lookupKey,
    transfer_lookup_key: true,
    tax_behavior: "exclusive",
    metadata: { kind: "one_plan" },
  });
}
console.log("Done. The app reads these within 10 minutes (price cache).");
