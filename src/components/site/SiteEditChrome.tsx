"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Copy, Eye, EyeOff, ImagePlus, Link2, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import type { SiteSection } from "@/schema/blueprint";
import { sectionLabel, SITE_SECTION_KINDS, type SiteEditOp, type SiteSectionKind } from "@/engine/siteEdit";
import type { PageLinkRef } from "@/engine/sitePages";
import { isStockPath } from "@/engine/siteStock";

/** What the click-to-edit page needs from the editor around it. */
export interface SiteEditor {
  /** "sec:<id>" (a section's settings open) or "item:<id>:<n>" (a card, question, piece of work or review). */
  selected: string | null;
  select: (key: string | null) => void;
  op: (sectionId: string, e: SiteEditOp) => void;
  add: (afterId: string | null, kind: SiteSectionKind) => void;
  /** Open the photo and icon picker: for a card, a section's photo, or more gallery photos. */
  media: (t: { section: string; item?: number; kind: "card" | "photo" | "gallery" | "slot"; slot?: string }) => void;
  /** The website's other pages a card can open. */
  link?: { pages: { id: string; name: string }[]; set: (ref: PageLinkRef, to: string | null) => void };
  /** What a main button can do on this website (booking only when it's on, and so on). */
  buttons: ("book" | "contact" | "call")[];
  /** The kinds of section that can be added here. */
  kinds: SiteSectionKind[];
}

const BAR = "flex items-center gap-0.5 rounded-lg bg-[#1d2427] p-1 text-[13px] font-medium text-white shadow-[0_8px_24px_rgb(0_0_0/0.25)]";
const TB = "inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-md px-2 text-white hover:bg-white/15 disabled:opacity-35 disabled:hover:bg-transparent";
const DONE = "inline-flex h-8 items-center gap-1.5 rounded-md bg-[#0f6f7c] px-3 font-semibold text-white hover:bg-[#0c5c67]";
const BUTTON_NAMES = { book: "Book online", contact: "Contact form", call: "Call the business" } as const;
const GROUNDS = [
  { id: "white", label: "White", swatch: "#ffffff" },
  { id: "soft", label: "Soft", swatch: "color-mix(in srgb, var(--accent) 14%, #ffffff)" },
  { id: "brand", label: "Brand colour", swatch: "var(--accent)" },
] as const;

/** Clicks on the editor's own controls don't select what's under them. */
const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/**
 * One section of the page while editing: hover (or tap ⋯ on a phone) shows its own bar to set its
 * ground, move it, change its photo or button, hide it or take it off.
 */
