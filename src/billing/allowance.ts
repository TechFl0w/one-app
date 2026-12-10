/**
 * AI assistant allowance (launch plan item 32). With billing on, each plan includes an amount per
 * calendar month (UTC) that doesn't roll over; bought credit is used only once that's spent and
 * lasts until it's used up. With billing off (aiMonthlyUsd null): the free amount once, plus credit.
 */
export interface AiAllowance {
  total: number;
  used: number;
  left: number;
}

const month = (d: Date) => d.toISOString().slice(0, 7);
const cents = (n: number) => Math.round(n * 100) / 100;

export function aiAllowance(input: { usage: { at: string; cost: number }[]; credits: number; monthly: number | null; legacyFree: number; now?: Date }): AiAllowance {
  const { usage, credits, monthly, legacyFree } = input;
  if (monthly === null) {
    const used = usage.reduce((a, u) => a + u.cost, 0);
    const total = legacyFree + credits;
    return { total: cents(total), used: cents(used), left: cents(Math.max(0, total - used)) };
  }
  const current = month(input.now ?? new Date());
  const byMonth = new Map<string, number>();
  for (const u of usage) {
    const m = month(new Date(u.at));
    byMonth.set(m, (byMonth.get(m) ?? 0) + u.cost);
  }
  // Credit already spent: whatever earlier months used beyond their included amount.
  let creditSpent = 0;
  for (const [m, cost] of byMonth) if (m < current) creditSpent += Math.max(0, cost - monthly);
  const creditLeft = Math.max(0, credits - creditSpent);
  const used = byMonth.get(current) ?? 0;
  const total = monthly + creditLeft;
  return { total: cents(total), used: cents(used), left: cents(Math.max(0, total - used)) };
}
