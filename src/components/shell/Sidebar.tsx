"use client";

import { SearchButton } from "./GlobalSearch";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronsUpDown, Eye, EyeOff, LayoutGrid, Menu, Plus, Search, X } from "lucide-react";
import { initials } from "@/components/onboarding/kinds";
import { rememberBusiness } from "@/lib/recentBusinesses";
import { menuPages } from "@/engine/layout";
import { listPageFor } from "@/engine/recordPage";
import { menuOrder, movePageOp } from "@/engine/editing";
import { useEdit } from "@/components/edit/EditProvider";
import { AddPageDialog } from "@/components/edit/AddDialogs";
import { PageIcon } from "./Icon";
import type { MenuCount } from "@/engine/menuCounts";
import { TONE, toneOf } from "@/components/blocks/tone";
import { ThemeToggle } from "./ThemeToggle";
import { BrandMark, Logo } from "@/components/brand/Brand";

export interface SidebarProps {
  basePath: string;
  businesses?: { id: string; name: string }[];
  /** Shown at the foot of the menu, just above the last row (the "Finish setup" row). */
  setup?: React.ReactNode;
  footer?: React.ReactNode;
  /** The last row's link (Settings), beside the light/dark switch. */
  bottom?: React.ReactNode;
  counts?: Record<string, MenuCount>;
}

/** "4", "1 late": filled in the page's tone (accent by default). */
function CountPill({ count, active }: { count?: MenuCount; active: boolean }) {
  if (!count?.value) return null;
  const t = TONE[toneOf(count.tone, "neutral")];
  const filled = !count.tone || count.tone === "accent";
  return (
    <span
      className="num ml-auto shrink-0 rounded px-1.5 text-[11px] font-medium leading-[18px]"
      style={filled ? { background: "var(--accent)", color: "var(--on-accent)" } : active ? { background: "var(--card)", color: t.color } : { background: t.tint, color: t.color }}
    >
      {count.value}
      {count.label ? ` ${count.label}` : ""}
    </span>
  );
}

/** Sidebar (a quiet rail) with the business's pages; collapses into a drawer on phones. In Edit mode
 * every page (hidden ones too) can be renamed, reordered, hidden and added. */
