/**
 * Cards' own order on boards (supabase/migrations/20270209100000_record_order.sql). Owners drag a
 * card to a spot in its column or in another one; that spot is kept per grouping field and per
 * column. A card whose value changed somewhere else (its record page, an automation) has no spot in
 * its new column yet and shows at the top, in the board's usual order, like a new card does.
 */

/** Where a card was put: its column (the field's value then; null = no value) and its place there. */
export interface CardPosition {
  id: string;
  group: string | null;
  position: number;
}

/** The column a value belongs in: empty values share the "No …" column. */
export const columnKey = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/**
 * `items` in board order: within each column, cards without a spot there first (in the order they
 * came), then the placed ones by their spot. Columns are split later, so one sort covers them all.
 */
export function inBoardOrder<T extends { id: string }>(items: T[], columnOf: (item: T) => string | null, positions: CardPosition[]): T[] {
  if (!positions.length) return items;
  const at = new Map(positions.map((p) => [p.id, p]));
  return items
    .map((item, i) => {
      const p = at.get(item.id);
      return { item, i, pos: p && p.group === columnOf(item) ? p.position : null };
    })
    .sort((a, b) => (a.pos === null ? (b.pos === null ? a.i - b.i : -1) : b.pos === null ? 1 : a.pos - b.pos || a.i - b.i))
    .map((x) => x.item);
}

/** A column's card ids after putting `id` at `index` (0 = top); it's taken out of wherever it was. */
export function placeAt(column: string[], id: string, index: number): string[] {
  const rest = column.filter((x) => x !== id);
  const i = Math.max(0, Math.min(Math.round(index), rest.length));
  return [...rest.slice(0, i), id, ...rest.slice(i)];
}
