import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { getBusinessContext } from "@/server/context";
import { ensureBookingPage } from "@/server/bookingPage";
import { catalog as loadCatalog } from "@/booking/service";
import { loadSiteLists } from "@/engine/siteLists";
import { supabaseOwnerBackend } from "@/server/ownerBackend";
import { forBrowser } from "@/server/clientBlueprint";
import { signPhotos } from "@/server/site";
import { siteCode, siteCurrency, sitePhotoPaths } from "@/engine/site";
import { draftBlueprint } from "@/engine/siteDraft";
import { SiteView } from "@/components/site/SiteView";
import { PreviewLinks } from "@/components/site/SitePreview";
import { SitePreviewBar } from "@/components/site/SitePreviewBar";
import { CopyButton } from "@/components/booking/ShareBookingLink";
import { sitePreviewUrl } from "@/server/sitePreview";
import { previewContact } from "@/app/s/[slug]/actions";

export const metadata: Metadata = { title: "Website preview", robots: { index: false, follow: false } };

/**
 * Website › Preview, inside its frame: one page of the website as visitors will see it, from the
 * draft (?v=draft, the default) or as it is live (?v=live). A whole page of its own, so phone
 * width shows the phone layout. Only people who can open the business see it; nothing on it is saved.
 * With ?full=1 it is the owner's full-page preview in a tab of its own (Website › Preview for a
 * hidden site): a strip on top says it isn't published, with the share link and Publish.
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
  const full = sp.full === "1";
  // Only owners and admins have a booking page here, so only they get the share link and Publish.
  const shareUrl = booking ? sitePreviewUrl(booking.slug, businessId) : null;
  async function publish() {
    "use server";
    const { createClient } = await import("@/lib/supabase/server");
    const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
    const db = await createClient();
    const bp = await getCurrentBlueprint(db, businessId);
    if (bp.site && !bp.site.enabled)
      await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: "Publish the website", ops: [{ op: "setSite", site: { ...bp.site, enabled: true } }] });
    revalidatePath(`/b/${businessId}`, "layout");
    redirect(`/b/${businessId}/website`);
  }
  // The owner looked the preview over: every waiting change goes live in one go (one undo puts the old site back).
  async function publishWaiting() {
    "use server";
    const { publishPreviewedDraft } = await import("@/app/b/[businessId]/website/actions");
    await publishPreviewedDraft(businessId);
    redirect(`/site-preview/${businessId}?v=live&full=1`);
  }
  const bar = !full ? null : which === "draft" ? (
    <SitePreviewBar note={blueprint.site?.draft ? "This is your website with the changes waiting in the preview. Visitors don’t see them until you publish." : "Nothing is waiting: this is your website as visitors see it."}>
      <Link href={`/b/${businessId}/website`} className="btn-ghost px-3 py-1.5">Back to editing</Link>
      {booking && blueprint.site?.draft && (
        <form action={publishWaiting}>
          <button className="btn-primary px-3 py-1.5">Publish</button>
        </form>
      )}
    </SitePreviewBar>
  ) : !blueprint.site?.enabled ? (
    <SitePreviewBar note="Only you can see it here. Send the preview link to show someone before you publish.">
      <Link href={`/b/${businessId}/website`} className="btn-ghost px-3 py-1.5">Back to editing</Link>
      {shareUrl && <CopyButton text={shareUrl} label="Copy preview link" />}
      {booking && (
        <form action={publish}>
          <button className="btn-primary px-3 py-1.5">Publish</button>
        </form>
      )}
    </SitePreviewBar>
  ) : null;
  if (pageId && !lp)
    return (
      <>
        {bar}
        <PreviewLinks which={which} slug={booking?.slug ?? ""} pages={pages}>
          <p className="p-10 text-center text-sm text-muted">{which === "live" ? "This page isn’t on the live site yet. It goes live when you publish." : "This page isn’t in this version of the website."}</p>
        </PreviewLinks>
      </>
    );
  const backend = supabaseOwnerBackend(supabase, businessId);
  const [cat, lists] = await Promise.all([bp.scheduling ? loadCatalog(bp, backend).catch(() => null) : null, loadSiteLists(bp, backend).catch(() => ({}))]);
  const photos = await signPhotos(businessId, sitePhotoPaths(bp, cat, lists));
  const sections = lp ? lp.sections : site.sections;
  return (
    <>
    {bar}
    <PreviewLinks which={which} slug={booking?.slug ?? ""} pages={pages}>
      <SiteView
        bp={forBrowser(bp)}
        sections={sections}
        catalog={cat}
        lists={lists}
        photos={photos}
        bookHref={bp.scheduling && booking?.enabled ? `/book/${booking.slug}` : null}
        // The contact form shows as visitors see it; sending it here only says that it's a preview.
        contact={site.contact ? previewContact : null}
        currency={siteCurrency(bp)}
        code={siteCode(bp, sections)}
        // Links to the website's pages open them here, in the preview.
        pageLinks={Object.fromEntries((site.pages ?? []).map((p) => [p.id, `/s/${booking?.slug ?? "site"}/${p.slug}`]))}
        {...(lp ? { chrome: lp.chrome ?? "standard", pageId: lp.id, homeHref: "#preview-home" } : {})}
      />
    </PreviewLinks>
    </>
  );
}
