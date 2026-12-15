import { revalidatePath } from "next/cache";
import { getBusinessContext } from "@/server/context";
import { ensureBookingPage } from "@/server/bookingPage";
import { CopyButton } from "@/components/booking/ShareBookingLink";
import { ExternalLink, Plus } from "lucide-react";
import Link from "next/link";
import { sectionCode, siteCode, siteCurrency, siteData, sitePhotoPaths } from "@/engine/site";
import { libraryParts, partUsage, sitePlaces } from "@/engine/siteLibrary";
import { sitePageList } from "@/engine/siteNames";
import { availableParts, defaultParts, likelyKind, SITE_KINDS } from "@/engine/siteStart";
import { SiteLibrary } from "@/components/site/SiteLibrary";
import { SnapshotRefresher, type StaleSection } from "@/components/site/SnapshotRefresher";
import { SiteStart } from "@/components/site/SiteStart";
import { catalog as loadCatalog } from "@/booking/service";
import { supabaseOwnerBackend } from "@/server/ownerBackend";
import { forBrowser } from "@/server/clientBlueprint";
import { SiteLiveEditor } from "@/components/site/SiteLiveEditor";
import { SiteEditor } from "@/components/site/SiteEditor";
import { signPhotos } from "@/server/site";
import { saveSiteSnapshot, saveSiteStyle, saveTracking, siteImageTarget, startWebsite, savePageSearch } from "./actions";
import { TrackingSettings } from "@/components/site/TrackingSettings";
import { staleSnapshots } from "@/server/siteSnapshots";
import { oneAppUrls, siteDomainState, siteUrlsFor } from "@/server/siteDomain";
import { SiteDomainSettings } from "@/components/site/SiteDomainSettings";
import { connectDomain, disconnectDomain, saveSiteIcon, stopForwarding } from "./actions";
import { SiteIconSettings } from "@/components/site/SiteIconSettings";
import type { SiteKind, SitePart } from "@/engine/siteStart";

/** Website settings, one card at a time (?sub=). Old links (?view=domain|tracking|details) land on the same card. */
const SETTINGS = [
  { id: "domain", label: "Domain" },
  { id: "icon", label: "Site icon" },
  { id: "contact", label: "Contact and address" },
  { id: "tracking", label: "Ads and tracking" },
] as const;
type SettingsId = (typeof SETTINGS)[number]["id"];

/**
 * The business's public website in three tabs: Pages (each page, edited on the page or by its
 * sections), Design (the site's style and the shared parts pages are built from) and Settings
 * (domain, icon, contact details, tracking). Before there's a website: the first step.
 */
