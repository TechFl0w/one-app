import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getBusinessContext } from "@/server/context";
import { ensureBookingPage } from "@/server/bookingPage";
import { catalog as loadCatalog } from "@/booking/service";
import { supabaseOwnerBackend } from "@/server/ownerBackend";
import { forBrowser } from "@/server/clientBlueprint";
import { signPhotos } from "@/server/site";
import { siteCode, siteCurrency, sitePhotoPaths } from "@/engine/site";
import { draftBlueprint } from "@/engine/siteDraft";
import { SiteView } from "@/components/site/SiteView";
import { PreviewLinks } from "@/components/site/SitePreview";

export const metadata: Metadata = { title: "Website preview", robots: { index: false, follow: false } };

/**
 * Website › Preview, inside its frame: one page of the website as visitors will see it, from the
 * draft (?v=draft, the default) or as it is live (?v=live). A whole page of its own, so phone
 * width shows the phone layout. Only people who can open the business see it; nothing on it is saved.
 */
export default async function SitePreviewPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { businessId } = await params;
  const sp = await searchParams;
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const which = sp.v === "live" ? "live" : "draft";
  const bp = which === "draft" ? draftBlueprint(blueprint) : blueprint;
  const site = bp.site;
  if (!site) notFound();
  const pageId = typeof sp.page === "string" ? sp.page : "";
  const lp = pageId ? site.pages?.find((p) => p.id === pageId) : undefined;
  const booking = await ensureBookingPage(supabase, businessId, blueprint.business.name).catch(() => null);
  const pages = (site.pages ?? []).map((p) => ({ id: p.id, slug: p.slug }));
  if (pageId && !lp)
    return (
      <PreviewLinks which={which} slug={booking?.slug ?? ""} pages={pages}>
        <p className="p-10 text-center text-sm text-muted">{which === "live" ? "This page isn’t on the live site yet. It goes live when you publish." : "This page isn’t in this version of the website."}</p>
      </PreviewLinks>
    );
  const cat = bp.scheduling ? await loadCatalog(bp, supabaseOwnerBackend(supabase, businessId)).catch(() => null) : null;
  const photos = await signPhotos(businessId, sitePhotoPaths(bp, cat));
  const sections = lp ? lp.sections : site.sections;
  return (
    <PreviewLinks which={which} slug={booking?.slug ?? ""} pages={pages}>
      <SiteView
        bp={forBrowser(bp)}
        sections={sections}
        catalog={cat}
        photos={photos}
        bookHref={bp.scheduling && booking?.enabled ? `/book/${booking.slug}` : null}
        contact={null}
        currency={siteCurrency(bp)}
        code={siteCode(bp, sections)}
        {...(lp ? { chrome: lp.chrome ?? "standard", pageId: lp.id, homeHref: "#preview-home" } : {})}
      />
    </PreviewLinks>
  );
}
