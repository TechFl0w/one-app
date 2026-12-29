"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, File, Files, ImagePlus, Loader2, MessageSquareText, Monitor, Smartphone, Sparkles, X } from "lucide-react";
import type { SiteFill, SiteFilled } from "@/engine/siteFill";
import type { Catalog } from "@/booking/service";
import type { Blueprint } from "@/schema/blueprint";
import { askAssistant } from "@/components/chat/askAssistant";
import { logoShapeFor } from "@/engine/imageSize";
import { DEFAULT_PARTS, SITE_PARTS, startLists, type SiteExtra, type SiteKind, type SiteLists, type SitePart } from "@/engine/siteStart";
import { importDetails, importPictures, importSections, type SiteImport } from "@/engine/siteImport";
import { STANDARD_PAGES, layoutOf, type SiteLayout } from "@/engine/siteOldPages";
import type { SiteSetupState } from "@/engine/siteSetupState";
import { onSetupEditedByAssistant, registerSiteSetup } from "@/components/chat/siteSetupBridge";
import { MAX_ITEMS } from "./SectionItems";
import { allStockPhotoUrls, stockSetFor, stockUrl } from "@/engine/siteStock";
import { toWebImage } from "@/lib/heic";
import {
  SITE_BACKGROUNDS,
  SITE_BUTTONS,
  SITE_COLOURS,
  SITE_CORNERS,
  SITE_FONT_PAIRS,
  SITE_TEMPLATES,
  buildSite,
  partsWith,
  designTheme,
  readableAccent,
  recommendedTemplate,
  startWords,
  templateFor,
  type SiteDesign,
  type SiteSetupChoice,
  type SiteTemplateId,
  type SiteWords,
} from "@/engine/siteTemplates";
import { readableOn } from "@/theme/theme";
import { cleanBookingUrl } from "@/engine/bookingLinks";
import { SitePreviewFrame } from "./SitePreviewFrame";
import { SiteView } from "./SiteView";
import { WebsiteImport } from "./WebsiteImport";
import type { SavedImport } from "@/server/websiteImport";

type Img = { path: string; name: string };
type Upload = (name: string, size: number, mime: string) => Promise<{ path: string; url: string } | { error: string }>;

const STEPS = ["Template", "Design"] as const;
const noContact = async () => ({ message: "This is a preview. The form works on your live website." });
const fontsHref = `https://fonts.googleapis.com/css2?${[...new Set(SITE_FONT_PAIRS.flatMap((f) => [f.heading, f.body]))].filter((f) => f !== "Inter").map((f) => `family=${f.replace(/ /g, "+")}:wght@500;600`).join("&")}&display=swap`;

/**
 * Website › setup, in three steps: pick a template (each shown with the business's own name,
 * services and team), then the design (colour, background, fonts, corners, logo and photos) with a
 * live preview on a computer or a phone, then the words and parts. Build makes the whole website
 * from it: hidden until published, or as a draft when there's a live website already.
 */
