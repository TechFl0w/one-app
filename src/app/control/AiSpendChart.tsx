"use client";

import { useState } from "react";

const usd = (n: number) => `$${n < 10 ? n.toFixed(2) : Math.round(n).toLocaleString("en")}`;
const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * AI spend per day, stacked: the owner assistant at the bottom (chart-1), replies to customers on
 * top (chart-2), with a 2px gap between them. Thin bars with 4px rounded tops on the baseline, a
 * recessive grid, a legend, a tooltip per day (the whole day column is the hit target), and the
 * same numbers as a table for screen readers.
 */
export function AiSpendChart({ points }: { points: { day: string; owner: number; customer: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 760;
  const H = 220;
  const pad = { l: 44, r: 8, t: 12, b: 24 };
  const max = Math.max(0.01, ...points.map((p) => p.owner + p.customer));
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const col = iw / Math.max(1, points.length);
  const bw = Math.max(2, Math.min(24, col - 2));
  const base = pad.t + ih;
  const hOf = (v: number) => (v / top) * ih;
  const ticks = [0, top / 2, top];
  const labelAt = new Set([0, Math.floor((points.length - 1) / 2), points.length - 1]);
  const h = hover === null ? null : points[hover];
  const bar = (x: number, y0: number, height: number, rounded: boolean) => {
    if (height <= 0) return "";
    const r = rounded ? Math.min(4, bw / 2, height) : 0;
    const y1 = y0 - height;
    return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + bw - r} Q${x + bw},${y1} ${x + bw},${y1 + r} V${y0} Z`;
  };
  return (
    <div>
      <div className="mb-2 flex items-center gap-4 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[2px] bg-chart-1" />Owner assistant</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[2px] bg-chart-2" />Replies to customers</span>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="AI spend per day" onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={base - hOf(t)} y2={base - hOf(t)} className="stroke-line" strokeWidth={1} />
              <text x={pad.l - 6} y={base - hOf(t)} dy="0.32em" textAnchor="end" className="fill-faint num text-[10px]">{usd(t)}</text>
            </g>
          ))}
          {points.map((p, i) => {
            const x = pad.l + i * col + (col - bw) / 2;
            const ho = hOf(p.owner);
            const hc = hOf(p.customer);
            const gap = ho > 0 && hc > 0 ? 2 : 0;
            const dim = hover !== null && hover !== i ? "opacity-40" : "";
            return (
              <g key={p.day} onMouseEnter={() => setHover(i)}>
                <rect x={pad.l + i * col} y={pad.t} width={col} height={ih} fill="transparent" />
                <path d={bar(x, base, ho, hc === 0)} className={`fill-chart-1 ${dim}`} />
                <path d={bar(x, base - ho - gap, Math.max(0, hc - gap), true)} className={`fill-chart-2 ${dim}`} />
                {labelAt.has(i) && <text x={pad.l + i * col + col / 2} y={H - 6} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} className="fill-faint text-[10px]">{fmt(p.day)}</text>}
              </g>
            );
          })}
        </svg>
        {h && (
          <div className="pointer-events-none absolute top-0 whitespace-nowrap rounded-md border border-line bg-card px-2.5 py-1.5 text-xs" style={{ left: `${((pad.l + (hover! + 0.5) * col) / W) * 100}%`, transform: `translateX(${hover! > points.length / 2 ? "-105%" : "5%"})` }}>
            <p className="text-muted">{fmt(h.day)}</p>
            <p className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-chart-1" /><span className="num font-medium text-ink">{usd(h.owner)}</span> <span className="text-muted">owner assistant</span></p>
            <p className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-chart-2" /><span className="num font-medium text-ink">{usd(h.customer)}</span> <span className="text-muted">customers</span></p>
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>AI spend per day in US dollars</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Owner assistant</th><th scope="col">Replies to customers</th></tr></thead>
        <tbody>{points.map((p) => <tr key={p.day}><th scope="row">{p.day}</th><td>{p.owner.toFixed(2)}</td><td>{p.customer.toFixed(2)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

/** A round grid step (1, 2, 5 × 10ⁿ) giving about two lines up to `max`. */
function niceStep(max: number): number {
  const raw = max / 2;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
}
