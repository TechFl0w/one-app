/**
 * The control center's Overview (docs/control-center.md): businesses, plans, AI spend and credits,
 * and what needs attention — computed from rows the server loads (pure, so it's tested).
 */
import { aiAllowance } from "@/billing/allowance";

export interface AiDailyRow {
  day: string; // YYYY-MM-DD (UTC)
  businessId: string;
  model: string;
  /** Rows without a user: the customer agent answering the business's customers. */
  customer: boolean;
  turns: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cost: number;
}

export interface OverviewInput {
  now: Date;
  days: number;
  businesses: { id: string; name: string; type: string; createdAt: string }[];
  /** Plan and standing per business (none: never subscribed). */
  plans: Map<string, { plan: string | null; status: string }>;
  /** A business's monthly AI allowance from its plan (null: the legacy free allowance + credits model). */
  aiMonthlyFor: (businessId: string) => number | null;
  /** AI use since twice the period ago (the period before is the comparison). */
  aiDaily: AiDailyRow[];
  /** Spend per business per month, all time (for what each has left). */
  aiMonthly: { businessId: string; month: string; cost: number }[];
  credits: { businessId: string; amount: number; bought: boolean; createdAt: string }[];
  /** What owners pay per dollar of credit (ONE_AI_CREDIT_MARKUP). */
  creditMarkup: number;
  /** Free allowance for businesses without a plan limit model (ONE_FREE_AI_USD). */
  legacyFree: number;
}

export interface BusinessAi {
  id: string;
  name: string;
  type: string;
  plan: string | null;
  turns: number;
  cost: number;
  customerCost: number;
  /** Allowance this month (plan + credit left; without plans: free allowance + credits, all time). */
  total: number;
  left: number;
}

export interface Overview {
  days: number;
  businesses: { total: number; new: number; newPrev: number; active: number; byType: { type: string; total: number; new: number }[] };
  plans: { paying: number; trial: number; pastDue: number; canceled: number; none: number; byPlan: { plan: string; count: number }[] };
  ai: {
    cost: number;
    costPrev: number;
    turns: number;
    turnsPrev: number;
    ownerCost: number;
    customerCost: number;
    /** Share of input read from the prompt cache (higher = cheaper). */
    cacheHit: number;
    daily: { day: string; owner: number; customer: number }[];
    byModel: { model: string; turns: number; cost: number; share: number; cacheHit: number }[];
    top: BusinessAi[];
    /** Businesses with no allowance left this month / under 20% left. */
    outOfCredit: BusinessAi[];
    runningLow: BusinessAi[];
  };
  credits: { boughtCount: number; bought: number; revenue: number; granted: number; boughtAllTime: number; revenueAllTime: number };
}

const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const round = (n: number) => Math.round(n * 10_000) / 10_000;
const hitRate = (r: { inputTokens: number; cacheReadTokens: number; cacheWriteTokens: number }) => {
  const all = r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens;
  return all ? r.cacheReadTokens / all : 0;
};
const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);
const PAYING = new Set(["active"]);
const TRIAL = new Set(["trial", "trialing"]);
const PAST_DUE = new Set(["past_due", "unpaid", "incomplete"]);

