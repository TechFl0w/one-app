"use client";

import { useRef, useState } from "react";
import { MessageSquarePlus, MousePointerClick, Sparkles, SquareDashed, X } from "lucide-react";
import { askAssistant } from "@/components/chat/askAssistant";
import { CommentBox } from "@/components/edit/CommentBox";
import { pageCommentLabel, pageCommentsMessage, pageCommentsShown, type PageCommentBlock, type PageCommentTarget } from "@/engine/pageComments";
import type { Block } from "@/schema/blueprint";
import { PagePickContext, type PagePick } from "./pickContext";

type Box = { x: number; y: number; w: number; h: number };
/** A comment pinned where the owner clicked, or on the box they drew (positions within the page). */
interface Pin {
  id: string;
  target: PageCommentTarget;
  text: string;
  x: number;
  y: number;
  box?: Box;
}
type Draft = Omit<Pin, "id" | "text"> & { width: number };

/** The "Comment" button next to Edit. */
export function CommentButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={on ? "btn-primary" : "btn-ghost"} onClick={onClick} aria-pressed={on}>
      <MessageSquarePlus className="h-4 w-4" /> Comment
    </button>
  );
}

const ui = (t: EventTarget | null) => t instanceof Element && !!t.closest("[data-comment-ui]");
const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** The words on screen inside a box, from a block's own HTML (custom screens are frames: none). */
function textInside(el: Element, box: DOMRect): string {
  const seen = new Set<string>();
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walk.nextNode(); n && seen.size < 30; n = walk.nextNode()) {
    const t = clean(n.textContent);
    if (!t) continue;
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (r.width && cx >= box.left && cx <= box.right && cy >= box.top && cy <= box.bottom) seen.add(t);
  }
  return [...seen].join(" · ").slice(0, 300);
}

/**
 * Comment mode on an app page: click anything (also inside custom screens) or draw a box around an
 * area, and say what should change there. The comments go to the assistant together, with the
 * blocks and elements they're on, so it changes those parts and leaves the rest as it is.
 */
