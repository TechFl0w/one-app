"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";

export interface WorkCard {
  title: string;
  text: string;
  url?: string;
  alt: string;
}

/** The first sentence or so of a write-up, for the card. */
export function workTeaser(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).trimEnd()}…`;
}

/**
 * Recent work on the public website: photo cards with a title and the start of the story.
 * A click opens the whole write-up with the big photo (a native dialog: Escape and the
 * close button both shut it).
 */
export function WorkGrid({ items }: { items: WorkCard[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const show = (i: number) => {
    setOpen(i);
    ref.current?.showModal();
  };
  const close = () => ref.current?.close();
  const item = open == null ? null : items[open];
  return (
    <>
      <div className={`grid gap-4 ${items.length >= 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2"}`}>
        {items.map((x, i) => (
          <button key={i} type="button" onClick={() => show(i)} className="card group flex flex-col overflow-hidden text-left transition-colors hover:border-accent">
            {x.url ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
              <img src={x.url} alt={x.alt} loading="lazy" className="aspect-[4/3] w-full object-cover" />
            ) : (
              <span aria-hidden className="block aspect-[4/3] w-full bg-accent-tint" />
            )}
            <span className="flex flex-1 flex-col p-5">
              <span className="text-[17px] font-semibold tracking-[-0.01em]">{x.title}</span>
              {x.text && <span className="mt-1.5 text-[15px] leading-relaxed text-muted">{workTeaser(x.text)}</span>}
              <span className="mt-3 text-[13px] font-medium text-accent group-hover:underline">Read more</span>
            </span>
          </button>
        ))}
      </div>
      <dialog
        ref={ref}
        onClose={() => setOpen(null)}
        onClick={(e) => e.target === ref.current && close()}
        aria-label={item?.title}
        className="m-auto w-[min(720px,calc(100%-2rem))] max-h-[calc(100%-2rem)] overflow-y-auto rounded-card border border-line bg-card p-0 text-ink backdrop:bg-black/60"
      >
        {item && (
          <div>
            {item.url && (
              // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
              <img src={item.url} alt={item.alt} className="max-h-[60vh] w-full object-cover" />
            )}
            <div className="p-6 sm:p-8">
              <div className="flex items-start justify-between gap-4">
                <h3 className="text-[24px] font-semibold tracking-[-0.02em]">{item.title}</h3>
                <button type="button" onClick={close} aria-label="Close" className="btn -mr-2 -mt-1 shrink-0 p-2 text-muted hover:text-ink">
                  <X className="h-5 w-5" />
                </button>
              </div>
              {item.text && <p className="mt-3 whitespace-pre-line text-[16px] leading-relaxed text-muted">{item.text}</p>}
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
