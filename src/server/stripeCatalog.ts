import "server-only";
import type Stripe from "stripe";
import { CATALOG, CATALOG_CURRENCY, catalogItem, formatCents, priceChange, pricingWritable, type CatalogItem, type CurrentPrice } from "@/billing/catalog";
import { PLANS, PLAN_IDS } from "@/billing/plans";
import { keyIsLive, PLAN_KIND } from "@/billing/stripeEvents";
import { log } from "@/lib/log";
import { clearPriceCache } from "./billingStripe";
import { requirePlatformAdmin } from "./control";
import { stripeClient } from "./payments";

/**
 * Control center › Pricing: Tailor Waves' own prices, set from the app. Stripe never edits a price, so a
 * change makes a new price, moves the lookup key to it (new checkouts use it at once) and archives the
 * old one. Current subscribers stay on what they pay unless the change says to move them, which takes
 * effect from their next bill. The billing portal's plan switcher is kept on the current prices.
 */

export interface CatalogRow extends CatalogItem {
  current: (CurrentPrice & { id: string }) | null;
}

export interface PricingView {
  configured: boolean;
  live: boolean;
  writable: boolean;
  rows: CatalogRow[];
  error?: string;
}

export type PricingResult = { ok: true; message: string } | { ok: false; error: string };

const productIdOf = (p: Stripe.Price["product"]) => (typeof p === "string" ? p : p.id);
const toCurrent = (p: Stripe.Price): CatalogRow["current"] =>
  p.unit_amount === null ? null : { id: p.id, cents: p.unit_amount, currency: p.currency, interval: p.recurring?.interval ?? "one-time" };

async function activePrice(stripe: Stripe, lookupKey: string): Promise<Stripe.Price | null> {
  return (await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })).data[0] ?? null;
}

export async function readPricing(): Promise<PricingView> {
  await requirePlatformAdmin();
  const key = process.env.STRIPE_SECRET_KEY;
  const empty = CATALOG.map((i) => ({ ...i, current: null }));
  if (!key) return { configured: false, live: false, writable: false, rows: empty };
  const base = { configured: true, live: keyIsLive(key), writable: pricingWritable() };
  try {
    const list = await stripeClient().prices.list({ lookup_keys: CATALOG.map((i) => i.lookupKey), active: true, limit: 20 });
    const rows = CATALOG.map((i) => {
      const p = list.data.find((x) => x.lookup_key === i.lookupKey);
      return { ...i, current: p ? toCurrent(p) : null };
    });
    return { ...base, rows };
  } catch (e) {
    log.error("pricing.read_failed", {}, e);
    return { ...base, rows: empty, error: "Couldn’t read the prices from Stripe. Check STRIPE_SECRET_KEY on this deployment." };
  }
}

/** The product a lookup key belongs to: the price holding the key (even archived), or a new product. */
async function productFor(stripe: Stripe, item: CatalogItem, current: Stripe.Price | null): Promise<string> {
  if (current) return productIdOf(current.product);
  const held = (await stripe.prices.list({ lookup_keys: [item.lookupKey], limit: 1 })).data[0];
  if (held) return productIdOf(held.product);
  const product = await stripe.products.create(
    { name: item.name, metadata: { kind: PLAN_KIND, lookup_key: item.lookupKey } },
    { idempotencyKey: `one-catalog-product-${item.lookupKey}` },
  );
  return product.id;
}

const MOVABLE = new Set<string>(["active", "trialing", "past_due"]);

/** Moves every current subscription line on `fromPrice` to `toPrice`, from the next bill (no charge now). */
async function moveSubscribers(stripe: Stripe, fromPrice: string, toPrice: string): Promise<{ moved: number; failed: number }> {
  let moved = 0;
  let failed = 0;
  for await (const sub of stripe.subscriptions.list({ price: fromPrice, status: "all", limit: 100 })) {
    if (!MOVABLE.has(sub.status)) continue;
    for (const item of sub.items.data) {
      if (item.price.id !== fromPrice) continue;
      try {
        await stripe.subscriptionItems.update(item.id, { price: toPrice, proration_behavior: "none" }, { idempotencyKey: `one-move-${item.id}-${toPrice}` });
        moved++;
      } catch (e) {
        failed++;
        log.error("pricing.move_failed", { subscriptionId: sub.id, itemId: item.id }, e);
      }
    }
  }
  return { moved, failed };
}

/** Keeps the billing portal's plan switcher on the current plan prices (made the first time). */
export async function syncPortal(stripe: Stripe): Promise<void> {
  const prices = (await stripe.prices.list({ lookup_keys: PLAN_IDS.map((id) => PLANS[id].lookupKey), active: true, limit: 10 })).data;
  const products = prices.map((p) => ({ product: productIdOf(p.product), prices: [p.id] }));
  const features: Stripe.BillingPortal.ConfigurationCreateParams.Features = {
    customer_update: { enabled: true, allowed_updates: ["email", "address", "name"] },
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    subscription_cancel: { enabled: true, mode: "at_period_end" },
    subscription_update:
      products.length >= 2
        ? { enabled: true, default_allowed_updates: ["price"], products, proration_behavior: "create_prorations" }
        : { enabled: false },
  };
  const ours = (await stripe.billingPortal.configurations.list({ active: true, limit: 100 })).data.find((c) => c.metadata?.kind === PLAN_KIND);
  if (ours) await stripe.billingPortal.configurations.update(ours.id, { features });
  else await stripe.billingPortal.configurations.create({ features, metadata: { kind: PLAN_KIND } });
}

