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
  },
};

export const planForLookupKey = (key: string | null | undefined): PlanId | null => PLAN_IDS.find((id) => PLANS[id].lookupKey === key) ?? null;

/** Free trial, no card needed. */
export const TRIAL_DAYS = 14;
export const trialLimits = (env: Record<string, string | undefined> = process.env): PlanLimits => {
  const free = Number(env.ONE_FREE_AI_USD);
  return { seats: 3, aiMonthlyUsd: Number.isFinite(free) && free >= 0 ? free : 5, customDomain: true, whatsapp: false };
};

/** Billing is switched on per deployment (ONE_BILLING=on, with Stripe set up). Off: everything is allowed, as before. */
export const billingEnabled = (env: Record<string, string | undefined> = process.env) => env.ONE_BILLING === "on" && !!env.STRIPE_SECRET_KEY;

/** What we limit, in words, for the plan cards and "upgrade to …" messages. */
export function limitLines(l: PlanLimits): string[] {
  return [
    l.seats === null ? "Unlimited team members" : l.seats === 1 ? "Just you" : `Up to ${l.seats} people`,
    l.aiMonthlyUsd === null ? "Assistant included" : `$${l.aiMonthlyUsd} of assistant use a month`,
    l.customDomain ? "Your own website domain" : "Website on a Tailor Waves address",
    l.whatsapp ? "WhatsApp and texts" : "Email only (no WhatsApp line)",
  ];
}
