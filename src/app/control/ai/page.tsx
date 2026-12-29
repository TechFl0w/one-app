import Link from "next/link";
import { loadPlatformAiSpend } from "@/server/control";
import { modelLabel, tokensText, usd } from "@/billing/aiSpend";
import { costOf, markupText } from "@/billing/markup";
import { PLAN_IDS, PLANS } from "@/billing/plans";
import { MarkupForm, ShopMarkupPicker } from "./MarkupForm";

export const dynamic = "force-dynamic";

const SOURCE: Record<string, string> = {
  control: "Set here",
  server: "From the server setting ONE_AI_CREDIT_MARKUP, until you set one here",
  default: "The default (shops are charged your cost), until you set one here",
};

/**
 * AI spend across Tailor Waves: what the assistant cost you per business this month (building the
 * app and answering customers apart), what each shop is charged for it at its markup, the model mix,
 * AI credit sold and given, and the public demo. Costs are Anthropic's prices, counted per request.
 */
export default async function AiSpend({ searchParams }: PageProps<"/control/ai">) {
  const { range, businesses, models, publicUse, setupUse, totals, markup, shops } = await loadPlatformAiSpend((await searchParams).month);
  const share = (part: number) => (totals.cost > 0 ? `${Math.round((part / totals.cost) * 100)}%` : "");
  return (
    <main className="mx-auto w-full max-w-[1200px] flex-1 space-y-5 px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">AI spend · {range.label}</h1>
        <nav className="flex gap-2 text-sm">
          <Link className="text-accent hover:underline" href={`/control/ai?month=${range.previous}`}>← {range.previous}</Link>
          {range.next && <Link className="text-accent hover:underline" href={`/control/ai?month=${range.next}`}>{range.next} →</Link>}
        </nav>
      </div>
      <section className="grid gap-px overflow-hidden rounded-lg border border-line bg-line text-sm md:grid-cols-2">
        <div className="bg-card px-4 py-3">
          <h2 className="font-semibold">Your cost</h2>
          <p className="mt-0.5 text-muted">What Anthropic charges you for the tokens each shop’s assistant uses (UTC month). Fallback answers count at the fallback model’s prices.</p>
        </div>
        <div className="bg-card px-4 py-3">
          <h2 className="font-semibold">Charged to the shop</h2>
          <p className="mt-0.5 text-muted">Your cost × the shop’s markup. It comes off the AI included in the shop’s plan, then off credit it bought, and it’s what the shop sees in its Settings.</p>
        </div>
      </section>

      <section className="card space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <h2 className="text-sm font-semibold">Markup for all shops: {markupText(markup.markup)}</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              {SOURCE[markup.source] ?? ""}. At {markupText(markup.markup)}, $1.00 of your cost is charged as {usd(markup.markup)}.{" "}
              {PLAN_IDS.map((id) => `${PLANS[id].label}’s $${PLANS[id].aiMonthlyUsd} of assistant use is ${usd(costOf(PLANS[id].aiMonthlyUsd ?? 0, markup.markup))} of your cost`).join("; ")}. AI credit packs are sold at face value the same way.
            </p>
          </div>
          <MarkupForm current={markup.markup} canClear={markup.setHere !== null} />
        </div>
        <div className="border-t border-line-soft pt-4">
          <h3 className="mb-2 text-[13px] font-medium">A different markup for one shop</h3>
          <ShopMarkupPicker shops={shops} fallback={markup.markup} />
          <p className="mt-2 text-[12px] text-muted">A shop’s own markup wins over the one for all shops. A change applies from then on to what the shop’s included AI and credit are worth.</p>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line text-sm md:grid-cols-3 xl:grid-cols-5">
        {[
          ["Your AI cost, all shops", usd(totals.cost), `${totals.turns} replies · ${totals.requests} model calls`],
          ["Charged to shops", usd(totals.charged), "at each shop’s markup"],
          ["Your margin on AI", usd(totals.margin), totals.cost > 0 ? `${Math.round((totals.margin / totals.cost) * 100)}% on top of your cost` : ""],
          ["Building and running apps", usd(totals.ownerCost), share(totals.ownerCost)],
          ["Answering customers", usd(totals.customerCost), share(totals.customerCost)],
          ["Public demo and template pick", usd(totals.publicCost), `your cost, not charged · ${publicUse.demo.calls + publicUse.pick.calls} calls`],
          ["Website setup AI", usd(publicUse.setup.cost), `your cost, free setup · ${setupUse.length} ${setupUse.length === 1 ? "site" : "sites"}`],
          ["AI credit bought", usd(totals.creditBought), `of your cost · shops paid about ${usd(totals.creditPaid)}`],
          ["AI credit given", usd(totals.creditGranted), "of your cost, given free"],
          ["Answered by a fallback model", String(totals.fallbackRequests), totals.requests ? `${((totals.fallbackRequests / totals.requests) * 100).toFixed(1)}% of calls` : ""],
          ["Businesses using the assistant", String(businesses.filter((b) => b.turns > 0).length), ""],
        ].map(([label, value, note]) => (
          <div key={label} className="bg-card px-4 py-3">
            <div className="text-xs text-muted">{label}</div>
            <div className="num text-[20px] font-medium tracking-[-0.02em]">{value}</div>
            {note && <div className="text-xs text-muted">{note}</div>}
          </div>
        ))}
      </section>

      {!businesses.length && <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">No assistant use this month.</p>}
      {businesses.length > 0 && (
        <section className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Business</th>
                <th className="px-3 py-2 text-right font-medium">Your cost</th>
                <th className="px-3 py-2 font-medium">Markup</th>
                <th className="px-3 py-2 text-right font-medium">Charged to shop</th>
                <th className="px-3 py-2 text-right font-medium">Building (cost)</th>
                <th className="px-3 py-2 text-right font-medium">Customers (cost)</th>
                <th className="px-3 py-2 text-right font-medium">Replies</th>
                <th className="px-3 py-2 text-right font-medium">Tokens in / cached / out</th>
                <th className="px-3 py-2 font-medium">Models</th>
                <th className="px-3 py-2 text-right font-medium">Credit bought (cost)</th>
                <th className="px-4 py-2 text-right font-medium">Credit given (cost)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {businesses.map((b) => (
                <tr key={b.businessId} className="hover:bg-ink/[0.025]">
                  <td className="px-4 py-2">
                    <Link className="font-medium text-accent hover:underline" href={`/control/apps/${b.businessId}`}>{b.name}</Link>
                  </td>
                  <td className="num px-3 py-2 text-right font-medium">{usd(b.cost)}</td>
                  <td className="px-3 py-2">
                    <MarkupForm compact businessId={b.businessId} current={b.markup} canClear={b.markupSource === "shop"} />
                    <div className="mt-0.5 text-[11px] text-muted">{b.markupSource === "shop" ? "this shop’s own" : "same as all shops"}</div>
                  </td>
                  <td className="num px-3 py-2 text-right font-medium">{usd(b.charged)}</td>
                  <td className="num px-3 py-2 text-right">{usd(b.ownerCost)}</td>
                  <td className="num px-3 py-2 text-right">{b.customerCost ? usd(b.customerCost) : ""}</td>
                  <td className="num px-3 py-2 text-right">{b.turns}{b.fallbackRequests ? <span className="text-xs text-muted"> · {b.fallbackRequests} fallback</span> : null}</td>
                  <td className="num px-3 py-2 text-right text-xs text-muted">
                    {tokensText(b.tokens.input + b.tokens.cacheWrite)} / {tokensText(b.tokens.cacheRead)} / {tokensText(b.tokens.output)}
                  </td>
                  <td className="px-3 py-2 text-xs text-muted">
                    {Object.entries(b.models)
                      .sort((x, y) => y[1] - x[1])
                      .map(([m, c]) => `${modelLabel(m)} ${usd(c)}`)
                      .join(" · ")}
                  </td>
                  <td className="num px-3 py-2 text-right">{b.creditBought ? usd(b.creditBought) : ""}</td>
                  <td className="num px-4 py-2 text-right">{b.creditGranted ? usd(b.creditGranted) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {setupUse.length > 0 && (
        <section className="card overflow-x-auto">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Website setup AI, per site</h2>
          <p className="px-4 pt-3 text-xs text-muted">Filling a first website from the shop’s own records. Free for the shop, capped at $2 of your cost per site, all runs together.</p>
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Business</th>
                <th className="px-3 py-2 text-right font-medium">Your cost this month</th>
                <th className="px-4 py-2 text-right font-medium">Runs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {setupUse.map((b) => (
                <tr key={b.businessId} className="hover:bg-ink/[0.025]">
                  <td className="px-4 py-2">
                    <Link className="font-medium text-accent hover:underline" href={`/control/apps/${b.businessId}`}>{b.name}</Link>
                  </td>
                  <td className="num px-3 py-2 text-right font-medium">{usd(b.cost)}</td>
                  <td className="num px-4 py-2 text-right">{b.calls}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {models.length > 0 && (
        <section className="card overflow-x-auto">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">By model</h2>
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Model</th>
                <th className="px-3 py-2 text-right font-medium">Your cost</th>
                <th className="px-3 py-2 text-right font-medium">Replies</th>
                <th className="px-3 py-2 text-right font-medium">Average per reply</th>
                <th className="px-4 py-2 text-right font-medium">Tokens in / cached / out</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {models.map((m) => (
                <tr key={m.model}>
                  <td className="px-4 py-2">{modelLabel(m.model)}</td>
                  <td className="num px-3 py-2 text-right font-medium">{usd(m.cost)}</td>
                  <td className="num px-3 py-2 text-right">{m.turns}</td>
                  <td className="num px-3 py-2 text-right">{m.turns ? usd(m.cost / m.turns) : ""}</td>
                  <td className="num px-4 py-2 text-right text-xs text-muted">
                    {tokensText(m.tokens.input + m.tokens.cacheWrite)} / {tokensText(m.tokens.cacheRead)} / {tokensText(m.tokens.output)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </main>
  );
}
