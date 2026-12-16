import type { Blueprint } from "@/schema/blueprint";

type Data = Record<string, unknown>;
type Load = (tableId: string, id: string) => Promise<Data | null>;

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const time = (v: unknown) => (typeof v === "string" ? Date.parse(v) : NaN);
const first = (v: unknown) => (Array.isArray(v) ? v[0] : v);
const empty = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/**
 * A booking typed in by staff blocks its time like one made online: the end follows from the
 * service's length, the price goes into the amount, and with one person on the team it's theirs.
 * Without an end the slot finder can't see the booking, so the same slot could be sold twice.
 *
 * `before` is the saved booking on an update (null on create). Moving the start keeps the
 * booking's length; picking another service takes that service's length. A value the write
 * gives itself always wins. The amount is only filled on create, so an edit never changes money
 * without the owner saying so.
 */
export async function fillBooking(
  bp: Blueprint,
  tableId: string,
  data: Data,
  load: Load,
  opts: { before?: Data | null; practitioners?: () => Promise<string[]> } = {},
): Promise<Data> {
  const sc = bp.scheduling;
  if (!sc || tableId !== sc.bookings.table) return data;
  const b = sc.bookings;
  const before = opts.before ?? null;
  const out = { ...data };
  const has = (k: string) => k in data;
  const value = (k: string) => (has(k) ? data[k] : before?.[k]);

  const serviceId = first(value(b.service));
  const service = typeof serviceId === "string" ? await load(sc.services.table, serviceId).catch(() => null) : null;
  const minutes = num(service?.[sc.services.duration]);

  // The end.
  if (!has(b.end)) {
    const start = time(value(b.start));
    if (Number.isFinite(start)) {
      const oldStart = time(before?.[b.start]);
      const oldEnd = time(before?.[b.end]);
      let end: number | null = null;
      if (before && has(b.start) && !has(b.service) && Number.isFinite(oldStart) && Number.isFinite(oldEnd) && oldEnd > oldStart) {
        end = start + (oldEnd - oldStart);
      } else if (minutes && minutes > 0 && (!before || has(b.service) || has(b.start) || empty(before[b.end]))) {
        end = start + minutes * 60_000;
      }
      if (end !== null) out[b.end] = new Date(end).toISOString();
    }
  }

  // The amount, on create.
  if (!before && b.amount && empty(data[b.amount]) && sc.services.price) {
    const price = num(service?.[sc.services.price]);
    if (price !== null) out[b.amount] = price;
  }

  // Who: the one person who does this service, or the only person on the team.
  if (empty(value(b.practitioner))) {
    const field = bp.tables.find((t) => t.id === tableId)?.fields.find((f) => f.id === b.practitioner);
    const multiple = !!field && "multiple" in field && !!field.multiple;
    const able = sc.services.practitioners ? service?.[sc.services.practitioners] : undefined;
    let who: string | null = Array.isArray(able) && able.length === 1 && typeof able[0] === "string" ? able[0] : null;
    if (!who && opts.practitioners && !(Array.isArray(able) && able.length > 1)) {
      const all = await opts.practitioners().catch(() => []);
      if (all.length === 1) who = all[0];
    }
    if (who) out[b.practitioner] = multiple ? [who] : who;
  }
  return out;
}

/** The status a booking starts at when staff add it: booked, not waiting for approval. */
export function staffBookingStatus(bp: Blueprint, tableId: string): Data | undefined {
  const sc = bp.scheduling;
  if (!sc || tableId !== sc.bookings.table || !sc.statuses.confirmed) return undefined;
  return { [sc.bookings.status]: sc.statuses.confirmed };
}
