import { AI_MODELS } from "@/agent/models";

/**
 * AI spend sums for the screens that show it: the business's own usage page and the control
 * center. Pure: the database rows come in, the totals go out. Costs are what Anthropic charges
 * (ai_usage.cost_usd); what a business pays for them is set by plans and credit prices.
 */

const MONTH = /^(\d{4})-(\d{2})$/;

/** A calendar month in UTC ("2026-12"), the current one when the text isn't one. */
export function monthRange(month: unknown, now = new Date()) {
  const m = typeof month === "string" ? MONTH.exec(month) : null;
  const ok = !!m && Number(m[2]) >= 1 && Number(m[2]) <= 12;
  const start = ok ? new Date(Date.UTC(Number(m![1]), Number(m![2]) - 1, 1)) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const prev = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
  const key = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  const current = key(start) === key(now);
  return {
    month: key(start),
    start,
    end,
    previous: key(prev),
    next: current || start > now ? null : key(end),
    current,
    label: start.toLocaleDateString("en-CA", { month: "long", year: "numeric", timeZone: "UTC" }),
  };
}

export const modelLabel = (id: string) => {
  const m = AI_MODELS.find((x) => x.id === id);
  return m ? `${m.label} (${id.replace("claude-", "")})` : id.replace("claude-", "");
};

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

export interface Tokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}
const noTokens = (): Tokens => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

/** One row of platform_ai_spend(): sums for one business, model and kind of turn. */
export interface SpendRow {
  business_id: string;
  model: string;
  customer: boolean;
  turns: number | string;
  requests: number | string;
  fallback_requests: number | string | null;
  input_tokens: number | string;
  output_tokens: number | string;
  cache_read_tokens: number | string;
  cache_write_tokens: number | string;
  cost_usd: number | string;
}

export interface BusinessSpend {
  businessId: string;
  cost: number;
  ownerCost: number;
  customerCost: number;
  turns: number;
  requests: number;
  fallbackRequests: number;
  tokens: Tokens;
  /** Cost by model id. */
  models: Record<string, number>;
}

/** Per business, dearest first. */
export function spendByBusiness(rows: SpendRow[]): BusinessSpend[] {
  const out = new Map<string, BusinessSpend>();
  for (const r of rows) {
    const b = out.get(r.business_id) ?? { businessId: r.business_id, cost: 0, ownerCost: 0, customerCost: 0, turns: 0, requests: 0, fallbackRequests: 0, tokens: noTokens(), models: {} };
    const cost = n(r.cost_usd);
    b.cost += cost;
    if (r.customer) b.customerCost += cost;
    else b.ownerCost += cost;
    b.turns += n(r.turns);
    b.requests += n(r.requests);
    b.fallbackRequests += n(r.fallback_requests);
    b.tokens.input += n(r.input_tokens);
    b.tokens.output += n(r.output_tokens);
    b.tokens.cacheRead += n(r.cache_read_tokens);
    b.tokens.cacheWrite += n(r.cache_write_tokens);
    b.models[r.model] = (b.models[r.model] ?? 0) + cost;
    out.set(r.business_id, b);
  }
  return [...out.values()].sort((a, b) => b.cost - a.cost);
}

export interface ModelSpend {
  model: string;
  cost: number;
  turns: number;
  requests: number;
  tokens: Tokens;
}

/** Per model, dearest first. */
export function spendByModel(rows: SpendRow[]): ModelSpend[] {
  const out = new Map<string, ModelSpend>();
  for (const r of rows) {
    const m = out.get(r.model) ?? { model: r.model, cost: 0, turns: 0, requests: 0, tokens: noTokens() };
    m.cost += n(r.cost_usd);
    m.turns += n(r.turns);
    m.requests += n(r.requests);
    m.tokens.input += n(r.input_tokens);
    m.tokens.output += n(r.output_tokens);
    m.tokens.cacheRead += n(r.cache_read_tokens);
    m.tokens.cacheWrite += n(r.cache_write_tokens);
    out.set(r.model, m);
  }
  return [...out.values()].sort((a, b) => b.cost - a.cost);
}

/** One ai_usage row as a business reads it. */
export interface UsageRow {
  created_at: string;
  model: string;
  user_id: string | null;
  requests: number | string;
  fallback_requests?: number | string | null;
  input_tokens: number | string;
  output_tokens: number | string;
  cache_read_tokens: number | string;
  cache_write_tokens: number | string;
  cost_usd: number | string;
}

export type Who = "you" | "team" | "customers";
export const WHO_LABEL: Record<Who, string> = { you: "You", team: "Others on your team", customers: "Answering customers" };

export interface UsageBreakdown {
  cost: number;
  turns: number;
  requests: number;
  fallbackRequests: number;
  tokens: Tokens;
  /** Every day of the month so far that had use (UTC date), oldest first. */
  byDay: { day: string; cost: number; turns: number }[];
  byWho: { who: Who; cost: number; turns: number }[];
  byModel: { model: string; cost: number; turns: number }[];
}

/** A business's month of usage, split by day, by who ran it and by model. `me` is the viewer. */
export function usageBreakdown(rows: UsageRow[], me: string): UsageBreakdown {
  const days = new Map<string, { day: string; cost: number; turns: number }>();
  const who = new Map<Who, { who: Who; cost: number; turns: number }>();
  const models = new Map<string, { model: string; cost: number; turns: number }>();
  const total: UsageBreakdown = { cost: 0, turns: 0, requests: 0, fallbackRequests: 0, tokens: noTokens(), byDay: [], byWho: [], byModel: [] };
  const add = <K, V extends { cost: number; turns: number }>(map: Map<K, V>, key: K, blank: V, cost: number) => {
    const v = map.get(key) ?? blank;
    v.cost += cost;
    v.turns += 1;
    map.set(key, v);
  };
  for (const r of rows) {
    const cost = n(r.cost_usd);
    total.cost += cost;
    total.turns += 1;
    total.requests += n(r.requests);
    total.fallbackRequests += n(r.fallback_requests);
    total.tokens.input += n(r.input_tokens);
    total.tokens.output += n(r.output_tokens);
    total.tokens.cacheRead += n(r.cache_read_tokens);
    total.tokens.cacheWrite += n(r.cache_write_tokens);
    const day = String(r.created_at).slice(0, 10);
    add(days, day, { day, cost: 0, turns: 0 }, cost);
    const w: Who = r.user_id === null ? "customers" : r.user_id === me ? "you" : "team";
    add(who, w, { who: w, cost: 0, turns: 0 }, cost);
    add(models, r.model, { model: r.model, cost: 0, turns: 0 }, cost);
  }
  total.byDay = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  total.byWho = (["you", "team", "customers"] as const).flatMap((w) => (who.get(w) ? [who.get(w)!] : []));
  total.byModel = [...models.values()].sort((a, b) => b.cost - a.cost);
  return total;
}

/** Compact token counts: 1234 → "1.2K", 2_500_000 → "2.5M". */
export const tokensText = (t: number) => (t >= 1e6 ? `${(t / 1e6).toFixed(1)}M` : t >= 1e3 ? `${(t / 1e3).toFixed(1)}K` : String(Math.round(t)));

/** Dollars, with cents shown even for small amounts, and tenths of a cent below a cent. */
export const usd = (v: number) => (v > 0 && v < 0.01 ? `$${v.toFixed(3)}` : `$${v.toFixed(2)}`);
