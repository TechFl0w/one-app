import { ADDON_IDS, ADDONS, PLAN_IDS, PLANS, type AddonId, type PlanId } from "./plans";
import { keyIsLive } from "./stripeEvents";

/**
 * Tailor Waves' price list in Stripe: one product per plan and add-on, each with a monthly price
 * under its lookup key (the key the app finds it by). Set and changed from Control center › Pricing.
 * The amounts here are only the starting point, used until a price is set.
 */

export const CATALOG_CURRENCY = "cad";

export interface CatalogItem {
  lookupKey: string;
  /** Product name in Stripe: shows on Checkout, invoices and the billing portal. */
  name: string;
  kind: "plan" | "addon";
  /** Starting price in cents of CATALOG_CURRENCY. */
  defaultCents: number;
}

const DEFAULT_CENTS: Record<PlanId | AddonId, number> = { starter: 4900, pro: 9900, ai_apps: 1900, local_number: 1000 };

export const CATALOG: CatalogItem[] = [
  ...PLAN_IDS.map((id) => ({ lookupKey: PLANS[id].lookupKey, name: `Tailor Waves ${PLANS[id].label}`, kind: "plan" as const, defaultCents: DEFAULT_CENTS[id] })),
  ...ADDON_IDS.map((id) => ({ lookupKey: ADDONS[id].lookupKey, name: `Tailor Waves: ${ADDONS[id].label}`, kind: "addon" as const, defaultCents: DEFAULT_CENTS[id] })),
];

export const catalogItem = (lookupKey: unknown): CatalogItem | null => CATALOG.find((i) => i.lookupKey === lookupKey) ?? null;

const MIN_CENTS = 100;
const MAX_CENTS = 9_999_900;

/** "49", "49.5", "$1,049.00" → cents. Null for anything else, or outside $1 to $99,999. */
export function parseAmount(input: unknown): number | null {
  const s = String(input ?? "").replace(/[$\s,]/g, "");
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents >= MIN_CENTS && cents <= MAX_CENTS ? cents : null;
}

export interface CurrentPrice {
  cents: number;
  currency: string;
  interval: string;
}

/** What setting `cents` would do: nothing, add the first price, or replace the current one. */
export function priceChange(current: CurrentPrice | null, cents: number, currency = CATALOG_CURRENCY): "same" | "new" | "change" {
  if (!current) return "new";
  return current.cents === cents && current.currency.toLowerCase() === currency && current.interval === "month" ? "same" : "change";
}

/**
 * Whether this deployment may set prices: always with a test key; with a live key only once
 * ONE_PRICING_LIVE=on is set on purpose, so live prices never change by accident.
 */
export function pricingWritable(env: Record<string, string | undefined> = process.env): boolean {
  const key = env.STRIPE_SECRET_KEY;
  if (!key) return false;
  return !keyIsLive(key) || env.ONE_PRICING_LIVE === "on";
}

export const formatCents = (cents: number, currency = CATALOG_CURRENCY) =>
  `${new Intl.NumberFormat("en-CA", { style: "currency", currency: currency.toUpperCase(), currencyDisplay: "narrowSymbol" }).format(cents / 100)} ${currency.toUpperCase()}`;
