import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tenantDb } from "@/lib/supabase/tenant";
import { log } from "@/lib/log";
import { entitlementsFor, planNotice, PlanLimitError, ReadOnlyError, type Entitlements, type SubscriptionRow } from "@/billing/entitlements";
import { billingEnabled, PLANS, TRIAL_DAYS, type PlanId } from "@/billing/plans";

/**
 * Entitlements on the server (launch plan item 30): what a business's plan allows, and the guards
 * every write path calls. With billing off (ONE_BILLING unset) nothing is limited and no query runs.
 * If the subscription can't be read, the business is let through (logged): a billing hiccup must
 * not freeze a business that has paid.
 */

const COLUMNS = "status, plan, trial_end, current_period_end, cancel_at_period_end, addons";
const TTL_MS = 15_000;
const cache = new Map<string, { at: number; value: Entitlements }>();

/** Forget cached entitlements (after a webhook or checkout changed them). */
export function clearEntitlements(businessId?: string) {
  if (businessId) cache.delete(businessId);
  else cache.clear();
}

/** The trial starts when a business is first seen with billing on (new businesses, and existing ones on launch day). */
export async function startTrial(db: SupabaseClient, now = new Date()): Promise<SubscriptionRow | null> {
  const trialEnd = new Date(now.getTime() + TRIAL_DAYS * 86_400_000).toISOString();
  const { error } = await db.from("subscriptions").upsert({ status: "trial", trial_end: trialEnd }, { onConflict: "business_id", ignoreDuplicates: true });
  if (error) throw new Error(`Could not start the trial: ${error.message}`);
  const { data, error: readError } = await db.from("subscriptions").select(COLUMNS).maybeSingle();
  if (readError) throw new Error(readError.message);
  return data as SubscriptionRow | null;
}

export async function getEntitlements(businessId: string, opts: { fresh?: boolean } = {}): Promise<Entitlements> {
  if (!billingEnabled()) return entitlementsFor(null, { enabled: false });
  const hit = cache.get(businessId);
  if (!opts.fresh && hit && Date.now() - hit.at < TTL_MS) return hit.value;
  let value: Entitlements;
  try {
    const db = tenantDb(businessId);
    const { data, error } = await db.from("subscriptions").select(COLUMNS).maybeSingle();
    if (error) throw new Error(error.message);
    value = entitlementsFor((data as SubscriptionRow | null) ?? (await startTrial(db)), { enabled: true });
  } catch (e) {
    log.error("billing.entitlements_unavailable", { businessId }, e);
    return entitlementsFor(null, { enabled: false });
  }
  cache.set(businessId, { at: Date.now(), value });
  return value;
}

/** Every write path calls this: a lapsed plan makes the business read-only (nothing is deleted). */
export async function assertWritable(businessId: string): Promise<void> {
  const e = await getEntitlements(businessId);
  if (e.readOnly) throw new ReadOnlyError();
}

const cheapestWith = (feature: "customDomain" | "whatsapp"): PlanId | undefined => (Object.values(PLANS).find((p) => p[feature])?.id);

/** Features some plans don't include. */
export async function assertFeature(businessId: string, feature: "customDomain" | "whatsapp"): Promise<void> {
  const e = await getEntitlements(businessId);
  if (e.readOnly) throw new ReadOnlyError();
  if (e[feature]) return;
  const plan = cheapestWith(feature);
  if (feature === "whatsapp") throw new PlanLimitError(`Your own phone number comes with the ${plan ? PLANS[plan].label : "next"} plan, or add “Your own local number” to your plan in Settings › Billing.`);
  throw new PlanLimitError(`Your own website domain comes with the ${plan ? PLANS[plan].label : "next"} plan. Upgrade in Settings › Billing.`);
}

/** Whether AI apps (MCP) may connect: the plan includes it, or the Connect AI apps add-on is on. */
export async function aiAppsAllowed(businessId: string): Promise<boolean> {
  return (await getEntitlements(businessId)).aiApps;
}

export const AI_APPS_OFF = "Connecting AI apps is an add-on on this plan. The owner can turn it on in Tailor Waves under Settings › Billing.";

/** Before adding someone to the business: `current` people already have access (or are invited). */
export async function assertSeatFree(businessId: string, current: number): Promise<void> {
  const e = await getEntitlements(businessId);
  if (e.readOnly) throw new ReadOnlyError();
  if (e.seats === null || current < e.seats) return;
  throw new PlanLimitError(`Your plan includes ${e.seats} ${e.seats === 1 ? "person" : "people"}. Upgrade in Settings › Billing to add more.`);
}

/** Businesses whose plan has lapsed, for background jobs that loop over every business (service-role `admin`). */
export async function lockedBusinesses(admin: SupabaseClient, now = new Date()): Promise<Set<string>> {
  if (!billingEnabled()) return new Set();
  const { data, error } = await admin.from("subscriptions").select(`business_id, ${COLUMNS}`).limit(100000);
  if (error) {
    log.error("billing.locked_unavailable", {}, error);
    return new Set();
  }
  return new Set(((data ?? []) as (SubscriptionRow & { business_id: string })[]).filter((r) => entitlementsFor(r, { enabled: true, now }).readOnly).map((r) => r.business_id));
}

/** For the banner across the app. */
export async function planBanner(businessId: string): Promise<{ notice: string | null; readOnly: boolean; standing: Entitlements["standing"] }> {
  const e = await getEntitlements(businessId);
  return { notice: planNotice(e), readOnly: e.readOnly, standing: e.standing };
}

/** Nightly: businesses nobody has opened since billing was switched on start their trial too. */
export async function startMissingTrials(admin: SupabaseClient, now = new Date()): Promise<number> {
  if (!billingEnabled()) return 0;
  const [{ data: all, error: e1 }, { data: have, error: e2 }] = await Promise.all([
    admin.from("businesses").select("id").limit(100000),
    admin.from("subscriptions").select("business_id").limit(100000),
  ]);
  if (e1 || e2) throw new Error(`Could not list businesses for trials: ${(e1 ?? e2)!.message}`);
  const started = new Set((have ?? []).map((r) => r.business_id as string));
  const missing = (all ?? []).map((r) => r.id as string).filter((id) => !started.has(id));
  if (!missing.length) return 0;
  const trialEnd = new Date(now.getTime() + TRIAL_DAYS * 86_400_000).toISOString();
  const { error } = await admin.from("subscriptions").upsert(missing.map((business_id) => ({ business_id, status: "trial", trial_end: trialEnd })), { onConflict: "business_id", ignoreDuplicates: true });
  if (error) throw new Error(`Could not start trials: ${error.message}`);
  return missing.length;
}
