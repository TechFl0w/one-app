import type { Block } from "@/schema/blueprint";
import { addDays, isoDate, startOfWeek, type LocalDate } from "./dates";

/**
 * Which stretch of time a calendar block shows: a day, a week (Monday first) or a month (the
 * Monday-to-Sunday weeks that cover it). The owner switches view and moves back and forth; both
 * live in the page address (`<block>.view`, `<block>.date`) so the server loads just that stretch.
 */
export const CALENDAR_VIEWS = ["day", "week", "month"] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export const parseLocalDate = (s: string | undefined): LocalDate | null => {
  const m = s ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
  if (!m) return null;
  const d = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  return isoDate(addDays(d, 0)) === s ? d : null;
};

/** The view and the day it's anchored on: the address, else the block's own view, else today. */
export function calendarState(block: Block, params: Params | undefined, today: LocalDate): { view: CalendarView; anchor: LocalDate } {
  const asked = one(params?.[`${block.id}.view`]);
  const own = block.options?.view;
  const view = (CALENDAR_VIEWS as readonly string[]).includes(asked ?? "") ? (asked as CalendarView) : (CALENDAR_VIEWS as readonly string[]).includes(String(own)) ? (own as CalendarView) : "week";
  return { view, anchor: parseLocalDate(one(params?.[`${block.id}.date`])) ?? today };
}

/** The days shown: [start, start + days). */
export function calendarPeriod(view: CalendarView, anchor: LocalDate): { start: LocalDate; days: number } {
  if (view === "day") return { start: anchor, days: 1 };
  if (view === "week") return { start: startOfWeek(anchor), days: 7 };
  const first = { ...anchor, day: 1 };
  const start = startOfWeek(first);
  const nextMonth = addDays({ ...first, day: 28 }, 4); // somewhere in the next month
  const last = addDays({ ...nextMonth, day: 1 }, -1);
  const end = addDays(startOfWeek(last), 7);
  return { start, days: daysFrom(start, end) };
}

/** The anchor one step back or forward. */
export function stepAnchor(view: CalendarView, anchor: LocalDate, dir: -1 | 1): LocalDate {
  if (view === "day") return addDays(anchor, dir);
  if (view === "week") return addDays(anchor, 7 * dir);
  const m = anchor.month - 1 + dir;
  return { year: anchor.year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 + 1, day: 1 };
}

export const daysFrom = (a: LocalDate, b: LocalDate) => Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000);
