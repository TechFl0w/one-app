"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Plus, Sparkles, X, Zap } from "lucide-react";
import type { Block, Blueprint } from "@/schema/blueprint";
import type { Built, Question } from "@/templates";
import { menuPages } from "@/engine/layout";
import { PageIcon } from "@/components/shell/Icon";
import { LayoutSketch } from "@/components/control/LayoutSketch";

/**
 * "Here's what I'll build": each page as it will really look (the app itself, with sample records
 * for this business, in a frame), what it keeps track of, what it starts with. Without a `plan`
 * link (no preview yet) a page shows as a small sketch.
 */
/** `other`: what the owner typed under "Other" (null: Other is off); the assistant builds it after sign-up. */
type Switch = { question: Question & { kind: "multi" }; label: string; value: string[]; onChange: (v: string[]) => void; other?: string | null; onOther?: (v: string | null) => void };

export function BuildPreview({ built, plan, shaping = false, switches = [], hidden = [], onHiddenChange }: { built: Built; plan?: string; shaping?: boolean; switches?: Switch[]; hidden?: string[]; onHiddenChange?: (ids: string[]) => void }) {
  const bp = built.blueprint;
  // A page shown only from a number of records (the Team page from two people) follows the records this build starts with.
  const all = menuPages(bp).filter((p) => !p.showWhen || built.seed.filter((s) => s.table === p.showWhen!.table).length >= p.showWhen.atLeast);
  const pages = all.filter((p) => !hidden.includes(p.id));
  const removed = all.filter((p) => hidden.includes(p.id));
  const [pageId, setPageId] = useState(pages[0]?.id);
  const page = pages.find((p) => p.id === pageId) ?? pages[0];
  const starts = startingRecords(built);

  return (
    <div className="space-y-5">
      {page && (
        <section>
          <h2 className="mb-2 text-sm font-semibold">Your menu</h2>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Pages">
            {pages.map((p) => (
              <span key={p.id} className={`flex items-center rounded-md border text-sm ${p.id === page.id ? "border-accent bg-accent-tint text-accent" : "border-line hover:bg-ground"}`}>
                <button type="button" role="tab" aria-selected={p.id === page.id} onClick={() => setPageId(p.id)} className="flex items-center gap-1.5 py-1 pl-2.5 pr-1.5">
                  <PageIcon name={p.icon} className="h-3.5 w-3.5" />
                  {p.label}
                </button>
                {onHiddenChange && pages.length > 1 && (
                  <button type="button" className="mr-1 rounded p-0.5 text-faint hover:bg-ink/[0.06] hover:text-ink" aria-label={`Remove ${p.label} from the menu`} title="Remove from the menu" onClick={() => onHiddenChange([...hidden, p.id])}>
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
            {onHiddenChange &&
              removed.map((p) => (
                <button key={p.id} type="button" onClick={() => onHiddenChange(hidden.filter((x) => x !== p.id))} className="flex items-center gap-1 rounded-md border border-dashed border-line px-2.5 py-1 text-sm text-muted hover:bg-ground hover:text-ink" title="Add back to the menu">
                  <Plus className="h-3 w-3" /> {p.label}
                </button>
              ))}
          </div>
          {onHiddenChange && <p className="mt-1.5 text-xs text-muted">Remove what you don’t need; you can add pages back later, or ask the assistant for new ones.</p>}
          <div className="mt-3 rounded-lg border border-line-soft bg-ground p-3">
            <p className="mb-2 flex flex-wrap items-baseline gap-x-1 text-sm">
              <span className="font-medium">{page.label}</span>
              <span className="text-muted">— {describePage(page.layout.blocks, bp)}</span>
              {shaping && <span className="ml-auto text-xs text-accent" role="status">Fitting it to your business…</span>}
            </p>
            {plan ? <PageFrame src={`/start/preview/${plan}/p/${page.id}`} title={`${page.label}, with sample records`} /> : <LayoutSketch blueprint={bp} blocks={page.layout.blocks} />}
            {plan && <p className="mt-2 text-xs text-muted">Sample records, so you can see it working. Your app starts with only what you add.</p>}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-2 text-sm font-semibold">What it keeps track of</h2>
        <ul className="space-y-1 text-sm">
          {bp.tables.map((t) => (
            <li key={t.id}>
              <span className="font-medium">{t.label}</span>
              <span className="text-muted"> — {t.fields.slice(0, 6).map((f) => f.label.toLowerCase()).join(", ")}{t.fields.length > 6 ? "…" : ""}</span>
            </li>
          ))}
        </ul>
      </section>

      {starts.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold">Starts with</h2>
          <ul className="space-y-1.5 text-sm">
            {starts.map((s) => (
              <li key={s.table} className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-muted">{s.table}</span>
                {s.names.map((n) => (
                  <span key={n} className="rounded-md bg-accent-tint px-2 py-0.5 text-accent">{n}</span>
                ))}
                {s.more > 0 && <span className="text-xs text-muted">+<span className="num">{s.more}</span> more</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {switches.map((sw) => (
        <fieldset key={sw.question.id}>
          <legend className="mb-2 text-sm font-semibold">{sw.label}</legend>
          <div className="flex flex-wrap gap-1.5">
            {sw.question.options.map((o) => {
              const on = sw.value.includes(o.id);
              return (
                <label key={o.id} title={o.hint} className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-sm ${on ? "border-accent bg-accent-tint text-accent" : "border-line text-muted hover:bg-ground"}`}>
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => sw.onChange(on ? sw.value.filter((x) => x !== o.id) : [...sw.value, o.id])} />
                  {on && <Check className="h-3.5 w-3.5" />}
                  {o.label}
                </label>
              );
            })}
            {sw.onOther && (
              <label className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-sm ${sw.other != null ? "border-accent bg-accent-tint text-accent" : "border-line text-muted hover:bg-ground"}`}>
                <input type="checkbox" className="sr-only" checked={sw.other != null} onChange={() => sw.onOther!(sw.other != null ? null : "")} />
                {sw.other != null && <Check className="h-3.5 w-3.5" />}
                Other
              </label>
            )}
          </div>
          {sw.onOther && sw.other != null && (
            <div className="mt-2">
              <input
                type="text"
                autoFocus
                maxLength={300}
                value={sw.other}
                onChange={(e) => sw.onOther!(e.target.value)}
                placeholder="What else should it handle? E.g. gift cards, a waiting list"
                aria-label="What else should it handle?"
                className="input w-full"
              />
              <p className="mt-1 text-[13px] text-muted">Your assistant adds this right after you sign up.</p>
            </div>
          )}
        </fieldset>
      ))}

      {bp.scheduling && (
        <section>
          <h2 className="mb-2 text-sm font-semibold">Online booking</h2>
          <p className="text-sm">Clients book from your own booking page (you get a link and a QR code to share){bp.scheduling.deposit ? ", and pay a deposit to hold the time" : ""}. Reminders go out the day before.</p>
        </section>
      )}
      {bp.automations.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold">Done for you automatically</h2>
          <ul className="space-y-1 text-sm">
            {bp.automations.map((a) => (
              <li key={a.id} className="flex items-center gap-2"><Zap className="h-3.5 w-3.5 text-accent" /> {a.label}</li>
            ))}
          </ul>
          {bp.automations.some((a) => a.actions.some((x) => x.type === "send_message")) && <p className="mt-1 text-xs text-muted">Messages only go out once you connect WhatsApp or email.</p>}
        </section>
      )}
    </div>
  );
}

/**
 * One page of the app as it will look, drawn by the app itself (a same-site frame): at desktop size
 * scaled down to fit, or at phone size on a narrow screen. Look only: clicks don't reach it.
 */
function PageFrame({ src, title }: { src: string; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const phone = width > 0 && width < 520;
  const renderWidth = phone ? 390 : 1120;
  const renderHeight = phone ? 720 : 700;
  const scale = width ? Math.min(1, width / renderWidth) : 0;
  const url = `${src}?view=${phone ? "phone" : "desktop"}`;
  return (
    <div ref={box} className="relative overflow-hidden rounded-md border border-line bg-card" style={{ height: scale ? Math.round(renderHeight * scale) : 260 }}>
      {scale > 0 && (
        <iframe
          key={url}
          src={url}
          title={title}
          tabIndex={-1}
          loading="eager"
          onLoad={() => setShown(url)}
          className={`pointer-events-none absolute left-0 top-0 origin-top-left border-0 transition-opacity duration-300 ${shown === url ? "opacity-100" : "opacity-0"}`}
          style={{ width: renderWidth, height: renderHeight, transform: `scale(${scale})` }}
        />
      )}
      {shown !== url && (
        <div className="absolute inset-0 grid place-items-center text-sm text-muted" role="status">
          Drawing the page…
        </div>
      )}
    </div>
  );
}

/** "Something else": nothing prebuilt — the assistant builds it from the owner's description. */
export function AssistantBuildPreview({ about }: { about: string }) {
  return (
    <div className="space-y-4">
      <blockquote className="whitespace-pre-line rounded-lg border border-line-soft bg-ground px-3 py-2.5 text-sm">{about.trim()}</blockquote>
      <section>
        <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold"><Sparkles className="h-3.5 w-3.5 text-accent" /> The assistant builds it from this</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Plans the pages and lists you need.</li>
          <li>Builds them, in the chat, and tells you what it made — keep it or undo it.</li>
          <li>Adds what you named, so nothing starts empty.</li>
        </ol>
        <p className="mt-2 text-xs text-muted">Takes a minute or two. Anything it makes can be changed or undone.</p>
      </section>
    </div>
  );
}

/** A page in a few words: "Tasks board by status · Due dates calendar · 4 counts". */
export function describePage(blocks: Block[], bp: Blueprint): string {
  const table = (id?: string) => bp.tables.find((t) => t.id === id);
  const title = (b: Block) => (typeof b.options?.title === "string" ? b.options.title : undefined);
  const parts: string[] = [];
  let counts = 0;
  for (const b of [...blocks].sort((a, c) => a.y - c.y || a.x - c.x)) {
    const t = table(b.source?.table);
    const name = t?.label ?? "";
    if (b.type === "number") counts++;
    else if (b.type === "board") {
      const by = t?.fields.find((f) => f.id === b.source?.groupBy)?.label.toLowerCase();
      parts.push(`${name} board${by ? ` by ${by}` : ""}`);
    } else if (b.type === "calendar") parts.push(`${name} calendar`);
    else if (b.type === "table") parts.push(`${title(b) ?? name} table`);
    else if (b.type === "list") parts.push(title(b) ?? `${name} list`);
    else if (b.type === "gallery") parts.push(`${name} cards`);
    else if (b.type === "custom") parts.push(bp.components?.find((c) => c.id === b.options?.component)?.label ?? "custom screen");
    else if (b.type === "form") parts.push(`${name} form`);
  }
  if (counts) parts.unshift(`${counts} key number${counts === 1 ? "" : "s"}`);
  const unique = [...new Set(parts)];
  return unique.length ? unique.join(" · ") : "an empty page to fill in";
}

/** The records a template creates, by table, named by their title field. */
function startingRecords(built: Built): { table: string; names: string[]; more: number }[] {
  const out = new Map<string, string[]>();
  for (const s of built.seed) {
    const t = built.blueprint.tables.find((x) => x.id === s.table);
    const v = t?.primaryField ? s.data[t.primaryField] : undefined;
    if (!t || typeof v !== "string" || v.startsWith("@ref:") || v.startsWith("opt_")) continue;
    out.set(t.label, [...(out.get(t.label) ?? []), v]);
  }
  return [...out].map(([table, all]) => ({ table, names: all.slice(0, 6), more: Math.max(0, all.length - 6) }));
}
