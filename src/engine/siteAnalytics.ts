import { groupClicks, type PageClicks } from "./siteClicks";

/**
 * Website analytics: visits, leads and clicks per day and per page over a period, for the
 * Analytics page and the assistant. Pure: the server passes in the stored daily rows.
 */

export type StatRow = { page_id: string; day: string; views: number; leads: number };
export type ClickRow = { page_id: string; day: string; kind: string; label: string; clicks: number };

export const METRICS = ["visits", "leads", "book", "calls"] as const;
export type Metric = (typeof METRICS)[number];
export const METRIC_LABEL: Record<Metric, string> = { visits: "Visits", leads: "Leads", book: "Booking clicks", calls: "Calls" };

export type Totals = Record<Metric, number>;
const zero = (): Totals => ({ visits: 0, leads: 0, book: 0, calls: 0 });

export interface Analytics {
  days: string[];
  /** One entry per day of the period, oldest first (days without visitors are 0). */
  daily: ({ day: string } & Totals)[];
  totals: Totals;
  /** Per page, busiest first; only pages that exist (or had visitors). */
  pages: ({ id: string; title: string } & Totals)[];
  clicks: PageClicks;
}

/** The last `n` days up to `today` ("YYYY-MM-DD", UTC), oldest first. */
export function periodDays(today: string, n: number): string[] {
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => new Date(end - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10));
}

export function siteAnalytics(stats: StatRow[], clickRows: ClickRow[], opts: { today: string; days: number; page?: string | null; pages: { id: string; title: string }[] }): Analytics {
  const days = periodDays(opts.today, opts.days);
  const inPeriod = new Set(days);
  const keep = (r: { page_id: string; day: string }) => inPeriod.has(r.day) && (!opts.page || r.page_id === opts.page);
  const byDay = new Map(days.map((d) => [d, zero()]));
  const byPage = new Map<string, Totals>();
  const add = (page: string, day: string, m: Metric, n: number) => {
    byDay.get(day)![m] += n;
    const p = byPage.get(page) ?? zero();
    p[m] += n;
    byPage.set(page, p);
  };
  for (const r of stats.filter(keep)) {
    add(r.page_id, r.day, "visits", r.views);
    add(r.page_id, r.day, "leads", r.leads);
  }
  const clicks = clickRows.filter(keep);
  for (const r of clicks) {
    if (r.kind === "book") add(r.page_id, r.day, "book", r.clicks);
    else if (r.kind === "call") add(r.page_id, r.day, "calls", r.clicks);
  }
  const daily = days.map((day) => ({ day, ...byDay.get(day)! }));
  const totals = daily.reduce((t, d) => ({ visits: t.visits + d.visits, leads: t.leads + d.leads, book: t.book + d.book, calls: t.calls + d.calls }), zero());
  const titles = new Map(opts.pages.map((p) => [p.id, p.title]));
  const ids = [...new Set([...opts.pages.map((p) => p.id), ...byPage.keys()])].filter((id) => !opts.page || id === opts.page);
  const pages = ids
    .filter((id) => titles.has(id) || byPage.has(id))
    .map((id) => ({ id, title: titles.get(id) ?? "Removed page", ...(byPage.get(id) ?? zero()) }))
    .sort((a, b) => b.visits - a.visits || b.leads - a.leads || a.title.localeCompare(b.title));
  return { days, daily, totals, pages, clicks: groupClicks(clicks.map((r) => ({ page_id: r.page_id, kind: r.kind, label: r.label, count: r.clicks }))) };
}

/** "12.5%" of visits, or "–" without visits. */
export const rateOf = (n: number, visits: number) => (visits ? `${Math.round((n / visits) * 1000) / 10}%` : "–");
