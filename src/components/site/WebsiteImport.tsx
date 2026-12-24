"use client";

import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { Globe, Loader2 } from "lucide-react";
import { importRows, keptImport, type SiteImport } from "@/engine/siteImport";
import { readCurrentWebsite, readPastedDetails } from "@/app/site-import-actions";

/**
 * "Start from your current website": the owner types their site's address, we read it on the
 * server, and they tick what to keep before anything is used. Nothing is saved here; `onUse` gets
 * only what they kept. Failing to read it never blocks them: they carry on as before.
 */
export function WebsiteImport({ onUse, used, compact = false, businessId, onState, start }: { onUse: (kept: SiteImport) => void; used?: SiteImport | null; compact?: boolean; businessId?: string; onState?: (s: { url: string; waiting: boolean; reading?: boolean }) => void; start?: string }) {
  const [url, setUrlState] = useState(used?.url ?? start ?? "");
  const [found, setFoundState] = useState<SiteImport | null>(null);
  // The parent knows the address typed and whether a reading waits to be kept or skipped.
  const setUrl = (v: string) => {
    setUrlState(v);
    onState?.({ url: v, waiting: !!found });
  };
  const setFound = (v: SiteImport | null) => {
    setFoundState(v);
    onState?.({ url, waiting: !!v });
  };
  const [off, setOff] = useState<Set<string>>(new Set());
  const [own, setOwn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [basic, setBasic] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const [pending, run] = useTransition();
  // The parent also knows while a reading is under way, so it doesn't carry on without it.
  const tell = useEffectEvent((reading: boolean) => onState?.({ url, waiting: !!found, reading }));
  useEffect(() => tell(pending), [pending]);

  const read = (text?: string) => {
    setError(null);
    setFound(null);
    run(async () => {
      const r = text === undefined ? await readCurrentWebsite(url, businessId) : await readPastedDetails(url, text, businessId);
      if ("error" in r) return setError(r.error);
      const rows = importRows(r.import);
      if (!rows.length) return setError("I read that website but found nothing I could use. Carry on and fill things in yourself.");
      setFound(r.import);
      setOff(new Set());
      setBasic(r.full ? null : (r.why ?? "basic"));
    });
  };

  // The business's website, already known: read it straight away (the owner still chooses what to keep).
  const started = useRef(false);
  useEffect(() => {
    if (!start || used || started.current) return;
    started.current = true;
    read();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  if (used && !found)
    return (
      <p className="flex items-center gap-2 rounded-md border border-line px-3 py-2.5 text-sm">
        <Globe className="h-4 w-4 shrink-0 text-accent" /> Using what you kept from {used.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}.
        <button type="button" className="ml-auto text-xs text-muted hover:text-ink" onClick={() => setFound(used)}>Change</button>
      </p>
    );

  const rows = found ? importRows(found) : [];
  const toggle = (k: string) => setOff((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const textRows = rows.filter((r) => !r.image);
  const imageRows = rows.filter((r) => r.image);

  return (
    <div className={compact ? "space-y-3" : "card space-y-3 p-4"}>
      <div>
        <label htmlFor="current-site" className="label">Your current website <span className="font-normal text-muted">(optional)</span></label>
        <p className="mt-0.5 text-[13px] text-muted">I’ll read it and bring over your words, services, team, hours, contact details and photos. You choose what to keep.</p>
      </div>
      <div className="flex gap-2">
        <input
          id="current-site"
          className="input flex-1"
          inputMode="url"
          autoComplete="url"
          placeholder="yourbusiness.com"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (url.trim() && !pending) read();
            }
          }}
        />
        <button type="button" className="btn-ghost px-3 py-2" disabled={!url.trim() || pending} onClick={() => read()}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Read it"}
        </button>
      </div>
      {pending && <p className="text-[13px] text-muted">{pasted.trim() ? "Reading what you pasted." : "Reading your website. This can take up to a minute."}</p>}
      {error && <p className="text-[13px] text-muted" role="status">{error}</p>}
      {error && !found && /paste/i.test(error) && (
        <div className="space-y-2">
          <label htmlFor="pasted-details" className="text-[13px] font-medium">Paste your details</label>
          <textarea
            id="pasted-details"
            className="input min-h-28 w-full"
            placeholder="Copy the words from your website’s pages (services, team, opening hours, about) and paste them here."
            value={pasted}
            maxLength={30000}
            onChange={(e) => setPasted(e.target.value)}
          />
          <button type="button" className="btn-ghost px-3 py-2" disabled={pasted.trim().length < 30 || pending} onClick={() => read(pasted)}>
            Read what I pasted
          </button>
        </div>
      )}
      {found && (
        <div className="space-y-3">
          <p className="text-sm font-medium">Here’s what I found. Untick anything you don’t want.</p>
          {basic && (
            <p className="rounded-md border border-line bg-sand/40 px-3 py-2 text-[13px] text-ink" role="status">
              {basic.startsWith("budget")
                ? "Today’s free website readings are used up, so I only picked up the basics: no team, services or pages. Sign in and read it again to get everything."
                : "I could only pick up the basics this time: no team, services or pages."}{" "}
              <button type="button" className="font-medium text-accent hover:underline" disabled={pending} onClick={() => read()}>Read it again</button>
            </p>
          )}
          <ul className="max-h-80 space-y-1 overflow-y-auto rounded-md border border-line p-2">
            {textRows.map((r) => (
              <li key={r.key}>
                <label className="flex cursor-pointer items-start gap-2 rounded px-1.5 py-1 text-sm hover:bg-accent-tint/40">
                  <input type="checkbox" className="mt-0.5" checked={!off.has(r.key)} onChange={() => toggle(r.key)} />
                  <span className="w-24 shrink-0 text-[13px] text-muted">{r.label}</span>
                  <span className="line-clamp-3 min-w-0 break-words">{r.value}</span>
                </label>
              </li>
            ))}
          </ul>
          {imageRows.length > 0 && (
            <div>
              <p className="text-[13px] text-muted">Photos to bring over</p>
              <div className="mt-1.5 grid grid-cols-4 gap-2 sm:grid-cols-6">
                {imageRows.map((r) => (
                  <label key={r.key} className={`relative block cursor-pointer overflow-hidden rounded-md border ${off.has(r.key) ? "border-line opacity-40" : "border-accent"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={r.image} alt={r.label} className="aspect-square w-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
                    <input type="checkbox" className="absolute left-1 top-1" checked={!off.has(r.key)} onChange={() => toggle(r.key)} aria-label={`Keep ${r.label.toLowerCase()} ${r.value}`} />
                    {r.key === "logo" && <span className="absolute bottom-0 left-0 right-0 bg-black/50 px-1 text-[10px] text-white">Logo</span>}
                  </label>
                ))}
              </div>
            </div>
          )}
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={own} onChange={(e) => setOwn(e.target.checked)} />
            <span>This is my own business’s website, and I’m allowed to use its words and photos.</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={!own || rows.every((r) => off.has(r.key))}
              onClick={() => {
                onUse(keptImport(found, off));
                setFound(null);
              }}
            >
              Use what’s ticked
            </button>
            <button type="button" className="btn-ghost px-3 py-2" onClick={() => setFound(null)}>Skip</button>
          </div>
        </div>
      )}
    </div>
  );
}
