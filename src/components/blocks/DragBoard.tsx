"use client";

import { createContext, useEffect, useRef, useState } from "react";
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
 * A board whose cards can be dragged between columns (mouse, touch and pen). Dropping saves the
 * card's group field; the card moves right away and moves back if saving fails. Cards still open
 * their record on a plain click. `locked` (a column field that follows dates) disables moving.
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
  cards: { id: string; group: string | null; node: React.ReactNode }[];
  locked?: string;
}) {
  const sandbox = useSandbox();
  // Columns are the field's choices: add, rename, recolour and remove them right here.
  const edit = useEditOptional();
  const [editing, setEditing] = useState(false);
  const router = useRouter();
  const key = cards.map((c) => `${c.id}:${c.group}`).join("|");
  const [placed, setPlaced] = useState(() => ({ key, map: new Map(cards.map((c) => [c.id, c.group])) }));
  // New data from the server (after a refresh) wins over local moves.
  if (placed.key !== key) setPlaced({ key, map: new Map(cards.map((c) => [c.id, c.group])) });
  const where = placed.map;
  const place = (id: string, g: string | null) => setPlaced((p) => ({ key: p.key, map: new Map(p.map).set(id, g) }));
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; dx: number; dy: number; w: number; over: string | null | undefined; moved: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(t);
  }, [error]);

  const canMove = !!sandbox && !locked;
  const columnAt = (x: number, y: number): string | null | undefined => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-board-column]");
    if (!el) return undefined;
    const v = el.dataset.boardColumn!;
    return v === "_none" ? null : v;
  };

  const move = async (id: string, to: string | null) => {
    const from = where.get(id) ?? null;
    if (from === to || !sandbox) return;
    place(id, to);
    const r = await sandbox.bridge.update(table, id, { [field]: to });
    if (!r.ok) {
      place(id, from);
      setError(r.code === "needs_confirmation" ? "Open the card to change that." : `Couldn’t move it: ${r.error}`);
      return;
    }
    router.refresh();
  };

  // The drag follows the pointer anywhere on the page: once a card is pressed we listen on the
  // window (not the card), so moving fast or over empty columns never loses the drag.
  const dragRef = useRef<typeof drag>(null);
  const setDragBoth = (d: typeof drag) => {
    dragRef.current = d;
    setDrag(d);
  };
  const stopListening = useRef<() => void>(() => {});
  useEffect(() => () => stopListening.current(), []);

  const onPointerDown = (e: React.PointerEvent, id: string) => {
    if (!canMove || e.button !== 0 || !e.isPrimary) return;
    e.preventDefault(); // no text selection or native link drag while dragging
    start.current = { x: e.clientX, y: e.clientY };
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setDragBoth({ id, x: e.clientX, y: e.clientY, dx: e.clientX - rect.left, dy: e.clientY - rect.top, w: rect.width, over: undefined, moved: false });

    const pointerId = e.pointerId;
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (ev.pointerId !== pointerId || !d || !start.current) return;
      // The button is no longer held but we never heard the release (e.g. let go outside the
      // window): end the drag here instead of leaving a card stuck to the pointer.
      if (ev.pointerType === "mouse" && ev.buttons === 0) return finish(ev.clientX, ev.clientY);
      const far = Math.abs(ev.clientX - start.current.x) + Math.abs(ev.clientY - start.current.y) > 6;
      if (!d.moved && !far) return;
      ev.preventDefault();
      // Near the board's edge: scroll, so columns off-screen can be reached.
      const box = scroller.current?.getBoundingClientRect();
      if (box && scroller.current) {
        if (ev.clientX > box.right - 60) scroller.current.scrollLeft += 24;
        else if (ev.clientX < box.left + 60) scroller.current.scrollLeft -= 24;
      }
      setDragBoth({ ...d, x: ev.clientX, y: ev.clientY, over: columnAt(ev.clientX, ev.clientY), moved: true });
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      finish(ev.clientX, ev.clientY);
    };
    const finish = (x: number, y: number) => {
      stopListening.current();
      const d = dragRef.current;
      setDragBoth(null);
      start.current = null;
      if (!d?.moved) return; // a plain click: the card opens its record
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 0);
      const to = columnAt(x, y);
      if (to !== undefined) void move(d.id, to);
    };
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      stopListening.current();
      setDragBoth(null);
      start.current = null;
    };
    stopListening.current();
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    stopListening.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      stopListening.current = () => {};
    };
  };

  const byColumn = (g: string | null) => cards.filter((c) => (where.get(c.id) ?? null) === g);
  const dragged = drag?.moved ? cards.find((c) => c.id === drag.id) : undefined;

  return (
    <BoardMove.Provider value={{ move, next: (id) => { const i = steps?.indexOf(where.get(id) ?? "") ?? -1; return i >= 0 && steps && i < steps.length - 1 ? columns.find((c) => c.id === steps[i + 1]) : undefined; } }}>
    <div className="relative flex h-full flex-col">
      {locked && <p className="px-4 pt-3 text-xs text-muted">{locked}</p>}
      <div ref={scroller} className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-4" onClickCapture={(e) => suppressClick.current && (e.stopPropagation(), e.preventDefault())}>
        {columns.map((g) => {
          const items = byColumn(g.id);
          const over = drag?.moved && drag.over === g.id;
          return (
            <div
              key={g.id ?? "_none"}
              data-board-column={g.id ?? "_none"}
              className={`flex min-w-[13rem] max-w-[22rem] flex-1 basis-0 flex-col rounded-lg border border-line-soft p-1.5 transition-shadow ${over ? "ring-2 ring-offset-2 ring-offset-card" : ""}`}
              style={{ background: soft(g.color ?? "", "0A"), ["--column" as string]: g.color ?? "var(--line)", ...(over ? { ["--tw-ring-color" as string]: g.color ?? "var(--accent)" } : {}) }}
            >
              <div className="mb-1 flex items-center gap-2 px-2 py-2">
                <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: g.color ?? "var(--muted)" }} />
                <span className="truncate text-[13px] font-semibold">{g.label}</span>
                <span className="num ml-auto text-xs text-muted">{items.length}</span>
              </div>
              <div className="min-h-16 flex-1 space-y-1.5 overflow-y-auto p-0.5">
                {!items.length && <p className="m-1 rounded-md border border-dashed border-line px-3 py-4 text-center text-xs text-muted">{canMove ? "Drop here" : "Nothing here"}</p>}
                {items.map((c) => (
                  <div
                    key={c.id}
                    onPointerDown={(e) => onPointerDown(e, c.id)}
                    onDragStart={(e) => e.preventDefault()}
                    className={`${canMove ? "cursor-grab touch-none select-none active:cursor-grabbing" : ""} ${drag?.moved && drag.id === c.id ? "opacity-30" : ""}`}
                  >
                    {c.node}
                  </div>
                ))}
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
