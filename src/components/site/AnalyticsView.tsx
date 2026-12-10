"use client";

import { useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { METRICS, METRIC_LABEL, rateOf, type Analytics, type Metric } from "@/engine/siteAnalytics";
import { DailyChart } from "./DailyChart";
import { ClickBreakdown } from "./LandingPages";

/** Analytics: headline numbers, one measure per day, every page, and what visitors clicked. */
export function AnalyticsView({ data, base, days, page, pageOptions, editBase }: { data: Analytics; base: string; days: number; page: string | null; pageOptions: { id: string; title: string }[]; editBase: string }) {
  const [metric, setMetric] = useState<Metric>("visits");
  const [q, setQ] = useState("");
  const href = (o: { days?: number; page?: string | null }) => {
    const d = o.days ?? days;
    const p = o.page === undefined ? page : o.page;
    return `${base}?days=${d}${p ? `&page=${p}` : ""}`;
  };
  const t = data.totals;
  const shown = data.pages.filter((p) => p.title.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-4">
      {/* Filters: one row above everything. */}
      <div className="flex flex-wrap items-center gap-3">
        <nav className="flex rounded-md border border-line p-0.5 text-sm" aria-label="Period">
          {[7, 30, 90].map((d) => (
            <Link key={d} href={href({ days: d })} aria-current={d === days ? "page" : undefined} className={`rounded px-3 py-1 ${d === days ? "bg-accent-tint font-medium text-ink" : "text-muted hover:text-ink"}`}>
              {d} days
            </Link>
          ))}
        </nav>
        <label className="flex items-center gap-2 text-sm text-muted">
          Page
          <select className="input py-1" value={page ?? ""} onChange={(e) => (window.location.href = href({ page: e.target.value || null }))}>
            <option value="">All pages</option>
            {pageOptions.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {METRICS.map((m) => (
          <button key={m} type="button" onClick={() => setMetric(m)} aria-pressed={metric === m} className={`card p-4 text-left transition-colors ${metric === m ? "border-accent" : "hover:border-ink/20"}`}>
            <p className="text-[13px] text-muted">{METRIC_LABEL[m]}</p>
            <p className="num mt-1 text-2xl font-semibold text-ink">{t[m]}</p>
            <p className="mt-0.5 text-xs text-faint">{m === "visits" ? `last ${days} days` : `${rateOf(t[m], t.visits)} of visits`}</p>
          </button>
        ))}
      </div>

      <section className="card p-4">
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold">{METRIC_LABEL[metric]} per day</h2>
          <p className="text-xs text-faint">Pick a number above to change the chart</p>
        </div>
        <DailyChart label={METRIC_LABEL[metric]} points={data.daily.map((d) => ({ day: d.day, value: d[metric] }))} />
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5">
          <h2 className="mr-auto text-sm font-semibold">Pages</h2>
          <label className="relative min-w-[200px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <input className="input py-1.5 pl-8" placeholder="Search pages" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search pages" />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr className="border-b border-line">
                <th className="px-4 py-2 font-medium">Page</th>
                {METRICS.map((m) => <th key={m} className="num px-3 py-2 text-right font-medium">{METRIC_LABEL[m]}</th>)}
                <th className="num px-4 py-2 text-right font-medium">Converts</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id} className="border-b border-line-soft last:border-0 hover:bg-ground/60">
                  <td className="px-4 py-2.5">
                    <Link href={href({ page: p.id })} className="font-medium hover:underline">{p.title}</Link>
                    {p.id !== "home" && p.title !== "Removed page" && <Link href={`${editBase}?page=${p.id}`} className="ml-2 text-xs text-muted hover:text-ink">Edit</Link>}
                  </td>
                  {METRICS.map((m) => <td key={m} className="num px-3 py-2.5 text-right">{p[m]}</td>)}
                  <td className="num px-4 py-2.5 text-right">{rateOf(p.leads + p.book, p.visits)}</td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={6} className="px-4 py-6 text-center text-muted">{q ? `No pages match “${q}”.` : "No pages yet."}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <ClickBreakdown pages={data.pages.map((p) => ({ id: p.id, title: p.title }))} clicks={data.clicks} />
      <p className="text-xs text-faint">Each visitor counts once per page and once per button per visit. “Converts” is leads plus booking clicks, as a share of visits.</p>
    </div>
  );
}
