import Link from "next/link";
import { loadPlatformAiSpend } from "@/server/control";
import { modelLabel, tokensText, usd } from "@/billing/aiSpend";

/**
 * AI spend across Tailor Waves: what the assistant cost per business this month (building the app
 * and answering customers apart), the model mix, AI credit sold and given, and the public demo.
 * Costs are Anthropic's prices for the tokens used, counted per request.
 */
export default async function AiSpend({ searchParams }: PageProps<"/control/ai">) {
  const { range, businesses, models, publicUse, totals } = await loadPlatformAiSpend((await searchParams).month);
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
      <p className="max-w-3xl text-sm text-muted">
        What Anthropic charges for the tokens used (UTC month). Fallback answers are counted at the fallback model’s prices. What a business pays is set by its plan’s included AI and the credit it buys.
      </p>

      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line text-sm md:grid-cols-4">
        {[
          ["AI cost, all businesses", usd(totals.cost), `${totals.turns} replies · ${totals.requests} model calls`],
          ["Building and running apps", usd(totals.ownerCost), share(totals.ownerCost)],
          ["Answering customers", usd(totals.customerCost), share(totals.customerCost)],
          ["Public demo and template pick", usd(totals.publicCost), `${publicUse.demo.calls + publicUse.pick.calls} calls`],
          ["AI credit bought", usd(totals.creditBought), `paid ${usd(totals.creditPaid)} at today’s markup`],
          ["AI credit given", usd(totals.creditGranted), "grants from the control center"],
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
                <th className="px-3 py-2 text-right font-medium">AI cost</th>
                <th className="px-3 py-2 text-right font-medium">Building</th>
                <th className="px-3 py-2 text-right font-medium">Customers</th>
                <th className="px-3 py-2 text-right font-medium">Replies</th>
                <th className="px-3 py-2 text-right font-medium">Tokens in / cached / out</th>
                <th className="px-3 py-2 font-medium">Models</th>
                <th className="px-3 py-2 text-right font-medium">Credit bought</th>
                <th className="px-4 py-2 text-right font-medium">Credit given</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {businesses.map((b) => (
                <tr key={b.businessId} className="hover:bg-ink/[0.025]">
                  <td className="px-4 py-2">
                    <Link className="font-medium text-accent hover:underline" href={`/control/apps/${b.businessId}`}>{b.name}</Link>
                  </td>
                  <td className="num px-3 py-2 text-right font-medium">{usd(b.cost)}</td>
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

      {models.length > 0 && (
        <section className="card overflow-x-auto">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">By model</h2>
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Model</th>
                <th className="px-3 py-2 text-right font-medium">AI cost</th>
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