export function SiteSetup({ businessId, bp, catalog, photos, bookHref, currency, likely, parts: baseParts, own, existing, upload, build, copyPhotos, fill, after, saved }: {
  businessId: string;
  bp: Blueprint;
  catalog: Catalog | null;
  photos: Record<string, string>;
  bookHref: string | null;
  currency: string;
  likely: SiteKind;
  /** Which parts can work for this business (live parts need the app's data behind them). */
  parts: Record<SitePart, boolean>;
  /** The design the business already has (its colours carry over). */
  own: SiteDesign | null;
  /** There's a website already: the result goes into a draft. */
  existing: boolean;
  upload: Upload;
  build: (choice: unknown) => Promise<{ ok?: boolean; message?: string; draft?: boolean }>;
  /** Copies pictures kept from the owner's current website into the website's folder. */
  copyPhotos?: (urls: string[]) => Promise<({ path: string; name: string; url: string } | null)[] | { error: string }>;
  /** Fills the setup from the business's own records with AI (free setup, capped per site). */
  fill?: () => Promise<{ ok: true; fill: SiteFill; urls: Record<string, string> } | { ok: false; message: string }>;
  /** Where to go once a new website is built (setup's website step), instead of Website. */
  after?: string;
  /** Their current website as read in onboarding (photos already copied): a new website starts from it. */
  saved?: SavedImport;
}) {
  const router = useRouter();
  const services = useMemo(() => (catalog?.services ?? []).map((s) => s.name), [catalog]);
  const [step, setStep] = useState(0);
  const [template, setTemplate] = useState<SiteTemplateId>(recommendedTemplate(likely));
  const designOf = (id: SiteTemplateId): SiteDesign => ({ ...templateFor(id).design, ...(own ? { accent: own.accent } : {}) });
  const [design, setDesign] = useState<SiteDesign>(own ?? designOf(template));
  // The kind of website follows from what the business is (bookings, a business site, or one person's work): never asked.
  // Filling from the records can pick another kind that fits better (a channel's own content: a creator site).
  const [kind, setKind] = useState<SiteKind>(likely);
  // What the AI took from the business's own records: its words, titles and pictures for the starter parts.
  const [filled, setFilled] = useState<SiteFilled | null>(null);
  const [filling, setFilling] = useState<"idle" | "busy" | "done" | "off">("idle");
  const [fillNote, setFillNote] = useState<string | null>(null);
  // What the owner kept from their current website: its services, people, questions and hours.
  const [imported, setImported] = useState<SiteImport | null>(null);
  // Copies of their site's pictures in the website folder, by their address on the old site.
  const [images, setImages] = useState<Record<string, { path: string; name: string }>>({});
  const extra = useMemo<SiteExtra | undefined>(() => (imported ? { ...importSections(imported, (u) => (u ? images[u] : undefined)), ...(imported.hours && !bp.scheduling ? { hours: imported.hours } : {}) } : undefined), [imported, images, bp.scheduling]);
  const parts = useMemo(() => (extra ? partsWith(bp, extra) : baseParts), [bp, extra, baseParts]);
  const startParts = (k: SiteKind): SitePart[] => DEFAULT_PARTS[k].filter((p) => parts[p]);
  // The stock photos that fit the business, shown until the owner adds their own.
  const stock = useMemo(() => stockSetFor(bp), [bp]);
  const stockPhotos = useMemo(() => allStockPhotoUrls(), []);
  const [picked, setPicked] = useState<SitePart[]>(startParts(likely));
  const [words, setWords] = useState<SiteWords>(startWords(bp, likely, services));
  // The questions, service cards and recent work, as the owner edits them here.
  const [lists, setLists] = useState<Required<SiteLists>>(() => startLists(bp));
  const liveServices = !!bp.scheduling;
  const [address, setAddress] = useState(bp.business.address ?? "");
  const [phone, setPhone] = useState(bp.business.phone ?? "");
  // Booking on another site (Jane App, Calendly…): every Book button opens it.
  const [bookingUrl, setBookingUrl] = useState(bp.business.bookingUrl ?? "");
  const booking = cleanBookingUrl(bookingUrl);
  const [logo, setLogo] = useState<Img | null>(null);
  const [logoShape, setLogoShape] = useState<LogoShape | undefined>(bp.business.logoShape);
  /** A new logo: square or wide, read from the picture itself (the owner can change it). */
  const takeLogo = (img: Img, src: string | undefined) => {
    setLogo(img);
    if (src) void logoShapeOf(src).then((s) => s && setLogoShape((cur) => (s === "wide" ? "wide" : cur === "wide" ? undefined : cur)));
  };
  const [cover, setCover] = useState<Img | null>(null);
  const [gallery, setGallery] = useState<Img[]>([]);
  const [local, setLocal] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [device, setDevice] = useState<"computer" | "phone">("computer");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, run] = useTransition();

  // Service cards are only the owner's own when the services aren't live from bookings.
  // Everything else that fits is built too, hidden from visitors: the owner shows it on the page with one click.
  const offParts = SITE_PARTS.map((p) => p.id).filter((p) => parts[p] && !picked.includes(p));
  // Pages of their current website made again as pages of their own (all of them unless the owner unticks some).
  const [ownPages, setOwnPages] = useState<string[] | null>(null);
  // One page, or a full website (a page for each part, with a few of each on the home page).
  const [layout, setLayout] = useState<SiteLayout>(existing ? layoutOf(bp.site?.draft?.site ?? bp.site) : saved ? "pages" : "one");
  const oldPages = imported?.pages ?? [];
  const keptPages = layout === "one" ? [] : oldPages.length ? oldPages.filter((p) => !ownPages || ownPages.includes(p.kind)) : STANDARD_PAGES;
  const choice: SiteSetupChoice = { template, design, kind, ...(filled ? { filled } : {}), parts: picked, ...(offParts.length ? { hidden: offParts } : {}), words, lists: liveServices ? { faq: lists.faq, work: lists.work } : lists, ...(cover ? { cover } : {}), ...(gallery.length ? { gallery } : {}), ...(extra ? { extra } : {}), ...(keptPages.length ? { pages: keptPages.map((p) => ("image" in p && p.image && images[p.image] ? { ...p, photo: images[p.image] } : p)) } : {}) };
  // The assistant sees this setup while it's open, and can change it (it shows here at once).
  const latest = useRef<SiteSetupState | null>(null);
  useEffect(() => {
    latest.current = { step: step + 1, words, parts: picked, available: SITE_PARTS.map((p) => p.id).filter((p) => parts[p]), lists, liveServices };
  });
  useEffect(() => registerSiteSetup(() => latest.current!), []);
  useEffect(
    () =>
      onSetupEditedByAssistant((s) => {
        setWords(s.words);
        setPicked(s.parts);
        setLists(s.lists);
        // The owner sees the change in the preview beside the design.
        setStep(1);
      }),
    [],
  );
  /** The business as the website will show it, with what was typed, uploaded or kept here. */
  const found = imported ? importDetails(imported) : null;
  const business = {
    ...bp.business,
    ...(address.trim() ? { address: address.trim() } : {}),
    ...(phone.trim() ? { phone: phone.trim() } : {}),
    ...(logo ? { logo } : {}),
    ...(logoShape ? { logoShape } : {}),
    ...("url" in booking && booking.url ? { bookingUrl: booking.url } : {}),
    ...(found?.email && !bp.business.email ? { email: found.email } : {}),
    ...(found?.socials?.length && !bp.business.socials?.length ? { socials: found.socials } : {}),
  };
  const allPhotos = { ...stockPhotos, ...photos, ...local };
  const preview = (c: SiteSetupChoice) => {
    const base = { ...bp, business };
    const site = { ...buildSite(base, c), enabled: true };
    return { bp: { ...base, site, theme: designTheme(c.design, bp.theme) } as Blueprint, sections: site.sections, links: Object.fromEntries((site.pages ?? []).map((pg) => [pg.id, "#"])) };
  };
  const view = (c: SiteSetupChoice) => {
    const p = preview(c);
    return <SiteView bp={p.bp} sections={p.sections} catalog={catalog} photos={allPhotos} bookHref={bookHref} contact={noContact} currency={currency} pageLinks={p.links} />;
  };

  const pickTemplate = (id: SiteTemplateId) => {
    setTemplate(id);
    setDesign(designOf(id));
  };

  /** Uploads a photo to the business's website folder; shown here from the file itself. */
  const put = async (file: File, what: string): Promise<Img | null> => {
    setMsg(null);
    setBusy(what);
    try {
      // iPhone photos (HEIC) become JPEGs first, so every browser can show them.
      const f = await toWebImage(file);
      const t = await upload(f.name, f.size, f.type);
      if ("error" in t) throw new Error(t.error);
      const r = await fetch(t.url, { method: "PUT", body: f, headers: { "content-type": f.type } }).catch(() => null);
      if (!r?.ok) throw new Error("Couldn’t upload the photo. Try again.");
      setLocal((m) => ({ ...m, [t.path]: URL.createObjectURL(f) }));
      return { path: t.path, name: f.name.slice(0, 255) };
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Couldn’t upload the photo.");
      return null;
    } finally {
      setBusy(null);
    }
  };

  /** Uses what the owner kept from their current website: words, details and lists (photos below). */
  const takeImport = (kept: SiteImport, files: Record<string, { path: string; name: string }> = {}) => {
    setImported(kept);
    setImages(files);
    setWords((w) => ({ headline: kept.name || w.headline, line: kept.tagline || w.line, about: kept.about || w.about }));
    // Their questions and service cards (with each service's own photo and points) become the lists they edit here.
    const sec = importSections(kept, (u) => (u ? files[u] : undefined));
    setLists((l) => ({
      ...l,
      ...(sec.faq?.length ? { faq: sec.faq.slice(0, MAX_ITEMS).map((i) => ({ title: i.title, text: i.text })) } : {}),
      ...(sec.services?.length && !liveServices ? { services: sec.services.slice(0, MAX_ITEMS).map((i) => ({ ...i })) } : {}),
    }));
    if (kept.address) setAddress(kept.address);
    if (kept.phone) setPhone(kept.phone);
    // Their online booking found on the current site (Jane App…): the Book buttons open it, unless one's typed already.
    if (kept.booking) setBookingUrl((b) => b || kept.booking!);
    setPicked((p) => [...new Set<SitePart>([...p, ...(kept.services?.length ? (["services"] as SitePart[]) : []), ...(kept.faq?.length ? (["faq"] as SitePart[]) : []), ...(kept.hours ? (["hours"] as SitePart[]) : [])])]);
  };
  /** Uses what the owner kept from their current website, and copies its photos. */
  const applyImport = async (kept: SiteImport) => {
    setMsg(null);
    takeImport(kept);
    const urls = importPictures(kept);
    if (!urls.length || !copyPhotos) return;
    setBusy("import");
    try {
      const got = await copyPhotos(urls);
      if ("error" in got) throw new Error(got.error);
      const files: Record<string, { path: string; name: string }> = {};
      urls.forEach((u, i) => {
        const c = got[i];
        if (c) files[u] = { path: c.path, name: c.name };
      });
      takeImport(kept, files);
      const logoCopy = kept.logo ? got[urls.indexOf(kept.logo)] : null;
      const pics = (kept.photos ?? []).map((u) => got[urls.indexOf(u)]).filter((x): x is { path: string; name: string; url: string } => !!x);
      setLocal((m) => ({ ...m, ...Object.fromEntries(got.filter((x): x is { path: string; name: string; url: string } => !!x?.url).map((x) => [x.path, x.url])) }));
      if (logoCopy) takeLogo({ path: logoCopy.path, name: logoCopy.name }, logoCopy.url);
      if (pics[0]) setCover({ path: pics[0].path, name: pics[0].name });
      if (pics.length > 1) setGallery(pics.slice(1, 25).map((x) => ({ path: x.path, name: x.name })));
      if (got.some((g) => !g)) setMsg("Some photos couldn’t be copied from your website. You can add them yourself in the next step.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Couldn’t copy the photos.");
    } finally {
      setBusy(null);
    }
  };

  /** What the setup held before the fill, so the owner can go back to the usual parts. */
  const beforeFill = useRef<{ kind: SiteKind; picked: SitePart[]; words: SiteWords; lists: Required<SiteLists>; cover: Img | null; gallery: Img[] } | null>(null);
  /** Fills the setup from the business's own records: parts that fit, words from its records, its own pictures. */
  const fillFromRecords = async () => {
    if (!fill || filling === "busy") return;
    setFilling("busy");
    setFillNote(null);
    try {
      const r = await fill();
      if (!r.ok) {
        setFilling("off");
        setFillNote(r.message);
        return;
      }
      const f = r.fill;
      beforeFill.current ??= { kind, picked, words, lists, cover, gallery };
      setKind(f.kind);
      setPicked(f.parts);
      setWords(f.words);
      setLists((l) => ({ faq: f.lists.faq.length ? f.lists.faq : l.faq, services: liveServices ? l.services : f.lists.services, work: f.lists.work }));
      if (f.cover) setCover(f.cover);
      if (f.gallery.length) setGallery(f.gallery);
      setLocal((m) => ({ ...m, ...r.urls }));
      setFilled(f.filled);
      setFilling("done");
      const own = new Set([f.cover?.path, f.filled.aboutImage?.path, ...f.gallery.map((g) => g.path), ...f.lists.work.map((w) => w.image?.path)].filter(Boolean)).size;
      setFillNote(`Filled from your records: ${f.parts.length} parts${own ? `, ${own} of your own ${own === 1 ? "picture" : "pictures"}` : ""}. The AI wrote the words, so they’re marked for you to check before you publish.`);
    } catch {
      setFilling("off");
      setFillNote("Couldn’t fill the website from your records just now. It starts from the usual parts.");
    }
  };
  const undoFill = () => {
    const b = beforeFill.current;
    if (!b) return;
    setKind(b.kind);
    setPicked(b.picked);
    setWords(b.words);
    setLists(b.lists);
    setCover(b.cover);
    setGallery(b.gallery);
    setFilled(null);
    setFilling("idle");
    setFillNote(null);
    beforeFill.current = null;
  };
  // A brand-new website (no current site to read) fills itself from the records once, on arrival.
  const autoFilled = useRef(false);
  useEffect(() => {
    if (autoFilled.current || !fill || existing || saved) return;
    autoFilled.current = true;
    void fillFromRecords();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  const fillCard = fill ? (
    <div className="flex flex-wrap items-start gap-3 rounded-lg border border-line bg-card px-4 py-3 text-sm">
      {filling === "busy" ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-muted" /> : <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-accent" />}
      <div className="min-w-0 flex-1">
        <p className="font-medium">{filling === "busy" ? "Filling your website from your records…" : filling === "done" ? "Filled from your records" : "Fill it from your records"}</p>
        <p className="mt-0.5 text-[13px] text-muted" role="status">
          {filling === "busy" ? "The AI picks the parts that fit, writes the words from your records and picks your own pictures. This takes about half a minute." : fillNote ?? "The AI picks the parts that fit your business, writes the words from your records and uses your own pictures instead of stock ones."}
        </p>
      </div>
      {filling === "done" ? (
        <button type="button" className="btn-ghost px-3 py-1.5 text-[13px]" onClick={undoFill}>Use the usual parts</button>
      ) : filling !== "busy" ? (
        <button type="button" className={`${filling === "off" ? "btn-ghost" : "btn-primary"} px-3 py-1.5 text-[13px]`} onClick={() => void fillFromRecords()}>{filling === "off" ? "Try again" : "Fill from my records"}</button>
      ) : null}
    </div>
  ) : null;

  // A new website starts from what onboarding read on their current one (its photos already copied).
  const fromSaved = useRef(false);
  /* eslint-disable react-hooks/set-state-in-effect -- once, on arrival: the reading kept at onboarding */
  useEffect(() => {
    // Starting again from a template too: their own photos and words, not stock ones.
    if (!saved || fromSaved.current) return;
    fromSaved.current = true;
    takeImport(saved.imported, saved.images ?? {});
    if (saved.logo) takeLogo(saved.logo, photos[saved.logo.path]);
    if (saved.photos[0]) setCover(saved.photos[0]);
    if (saved.photos.length > 1) setGallery(saved.photos.slice(1, 25));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const make = () =>
    run(async () => {
      setMsg(null);
      const r = await build({ ...choice, layout, pages: keptPages.map((p) => p.kind), ...(logo ? { logo } : {}), ...(logoShape ? { logoShape } : {}), address, phone, bookingUrl, ...(imported ? { imported, images } : {}) });
      if (!r.ok) {
        setMsg(r.message ?? "Couldn’t make the website.");
        return;
      }
      // Straight onto the page, to change words and parts where they are.
      router.push(after && !r.draft ? after : `/b/${businessId}/website`);
      router.refresh();
    });

  const viaAssistant = (message: string) => {
    if (!askAssistant({ message, draft: true })) setMsg("Open the assistant (bottom right) and tell it about your website.");
  };

  const accent = readableAccent(design.accent);
  const ground = (SITE_BACKGROUNDS.find((b) => b.id === design.background) ?? SITE_BACKGROUNDS[0]).colors.ground;
  const shownText = design.text ? readableOn(design.text, ground) : null;
  const theme = designTheme(design, bp.theme);
  const tpl = templateFor(template);

  const stepper = (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" aria-label="Steps">
      {STEPS.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          {i > 0 && <span aria-hidden className="h-px w-6 bg-line" />}
          <button type="button" disabled={i > step} onClick={() => setStep(i)} aria-current={i === step ? "step" : undefined} className={`flex items-center gap-2 rounded-md px-1.5 py-1 ${i === step ? "font-medium text-ink" : i < step ? "text-muted hover:text-ink" : "text-faint"}`}>
            <span className={`num flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${i < step ? "bg-accent text-on-accent" : i === step ? "border border-accent text-accent" : "border border-line"}`}>{i < step ? <Check className="h-3 w-3" /> : i + 1}</span>
            {s}
          </button>
        </li>
      ))}
    </ol>
  );

  const previewPane = (
    <div className="min-w-0 lg:sticky lg:top-4 lg:self-start">
      <div className="mb-2 flex items-center gap-2">
        <p className="text-xs font-medium text-muted">Preview with your real details</p>
        <div className="ml-auto flex rounded-md border border-line p-0.5" role="radiogroup" aria-label="Preview on">
          {(["computer", "phone"] as const).map((d) => (
            <button key={d} type="button" role="radio" aria-checked={device === d} onClick={() => setDevice(d)} className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs ${device === d ? "bg-accent-tint font-medium text-ink" : "text-muted hover:text-ink"}`}>
              {d === "computer" ? <Monitor className="h-3.5 w-3.5" /> : <Smartphone className="h-3.5 w-3.5" />}
              {d === "computer" ? "Computer" : "Phone"}
            </button>
          ))}
        </div>
      </div>
      <div className={`overflow-hidden rounded-lg border border-line bg-card shadow-sm ${device === "phone" ? "mx-auto max-w-[390px]" : ""}`}>
        {device === "computer" ? (
          <SitePreviewFrame key="computer" theme={theme} width={1280} height={860} label="Your website on a computer">{view(choice)}</SitePreviewFrame>
        ) : (
          <SitePreviewFrame key="phone" theme={theme} width={390} height={760} label="Your website on a phone">{view(choice)}</SitePreviewFrame>
        )}
      </div>
    </div>
  );

  const nav = (next: string | null) => (
    <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
      {step > 0 && (
        <button type="button" className="btn-ghost px-3 py-2" onClick={() => setStep(step - 1)}>
          <ChevronLeft className="h-4 w-4" /> Back
        </button>
      )}
      {msg && <p role="status" className="min-w-0 flex-1 text-sm text-red-700">{msg}</p>}
      <span className="ml-auto" />
      {next ? (
        <>
          {/* Everything already fits the business: the owner can build straight away and change it on the page. */}
          <button type="button" className="btn-ghost px-3 py-2" disabled={pending || !!busy} onClick={make}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            {pending ? "Building…" : "Build it now"}
          </button>
          <button type="button" className="btn-primary" onClick={() => setStep(step + 1)}>{next}</button>
        </>
      ) : (
        <button type="button" className="btn-primary" disabled={pending || !!busy} onClick={make}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          {pending ? "Building your website…" : existing && bp.site?.enabled ? "Build it as a draft" : existing ? "Build it again" : "Build my website"}
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      <link rel="stylesheet" href={fontsHref} />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {stepper}
        {existing && bp.site?.enabled && <p className="text-[13px] text-muted">Your live website stays as it is. The new one goes into a draft for you to check and publish.</p>}
      </div>

      {fillCard}

      {step === 0 ? (
        <section className="space-y-4">
          {saved && imported === saved.imported && (
            <div className={`rounded-lg border px-4 py-3 text-sm ${saved.website === "failed" ? "border-amber-500/40 bg-amber-500/10" : "border-line bg-card"}`}>
              {saved.website === "failed" && <p className="font-medium">We couldn’t make your website from {hostOf(saved.imported.url)} when you signed up{saved.problem ? `: ${saved.problem.replace(/\.$/, "")}` : ""}.</p>}
              <p className={saved.website === "failed" ? "mt-1 text-muted" : "text-muted"}>
                Filled in from {hostOf(saved.imported.url)}: {importedSummary(saved)}. Change anything below, or read another website.
              </p>
            </div>
          )}
          <WebsiteImport businessId={businessId} used={imported} onUse={(k) => void applyImport(k)} start={!saved && bp.business.website ? bp.business.website : undefined} />
          {busy === "import" && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin" /> Copying your photos…</p>}
          <div>
            <h2 className="text-[17px] font-semibold">Pick a template</h2>
            <p className="mt-1 text-sm text-muted">Each one is shown with your own name{services.length ? ", services" : ""}{catalog?.practitioners.length ? " and team" : ""}. You choose the colours, fonts and photos next.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Template">
            {SITE_TEMPLATES.map((t) => {
              const on = t.id === template;
              const d = designOf(t.id);
              return (
                <button key={t.id} type="button" role="radio" aria-checked={on} onClick={() => pickTemplate(t.id)} className={`group overflow-hidden rounded-lg border bg-card text-left transition-colors ${on ? "border-accent ring-2 ring-accent" : "border-line hover:border-accent"}`}>
                  <div className="pointer-events-none border-b border-line" aria-hidden>
                    <SitePreviewFrame still theme={designTheme(d, bp.theme)} width={1280} height={960} label={`${t.label} template`}>{view({ ...choice, template: t.id, design: d })}</SitePreviewFrame>
                  </div>
                  <div className="flex items-start gap-3 p-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 text-sm font-semibold">
                        {t.label}
                        {t.id === recommendedTemplate(likely) && <span className="rounded bg-accent-tint px-1.5 py-0.5 text-[11px] font-medium text-accent">Suggested</span>}
                      </p>
                      <p className="mt-0.5 text-[13px] text-muted">{t.hint}</p>
                    </div>
                    <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${on ? "border-accent bg-accent text-on-accent" : "border-line"}`}>{on && <Check className="h-3 w-3" />}</span>
                  </div>
                </button>
              );
            })}
          </div>
          <div>
            <h2 className="text-[17px] font-semibold">One page or a full website</h2>
            <p className="mt-1 text-sm text-muted">You can change this later.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Pages">
            {LAYOUTS.map((l) => {
              const on = l.id === layout;
              return (
                <button key={l.id} type="button" role="radio" aria-checked={on} onClick={() => setLayout(l.id)} className={`flex items-start gap-3 rounded-lg border bg-card p-3.5 text-left ${on ? "border-accent ring-2 ring-accent" : "border-line hover:border-accent"}`}>
                  <l.icon className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{l.label}</span>
                    <span className="mt-0.5 block text-[13px] text-muted">{l.hint}</span>
                  </span>
                  <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${on ? "border-accent bg-accent text-on-accent" : "border-line"}`}>{on && <Check className="h-3 w-3" />}</span>
                </button>
              );
            })}
          </div>
          {layout === "pages" && (
            <div className="rounded-lg border border-line bg-card px-4 py-3">
              {oldPages.length > 0 ? (
                <>
                  <p className="text-sm font-medium">Pages from {hostOf(imported!.url)}</p>
                  <p className="mt-0.5 text-[13px] text-muted">Each ticked page gets its own place in the menu, at the same address as now. Unticked: it stays on the home page only.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {oldPages.map((p) => {
                      const on = keptPages.includes(p);
                      return (
                        <label key={p.kind} className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm ${on ? "border-accent bg-accent-tint" : "border-line text-muted hover:border-accent"}`}>
                          <input type="checkbox" className="accent-[var(--accent)]" checked={on} onChange={() => setOwnPages((cur) => { const now = cur ?? oldPages.map((x) => x.kind); return on ? now.filter((k) => k !== p.kind) : [...now, p.kind]; })} />
                          {p.label} <span className="num text-xs text-faint">/{p.slug}</span>
                        </label>
                      );
                    })}
                  </div>
                </>
              ) : (
                <p className="text-[13px] text-muted">A page each for {STANDARD_PAGES.map((p) => p.label).join(", ")}, where your website has that part.</p>
              )}
            </div>
          )}
          <p className="text-[13px] text-muted">
            Have a design in mind?{" "}
            <button type="button" className="font-medium text-accent hover:underline" onClick={() => viaAssistant("Make my website look like the design I’m attaching: ")}><ImagePlus className="mr-1 inline h-3.5 w-3.5" />Show the assistant a picture</button>{" "}
            or{" "}
            <button type="button" className="font-medium text-accent hover:underline" onClick={() => viaAssistant("Make my website. It’s for ")}><MessageSquareText className="mr-1 inline h-3.5 w-3.5" />describe it</button>.
          </p>
          {nav(`Next: design the ${tpl.label} template`)}
        </section>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
          <section className="space-y-5">
            <>
                <div>
                  <h2 className="text-[17px] font-semibold">Design it</h2>
                  <p className="mt-1 text-sm text-muted">For your website and booking page. The app itself keeps the Tailor Waves look.</p>
                </div>
                <Field label="Colour">
                  <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Colour">
                    {SITE_COLOURS.map((c) => (
                      <button key={c.hex} type="button" role="radio" aria-checked={design.accent.toUpperCase() === c.hex} aria-label={c.label} title={c.label} onClick={() => setDesign({ ...design, accent: c.hex })} className={`h-8 w-8 rounded-full border-2 ${design.accent.toUpperCase() === c.hex ? "border-ink" : "border-transparent"}`} style={{ background: c.hex }} />
                    ))}
                    <label className="relative flex h-8 items-center gap-1.5 rounded-full border border-line px-2.5 text-xs text-muted hover:border-accent" title="Any colour">
                      <span className="h-4 w-4 rounded-full border border-line" style={{ background: design.accent }} />
                      Other
                      <input type="color" className="absolute inset-0 cursor-pointer opacity-0" value={design.accent} onChange={(e) => setDesign({ ...design, accent: e.target.value.toUpperCase() })} aria-label="Pick any colour" />
                    </label>
                  </div>
                  {accent !== design.accent.toUpperCase() && <p className="mt-2 text-xs text-muted">Made a little darker, so white text on your buttons stays easy to read.</p>}
                </Field>
                <Field label="Background">
                  <Choices label="Background" value={design.background} onPick={(v) => setDesign({ ...design, background: v })} options={SITE_BACKGROUNDS.map((b) => ({ id: b.id, label: b.label, swatch: b.colors.ground }))} />
                </Field>
                <Field label="Fonts">
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Fonts">
                    {SITE_FONT_PAIRS.map((f) => (
                      <button key={f.id} type="button" role="radio" aria-checked={design.fonts === f.id} onClick={() => setDesign({ ...design, fonts: f.id })} className={`rounded-md border px-3 py-2 text-left ${design.fonts === f.id ? "border-accent bg-accent-tint" : "border-line hover:border-accent"}`}>
                        <span className="block truncate text-[17px] font-semibold leading-tight" style={{ fontFamily: `"${f.heading}", serif` }}>{f.label}</span>
                        <span className="block truncate text-[11px] text-muted" style={{ fontFamily: `"${f.body}", sans-serif` }}>{f.heading === f.body ? f.heading : `${f.heading} and ${f.body}`}</span>
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Corners">
                  <Choices label="Corners" value={design.corners} onPick={(v) => setDesign({ ...design, corners: v })} options={SITE_CORNERS.map((c) => ({ id: c.id, label: c.label, radius: c.radius }))} />
                </Field>
                <Field label="Text colour">
                  <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Text colour">
                    <button type="button" role="radio" aria-checked={!design.text} onClick={() => { const { text: _t, ...rest } = design; void _t; setDesign(rest); }} className={`rounded-full border px-3 py-1.5 text-xs ${!design.text ? "border-accent bg-accent-tint font-medium" : "border-line hover:border-accent"}`}>Automatic</button>
                    <label className={`relative flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs ${design.text ? "border-accent bg-accent-tint font-medium" : "border-line text-muted hover:border-accent"}`} title="Pick a text colour">
                      <span className="h-4 w-4 rounded-full border border-line" style={{ background: design.text ?? ground }} />
                      {design.text ? design.text.toUpperCase() : "Pick a colour"}
                      <input type="color" className="absolute inset-0 cursor-pointer opacity-0" value={design.text ?? "#1A1A1A"} onChange={(e) => setDesign({ ...design, text: e.target.value.toUpperCase() })} aria-label="Pick a text colour" />
                    </label>
                  </div>
                  <p className="mt-2 text-xs text-muted">
                    {shownText && shownText.toUpperCase() !== design.text?.toUpperCase()
                      ? "Shown a little lighter or darker, so it stays easy to read on the background."
                      : "Text on your colour always switches to light or dark, so it stays easy to read."}
                  </p>
                </Field>
                <Field label="Buttons">
                  <Choices label="Buttons" value={design.buttons ?? "rounded"} onPick={(v) => setDesign({ ...design, buttons: v })} options={SITE_BUTTONS.map((b) => ({ id: b.id, label: b.label, radius: b.id === "square" ? 0 : b.id === "pill" ? 99 : 6 }))} />
                </Field>
                <Field label="Logo" hint={logoShape === "wide" ? "Shows whole in the top bar, in place of your name." : "Shows in the top bar beside your name. Without one, your initials do."}>
                  <PhotoPick busy={busy === "logo"} src={logo ? allPhotos[logo.path] : bp.business.logo ? photos[bp.business.logo.path] : undefined} label={logo || bp.business.logo ? "Change the logo" : "Add your logo"} onPick={async (f) => { const r = await put(f, "logo"); if (r) takeLogo(r, URL.createObjectURL(f)); }} onClear={logo ? () => setLogo(null) : undefined} square={logoShape !== "wide"} round={logoShape === "round"} contain={logoShape === "wide"} />
                  {(logo || bp.business.logo) && (
                    <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Logo shape">
                      {LOGO_SHAPES.map((o) => {
                        const on = (logoShape ?? (tpl.layout.team === "round" ? "round" : "square")) === o.id;
                        return (
                          <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => setLogoShape(o.id)} className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-sm ${on ? "border-accent bg-accent-tint font-medium" : "border-line hover:border-accent"}`}>
                            <span aria-hidden className={`shrink-0 border-2 border-muted ${o.id === "wide" ? "h-3 w-6 rounded-[3px]" : o.id === "round" ? "h-4 w-4 rounded-full" : "h-4 w-4 rounded-[3px]"}`} />
                            {o.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </Field>
                <Field label="Main photo" hint={cover || bp.business.cover ? "The big picture at the top. A photo of your place, your work or you." : "The big picture at the top. Until you add your own, a stock photo shows."}>
                  <PhotoPick busy={busy === "cover"} src={cover ? allPhotos[cover.path] : bp.business.cover ? photos[bp.business.cover.path] : stockUrl(`stock:${stock.hero.src}`, 400)} label={cover || bp.business.cover ? "Change the photo" : "Add your own photo"} onPick={async (f) => { const r = await put(f, "cover"); if (r) setCover(r); }} onClear={cover ? () => setCover(null) : undefined} />
                </Field>
                <Field label="Photos of your work" hint="Up to 24, shown together on the page. Until you add some, stock photos show.">
                  <div className="grid grid-cols-3 gap-2">
                    {gallery.map((g) => (
                      <div key={g.path} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element -- local preview of an upload */}
                        <img src={allPhotos[g.path]} alt="" className="aspect-square w-full rounded-md border border-line object-cover" />
                        <button type="button" aria-label="Remove this photo" onClick={() => setGallery((x) => x.filter((y) => y.path !== g.path))} className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white"><X className="h-3.5 w-3.5" /></button>
                      </div>
                    ))}
                    {gallery.length < 24 && (
                      <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line text-xs text-muted hover:border-accent">
                        {busy === "gallery" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                        Add
                        <input type="file" accept="image/*,.heic,.heif" multiple className="sr-only" disabled={busy === "gallery"} onChange={async (e) => {
                          const files = [...(e.target.files ?? [])].slice(0, 24 - gallery.length);
                          e.target.value = "";
                          for (const f of files) {
                            const r = await put(f, "gallery");
                            if (r) setGallery((x) => [...x, r].slice(0, 6));
                          }
                        }} />
                      </label>
                    )}
                  </div>
                </Field>
                <details className="rounded-md border border-line px-3 py-2.5">
                  <summary className="cursor-pointer text-sm font-medium">Address and phone <span className="font-normal text-muted">(optional)</span></summary>
                  <p className="mt-1 text-xs text-muted">Only if people visit or call you. They show with directions and a tap-to-call button.</p>
                  <div className="mt-3 space-y-3">
                    <div>
                      <label className="label" htmlFor="setup-address">Street address</label>
                      <input id="setup-address" className="input" value={address} onChange={(e) => setAddress(e.target.value)} />
                    </div>
                    <div>
                      <label className="label" htmlFor="setup-phone">Phone</label>
                      <input id="setup-phone" type="tel" className="input num" value={phone} onChange={(e) => setPhone(e.target.value)} />
                    </div>
                  </div>
                </details>
                <details className="rounded-md border border-line px-3 py-2.5" open={!!bp.business.bookingUrl || !!imported?.booking}>
                  <summary className="cursor-pointer text-sm font-medium">Use another booking site <span className="font-normal text-muted">(like Jane App)</span></summary>
                  <p className="mt-1 text-xs text-muted">If clients already book with you somewhere else, paste that link. Every Book button on your website opens it in a new tab.</p>
                  <div className="mt-3">
                    <label className="label" htmlFor="setup-booking-url">Booking link</label>
                    <input id="setup-booking-url" type="text" inputMode="url" autoComplete="url" spellCheck={false} className="input" value={bookingUrl} onChange={(e) => setBookingUrl(e.target.value)} placeholder="https://yourclinic.janeapp.com" />
                  </div>
                </details>
                <p className="text-[13px] text-muted">Next you change the words, cards and photos right on the page. Parts that fit {bp.business.name} but aren’t shown yet wait there as a thin strip, one click to show.</p>
                {nav(null)}
            </>
          </section>
          {previewPane}
        </div>
      )}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-medium">{label}</p>
      {hint && <p className="mb-2 mt-0.5 text-xs text-muted">{hint}</p>}
      <div className={hint ? "" : "mt-2"}>{children}</div>
    </div>
  );
}

function Choices<T extends string>({ label, value, onPick, options }: { label: string; value: T; onPick: (v: T) => void; options: { id: T; label: string; swatch?: string; radius?: number }[] }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onPick(o.id)} className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-sm ${value === o.id ? "border-accent bg-accent-tint font-medium" : "border-line hover:border-accent"}`}>
          {o.swatch && <span className="h-4 w-4 shrink-0 rounded-full border border-line" style={{ background: o.swatch }} />}
          {o.radius !== undefined && <span className="h-4 w-4 shrink-0 border-2 border-muted" style={{ borderRadius: Math.min(o.radius, 8) }} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "your website";
  }
};
/** "3 services, 2 questions, your logo and 5 photos" */
function importedSummary(s: SavedImport): string {
  const n = (k: number, one: string, many: string) => (k ? [`${k} ${k === 1 ? one : many}`] : []);
  const bits = [
    ...(s.imported.tagline || s.imported.about ? ["your words"] : []),
    ...n(s.imported.services?.length ?? 0, "service", "services"),
    ...n(s.imported.faq?.length ?? 0, "question", "questions"),
    ...(s.imported.hours ? ["opening hours"] : []),
    ...(s.imported.phone || s.imported.address ? ["contact details"] : []),
    ...(s.logo ? ["your logo"] : []),
    ...n(s.photos.length, "photo", "photos"),
  ];
  return bits.length > 1 ? `${bits.slice(0, -1).join(", ")} and ${bits[bits.length - 1]}` : bits[0] ?? "what it found";
}

type LogoShape = "square" | "round" | "wide";
const LOGO_SHAPES: { id: LogoShape; label: string }[] = [
  { id: "square", label: "Square" },
  { id: "round", label: "Circle" },
  { id: "wide", label: "Wide" },
];

const LAYOUTS: { id: SiteLayout; label: string; hint: string; icon: typeof File }[] = [
  { id: "one", label: "One page", hint: "Everything on the home page, one part under the other.", icon: File },
  { id: "pages", label: "Full website", hint: "A home page with a few of each, and a page of its own for services, work, about and contact.", icon: Files },
];

/** Square for a mark, wide for a horizontal logo with the name in it; null when it can't be read. */
function logoShapeOf(src: string): Promise<"square" | "wide" | null> {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => done(img.naturalWidth && img.naturalHeight ? (logoShapeFor({ width: img.naturalWidth, height: img.naturalHeight })) : null);
    img.onerror = () => done(null);
    img.src = src;
  });
}

function PhotoPick({ src, label, busy, onPick, onClear, square = false, round = false, contain = false }: { src?: string; label: string; busy: boolean; onPick: (f: File) => void; onClear?: () => void; square?: boolean; round?: boolean; contain?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- local preview of an upload
        <img src={src} alt="" className={`shrink-0 border border-line ${round ? "rounded-full" : "rounded-md"} ${contain ? "h-12 w-28 bg-card object-contain p-1" : "object-cover"} ${contain ? "" : square ? "h-12 w-12" : "h-12 w-20"}`} />
      ) : (
        <span className={`flex shrink-0 items-center justify-center rounded-md border border-dashed border-line text-faint ${square ? "h-12 w-12" : "h-12 w-20"}`}><ImagePlus className="h-4 w-4" /></span>
      )}
      <label className={`btn-ghost cursor-pointer px-3 py-1.5 text-sm ${busy ? "pointer-events-none opacity-60" : ""}`}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {busy ? "Uploading…" : label}
        <input type="file" accept="image/*,.heic,.heif" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onPick(f); }} />
      </label>
      {onClear && <button type="button" className="text-xs text-muted hover:text-ink" onClick={onClear}>Remove</button>}
    </div>
  );
}