export function Sidebar({ basePath, businesses = [], setup, footer, bottom, counts = {} }: SidebarProps) {
  const { blueprint, editing, push } = useEdit();
  const pathname = usePathname();
  // The phone menu belongs to the page it was opened on, so it closes once a link in it opens another.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (v: boolean) => setOpenOn(v ? pathname : null);
  const [switching, setSwitching] = useState(false);
  const [find, setFind] = useState("");
  const [addingPage, setAddingPage] = useState(false);
  const businessName = blueprint.business.name;
  // Record pages (a car's page, a job's page) open from their records, not from the menu.
  // Pages that wait for more records (a Team page in a one-person business) stay out of the menu, except in Edit mode.
  const inMenu = (p: { id: string }) => !counts[p.id]?.hide;
  const pages = (editing ? menuOrder(blueprint) : menuPages(blueprint).filter(inMenu)).filter((p) => !p.recordOf);
  // Only page routes highlight a menu item (Automations / Activity are not pages).
  // On a record's page (a quote), the page that lists those records (Quotes) is highlighted.
  const recordTable = pathname.match(/\/r\/(tbl_[a-z0-9_]+)\//)?.[1];
  const activeId = pathname.match(/\/p\/([^/]+)/)?.[1] ?? (recordTable ? listPageFor(blueprint, recordTable)?.id : undefined);
  // The theme can move the menu to a top bar, or hide it behind a menu button.
  const menu = blueprint.theme?.menu ?? "side";
  // In a real app (not the demo) the business name opens: other businesses, and a new one.
  const canSwitch = basePath.startsWith("/b/");
  const currentId = canSwitch ? basePath.split("/")[2] : undefined;
  // This browser's recently opened businesses lead the "Your businesses" screen.
  useEffect(() => {
    if (currentId) rememberBusiness(currentId);
  }, [currentId]);
  const others = businesses
    .filter((b) => !find.trim() || b.name.toLowerCase().includes(find.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));

  const nav = (
    <>
      {/* The app wears Tailor Waves' own look: its logo heads the menu and the open page is sewn in. */}
      <Logo size={22} className="mb-3 px-1.5 pt-0.5 text-[15px] text-ink" />
      <div className="relative mb-4">
        <button
          type="button"
          className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left hover:bg-ink/[0.04] disabled:hover:bg-transparent"
          onClick={() => setSwitching((s) => !s)}
          disabled={!canSwitch}
          aria-expanded={switching}
          data-no-feedback
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent text-[11px] font-semibold text-on-accent">
            {initials(businessName)}
          </span>
          <span className="min-w-0 flex-1 truncate font-semibold">{businessName}</span>
          {canSwitch && <ChevronsUpDown className="h-4 w-4 text-muted" aria-hidden />}
        </button>
        {switching && (
          <div className="card absolute inset-x-0 top-full z-20 mt-1 overflow-hidden shadow-pop">
            {businesses.length > 6 && (
              <div className="relative border-b border-line-soft">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" aria-hidden />
                <input
                  className="w-full bg-transparent py-2 pl-8 pr-2.5 text-sm outline-none placeholder:text-faint"
                  placeholder="Find a business"
                  aria-label="Find a business"
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && (find ? setFind("") : setSwitching(false))}
                  autoFocus
                />
              </div>
            )}
            <ul className="max-h-72 overflow-y-auto p-1.5">
              {others.map((b) => (
                <li key={b.id}>
                  <Link href={`/b/${b.id}`} className={`flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-ground ${b.id === currentId ? "font-medium" : ""}`} aria-current={b.id === currentId ? "page" : undefined}>
                    <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] text-[10px] font-semibold ${b.id === currentId ? "bg-accent text-on-accent" : "bg-accent-tint text-accent"}`} aria-hidden>
                      {initials(b.name)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{b.name}</span>
                    {b.id === currentId && <Check className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />}
                  </Link>
                </li>
              ))}
              {others.length === 0 && <li className="px-2.5 py-2 text-sm text-muted">No business matches.</li>}
            </ul>
            <div className="border-t border-line-soft p-1.5">
              {businesses.length > 1 && (
                <Link href="/" className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-muted hover:bg-ground hover:text-ink">
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden /> All businesses
                </Link>
              )}
              <Link href="/?new=1" className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm font-medium text-accent hover:bg-ground">
                <Plus className="h-3.5 w-3.5" aria-hidden /> New business
              </Link>
            </div>
          </div>
        )}
      </div>
      {!editing && <SearchButton onClick={() => setOpen(false)} />}
      <nav className="flex-1 space-y-px" aria-label="Pages">
        {editing &&
          pages.map((p, i) => (
            <div key={p.id} className={`group flex items-center gap-1 rounded-md px-1 py-0.5 ${p.hidden ? "opacity-50" : ""} ${p.id === activeId ? "bg-accent-tint" : ""}`}>
              {/* Jump to another page while editing; the unsaved draft stays. */}
              <Link href={`${basePath}/p/${p.id}`} aria-label={`Open ${p.label}`} title={`Open ${p.label}`} className="rounded-md p-1 text-muted hover:bg-card hover:text-accent">
                <PageIcon name={p.icon} className="h-[18px] w-[18px] shrink-0" />
              </Link>
              <input
                key={`${p.id}:${p.label}`}
                aria-label={`Rename ${p.label}`}
                className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-sm outline-none hover:border-line focus:border-accent focus:bg-card"
                defaultValue={p.label}
                maxLength={80}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== p.label) push({ op: "rename", target: { kind: "page", pageId: p.id }, label: v });
                  else e.target.value = p.label;
                }}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
              <button type="button" className="rounded-md p-1 text-muted hover:bg-card hover:text-ink disabled:opacity-30" disabled={i === 0} onClick={() => { const op = movePageOp(blueprint, p.id, -1); if (op) push(op); }} aria-label={`Move ${p.label} up`}>
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button type="button" className="rounded-md p-1 text-muted hover:bg-card hover:text-ink disabled:opacity-30" disabled={i === pages.length - 1} onClick={() => { const op = movePageOp(blueprint, p.id, 1); if (op) push(op); }} aria-label={`Move ${p.label} down`}>
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button type="button" className="rounded-md p-1 text-muted hover:bg-card hover:text-ink" onClick={() => push({ op: "setPageHidden", pageId: p.id, hidden: !p.hidden })} aria-label={p.hidden ? `Show ${p.label}` : `Hide ${p.label}`}>
                {p.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          ))}
        {editing && (
          <button type="button" className="mt-2 flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm font-medium text-accent hover:bg-accent-tint" onClick={() => setAddingPage(true)}>
            <Plus className="h-4 w-4" /> Add page
          </button>
        )}
        {!editing && pages.map((p) => {
          const active = p.id === activeId;
          return (
            <Link
              key={p.id}
              href={`${basePath}/p/${p.id}`}
              onClick={() => setOpen(false)}
              aria-current={active ? "page" : undefined}
              className={`group relative flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-[color-mix(in_srgb,var(--sand)_45%,var(--card))] text-ink"
                  : "text-muted hover:bg-ink/[0.04] hover:text-ink"
              }`}
            >
              <PageIcon name={p.icon} className={`h-4 w-4 shrink-0 ${active ? "text-accent" : ""}`} />
              <span className="truncate">{p.label}</span>
              <CountPill count={counts[p.id]} active={active} />
              {/* The open page, sewn in: a coral running stitch along its foot. */}
              {active && <span aria-hidden className="tw-stitch-x pointer-events-none absolute inset-x-2.5 bottom-[3px] h-[1.5px] rounded-full" />}
            </Link>
          );
        })}
      </nav>
      <div className="mt-3 border-t border-line pt-3">
        {footer}
        {bottom ? (
          <div className="sticky -bottom-3 -mx-3 mt-2 border-t border-line bg-rail px-3 pt-2 pb-3">
            {!editing && setup}
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">{bottom}</div>
              <ThemeToggle />
            </div>
          </div>
        ) : (
          <>
          {!editing && setup && <div className="mt-2">{setup}</div>}
          <div className={`flex items-center justify-between gap-2 px-1 text-xs text-faint ${footer ? "mt-3" : ""}`}>
            <span>Appearance</span>
            <ThemeToggle />
          </div>
          </>
        )}
      </div>
    </>
  );

  return (
    <>
      {/* Phone top bar (and the only bar for the "minimal" menu) */}
      <header className={`sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-card px-4 py-3 ${menu === "minimal" ? "" : "md:hidden"}`}>
        <button type="button" className="-ml-1 rounded-md p-1.5 hover:bg-ground" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <BrandMark size={24} />
        <span className="truncate font-semibold">{businessName}</span>
      </header>
      {/* Desktop top bar for the "top" menu: pages inline, everything else behind More. */}
      {menu === "top" && (
        <header className="sticky top-0 z-30 hidden items-center gap-2 border-b border-line bg-card px-6 py-3 md:flex">
          <span className="mr-4 flex items-center gap-2 font-semibold">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-xs font-semibold text-on-accent">{businessName.slice(0, 1).toUpperCase()}</span>
            <span className="max-w-48 truncate">{businessName}</span>
          </span>
          <nav className="flex min-w-0 flex-1 gap-1 overflow-x-auto" aria-label="Pages">
            {menuPages(blueprint).filter(inMenu).map((p) => (
              <Link
                key={p.id}
                href={`${basePath}/p/${p.id}`}
                aria-current={p.id === activeId ? "page" : undefined}
                className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium ${p.id === activeId ? "bg-accent-tint text-accent" : "text-muted hover:bg-ground hover:text-ink"}`}
              >
                <PageIcon name={p.icon} className="h-4 w-4" />
                {p.label}
              </Link>
            ))}
          </nav>
          <button type="button" className="btn-ghost px-4 py-1.5" onClick={() => setOpen(true)}>
            <Menu className="h-4 w-4" /> More
          </button>
        </header>
      )}
      {open && (
        <div className={`fixed inset-0 z-40 ${menu === "side" ? "md:hidden" : ""}`}>
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col overflow-y-auto bg-rail p-3 shadow-pop">
            <button
              type="button"
              className="absolute right-3 top-3 rounded-md p-1.5 hover:bg-ground"
              onClick={() => setOpen(false)}
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
            {nav}
          </aside>
        </div>
      )}
      <AddPageDialog open={addingPage} onClose={() => setAddingPage(false)} basePath={basePath} />
      {/* Desktop sidebar */}
      {menu === "side" && <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col overflow-y-auto border-r border-line bg-rail p-3 md:flex">{nav}</aside>}
    </>
  );
}
