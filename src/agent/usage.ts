import { AI_MODELS } from "./models";

/**
 * What a model call cost, priced per request. A request can be served by more than one model: with
 * the server-side refusal fallback, a model that declines hands over to a fallback model, and each
 * attempt is billed at its own model's prices. `usage.iterations` lists every attempt; the
 * top-level `usage` counts only the attempt that produced the reply, so it is used only when the
 * API sends no iterations.
 */

/** $ per million tokens: input, output, cache read, cache write (5 min). */
export type Prices = readonly [number, number, number, number];

/**
 * Models that can serve a request without being chosen: fallback targets of the models in
 * AI_MODELS (Opus 5.5 → Opus 5 or Opus 4.8, Sonnet 5.5 → Sonnet 5), and Fable 5.2 in case the
 * default fallback route picks it. From Anthropic's pricing page, read Dec 15, 2026.
 */
const OTHER_PRICES: Record<string, Prices> = {
  "claude-opus-5": [5, 25, 0.5, 6.25],
  "claude-opus-4-8": [5, 25, 0.5, 6.25],
  "claude-sonnet-5": [2, 10, 0.2, 2.5],
  "claude-fable-5-2": [8, 40, 0.2, 10],
};

/** Haiku 5.5 costs more when one request's prompt (input + cache read + cache write) passes 100K tokens. */
const HAIKU_ID = "claude-haiku-5-5";
const HAIKU_LONG_PROMPT = 100_000;
const HAIKU_LONG_PRICES: Prices = [0.5, 2.5, 0.05, 0.625];

/** For a model this file doesn't know: the dearest Opus prices, so spend is never undercounted much. */
const UNKNOWN_PRICES: Prices = [5, 25, 0.5, 6.25];

/** "claude-opus-5-20261101" → "claude-opus-5": the API may name a dated snapshot. */
const baseId = (id: string) => id.replace(/-\d{8}$/, "");

export function pricesFor(model: string, promptTokens = 0): Prices {
  const id = baseId(model);
  if (id === HAIKU_ID && promptTokens > HAIKU_LONG_PROMPT) return HAIKU_LONG_PRICES;
  const listed = AI_MODELS.find((m) => m.id === id)?.prices ?? OTHER_PRICES[id];
  if (listed) return listed;
  console.warn(`no prices for model ${model}; counting it at Opus prices`);
  return UNKNOWN_PRICES;
}

export interface TokenCounts {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** Cost of one attempt's tokens at one model's prices (USD). */
export function tokenCost(model: string, t: TokenCounts): number {
  const [i, o, r, w] = pricesFor(model, t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens);
  return (t.inputTokens * i + t.outputTokens * o + t.cacheReadTokens * r + t.cacheWriteTokens * w) / 1_000_000;
}

type ApiTokens = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
};

/** Web search is billed per search on top of tokens: $10 per 1,000 (Anthropic's pricing page). Web fetch has no fee. */
export const WEB_SEARCH_USD = 10 / 1000;
/** The usage object of a Messages API response (beta or not), as far as cost needs it. */
export type ApiUsage = ApiTokens & { iterations?: ReadonlyArray<ApiTokens & { type: string; model?: string | null }> | null };

const counts = (u: ApiTokens): TokenCounts => ({
  inputTokens: u.input_tokens ?? 0,
  outputTokens: u.output_tokens ?? 0,
  cacheReadTokens: u.cache_read_input_tokens ?? 0,
  cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
});

export interface RequestCost extends TokenCounts {
  costUsd: number;
  /** A fallback model served the reply (the requested one declined). */
  fallback: boolean;
}

/** Tokens and cost of one request, every attempt included. `model` is the model that was asked. */
export function requestCost(model: string, usage: ApiUsage | null | undefined): RequestCost {
  const none = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, fallback: false };
  if (!usage) return none;
  const parts = usage.iterations?.length ? usage.iterations.map((it) => ({ model: it.model || model, t: counts(it), fallback: it.type === "fallback_message" })) : [{ model, t: counts(usage), fallback: false }];
  // Searches: per attempt when the API lists attempts, else the request's own count.
  const perAttempt = usage.iterations?.some((it) => it.server_tool_use);
  const searches = perAttempt ? usage.iterations!.reduce((n, it) => n + (it.server_tool_use?.web_search_requests ?? 0), 0) : (usage.server_tool_use?.web_search_requests ?? 0);
  const searchCost = searches * WEB_SEARCH_USD;
  return parts.reduce<RequestCost>(
    (a, p) => ({
      inputTokens: a.inputTokens + p.t.inputTokens,
      outputTokens: a.outputTokens + p.t.outputTokens,
      cacheReadTokens: a.cacheReadTokens + p.t.cacheReadTokens,
      cacheWriteTokens: a.cacheWriteTokens + p.t.cacheWriteTokens,
      costUsd: a.costUsd + tokenCost(p.model, p.t),
      fallback: a.fallback || p.fallback,
    }),
    { ...none, costUsd: searchCost },
  );
}

/** What one assistant turn (one or more requests) used. `model` is the model that was asked. */
export interface TurnUsage extends TokenCounts {
  model: string;
  requests: number;
  /** Requests a fallback model answered (the asked model declined); counted in costUsd at their own prices. */
  fallbackRequests?: number;
  costUsd: number;
}

/** Adds one response's usage to a turn and returns what that request cost. */
export function addRequest(turn: TurnUsage, usage: ApiUsage | null | undefined): number {
  if (!usage) return 0;
  const c = requestCost(turn.model, usage);
  turn.requests++;
  turn.inputTokens += c.inputTokens;
  turn.outputTokens += c.outputTokens;
  turn.cacheReadTokens += c.cacheReadTokens;
  turn.cacheWriteTokens += c.cacheWriteTokens;
  turn.costUsd += c.costUsd;
  if (c.fallback) turn.fallbackRequests = (turn.fallbackRequests ?? 0) + 1;
  return c.costUsd;
}
