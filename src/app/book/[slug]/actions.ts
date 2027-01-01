"use server";

import { availableSlots, bookSlot, catalog, daysWithSlots } from "@/booking/service";
import { memoryBackend } from "@/agent/memoryBackend";
import { demoBlueprint, demoRecords } from "@/demo/salon";
import { RecordError } from "@/engine/records";
import { ReadOnlyError } from "@/billing/entitlements";
import { publicBooking } from "@/server/bookingPage";
import { headers } from "next/headers";
import { tenantDb } from "@/lib/supabase/tenant";
import { LIMITS, publicAllowed } from "@/server/rateLimit";
import { HUMAN_CHECK_FAILED, humanCheck } from "@/server/humanCheck";
import { createCheckout, getAccount, stripeConfigured } from "@/server/payments";
import { depositAmount, MIN_CHECKOUT_MINUTES } from "@/payments/core";
import type { Blueprint } from "@/schema/blueprint";
import { ensureBookingLink } from "@/server/bookingLinks";
import { recordReminderConsent } from "@/server/staffTexts";
import { googleBusy } from "@/server/googleCalendar";
import { FILES_BUCKET, filePathFor, maxBytesFor, sizeLabel } from "@/lib/files";

/** Currency of the services' price field (money fields carry one), else CAD. */
function currencyOf(bp: Blueprint): string {
  const sc = bp.scheduling!;
  const f = sc.services.price ? bp.tables.find((t) => t.id === sc.services.table)?.fields.find((x) => x.id === sc.services.price) : undefined;
  return (f?.type === "money" && f.currency) || bp.business.currency || process.env.DEFAULT_CURRENCY || "CAD";
}

/** Public booking actions. "demo" is the sample salon in memory (nothing is saved). */

async function resolve(slug: string) {
  if (slug === "demo") return { blueprint: demoBlueprint, backend: memoryBackend({ blueprint: demoBlueprint, records: demoRecords() }).backend, demo: true };
  const r = await publicBooking(slug);
  return r ? { ...r, demo: false } : null;
}

const fail = (e: unknown) => ({
  error: e instanceof ReadOnlyError ? "Online booking is paused right now. Please contact the business directly." : e instanceof RecordError ? e.message : "Something went wrong. Please try again.",
});

export async function loadCatalog(slug: string) {
  const r = await resolve(slug);
  return r ? catalog(r.blueprint, r.backend) : null;
}

export async function loadDays(slug: string, serviceId: string, practitionerId: string | null) {
  try {
    const r = await resolve(slug);
    if (!r) return fail(new RecordError("not_found", "Not found"));
    return { days: await daysWithSlots(r.blueprint, r.backend, { serviceId, practitionerId: practitionerId ?? undefined, days: 14 }) };
  } catch (e) {
    return fail(e);
  }
}

/** Every free time for a service over the next `days` days (one call powers the whole calendar). */
export async function loadAvailability(slug: string, serviceId: string, practitionerId: string | null, days = 35, kind?: string | null) {
  try {
    const r = await resolve(slug);
    if (!r) return fail(new RecordError("not_found", "Not found"));
    const slots = await availableSlots(r.blueprint, r.backend, { serviceId, practitionerId: practitionerId ?? undefined, kind: kind ?? undefined, days: Math.min(Math.max(days, 1), 60), ...("page" in r ? { externalBusy: googleBusy(tenantDb(r.page.businessId, "public"), r.page.businessId) } : {}) });
    return { slots: slots.map((s) => ({ start: s.start, end: s.end, practitionerId: s.practitionerId })) };
  } catch (e) {
    return fail(e);
  }
}

