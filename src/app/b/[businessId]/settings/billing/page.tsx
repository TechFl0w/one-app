import { Check } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { getClaims } from "@/lib/auth";
import { getEntitlements } from "@/server/billing";
import { ADDON_IDS, ADDONS, billingEnabled, limitLines, PLAN_IDS, PLANS, TRIAL_DAYS } from "@/billing/plans";
import type { Standing } from "@/billing/entitlements";
import type { PlanPrice } from "@/server/billingStripe";
import { choosePlan, openBillingPortal, toggleAddon } from "../../billing-actions";
import { keepStaffOut } from "@/server/settingsAccess";

const STANDING: Record<Standing, { label: string; tone: string }> = {
  off: { label: "Included", tone: "text-ok" },
  trial: { label: "Free trial", tone: "text-info" },
  active: { label: "Active", tone: "text-ok" },
  past_due: { label: "Payment failed", tone: "text-warn" },
  ended: { label: "Read-only", tone: "text-bad" },
};
const money = (p: PlanPrice) => new Intl.NumberFormat("en", { style: "currency", currency: p.currency }).format(p.amount);
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric" }) : null);

/** Settings › Billing: the plan, the trial, and the way to Stripe's checkout and billing portal. */
export default async function BillingPage({ params, searchParams }: PageProps<"/b/[businessId]/settings/billing">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const { supabase } = await getBusinessContext(businessId);
  const { data: claims } = await getClaims();
  const { data: me } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", claims?.claims.sub ?? "").maybeSingle();
  const owner = me?.role === "owner";
  const enabled = billingEnabled();

  // Back from Stripe: read the subscription now rather than wait for the webhook.
  const back = (await searchParams).checkout;
  if (enabled && owner && typeof back === "string") {
    const { refreshFromStripe } = await import("@/server/billingStripe");
    await refreshFromStripe(businessId).catch((err) => console.error("billing refresh", err));
  }
  const e = await getEntitlements(businessId, { fresh: typeof back === "string" });
  const { data: sub } = owner ? await supabase.from("subscriptions").select("stripe_customer_id").eq("business_id", businessId).maybeSingle() : { data: null };
  const stripePrices = enabled && owner ? await import("@/server/billingStripe") : null;
  const [prices, addonPrices]: [Partial<Record<string, PlanPrice>>, Partial<Record<string, PlanPrice>>] = stripePrices
    ? await Promise.all([stripePrices.planPrices().catch(() => ({})), stripePrices.addonPrices().catch(() => ({}))])
    : [{}, {}];
  const subscribed = !!e.plan && (e.standing === "active" || e.standing === "past_due");
  const s = STANDING[e.standing];
  const title = e.plan ? `${PLANS[e.plan].label} plan` : e.standing === "off" ? "Everything included" : e.standing === "trial" ? `Free trial (${TRIAL_DAYS} days)` : "No plan";

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Billing</h1>
        <p className="mt-1 text-sm text-muted">Your Tailor Waves plan. Payments your customers make to you are under Payments.</p>
      </div>

      <section className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold">{title}</h2>
          <span className={`rounded-full border border-line px-2 py-0.5 text-xs font-medium ${s.tone}`}>{s.label}</span>
        </div>
        <div className="space-y-3 p-5 text-sm">
          {e.standing === "off" && <p className="text-muted">Billing isn’t switched on for this server, so nothing is limited.</p>}
          {e.standing === "trial" && e.trialEndsAt && (
            <p>
              Your trial runs until <span className="font-medium">{day(e.trialEndsAt)}</span>. Choose a plan any time — the days left carry over.
            </p>
          )}
          {e.standing === "active" && e.periodEndsAt && (
            <p>
              {e.cancelAtPeriodEnd ? "Stops" : "Renews"} on <span className="font-medium">{day(e.periodEndsAt)}</span>.
            </p>
          )}
          {e.message && <p className={e.readOnly || e.standing === "past_due" ? "text-warn" : "text-muted"}>{e.message}</p>}
          {e.standing !== "off" && (
            <ul className="grid gap-1 text-[13px] text-muted sm:grid-cols-2">
              {limitLines(e).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          )}
          {owner && sub?.stripe_customer_id && (
            <form action={openBillingPortal.bind(null, businessId)}>
              <button className="btn-ghost border border-line">Manage billing — card, invoices, cancel</button>
            </form>
          )}
          {!owner && e.standing !== "off" && <p className="text-[13px] text-muted">The owner manages the plan.</p>}
        </div>
      </section>

      {enabled && owner && (
        <section className="grid gap-4 sm:grid-cols-2">
          {PLAN_IDS.map((id) => {
            const p = PLANS[id];
            const price = prices[id];
            const current = e.plan === id && e.standing !== "ended";
            return (
              <div key={id} className={`card flex flex-col p-5 ${current ? "border-accent" : ""}`}>
                <h3 className="text-base font-semibold">{p.label}</h3>
                <p className="mt-1 text-[13px] text-muted">{p.blurb}</p>
                <p className="mt-3">
                  {price ? (
                    <>
                      <span className="num text-[26px] font-medium tracking-[-0.03em]">{money(price)}</span>
                      <span className="text-[13px] text-muted"> / {price.interval}</span>
                    </>
                  ) : (
                    <span className="text-[13px] text-muted">Price not set up yet</span>
                  )}
                </p>
                <ul className="mt-3 flex-1 space-y-1.5 text-[13px]">
                  {limitLines(p).map((l) => (
                    <li key={l} className="flex gap-2">
                      <Check size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                      {l}
                    </li>
                  ))}
                </ul>
                <form action={choosePlan.bind(null, businessId)} className="mt-4">
                  <input type="hidden" name="plan" value={id} />
                  {!subscribed &&
                    ADDON_IDS.filter((a) => !p[ADDONS[a].feature] && addonPrices[a]).map((a) => (
                      <label key={a} className="mb-3 flex items-start gap-2 text-[13px]">
                        <input type="checkbox" name="addon" value={a} className="mt-0.5" />
                        <span>
                          Add {ADDONS[a].label} <span className="text-muted">(+{money(addonPrices[a]!)} / {addonPrices[a]!.interval})</span>
                        </span>
                      </label>
                    ))}
                  <button className={current ? "btn-ghost w-full border border-line" : "btn-primary w-full"} disabled={!price}>
                    {current ? "Current plan — change in billing" : e.plan && e.standing !== "ended" ? `Switch to ${p.label}` : `Choose ${p.label}`}
                  </button>
                </form>
              </div>
            );
          })}
        </section>
      )}

      {enabled && owner && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">Add-ons</h2>
          {ADDON_IDS.map((a) => {
            const addon = ADDONS[a];
            const price = addonPrices[a];
            const on = e.addons.includes(a);
            const inPlan = !!e.plan && PLANS[e.plan][addon.feature];
            return (
              <div key={a} className="card flex flex-wrap items-center justify-between gap-3 p-5">
                <div className="max-w-xl">
                  <h3 className="text-sm font-semibold">{addon.label}</h3>
                  <p className="mt-1 text-[13px] text-muted">{addon.blurb}</p>
                  <p className="mt-2 text-[13px]">
                    {inPlan ? (on ? "Your plan already includes this, so the add-on can go." : "Included in your plan.") : price ? <span className="num">{money(price)} / {price.interval}</span> : <span className="text-muted">Price not set up yet</span>}
                    {e.standing === "trial" && !inPlan && e[addon.feature] && <span className="text-muted"> · Included while you’re on the free trial.</span>}
                  </p>
                </div>
                {(!inPlan || on) && subscribed && price && (
                  <form action={toggleAddon.bind(null, businessId)}>
                    <input type="hidden" name="addon" value={a} />
                    <input type="hidden" name="on" value={on ? "0" : "1"} />
                    <button className={on ? "btn-ghost border border-line" : "btn-primary"}>{on ? `Remove ${addon.label}` : `Add for ${money(price)} / ${price.interval}`}</button>
                  </form>
                )}
                {!inPlan && !subscribed && <p className="text-[13px] text-muted">Tick it when you choose a plan.</p>}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
