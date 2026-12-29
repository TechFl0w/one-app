import Link from "next/link";
import { ownersOnlyPage } from "@/server/settingsAccess";
import { getBusinessContext } from "@/server/context";
import { ensureBookingPage } from "@/server/bookingPage";
import { siteActivityRows } from "@/server/siteStats";
import { siteAnalytics } from "@/engine/siteAnalytics";
import { AnalyticsView } from "@/components/site/AnalyticsView";

/** Website analytics: what visitors do on the website and landing pages (visits, leads, clicks). */
export default async function AnalyticsPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { businessId } = await params;
  await ownersOnlyPage(businessId);
  const sp = await searchParams;
  const days = [7, 30, 90].includes(Number(sp.days)) ? Number(sp.days) : 30;
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const owner = await ensureBookingPage(supabase, businessId, blueprint.business.name).catch(() => null);
  const site = blueprint.site;
  const pageOptions = [{ id: "home", title: "Home page" }, ...(site?.pages ?? []).map((p) => ({ id: p.id, title: p.title }))];
  const page = typeof sp.page === "string" && pageOptions.some((p) => p.id === sp.page) ? sp.page : null;
  const rows = owner && site ? await siteActivityRows(supabase, businessId, days + 1).catch(() => ({ stats: [], clicks: [] })) : { stats: [], clicks: [] };
  const data = siteAnalytics(rows.stats, rows.clicks, { today: new Date().toISOString().slice(0, 10), days, page, pages: pageOptions });
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Analytics</h1>
      <p className="mb-5 mt-1 max-w-2xl text-sm text-muted">
        What visitors do on your website and landing pages: visits, leads, and every button they click — booking, calls, directions and more. Counted automatically on every page.{" "}
        <Link href={`/b/${businessId}/website?view=search`} className="text-accent hover:underline">How well can Google find you?</Link>
      </p>
      {!owner ? (
        <div className="max-w-2xl rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">Only owners and admins can see website analytics.</div>
      ) : !site ? (
        <div className="max-w-2xl rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">
          You don’t have a website yet. <Link href={`/b/${businessId}/website`} className="text-accent hover:underline">Make your website</Link> and its numbers show here.
        </div>
      ) : (
        <AnalyticsView data={data} base={`/b/${businessId}/analytics`} days={days} page={page} pageOptions={pageOptions} editBase={`/b/${businessId}/website`} />
      )}
    </div>
  );
}
