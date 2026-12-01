"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CALENDAR_VIEWS, type CalendarView } from "@/engine/calendarView";

const NAMES: Record<CalendarView, string> = { day: "Day", week: "Week", month: "Month" };

/** Day / Week / Month and back, today, forward. Kept in the page address like search and filters. */
export function CalendarNav({ blockId, view, label, prev, next, today, atToday }: { blockId: string; view: CalendarView; label: string; prev: string; next: string; today: string; atToday: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const go = (patch: { view?: CalendarView; date?: string }) => {
    const q = new URLSearchParams(params.toString());
    if (patch.view) q.set(`${blockId}.view`, patch.view);
    if (patch.date) q.set(`${blockId}.date`, patch.date);
    start(() => router.replace(`${pathname}?${q.toString()}`, { scroll: false }));
  };
  const btn = "rounded-md border border-line px-2 py-1 text-xs hover:bg-ground disabled:opacity-50";
  return (
    <div className={`sticky left-0 z-20 flex flex-wrap items-center gap-2 bg-card py-2 ${pending ? "opacity-70" : ""}`}>
      <div className="flex rounded-md border border-line p-0.5" role="tablist" aria-label="Calendar view">
        {CALENDAR_VIEWS.map((v) => (
          <button key={v} type="button" role="tab" aria-selected={v === view} onClick={() => go({ view: v })} className={`rounded-[4px] px-2.5 py-0.5 text-xs font-medium ${v === view ? "bg-accent-tint text-accent" : "text-muted hover:text-ink"}`}>
            {NAMES[v]}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <button type="button" className={btn} onClick={() => go({ date: prev })} aria-label={`Previous ${view}`}><ChevronLeft className="h-3.5 w-3.5" /></button>
        <button type="button" className={btn} onClick={() => go({ date: today })} disabled={atToday}>Today</button>
        <button type="button" className={btn} onClick={() => go({ date: next })} aria-label={`Next ${view}`}><ChevronRight className="h-3.5 w-3.5" /></button>
      </div>
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}
