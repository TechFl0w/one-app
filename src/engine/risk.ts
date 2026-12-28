import type { Table } from "@/schema/blueprint";

/**
 * One place for "what needs the owner's explicit confirmation" (CLAUDE.md rule 5):
 * deleting data, refunds, price changes, bulk messages, automation changes.
 * Setup changes carry their own risk per operation (OP_RISK in schema/changeSet.ts).
 */

/** Two money values are the same amount: 150 and "150", null and missing. */
const sameAmount = (a: unknown, b: unknown) => {
  const none = (v: unknown) => v === null || v === undefined || v === "";
  if (none(a) || none(b)) return none(a) && none(b);
  return Number(a) === Number(b);
};

/**
 * Changing an existing record's money fields (prices, amounts) is a price change.
 * With the record's current values, a money field sent back unchanged (a form saves every
 * field) is not a change, so renaming a fee doesn't ask about its price.
 */
export function recordUpdateIsRisky(table: Table, patch: Record<string, unknown>, current?: Record<string, unknown> | null): boolean {
  const money = new Set(table.fields.filter((f) => f.type === "money").map((f) => f.id));
  return Object.keys(patch).some((k) => money.has(k) && (!current || !sameAmount(patch[k], current[k])));
}

/** The money fields a form's save would change, with the amount each has now (null when empty). */
export function amountChanges(table: { fields: { id: string; type: string }[] }, patch: Record<string, unknown>, current: Record<string, unknown> | null | undefined): { field: string; from: number | null; to: number | null }[] {
  const amount = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  return table.fields
    .filter((f) => f.type === "money" && f.id in patch && !sameAmount(patch[f.id], current?.[f.id]))
    .map((f) => ({ field: f.id, from: amount(current?.[f.id]), to: amount(patch[f.id]) }));
}

/**
 * The owner typing a first amount into an empty field (a machine's purchase price) changes no
 * price, so their own form doesn't ask about it. Changing or clearing an amount still asks.
 */
export const onlyFirstAmounts = (changes: { from: number | null }[]) => changes.every((c) => c.from === null);

export const RECORD_DELETE_IS_RISKY = true;