export function buildOverview(input: OverviewInput): Overview {
  const { now, days } = input;
  // The period is the last `days` whole days including today; the one before it is the comparison.
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (days - 1) * DAY);
  const prevStart = new Date(start.getTime() - days * DAY);
  const inPeriod = (iso: string) => iso >= start.toISOString() && iso <= now.toISOString();
  const inPrev = (iso: string) => iso >= prevStart.toISOString() && iso < start.toISOString();
  const startDay = isoDay(start);
  const prevDay = isoDay(prevStart);

  const ai = input.aiDaily.filter((r) => r.day >= startDay);
  const aiPrev = input.aiDaily.filter((r) => r.day >= prevDay && r.day < startDay);
  const names = new Map(input.businesses.map((b) => [b.id, b]));

  // Businesses
  const types = new Map<string, { total: number; new: number }>();
  for (const b of input.businesses) {
    const t = types.get(b.type) ?? { total: 0, new: 0 };
    t.total++;
    if (inPeriod(b.createdAt)) t.new++;
    types.set(b.type, t);
  }

  // Plans
  const byPlan = new Map<string, number>();
  let paying = 0, trial = 0, pastDue = 0, canceled = 0;
  for (const b of input.businesses) {
    const p = input.plans.get(b.id);
    if (!p) continue;
    if (PAYING.has(p.status)) {
      paying++;
      byPlan.set(p.plan ?? "—", (byPlan.get(p.plan ?? "—") ?? 0) + 1);
    } else if (TRIAL.has(p.status)) trial++;
    else if (PAST_DUE.has(p.status)) pastDue++;
    else canceled++;
  }

  // AI per day (every day of the period, so quiet days show as gaps, not as missing bars)
  const daily = Array.from({ length: days }, (_, i) => ({ day: isoDay(new Date(start.getTime() + i * DAY)), owner: 0, customer: 0 }));
  const dayIndex = new Map(daily.map((d, i) => [d.day, i]));
  for (const r of ai) {
    const d = daily[dayIndex.get(r.day) ?? -1];
    if (d) d[r.customer ? "customer" : "owner"] += r.cost;
  }

  // Per model
  const models = new Map<string, AiDailyRow[]>();
  for (const r of ai) models.set(r.model, [...(models.get(r.model) ?? []), r]);
  const cost = sum(ai, (r) => r.cost);
  const byModel = [...models]
    .map(([model, rows]) => ({ model, turns: sum(rows, (r) => r.turns), cost: sum(rows, (r) => r.cost), share: 0, cacheHit: hitRate({ inputTokens: sum(rows, (r) => r.inputTokens), cacheReadTokens: sum(rows, (r) => r.cacheReadTokens), cacheWriteTokens: sum(rows, (r) => r.cacheWriteTokens) }) }))
    .map((m) => ({ ...m, share: cost ? m.cost / cost : 0 }))
    .sort((a, b) => b.cost - a.cost);

  // Per business: spend in the period and what's left of this month's allowance
  const monthly = new Map<string, { at: string; cost: number }[]>();
  for (const m of input.aiMonthly) monthly.set(m.businessId, [...(monthly.get(m.businessId) ?? []), { at: `${m.month.slice(0, 7)}-01T00:00:00Z`, cost: m.cost }]);
  const credited = new Map<string, number>();
  for (const c of input.credits) credited.set(c.businessId, (credited.get(c.businessId) ?? 0) + c.amount);
  const perBusiness = new Map<string, BusinessAi>();
  const entry = (id: string): BusinessAi => {
    const hit = perBusiness.get(id);
    if (hit) return hit;
    const b = names.get(id);
    const plan = input.plans.get(id);
    const a = aiAllowance({ usage: monthly.get(id) ?? [], credits: credited.get(id) ?? 0, monthly: input.aiMonthlyFor(id), legacyFree: input.legacyFree, now });
    const e: BusinessAi = { id, name: b?.name ?? "Deleted business", type: b?.type ?? "—", plan: plan?.plan ?? null, turns: 0, cost: 0, customerCost: 0, total: a.total, left: a.left };
    perBusiness.set(id, e);
    return e;
  };
  for (const r of ai) {
    const e = entry(r.businessId);
    e.turns += r.turns;
    e.cost += r.cost;
    if (r.customer) e.customerCost += r.cost;
  }
  // Out of credit counts every business with usage this month, not only this period's.
  const month = now.toISOString().slice(0, 7);
  for (const m of input.aiMonthly) if (m.month.slice(0, 7) === month) entry(m.businessId);
  const all = [...perBusiness.values()].map((e) => ({ ...e, cost: round(e.cost), customerCost: round(e.customerCost) }));
  const limited = all.filter((e) => e.total > 0);

  const credits = input.credits;
  const bought = credits.filter((c) => c.bought);
  return {
    days,
    businesses: {
      total: input.businesses.length,
      new: input.businesses.filter((b) => inPeriod(b.createdAt)).length,
      newPrev: input.businesses.filter((b) => inPrev(b.createdAt)).length,
      active: new Set(ai.map((r) => r.businessId)).size,
      byType: [...types].map(([type, t]) => ({ type, ...t })).sort((a, b) => b.new - a.new || b.total - a.total),
    },
    plans: { paying, trial, pastDue, canceled, none: input.businesses.length - paying - trial - pastDue - canceled, byPlan: [...byPlan].map(([plan, count]) => ({ plan, count })).sort((a, b) => b.count - a.count) },
    ai: {
      cost: round(cost),
      costPrev: round(sum(aiPrev, (r) => r.cost)),
      turns: sum(ai, (r) => r.turns),
      turnsPrev: sum(aiPrev, (r) => r.turns),
      ownerCost: round(sum(ai.filter((r) => !r.customer), (r) => r.cost)),
      customerCost: round(sum(ai.filter((r) => r.customer), (r) => r.cost)),
      cacheHit: hitRate({ inputTokens: sum(ai, (r) => r.inputTokens), cacheReadTokens: sum(ai, (r) => r.cacheReadTokens), cacheWriteTokens: sum(ai, (r) => r.cacheWriteTokens) }),
      daily: daily.map((d) => ({ ...d, owner: round(d.owner), customer: round(d.customer) })),
      byModel,
      top: all.filter((e) => e.turns > 0).sort((a, b) => b.cost - a.cost).slice(0, 10),
      outOfCredit: limited.filter((e) => e.left <= 0.01).sort((a, b) => b.cost - a.cost),
      runningLow: limited.filter((e) => e.left > 0.01 && e.left < e.total * 0.2).sort((a, b) => a.left - b.left),
    },
    credits: {
      boughtCount: bought.filter((c) => inPeriod(c.createdAt)).length,
      bought: sum(bought.filter((c) => inPeriod(c.createdAt)), (c) => c.amount),
      revenue: round(sum(bought.filter((c) => inPeriod(c.createdAt)), (c) => c.amount) * input.creditMarkup),
      granted: sum(credits.filter((c) => !c.bought && inPeriod(c.createdAt)), (c) => c.amount),
      boughtAllTime: sum(bought, (c) => c.amount),
      revenueAllTime: round(sum(bought, (c) => c.amount) * input.creditMarkup),
    },
  };
}
