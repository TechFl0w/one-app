"use client";

import { useState } from "react";

/**
 * One measure per day as bars (visits, leads, booking clicks or calls). Thin bars in the
 * business's accent with 4px rounded tops on the baseline, a 2px gap, a recessive grid, a hover
 * tooltip per day (the hit target is the whole day column), and the same numbers as a table for
 * screen readers.
 */
export function DailyChart({ label, points }: { label: string; points: { day: string; value: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 200;
  const pad = { l: 36, r: 8, t: 12, b: 24 };
  const max = Math.max(1, ...points.map((p) => p.value));
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const col = iw / Math.max(1, points.length);
  const bw = Math.max(2, Math.min(28, col - 2));
  const y = (v: number) => pad.t + ih - (v / top) * ih;
  const ticks = [0, top / 2, top];
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  const labelAt = new Set([0, Math.floor((points.length - 1) / 2), points.length - 1]);
  const h = hover === null ? null : points[hover];
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${label} per day`} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="stroke-line" strokeWidth={1} />
            <text x={pad.l - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-faint num text-[10px]">{Math.round(t)}</text>
          </g>
        ))}
        {points.map((p, i) => {
          const x = pad.l + i * col + (col - bw) / 2;
          const bh = Math.max(0, pad.t + ih - y(p.value));
          const r = Math.min(4, bw / 2, bh);
          return (
            <g key={p.day} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)}>
              <rect x={pad.l + i * col} y={pad.t} width={col} height={ih} fill="transparent" />
              {bh > 0 && <path d={`M${x},${pad.t + ih} V${pad.t + ih - bh + r} Q${x},${pad.t + ih - bh} ${x + r},${pad.t + ih - bh} H${x + bw - r} Q${x + bw},${pad.t + ih - bh} ${x + bw},${pad.t + ih - bh + r} V${pad.t + ih} Z`} className={hover === null || hover === i ? "fill-accent" : "fill-accent opacity-40"} />}
              {labelAt.has(i) && <text x={pad.l + i * col + col / 2} y={H - 6} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} className="fill-faint text-[10px]">{fmt(p.day)}</text>}
            </g>
          );
        })}
      </svg>
      {h && (
        <div className="pointer-events-none absolute top-0 rounded-md border border-line bg-card px-2.5 py-1.5 text-xs shadow-sm" style={{ left: `${((pad.l + (hover! + 0.5) * col) / W) * 100}%`, transform: `translateX(${hover! > points.length / 2 ? "-105%" : "5%"})` }}>
          <p className="text-muted">{fmt(h.day)}</p>
          <p><span className="num font-medium text-ink">{h.value}</span> <span className="text-muted">{label.toLowerCase()}</span></p>
        </div>
      )}
      <table className="sr-only">
        <caption>{label} per day</caption>
        <tbody>{points.map((p) => <tr key={p.day}><th scope="row">{p.day}</th><td>{p.value}</td></tr>)}</tbody>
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
