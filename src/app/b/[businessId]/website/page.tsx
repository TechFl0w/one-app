import { revalidatePath } from "next/cache";
import { getBusinessContext } from "@/server/context";
import { ensureBookingPage } from "@/server/bookingPage";
import { ShareBookingLink } from "@/components/booking/ShareBookingLink";
import Link from "next/link";
import { defaultSite, siteCode, siteCurrency, sitePhotoPaths } from "@/engine/site";
import { catalog as loadCatalog } from "@/booking/service";
import { supabaseOwnerBackend } from "@/server/ownerBackend";
import { forBrowser } from "@/server/clientBlueprint";
import { SiteLiveEditor } from "@/components/site/SiteLiveEditor";
import { SiteEditor } from "@/components/site/SiteEditor";
import { signPhotos } from "@/server/site";
import { saveSiteSnapshot, saveTracking, siteImageTarget } from "./actions";
import { TrackingSettings } from "@/components/site/TrackingSettings";
import { staleSnapshots } from "@/server/siteSnapshots";
import { oneAppUrls, siteDomainState, siteUrlsFor } from "@/server/siteDomain";
import { SiteDomainSettings } from "@/components/site/SiteDomainSettings";
import { connectDomain, disconnectDomain } from "./actions";

/** The business's public website: make it, publish it, share it; address and phone for it. */
export default async function WebsiteSettingsPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { businessId } = await params;
  // Words are edited on the page itself by default; "Sections" adds, moves and removes parts, and changes photos.
  const sp = await searchParams;
  const view = sp.view === "sections" ? "sections" : sp.view === "domain" ? "domain" : sp.view === "tracking" ? "tracking" : "page";
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const page = await ensureBookingPage(supabase, businessId, blueprint.business.name).catch(() => null);
  const site = blueprint.site;
  const cat = site && blueprint.scheduling ? await loadCatalog(blueprint, supabaseOwnerBackend(supabase, businessId)).catch(() => null) : null;
  const photos = site ? await signPhotos(businessId, sitePhotoPaths(blueprint, cat)) : {};
  // Custom sections whose static copy (for search engines) is missing or old: the preview saves a new one.
  const stale = page && site ? await staleSnapshots(supabase, businessId, blueprint) : {};
  const base = `/b/${businessId}/website`;
  // Live addresses: the owner's own domain once it works, else One App's.
  const urls = page ? await siteUrlsFor(supabase, businessId) : null;
  const domain = page && view === "domain" ? await siteDomainState(supabase, businessId).catch(() => null) : null;
  // Which page the editors show: the home page, or a landing page (?page=lp_…).
  const editing = typeof sp.page === "string" ? site?.pages?.find((p) => p.id === sp.page) : undefined;
  const q = (v: string) => `${base}?view=${v}${editing ? `&page=${editing.id}` : ""}`;
  const tab = (active: boolean) => `-mb-px border-b-2 px-1 pb-2 text-sm font-medium ${active ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`;

  async function save(form: FormData) {
    "use server";
    const { createClient } = await import("@/lib/supabase/server");
    const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
    const db = await createClient();
    const bp = await getCurrentBlueprint(db, businessId);
    const intent = String(form.get("intent") ?? "save");
    const address = String(form.get("address") ?? "").trim().slice(0, 300);
    const phone = String(form.get("phone") ?? "").trim().slice(0, 40);
    const ops = [];
    if (address !== (bp.business.address ?? "") || phone !== (bp.business.phone ?? "")) {
      ops.push({ op: "updateBusiness" as const, business: { ...(address ? { address } : {}), ...(phone ? { phone } : {}) } });
    }
    if (intent === "make") ops.push({ op: "setSite" as const, site: defaultSite({ ...bp, business: { ...bp.business, ...(address ? { address } : {}), ...(phone ? { phone } : {}) } }) });
    else if (bp.site) {
      const enabled = form.get("enabled") === "on";
      if (enabled !== bp.site.enabled) ops.push({ op: "setSite" as const, site: { ...bp.site, enabled } });
    }
    if (ops.length) await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: intent === "make" ? "Make the website" : "Website settings", ops });
    revalidatePath(`/b/${businessId}`, "layout");
  }

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Website</h1>
      <p className="mb-5 mt-1 max-w-2xl text-sm text-muted">Your main website, made from your app: services and prices, team, opening hours, booking and a contact form. Change a price in the app and it changes on the site.</p>
      {!page ? (
        <div className="max-w-2xl rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">Only owners and admins can change the website.</div>
      ) : (
        <form action={save} className="card max-w-2xl">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Publishing & details</h2>
          <div className="space-y-4 p-5">
          {site ? (
            <>
              <div>
                <p className="label">Your website</p>
                <ShareBookingLink url={urls!.home} />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="enabled" defaultChecked={site.enabled} className="h-4 w-4 accent-[var(--accent)]" />
                Published (anyone with the link can see it)
              </label>
              <p className="rounded-md border border-line-soft bg-ground px-3 py-2 text-[13px] text-muted">
                Click the words on the page below to change them, use Sections for photos and parts, or ask the assistant — “make the hero photo the grooming table”, “add a winter special banner”. Comment lets you click anything on the page and say what to change there.
              </p>
            </>
          ) : (
            <p className="text-sm">You don’t have a website yet. We’ll make the first version from your setup — you can change everything after.</p>
          )}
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
          <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3">
            {site ? (
              <>
                <a className="btn-ghost" href={urls!.home} target="_blank" rel="noopener noreferrer">Open the website</a>
                <button className="btn-primary" name="intent" value="save">Save</button>
              </>
            ) : (
              <button className="btn-primary" name="intent" value="make">Make my website</button>
            )}
          </div>
        </form>
      )}
      {page && site && (
        <section className="mt-6">
          <nav className="mb-4 flex gap-5 border-b border-line" aria-label="Edit the website">
            <Link href={q("page")} className={tab(view === "page")} aria-current={view === "page" ? "page" : undefined}>On the page</Link>
            <Link href={q("sections")} className={tab(view === "sections")} aria-current={view === "sections" ? "page" : undefined}>Sections</Link>
            <Link href={`/b/${businessId}/landing-pages`} className={tab(false)}>Landing pages{site.pages?.length ? <span className="num ml-1.5 text-faint">{site.pages.length}</span> : null}</Link>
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
              {editing && <a className="ml-auto text-[13px] text-accent underline" href={urls!.landing(editing.slug)} target="_blank" rel="noopener noreferrer">Open /{editing.slug}</a>}
            </div>
          )}
          {view === "tracking" ? (
            <TrackingSettings key={blueprint.version} tracking={site.tracking} action={saveTracking.bind(null, businessId)} />
          ) : view === "domain" ? (
            <SiteDomainSettings state={domain} oneAppUrl={oneAppUrls(page.slug).home} connect={connectDomain.bind(null, businessId)} disconnect={disconnectDomain.bind(null, businessId)} />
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
