"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Layers, Search } from "lucide-react";

/** Up to this many places show as one-tap buttons; more get a menu with search. */
const PILLS = 6;

/** Sets (or clears) the kept choice for a place list, for this business's pages. */
export function setScopeCookie(cookie: string, value: string | null, path: string) {
  const at = `; path=${path || "/"}; samesite=lax`;
  document.cookie = value ? `${cookie}=${encodeURIComponent(value)}; max-age=31536000${at}` : `${cookie}=; max-age=0${at}`;
}

/** What each switcher on the page shows now, by cookie name (null: all places). */
const shown = new Map<string, string | null>();

/** The kept choice for a place list, read in the browser (to fill it into a new record). */
export function readScopeCookie(cookie: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  // A switcher on this page knows its pick for sure; the cookie covers the rest.
  if (shown.has(cookie)) return shown.get(cookie) ?? undefined;
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${cookie}=`));
  const v = hit ? decodeURIComponent(hit.slice(cookie.length + 1)) : "";
  return v || undefined;
}

/**
 * The switcher above a board or calendar that mixes places: "All build sites" and each build site.
 * The pick is kept (a cookie per place list), so the Schedule follows the Projects board.
 */
export function ScopeBar({
  cookie,
  path,
  noun,
  all,
  options,
  active,
}: {
  cookie: string;
  path: string;
  /** "Build site" (what one option is). */
  noun: string;
  /** "All build sites". */
  all: string;
  options: { value: string; label: string }[];
  active?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // Shows the new pick straight away; the page reloads its records behind it.
  const [local, setLocal] = useState<{ from?: string; value?: string } | null>(null);
  const picked = local && local.from === active ? local.value : active;
  useEffect(() => {
    shown.set(cookie, picked ?? null);
    return () => {
      shown.delete(cookie);
    };
  }, [cookie, picked]);
  const choose = (v: string | null) => {
    setLocal({ from: active, value: v ?? undefined });
    setScopeCookie(cookie, v, path);
    start(() => router.refresh());
  };
  const current = options.find((o) => o.value === picked);
  return (
    <div className={`flex shrink-0 items-center gap-2 border-b border-line px-4 py-2 ${pending ? "opacity-70" : ""}`} aria-busy={pending}>
      <Layers className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />
      {options.length <= PILLS ? (
        <div role="radiogroup" aria-label={noun} className="-my-1 flex min-w-0 flex-1 gap-1 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Pill on={!current} onClick={() => choose(null)}>{all}</Pill>
          {options.map((o) => (
            <Pill key={o.value} on={current?.value === o.value} onClick={() => choose(o.value)}>{o.label}</Pill>
          ))}
        </div>
      ) : (
        <ScopeMenu noun={noun} all={all} options={options} current={current} choose={choose} />
      )}
    </div>
  );
}

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={`h-7 shrink-0 whitespace-nowrap rounded-md border px-2.5 text-xs ${on ? "border-transparent bg-accent-tint font-medium text-accent" : "border-line bg-card text-muted hover:bg-ground hover:text-ink"}`}
    >
      {children}
    </button>
  );
}

function ScopeMenu({ noun, all, options, current, choose }: { noun: string; all: string; options: { value: string; label: string }[]; current?: { value: string; label: string }; choose: (v: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  // The menu floats (fixed) so the block's card can't clip it.
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const place = () => {
      const r = box.current?.getBoundingClientRect();
      if (r) setAt({ top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - 280)) });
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
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? options.filter((o) => o.label.toLowerCase().includes(t)) : options;
  }, [q, options]);
  const pick = (v: string | null) => {
    setOpen(false);
    setQ("");
    choose(v);
  };
  return (
    <div ref={box} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={`flex h-7 max-w-full items-center gap-1.5 rounded-md border px-2.5 text-xs ${current ? "border-transparent bg-accent-tint font-medium text-accent" : "border-line bg-card text-ink hover:bg-ground"}`}
      >
        <span className="truncate">{current ? current.label : all}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" />
      </button>
      {open && at && (
        <div className="fixed z-50 w-[272px] rounded-lg border border-line bg-card p-1.5 shadow-pop" style={{ top: at.top, left: at.left }}>
          <label className="mb-1 flex h-8 items-center gap-1.5 rounded-md border border-line bg-ground px-2 text-[13px] focus-within:border-accent">
            <Search className="h-3.5 w-3.5 shrink-0 text-faint" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find a ${noun.toLowerCase()}`} aria-label={`Find a ${noun.toLowerCase()}`} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint" />
          </label>
          <ul role="listbox" aria-label={noun} className="max-h-72 overflow-y-auto">
            {!q && <Option on={!current} onClick={() => pick(null)}>{all}</Option>}
            {shown.map((o) => (
              <Option key={o.value} on={current?.value === o.value} onClick={() => pick(o.value)}>{o.label}</Option>
            ))}
            {!shown.length && <li className="px-2 py-2 text-xs text-muted">No {noun.toLowerCase()} matches.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

function Option({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <li role="option" aria-selected={on}>
      <button type="button" onClick={onClick} className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-ground ${on ? "font-medium text-accent" : ""}`}>
        <span className="min-w-0 flex-1 truncate">{children}</span>
        {on && <Check className="h-3.5 w-3.5 shrink-0" />}
      </button>
    </li>
  );
}
