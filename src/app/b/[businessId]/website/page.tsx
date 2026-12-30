import type { ReactNode } from "react";
import { ownersOnlyPage } from "@/server/settingsAccess";
import { revalidatePath } from "next/cache";
import { getBusinessContext } from "@/server/context";
import { ensureBookingPage } from "@/server/bookingPage";
import { CopyButton } from "@/components/booking/ShareBookingLink";
import { ChevronDown, ExternalLink, Eye } from "lucide-react";
import Link from "next/link";
import { sectionCode, siteCode, siteCurrency, siteData, sitePhotoPaths } from "@/engine/site";
import { libraryParts, partUsage, sitePlaces } from "@/engine/siteLibrary";
import { sitePageList } from "@/engine/siteNames";
import { SiteLibrary } from "@/components/site/SiteLibrary";
import { SnapshotRefresher, type StaleSection } from "@/components/site/SnapshotRefresher";
import { templateFor } from "@/engine/siteTemplates";
import { redirect } from "next/navigation";
import { catalog as loadCatalog } from "@/booking/service";
import { loadSiteLists, privateTables, siteListsKey } from "@/engine/siteLists";
import { supabaseOwnerBackend } from "@/server/ownerBackend";
import { forBrowser } from "@/server/clientBlueprint";
import { SiteLiveEditor } from "@/components/site/SiteLiveEditor";
import { signPhotos } from "@/server/site";
import { SearchPanel } from "./search/SearchPanel";
import { saveSiteSnapshot, saveSiteStyle, saveTracking, saveSiteList, siteImageTarget, savePageSearch } from "./actions";
import { checkDraftPage, discardSiteDraft, publishPreviewedDraft, publishSiteDraft, restoreSiteVersion, saveDraftStyle, saveSiteDraft, startSiteDraft } from "./actions";
import { draftBlueprint, draftOtherChanges, draftPages, liveSiteChanged, readyToPublish } from "@/engine/siteDraft";
import { DraftAction, DraftEditProvider, PreviewToggle } from "@/components/site/SiteDraft";
import { NewSitePage, SitePageMenu } from "@/components/site/SitePageSettings";
import { SitePreview } from "@/components/site/SitePreview";
import { SiteView } from "@/components/site/SiteView";
import { blueprintAt, siteVersions } from "@/server/blueprints";
import { SiteListsSettings } from "@/components/site/SiteListsSettings";
import { TrackingSettings } from "@/components/site/TrackingSettings";
import { staleSnapshots } from "@/server/siteSnapshots";
import { oneAppUrls, siteDomainState, siteUrlsFor } from "@/server/siteDomain";
import { SiteDomainSettings } from "@/components/site/SiteDomainSettings";
import { connectDomain, disconnectDomain, saveSiteIcon, stopForwarding } from "./actions";
import { SiteIconSettings } from "@/components/site/SiteIconSettings";
import { sitePreviewUrl } from "@/server/sitePreview";
import { SiteImages, type SiteImage } from "@/components/site/SiteImages";
import { businessPictures } from "@/server/businessPictures";
import { addWebsitePhotos, removeWebsitePhoto } from "./actions";
import type { Blueprint } from "@/schema/blueprint";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Website › Images: the business's pictures with signed links, marked when a page (live or in the draft) uses one. */
async function siteImages(db: SupabaseClient, businessId: string, bp: Blueprint): Promise<SiteImage[]> {
  const all = await businessPictures(db, businessId, bp);
  const urls = await signPhotos(businessId, all.map((p) => p.path));
  const onSite = JSON.stringify(bp.site ?? {});
  return all.map((p) => ({ path: p.path, name: p.name, url: urls[p.path], from: p.from, ...(p.table ? { table: p.table } : {}), used: onSite.includes(p.path) }));
}

/** Website settings, one card at a time (?sub=). Old links (?view=domain|tracking|details) land on the same card. */
const SETTINGS = [
  { id: "domain", label: "Domain" },
  { id: "icon", label: "Site icon" },
  { id: "contact", label: "Contact and address" },
  { id: "lists", label: "Shown on the website" },
  { id: "tracking", label: "Ads and tracking" },
  { id: "versions", label: "Versions" },
] as const;
type SettingsId = (typeof SETTINGS)[number]["id"];

/**
 * The business's public website in tabs: Pages (each page, edited on the page or by its
 * sections), Design (the site's style and the shared parts pages are built from), Check and publish
 * (with a draft), Search (how well Google can find it) and Settings (domain, icon, contact details, tracking). Before there's a website: the first step.
 */
