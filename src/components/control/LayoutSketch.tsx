import { GRID_COLUMNS, type Block, type Blueprint } from "@/schema/blueprint";

// Theme colours mixed into the card, so the sketch reads in light and dark.
const mix = (c: string, pct = 10) => `color-mix(in srgb, ${c} ${pct}%, var(--card))`;
const TINT: Record<string, string> = {
  header: mix("var(--accent)"), number: mix("var(--info)"), board: mix("var(--warn)"), table: mix("var(--ink)", 4), list: mix("var(--ink)", 4), gallery: mix("var(--warn)", 7),
  calendar: mix("var(--info)", 7), custom: mix("var(--accent)", 6), form: mix("var(--ink)", 6), notes: mix("var(--ink)", 6), details: mix("var(--accent)"), document: "var(--card)", activity: mix("var(--ink)", 6),
};

/** A page's layout in miniature: each block where it sits, what it is and what it shows. */
export function LayoutSketch({ blueprint, blocks }: { blueprint: Blueprint; blocks: Block[] }) {
  const rows = blocks.reduce((m, b) => Math.max(m, b.y + b.h), 1);
  const label = (b: Block) => {
    if (typeof b.options?.title === "string") return b.options.title;
    if (b.type === "custom") return blueprint.components?.find((c) => c.id === b.options?.component)?.label ?? "Custom screen";
    return blueprint.tables.find((t) => t.id === b.source?.table)?.label ?? "";
  };
  return (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${GRID_COLUMNS}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, 22px)` }}>
      {blocks.map((b) => (
        <div key={b.id} className="overflow-hidden rounded-[4px] border border-line px-1.5 py-0.5 text-[10px] leading-tight" style={{ gridColumn: `${b.x + 1} / span ${b.w}`, gridRow: `${b.y + 1} / span ${b.h}`, background: TINT[b.type] ?? "var(--ground)" }}>
          <b className="font-medium uppercase tracking-wide text-faint">{b.type}</b> <span className="text-muted">{label(b)}</span>
        </div>
      ))}
    </div>
  );
}