export function PageComments({ on, onClose, page, blocks, screens, children }: { on: boolean; onClose: () => void; page: { id: string; label: string }; blocks: Block[]; /** Custom screens' names by component id (a block without a title is called by its screen's name). */ screens: Record<string, string>; children: React.ReactNode }) {
  const [tool, setTool] = useState<"point" | "box">("point");
  const [pins, setPins] = useState<Pin[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [hover, setHover] = useState<Box | null>(null);
  const [drawing, setDrawing] = useState<{ x0: number; y0: number; box: Box } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const page$ = useRef<HTMLDivElement>(null);
  if (!on) return <>{children}</>;

  const info = (id: string | undefined): PageCommentBlock | null => {
    const b = blocks.find((x) => x.id === id);
    if (!b) return null;
    const component = b.type === "custom" && typeof b.options?.component === "string" ? b.options.component : undefined;
    const title = typeof b.options?.title === "string" ? b.options.title : component ? screens[component] : undefined;
    return { id: b.id, type: b.type, ...(title ? { title } : {}), ...(component ? { component } : {}) };
  };
  /** A point on screen → a point on the page (scrolls with it). */
  const local = (clientX: number, clientY: number) => {
    const r = page$.current!.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top, width: r.width };
  };

  // Point: a click on a standard block picks the element under it.
  const pickHere = (e: React.MouseEvent) => {
    if (tool !== "point" || ui(e.target) || e.target instanceof HTMLIFrameElement) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type !== "click") return;
    const raw = e.target as Element;
    const el = raw.closest("svg") ?? raw;
    const block = info(el.closest<HTMLElement>("[data-block]")?.dataset.block);
    if (!block) return;
    const text = clean((el instanceof HTMLElement ? el.innerText : el.textContent) || el.getAttribute("alt") || el.getAttribute("aria-label"));
    setDraft({ target: { kind: "element", block, tag: el.tagName.toLowerCase(), text: text.slice(0, 160) }, ...local(e.clientX, e.clientY) });
  };
  // Point, inside a custom screen: the frame reports what was clicked.
  const pickInFrame: PagePick = (p) => {
    const frames = page$.current?.querySelectorAll<HTMLElement>("[data-block]") ?? [];
    const host = [...frames].find((f) => {
      const r = f.getBoundingClientRect();
      return p.clientX >= r.left && p.clientX <= r.right && p.clientY >= r.top && p.clientY <= r.bottom;
    });
    const block = info(host?.dataset.block);
    if (!block) return;
    setDraft({ target: { kind: "element", block, tag: p.tag, text: p.text, path: p.path }, ...local(p.clientX, p.clientY) });
  };

  // Box: drag over anything (an overlay covers the screens, so frames don't swallow the drag).
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || ui(e.target)) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = local(e.clientX, e.clientY);
    setDraft(null);
    setDrawing({ x0: p.x, y0: p.y, box: { x: p.x, y: p.y, w: 0, h: 0 } });
  };
  const drag = (e: React.PointerEvent) => {
    if (!drawing) return;
    const p = local(e.clientX, e.clientY);
    setDrawing({ ...drawing, box: { x: Math.min(p.x, drawing.x0), y: Math.min(p.y, drawing.y0), w: Math.abs(p.x - drawing.x0), h: Math.abs(p.y - drawing.y0) } });
  };
  const up = () => {
    if (!drawing) return;
    const { box } = drawing;
    setDrawing(null);
    if (box.w < 12 || box.h < 12) return;
    const origin = page$.current!.getBoundingClientRect();
    const screen = new DOMRect(origin.left + box.x, origin.top + box.y, box.w, box.h);
    const covered: Extract<PageCommentTarget, { kind: "area" }>["blocks"] = [];
    for (const el of page$.current!.querySelectorAll<HTMLElement>("[data-block]")) {
      const r = el.getBoundingClientRect();
      const left = Math.max(r.left, screen.left);
      const right = Math.min(r.right, screen.right);
      const top = Math.max(r.top, screen.top);
      const bottom = Math.min(r.bottom, screen.bottom);
      const block = info(el.dataset.block);
      if (!block || right - left < 4 || bottom - top < 4) continue;
      covered.push({ block, left: (left - r.left) / r.width, right: (right - r.left) / r.width, top: (top - r.top) / r.height, bottom: (bottom - r.top) / r.height, text: textInside(el, screen) });
    }
    setDraft({ target: { kind: "area", blocks: covered }, x: box.x, y: box.y + box.h, box, width: origin.width });
  };

  const addPin = (text: string) => {
    if (!draft || !text.trim()) return;
    const { target, x, y, box } = draft;
    setPins((p) => [...p, { target, x, y, ...(box ? { box } : {}), id: crypto.randomUUID(), text: text.trim().slice(0, 1000) }]);
    setDraft(null);
  };
  const send = () => {
    const comments = pins.map(({ target, text }) => ({ target, text }));
    if (!askAssistant({ message: pageCommentsMessage(comments, page), shown: pageCommentsShown(comments, page.label) })) return setMsg("The assistant isn’t available here.");
    setPins([]);
    onClose();
  };
  const close = () => {
    setPins([]);
    setDraft(null);
    onClose();
  };

  return (
    <div>
      <div data-comment-ui className="sticky top-2 z-50 mb-4 flex flex-wrap items-center gap-2 rounded-card border border-accent/40 bg-card px-3 py-2 shadow-pop">
        <div role="radiogroup" aria-label="Comment tool" className="inline-flex gap-0.5 rounded-md border border-line bg-rail p-0.5">
          {([["point", MousePointerClick, "Point"], ["box", SquareDashed, "Box"]] as const).map(([k, Icon, label]) => (
            <button key={k} type="button" role="radio" aria-checked={tool === k} onClick={() => { setTool(k); setDraft(null); setHover(null); }} className={`inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-xs font-medium ${tool === k ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}>
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>
        <p className="min-w-0 flex-1 text-[13px] text-muted">
          {tool === "point" ? "Click anything and say what should change." : "Drag a box around an area and say what should change."}
          {msg && <span className="ml-2 text-red-700">{msg}</span>}
        </p>
        <button type="button" className="btn-primary" disabled={!pins.length} onClick={send}>
          <Sparkles className="h-4 w-4" /> Send {pins.length ? `${pins.length} ` : ""}to assistant
        </button>
        <button type="button" className="btn-ghost" onClick={close} aria-label="Stop commenting">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div
        ref={page$}
        className={`relative ${tool === "point" ? "cursor-crosshair [&_*]:cursor-crosshair" : ""}`}
        onClickCapture={pickHere}
        onMouseDownCapture={pickHere}
        onMouseMove={(e) => {
          if (tool !== "point") return;
          const t = e.target as Element;
          const el = ui(t) || t instanceof HTMLIFrameElement || !t.closest("[data-block]") ? null : (t.closest("svg") ?? t);
          if (!el) return setHover(null);
          const r = el.getBoundingClientRect();
          const at = local(r.left, r.top);
          setHover({ x: at.x, y: at.y, w: r.width, h: r.height });
        }}
        onMouseLeave={() => setHover(null)}
      >
        <PagePickContext.Provider value={tool === "point" ? pickInFrame : null}>{children}</PagePickContext.Provider>
        {tool === "box" && (
          <div aria-label="Draw a box" className="absolute inset-0 z-30 cursor-crosshair touch-none" onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={() => setDrawing(null)} />
        )}
        {hover && tool === "point" && <div aria-hidden className="pointer-events-none absolute z-40 rounded-[3px] border-2 border-accent bg-accent/[0.06]" style={{ left: hover.x - 2, top: hover.y - 2, width: hover.w + 4, height: hover.h + 4 }} />}
        {[...pins, ...(draft?.box ? [{ id: "draft", box: draft.box }] : []), ...(drawing ? [{ id: "drawing", box: drawing.box }] : [])].map((p) =>
          p.box ? <div key={`box-${p.id}`} aria-hidden className="pointer-events-none absolute z-40 rounded-[6px] border-2 border-dashed border-accent bg-accent/[0.05]" style={{ left: p.box.x, top: p.box.y, width: p.box.w, height: p.box.h }} /> : null,
        )}
        {pins.map((p, i) => (
          <span
            key={p.id}
            data-comment-ui
            title={`${pageCommentLabel(p.target)} — ${p.text}`}
            className="num absolute z-40 flex h-6 w-6 -translate-y-full items-center justify-center rounded-full rounded-bl-none border-2 border-card bg-accent text-[11px] font-semibold text-on-accent shadow-pop"
            style={p.box ? { left: p.box.x, top: p.box.y } : { left: p.x, top: p.y }}
          >
            {i + 1}
          </span>
        ))}
        {draft && <CommentBox key={`${draft.x}:${draft.y}`} at={draft} label={pageCommentLabel(draft.target)} onAdd={addPin} onCancel={() => setDraft(null)} />}
      </div>
      {pins.length > 0 && (
        <ol data-comment-ui className="mt-4 space-y-1 text-[13px]">
          {pins.map((p, i) => (
            <li key={p.id} className="flex items-start gap-2">
              <span className="num mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-on-accent">{i + 1}</span>
              <span className="min-w-0 flex-1"><span className="text-muted">{pageCommentLabel(p.target)} — </span>{p.text}</span>
              <button type="button" className="text-muted hover:text-ink" aria-label={`Remove comment ${i + 1}`} onClick={() => setPins((x) => x.filter((y) => y.id !== p.id))}>
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