export async function loadSlots(slug: string, serviceId: string, practitionerId: string | null, date: string) {
  try {
    const r = await resolve(slug);
    if (!r || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(new RecordError("not_found", "Not found"));
    const [y, m, d] = date.split("-").map(Number);
    const slots = await availableSlots(r.blueprint, r.backend, { serviceId, practitionerId: practitionerId ?? undefined, from: { year: y, month: m, day: d }, days: 1 });
    return { slots };
  } catch (e) {
    return fail(e);
  }
}

export async function submitBooking(
  slug: string,
  req: {
    serviceId: string;
    practitionerId: string | null;
    start: string;
    name: string;
    email: string;
    phone: string;
    website?: string;
    /** Cloudflare Turnstile token (src/server/humanCheck.ts). */
    human?: string;
    kind?: string | null;
    forName?: string;
    forValues?: Record<string, string | boolean | { path: string; name: string }>;
    clientValues?: Record<string, string | boolean | { path: string; name: string }>;
    optIn?: boolean;
    /** Ticked "Text me reminders about my appointments". */
    textReminders?: boolean;
  },
) {
  if (req.website) return { error: "Something went wrong. Please try again." }; // honeypot: bots fill hidden fields
  try {
    const r = await resolve(slug);
    if (!r) return fail(new RecordError("not_found", "Not found"));
    if ("page" in r && (await humanCheck(req.human, "booking")) !== "ok") return { error: HUMAN_CHECK_FAILED };
    if ("page" in r && !(await publicAllowed(r.page.businessId, "booking", LIMITS.bookingPerVisitor, LIMITS.bookingPerBusiness))) {
      return { error: "Too many bookings from here just now. Please wait a few minutes and try again." };
    }
    const sc = r.blueprint.scheduling!;
    const services = await catalog(r.blueprint, r.backend);
    const service = services.services.find((s) => s.id === req.serviceId);
    // Deposit: only for real businesses with Stripe ready and a deposit rule that yields an amount.
    const price = (req.kind ? service?.variants?.[req.kind]?.price : undefined) ?? service?.price ?? null;
    const deposit = !r.demo && sc.deposit && service ? depositAmount(price, sc.deposit) : null;
    const account = deposit && "page" in r ? await getAccount(tenantDb(r.page.businessId, "public"), r.page.businessId) : null;
    const takeDeposit = !!(deposit && account?.chargesEnabled && stripeConfigured());
    const holdMinutes = Math.max(sc.rules.holdMin, MIN_CHECKOUT_MINUTES) + 1;
    const now = new Date();

    const booked = await bookSlot(
      r.blueprint,
      r.backend,
      {
        serviceId: req.serviceId,
        practitionerId: req.practitionerId ?? undefined,
        start: req.start,
        client: { name: req.name.slice(0, 100), email: req.email.trim() || undefined, phone: req.phone.trim() || undefined },
        kind: req.kind ?? undefined,
        ...(req.forName !== undefined ? { for: { name: req.forName.slice(0, 100), values: req.forValues } } : {}),
        clientValues: req.clientValues,
        filesIn: "page" in r ? r.page.businessId : undefined,
        optIn: req.optIn === true,
      },
      now,
      { ...(takeDeposit ? { holdUntil: new Date(now.getTime() + holdMinutes * 60_000) } : {}), ...("page" in r ? { externalBusy: googleBusy(tenantDb(r.page.businessId, "public"), r.page.businessId) } : {}) },
    );
    let checkoutUrl: string | undefined;
    if (takeDeposit && "page" in r && booked.state === "held") {
      const origin = (await headers()).get("origin") ?? process.env.NEXT_PUBLIC_APP_URL ?? "";
      const checkout = await createCheckout(tenantDb(r.page.businessId, "public"), {
        businessId: r.page.businessId,
        tableId: sc.bookings.table,
        recordId: booked.bookingId,
        kind: "deposit",
        amount: deposit!,
        currency: currencyOf(r.blueprint),
        description: `Deposit: ${service!.name} — ${r.blueprint.business.name}`,
        successUrl: `${origin}/book/${slug}?paid=1`,
        cancelUrl: `${origin}/book/${slug}?cancelled=1`,
        expiresAt: new Date(now.getTime() + holdMinutes * 60_000),
        customerEmail: req.email.trim() || undefined,
      });
      checkoutUrl = checkout.url;
    }
    if (req.textReminders === true && req.phone.trim() && "page" in r && !r.demo) await recordReminderConsent(r.page.businessId, req.phone);
    const manage = !r.demo && "page" in r ? `/book/${slug}/b/${await ensureBookingLink(tenantDb(r.page.businessId, "public"), r.page.businessId, booked.bookingId)}` : undefined;
    return { ok: true as const, start: booked.slot.start, end: booked.slot.end, practitionerId: booked.slot.practitionerId, confirmed: booked.state === "confirmed", demo: r.demo, checkoutUrl, manage, price: booked.price };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Where a client uploads a document the booking needs (a vaccination record, a signed waiver):
 * only for a file requirement of this business, within size limits. The file is linked when the
 * booking is made.
 */
export async function requirementUploadTarget(slug: string, fieldId: string, name: string, size: number, mime?: string) {
  try {
    if (slug === "demo") return fail(new RecordError("invalid", "The demo salon doesn’t take files."));
    const r = await resolve(slug);
    if (!r || !("page" in r)) return fail(new RecordError("not_found", "Not found"));
    const sc = r.blueprint.scheduling!;
    const req = (sc.requirements ?? []).find((x) => x.field === fieldId);
    const table = req?.on === "for" ? sc.for?.table : req ? sc.clients.table : undefined;
    const f = table ? r.blueprint.tables.find((t) => t.id === table)?.fields.find((x) => x.id === fieldId) : undefined;
    if (!req || !table || f?.type !== "file") return fail(new RecordError("invalid", "That can’t be uploaded here."));
    if (!(await publicAllowed(r.page.businessId, "upload", LIMITS.uploadPerVisitor))) return fail(new RecordError("invalid", "Too many uploads just now. Please wait a few minutes."));
    const limit = Math.min(maxBytesFor(mime), 15 * 1024 * 1024);
    if (!(size > 0) || size > limit) return fail(new RecordError("invalid", `Files can be up to ${sizeLabel(limit)}.`));
    const path = filePathFor(r.page.businessId, table, String(name ?? "document").slice(0, 120));
    const { data, error } = await tenantDb(r.page.businessId, "public").storage.from(FILES_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return fail(new Error("upload"));
    return { path, url: data.signedUrl, name: String(name ?? "document").slice(0, 120) };
  } catch (e) {
    return fail(e);
  }
}
