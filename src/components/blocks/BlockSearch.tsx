"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Filter, Search, X } from "lucide-react";

export interface FilterField {
  id: string;
  label: string;
  options: { value: string; label: string }[];
}

/**
 * Search box and filters above a table or list. They live in the page address, so the server
 * loads exactly what's shown (also beyond the first page of records) and a filtered view can be
 * bookmarked or shared.
 */
export function BlockSearch({ blockId, fields, q, active }: { blockId: string; fields: FilterField[]; q?: string; active: Record<string, string> }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [text, setText] = useState(q ?? "");
  const [open, setOpen] = useState(false);
  // The filter menu floats (fixed) so the block's card can't clip it.
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(`${blockId}.${k}`, v);
      else next.delete(`${blockId}.${k}`);
    }
    const s = next.toString();
    start(() => router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false }));
  };
  const typed = (v: string) => {
    setText(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => go({ q: v.trim() || null }), 300);
  };
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const place = () => {
      const r = box.current?.getBoundingClientRect();
      if (r) setAt({ top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - 264)) });
    };
    place();
    document.addEventListener("mousedown", close);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);
  const chips = Object.entries(active).map(([id, v]) => {
    const f = fields.find((x) => x.id === id);
    return { id, label: `${f?.label ?? id}: ${f?.options.find((o) => o.value === v)?.label ?? v}` };
  });
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-4 py-2">
      <label className={`flex h-7 min-w-0 max-w-xs flex-1 items-center gap-1.5 rounded-md border border-line bg-ground px-2 text-[13px] focus-within:border-accent ${pending ? "opacity-70" : ""}`}>
        <Search className="h-3.5 w-3.5 shrink-0 text-faint" />
        <input value={text} onChange={(e) => typed(e.target.value)} placeholder="Search" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint" aria-label="Search" />
        {text && <button type="button" onClick={() => typed("")} aria-label="Clear search" className="text-faint hover:text-ink"><X className="h-3.5 w-3.5" /></button>}
      </label>
      {fields.length > 0 && (
        <div ref={box} className="relative">
          <button type="button" onClick={() => setOpen((o) => !o)} className={`flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs ${chips.length ? "border-transparent bg-accent-tint font-medium text-accent" : "border-dashed border-line text-muted hover:text-ink"}`} aria-expanded={open}>
            <Filter className="h-3.5 w-3.5" /> Filter{chips.length ? ` · ${chips.length}` : ""}
          </button>
          {open && at && (
            <div className="fixed z-50 max-h-80 w-64 overflow-y-auto rounded-lg border border-line bg-card p-2 shadow-pop" style={{ top: at.top, left: at.left }}>
              {fields.map((f) => (
                <div key={f.id} className="mb-2">
                  <p className="px-2 py-1 text-xs font-medium text-muted">{f.label}</p>
                  <div className="flex flex-wrap gap-1 px-1">
                    {f.options.map((o) => {
                      const on = active[f.id] === o.value;
                      return (
                        <button key={o.value} type="button" onClick={() => go({ [f.id]: on ? null : o.value })} className={`rounded-md border px-2 py-1 text-xs ${on ? "border-transparent bg-accent-tint font-medium text-accent" : "border-line bg-card hover:bg-ground"}`}>
                          {o.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {chips.map((c) => (
        <button key={c.id} type="button" onClick={() => go({ [c.id]: null })} className="flex h-7 items-center gap-1 rounded-md bg-accent-tint px-2.5 text-xs font-medium text-accent hover:brightness-95">
          {c.label} <X className="h-3 w-3" />
        </button>
      ))}
    </div>
  );
}
