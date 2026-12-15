import { ADDONS, cleanAddons, isPlanId, PLANS, trialLimits, type AddonId, type PlanId, type PlanLimits } from "./plans";

/**
 * What a business may do right now (launch plan item 30), from its subscription row. Pure: the
 * standing is derived from dates on read, never stored (docs/data-rules.md). Losing a plan makes
 * the business read-only; nothing is ever deleted.
 */

/** Our own trial before any Stripe subscription, then Stripe's subscription statuses. */
export const SUBSCRIPTION_STATUSES = ["trial", "trialing", "active", "past_due", "unpaid", "canceled", "incomplete", "incomplete_expired", "paused"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export interface SubscriptionRow {
  status: string;
  plan: string | null;
  trial_end: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  /** Add-on ids on the subscription (see ADDONS). */
  addons?: string[] | null;
}

export type Standing = "off" | "trial" | "active" | "past_due" | "ended";

export interface Entitlements extends PlanLimits {
  standing: Standing;
  plan: PlanId | null;
  /** True when the plan has lapsed: data can be read and exported, not changed. */
  readOnly: boolean;
  trialEndsAt: string | null;
  /** When the paid period ends (renews, or stops if cancelAtPeriodEnd). */
  periodEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  /** Add-ons the business pays for (only while the plan is paid). */
  addons: AddonId[];
  /** A line to show the owner, or null when all is well. */
  message: string | null;
}

const UNLIMITED: PlanLimits = { seats: null, aiMonthlyUsd: null, customDomain: true, whatsapp: true, aiApps: true };

export const READ_ONLY_MESSAGE = "This business is read-only because its plan has ended. Choose a plan in Settings › Billing to make changes again — nothing has been deleted.";

export function entitlementsFor(row: SubscriptionRow | null, opts: { enabled: boolean; now?: Date; env?: Record<string, string | undefined> }): Entitlements {
  const now = opts.now ?? new Date();
  const base = { trialEndsAt: row?.trial_end ?? null, periodEndsAt: row?.current_period_end ?? null, cancelAtPeriodEnd: !!row?.cancel_at_period_end, addons: [] as AddonId[] };
  if (!opts.enabled) return { ...UNLIMITED, ...base, standing: "off", plan: null, readOnly: false, message: null };

  const trial = (): Entitlements => ({ ...trialLimits(opts.env), ...base, standing: "trial", plan: null, readOnly: false, message: null });
  const ended = (message: string): Entitlements => ({ ...trialLimits(opts.env), ...base, standing: "ended", plan: null, readOnly: true, message });
  // An unknown plan id gets the smallest plan's limits rather than none.
  const plan: PlanId = isPlanId(row?.plan) ? row.plan : "starter";
  const addons = cleanAddons(row?.addons);
  const paid = (standing: "active" | "past_due", message: string | null): Entitlements => {
    const limits: PlanLimits = { ...PLANS[plan] };
    for (const a of addons) limits[ADDONS[a].feature] = true;
    return { ...limits, ...base, addons, standing, plan, readOnly: false, message };
  };
  const inFuture = (iso: string | null) => !!iso && new Date(iso).getTime() > now.getTime();

  if (!row) return trial(); // the server starts the trial on first use
  switch (row.status as SubscriptionStatus) {
    case "trial":
      return inFuture(row.trial_end) ? trial() : ended("Your free trial has ended. Choose a plan to keep working — nothing has been deleted.");
    case "trialing":
    case "active":
      return paid("active", row.cancel_at_period_end && row.current_period_end ? `Your plan stops on ${row.current_period_end.slice(0, 10)}.` : null);
    case "past_due":
      return paid("past_due", "Your last payment didn’t go through. Update your card in Settings › Billing to keep your plan.");
    case "incomplete":
      // The first payment is still being confirmed: the trial carries on meanwhile.
      return inFuture(row.trial_end) ? trial() : ended("Your first payment hasn’t gone through yet. Finish it in Settings › Billing.");
    default:
      return ended("Your plan has ended. Choose a plan to keep working — nothing has been deleted.");
  }
}

export class ReadOnlyError extends Error {
  readonly code = "read_only";
  constructor(message = READ_ONLY_MESSAGE) {
    super(message);
    this.name = "ReadOnlyError";
  }
}

export class PlanLimitError extends Error {
  readonly code = "plan_limit";
  constructor(message: string) {
    super(message);
    this.name = "PlanLimitError";
  }
}

/** The one line the app shows across the top, if any: a lapsed or failing plan, a stop date, a trial in its last 3 days. */
export function planNotice(e: Entitlements, now = new Date()): string | null {
  if (e.message) return e.message;
  if (e.standing !== "trial" || !e.trialEndsAt) return null;
  const days = Math.ceil((new Date(e.trialEndsAt).getTime() - now.getTime()) / 86_400_000);
  return days <= 3 ? `Your free trial ends in ${days} ${days === 1 ? "day" : "days"}. Choose a plan to keep everything running.` : null;
}
