import { revalidatePath } from "next/cache";
import { getBusinessContext } from "@/server/context";
import { ensureBookingPage } from "@/server/bookingPage";
import { CopyButton } from "@/components/booking/ShareBookingLink";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { defaultSite, sectionCode, siteCode, siteCurrency, siteData, sitePhotoPaths } from "@/engine/site";
import { libraryParts, partUsage, sitePlaces } from "@/engine/siteLibrary";
import { SiteLibrary } from "@/components/site/SiteLibrary";
import { SnapshotRefresher, type StaleSection } from "@/components/site/SnapshotRefresher";
import { catalog as loadCatalog } from "@/booking/service";
import { supabaseOwnerBackend } from "@/server/ownerBackend";
import { forBrowser } from "@/server/clientBlueprint";
import { SiteLiveEditor } from "@/components/site/SiteLiveEditor";
import { SiteEditor } from "@/components/site/SiteEditor";
import { signPhotos } from "@/server/site";
import { saveSiteSnapshot, saveSiteStyle, saveTracking, siteImageTarget } from "./actions";
import { TrackingSettings } from "@/components/site/TrackingSettings";
import { staleSnapshots } from "@/server/siteSnapshots";
import { oneAppUrls, siteDomainState, siteUrlsFor } from "@/server/siteDomain";
import { SiteDomainSettings } from "@/components/site/SiteDomainSettings";
import { connectDomain, disconnectDomain, saveSiteIcon, stopForwarding } from "./actions";
import { SiteIconSettings } from "@/components/site/SiteIconSettings";

