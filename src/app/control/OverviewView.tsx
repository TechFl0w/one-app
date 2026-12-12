import Link from "next/link";
import { AI_MODELS } from "@/agent/models";
import { PLANS } from "@/billing/plans";
import type { BusinessAi, Overview } from "@/engine/controlOverview";
import type { RequestGroup } from "@/engine/featureRequests";
import { AiSpendChart } from "./AiSpendChart";

export const PERIODS = [7, 30, 90] as const;
const usd = (n: number) => `$${n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const modelName = (id: string) => {
  const m = AI_MODELS.find((x) => x.id === id);
  return m ? `${m.label} · ${id}` : id;
};
const planName = (p: string | null) => (p ? (PLANS[p as keyof typeof PLANS]?.label ?? p) : "No plan");

/** Change against the period before, as a small note ("+12% vs prior 30 days"). */
function Delta({ now, prev, days, money }: { now: number; prev: number; days: number; money?: boolean }) {
  if (!prev && !now) return <span className="text-faint">no activity</span>;
  if (!prev) return <span className="text-muted">new this period</span>;
  const change = (now - prev) / prev;
  const sign = change > 0 ? "+" : change < 0 ? "−" : "±";
  return (
    <span className="text-muted">
      <span className="num">{sign}{Math.abs(Math.round(change * 100))}%</span> vs prior {days} days{money ? <> (<span className="num">{usd(prev)}</span>)</> : null}
    </span>
  );
}

function Tile({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="card px-4 py-3.5">
      <p className="text-xs text-muted">{label}</p>
      <p className="num mt-1 text-[24px] font-semibold tracking-[-0.02em]">{value}</p>
      {note && <p className="mt-0.5 text-xs">{note}</p>}
    </div>
  );
}

function Allowance({ b }: { b: BusinessAi }) {
  const out = b.left <= 0.01;
  const low = !out && b.left < b.total * 0.2;
  const tone = out ? "bg-[color-mix(in_srgb,var(--bad)_14%,var(--card))] text-bad" : low ? "bg-[color-mix(in_srgb,var(--warn)_16%,var(--card))] text-warn" : "bg-line-soft text-muted";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded px-1.5 text-xs font-medium leading-[20px] before:h-1.5 before:w-1.5 before:rounded-[2px] before:bg-current ${tone}`}>
      {out ? "Out of credit" : `${usd(b.left)} of ${usd(b.total)} left`}
    </span>
  );
}

/**
 * Tailor Waves at a glance: growth, plans, AI spend (owner assistant vs replies to customers, by
 * model, top businesses, who's out of credit), credit sales, and what needs attention.
 */
