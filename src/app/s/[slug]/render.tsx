import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { siteIconUrl } from "@/engine/siteIcon";
import { publicSite, signPhotos } from "@/server/site";
import { catalog as loadCatalog } from "@/booking/service";
import { loadSiteLists, siteListsKey } from "@/engine/siteLists";
import { SiteView } from "@/components/site/SiteView";
import { reminderConsentFor } from "@/server/staffTexts";
import { VisitCounter } from "@/components/site/VisitCounter";
import { ClickTracker } from "@/components/site/ClickTracker";
import { SiteTracking } from "@/components/site/SiteTracking";
import { cssDeclarations, themeFontsHref, themeVars } from "@/theme/theme";
import { demoBlueprint, demoRecords } from "@/demo/salon";
import { memoryBackend } from "@/agent/memoryBackend";
import { stockPhotoUrls } from "@/engine/siteStock";
import { defaultSite, newLandingPage, offerState, siteCode, siteCurrency, sitePhotoPaths, tagline } from "@/engine/site";
import { countVisit, previewContact, submitContact } from "./actions";
import { siteSnapshots } from "@/server/siteSnapshots";
import { tenantDb } from "@/lib/supabase/tenant";
import type { Blueprint, SiteSection } from "@/schema/blueprint";
import { cookies, headers } from "next/headers";
import { HumanCheckProvider } from "@/components/site/useHumanCheck";
import { humanCheckSiteKey } from "@/server/humanCheck";
import { SITE_PREVIEW_COOKIE } from "@/server/sitePreview";
import { SitePreviewBar } from "@/components/site/SitePreviewBar";
import { siteUrls } from "@/engine/siteAddress";
import { siteJsonLd } from "@/engine/seo";

/** The site's data; /s/demo is the sample salon's site, made from its setup (nothing is saved). */
export async function loadSite(slug: string) {
  if (slug === "demo") {
    const base: Blueprint = { ...demoBlueprint, business: { ...demoBlueprint.business, address: "2150 Main St, Vancouver, BC", phone: "604-555-0100" } };
    const site = defaultSite(base);
    // A sample landing page, so /s/demo/<page> shows what one looks like.
    const offer = newLandingPage({ ...base, site }, { title: "New client offer: 20% off your first visit", offer: "Book any service this month and save 20%. Mention this page when you arrive.", slug: "new-client-offer" });
    // …and one whose offer is over, to show what visitors see after the end date.
    const ended = { ...newLandingPage({ ...base, site: { ...site, pages: [offer] } }, { title: "Summer pedicure special", offer: "Pedicures $35 all August.", slug: "summer-special" }), endsOn: "2026-08-31" };
    const bp: Blueprint = { ...base, site: { ...site, pages: [offer, ended] } };
    return { blueprint: bp, businessId: "", slug, preview: false, bookingOn: true, urls: siteUrls(slug, { appUrl: appUrl() }), backend: memoryBackend({ blueprint: bp, records: demoRecords() }).backend, demo: true };
  }
  // A hidden website's private preview link leaves its key in a cookie for this site's pages (proxy.ts).
  const previewKey = (await cookies()).get(SITE_PREVIEW_COOKIE)?.value;
  const s = await publicSite(slug, { previewKey });
  return s ? { ...s, demo: false } : null;
}

type Loaded = NonNullable<Awaited<ReturnType<typeof loadSite>>>;
const pageOf = (s: Loaded, pageSlug?: string) => (pageSlug ? (s.blueprint.site?.pages?.find((p) => p.slug === pageSlug) ?? null) : null);
const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");

/** Where the preview picture is served: the app, or on staging and previews (*.vercel.app) the address in use. */
async function previewBase(): Promise<string> {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").toLowerCase();
  if (/^[a-z0-9.-]+\.vercel\.app$/.test(host)) return `https://${host}`;
  return appUrl();
}