export default async function WebsiteSettingsPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { businessId } = await params;
  await ownersOnlyPage(businessId);
  const sp = await searchParams;
  const v = typeof sp.view === "string" ? sp.view : "";
  // Pages: edited on the page itself (click words, cards and sections; + adds; photos and icons from a picker).
  const tab: "pages" | "design" | "preview" | "check" | "search" | "images" | "settings" = v === "design" || v === "library" ? "design" : v === "preview" ? "preview" : v === "check" ? "check" : v === "search" ? "search" : v === "images" ? "images" : v === "settings" || v === "domain" || v === "tracking" || v === "details" ? "settings" : "pages";
  const sub: SettingsId = SETTINGS.find((s) => s.id === sp.sub)?.id ?? (v === "tracking" ? "tracking" : v === "details" ? "contact" : "domain");
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const page = await ensureBookingPage(supabase, businessId, blueprint.business.name).catch(() => null);
  const site = blueprint.site;
  // A draft: Pages and Design show and change it; visitors keep the live site until it's published.
  const draft = site?.draft;
  // Sections whose words the AI wrote at setup, until the owner publishes what they checked.
  const checkSite = draft ? draft.site : site && !site.enabled ? site : null;
  const aiChecks = (checkSite?.aiWords ?? []).map((id) => checkSite!.sections.find((x) => x.id === id && !x.hidden)).filter((x): x is NonNullable<typeof x> => !!x).map((x) => (x.type === "hero" ? "the opening" : x.title?.trim() ? `“${x.title.trim()}”` : "a section"));
  const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const view = draftBlueprint(blueprint);
  const vsite = view.site;
  // Settings needs none of the page data, so it opens fast.
  const needsPages = !!site && tab !== "settings" && tab !== "search" && tab !== "preview" && tab !== "images";
  const backend = supabaseOwnerBackend(supabase, businessId);
  // Website › Images: every picture the business has, the website's own first.
  const images = site && page && tab === "images" ? await siteImages(supabase, businessId, blueprint).catch(() => null) : null;
  // The editor's photo picker offers every website photo, also ones no page uses yet.
  const library = site && page && tab === "pages" ? ((await siteImages(supabase, businessId, blueprint).catch(() => [])) ?? []).filter((i) => i.from === "site" && i.url).map((i) => ({ path: i.path, name: i.name, url: i.url! })) : undefined;
  const cat = needsPages && blueprint.scheduling ? await loadCatalog(blueprint, backend).catch(() => null) : null;
  // Tables the website reads live (practitioners, fees…): the draft's lists in the editors, the live ones for search copies.
  const lists = needsPages ? await loadSiteLists(view, backend).catch(() => ({})) : {};
  const liveLists = needsPages && draft ? await loadSiteLists(blueprint, backend).catch(() => ({})) : lists;
  const photos = needsPages ? await signPhotos(businessId, [...sitePhotoPaths(view, cat, lists), ...(draft ? sitePhotoPaths(blueprint, cat, liveLists) : [])]) : {};
  // Custom sections whose static copy (for search engines) is missing or old: the preview saves a new one (live site only).
  const stale = page && site && !draft && tab === "pages" ? await staleSnapshots(supabase, businessId, blueprint, siteListsKey(liveLists)) : {};
  const base = `/b/${businessId}/website`;
  // No website yet: the guided setup (template, design, words) makes it.
  if (page && !site) redirect(`${base}/setup`);
  // Live addresses: the owner's own domain once it works, else Tailor Waves'.
  const urls = page ? await siteUrlsFor(supabase, businessId) : null;
  const domain = page && tab === "settings" && sub === "domain" ? await siteDomainState(supabase, businessId).catch(() => null) : null;
  // Which page the editors show: the home page, or another page (?page=lp_…).
  const editing = typeof sp.page === "string" ? vsite?.pages?.find((p) => p.id === sp.page) : undefined;
  const list = vsite ? sitePageList(vsite) : [];
  const current = list.find((p) => p.id === (editing?.id ?? "")) ?? list[0];
  // Design: the shared parts the pages are built from, with where each is used.
  const parts = site && tab === "design" ? libraryParts(view) : [];
  const usage = parts.length ? partUsage(view) : {};
  // Check and publish: every page the draft changes, next to the live one.
  const checkPages = draft ? draftPages(blueprint) : [];
  const toLook = checkPages.filter((p) => !p.checked).length;
  // Settings › Shown on the website: how many records each list shows right now.
  const listCounts = page && site && tab === "settings" && sub === "lists" ? Object.fromEntries(Object.entries(await loadSiteLists(blueprint, backend).catch(() => ({}))).map(([k, rows]) => [k, rows.length])) : {};
  const versions = page && site && tab === "settings" && sub === "versions" ? await siteVersions(supabase, businessId).catch(() => []) : [];
  const when = new Intl.DateTimeFormat("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: blueprint.business.timezone || "UTC" });
  // Search copies left old by a change elsewhere (a library part, the style, another page): brought
  // up to date in the background while Website is open. The live editor does its own page.
  const editorSections = new Set(tab === "pages" ? (editing?.sections ?? site?.sections ?? []).map((s) => s.id) : []);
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
          site: siteData(blueprint, cat, photos, { booking: !!(blueprint.scheduling && page.enabled) || !!blueprint.business.bookingUrl, contact: !!site.contact, currency: siteCurrency(blueprint), images: s.images, lists: liveLists, content: s.content, slots: s.slots, order: s.order }),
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

  // Check and publish: the page picked (or the first that needs a look), as the draft makes it and as it is live.
  let checkView: React.ReactNode = null;
  if (draft && site && vsite && page && tab === "check" && checkPages.length) {
    const asked = typeof sp.page === "string" ? sp.page : "";
    const sel = checkPages.find((p) => p.key === asked) ?? checkPages.find((p) => !p.checked) ?? checkPages.find((p) => p.status !== "same") ?? checkPages[0];
    const placeIn = (s: NonNullable<typeof site>, key: string) => {
      if (key === "home") return { sections: s.sections, page: undefined };
      const lp = s.pages?.find((p) => p.id === key);
      return lp ? { sections: lp.sections, page: lp } : null;
    };
    const bookHref = blueprint.scheduling && page.enabled ? `/book/${page.slug}` : null;
    const preview = (b: typeof blueprint, place: ReturnType<typeof placeIn>) =>
      place && <SiteView bp={forBrowser(b)} sections={place.sections} catalog={cat} lists={b === blueprint ? liveLists : lists} photos={photos} bookHref={bookHref} contact={null} currency={siteCurrency(b)} code={siteCode(b, place.sections)} pageLinks={Object.fromEntries((b.site?.pages ?? []).map((p) => [p.id, `${base}?view=check&page=${p.id}`]))} {...(place.page ? { chrome: place.page.chrome ?? "standard", pageId: place.page.id, homeHref: `${base}?view=check&page=home` } : {})} />;
    const then = await blueprintAt(supabase, businessId, draft.from).catch(() => null);
    const liveMoved = then ? liveSiteChanged(then, blueprint) : false;
    const other = draftOtherChanges(blueprint);
    const ready = readyToPublish(blueprint);
    const label = { new: "New", changed: "Changed", removed: "Goes away", same: "No change" } as const;
    checkView = (
      <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <nav aria-label="Pages to look over" className="lg:sticky lg:top-4 lg:self-start">
          <ul className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0">
            {checkPages.map((p) => (
              <li key={p.key} className="shrink-0">
                <Link href={`${base}?view=check&page=${p.key}`} aria-current={p.key === sel.key ? "page" : undefined} className={`flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm ${p.key === sel.key ? "bg-accent-tint font-medium text-ink" : "text-muted hover:bg-ink/[0.04] hover:text-ink"}`}>
                  <span aria-hidden className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] ${p.checked ? "border-accent bg-accent text-on-accent" : "border-line"}`}>{p.checked ? "✓" : ""}</span>
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  <span className={`text-[11px] ${p.status === "same" ? "text-faint" : "text-muted"}`}>{label[p.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-4 space-y-3 rounded-lg border border-line bg-card p-3 text-[13px]">
            {other.length > 0 && (
              <div>
                <p className="font-medium text-ink">Also changes</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">{other.map((o) => <li key={o}>{o}</li>)}</ul>
              </div>
            )}
            {liveMoved && <p className="text-warn">The live site changed after you started this draft, for example from Landing pages or the assistant. Publishing puts the draft in its place.</p>}
            <p className="text-muted">{ready ? "Every changed page has been looked over." : toLook ? `${toLook} ${toLook === 1 ? "page needs" : "pages need"} a look before you publish.` : "Nothing in the draft differs from the live site yet."}</p>
            <DraftAction label="Publish the draft" primary disabled={!ready} question="Publish the draft? Visitors see it right away, and one undo puts the old site back." action={publishSiteDraft.bind(null, businessId)} done="Published." />
          </div>
        </nav>
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h2 className="min-w-0 flex-1 truncate text-[17px] font-semibold">{sel.name}</h2>
            {sel.status === "same" ? (
              <span className="text-[13px] text-muted">The draft doesn’t change this page.</span>
            ) : sel.status === "removed" ? (
              <span className="text-[13px] text-muted">This page goes away when you publish.</span>
            ) : sel.checked ? (
              <span className="text-[13px] text-accent">Looked over</span>
            ) : (
              <DraftAction label="Looks good" primary action={checkDraftPage.bind(null, businessId, sel.key)} />
            )}
            {sel.status !== "removed" && (
              <Link href={`${base}?${new URLSearchParams({ ...(sel.key !== "home" ? { page: sel.key } : {}) })}`.replace(/\?$/, "")} className="btn-ghost px-3 py-1.5 text-sm">Edit this page</Link>
            )}
          </div>
          <PreviewToggle key={sel.key} isNew={sel.status === "new"} draft={sel.status === "removed" ? <p className="p-8 text-center text-sm text-muted">This page isn’t in the draft.</p> : preview(view, placeIn(vsite, sel.key))} live={preview(blueprint, placeIn(site, sel.key))} />
        </div>
      </div>
    );
  }

  // The page being looked at: its own address in the header.
  const previewUrl = page && site && !site.enabled ? sitePreviewUrl(page.slug, businessId) : null;
  const liveUrl = urls ? (editing && site?.pages?.some((p) => p.id === editing.id) ? urls.landing(editing.slug) : urls.home) : null;
  const pageHref = (id: string) => `${base}?${new URLSearchParams(id ? { page: id } : {})}`.replace(/\?$/, "");

  // Setup's look-over: the website as it will go live, edited where it is, with the assistant beside it.
  if (sp.setup === "1" && page && site && vsite && !site.enabled) {
    const { layoutOf } = await import("@/engine/siteOldPages");
    const { loadImport } = await import("@/server/websiteImport");
    const { publishFromSetup, setWebsiteLayout } = await import("../welcome/actions");
    const { SetupAssistant } = await import("@/components/site/SetupAssistant");
    const saved = await loadImport(supabase, businessId).catch(() => null);
    const from = (saved?.imported.url ?? blueprint.business.website ?? "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
    const layout = layoutOf(vsite);
    const setupHref = (id: string) => `${base}?${new URLSearchParams({ setup: "1", ...(id ? { page: id } : {}) })}`;
    const shownPages = list.filter((p) => !p.campaign);
    const names = shownPages.map((p) => p.name);
    const intro = [
      `I made your website${from ? ` from ${from}` : ""}: ${names.length === 1 ? "one page" : `${names.length} pages (${names.join(", ")})`}, with your words, photos and details.`,
      "Ask me for any change: colours, fonts, words, photos or a new page. I can see every page.",
      "For one spot, switch to Comment and click it.",
    ].join("\n\n");
    const suggestions = [
      blueprint.business.logo ? "Use the colours from our logo" : "Make the colours warmer",
      "Make the fonts feel more classic",
      ...(vsite.pages?.some((p) => p.slug.includes("service")) ? ["Bigger photos on Services"] : ["Add a page for our services"]),
      "Add a page for our service area",
    ];
    const editor = (
      <SiteLiveEditor key={`${blueprint.version}:${editing?.id ?? "home"}`} inDraft={!!draft || !!site?.enabled} page={editing} bp={forBrowser(view)} site={vsite} catalog={cat} lists={lists} photos={photos} bookHref={blueprint.scheduling && page.enabled ? `/book/${page.slug}` : null} currency={siteCurrency(view)} code={siteCode(view, editing?.sections)} library={library} upload={siteImageTarget.bind(null, businessId)} linkBase={setupHref("")} commentsInto="setup-comments" fill />
    );
    const seg = (on: boolean) => `inline-flex items-center rounded-[4px] px-2.5 py-1 text-xs font-medium ${on ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`;
    return (
      <div className="fixed inset-0 z-30 flex flex-col bg-ground" role="region" aria-label="Look over your website">
        <header className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-line bg-card px-4 py-2.5">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-faint">Setup · step 1 of 2</p>
            <h1 className="truncate text-[15px] font-semibold">Your website{from ? <>, made from <span className="text-accent">{from}</span></> : ""}</h1>
          </div>
          <nav aria-label="Pages" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
            {shownPages.map((p) => (
              <Link key={p.id || "home"} href={setupHref(p.id)} aria-current={p.id === current.id ? "page" : undefined} className={`shrink-0 rounded-md px-2.5 py-1.5 text-[13px] ${p.id === current.id ? "bg-accent-tint font-medium text-ink" : "text-muted hover:bg-ink/[0.04] hover:text-ink"}`}>
                {p.name}
              </Link>
            ))}
          </nav>
          <div role="group" aria-label="Pages or one page" className="inline-flex gap-0.5 rounded-md border border-line bg-rail p-0.5">
            <form action={setWebsiteLayout.bind(null, businessId, "pages")}><button className={seg(layout === "pages")} aria-pressed={layout === "pages"} title="A home page with a few of each, and a page of its own for each part">Full website</button></form>
            <form action={setWebsiteLayout.bind(null, businessId, "one")}><button className={seg(layout === "one")} aria-pressed={layout === "one"} title="Everything on one long page">One page</button></form>
          </div>
          <Link href={`${base}/setup?then=welcome`} className="btn-ghost px-3 py-1.5 text-sm">Try another template</Link>
          <form action={publishFromSetup.bind(null, businessId)}>
            <button className="btn-primary px-3 py-1.5 text-sm" title="Your website goes live, then you set up payments">Publish &amp; continue</button>
          </form>
        </header>
        <div className="flex min-h-0 flex-1">
          <div className="min-w-0 flex-1">
            {draft ? <DraftEditProvider blueprint={forBrowser(view)} rev={draft.rev} save={saveSiteDraft.bind(null, businessId)}>{editor}</DraftEditProvider> : editor}
          </div>
          <div className="hidden w-[380px] shrink-0 border-l border-line bg-card md:block">
            <SetupAssistant intro={intro} suggestions={suggestions} commentsId="setup-comments" />
          </div>
        </div>
      </div>
    );
  }

  // Pages: the same studio as setup's look-over — page tabs on top, the website at full width, the
  // assistant docked on the right (never over the page). Links in the page and from the chat open here.
  if (tab === "pages" && page && site && vsite) {
    const { SetupAssistant } = await import("@/components/site/SetupAssistant");
    const inDraft = (node: ReactNode) =>
      draft ? <DraftEditProvider blueprint={forBrowser(view)} rev={draft.rev} save={saveSiteDraft.bind(null, businessId)}>{node}</DraftEditProvider> : node;
    const pageName = current.name;
    const intro = [
      `You’re editing ${current.id ? `the “${pageName}” page` : "your home page"}. Click any words to change them, or use + between sections.`,
      "Ask me for anything bigger: colours, fonts, photos, a new page or a page for each person or service. I can see every page and your old website.",
      "For one spot, switch to Comment and click it.",
    ].join("\n\n");
    const suggestions = [
      current.id ? `Make the ${pageName} page look more like the home page` : "Make the top of the home page stand out more",
      "Add a page for each team member",
      blueprint.business.logo ? "Use the colours from our logo" : "Make the colours warmer",
      "Check every page for missing photos",
    ];
    const editor = (
      <SiteLiveEditor key={`${blueprint.version}:${editing?.id ?? "home"}`} inDraft={!!draft || !!site?.enabled} page={editing} bp={forBrowser(view)} site={vsite} catalog={cat} lists={lists} photos={photos} bookHref={blueprint.scheduling && page.enabled ? `/book/${page.slug}` : null} currency={siteCurrency(view)} code={siteCode(view, editing?.sections)} capture={Object.keys(stale).length ? { keys: stale, save: saveSiteSnapshot.bind(null, businessId) } : undefined} library={library} upload={siteImageTarget.bind(null, businessId)} linkBase={pageHref("")} commentsInto="site-comments" fill />
    );
    const other = (to: string, label: string) => <Link href={`${base}?view=${to}`} className="shrink-0 rounded-md px-2 py-1.5 text-[13px] text-muted hover:bg-ink/[0.04] hover:text-ink">{label}</Link>;
    return (
      <div className="fixed inset-0 z-30 flex flex-col bg-ground" role="region" aria-label="Edit your website">
        <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-card px-4 py-2.5">
          <Link href={`/b/${businessId}`} className="btn-ghost px-2.5 py-1.5 text-sm" title="Back to your app">← App</Link>
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="text-[15px] font-semibold">Website</h1>
            <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ${site.enabled ? "bg-accent-tint text-accent" : "bg-ink/[0.06] text-muted"}`}>
              <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${site.enabled ? "bg-accent" : "bg-faint"}`} />
              {site.enabled ? "Live" : "Hidden"}
            </span>
            {draft && <span className="inline-flex items-center rounded-md bg-sand px-2 py-0.5 text-xs font-medium text-ink">Draft</span>}
          </div>
          <nav aria-label="Website" className="flex items-center gap-0.5">
            {other("design", "Design")}
            {draft && other("check", toLook > 0 ? `Check and publish (${toLook})` : "Check and publish")}
            {other("images", "Images")}
            {other("search", "Search")}
            {other("settings", "Settings")}
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {draft ? (
              <DraftAction label="Drop the draft" question="Drop the draft? Visitors keep the live site, and undo brings the draft back." action={discardSiteDraft.bind(null, businessId)} />
            ) : null}
            {site.enabled ? liveUrl && <CopyButton key={liveUrl} text={liveUrl} label="Copy link" /> : previewUrl && <CopyButton key={previewUrl} text={previewUrl} label="Copy preview link" />}
            <a className="btn-ghost px-3 py-1.5 text-sm" href={`/site-preview/${businessId}?v=${draft ? "draft" : "live"}&full=1${editing ? `&page=${editing.id}` : ""}`} target="_blank" rel="noopener noreferrer"><Eye className="h-4 w-4" /> Preview</a>
            {draft ? (
              <Link href={`${base}?view=check`} className="btn-primary px-3 py-1.5 text-sm">Check and publish</Link>
            ) : (
              <form action={save}>
                {site.enabled ? (
                  liveUrl && <a className="btn-ghost px-3 py-1.5 text-sm" href={liveUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Open</a>
                ) : (
                  <button className="btn-primary px-3 py-1.5 text-sm" name="intent" value="publish">Publish</button>
                )}
              </form>
            )}
          </div>
        </header>
        <div className="flex shrink-0 items-center gap-2 border-b border-line bg-card px-4 py-1.5">
          <nav aria-label="Pages" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
            {list.map((p) => (
              <Link key={p.id || "home"} href={pageHref(p.id)} aria-current={p.id === current.id ? "page" : undefined} title={p.slug ? `/${p.slug}` : p.title} className={`shrink-0 rounded-md px-2.5 py-1.5 text-[13px] ${p.id === current.id ? "bg-accent-tint font-medium text-ink" : p.campaign ? "text-faint hover:bg-ink/[0.04] hover:text-ink" : "text-muted hover:bg-ink/[0.04] hover:text-ink"}`}>
                {p.name}
              </Link>
            ))}
          </nav>
          <div className="shrink-0 [&>button]:mt-0">{inDraft(<NewSitePage bp={forBrowser(view)} landingHref={`/b/${businessId}/landing-pages`} />)}</div>
        </div>
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            {inDraft(
              <>
                <div className="flex shrink-0 flex-wrap items-start gap-2 border-b border-line bg-card px-4 py-2">
                  {/* What search engines and link previews show for this page; keyed so each page starts from its own. */}
                  <details key={current.id || "home"} className="group min-w-0 flex-1">
                    <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-2 py-1 text-[13px] hover:bg-ink/[0.03] [&::-webkit-details-marker]:hidden">
                      <span className="min-w-0 flex-1 truncate">
                        <span className="text-muted">In search: </span>
                        <span className="text-ink">{current.title}</span>
                      </span>
                      <span className="shrink-0 text-xs font-medium text-accent group-open:hidden">Edit</span>
                      <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
                    </summary>
                    <form action={savePageSearch.bind(null, businessId, current.id)} className="grid max-w-2xl gap-3 px-2 py-3">
                      <div>
                        <label className="label" htmlFor="page-title">Title</label>
                        <input id="page-title" name="title" className="input" maxLength={80} defaultValue={current.id ? current.title : vsite.title ?? ""} />
                        <p className="mt-1 text-xs text-muted">The app shows the part before “|” as the page’s name.</p>
                      </div>
                      <div>
                        <label className="label" htmlFor="page-description">Description</label>
                        <textarea id="page-description" name="description" className="input min-h-[64px]" maxLength={200} defaultValue={(editing ? editing.description : vsite.description) ?? ""} />
                      </div>
                      <div className="flex justify-end"><button className="btn-primary">Save</button></div>
                    </form>
                  </details>
                  {editing && <div className="[&>div]:mb-0 [&>div]:border-0 [&>div]:py-1"><SitePageMenu key={`menu:${blueprint.version}:${editing.id}`} site={vsite} page={editing} /></div>}
                </div>
                {/* After a setup the AI filled, owners land here: the same reminder the other tabs show. */}
                {aiChecks.length > 0 && !current.id && (
                  <p className="shrink-0 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-[13px]">
                    <span className="font-medium text-ink">Check the words the AI wrote.</span>{" "}
                    <span className="text-muted">It filled {andList(aiChecks)} from your records. Read them over and change anything that isn’t right before you publish.</span>
                  </p>
                )}
                <div className="min-h-0 flex-1">{editor}</div>
              </>,
            )}
            {refresh.length > 0 && <SnapshotRefresher key={blueprint.version} sections={refresh} theme={blueprint.theme} style={site.style} photos={photos} save={saveSiteSnapshot.bind(null, businessId)} />}
          </div>
          <div className="hidden w-[380px] shrink-0 border-l border-line bg-card md:block">
            <SetupAssistant intro={intro} suggestions={suggestions} commentsId="site-comments" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`mx-auto ${tab === "pages" || tab === "preview" ? "max-w-[1760px]" : "max-w-[1400px]"}`}>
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
            {draft && <span className="inline-flex items-center rounded-md bg-sand px-2 py-0.5 text-xs font-medium text-ink">Draft open</span>}
          </div>
          {site && liveUrl ? (
            site.enabled ? (
              <a className="mt-1 block truncate text-sm text-muted underline decoration-line underline-offset-2 hover:text-ink" href={liveUrl} target="_blank" rel="noopener noreferrer">
                {liveUrl.replace(/^https?:\/\//, "")}
              </a>
            ) : (
              // Hidden: the public address shows visitors nothing yet, so it isn't a link.
              <p className="mt-1 truncate text-sm text-muted">
                {liveUrl.replace(/^https?:\/\//, "")} <span className="text-faint">· opens once you publish</span>
              </p>
            )
          ) : (
            <p className="mt-1 max-w-2xl text-sm text-muted">Your website, made from your app. Change a price or your hours in the app and the site changes with it.</p>
          )}
        </div>
        {page && site && liveUrl && (
          <form action={save} className="flex flex-wrap items-center gap-2">
            {site.enabled ? (
              <CopyButton key={liveUrl} text={liveUrl} label="Copy link" />
            ) : (
              // Hidden: the public address shows nothing yet, so the link to share is the private preview link.
              previewUrl && <CopyButton key={previewUrl} text={previewUrl} label="Copy preview link" />
            )}
            {site.enabled ? (
              <a className="btn-ghost px-3 py-2" href={liveUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Open</a>
            ) : (
              // A hidden site isn't public yet: open the whole site full-page as a preview instead.
              <a className="btn-ghost px-3 py-2" href={`/site-preview/${businessId}?v=live&full=1${editing && site.pages?.some((p) => p.id === editing.id) ? `&page=${editing.id}` : ""}`} target="_blank" rel="noopener noreferrer" title="Your website isn’t published yet. This opens a preview only you can see."><Eye className="h-4 w-4" /> Preview</a>
            )}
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
        <div className="max-w-2xl rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">
          <Link href={`${base}/setup`} className="btn-primary">Make your website</Link>
        </div>
      ) : (
        <section>
          <nav className="mb-5 flex gap-6 overflow-x-auto border-b border-line" aria-label="Website">
            <Link href={pageHref(editing?.id ?? "")} className={tabClass(tab === "pages")} aria-current={tab === "pages" ? "page" : undefined}>Pages<span className="num ml-1.5 text-faint">{list.length}</span></Link>
            <Link href={`${base}?view=design`} className={tabClass(tab === "design")} aria-current={tab === "design" ? "page" : undefined}>Design</Link>
            <Link href={`${base}?view=preview${editing ? `&page=${editing.id}` : ""}`} className={tabClass(tab === "preview")} aria-current={tab === "preview" ? "page" : undefined}>Preview</Link>
            {draft && (
              <Link href={`${base}?view=check`} className={tabClass(tab === "check")} aria-current={tab === "check" ? "page" : undefined}>
                Check and publish{toLook > 0 && <span className="num ml-1.5 rounded-full bg-accent px-1.5 text-[11px] text-on-accent">{toLook}</span>}
              </Link>
            )}
            <Link href={`${base}?view=images`} className={tabClass(tab === "images")} aria-current={tab === "images" ? "page" : undefined}>Images</Link>
            <Link href={`${base}?view=search`} className={tabClass(tab === "search")} aria-current={tab === "search" ? "page" : undefined}>Search</Link>
            <Link href={`${base}?view=settings`} className={tabClass(tab === "settings")} aria-current={tab === "settings" ? "page" : undefined}>Settings</Link>
          </nav>

          {tab !== "settings" &&
            tab !== "search" &&
            tab !== "preview" &&
            (draft ? (
              <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line bg-sand/40 px-4 py-3">
                <p className="min-w-0 flex-1 text-[13px]">
                  <span className="font-medium text-ink">Changes are waiting in the preview.</span>{" "}
                  <span className="text-muted">Visitors see the live site until you publish. Started {when.format(new Date(draft.started)).replace(/\.$/, "")}.</span>
                </p>
                <Link href={`${base}?view=preview${editing ? `&page=${editing.id}` : ""}`} className={`${tab === "check" ? "btn-primary" : "btn-ghost"} px-3 py-1.5 text-sm`}>
                  Preview the website
                </Link>
                {tab !== "check" && (
                  <Link href={`${base}?view=check`} className="btn-primary px-3 py-1.5 text-sm">
                    Check and publish
                  </Link>
                )}
                <DraftAction label="Drop the draft" question="Drop the draft? Visitors keep the live site, and undo brings the draft back." action={discardSiteDraft.bind(null, businessId)} />
              </div>
            ) : (
              <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line px-4 py-2.5">
                <p className="min-w-0 flex-1 text-[13px] text-muted">
                  {site.enabled
                    ? "Your website is live. Changes you make here, or ask the assistant for, wait in a preview until you publish them."
                    : "Your website is hidden, so changes here are safe to make. A draft still lets you look over every page before you publish."}
                </p>
                {!site.enabled && <DraftAction label="Start a draft" action={startSiteDraft.bind(null, businessId)} />}
              </div>
            ))}

          {tab !== "settings" && tab !== "search" && aiChecks.length > 0 && (
            <div className="mb-5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[13px]">
              <span className="font-medium text-ink">Check the words the AI wrote.</span>{" "}
              <span className="text-muted">It filled {andList(aiChecks)} from your records. Read them over and change anything that isn’t right before you publish.</span>
            </div>
          )}

          {tab === "design" ? (
            <>
            <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line px-4 py-3">
              <p className="min-w-0 flex-1 text-[13px]">
                <span className="font-medium text-ink">Template: {templateFor(vsite?.template).label}.</span>{" "}
                <span className="text-muted">Try another template and design. The result goes into a draft, so your live site stays as it is until you publish.</span>
              </p>
              <Link href={`${base}/setup`} className="btn-ghost px-3 py-1.5 text-sm">Start again from a template</Link>
            </div>
            <SiteLibrary
              parts={parts.map((p) => ({
                id: p.id,
                label: p.label,
                library: p.library,
                code: sectionCode(view, p),
                usage: (usage[p.library.name] ?? []).map((u) => ({ ...(u.page ? { pageId: u.page.id } : {}), title: u.page?.title ?? "Home page", sections: u.sections })),
              }))}
              style={vsite?.style}
              theme={view.theme}
              site={siteData(view, cat, photos, { booking: !!(blueprint.scheduling && page.enabled) || !!blueprint.business.bookingUrl, contact: true, currency: siteCurrency(view), lists })}
              base={base}
              selected={typeof sp.part === "string" ? sp.part : undefined}
              pageCount={list.length}
              saveStyle={draft ? saveDraftStyle.bind(null, businessId) : saveSiteStyle.bind(null, businessId)}
            />
            </>
          ) : tab === "preview" ? (
            <>
              {!draft && (
                <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line px-4 py-2.5">
                  <p className="min-w-0 flex-1 text-[13px] text-muted">
                    {site.enabled
                      ? "Nothing is waiting to be published. Changes you make wait here until you publish them."
                      : "Your website is hidden, so only you can see it here. Publish it when you’re happy and it opens at its public address."}
                  </p>
                </div>
              )}
              <SitePreview
                key={draft ? `d${draft.rev}` : "live"}
                businessId={businessId}
                pages={list.map((p) => ({ id: p.id, name: p.slug ? `${p.name} (/${p.slug})` : p.name }))}
                initialPage={typeof sp.page === "string" ? sp.page : ""}
                hasDraft={!!draft}
                changed={!!draft && (checkPages.some((p) => p.status !== "same") || draftOtherChanges(blueprint).length > 0)}
                publish={publishPreviewedDraft.bind(null, businessId)}
                editBase={base}
                hidden={!site.enabled}
                shareUrl={previewUrl}
              />
            </>
          ) : tab === "images" ? (
            images ? (
              <SiteImages images={images} upload={siteImageTarget.bind(null, businessId)} add={addWebsitePhotos.bind(null, businessId)} remove={removeWebsitePhoto.bind(null, businessId)} />
            ) : (
              <div className="max-w-2xl rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">Your photos couldn’t be loaded. Try again in a moment.</div>
            )
          ) : tab === "search" ? (
            <SearchPanel businessId={businessId} blueprint={blueprint} home={urls?.home} ownDomain={!!urls && urls.landing("x") !== oneAppUrls(page.slug).landing("x")} />
          ) : tab === "check" ? (
            !draft ? (
              <div className="max-w-2xl rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">There’s no draft open. Start one from Pages to change the website without visitors seeing it.</div>
            ) : (
              checkView
            )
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
                ) : sub === "lists" ? (
                  <SiteListsSettings
                    key={blueprint.version}
                    lists={site.lists ?? []}
                    shown={listCounts}
                    tables={blueprint.tables.filter((t) => !privateTables(blueprint).has(t.id)).map((t) => ({ id: t.id, label: t.label, ...(t.primaryField ? { primary: t.primaryField } : {}), fields: t.fields.map((f) => ({ id: f.id, label: f.label, type: f.type, ...("options" in f && Array.isArray(f.options) ? { options: f.options.map((o) => ({ id: o.id, label: o.label })) } : {}) })) }))}
                    save={saveSiteList.bind(null, businessId)}
                  />
                ) : sub === "tracking" ? (
                  <TrackingSettings key={blueprint.version} tracking={site.tracking} action={saveTracking.bind(null, businessId)} />
                ) : sub === "versions" ? (
                  // Every saved change to the live site; any of them can come back (as a new change, so undo works).
                  <div className="card">
                    <p className="border-b border-line px-5 py-3 text-[13px] text-muted">Each time the live website changed. Putting an older one back keeps your settings and any draft you’re working on.</p>
                    {versions.length ? (
                      <ul className="divide-y divide-line">
                        {versions.map((h, i) => (
                          <li key={h.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm text-ink">{h.summary || "Website change"}</p>
                              <p className="text-xs text-muted">{when.format(new Date(h.at))}{h.source === "ai" ? " · by the assistant" : ""}</p>
                            </div>
                            {i === 0 ? (
                              <span className="text-xs text-muted">Live now</span>
                            ) : (
                              <DraftAction label="Put back" question="Put the live website back the way it was after this change? You can undo it afterwards." action={restoreSiteVersion.bind(null, businessId, h.version)} done="Done." />
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="px-5 py-6 text-sm text-muted">No changes saved yet.</p>
                    )}
                  </div>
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
