"use client";

import { createContext, useEffect, useRef, useState } from "react";
import { useBoardDrag } from "@/lib/boardDrag";
import { placeAt } from "@/engine/boardOrder";
import { useRouter } from "next/navigation";
import { useSandbox } from "@/components/sandbox/SandboxProvider";
import { soft } from "./tone";
import { Plus } from "lucide-react";
import { useEditOptional } from "@/components/edit/editContext";
import { ChoicesEditor } from "@/components/edit/ChoicesEditor";

/**
 * For a card's "→ next stage" button: the stage after the column the card is in now, and a move
 * that works like a drag (instant, undone if saving fails).
 */
export const BoardMove = createContext<{ next: (id: string) => BoardColumn | undefined; move: (id: string, to: string | null) => Promise<void> } | null>(null);

export interface BoardColumn {
  id: string | null;
  label: string;
  color?: string;
}

/**
 * A board whose cards can be dragged (mouse and pen: press and move; touch: press and hold) to any
 * spot in their column or another one (lib/boardDrag). Dropping in another column saves the card's
 * group field; the spot is kept as the column's order (engine/boardOrder), which isn't a change to
 * the records. The card moves right away and moves back if saving fails. Cards still open their
 * record on a plain click. `locked` (a column field that follows dates) disables moving.
 */
