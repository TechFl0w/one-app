import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { tenantDb } from "@/lib/supabase/tenant";
import { ensureFeed, feedUrl, resetFeed } from "@/server/calendarFeeds";
import { listConnections, removeConnection, syncUpcoming } from "@/server/googleCalendar";
import { googleConfigured } from "@/integrations/googleCalendar";
import { CalendarFeedRow } from "@/components/settings/CalendarFeedRow";
import { CalendarSubscribe } from "@/components/setup/CalendarSubscribe";
import { recordLabel } from "@/engine/blockData";
import { getClaims } from "@/lib/auth";

/**
 * Calendar, on its own page: subscribe to every booking in the calendar you use (one choice), then
 * the extras — Google two-way and a link for each team member. Setup's calendar step links here.
 */
export default async function CalendarIntegrationPage({ params, searchParams }: PageProps<"/b/[businessId]/settings/integrations/calendar">) {
  const { businessId } = await params;
  const sp = await searchParams;
  const googleMsg = typeof sp.google === "string" ? sp.google : undefined;
  const { supabase, blueprint: bp, userId } = await getBusinessContext(businessId);
  const base = `/b/${businessId}`;
  const page = `${base}/settings/integrations/calendar`;
  const { data: me } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId ?? "").maybeSingle();
  const canManage = !!me && ["owner", "admin"].includes(me.role as string);
  const admin = tenantDb(businessId);
  const sc = bp.scheduling;

  // Calendar links show every booking with client names: owners and admins only.
  const people = sc && canManage ? (await admin.from("records").select("id, data").eq("business_id", businessId).eq("table_id", sc.practitioners.table).limit(50)).data ?? [] : [];
  const pTable = sc ? bp.tables.find((t) => t.id === sc.practitioners.table) : undefined;
  const everyone = sc && canManage ? await ensureFeed(admin, businessId, null).then(feedUrl).catch(() => null) : null;
  const personal = sc && canManage
    ? await Promise.all(people.map((p) => ensureFeed(admin, businessId, p.id as string).then((t) => ({ id: p.id as string, name: pTable ? recordLabel(pTable, { id: p.id, data: p.data } as never) : "Staff", url: feedUrl(t) })))).catch(() => [])
    : [];
  const google = googleConfigured();
  const googleConns = google && sc ? await listConnections(admin, businessId) : [];
  const googleFor = (personId: string | null) => googleConns.find((c) => c.personId === personId);
  const connectHref = (personId: string | null) => `/api/integrations/google/start?business=${businessId}${personId ? `&person=${personId}` : ""}`;

  async function requireManager() {
    const { supabase: db } = await getBusinessContext(businessId);
    const { data: claims } = await getClaims();
    const { data: m } = await db.from("memberships").select("role").eq("business_id", businessId).eq("user_id", (claims?.claims.sub as string) ?? "").maybeSingle();
    return !!m && ["owner", "admin"].includes(m.role);
  }

  async function syncGoogleNow() {
    "use server";
    if (!(await requireManager())) return;
    const { blueprint: current } = await getBusinessContext(businessId);
    const r = await syncUpcoming(tenantDb(businessId), current, businessId);
    const msg = r.errors.length ? `sync_error:${r.errors[0]}` : `synced:${r.bookings}`;
    redirect(`${page}?google=${encodeURIComponent(msg)}`);
  }

  async function disconnectGoogle(personId: string | null) {
    "use server";
    if (!(await requireManager())) return;
    await removeConnection(tenantDb(businessId), businessId, personId);
    revalidatePath(page);
  }

  async function reset(personId: string | null) {
    "use server";
    if (!(await requireManager())) return;
    await resetFeed(tenantDb(businessId), businessId, personId);
    revalidatePath(page);
  }

  return (
    <div className="mx-auto max-w-2xl">
      <Link href={`${base}/settings/integrations`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Integrations
      </Link>
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Calendar</h1>
      <p className="mb-5 mt-1 text-sm text-muted">See your bookings in the calendar you already use, next to your own appointments.</p>

      {!sc ? (
        <div className="card p-4 text-sm text-muted">Your app doesn’t take bookings yet, so there’s nothing to put in a calendar.</div>
      ) : !canManage ? (
        <div className="card p-4 text-sm text-muted">Calendar links show every booking with client names, so only owners and admins can set them up.</div>
      ) : (
        <div className="space-y-4">
          {everyone && (
            <section className="card p-4">
              <h2 className="mb-3 text-[15px] font-semibold">Every booking in your calendar</h2>
              <CalendarSubscribe url={everyone} name={bp.business.name} googleTwoWay={false} />
              <form action={reset.bind(null, null)} className="mt-3 text-xs text-muted">
                Shared the link by mistake? <button className="font-medium text-accent hover:underline">Make a new link</button> (the old one stops working).
              </form>
            </section>
          )}

          {google && (
            <section className="card p-4">
              <h2 className="text-[15px] font-semibold">Google Calendar, both ways</h2>
              <p className="mb-3 mt-0.5 text-[13px] text-muted">Bookings go into Google Calendar, and anything already in someone’s Google Calendar blocks those times on your booking page.</p>
              {googleMsg === "connected" && <p className="mb-3 rounded-md bg-accent-tint px-3 py-2 text-[13px] text-accent">Connected. New and changed bookings will show up in Google Calendar within a few minutes.</p>}
              {googleMsg?.startsWith("synced:") && <p className="mb-3 rounded-md bg-accent-tint px-3 py-2 text-[13px] text-accent">Done: {googleMsg.slice(7)} upcoming {googleMsg.slice(7) === "1" ? "booking is" : "bookings are"} in Google Calendar now.</p>}
              {googleMsg?.startsWith("sync_error:") && <p className="mb-3 rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800">Google said: {googleMsg.slice(11)}</p>}
              {googleMsg && googleMsg !== "connected" && !googleMsg.startsWith("synced:") && !googleMsg.startsWith("sync_error:") && <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900">{googleMsg === "cancelled" ? "Google wasn’t connected. You can try again any time." : googleMsg === "not_allowed" ? "Only owners and admins can connect calendars." : "Google couldn’t be connected. Try again, and tick the calendar boxes on Google’s screen."}</p>}
              <ul className="divide-y divide-line-soft">
                {[{ id: null as string | null, name: "Business calendar (every booking)" }, ...personal.map((f) => ({ id: f.id as string | null, name: f.name }))].map((p) => {
                  const c = googleFor(p.id);
                  return (
                    <li key={p.id ?? "biz"} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{p.name}</span>
                        {c && <span className={`block text-xs ${c.ok && !c.syncError ? "text-muted" : "text-red-700"}`}>{!c.ok ? c.error ?? "Needs connecting again" : c.syncError ? `Last try failed: ${c.syncError}` : `Connected${c.email ? ` as ${c.email}` : ""}${c.syncedAt ? ` · last synced ${new Date(c.syncedAt).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: bp.business.timezone })}` : " · nothing synced yet"}`}</span>}
                      </span>
                      {!c || !c.ok ? (
                        <a className="btn-primary px-3 py-1.5 text-xs" href={connectHref(p.id)}>{c ? "Connect again" : "Connect Google"}</a>
                      ) : (
                        <form action={disconnectGoogle.bind(null, p.id)}><button className="btn-ghost px-3 py-1.5 text-xs">Disconnect</button></form>
                      )}
                    </li>
                  );
                })}
              </ul>
              {googleConns.some((c) => c.ok) && (
                <form action={syncGoogleNow} className="mt-3">
                  <button className="btn-ghost px-3 py-1.5 text-xs">Sync now</button>
                  <span className="ml-2 text-xs text-muted">Puts every upcoming booking in Google right away. Later changes go by themselves within minutes.</span>
                </form>
              )}
            </section>
          )}

          {personal.length > 0 && (
            <section className="card p-4">
              <h2 className="text-[15px] font-semibold">A calendar for each person</h2>
              <p className="mb-1 mt-0.5 text-[13px] text-muted">Each link shows only that person’s bookings. Send it to them, or open it on their phone.</p>
              <ul className="divide-y divide-line-soft">
                {personal.map((f) => <CalendarFeedRow key={f.id} name={f.name} url={f.url} reset={reset.bind(null, f.id)} />)}
              </ul>
            </section>
          )}

          <p className="text-xs text-muted">Keep these links private: anyone with one can see those bookings. “New link” stops the old one.</p>
        </div>
      )}
    </div>
  );
}
