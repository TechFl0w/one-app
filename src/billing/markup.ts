/**
 * AI markup: what a shop is charged for each $1 of AI cost (what Anthropic charges Tailor Waves).
 * Set in Control center › AI spend, for all shops and per shop. Everything is stored and limited in
 * cost dollars; a shop sees amounts at its price (cost × markup), so a plan's "$5 of assistant use"
 * and the credit a shop buys are in the shop's dollars.
 */

export const MIN_MARKUP = 1;
export const MAX_MARKUP = 10;

/** "2", "2.5", "2x", "2.5×" → 2.5. Null for anything else, or outside 1× to 10×. */
export function parseMarkup(input: unknown): number | null {
  const s = String(input ?? "").trim().replace(/\s*[x×]$/i, "");
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s)) return null;
  const m = Number(s);
  return m >= MIN_MARKUP && m <= MAX_MARKUP ? m : null;
}

const valid = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= MIN_MARKUP && n <= MAX_MARKUP ? Math.round(n * 100) / 100 : null;
};

export type MarkupSource = "shop" | "control" | "server" | "default";

/**
 * Which markup applies: the shop's own, else the one set in Control center, else the server's
 * ONE_AI_CREDIT_MARKUP (what credit used to be sold at), else 1 (sold at cost).
 */
export function effectiveMarkup(input: { shop?: unknown; platform?: unknown; env?: Record<string, string | undefined> }): { markup: number; source: MarkupSource } {
  const shop = valid(input.shop);
  if (shop !== null) return { markup: shop, source: "shop" };
  const platform = valid(input.platform);
  if (platform !== null) return { markup: platform, source: "control" };
  const server = valid((input.env ?? process.env).ONE_AI_CREDIT_MARKUP);
  if (server !== null) return { markup: server, source: "server" };
  return { markup: 1, source: "default" };
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** A cost in the shop's dollars. */
export const shopPrice = (cost: number, markup: number) => cents(cost * markup);
/** The shop's dollars as AI cost (what an included amount or bought credit buys). */
export const costOf = (shopUsd: number, markup: number) => shopUsd / markup;

export const markupText = (m: number) => `${Number.isInteger(m) ? m : m.toFixed(2).replace(/0$/, "")}×`;