export function EditSection({ ed, s, first, last, children, ...attrs }: { ed: SiteEditor; s: SiteSection; first: boolean; last: boolean; children: React.ReactNode } & Record<`data-${string}`, string | undefined>) {
  const open = ed.selected === `sec:${s.id}`;
  const hero = s.type === "hero";
  const grounds = !hero && s.type !== "banner" && s.type !== "cta" && s.type !== "custom";
  const button = s.type === "hero" || s.type === "cta" ? (s.cta ?? "") : null;
  const hasPhoto = (s.type === "hero" || s.type === "about" || s.type === "cta") && !!s.image;
  // A stock photo (not the business's own) is marked while editing, with a button to swap it.
  const stock = hasPhoto && isStockPath(s.image?.path);
  // A bar opened near the bottom of the window would sit under the assistant's button: bring it into view.
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bar.current;
    const win = el?.ownerDocument.defaultView;
    if (open && el && win && el.getBoundingClientRect().bottom > win.innerHeight - 96) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [open]);
  return (
    <div {...attrs} className="group/sec relative hover:shadow-[inset_0_0_0_2px_rgb(15_111_124/0.45)]">
      {children}
      {stock && (
        <div data-comment-ui className="absolute left-3 top-3 z-30" onClick={stop}>
          <StockTag onSwap={() => ed.media({ section: s.id, kind: "photo" })} />
        </div>
      )}
      <div data-comment-ui className="absolute right-3 top-3 z-30 flex flex-col items-end gap-2" onClick={stop}>
        <button type="button" onClick={() => ed.select(open ? null : `sec:${s.id}`)} aria-expanded={open} aria-label={`${sectionLabel(s)}: settings`} className={`${BAR} px-2.5 py-1.5 ${open ? "" : "opacity-0 group-hover/sec:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"}`}>
          <span className="max-w-[14rem] truncate text-white/80">{sectionLabel(s)}</span>
          <MoreHorizontal aria-hidden className="h-4 w-4" />
        </button>
        {open && (
          <div ref={bar} role="toolbar" aria-label={`${sectionLabel(s)} settings`} className={`${BAR} max-w-[calc(100vw-1.5rem)] flex-wrap justify-end`}>
            {grounds &&
              GROUNDS.map((g) => (
                <button key={g.id} type="button" title={g.label} aria-label={`Background: ${g.label}`} aria-pressed={s.ground === g.id} onClick={() => ed.op(s.id, { op: "ground", ground: s.ground === g.id ? null : g.id })} className="mx-0.5 h-6 w-6 rounded-full" style={{ background: g.swatch, boxShadow: s.ground === g.id ? "0 0 0 2px #1d2427, 0 0 0 4px #7fd3dd" : "0 0 0 1px rgb(255 255 255 / 0.5)" }} />
              ))}
            {button && (
              <label className="flex items-center gap-1.5 px-1.5">
                <span className="text-white/70">Button opens</span>
                <select value={button} onChange={(e) => ed.op(s.id, { op: "button", cta: (e.target.value || null) as "book" | "contact" | "call" | null })} className="h-8 rounded-md bg-white/10 px-1.5 text-white outline-none [&>option]:text-[#141414]">
                  <option value="">No main button</option>
                  {ed.buttons.map((b) => <option key={b} value={b}>{BUTTON_NAMES[b]}</option>)}
                </select>
              </label>
            )}
            {(s.type === "hero" || s.type === "about" || s.type === "cta") && (
              <>
                <button type="button" className={TB} onClick={() => ed.media({ section: s.id, kind: "photo" })}><ImagePlus className="h-4 w-4" /> {hasPhoto ? "Change photo" : "Add a photo"}</button>
                {hasPhoto && <button type="button" className={TB} onClick={() => ed.op(s.id, { op: "photo", image: null })}>No photo</button>}
              </>
            )}
            {s.type === "features" && !s.questions && <button type="button" className={TB} aria-pressed={!!s.numbered} onClick={() => ed.op(s.id, { op: "numbered", on: !s.numbered })}>{s.numbered ? "Show as cards" : "Show as numbered steps"}</button>}
            {s.type === "gallery" && <button type="button" className={TB} onClick={() => ed.media({ section: s.id, kind: "gallery" })}><ImagePlus className="h-4 w-4" /> Add photos</button>}
            {!hero && (
              <>
                <button type="button" className={TB} disabled={first} onClick={() => ed.op(s.id, { op: "move", by: -1 })} aria-label="Move the section up"><ArrowUp className="h-4 w-4" /></button>
                <button type="button" className={TB} disabled={last} onClick={() => ed.op(s.id, { op: "move", by: 1 })} aria-label="Move the section down"><ArrowDown className="h-4 w-4" /></button>
                <button type="button" className={TB} onClick={() => { ed.op(s.id, { op: "hide" }); ed.select(null); }}><EyeOff className="h-4 w-4" /> Hide</button>
                <button type="button" className={TB} onClick={() => { ed.op(s.id, { op: "remove" }); ed.select(null); }}><Trash2 className="h-4 w-4" /> Remove</button>
              </>
            )}
            {(s.type === "services" || s.type === "team" || s.type === "hours") && <span className="px-2 text-white/60">{s.type === "services" ? "Services come from your booking setup" : s.type === "team" ? "People come from your staff list" : "Hours and address come from Settings"}</span>}
            <button type="button" className={DONE} onClick={() => ed.select(null)}><Check className="h-4 w-4" /> Done</button>
          </div>
        )}
      </div>
    </div>
  );
}

