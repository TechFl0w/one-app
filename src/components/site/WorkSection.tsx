"use client";

import { useRef, useState } from "react";
import { ArrowRight, X } from "lucide-react";

export interface WorkCard {
  title: string;
  text: string;
  url?: string;
  alt: string;
  /** The piece's own page: the card opens it instead of the story popup. */
  href?: string;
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
export function WorkGrid({ items, cardClass = "card transition-colors hover:border-accent", open: bare = false }: { items: WorkCard[]; /** The website template's card look. */ cardClass?: string; /** Open cards (no box): no inner padding. */ open?: boolean }) {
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
      <div className={`grid gap-5 ${items.length >= 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2"}`}>
        {items.map((x, i) => {
          const inner = (
          <>
            {x.url ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
              <span className={`block overflow-hidden ${bare ? "rounded-card" : ""}`}>
                <img src={x.url} alt={x.alt} loading="lazy" className="aspect-[4/3] w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]" />
              </span>
            ) : (
              <span aria-hidden className="block aspect-[4/3] w-full bg-accent-tint" />
            )}
            <span className={`flex flex-1 flex-col ${bare ? "pt-5" : "p-6"}`}>
              <span className="sv-hf text-[19px] leading-snug">{x.title}</span>
              {x.text && <span className="mt-1.5 text-[15px] leading-relaxed text-muted">{workTeaser(x.text)}</span>}
              <span className="mt-auto inline-flex items-center gap-1 pt-4 text-[14px] font-semibold text-accent">Read more <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></span>
            </span>
          </>
          );
          const cls = `${cardClass} group flex flex-col overflow-hidden text-left`;
          return x.href ? (
            <a key={i} href={x.href} className={cls}>{inner}</a>
          ) : (
            <button key={i} type="button" onClick={() => show(i)} className={cls}>{inner}</button>
          );
        })}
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
                <h3 className="sv-h text-[26px] leading-tight">{item.title}</h3>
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
