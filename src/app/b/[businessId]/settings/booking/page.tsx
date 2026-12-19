import { getBusinessContext } from "@/server/context";
import { bookingPageUrl, ensureBookingPage, updateBookingPage } from "@/server/bookingPage";
import { ShareBookingLink } from "@/components/booking/ShareBookingLink";
import { revalidatePath } from "next/cache";
import { BookingLinksForm } from "@/components/settings/BookingLinksForm";
import { saveBookingLinks } from "@/app/b/[businessId]/settings-actions";
import { catalog as loadCatalog } from "@/booking/service";
import { supabaseOwnerBackend } from "@/server/ownerBackend";
import { keepStaffOut } from "@/server/settingsAccess";

/** Owner settings for the public booking page: the link, on/off, a short intro; or booking on another site (Jane App…). */
export default async function BookingSettingsPage({ params }: PageProps<"/b/[businessId]/settings/booking">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const { supabase, blueprint } = await getBusinessContext(businessId);
  // Only owners and admins get the booking page back (the website's Book buttons need it too, even without bookings here).
  const page = await ensureBookingPage(supabase, businessId, blueprint.business.name).catch(() => null);
  // Services and team members, for their own booking links.
  const cat = page && blueprint.scheduling ? await loadCatalog(blueprint, supabaseOwnerBackend(supabase, businessId)).catch(() => null) : null;
  const links = blueprint.business.bookingUrls ?? {};
  const linksForm = page && (
    <BookingLinksForm
      bookingUrl={blueprint.business.bookingUrl}
      services={(cat?.services ?? []).map((x) => ({ id: x.id, name: x.name, ...(links[x.id] ? { url: links[x.id] } : {}) }))}
      team={(cat?.practitioners ?? []).map((x) => ({ id: x.id, name: x.name, ...(links[x.id] ? { url: links[x.id] } : {}) }))}
      save={saveBookingLinks.bind(null, businessId)}
    />
  );

  async function save(form: FormData) {
    "use server";
    const { createClient } = await import("@/lib/supabase/server");
    const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
    const db = await createClient();
    const intro = String(form.get("intro") ?? "").trim().slice(0, 500);
    await updateBookingPage(db, businessId, { enabled: form.get("enabled") === "on", intro: intro || null });
    // The review link is part of the setup (used by review-request messages).
    const reviewUrl = String(form.get("review_url") ?? "").trim();
    const bp = await getCurrentBlueprint(db, businessId);
    if (/^https:\/\/\S+$/.test(reviewUrl) && reviewUrl !== bp.business.reviewUrl) {
      await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: "Set review link", ops: [{ op: "updateBusiness", business: { reviewUrl } }] });
    }
    revalidatePath(`/b/${businessId}`, "layout");
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-5 text-[22px] font-semibold tracking-[-0.02em]">Online booking</h1>
      {!page ? (
        <div className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">Only owners and admins can change the booking page.</div>
      ) : !blueprint.scheduling ? (
        <div className="space-y-5">
          {linksForm}
          <div className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">This business isn’t set up for bookings here yet. Ask the assistant to add bookings, or start from the salon template.</div>
        </div>
      ) : (
        <div className="space-y-5">
        <form action={save} className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Booking page</h2>
          <div className="space-y-4 p-5">
          <div>
            <p className="label">Your booking link</p>
            <ShareBookingLink url={bookingPageUrl(page.slug)} />
            <p className="mt-1.5 text-xs text-muted">Share it on Instagram, Google or WhatsApp. Customers pick a service, a time and leave their details.</p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="enabled" defaultChecked={page.enabled} className="h-4 w-4 accent-[var(--accent)]" />
            Accept online bookings
          </label>
          <div>
            <label className="label" htmlFor="intro">Short intro</label>
            <textarea id="intro" name="intro" className="input" rows={3} maxLength={500} defaultValue={page.intro ?? ""} placeholder="e.g. Please arrive 5 minutes early." />
          </div>
          <div>
            <label className="label" htmlFor="review_url">Review link</label>
            <input id="review_url" name="review_url" type="url" pattern="https://.*" className="input" defaultValue={blueprint.business.reviewUrl ?? ""} placeholder="https://g.page/r/…/review" />
            <p className="mt-1.5 text-xs text-muted">Review requests send happy clients here (for example your Google review link). Reminders and follow-ups are on the Automations page.</p>
          </div>
          <p className="rounded-md border border-line-soft bg-ground px-3 py-2 text-xs text-muted">
            New bookings start as {blueprint.scheduling.rules.autoConfirm ? "confirmed" : "requests you approve"}; slots every {blueprint.scheduling.rules.slotStepMin} min, at least{" "}
            {Math.round(blueprint.scheduling.rules.minNoticeMin / 60)} h ahead, up to {blueprint.scheduling.rules.horizonDays} days out. Ask the assistant to change these.
          </p>
          </div>
          <div className="flex justify-end border-t border-line px-4 py-3">
            <button className="btn-primary">Save</button>
          </div>
        </form>
        {linksForm}
        </div>
      )}
    </div>
  );
}