/** On a stock photo while editing: says it isn't the business's own, with a button to swap it when there is one. */
export function StockTag({ onSwap, className = "" }: { onSwap?: () => void; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-[#1d2427]/85 py-1 pl-2.5 text-[12px] font-medium text-white shadow ${onSwap ? "pr-1" : "pr-2.5"} ${className}`}>
      Stock photo
      {onSwap && (
        <button type="button" onClick={(e) => { e.stopPropagation(); onSwap(); }} className="ml-1 inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 font-semibold hover:bg-white/25">
          <ImagePlus aria-hidden className="h-3.5 w-3.5" /> Use my own
        </button>
      )}
    </span>
  );
}

/** A hidden section, kept on the page for the owner as a thin strip to bring it back. */
export function HiddenStrip({ ed, s }: { ed: SiteEditor; s: SiteSection }) {
  return (
    <div data-comment-ui className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center gap-3 px-5 py-2 sm:px-8">
      <div className="flex flex-1 items-center gap-3 rounded-lg border border-dashed border-ink/25 bg-[repeating-linear-gradient(135deg,transparent_0_8px,rgb(0_0_0/0.03)_8px_16px)] px-4 py-2.5 text-[14px] text-muted">
        <EyeOff aria-hidden className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">Hidden from visitors: <span className="font-medium text-ink">{s.title || sectionLabel(s)}</span></span>
        <button type="button" onClick={() => ed.op(s.id, { op: "show" })} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card px-3 py-1.5 font-medium text-ink hover:border-ink/40"><Eye className="h-4 w-4" /> Show</button>
        <button type="button" onClick={() => ed.op(s.id, { op: "remove" })} className="rounded-md px-2 py-1.5 hover:text-ink" aria-label={`Remove ${sectionLabel(s)}`}><Trash2 className="h-4 w-4" /></button>
      </div>
    </div>
  );
}

/** The thin gap between two sections: "+ Add a section" there. */
export function AddGap({ ed, afterId }: { ed: SiteEditor; afterId: string | null }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const doc = box.current?.ownerDocument ?? document;
    doc.addEventListener("mousedown", close);
    return () => doc.removeEventListener("mousedown", close);
  }, [open]);
  const kinds = SITE_SECTION_KINDS.filter((k) => ed.kinds.includes(k.kind));
  return (
    <div ref={box} data-comment-ui className="group/gap relative z-30 h-0" onClick={stop}>
      <div className="absolute inset-x-0 -top-4 flex h-8 items-center justify-center">
        <span aria-hidden className={`absolute inset-x-8 top-1/2 h-0 border-t-2 border-dashed border-[#0f6f7c]/60 ${open ? "" : "opacity-0 group-hover/gap:opacity-100"}`} />
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={`relative inline-flex h-8 items-center gap-1.5 rounded-full bg-[#0f6f7c] px-3.5 text-[13px] font-semibold text-white shadow-[0_4px_14px_rgb(0_0_0/0.2)] transition-opacity ${open ? "" : "opacity-0 focus-visible:opacity-100 group-hover/gap:opacity-100 [@media(hover:none)]:opacity-90"}`}>
          <Plus className="h-4 w-4" /> Add a section here
        </button>
      </div>
      {open && (
        <div role="menu" aria-label="Add a section" className="absolute left-1/2 top-6 z-40 grid w-[min(34rem,calc(100vw-2rem))] -translate-x-1/2 gap-0.5 rounded-xl border border-[#cfd6d9] bg-white p-1.5 text-[#141414] shadow-[0_12px_32px_rgb(0_0_0/0.18)] sm:grid-cols-2">
          {kinds.map((k) => (
            <button key={k.kind} type="button" role="menuitem" onClick={() => { setOpen(false); ed.add(afterId, k.kind); }} className="rounded-lg px-3 py-2.5 text-left hover:bg-[#eef4f5]">
              <span className="block text-[14px] font-semibold">{k.label}</span>
              <span className="block text-[12px] text-[#5b6468]">{k.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A card, question, step, piece of work or review while editing: click it to select it. Its words
 * stay click-to-type; a bar above it (at the bottom of a phone) moves, copies, links, gives it a
 * photo or an icon, or deletes it.
 */
export function EditItem({ ed, section, index, count, noun, media, link, className = "", children }: {
  ed: SiteEditor;
  section: string;
  index: number;
  count: number;
  /** "card", "question", "step", "piece of work", "review". */
  noun: string;
  /** It can take a photo or an icon (cards), or a photo (work). */
  media?: boolean;
  link?: { ref: PageLinkRef; current?: string };
  className?: string;
  children: React.ReactNode;
}) {
  const key = `item:${section}:${index}`;
  const on = ed.selected === key;
  const [linking, setLinking] = useState(false);
  const pages = ed.link?.pages ?? [];
  const linkedTo = link?.current ? pages.find((p) => p.id === link.current)?.name : undefined;
  const act = (action: "up" | "down" | "copy" | "delete") => {
    ed.op(section, { op: "item", index, action });
    ed.select(action === "delete" ? null : action === "copy" ? `item:${section}:${index + 1}` : `item:${section}:${index + (action === "up" ? -1 : 1)}`);
  };
  return (
    <div data-edit-item className={`group/item relative ${className}`} onClick={() => { if (!on) ed.select(key); }}>
      <div className={`h-full rounded-[calc(var(--card-radius)+4px)] outline-offset-[6px] ${on ? "outline-2 outline-[#0f6f7c] outline-solid" : "outline-2 outline-transparent hover:outline-dashed hover:outline-[#0f6f7c]/70"}`}>{children}</div>
      {on && (
        <div data-comment-ui onClick={stop} className="z-50 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:p-2 sm:absolute sm:-top-12 sm:left-0">
          <div role="toolbar" aria-label={`This ${noun}`} className={`${BAR} max-sm:w-full max-sm:justify-between max-sm:overflow-x-auto max-sm:py-1.5`}>
            <button type="button" className={TB} disabled={index === 0} onClick={() => act("up")} aria-label="Move earlier" title="Earlier"><ArrowLeft className="h-4 w-4 max-sm:hidden" /><ArrowUp className="h-4 w-4 sm:hidden" /></button>
            <button type="button" className={TB} disabled={index === count - 1} onClick={() => act("down")} aria-label="Move later" title="Later"><ArrowRight className="h-4 w-4 max-sm:hidden" /><ArrowDown className="h-4 w-4 sm:hidden" /></button>
            <button type="button" className={TB} onClick={() => act("copy")} disabled={count >= 12}><Copy className="h-4 w-4" /> Copy</button>
            {link && ed.link && <button type="button" className={TB} aria-expanded={linking} onClick={() => setLinking((x) => !x)}><Link2 className="h-4 w-4" /> {linkedTo ? "Linked" : "Link"}</button>}
            {media && <button type="button" className={TB} onClick={() => ed.media({ section, item: index, kind: "card" })}><ImagePlus className="h-4 w-4" /> Image</button>}
            <button type="button" className={TB} onClick={() => act("delete")}><Trash2 className="h-4 w-4" /> Delete</button>
            <button type="button" className={DONE} onClick={() => ed.select(null)}><Check className="h-4 w-4" /> Done</button>
          </div>
          {linking && link && ed.link && (
            <div role="menu" aria-label="When someone clicks it" className="absolute bottom-full left-0 mb-2 w-64 rounded-xl border border-[#cfd6d9] bg-white p-1.5 text-[14px] text-[#141414] shadow-[0_12px_32px_rgb(0_0_0/0.18)] sm:bottom-auto sm:top-full sm:mb-0 sm:mt-2">
              <p className="px-2.5 py-1.5 text-[12px] text-[#5b6468]">When someone clicks this {noun}</p>
              {[{ id: "", name: "Nothing, it just shows" }, ...pages, { id: "new", name: "+ Make a page for it" }].map((p) => (
                <button key={p.id || "none"} type="button" role="menuitemradio" aria-checked={(link.current ?? "") === p.id} onClick={() => { setLinking(false); ed.link!.set(link.ref, p.id || null); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-[#eef4f5]">
                  <span className="min-w-0 flex-1 truncate">{p.id && p.id !== "new" ? `Opens ${p.name}` : p.name}</span>
                  {(link.current ?? "") === p.id && <Check className="h-4 w-4 text-[#0f6f7c]" />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {count < 12 && (
        <button type="button" data-comment-ui onClick={(e) => { e.stopPropagation(); ed.op(section, { op: "addItem", after: index }); ed.select(`item:${section}:${index + 1}`); }} aria-label={`Add a ${noun} after this one`} title={`Add a ${noun} after this one`} className={`absolute -right-3.5 top-1/2 z-30 hidden h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-[#0f6f7c] text-white shadow-[0_4px_12px_rgb(0_0_0/0.25)] sm:flex ${on ? "" : "opacity-0 group-hover/item:opacity-100"}`}>
          <Plus className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/** The dashed "+ Add a card" at the end of a list while editing. */
export function AddItem({ ed, section, count, label, className = "" }: { ed: SiteEditor; section: string; count: number; label: string; className?: string }) {
  if (count >= 12) return null;
  return (
    <button type="button" data-comment-ui onClick={(e) => { e.stopPropagation(); ed.op(section, { op: "addItem" }); ed.select(`item:${section}:${count}`); }} className={`flex min-h-[64px] items-center justify-center gap-2 rounded-card border-2 border-dashed border-ink/20 text-[15px] font-semibold text-muted transition-colors hover:border-[#0f6f7c] hover:text-[#0f6f7c] ${className}`}>
      <Plus className="h-4 w-4" /> {label}
    </button>
  );
}
