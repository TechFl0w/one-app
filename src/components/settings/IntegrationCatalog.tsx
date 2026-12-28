"use client";

import { useState, useTransition } from "react";
import { AtSign, Bot, CalendarDays, Check, Code, FileSpreadsheet, Mail, MessageSquare, Plug, type LucideIcon } from "lucide-react";
import { AppIcon } from "@/components/ui/AppIcon";

export interface CatalogItem {
  id: string;
  name: string;
  category: string;
  text: string;
  /** Built and ready: a link to connect it. Otherwise owners can ask for it. */
  href?: string;
  /** The button's words when there's a link ("Connect" by default; "Set up" for guided ones). */
  action?: string;
  requested?: boolean;
  /** The app whose icon shows (defaults to `id`); see APP_MARKS. */
  app?: string;
}

/** Icons for the entries that aren't one branded app. */
const PLAIN: Record<string, LucideIcon> = { sms: MessageSquare, email: Mail, email_domain: AtSign, outlook_calendar: CalendarDays, accounting_csv: FileSpreadsheet, webhooks: Code, ai_apps: Bot };

/** Every integration, by category: connect what's ready, ask for what isn't (so we build it next). */
export function IntegrationCatalog({ items, request }: { items: CatalogItem[]; request: (id: string) => Promise<void> }) {
  const [asked, setAsked] = useState<Set<string>>(new Set(items.filter((i) => i.requested).map((i) => i.id)));
  const [, start] = useTransition();
  const [filter, setFilter] = useState("All");
  const cats = ["All", ...new Set(items.map((i) => i.category))];
  return (
    <div>
      <div className="mb-4 inline-flex flex-wrap rounded-md border border-line bg-rail p-0.5">
        {cats.map((c) => (
          <button key={c} type="button" onClick={() => setFilter(c)} className={`rounded-[4px] px-2.5 py-1 text-xs font-medium ${filter === c ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}>{c}</button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {items.filter((i) => filter === "All" || i.category === filter).map((i) => (
          <div key={i.id} className="card flex flex-col gap-2 p-4">
            <div className="flex items-center gap-2">
              <AppIcon app={i.app ?? i.id} fallback={PLAIN[i.id] ?? Plug} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{i.name}</p>
                <p className="text-xs text-muted">{i.category}</p>
              </div>
            </div>
            <p className="flex-1 text-sm text-muted">{i.text}</p>
            {i.href ? (
              <a href={i.href} className="btn-primary self-start px-3 py-1.5 text-sm">{i.action ?? "Connect"}</a>
            ) : asked.has(i.id) ? (
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-accent"><Check className="h-4 w-4" /> We’ll let you know when it’s ready</p>
            ) : (
              <button type="button" className="btn-ghost self-start px-3 py-1.5 text-sm" onClick={() => { setAsked((s) => new Set(s).add(i.id)); start(() => request(i.id)); }}>
                I want this
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