/** True when the visitor is on the site's own address (its own domain or <slug>.SITE_DOMAIN), not /s/<slug> on the app. */
async function onSiteHost(): Promise<boolean> {
  const host = ((await headers()).get("host") ?? "").toLowerCase().split(":")[0];
  const sd = process.env.SITE_DOMAIN?.toLowerCase();
  if (sd && host.endsWith(`.${sd}`)) return true;
  let app = "";
  try {
    app = new URL(appUrl()).hostname;
  } catch {}
  return !!host && host !== app && host !== "localhost" && !host.endsWith(".vercel.app") && !/^[0-9.]+$/.test(host);
}

/** Title, description and the link preview (Instagram, Facebook, WhatsApp, LinkedIn, X) of the home page or a landing page. */
export async function siteMetadata(slug: string, pageSlug?: string): Promise<Metadata> {
  const s = await loadSite(slug);
  if (!s?.blueprint.site) return {};
  const bp = s.blueprint;
  const b = bp.business;
  const page = pageOf(s, pageSlug);
  if (pageSlug && !page) return {};
  const title = page ? page.title : (bp.site!.title ?? b.name);
  const description = page?.description ?? bp.site!.description ?? `${b.name}: ${tagline(bp)}`;
  // Always a preview picture: the page's photo (signed fresh on every ask), else a card with its title,
  // so ChatGPT and social apps never fill a blank preview with a picture from someone else's site.
  const base = s.demo ? "" : await previewBase();
  const image = base ? `${base}/s/${slug}/og${page ? `?page=${page.id}` : ""}` : undefined;
  const url = page ? s.urls.landing(page.slug) : s.urls.home;
  const ended = page && offerState(page, b.timezone).state === "ended";
  return {
    // The business's own tab icon, on every address the site has.
    icons: { icon: appUrl() ? siteIconUrl(appUrl(), slug, bp.version) : `/s/${slug}/icon` },
    title: page ? `${ended ? "Offer ended" : page.title} · ${b.name}` : title,
    description,
    ...(page?.noindex || ended || s.preview ? { robots: { index: false, follow: false } } : {}),
    ...(/^https?:/.test(url) ? { alternates: { canonical: url } } : {}),
    openGraph: { title, description, siteName: b.name, type: "website", ...(/^https?:/.test(url) ? { url } : {}), ...(image ? { images: [{ url: image, width: 1200, height: 630 }] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title, description, ...(image ? { images: [image] } : {}) },
  };
}

/** The home page (no pageSlug) or one landing page of a business's public website. */
export async function SitePageView({ slug, pageSlug }: { slug: string; pageSlug?: string }) {
  const s = await loadSite(slug);
  if (!s?.blueprint.site) notFound();
  const bp = s.blueprint;
  const site = bp.site!;
  const page = pageOf(s, pageSlug);
  if (pageSlug && !page) notFound();
  // After its end date an offer page says so (worked out on every visit), so old posts and ads don't promise it.
  const ended = page && offerState(page, bp.business.timezone).state === "ended";
  // Booking buttons show with Tailor Waves' booking page on, or the business's own booking site (Jane App…).
  const bookable = s.bookingOn || !!bp.business.bookingUrl;
  const endedSections: SiteSection[] = [
    { id: "sec_offer_ended", type: "hero", title: "This offer has ended", subtitle: `Thanks for stopping by — ${page?.title ?? "this offer"} is over. Here’s what ${bp.business.name} has on now.`, ...(bookable ? { cta: "book" as const } : site.contact ? { cta: "contact" as const } : {}) },
    ...(bookable && bp.scheduling ? [{ id: "sec_offer_ended_services", type: "services" as const, title: "Book now" }] : []),
    ...(site.contact ? [{ id: "sec_offer_ended_contact", type: "contact" as const, title: "Get in touch" }] : []),
  ];
  const sections = ended ? endedSections : page ? page.sections : site.sections;
  // Every page's address, for cards, recent work and the menu that link to them.
  const onHost = await onSiteHost();
  const pageLinks = Object.fromEntries((site.pages ?? []).map((p) => [p.id, onHost ? s.urls.landing(p.slug) : `/s/${slug}/${p.slug}`]));
  const [cat, lists] = await Promise.all([bp.scheduling ? loadCatalog(bp, s.backend).catch(() => null) : null, loadSiteLists(bp, s.backend).catch(() => ({}))]);
  const photos = s.demo ? stockPhotoUrls(sitePhotoPaths(bp, cat, lists)) : await signPhotos(s.businessId, sitePhotoPaths(bp, cat, lists));
  const currency = siteCurrency(bp);
  // The contact form's text box (same words as the booking form), when this business can text.
  const textConsent = site.contact && !s.demo ? await reminderConsentFor(s.businessId, bp.business.name).catch(() => null) : null;
  // Custom sections as real HTML (search engines, first paint); the live sections load over them.
  const snapshots = s.demo ? {} : await siteSnapshots(tenantDb(s.businessId, "public"), s.businessId, bp, photos, siteListsKey(lists));
  // Fonts a custom section's design uses, for its snapshot (shadow roots use the page's fonts).
  const sectionFonts = [...new Set(sections.flatMap((x) => (x.type === "custom" ? (x.fonts ?? []) : [])))].filter((f) => /^[A-Za-z0-9 ]{2,40}$/.test(f));
  const theme = bp.theme;
  const vars = themeVars(theme);
  const fonts = themeFontsHref(theme);
  // Search engines: the business as Google reads it (type, address, phone, hours, services, logo,
  // picture). Pictures use the app's own addresses, which sign a fresh photo link on every visit.
  const app = appUrl();
  const ld = siteJsonLd(bp, {
    home: s.urls.home,
    ...(app && bp.business.logo ? { logo: `${app}/s/${slug}/icon?logo=1` } : {}),
    ...(app && (site.image ?? bp.business.cover) ? { image: `${app}/s/${slug}/og` } : {}),
    services: cat?.services.map((x) => ({ name: x.name, price: x.price, description: x.description })) ?? [],
    currency,
  });
  return (
    <>
      {fonts && <link rel="stylesheet" href={fonts} />}
      {sectionFonts.map((f) => <link key={f} rel="stylesheet" href={`https://fonts.googleapis.com/css2?family=${f.replace(/ /g, "+")}:wght@400;500;600;700&display=swap`} />)}
      {Object.keys(vars).length > 0 && <style>{`:root{${cssDeclarations(vars)}}`}</style>}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      {s.preview && <SitePreviewBar />}
      {/* Cloudflare's "sent by a person" check on the contact forms (built-in and custom sections); not in previews or the sample. */}
      <HumanCheckProvider siteKey={site.contact && !s.demo && !s.preview ? await humanCheckSiteKey() : null}>
      <SiteView
        bp={bp}
        sections={sections}
        catalog={cat}
        lists={lists}
        photos={photos}
        bookHref={s.bookingOn ? `/book/${slug}` : null}
        contact={site.contact ? (s.preview ? previewContact : submitContact.bind(null, slug)) : null}
        textConsent={textConsent}
        currency={currency}
        code={siteCode(bp, sections)}
        snapshots={snapshots}
        pageLinks={pageLinks}
        {...(page ? { chrome: ended ? "standard" : (page.chrome ?? "standard"), pageId: page.id, homeHref: onHost ? s.urls.home : `/s/${slug}` } : {})}
      />
      </HumanCheckProvider>
      {/* A preview isn't a visit: no ad pixels, visit counts or click counts. */}
      {!s.demo && !s.preview && <SiteTracking tracking={site.tracking} />}
      {!s.preview && <VisitCounter pageId={page?.id ?? "home"} count={countVisit.bind(null, slug)} />}
      {!s.preview && <ClickTracker slug={slug} pageId={page?.id ?? "home"} />}
    </>
  );
}
