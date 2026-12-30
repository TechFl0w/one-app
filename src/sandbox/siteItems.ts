/**
 * Website sections: repeating parts (cards, seasons, steps) the owner can add to, remove from and
 * reorder in the editor. The code passes its items; the owner's order is a list of item keys:
 * "1".."n" are the code's items, and "c3x7" is a copy of the code's item 3 (7 only keeps it unique).
 * No imports: the sandbox runtime and the server both use this.
 */

/** An item key: "2" (the code's second item) or "c2x5" (a copy of it). */
export const ITEM_KEY = /^(?:[1-9]\d{0,2}|c[1-9]\d{0,2}x\d{1,6})$/;
/** At most this many items in one repeating part. */
export const MAX_ITEMS = 40;

/** The code's item an item key shows (1-based), or null for a key that isn't one. */
export function itemSource(key: string): number | null {
  if (!ITEM_KEY.test(key)) return null;
  const m = /^c?(\d+)/.exec(key);
  return m ? Number(m[1]) : null;
}

/**
 * The items as the owner arranged them, each with its key. Without an order (or with one that
 * names none of the code's items), the code's items show as they are.
 */
export function resolveItems<T extends object>(items: readonly T[], order: readonly string[] | undefined): (T & { key: string })[] {
  const base = items.map((it, i) => ({ ...it, key: String(i + 1) }));
  if (!order) return base;
  const seen = new Set<string>();
  const out: (T & { key: string })[] = [];
  for (const key of order) {
    const n = itemSource(key);
    const src = n ? items[n - 1] : undefined;
    if (!src || seen.has(key)) continue;
    seen.add(key);
    out.push({ ...src, key });
    if (out.length >= MAX_ITEMS) break;
  }
  return out.length ? out : base;
}

/** A key for a new copy of `key`, not already in `taken`. */
export function copyKey(key: string, taken: readonly string[]): string | null {
  const n = itemSource(key);
  if (!n) return null;
  for (let i = 1; i < 1_000_000; i++) {
    const k = `c${n}x${i}`;
    if (!taken.includes(k)) return k;
  }
  return null;
}

/** A cleaned order: known keys only, no repeats, at most MAX_ITEMS; null when nothing is left. */
export function cleanOrder(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const k of raw) if (typeof k === "string" && ITEM_KEY.test(k) && !out.includes(k)) out.push(k);
  return out.length ? out.slice(0, MAX_ITEMS) : null;
}
