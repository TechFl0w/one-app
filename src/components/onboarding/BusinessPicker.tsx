"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Clock, FlaskConical, Plus, Search, X } from "lucide-react";
import { Logo } from "@/components/brand/Brand";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { ThemeStyle } from "@/theme/ThemeStyle";
import { recentBusinesses } from "@/lib/recentBusinesses";
import { initials, ModuleIcon } from "./kinds";

export interface PickerBusiness {
  id: string;
  name: string;
  kind: string;
  kindLabel: string;
  role?: "owner" | "admin" | "staff";
  test: boolean;
  logo?: string;
}

const ROLE: Record<string, string> = { admin: "Admin", staff: "Staff" };
/** With this many or fewer there's nothing to search or group: every business shows as one list. */
const FEW = 4;

/**
 * "Your businesses": every business this person can open, as cards with their logo (or initials),
 * kind and role. Recently opened ones come first, then A to Z, with test businesses kept apart.
 * Search filters as you type ("/" jumps to it, Enter opens the first match); the kind chips narrow it.
 */
export function BusinessPicker({ businesses }: { businesses: PickerBusiness[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const many = businesses.length > FEW;

  // This browser's recently opened businesses (localStorage, after the first paint).
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this browser's list once, on arrival
  useEffect(() => setRecent(recentBusinesses()), []);

  // "/" jumps to search, as in the app's other lists.
  useEffect(() => {
    if (!many) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || t?.closest("input, textarea, [contenteditable=true]")) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [many]);

  const kinds = useMemo(() => {
    const counts = new Map<string, { label: string; n: number }>();
    for (const b of businesses) counts.set(b.kind, { label: b.kindLabel, n: (counts.get(b.kind)?.n ?? 0) + 1 });
    return [...counts.entries()].sort((a, b) => b[1].n - a[1].n || a[1].label.localeCompare(b[1].label));
  }, [businesses]);

  const q = query.trim().toLowerCase();
  const matches = businesses.filter((b) => (!kind || b.kind === kind) && (!q || b.name.toLowerCase().includes(q) || b.kindLabel.toLowerCase().includes(q)));
  const byName = (a: PickerBusiness, b: PickerBusiness) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
  const filtering = !!q || !!kind;
  const recentOnes = !filtering && many ? recent.map((id) => businesses.find((b) => b.id === id)).filter((b): b is PickerBusiness => !!b).slice(0, 3) : [];
  const shown = new Set(recentOnes.map((b) => b.id));
  const real = matches.filter((b) => !b.test && !shown.has(b.id)).sort(byName);
  const tests = matches.filter((b) => b.test && !shown.has(b.id)).sort(byName);
  const first = [...recentOnes, ...real, ...tests][0];

  return (
    <div className="flex w-full flex-1 flex-col">
      <ThemeStyle />
      <header className="border-b border-line bg-rail/60">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
          <Logo size={24} className="text-[15px] text-ink" />
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-[28px] leading-tight tracking-[-0.02em] sm:text-[32px]">
              Your <span className="font-serif text-[1.12em] font-normal italic">businesses</span>
            </h1>
            <p className="mt-1 text-sm text-muted">
              <span className="num">{businesses.length}</span> {businesses.length === 1 ? "business" : "businesses"}. Pick one to open it.
            </p>
          </div>
          <Link href="/?new=1" className="btn-primary shrink-0">
            <Plus className="h-4 w-4" aria-hidden /> New business
          </Link>
        </div>

        {many && (
          <div className="mt-6 space-y-3">
            <form
              role="search"
              className="relative"
              onSubmit={(e) => {
                e.preventDefault();
                if (first) router.push(`/b/${first.id}`);
              }}
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" aria-hidden />
              <input
                ref={searchRef}
                type="search"
                className="input h-11 pl-9 pr-16 text-[15px]"
                placeholder="Search your businesses"
                aria-label="Search your businesses"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setQuery("")}
                autoComplete="off"
              />
              {query ? (
                <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted hover:bg-ground hover:text-ink" onClick={() => { setQuery(""); searchRef.current?.focus(); }} aria-label="Clear search" data-no-feedback>
                  <X className="h-4 w-4" />
                </button>
              ) : (
                <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-[4px] border border-line bg-ground px-1.5 font-mono text-[11px] text-muted sm:block">/</kbd>
              )}
            </form>
            {kinds.length > 1 && (
              <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Filter by kind of business">
                <KindChip on={!kind} onClick={() => setKind(null)} label="All" n={businesses.length} />
                {kinds.map(([id, { label, n }]) => {
                  return <KindChip key={id} on={kind === id} onClick={() => setKind(kind === id ? null : id)} label={label} n={n} icon={<ModuleIcon id={id} className="h-3.5 w-3.5" />} />;
                })}
              </div>
            )}
          </div>
        )}

        {recentOnes.length > 0 && (
          <Section title="Recently opened" icon={<Clock className="h-3.5 w-3.5" aria-hidden />}>
            {recentOnes.map((b) => <Card key={b.id} b={b} />)}
          </Section>
        )}

        {real.length > 0 && (
          <Section title={filtering ? "Matches" : recentOnes.length ? "All businesses" : undefined} count={recentOnes.length || filtering ? real.length : undefined}>
            {real.map((b) => <Card key={b.id} b={b} />)}
          </Section>
        )}

        {tests.length > 0 && (
          <Section title="Test businesses" icon={<FlaskConical className="h-3.5 w-3.5" aria-hidden />} note="Their emails and texts are captured, never sent." count={tests.length}>
            {tests.map((b) => <Card key={b.id} b={b} />)}
          </Section>
        )}

        {matches.length === 0 && (
          <div className="card mt-8 flex flex-col items-center gap-3 px-6 py-12 text-center">
            <p className="text-sm font-medium">No business matches “{query.trim() || kinds.find(([id]) => id === kind)?.[1].label}”.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className="btn-ghost" onClick={() => { setQuery(""); setKind(null); }} data-no-feedback>Show all</button>
              <Link href="/?new=1" className="btn-ghost"><Plus className="h-4 w-4" aria-hidden /> Set up a new business</Link>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function KindChip({ on, onClick, label, n, icon }: { on: boolean; onClick: () => void; label: string; n: number; icon?: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      data-no-feedback
      className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-[13px] transition-colors ${on ? "border-accent bg-accent-tint text-accent" : "border-line bg-card text-muted hover:border-accent/40 hover:text-ink"}`}
    >
      {icon}
      {label}
      <span className={`num text-[11px] ${on ? "text-accent/80" : "text-faint"}`}>{n}</span>
    </button>
  );
}

function Section({ title, icon, note, count, children }: { title?: string; icon?: React.ReactNode; note?: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      {title && (
        <h2 className="mb-3 flex items-center gap-1.5 text-[13px] font-semibold text-muted">
          {icon}
          {title}
          {count !== undefined && <span className="num font-normal text-faint">{count}</span>}
          {note && <span className="hidden font-normal text-faint sm:inline">· {note}</span>}
        </h2>
      )}
      <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">{children}</ul>
    </section>
  );
}

function Card({ b }: { b: PickerBusiness }) {
  return (
    <li>
      <Link
        href={`/b/${b.id}`}
        className="card group flex h-full items-center gap-3 p-3.5 transition-colors hover:border-accent/50 hover:bg-accent-tint/30 focus-visible:border-accent focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[color-mix(in_srgb,var(--accent)_18%,transparent)]"
      >
        {b.logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed storage link, not a static asset
          <img src={b.logo} alt="" className="h-11 w-11 shrink-0 rounded-md border border-line bg-white object-contain p-1" />
        ) : (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-accent-tint font-display text-[15px] tracking-[-0.01em] text-accent" aria-hidden>
            {initials(b.name)}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words text-[14px] font-semibold leading-5" title={b.name}>{b.name}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
            <ModuleIcon id={b.kind} className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{b.kindLabel}</span>
            {b.role && ROLE[b.role] && <Tag>{ROLE[b.role]}</Tag>}
            {b.test && <Tag>Test</Tag>}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden />
      </Link>
    </li>
  );
}

const Tag = ({ children }: { children: React.ReactNode }) => (
  <span className="shrink-0 rounded-[4px] border border-line bg-ground px-1.5 py-px text-[11px] font-medium leading-4 text-muted">{children}</span>
);
