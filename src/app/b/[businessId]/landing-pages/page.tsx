import { revalidatePath } from "next/cache";
import Link from "next/link";
import { getBusinessContext } from "@/server/context";
import { ensureBookingPage } from "@/server/bookingPage";
import { forBrowser } from "@/server/clientBlueprint";
import { catalog as loadCatalog } from "@/booking/service";
import { supabaseOwnerBackend } from "@/server/ownerBackend";
import { signPhotos } from "@/server/site";
import { siteClicks, siteStats } from "@/server/siteStats";
import { siteUrlsFor } from "@/server/siteDomain";
import { defaultSite, sitePhotoPaths } from "@/engine/site";
import { LandingPages } from "@/components/site/LandingPages";
import { siteImageTarget } from "../website/actions";

/** Every landing page (one per offer, campaign or ad) with its live link, visits, leads and what visitors clicked. */
export default async function LandingPagesPage({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const page = await ensureBookingPage(supabase, businessId, blueprint.business.name).catch(() => null);
  const site = blueprint.site;
  const urls = page ? await siteUrlsFor(supabase, businessId) : null;
  const cat = site && blueprint.scheduling ? await loadCatalog(blueprint, supabaseOwnerBackend(supabase, businessId)).catch(() => null) : null;
  const photos = site ? await signPhotos(businessId, sitePhotoPaths(blueprint, cat)) : {};
  const stats = page && site ? await siteStats(supabase, businessId).catch(() => ({})) : {};
  const clicks = page && site ? await siteClicks(supabase, businessId).catch(() => ({})) : {};

  async function makeSite() {
    "use server";
    const { createClient } = await import("@/lib/supabase/server");
    const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
    const db = await createClient();
    const bp = await getCurrentBlueprint(db, businessId);
    if (!bp.site) await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: "Make the website", ops: [{ op: "setSite", site: defaultSite(bp) }] });
    revalidatePath(`/b/${businessId}`, "layout");
  }

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Landing pages</h1>
      <p className="mb-5 mt-1 max-w-2xl text-sm text-muted">
        Live pages for your posts and ads{urls ? <> at <span className="num text-ink">{urls.landing("").replace(/^https?:\/\//, "").replace(/\/$/, "")}/…</span></> : null}. Ask the assistant for one — “a landing page for headache relief with a booking form” — or make it here.{" "}
        <Link href={`/b/${businessId}/website?view=domain`} className="text-accent hover:underline">Use your own domain</Link>
      </p>
      {!page ? (
        <div className="max-w-2xl rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">Only owners and admins can change landing pages.</div>
      ) : !site ? (
        <form action={makeSite} className="max-w-2xl rounded-lg border border-dashed border-line p-8 text-center">
          <p className="text-sm text-muted">Landing pages live on your website. We’ll make its first version from your setup — you can change everything after.</p>
          <button className="btn-primary mt-4">Make my website</button>
        </form>
      ) : (
        <>
          {!site.enabled && (
            <p className="mb-4 rounded-md border border-line bg-ground px-3 py-2 text-[13px] text-muted">
              Your website is switched off, so these pages aren’t public yet. <Link href={`/b/${businessId}/website`} className="text-accent hover:underline">Publish it</Link>
            </p>
          )}
          <LandingPages bp={forBrowser(blueprint)} siteUrl={urls!.landing("").replace(/\/$/, "")} editBase={`/b/${businessId}/website`} stats={stats} clicks={clicks} photos={photos} upload={siteImageTarget.bind(null, businessId)} />
        </>
      )}
    </div>
  );
}
