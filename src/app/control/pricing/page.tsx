import { formatCents } from "@/billing/catalog";
import { readPricing } from "@/server/stripeCatalog";
import { PriceForm, SetUpPrices } from "./PriceForms";

export const dynamic = "force-dynamic";

/**
 * Tailor Waves' own prices (plans and add-ons), set here and kept in Stripe. A change applies to new
 * sign-ups at once; current subscribers move only when the change says so.
 */
export default async function ControlPricing() {
  const view = await readPricing();
  const locked = !view.writable;
  const missing = view.rows.some((r) => !r.current);
  return (
    <main className="mx-auto w-full max-w-[1100px] flex-1 space-y-5 px-4 py-6 md:px-8">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Pricing</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          What shops pay each month. A new price is used for new sign-ups straight away. People already subscribed keep what they pay, unless you tick the box to move them; then the new price starts on their next bill.
        </p>
      </div>

      {!view.configured && <p className="rounded-lg border border-dashed border-line p-4 text-sm text-muted">Stripe isn’t set up on this deployment yet (STRIPE_SECRET_KEY).</p>}
      {view.configured && (
        <p className={`rounded-lg px-4 py-2.5 text-sm ${view.live ? "bg-warn/10 text-warn" : "bg-ink/[0.05] text-ink"}`}>
          {view.live
            ? view.writable
              ? "Live mode: changes here change what real customers are charged."
              : "Live mode, locked: prices can’t be changed here until ONE_PRICING_LIVE=on is set on this deployment."
            : "Test mode: nothing here charges real money."}
        </p>
      )}
      {view.error && <p className="rounded-lg bg-red-50 px-4 py-2.5 text-sm text-red-700">{view.error}</p>}

      {view.configured && missing && !view.error && (
        <section className="card space-y-2 p-5">
          <h2 className="text-sm font-semibold">Not set up yet</h2>
          <p className="text-sm text-muted">Creates the missing plans and add-ons in Stripe at their starting prices. You can change any of them below afterwards.</p>
          <SetUpPrices disabled={locked} />
        </section>
      )}

      <section className="card divide-y divide-line-soft">
        {view.rows.map((r) => (
          <div key={r.lookupKey} className="grid gap-3 p-5 md:grid-cols-[1fr_1.4fr]">
            <div>
              <h2 className="text-sm font-semibold">{r.name}</h2>
              <p className="mt-0.5 text-[13px] text-muted">
                {r.kind === "plan" ? "Plan" : "Add-on"} ·{" "}
                {r.current ? <>{formatCents(r.current.cents, r.current.currency)} a {r.current.interval}</> : <>not set up (starts at {formatCents(r.defaultCents)})</>}
              </p>
              <p className="num mt-0.5 text-[12px] text-faint">{r.lookupKey}</p>
            </div>
            <PriceForm
              lookupKey={r.lookupKey}
              currentAmount={((r.current?.cents ?? r.defaultCents) / 100).toFixed(2)}
              hasSubscribersOption={!!r.current}
              disabled={locked || !!view.error}
            />
          </div>
        ))}
      </section>
    </main>
  );
}
