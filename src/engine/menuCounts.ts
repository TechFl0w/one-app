import type { Blueprint } from "@/schema/blueprint";
import type { RecordStore } from "./store";
import { aggregateOf } from "./blockData";
import { RecordError, type QueryContext } from "./records";

/** hide: the page waits for more records before it shows in the menu (page.showWhen). */
export type MenuCount = { value: number; label?: string; tone?: string; hide?: true };

/**
 * The live numbers next to pages in the menu (page.badge; zero hides the badge), and which pages
 * stay out of the menu until their table has enough records (page.showWhen).
 */
export async function menuCounts(bp: Blueprint, store: RecordStore, ctx: QueryContext = {}): Promise<Record<string, MenuCount>> {
  const out: Record<string, MenuCount> = {};
  await Promise.all(
    bp.pages.map(async (p) => {
      if (p.hidden || p.recordOf || (!p.badge && !p.showWhen)) return;
      try {
        if (p.showWhen) {
          const n = await aggregateOf(bp, store, { table: p.showWhen.table, agg: "count" }, ctx);
          // A count that can't be read leaves the page in the menu: better shown than lost.
          if (n !== null && n < p.showWhen.atLeast) {
            out[p.id] = { value: 0, hide: true };
            return;
          }
        }
        if (!p.badge) return;
        const value = await aggregateOf(bp, store, p.badge.source, ctx);
        if (value) out[p.id] = { value: Math.round(value), label: p.badge.label, tone: p.badge.tone };
      } catch (e) {
        if (!(e instanceof RecordError)) throw e;
      }
    }),
  );
  return out;
}
