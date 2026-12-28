/**
 * What Tailor Waves sells (launch plan item 28). Prices live in Stripe, found by each plan's lookup key
 * (Stripe → Product catalog → price → "Lookup key"), so a price change needs no deploy. What each
 * plan *allows* lives here, because the code enforces it.
 *
 * DECISION NEEDED: the plans, limits and trial length below are placeholders until they're decided.
 */

export const PLAN_IDS = ["starter", "pro"] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export const isPlanId = (v: unknown): v is PlanId => PLAN_IDS.includes(v as PlanId);

/** What a business may use. `null` = no limit. */
export interface PlanLimits {
  /** People with access, owner included. */
  seats: number | null;
  /** AI assistant spend included each calendar month (USD); bought credit comes on top. */
  aiMonthlyUsd: number | null;
  /** The business's own domain for its website. */
  customDomain: boolean;
  /** A WhatsApp / text line. */
  whatsapp: boolean;
  /** Connect AI apps (Claude, ChatGPT…) to the business's MCP server. */
  aiApps: boolean;
}

export interface Plan extends PlanLimits {
  id: PlanId;
  label: string;
  blurb: string;
  /** Stripe price lookup key for the monthly price. */
  lookupKey: string;
}

export const PLANS: Record<PlanId, Plan> = {
  starter: {
    id: "starter",
    label: "Starter",
    blurb: "For one person running the business.",
    lookupKey: "one_starter_monthly",
    seats: 2,
    aiMonthlyUsd: 5,
    customDomain: false,
    whatsapp: false,
    aiApps: false,
  },
  pro: {
    id: "pro",
    label: "Pro",
    blurb: "For a team, with your own domain and WhatsApp.",
    lookupKey: "one_pro_monthly",
    seats: 10,
    aiMonthlyUsd: 20,
    customDomain: true,
    whatsapp: true,
    aiApps: true,
  },
};

/**
 * Add-ons: extra monthly lines on the same subscription (one card, one invoice). Each turns on a
 * feature the plan doesn't include. The price lives in Stripe under the lookup key, like the plans.
 */
export const ADDON_IDS = ["ai_apps", "local_number"] as const;
export type AddonId = (typeof ADDON_IDS)[number];
export const isAddonId = (v: unknown): v is AddonId => ADDON_IDS.includes(v as AddonId);

export interface Addon {
  id: AddonId;
  label: string;
  blurb: string;
  lookupKey: string;
  /** The feature it turns on. */
  feature: "aiApps" | "whatsapp";
}

export const ADDONS: Record<AddonId, Addon> = {
  ai_apps: {
    id: "ai_apps",
    label: "Connect AI apps",
    blurb: "Work on your business from Claude, ChatGPT and other AI apps (MCP). Their AI does the thinking, so it doesn’t use your assistant allowance.",
    lookupKey: "one_ai_apps_monthly",
    feature: "aiApps",
  },
  // Every shop texts its staff from Tailor Waves' shared number; this gives the shop its own local
  // number (bought in Tailor Waves' Twilio account, under the shop's sub-account) for staff texts,
  // customer texts and WhatsApp. Price: Stripe lookup key below (set it in Stripe, no deploy).
  local_number: {
    id: "local_number",
    label: "Your own local number",
    blurb: "A local phone number for your shop, in your own area code, for staff texts, customer texts and WhatsApp. Without it, staff texts go from Tailor Waves’ number with your shop’s name in front.",
    lookupKey: "one_local_number_monthly",
    feature: "whatsapp",
  },
};

export const addonForLookupKey = (key: string | null | undefined): AddonId | null => ADDON_IDS.find((id) => ADDONS[id].lookupKey === key) ?? null;
/** Add-on ids from a stored list, dropping anything unknown. */
export const cleanAddons = (v: unknown): AddonId[] => (Array.isArray(v) ? [...new Set(v.filter(isAddonId))] : []);

export const planForLookupKey = (key: string | null | undefined): PlanId | null => PLAN_IDS.find((id) => PLANS[id].lookupKey === key) ?? null;

/** Free trial, no card needed. */
export const TRIAL_DAYS = 14;
export const trialLimits = (env: Record<string, string | undefined> = process.env): PlanLimits => {
  const free = Number(env.ONE_FREE_AI_USD);
  return { seats: 3, aiMonthlyUsd: Number.isFinite(free) && free >= 0 ? free : 5, customDomain: true, whatsapp: false, aiApps: true };
};

/** Billing is switched on per deployment (ONE_BILLING=on, with Stripe set up). Off: everything is allowed, as before. */
export const billingEnabled = (env: Record<string, string | undefined> = process.env) => env.ONE_BILLING === "on" && !!env.STRIPE_SECRET_KEY;

/** What we limit, in words, for the plan cards and "upgrade to …" messages. */
export function limitLines(l: PlanLimits): string[] {
  return [
    l.seats === null ? "Unlimited team members" : l.seats === 1 ? "Just you" : `Up to ${l.seats} people`,
    l.aiMonthlyUsd === null ? "Assistant included" : `$${l.aiMonthlyUsd} of assistant use a month`,
    l.customDomain ? "Your own website domain" : "Website on a Tailor Waves address",
    l.whatsapp ? "Your own number for texts and WhatsApp" : "Staff texts from Tailor Waves’ number (own number as an add-on)",
    l.aiApps ? "Connect Claude, ChatGPT and other AI apps" : "AI apps as an add-on",
  ];
}