/** The business's public website: make it, publish or hide it, share its link, edit it; address and phone for it. */
export default async function WebsiteSettingsPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { businessId } = await params;
  // Words are edited on the page itself by default; "Sections" adds, moves and removes parts, and changes photos.
  const sp = await searchParams;
  const view = sp.view === "library" ? "library" : sp.view === "sections" ? "sections" : sp.view === "domain" ? "domain" : sp.view === "tracking" ? "tracking" : sp.view === "details" ? "details" : "page";
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const page = await ensureBookingPage(supabase, businessId, blueprint.business.name).catch(() => null);
  const site = blueprint.site;
  const cat = site && blueprint.scheduling ? await loadCatalog(blueprint, supabaseOwnerBackend(supabase, businessId)).catch(() => null) : null;
  const photos = site ? await signPhotos(businessId, sitePhotoPaths(blueprint, cat)) : {};
  // Custom sections whose static copy (for search engines) is missing or old: the preview saves a new one.
  const stale = page && site ? await staleSnapshots(supabase, businessId, blueprint) : {};
  const base = `/b/${businessId}/website`;
  // Live addresses: the owner's own domain once it works, else Tailor Waves'.
  const urls = page ? await siteUrlsFor(supabase, businessId) : null;
  const domain = page && view === "domain" ? await siteDomainState(supabase, businessId).catch(() => null) : null;
  // Which page the editors show: the home page, or a landing page (?page=lp_…).
  const editing = typeof sp.page === "string" ? site?.pages?.find((p) => p.id === sp.page) : undefined;
  const q = (v: string) => `${base}?view=${v}${editing ? `&page=${editing.id}` : ""}`;
  // Library: the shared parts the pages are built from, with where each is used.
  const parts = site && view === "library" ? libraryParts(blueprint) : [];
  const usage = parts.length ? partUsage(blueprint) : {};
  const partCount = site ? (view === "library" ? parts.length : libraryParts(blueprint).length) : 0;
  // Search copies left old by a change elsewhere (a library part, the style, another page): brought
  // up to date in the background while Website is open. The live editor does its own page.
  const editorSections = new Set(view === "page" ? (editing?.sections ?? site?.sections ?? []).map((s) => s.id) : []);
  const refresh: StaleSection[] = [];
  if (site && page) {
    const components = new Map((blueprint.components ?? []).map((c) => [c.id, c]));
    for (const place of sitePlaces(blueprint))
      for (const s of place.sections) {
        const c = s.type === "custom" ? components.get(s.component) : undefined;
        if (s.type !== "custom" || !c || !stale[s.id] || editorSections.has(s.id)) continue;
        const code = sectionCode(blueprint, c);
        refresh.push({
          sectionId: s.id,
          key: stale[s.id],
          componentId: c.id,
          title: c.label,
          compiled: code.compiled,
          ...(code.css ? { css: code.css } : {}),
          ...(code.library ? { library: code.library } : {}),
          props: s.props ?? {},
          ...(s.fonts ? { fonts: s.fonts } : {}),
          site: siteData(blueprint, cat, photos, { booking: !!(blueprint.scheduling && page.enabled), contact: !!site.contact, currency: siteCurrency(blueprint), images: s.images }),
        });
      }
  }
  const tab = (active: boolean) => `-mb-px border-b-2 px-1 pb-2 text-sm font-medium ${active ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`;

  async function save(form: FormData) {
    "use server";
    const { createClient } = await import("@/lib/supabase/server");
    const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
    const db = await createClient();
    const bp = await getCurrentBlueprint(db, businessId);
    const intent = String(form.get("intent") ?? "save");
    const ops = [];
    // The header's Publish / Hide button changes only that.
    if (intent === "publish" || intent === "unpublish") {
      const enabled = intent === "publish";
      if (bp.site && bp.site.enabled !== enabled)
        await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: enabled ? "Publish the website" : "Hide the website", ops: [{ op: "setSite", site: { ...bp.site, enabled } }] });
      return revalidatePath(`/b/${businessId}`, "layout");
    }
    const address = String(form.get("address") ?? "").trim().slice(0, 300);
    const phone = String(form.get("phone") ?? "").trim().slice(0, 40);
    if (address !== (bp.business.address ?? "") || phone !== (bp.business.phone ?? "")) {
      ops.push({ op: "updateBusiness" as const, business: { ...(address ? { address } : {}), ...(phone ? { phone } : {}) } });
    }
    if (intent === "make" && !bp.site) ops.push({ op: "setSite" as const, site: defaultSite({ ...bp, business: { ...bp.business, ...(address ? { address } : {}), ...(phone ? { phone } : {}) } }) });
    if (ops.length) await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: intent === "make" ? "Make the website" : "Website address and phone", ops });
    revalidatePath(`/b/${businessId}`, "layout");
  }

  // Address and phone (shown on the site); also the first step before there's a website.
  const details = (
    <form action={save} className="card max-w-2xl">
      <div className="space-y-4 p-5">
        {!site && <p className="text-sm">You don’t have a website yet. We’ll make the first version from your setup — you can change everything after.</p>}
        <p className="text-[13px] text-muted">Shown on your website, with directions and a tap-to-call button.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="address">Address</label>
            <input id="address" name="address" className="input" defaultValue={blueprint.business.address ?? ""} placeholder="2150 Main St, Vancouver, BC" />
          </div>
          <div>
            <label className="label" htmlFor="phone">Phone</label>
            <input id="phone" name="phone" type="tel" className="input num" defaultValue={blueprint.business.phone ?? ""} />
          </div>
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
        {site ? <button className="btn-primary" name="intent" value="save">Save</button> : <button className="btn-primary" name="intent" value="make">Make my website</button>}
      </div>
    </form>
  );

  // The page being looked at: its own address in the header (a landing page's, not the home page's).
  const liveUrl = urls ? (editing ? urls.landing(editing.slug) : urls.home) : null;

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-5 flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Website</h1>
            {site && (
              <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ${site.enabled ? "bg-accent-tint text-accent" : "bg-ink/[0.06] text-muted"}`}>
                <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${site.enabled ? "bg-accent" : "bg-faint"}`} />
                {site.enabled ? "Live" : "Hidden"}
              </span>
            )}
          </div>
          {site && liveUrl ? (
            <a className="mt-1 block truncate text-sm text-muted underline decoration-line underline-offset-2 hover:text-ink" href={liveUrl} target="_blank" rel="noopener noreferrer">
              {liveUrl.replace(/^https?:\/\//, "")}
            </a>
          ) : (
            <p className="mt-1 max-w-2xl text-sm text-muted">Your main website, made from your app: services and prices, team, opening hours, booking and a contact form. Change a price in the app and it changes on the site.</p>
          )}
        </div>
        {page && site && liveUrl && (
          <form action={save} className="flex flex-wrap items-center gap-2">
            <CopyButton key={liveUrl} text={liveUrl} label="Copy link" />
            <a className="btn-ghost px-3 py-2" href={liveUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Open</a>
            {site.enabled ? (
              <button className="btn-ghost px-3 py-2" name="intent" value="unpublish" title="Hides the whole website, landing pages too, until you publish it again">Hide</button>
            ) : (
              <button className="btn-primary px-3 py-2" name="intent" value="publish">Publish</button>
            )}
          </form>
        )}
      </div>
      {!page ? (
        <div className="max-w-2xl rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">Only owners and admins can change the website.</div>
      ) : !site ? (
        details
      ) : (
        <section>
          <nav className="mb-4 flex gap-5 overflow-x-auto border-b border-line" aria-label="Edit the website">
            <Link href={q("page")} className={tab(view === "page")} aria-current={view === "page" ? "page" : undefined}>On the page</Link>
            <Link href={q("sections")} className={tab(view === "sections")} aria-current={view === "sections" ? "page" : undefined}>Sections</Link>
            <Link href={`${base}?view=library`} className={tab(view === "library")} aria-current={view === "library" ? "page" : undefined}>Library{partCount ? <span className="num ml-1.5 text-faint">{partCount}</span> : null}</Link>
            <Link href={`/b/${businessId}/landing-pages`} className={tab(false)}>Landing pages{site.pages?.length ? <span className="num ml-1.5 text-faint">{site.pages.length}</span> : null}</Link>
            <Link href={`${base}?view=details`} className={tab(view === "details")} aria-current={view === "details" ? "page" : undefined}>Details</Link>
            <Link href={`${base}?view=domain`} className={tab(view === "domain")} aria-current={view === "domain" ? "page" : undefined}>Domain</Link>
            <Link href={`${base}?view=tracking`} className={tab(view === "tracking")} aria-current={view === "tracking" ? "page" : undefined}>Ads & tracking{site.tracking ? <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" aria-label="on" /> : null}</Link>
          </nav>
          {(view === "page" || view === "sections") && (site.pages?.length ?? 0) > 0 && (
            // Which page is being edited: the home page or one of the landing pages.
            <div className="mb-4 flex flex-wrap items-center gap-1.5 text-sm">
              <span className="mr-1 text-muted">Editing</span>
              {[{ id: "", title: "Home page" }, ...site.pages!].map((p) => {
                const on = (editing?.id ?? "") === p.id;
                return (
                  <Link key={p.id || "home"} href={`${base}?view=${view}${p.id ? `&page=${p.id}` : ""}`} aria-current={on ? "page" : undefined} className={`rounded-md border px-2.5 py-1 ${on ? "border-accent bg-accent-tint text-ink" : "border-line text-muted hover:text-ink"}`}>
                    {p.title}
                  </Link>
                );
              })}
            </div>
          )}
          {refresh.length > 0 && <SnapshotRefresher key={blueprint.version} sections={refresh} theme={blueprint.theme} style={site.style} photos={photos} save={saveSiteSnapshot.bind(null, businessId)} />}
          {view === "library" ? (
            <SiteLibrary
              parts={parts.map((p) => ({
                id: p.id,
                label: p.label,
                library: p.library,
                code: sectionCode(blueprint, p),
                usage: (usage[p.library.name] ?? []).map((u) => ({ ...(u.page ? { pageId: u.page.id } : {}), title: u.page?.title ?? "Home page", sections: u.sections })),
              }))}
              style={site.style}
              theme={blueprint.theme}
              site={siteData(blueprint, cat, photos, { booking: !!(blueprint.scheduling && page.enabled), contact: true, currency: siteCurrency(blueprint) })}
              base={base}
              selected={typeof sp.part === "string" ? sp.part : undefined}
              pageCount={1 + (site.pages?.length ?? 0)}
              saveStyle={saveSiteStyle.bind(null, businessId)}
            />
          ) : view === "details" ? (
            <div className="grid gap-4">
              {details}
              <SiteIconSettings key={blueprint.version} icon={site.favicon} preview={`/s/${page.slug}/icon?v=${blueprint.version}`} hasLogo={!!blueprint.business.logo} upload={siteImageTarget.bind(null, businessId)} save={saveSiteIcon.bind(null, businessId)} />
            </div>
          ) : view === "tracking" ? (
            <TrackingSettings key={blueprint.version} tracking={site.tracking} action={saveTracking.bind(null, businessId)} />
          ) : view === "domain" ? (
            <SiteDomainSettings state={domain} pages={(site.pages ?? []).map((p) => ({ id: p.id, slug: p.slug, title: p.title }))} oneAppUrl={oneAppUrls(page.slug).home} connect={connectDomain.bind(null, businessId)} disconnect={disconnectDomain.bind(null, businessId)} stopForwarding={stopForwarding.bind(null, businessId)} />
          ) : view === "page" ? (
            // Keyed on the setup version and page: after a save elsewhere, the editor starts from what's saved.
            <SiteLiveEditor key={`${blueprint.version}:${editing?.id ?? "home"}`} page={editing} bp={forBrowser(blueprint)} site={site} catalog={cat} photos={photos} bookHref={blueprint.scheduling && page.enabled ? `/book/${page.slug}` : null} currency={siteCurrency(blueprint)} code={siteCode(blueprint, editing?.sections)} capture={Object.keys(stale).length ? { keys: stale, save: saveSiteSnapshot.bind(null, businessId) } : undefined} />
          ) : (
            <div className="max-w-2xl">
              <SiteEditor key={`${blueprint.version}:${editing?.id ?? "home"}`} page={editing} site={site} upload={siteImageTarget.bind(null, businessId)} photos={photos} />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