export function DragBoard({
  table,
  field,
  columns,
  cards,
  locked,
  steps,
}: {
  /** Column ids in stage order: cards in them get a "→ next" button (NextStepButton). */
  steps?: string[];
  table: string;
  field: string;
  columns: BoardColumn[];
  /** In board order (engine/boardOrder): a column shows its cards in the order they come here. */
  cards: { id: string; group: string | null; node: React.ReactNode }[];
  locked?: string;
}) {
  const sandbox = useSandbox();
  // Columns are the field's choices: add, rename, recolour and remove them right here.
  const edit = useEditOptional();
  const [editing, setEditing] = useState(false);
  const router = useRouter();
  const key = cards.map((c) => `${c.id}:${c.group}`).join("|");
  const fresh = () => ({ key, where: new Map(cards.map((c) => [c.id, c.group])), seq: cards.map((c) => c.id) });
  const [placed, setPlaced] = useState(fresh);
  // New data from the server (after a refresh) wins over local moves.
  if (placed.key !== key) setPlaced(fresh());
  const where = placed.where;
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(t);
  }, [error]);

  const canMove = !!sandbox && !locked;
  // Cards keep a spot within their column where the app can store it (not in the demo).
  const canOrder = canMove && !!sandbox?.bridge.reorder;
  const byId = new Map(cards.map((c) => [c.id, c]));
  const idsIn = (g: string | null, p = placed) => p.seq.filter((id) => byId.has(id) && (p.where.get(id) ?? null) === g);

  /** Puts a card at `index` (0 = top) of column `to`: instant here, then saved; put back if saving fails. */
  const move = async (id: string, to: string | null, index = 0) => {
    if (!sandbox) return;
    const before = placed;
    const from = before.where.get(id) ?? null;
    const column = idsIn(to, before);
    const order = canOrder ? placeAt(column, id, index) : [...column.filter((x) => x !== id), id];
    if (from === to && (!canOrder || order.join() === column.join())) return;
    setPlaced({ key: before.key, where: new Map(before.where).set(id, to), seq: [...order, ...before.seq.filter((x) => !order.includes(x))] });
    if (from !== to) {
      const r = await sandbox.bridge.update(table, id, { [field]: to });
      if (!r.ok) {
        setPlaced(before);
        setError(r.code === "needs_confirmation" ? "Open the card to change that." : `Couldn’t move it: ${r.error}`);
        return;
      }
    }
    if (canOrder) {
      const r = await sandbox.bridge.reorder!(table, field, to, order);
      if (!r.ok) {
        if (from === to) setPlaced(before);
        setError(from === to ? `Couldn’t keep the order: ${r.error}` : `Moved, but its place in the column wasn’t kept: ${r.error}`);
        if (from === to) return;
      }
    }
    router.refresh();
  };

  const { drag, cardProps, onClickCapture } = useBoardDrag({ enabled: canMove, scroller, onDrop: (id, to, index) => void move(id, to, index) });
  const dragged = drag ? byId.get(drag.id) : undefined;
  // Where the gap shows while a card is held: the spot under the pointer, or where it came from.
  const origin = drag ? (where.get(drag.id) ?? null) : null;
  const gap = drag && canOrder ? (drag.over !== undefined ? { column: drag.over, index: drag.index } : { column: origin, index: idsIn(origin).indexOf(drag.id) }) : null;

  return (
    <BoardMove.Provider value={{ move: (id, to) => move(id, to, 0), next: (id) => { const i = steps?.indexOf(where.get(id) ?? "") ?? -1; return i >= 0 && steps && i < steps.length - 1 ? columns.find((c) => c.id === steps[i + 1]) : undefined; } }}>
    <div className="relative flex h-full flex-col">
      {locked && <p className="px-4 pt-3 text-xs text-muted">{locked}</p>}
      <div ref={scroller} className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-4" onClickCapture={onClickCapture}>
        {columns.map((g) => {
          const ids = idsIn(g.id);
          const over = drag && drag.over === g.id;
          const others = gap && drag ? ids.filter((id) => id !== drag.id) : ids;
          const gapAt = gap && gap.column === g.id ? Math.min(gap.index, others.length) : -1;
          const gapBox = drag && gapAt >= 0 ? <div aria-hidden className="rounded-md border-2 border-dashed" style={{ height: drag.h, borderColor: g.color ?? "var(--accent)", background: soft(g.color ?? "", "14") }} /> : null;
          return (
            <div
              key={g.id ?? "_none"}
              data-board-column={g.id ?? "_none"}
              className={`flex min-w-[13rem] max-w-[22rem] flex-1 basis-0 flex-col rounded-lg border border-line-soft p-1.5 transition-shadow ${over && !canOrder ? "ring-2 ring-offset-2 ring-offset-card" : ""}`}
              style={{ background: soft(g.color ?? "", "0A"), ["--column" as string]: g.color ?? "var(--line)", ...(over ? { ["--tw-ring-color" as string]: g.color ?? "var(--accent)" } : {}) }}
            >
              <div className="mb-1 flex items-center gap-2 px-2 py-2">
                <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: g.color ?? "var(--muted)" }} />
                <span className="truncate text-[13px] font-semibold">{g.label}</span>
                <span className="num ml-auto text-xs text-muted">{ids.length}</span>
              </div>
              <div data-board-list className="flex min-h-16 flex-1 flex-col gap-1.5 overflow-y-auto p-0.5">
                {!others.length && gapAt < 0 && <p className="m-1 rounded-md border border-dashed border-line px-3 py-4 text-center text-xs text-muted">{canMove ? "Drop here" : "Nothing here"}</p>}
                {ids.map((id) => {
                  const held = !!drag && drag.id === id;
                  // The held card stays in the page (hidden while its gap shows), so a touch drag keeps its events.
                  return (
                    <div key={id} className="contents">
                      {!held && others.indexOf(id) === gapAt && gapBox}
                      <div {...cardProps(id)} className={`${canMove ? "cursor-grab select-none [-webkit-touch-callout:none] active:cursor-grabbing" : ""} ${held ? (gap ? "hidden" : "opacity-30") : ""}`}>
                        {byId.get(id)!.node}
                      </div>
                    </div>
                  );
                })}
                {gapAt >= 0 && gapAt >= others.length && gapBox}
              </div>
            </div>
          );
        })}
        {edit && !locked && (
          <button type="button" onClick={() => setEditing(true)} title="Add or edit columns" aria-label="Add or edit columns" className="flex w-10 shrink-0 items-center justify-center rounded-lg border border-dashed border-line text-muted hover:border-accent hover:text-accent">
            <Plus className="h-4 w-4" />
          </button>
        )}
      </div>
      {editing && <ChoicesEditor open onClose={() => { setEditing(false); router.refresh(); }} table={table} fieldId={field} />}
      {dragged && drag && (
        <div className="pointer-events-none fixed z-[100] rotate-2 rounded-md shadow-pop" style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.w }}>
          {dragged.node}
        </div>
      )}
      {error && <p role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-md bg-ink px-4 py-2 text-sm text-ground shadow-pop">{error}</p>}
    </div>
    </BoardMove.Provider>
  );
}