/**
 * Sets one price. The Stripe work, without the admin check (that's in setPrice / setUpMissingPrices).
 * `moveCurrent` moves current subscribers from the old price to the new one, from their next bill.
 */
export async function applyPrice(stripe: Stripe, item: CatalogItem, cents: number, moveCurrent: boolean): Promise<PricingResult & { priceId?: string }> {
  const current = await activePrice(stripe, item.lookupKey);
  const change = priceChange(current ? toCurrent(current) : null, cents);
  if (change === "same") return { ok: true, message: `${item.name} is already ${formatCents(cents)} a month.` };
  const product = await productFor(stripe, item, current);
  const created = await stripe.prices.create(
    {
      product,
      currency: CATALOG_CURRENCY,
      unit_amount: cents,
      recurring: { interval: "month" },
      lookup_key: item.lookupKey,
      transfer_lookup_key: true,
      tax_behavior: "exclusive",
      metadata: { kind: PLAN_KIND },
    },
    { idempotencyKey: `one-price-${item.lookupKey}-${cents}-${current?.id ?? "first"}` },
  );
  let movedLine = "";
  if (current) {
    // Archived: no new checkout can pick it. Subscribers still on it keep paying it.
    await stripe.prices.update(current.id, { active: false });
    if (moveCurrent) {
      const { moved, failed } = await moveSubscribers(stripe, current.id, created.id);
      movedLine = ` ${moved} current subscriber${moved === 1 ? "" : "s"} moved to it from their next bill${failed ? `; ${failed} couldn’t be moved (see the logs)` : ""}.`;
    } else {
      movedLine = ` Current subscribers stay on ${formatCents(current.unit_amount ?? 0, current.currency)}.`;
    }
  }
  if (item.kind === "plan") await syncPortal(stripe);
  const what = current ? `now ${formatCents(cents)} a month for new sign-ups.` : `set at ${formatCents(cents)} a month.`;
  return { ok: true, message: `${item.name} is ${what}${movedLine}`, priceId: created.id };
}

function guard(): PricingResult | null {
  if (pricingWritable()) return null;
  if (!process.env.STRIPE_SECRET_KEY) return { ok: false, error: "Stripe isn’t set up on this deployment (STRIPE_SECRET_KEY)." };
  return { ok: false, error: "Live prices are locked. Set ONE_PRICING_LIVE=on on this deployment to change them." };
}

export async function setPrice(lookupKey: string, cents: number, moveCurrent: boolean): Promise<PricingResult> {
  const { email } = await requirePlatformAdmin();
  const item = catalogItem(lookupKey);
  if (!item) return { ok: false, error: "That isn’t one of Tailor Waves’ prices." };
  const blocked = guard();
  if (blocked) return blocked;
  try {
    const r = await applyPrice(stripeClient(), item, cents, moveCurrent);
    log.info("pricing.set", { lookupKey, cents, moveCurrent, by: email, live: keyIsLive(process.env.STRIPE_SECRET_KEY) });
    return r.ok ? { ok: true, message: r.message } : r;
  } catch (e) {
    log.error("pricing.set_failed", { lookupKey, cents }, e);
    return { ok: false, error: `Stripe didn’t take the change: ${e instanceof Error ? e.message : "unknown error"}` };
  } finally {
    clearPriceCache();
  }
}

/** Creates every price that doesn't exist yet, at its starting amount. Existing prices are left alone. */
export async function setUpMissingPrices(): Promise<PricingResult> {
  const { email } = await requirePlatformAdmin();
  const blocked = guard();
  if (blocked) return blocked;
  const stripe = stripeClient();
  const made: string[] = [];
  try {
    for (const item of CATALOG) {
      if (await activePrice(stripe, item.lookupKey)) continue;
      await applyPrice(stripe, item, item.defaultCents, false);
      made.push(`${item.name} ${formatCents(item.defaultCents)}`);
    }
    if (made.length) await syncPortal(stripe);
    log.info("pricing.set_up", { made: made.length, by: email });
    return { ok: true, message: made.length ? `Set up: ${made.join(", ")}.` : "Every price is already set up." };
  } catch (e) {
    log.error("pricing.set_up_failed", {}, e);
    return { ok: false, error: `Stripe didn’t take it: ${e instanceof Error ? e.message : "unknown error"}${made.length ? ` (set up so far: ${made.join(", ")})` : ""}` };
  } finally {
    clearPriceCache();
  }
}
