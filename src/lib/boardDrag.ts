/**
 * Dragging cards on a board, shared by the app's board block (components/blocks/DragBoard) and the
 * kit's Board in generated screens (sandbox/runtime). Only behaviour lives here (no styles: the
 * frame's styles are compiled from runtime.tsx alone). The board marks its parts with data
 * attributes and draws the rest itself:
 *   [data-board-column="<value>"]  a column ("_none" = cards with no value)
 *   [data-board-list]              the column's scrolling list of cards
 *   [data-board-card="<id>"]       a card
 *
 * Mouse and pen: press and move. Touch: press and hold for a moment (a swipe still scrolls the
 * board), then move. Dropping gives the column and the spot in it (0 = top, counted without the
 * card being moved), so cards can be put in order within a column and at a chosen spot in another.
 */
import * as React from "react";

const { useEffect, useRef, useState } = React;

export interface BoardDrag {
  id: string;
  /** Pointer position, and where on the card it was pressed. */
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** The card's size when it was picked up (for the floating copy and the gap it leaves). */
  w: number;
  h: number;
  /** The column under the pointer (null = "No …" column; undefined = not over a column). */
  over: string | null | undefined;
  /** The spot in that column the card would drop into. */
  index: number;
}

const HOLD_MS = 280;
const SLOP = 8;
const EDGE = 56;

const columnOf = (el: Element | null): HTMLElement | null => el?.closest<HTMLElement>("[data-board-column]") ?? null;
const columnValue = (el: HTMLElement) => (el.dataset.boardColumn === "_none" ? null : el.dataset.boardColumn!);

/** The spot under y among a column's cards, leaving out the card being moved. */
function spotIn(column: HTMLElement, y: number, id: string): number {
  let i = 0;
  for (const card of column.querySelectorAll<HTMLElement>("[data-board-card]")) {
    if (card.dataset.boardCard === id) continue;
    const r = card.getBoundingClientRect();
    if (r.height && y > r.top + r.height / 2) i++;
  }
  return i;
}

export function useBoardDrag({
  enabled,
  onDrop,
  scroller,
}: {
  enabled: boolean;
  /** The card was let go over a column, at `index` (0 = top). */
  onDrop: (id: string, column: string | null, index: number) => void;
  /** The board's horizontal scroller, scrolled when the card nears its edge. */
  scroller: React.RefObject<HTMLElement | null>;
}) {
  const [drag, setDragState] = useState<BoardDrag | null>(null);
  const dragRef = useRef<BoardDrag | null>(null);
  const setDrag = (d: BoardDrag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const onDropRef = useRef(onDrop);
  useEffect(() => {
    onDropRef.current = onDrop;
  });
  const stopRef = useRef<() => void>(() => {});
  useEffect(() => () => stopRef.current(), []);
  // A drag ends with a click on the card under the pointer: that click must not open it.
  const suppressRef = useRef(false);

  const onPointerDown = (e: React.PointerEvent<HTMLElement>, id: string) => {
    if (!enabled || e.button !== 0 || !e.isPrimary) return;
    const touch = e.pointerType === "touch";
    // Mouse: no text selection or native link drag. Touch: leave it alone so a swipe still scrolls.
    if (!touch) e.preventDefault();
    const card = e.currentTarget;
    const rect = card.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    const pointerId = e.pointerId;
    let live = false;
    let last = start;
    let raf = 0;
    let holdTimer: ReturnType<typeof setTimeout> | null = null;

    const update = (x: number, y: number) => {
      last = { x, y };
      const col = columnOf(document.elementFromPoint(x, y));
      setDrag({ id, x, y, dx: start.x - rect.left, dy: start.y - rect.top, w: rect.width, h: rect.height, over: col ? columnValue(col) : undefined, index: col ? spotIn(col, y, id) : 0 });
    };
    // Near an edge, keep scrolling (the board sideways, a column's list up and down) while the card is held there.
    const autoScroll = () => {
      raf = 0;
      if (!live) return;
      const { x, y } = last;
      let moved = false;
      const box = scroller.current?.getBoundingClientRect();
      if (box && scroller.current) {
        const step = x > box.right - EDGE ? 14 : x < box.left + EDGE ? -14 : 0;
        if (step) {
          const before = scroller.current.scrollLeft;
          scroller.current.scrollLeft += step;
          moved ||= scroller.current.scrollLeft !== before;
        }
      }
      const list = columnOf(document.elementFromPoint(x, y))?.querySelector<HTMLElement>("[data-board-list]");
      if (list && list.scrollHeight > list.clientHeight) {
        const r = list.getBoundingClientRect();
        const step = y > r.bottom - EDGE ? 12 : y < r.top + EDGE ? -12 : 0;
        if (step) {
          const before = list.scrollTop;
          list.scrollTop += step;
          moved ||= list.scrollTop !== before;
        }
      }
      if (moved) update(x, y);
      raf = requestAnimationFrame(autoScroll);
    };
    const begin = (x: number, y: number) => {
      live = true;
      if (touch) navigator.vibrate?.(8);
      update(x, y);
      if (!raf) raf = requestAnimationFrame(autoScroll);
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      // The button is no longer held but the release never came (let go outside the window).
      if (ev.pointerType === "mouse" && ev.buttons === 0) return finish(ev.clientX, ev.clientY);
      const far = Math.abs(ev.clientX - start.x) + Math.abs(ev.clientY - start.y) > (touch ? SLOP : 6);
      if (!live) {
        if (!far) return;
        // A touch that moves before the hold is a swipe: let the page scroll.
        if (touch) return end();
        begin(ev.clientX, ev.clientY);
        return;
      }
      ev.preventDefault();
      update(ev.clientX, ev.clientY);
    };
    // Once a touch drag has started, the finger moving must move the card, not scroll the page.
    const onTouchMove = (ev: TouchEvent) => {
      if (live && ev.cancelable) ev.preventDefault();
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) finish(ev.clientX, ev.clientY);
    };
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) end();
    };
    const finish = (x: number, y: number) => {
      const d = dragRef.current;
      const wasLive = live;
      end();
      if (!wasLive || !d) return; // a plain click or tap: the card opens as usual
      suppressRef.current = true;
      setTimeout(() => (suppressRef.current = false), 0);
      const col = columnOf(document.elementFromPoint(x, y));
      if (col) onDropRef.current(id, columnValue(col), spotIn(col, y, id));
    };
    const end = () => {
      stopRef.current();
      setDrag(null);
    };

    stopRef.current();
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    if (touch) holdTimer = setTimeout(() => begin(last.x, last.y), HOLD_MS);
    stopRef.current = () => {
      if (holdTimer) clearTimeout(holdTimer);
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      live = false;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("touchmove", onTouchMove);
      stopRef.current = () => {};
    };
  };

  return {
    /** The card being moved, once it has moved (or been held, on touch). */
    drag,
    /** Props for each card's wrapper. */
    cardProps: (id: string) => ({
      "data-board-card": id,
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => onPointerDown(e, id),
      onDragStart: (e: React.DragEvent) => e.preventDefault(),
      // A long press on a phone would otherwise open the link menu or select text.
      onContextMenu: (e: React.MouseEvent) => enabled && e.preventDefault(),
    }),
    /** For the board: swallows the click that ends a drag. */
    onClickCapture: (e: React.MouseEvent) => {
      if (!suppressRef.current) return;
      e.stopPropagation();
      e.preventDefault();
    },
  };
}