export default async function WebsiteSettingsPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { businessId } = await params;
  const sp = await searchParams;
  const v = typeof sp.view === "string" ? sp.view : "";
  // Pages: words edited on the page itself by default; "sections" adds, moves and removes parts, and changes photos.
  const tab: "pages" | "design" | "settings" = v === "design" || v === "library" ? "design" : v === "settings" || v === "domain" || v === "tracking" || v === "details" ? "settings" : "pages";
  const mode = v === "sections" ? "sections" : "page";
  const sub: SettingsId = SETTINGS.find((s) => s.id === sp.sub)?.id ?? (v === "tracking" ? "tracking" : v === "details" ? "contact" : "domain");
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const page = await ensureBookingPage(supabase, businessId, blueprint.business.name).catch(() => null);
  const site = blueprint.site;
  // Settings needs none of the page data, so it opens fast.
  const needsPages = !!site && tab !== "settings";
  const cat = needsPages && blueprint.scheduling ? await loadCatalog(blueprint, supabaseOwnerBackend(supabase, businessId)).catch(() => null) : null;
  const photos = needsPages ? await signPhotos(businessId, sitePhotoPaths(blueprint, cat)) : {};
  // Custom sections whose static copy (for search engines) is missing or old: the preview saves a new one.
  const stale = page && site && tab === "pages" ? await staleSnapshots(supabase, businessId, blueprint) : {};
  const base = `/b/${businessId}/website`;
  // Live addresses: the owner's own domain once it works, else Tailor Waves'.
  const urls = page ? await siteUrlsFor(supabase, businessId) : null;
  const domain = page && tab === "settings" && sub === "domain" ? await siteDomainState(supabase, businessId).catch(() => null) : null;
  // Which page the editors show: the home page, or another page (?page=lp_…).
  const editing = typeof sp.page === "string" ? site?.pages?.find((p) => p.id === sp.page) : undefined;
  const list = site ? sitePageList(site) : [];
  const current = list.find((p) => p.id === (editing?.id ?? "")) ?? list[0];
  // Design: the shared parts the pages are built from, with where each is used.
  const parts = site && tab === "design" ? libraryParts(blueprint) : [];
  const usage = parts.length ? partUsage(blueprint) : {};
  // Search copies left old by a change elsewhere (a library part, the style, another page): brought
  // up to date in the background while Website is open. The live editor does its own page.
  const editorSections = new Set(tab === "pages" && mode === "page" ? (editing?.sections ?? site?.sections ?? []).map((s) => s.id) : []);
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
  const tabClass = (active: boolean) => `-mb-px border-b-2 px-1 pb-2 text-sm font-medium ${active ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`;

  async function save(form: FormData) {
    "use server";
    const { createClient } = await import("@/lib/supabase/server");
    const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
    const db = await createClient();
    const bp = await getCurrentBlueprint(db, businessId);
    const intent = String(form.get("intent") ?? "save");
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
      await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: "Website address and phone", ops: [{ op: "updateBusiness", business: { ...(address ? { address } : {}), ...(phone ? { phone } : {}) } }] });
    }
    revalidatePath(`/b/${businessId}`, "layout");
  }

  // The page being looked at: its own address in the header.
  const liveUrl = urls ? (editing ? urls.landing(editing.slug) : urls.home) : null;
  const pageHref = (id: string, m = mode) => `${base}?${new URLSearchParams({ ...(m === "sections" ? { view: "sections" } : {}), ...(id ? { page: id } : {}) })}`.replace(/\?$/, "");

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
            <p className="mt-1 max-w-2xl text-sm text-muted">Your website, made from your app. Change a price or your hours in the app and the site changes with it.</p>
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
        <SiteStart
          name={blueprint.business.name}
          likely={likelyKind(blueprint)}
          parts={availableParts(blueprint)}
          defaults={Object.fromEntries(SITE_KINDS.map((k) => [k.id, defaultParts(blueprint, k.id)])) as Record<SiteKind, SitePart[]>}
          own={blueprint.theme?.colors?.accent ? { accent: blueprint.theme.colors.accent, heading: blueprint.theme.headingFont, body: blueprint.theme.font, radius: blueprint.theme.radius } : null}
          address={blueprint.business.address ?? ""}
          phone={blueprint.business.phone ?? ""}
          start={startWebsite.bind(null, businessId)}
        />
      ) : (
        <section>
          <nav className="mb-5 flex gap-6 overflow-x-auto border-b border-line" aria-label="Website">
            <Link href={pageHref(editing?.id ?? "", "page")} className={tabClass(tab === "pages")} aria-current={tab === "pages" ? "page" : undefined}>Pages<span className="num ml-1.5 text-faint">{list.length}</span></Link>
            <Link href={`${base}?view=design`} className={tabClass(tab === "design")} aria-current={tab === "design" ? "page" : undefined}>Design</Link>
            <Link href={`${base}?view=settings`} className={tabClass(tab === "settings")} aria-current={tab === "settings" ? "page" : undefined}>Settings</Link>
          </nav>

          {tab === "pages" ? (
            <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
              {/* Every page by its short name; the full title is for search engines and link previews. */}
              <nav aria-label="Pages" className="lg:sticky lg:top-4 lg:self-start">
                <ul className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0">
                  {list.map((p, i) => {
                    const on = p.id === current.id;
                    const firstCampaign = p.campaign && !list[i - 1]?.campaign;
                    return (
                      <li key={p.id || "home"} className="shrink-0">
                        {firstCampaign && <p className="mb-1 mt-3 hidden px-2.5 text-[11px] font-medium uppercase tracking-[0.06em] text-faint lg:block">Campaign pages</p>}
                        <Link href={pageHref(p.id)} aria-current={on ? "page" : undefined} title={p.title} className={`block truncate rounded-md px-2.5 py-1.5 text-sm ${on ? "bg-accent-tint font-medium text-ink" : "text-muted hover:bg-ink/[0.04] hover:text-ink"}`}>
                          {p.name}
                          {p.slug && <span className="num ml-1.5 hidden text-[11px] text-faint lg:inline">/{p.slug}</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                <Link href={`/b/${businessId}/landing-pages`} className="mt-2 inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-accent hover:bg-accent-tint">
                  <Plus className="h-3.5 w-3.5" aria-hidden /> Add a page
                </Link>
              </nav>

              <div className="min-w-0">
                <div className="mb-3 flex flex-wrap items-center gap-3">
                  <h2 className="min-w-0 flex-1 truncate text-[17px] font-semibold">{current.name}</h2>
                  <div role="tablist" aria-label="How to edit" className="inline-flex gap-0.5 rounded-md border border-line bg-rail p-0.5 text-xs font-medium">
                    <Link role="tab" aria-selected={mode === "page"} href={pageHref(current.id, "page")} className={`rounded-[4px] px-2.5 py-1 ${mode === "page" ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}>On the page</Link>
                    <Link role="tab" aria-selected={mode === "sections"} href={pageHref(current.id, "sections")} className={`rounded-[4px] px-2.5 py-1 ${mode === "sections" ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}>Sections</Link>
                  </div>
                </div>
                {/* What search engines and link previews show for this page. */}
                <details className="mb-4 rounded-md border border-line bg-card">
                  <summary className="cursor-pointer list-none px-3 py-2 text-[13px]">
                    <span className="text-muted">In search and link previews: </span>
                    <span className="text-ink">{current.title}</span>
                  </summary>
                  <form action={savePageSearch.bind(null, businessId, current.id)} className="grid gap-3 border-t border-line px-3 py-3">
                    <div>
                      <label className="label" htmlFor="page-title">Title</label>
                      <input id="page-title" name="title" className="input" maxLength={80} defaultValue={current.id ? current.title : site.title ?? ""} />
                      <p className="mt-1 text-xs text-muted">The app shows the part before “|” as the page’s name.</p>
                    </div>
                    <div>
                      <label className="label" htmlFor="page-description">Description</label>
                      <textarea id="page-description" name="description" className="input min-h-[64px]" maxLength={200} defaultValue={(editing ? editing.description : site.description) ?? ""} />
                    </div>
                    <div className="flex justify-end"><button className="btn-primary">Save</button></div>
                  </form>
                </details>
                {mode === "page" ? (
                  // Keyed on the setup version and page: after a save elsewhere, the editor starts from what's saved.
                  <SiteLiveEditor key={`${blueprint.version}:${editing?.id ?? "home"}`} page={editing} bp={forBrowser(blueprint)} site={site} catalog={cat} photos={photos} bookHref={blueprint.scheduling && page.enabled ? `/book/${page.slug}` : null} currency={siteCurrency(blueprint)} code={siteCode(blueprint, editing?.sections)} capture={Object.keys(stale).length ? { keys: stale, save: saveSiteSnapshot.bind(null, businessId) } : undefined} />
                ) : (
                  <div className="max-w-2xl">
                    <SiteEditor key={`${blueprint.version}:${editing?.id ?? "home"}`} page={editing} site={site} upload={siteImageTarget.bind(null, businessId)} photos={photos} />
                  </div>
                )}
                {refresh.length > 0 && <SnapshotRefresher key={blueprint.version} sections={refresh} theme={blueprint.theme} style={site.style} photos={photos} save={saveSiteSnapshot.bind(null, businessId)} />}
              </div>
            </div>
          ) : tab === "design" ? (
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
              pageCount={list.length}
              saveStyle={saveSiteStyle.bind(null, businessId)}
            />
          ) : (
            <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
              <nav aria-label="Website settings" className="lg:sticky lg:top-4 lg:self-start">
                <ul className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0">
                  {SETTINGS.map((s) => (
                    <li key={s.id} className="shrink-0">
                      <Link href={`${base}?view=settings&sub=${s.id}`} aria-current={sub === s.id ? "page" : undefined} className={`block rounded-md px-2.5 py-1.5 text-sm ${sub === s.id ? "bg-accent-tint font-medium text-ink" : "text-muted hover:bg-ink/[0.04] hover:text-ink"}`}>
                        {s.label}
                        {s.id === "tracking" && site.tracking ? <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" aria-label="on" /> : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
              <div className="min-w-0 max-w-3xl">
                {sub === "domain" ? (
                  <SiteDomainSettings state={domain} pages={(site.pages ?? []).map((p) => ({ id: p.id, slug: p.slug, title: p.title }))} oneAppUrl={oneAppUrls(page.slug).home} connect={connectDomain.bind(null, businessId)} disconnect={disconnectDomain.bind(null, businessId)} stopForwarding={stopForwarding.bind(null, businessId)} />
                ) : sub === "icon" ? (
                  <SiteIconSettings key={blueprint.version} icon={site.favicon} preview={`/s/${page.slug}/icon?v=${blueprint.version}`} hasLogo={!!blueprint.business.logo} upload={siteImageTarget.bind(null, businessId)} save={saveSiteIcon.bind(null, businessId)} />
                ) : sub === "tracking" ? (
                  <TrackingSettings key={blueprint.version} tracking={site.tracking} action={saveTracking.bind(null, businessId)} />
                ) : (
                  // Address and phone: optional, for businesses people visit or call.
                  <form action={save} className="card">
                    <div className="space-y-4 p-5">
                      <p className="text-[13px] text-muted">Optional. If people visit or call you, these show on your website with directions and a tap-to-call button.</p>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <label className="label" htmlFor="address">Street address</label>
                          <input id="address" name="address" className="input" defaultValue={blueprint.business.address ?? ""} />
                        </div>
                        <div>
                          <label className="label" htmlFor="phone">Phone</label>
                          <input id="phone" name="phone" type="tel" className="input num" defaultValue={blueprint.business.phone ?? ""} />
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
                      <button className="btn-primary" name="intent" value="save">Save</button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
