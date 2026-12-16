"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Loader2, Scissors } from "lucide-react";

export type ItemImg = { path: string; name: string };
export type TextItem = { title: string; text: string };
export type WorkItem = { title: string; text: string; image?: ItemImg };

export const MAX_ITEMS = 12;
const field = "input py-2";
const iconBtn = "rounded-md p-1.5 text-muted hover:bg-ink/[0.04] hover:text-ink disabled:opacity-30";

const move = <T,>(xs: T[], i: number, d: -1 | 1) => {
  const c = [...xs];
  [c[i], c[i + d]] = [c[i + d], c[i]];
  return c;
};

/** Questions and answers, points or steps: add, edit, reorder and remove. */
export function TextItems({ items, onChange, kind }: { items: TextItem[]; onChange: (items: TextItem[]) => void; kind: "faq" | "points" | "steps" | "services" }) {
  const set = (k: number, patch: Partial<TextItem>) => onChange(items.map((y, n) => (n === k ? { ...y, ...patch } : y)));
  const words = {
    faq: { title: "A question", text: "The answer", add: "+ Add a question", remove: "Remove question" },
    points: { title: "A short point", text: "One sentence about it", add: "+ Add a point", remove: "Remove point" },
    steps: { title: "A step", text: "What happens", add: "+ Add a step", remove: "Remove step" },
    services: { title: "A service", text: "A sentence about it", add: "+ Add a service", remove: "Remove service" },
  }[kind];
  return (
    <div className="space-y-2">
      {items.map((x, k) => (
        <div key={k} className="flex gap-2">
          <div className="grid min-w-0 flex-1 gap-2">
            <input className={field} value={x.title} maxLength={80} onChange={(e) => set(k, { title: e.target.value })} placeholder={kind === "steps" ? `Step ${k + 1}` : words.title} aria-label={`${words.title} ${k + 1}`} />
            {kind === "faq" ? (
              <textarea className={field} rows={2} value={x.text} maxLength={300} onChange={(e) => set(k, { text: e.target.value })} placeholder={words.text} aria-label={`${words.text} ${k + 1}`} />
            ) : (
              <input className={field} value={x.text} maxLength={300} onChange={(e) => set(k, { text: e.target.value })} placeholder={words.text} aria-label={`${words.text} ${k + 1}`} />
            )}
          </div>
          <span className="flex flex-col">
            <button type="button" disabled={k === 0} onClick={() => onChange(move(items, k, -1))} className={iconBtn} aria-label="Move up"><ArrowUp className="h-4 w-4" /></button>
            <button type="button" disabled={k === items.length - 1} onClick={() => onChange(move(items, k, 1))} className={iconBtn} aria-label="Move down"><ArrowDown className="h-4 w-4" /></button>
            <button type="button" onClick={() => onChange(items.filter((_, n) => n !== k))} className="rounded-md p-1.5 text-muted hover:bg-red-50 hover:text-red-700" aria-label={`${words.remove} ${k + 1}`}><Scissors className="h-4 w-4" /></button>
          </span>
        </div>
      ))}
      {items.length < MAX_ITEMS && (
        <button type="button" className="text-sm font-medium text-accent hover:underline" onClick={() => onChange([...items, { title: "", text: "" }])}>{words.add}</button>
      )}
    </div>
  );
}

/** Recent work: each piece gets a photo, a title and the story visitors read when they click it. */
export function WorkItems({ items, onChange, photo, previews }: { items: WorkItem[]; onChange: (items: WorkItem[]) => void; photo: (f: File) => Promise<ItemImg | null>; previews: Record<string, string> }) {
  const [loading, setLoading] = useState<number | null>(null);
  const set = (k: number, patch: Partial<WorkItem>) => onChange(items.map((y, n) => (n === k ? { ...y, ...patch } : y)));
  const pick = async (k: number, f: File) => {
    setLoading(k);
    const img = await photo(f);
    setLoading(null);
    if (img) set(k, { image: img });
  };
  return (
    <div className="space-y-3">
      {items.map((x, k) => (
        <div key={k} className="flex gap-3 rounded-lg border border-line p-3">
          <label className="relative flex h-20 w-24 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-dashed border-line bg-ground text-muted hover:border-accent hover:text-accent" aria-label={x.image ? `Change photo ${k + 1}` : `Add a photo ${k + 1}`}>
            {loading === k ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : x.image && previews[x.image.path] ? (
              // eslint-disable-next-line @next/next/no-img-element -- local preview or signed URL
              <img src={previews[x.image.path]} alt="" className="h-full w-full object-cover" />
            ) : x.image ? (
              <span className="p-1 text-center text-[11px]">{x.image.name}</span>
            ) : (
              <span className="flex flex-col items-center gap-1 text-[11px]"><ImagePlus className="h-5 w-5" /> Photo</span>
            )}
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pick(k, f); }} />
          </label>
          <div className="grid min-w-0 flex-1 gap-2">
            <input className={field} value={x.title} maxLength={80} onChange={(e) => set(k, { title: e.target.value })} placeholder="What you did (e.g. Kitchen rewire in Burnaby)" aria-label={`Work title ${k + 1}`} />
            <textarea className={field} rows={3} value={x.text} maxLength={2000} onChange={(e) => set(k, { text: e.target.value })} placeholder="The story visitors read when they click: what the client needed, what you did, how it turned out" aria-label={`Work story ${k + 1}`} />
            {x.image && <button type="button" className="justify-self-start text-[13px] text-muted hover:text-ink hover:underline" onClick={() => set(k, { image: undefined })}>Remove photo</button>}
          </div>
          <span className="flex flex-col">
            <button type="button" disabled={k === 0} onClick={() => onChange(move(items, k, -1))} className={iconBtn} aria-label="Move up"><ArrowUp className="h-4 w-4" /></button>
            <button type="button" disabled={k === items.length - 1} onClick={() => onChange(move(items, k, 1))} className={iconBtn} aria-label="Move down"><ArrowDown className="h-4 w-4" /></button>
            <button type="button" onClick={() => onChange(items.filter((_, n) => n !== k))} className="rounded-md p-1.5 text-muted hover:bg-red-50 hover:text-red-700" aria-label={`Remove work ${k + 1}`}><Scissors className="h-4 w-4" /></button>
          </span>
        </div>
      ))}
      {items.length < MAX_ITEMS && (
        <button type="button" className="text-sm font-medium text-accent hover:underline" onClick={() => onChange([...items, { title: "", text: "" }])}>+ Add a piece of work</button>
      )}
    </div>
  );
}