export function OverviewView({ days, overview: o, requests, integrity, pastDue }: { days: number; overview: Overview; requests: RequestGroup[]; integrity: { businessId: string; name: string; findings: number }[]; pastDue: { id: string; name: string; status: string }[] }) {
  const open = requests.filter((g) => g.status === "new" || g.status === "planned");
  const perTurn = o.ai.turns ? o.ai.cost / o.ai.turns : 0;
  const attention = open.length + o.ai.outOfCredit.length + pastDue.length + integrity.length;

  return (
    <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-5 px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Overview</h1>
          <p className="mt-1 text-sm text-muted">Businesses, plans, AI spend and credit, and what needs a look — for the last {days} days.</p>
        </div>
        <nav className="ml-auto inline-flex gap-0.5 rounded-md border border-line bg-rail p-0.5" aria-label="Period">
          {PERIODS.map((p) => (
            <Link key={p} href={`/control?days=${p}`} className={`rounded-[4px] px-2.5 py-1 text-xs font-medium ${p === days ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}>
              {p} days
            </Link>
          ))}
        </nav>
      </div>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-label="Key numbers">
        <Tile label="Businesses" value={o.businesses.total} note={<span className="text-muted"><span className="num">{o.businesses.active}</span> used the assistant</span>} />
        <Tile label="New businesses" value={o.businesses.new} note={<Delta now={o.businesses.new} prev={o.businesses.newPrev} days={days} />} />
        <Tile label="Paying" value={o.plans.paying} note={<span className="text-muted"><span className="num">{o.plans.trial}</span> on trial{o.plans.pastDue ? <> · <span className="num text-bad">{o.plans.pastDue}</span> past due</> : null}</span>} />
        <Tile label="AI spend" value={usd(o.ai.cost)} note={<Delta now={o.ai.cost} prev={o.ai.costPrev} days={days} money />} />
        <Tile label="AI turns" value={o.ai.turns.toLocaleString("en")} note={<span className="text-muted"><span className="num">{usd(perTurn)}</span> per turn</span>} />
        <Tile label="Credit sold" value={usd(o.credits.revenue)} note={<span className="text-muted"><span className="num">{o.credits.boughtCount}</span> purchase{o.credits.boughtCount === 1 ? "" : "s"} · <span className="num">{usd(o.credits.bought)}</span> credit</span>} />
      </section>

      <section className="grid gap-5 xl:grid-cols-[2fr_1fr] [&>*]:min-w-0">
        <div className="card p-4">
          <div className="mb-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 className="text-sm font-semibold">AI spend per day</h2>
            <span className="text-xs text-muted">
              Owner assistant <span className="num text-ink">{usd(o.ai.ownerCost)}</span> · replies to customers <span className="num text-ink">{usd(o.ai.customerCost)}</span> · <span className="num text-ink">{pct(o.ai.cacheHit)}</span> of input from cache
            </span>
          </div>
          <AiSpendChart points={o.ai.daily} />
        </div>
        <div className="card overflow-hidden">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">By model</h2>
          {o.ai.byModel.length ? (
            <ul className="divide-y divide-line-soft text-sm">
              {o.ai.byModel.map((m) => (
                <li key={m.model} className="px-4 py-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate font-medium">{modelName(m.model)}</span>
                    <span className="num">{usd(m.cost)}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line-soft" aria-hidden>
                    <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(2, Math.round(m.share * 100))}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    <span className="num">{pct(m.share)}</span> of spend · <span className="num">{m.turns.toLocaleString("en")}</span> turns · <span className="num">{pct(m.cacheHit)}</span> from cache
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-4 text-sm text-muted">No assistant use in this period.</p>
          )}
        </div>
      </section>

      <section className="card overflow-x-auto">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Top AI users</h2>
          {o.ai.top.length ? (
            <table className="w-full min-w-max text-sm">
              <thead>
                <tr className="border-b border-line text-left">
                  {["Business", "Plan", "Turns", "Spend", "Of which customers", "Per turn", "This month"].map((h) => (
                    <th key={h} scope="col" className={`h-8 whitespace-nowrap px-4 text-[11px] font-medium tracking-wide text-faint ${["Turns", "Spend", "Of which customers", "Per turn"].includes(h) ? "text-right" : ""}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {o.ai.top.map((b) => (
                  <tr key={b.id} className="border-b border-line-soft last:border-0 hover:bg-ink/[0.025]">
                    <td className="h-10 px-4">
                      <Link href={`/control/apps/${b.id}`} className="font-medium text-accent hover:underline">{b.name}</Link>
                      <span className="ml-2 text-xs text-muted">{b.type}</span>
                    </td>
                    <td className="h-10 px-4 text-muted">{planName(b.plan)}</td>
                    <td className="num h-10 px-4 text-right">{b.turns.toLocaleString("en")}</td>
                    <td className="num h-10 px-4 text-right font-medium">{usd(b.cost)}</td>
                    <td className="num h-10 px-4 text-right text-muted">{usd(b.customerCost)}</td>
                    <td className="num h-10 px-4 text-right text-muted">{usd(b.turns ? b.cost / b.turns : 0)}</td>
                    <td className="h-10 px-4"><Allowance b={b} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="m-4 rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">No assistant use in this period.</p>
          )}
      </section>

      <section className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
        <div className="card overflow-hidden">
          <h2 className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold">
            Needs attention <span className="num rounded bg-line-soft px-1.5 text-xs font-medium text-muted">{attention}</span>
          </h2>
          {!attention && <p className="m-4 text-sm text-muted">Nothing right now.</p>}
          <ul className="divide-y divide-line-soft text-sm">
            {open.slice(0, 5).map((g) => (
              <li key={g.key} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-28 shrink-0 text-xs font-medium text-muted">Request</span>
                <Link href="/control/requests" className="min-w-0 flex-1 truncate hover:underline">{g.topic}</Link>
                <span className="text-xs text-muted"><span className="num">{g.businesses + g.catalogVotes}</span> asked{g.status === "planned" ? " · planned" : ""}</span>
              </li>
            ))}
            {open.length > 5 && <li className="px-4 py-2 text-xs"><Link href="/control/requests" className="text-accent hover:underline">All {open.length} open requests</Link></li>}
            {o.ai.outOfCredit.map((b) => (
              <li key={`credit-${b.id}`} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-28 shrink-0 text-xs font-medium text-bad">Out of AI credit</span>
                <Link href={`/control/apps/${b.id}`} className="min-w-0 flex-1 truncate hover:underline">{b.name}</Link>
                <span className="text-xs text-muted">{planName(b.plan)}</span>
              </li>
            ))}
            {pastDue.map((b) => (
              <li key={`due-${b.id}`} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-28 shrink-0 text-xs font-medium text-bad">Payment</span>
                <Link href={`/control/apps/${b.id}`} className="min-w-0 flex-1 truncate hover:underline">{b.name}</Link>
                <span className="text-xs text-muted">{b.status.replace(/_/g, " ")}</span>
              </li>
            ))}
            {integrity.map((c) => (
              <li key={`int-${c.businessId}`} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-28 shrink-0 text-xs font-medium text-warn">Data check</span>
                <Link href="/control/integrity" className="min-w-0 flex-1 truncate hover:underline">{c.name}</Link>
                <span className="text-xs text-muted"><span className="num">{c.findings}</span> finding{c.findings === 1 ? "" : "s"}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="card overflow-hidden">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">AI credit</h2>
          <dl className="divide-y divide-line-soft text-sm">
            {[
              ["Credit bought (period)", <><span className="num">{usd(o.credits.bought)}</span> <span className="text-muted">· paid <span className="num">{usd(o.credits.revenue)}</span></span></>],
              ["Credit given by the team (period)", <span key="g" className="num">{usd(o.credits.granted)}</span>],
              ["Credit bought (all time)", <><span className="num">{usd(o.credits.boughtAllTime)}</span> <span className="text-muted">· paid <span className="num">{usd(o.credits.revenueAllTime)}</span></span></>],
              ["Out of credit now", <span key="o" className={`num ${o.ai.outOfCredit.length ? "text-bad" : ""}`}>{o.ai.outOfCredit.length}</span>],
              ["Under 20% left", <span key="l" className={`num ${o.ai.runningLow.length ? "text-warn" : ""}`}>{o.ai.runningLow.length}</span>],
            ].map(([k, v], i) => (
              <div key={i} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <dt className="text-muted">{k}</dt>
                <dd className="text-right">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="space-y-5">
          <div className="card overflow-hidden">
            <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Kinds of business</h2>
            <ul className="divide-y divide-line-soft text-sm">
              {o.businesses.byType.slice(0, 8).map((t) => (
                <li key={t.type} className="flex items-center gap-3 px-4 py-2">
                  <span className="flex-1">{t.type}</span>
                  {t.new > 0 && <span className="text-xs text-accent">+<span className="num">{t.new}</span> new</span>}
                  <span className="num w-10 text-right">{t.total}</span>
                </li>
              ))}
              {!o.businesses.byType.length && <li className="px-4 py-3 text-muted">No businesses yet.</li>}
            </ul>
          </div>
          {o.ai.runningLow.length > 0 && (
            <div className="card overflow-hidden">
              <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Running low on AI credit</h2>
              <ul className="divide-y divide-line-soft text-sm">
                {o.ai.runningLow.slice(0, 8).map((b) => (
                  <li key={b.id} className="flex items-center gap-3 px-4 py-2">
                    <Link href={`/control/apps/${b.id}`} className="min-w-0 flex-1 truncate hover:underline">{b.name}</Link>
                    <Allowance b={b} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {o.plans.byPlan.length > 0 && (
            <div className="card px-4 py-3 text-sm">
              <h2 className="mb-2 font-semibold">Paying, by plan</h2>
              <div className="flex flex-wrap gap-2">
                {o.plans.byPlan.map((p) => (
                  <span key={p.plan} className="rounded-md border border-line bg-ground px-2.5 py-1 text-[13px]">{planName(p.plan)} <span className="num ml-1 text-muted">{p.count}</span></span>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
