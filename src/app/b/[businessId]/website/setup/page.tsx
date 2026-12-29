import Link from "next/link";
import { ownersOnlyPage } from "@/server/settingsAccess";
import { ChevronLeft } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { ensureBookingPage } from "@/server/bookingPage";
import { catalog as loadCatalog } from "@/booking/service";
import { supabaseOwnerBackend } from "@/server/ownerBackend";
import { forBrowser } from "@/server/clientBlueprint";
import { signPhotos } from "@/server/site";
import { siteCurrency, sitePhotoPaths } from "@/engine/site";
import { availableParts, likelyKind } from "@/engine/siteStart";
import { designFrom, recommendedTemplate, templateFor } from "@/engine/siteTemplates";
import { SiteSetup } from "@/components/site/SiteSetup";
import { loadImport } from "@/server/websiteImport";
import { buildWebsite, copyImportedPhotos, fillWebsite, siteImageTarget } from "../actions";

/**
 * Website › setup: pick a template, design it, check the words, then build the whole website from
 * the business's own details. The first step for a new website (Website sends owners here), and
 * "Start again from a template" for one that exists (the result goes into a draft).
 */
export default async function WebsiteSetupPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { businessId } = await params;
  await ownersOnlyPage(businessId);
  // From the app's setup steps: back there once it's built, to publish it and go on to payments.
  const fromSetup = (await searchParams).then === "welcome";
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const page = await ensureBookingPage(supabase, businessId, blueprint.business.name).catch(() => null);
  const cat = blueprint.scheduling ? await loadCatalog(blueprint, supabaseOwnerBackend(supabase, businessId)).catch(() => null) : null;
  // Their current website as read in onboarding: setup starts from it (no reading it again).
  const saved = page ? await loadImport(supabase, businessId).catch(() => null) : null;
  const savedPaths = saved ? [saved.logo?.path, ...saved.photos.map((p) => p.path)] : [];
  const photos = page ? await signPhotos(businessId, [...sitePhotoPaths(blueprint, cat), ...savedPaths]) : {};
  const existing = !!blueprint.site;
  const kind = likelyKind(blueprint);
  // A business that picked its colours already keeps them; the rest comes from the template.
  const own = blueprint.theme?.colors?.accent ? designFrom(blueprint.theme, templateFor(recommendedTemplate(kind)).design) : null;

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-5">
        {fromSetup ? (
          <Link href={`/b/${businessId}/welcome?step=website`} className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
            <ChevronLeft className="h-4 w-4" /> Setup
          </Link>
        ) : existing && (
          <Link href={`/b/${businessId}/website`} className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
            <ChevronLeft className="h-4 w-4" /> Website
          </Link>
        )}
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{existing ? "Start again from a template" : "Make your website"}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">Pick a template, make it yours, and we build the whole site from your app: your name, services, prices, team and hours, kept up to date for you.</p>
      </div>
      {!page ? (
        <div className="max-w-2xl rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">Only owners and admins can change the website.</div>
      ) : (
        <SiteSetup
          businessId={businessId}
          bp={forBrowser(blueprint)}
          catalog={cat}
          photos={photos}
          bookHref={blueprint.scheduling && page.enabled ? `/book/${page.slug}` : null}
          currency={siteCurrency(blueprint)}
          likely={kind}
          parts={availableParts(blueprint)}
          own={own}
          existing={existing}
          upload={siteImageTarget.bind(null, businessId)}
          build={buildWebsite.bind(null, businessId)}
          copyPhotos={copyImportedPhotos.bind(null, businessId)}
          fill={fillWebsite.bind(null, businessId)}
          {...(saved ? { saved } : {})}
          {...(fromSetup ? { after: `/b/${businessId}/website?setup=1` } : {})}
        />
      )}
    </div>
  );
}
