"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, ImagePlus, Loader2, MessageSquareText, Monitor, Smartphone, X } from "lucide-react";
import type { Catalog } from "@/booking/service";
import type { Blueprint } from "@/schema/blueprint";
import { askAssistant } from "@/components/chat/askAssistant";
import { DEFAULT_PARTS, SITE_PARTS, startLists, type SiteExtra, type SiteKind, type SiteLists, type SitePart } from "@/engine/siteStart";
import { importDetails, importSections, type SiteImport } from "@/engine/siteImport";
import type { SiteSetupState } from "@/engine/siteSetupState";
import { onSetupEditedByAssistant, registerSiteSetup } from "@/components/chat/siteSetupBridge";
import { MAX_ITEMS, TextItems, WorkItems } from "./SectionItems";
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

type Img = { path: string; name: string };
type Upload = (name: string, size: number, mime: string) => Promise<{ path: string; url: string } | { error: string }>;

const STEPS = ["Template", "Design", "Words and parts"] as const;
const noContact = async () => ({ message: "This is a preview. The form works on your live website." });
const fontsHref = `https://fonts.googleapis.com/css2?${[...new Set(SITE_FONT_PAIRS.flatMap((f) => [f.heading, f.body]))].filter((f) => f !== "Inter").map((f) => `family=${f.replace(/ /g, "+")}:wght@500;600`).join("&")}&display=swap`;

/**
 * Website › setup, in three steps: pick a template (each shown with the business's own name,
 * services and team), then the design (colour, background, fonts, corners, logo and photos) with a
 * live preview on a computer or a phone, then the words and parts. Build makes the whole website
 * from it: hidden until published, or as a draft when there's a live website already.
 */
export function SiteSetup({ businessId, bp, catalog, photos, bookHref, currency, likely, parts: baseParts, own, existing, upload, build, copyPhotos, after }: {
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
  /** Where to go once a new website is built (setup's website step), instead of Website. */
  after?: string;
}) {
  const router = useRouter();
  const services = useMemo(() => (catalog?.services ?? []).map((s) => s.name), [catalog]);
  const [step, setStep] = useState(0);
  const [template, setTemplate] = useState<SiteTemplateId>(recommendedTemplate(likely));
  const designOf = (id: SiteTemplateId): SiteDesign => ({ ...templateFor(id).design, ...(own ? { accent: own.accent } : {}) });
  const [design, setDesign] = useState<SiteDesign>(own ?? designOf(template));
  // The kind of website follows from what the business is (bookings, a business site, or one person's work): never asked.
  const kind: SiteKind = likely;
  // What the owner kept from their current website: its services, people, questions and hours.
  const [imported, setImported] = useState<SiteImport | null>(null);
  const extra = useMemo<SiteExtra | undefined>(() => (imported ? { ...importSections(imported), ...(imported.hours ? { hours: imported.hours } : {}) } : undefined), [imported]);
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
  const [cover, setCover] = useState<Img | null>(null);
  const [gallery, setGallery] = useState<Img[]>([]);
  const [local, setLocal] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [device, setDevice] = useState<"computer" | "phone">("computer");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, run] = useTransition();

  // Service cards are only the owner's own when the services aren't live from bookings.
  const choice: SiteSetupChoice = { template, design, kind, parts: picked, words, lists: liveServices ? { faq: lists.faq, work: lists.work } : lists, ...(cover ? { cover } : {}), ...(gallery.length ? { gallery } : {}), ...(extra ? { extra } : {}) };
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
        // The owner sees the change in the step that has the words and parts.
        setStep(2);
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
    ...("url" in booking && booking.url ? { bookingUrl: booking.url } : {}),
    ...(found?.email && !bp.business.email ? { email: found.email } : {}),
    ...(found?.socials?.length && !bp.business.socials?.length ? { socials: found.socials } : {}),
  };
  const allPhotos = { ...stockPhotos, ...photos, ...local };
  const preview = (c: SiteSetupChoice) => {
    const base = { ...bp, business };
    const site = { ...buildSite(base, c), enabled: true };
    return { bp: { ...base, site, theme: designTheme(c.design, bp.theme) } as Blueprint, sections: site.sections };
  };
  const view = (c: SiteSetupChoice) => {
    const p = preview(c);
    return <SiteView bp={p.bp} sections={p.sections} catalog={catalog} photos={allPhotos} bookHref={bookHref} contact={noContact} currency={currency} />;
  };

  const pickTemplate = (id: SiteTemplateId) => {
    setTemplate(id);
    setDesign(designOf(id));
  };
  const toggle = (p: SitePart) => {
    setPicked((x) => (x.includes(p) ? x.filter((y) => y !== p) : [...x, p]));
    // Ticking Recent work opens a first piece to fill in.
    if (p === "work" && !picked.includes("work") && !lists.work.length) setLists((l) => ({ ...l, work: [{ title: "", text: "" }] }));
  };
  const list = <K extends keyof SiteLists>(k: K, items: Required<SiteLists>[K]) => setLists((l) => ({ ...l, [k]: items.slice(0, MAX_ITEMS) }) as Required<SiteLists>);
  const word = (k: keyof SiteWords, v: string) => {
    setWords((w) => ({ ...w, [k]: v }));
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

  /** Uses what the owner kept from their current website: words, details, photos and lists. */
  const applyImport = async (kept: SiteImport) => {
    setMsg(null);
    setImported(kept);
    setWords((w) => ({ headline: kept.name || w.headline, line: kept.tagline || w.line, about: kept.about || w.about }));
    // Their questions and service cards become the lists they edit here.
    const sec = importSections(kept);
    setLists((l) => ({
      ...l,
      ...(sec.faq?.length ? { faq: sec.faq.slice(0, MAX_ITEMS).map((i) => ({ title: i.title, text: i.text })) } : {}),
      ...(sec.services?.length && !liveServices ? { services: sec.services.slice(0, MAX_ITEMS).map((i) => ({ title: i.title, text: i.text })) } : {}),
    }));
    if (kept.address) setAddress(kept.address);
    if (kept.phone) setPhone(kept.phone);
    setPicked((p) => [...new Set<SitePart>([...p, ...(kept.services?.length ? (["services"] as SitePart[]) : []), ...(kept.faq?.length ? (["faq"] as SitePart[]) : []), ...(kept.hours ? (["hours"] as SitePart[]) : [])])]);
    const urls = [...(kept.logo ? [kept.logo] : []), ...(kept.photos ?? [])];
    if (!urls.length || !copyPhotos) return;
    setBusy("import");
    try {
      const got = await copyPhotos(urls);
      if ("error" in got) throw new Error(got.error);
      const rest = [...got];
      const logoCopy = kept.logo ? rest.shift() : null;
      const pics = rest.filter((x): x is { path: string; name: string; url: string } => !!x);
      setLocal((m) => ({ ...m, ...Object.fromEntries([logoCopy, ...pics].filter((x): x is { path: string; name: string; url: string } => !!x?.url).map((x) => [x.path, x.url])) }));
      if (logoCopy) setLogo({ path: logoCopy.path, name: logoCopy.name });
      if (pics[0]) setCover({ path: pics[0].path, name: pics[0].name });
      if (pics.length > 1) setGallery(pics.slice(1, 7).map((x) => ({ path: x.path, name: x.name })));
      if (got.some((g) => !g)) setMsg("Some photos couldn’t be copied from your website. You can add them yourself in the next step.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Couldn’t copy the photos.");
    } finally {
      setBusy(null);
    }
  };

  const make = () =>
    run(async () => {
      setMsg(null);
      const r = await build({ ...choice, ...(logo ? { logo } : {}), address, phone, bookingUrl, ...(imported ? { imported } : {}) });
      if (!r.ok) {
        setMsg(r.message ?? "Couldn’t make the website.");
        return;
      }
      router.push(after && !r.draft ? after : `/b/${businessId}/website${r.draft ? "?view=check" : ""}`);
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
          {pending ? "Building your website…" : existing ? "Build it as a draft" : "Build my website"}
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      <link rel="stylesheet" href={fontsHref} />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {stepper}
        {existing && <p className="text-[13px] text-muted">Your live website stays as it is. The new one goes into a draft for you to check and publish.</p>}
      </div>

      {step === 0 ? (
        <section className="space-y-4">
          <WebsiteImport businessId={businessId} used={imported} onUse={(k) => void applyImport(k)} />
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
            {step === 1 ? (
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
                <Field label="Logo" hint="Shows in the top bar. Without one, your initials do.">
                  <PhotoPick busy={busy === "logo"} src={logo ? allPhotos[logo.path] : bp.business.logo ? photos[bp.business.logo.path] : undefined} label={logo || bp.business.logo ? "Change the logo" : "Add your logo"} onPick={async (f) => { const r = await put(f, "logo"); if (r) setLogo(r); }} onClear={logo ? () => setLogo(null) : undefined} square />
                </Field>
                <Field label="Main photo" hint={cover || bp.business.cover ? "The big picture at the top. A photo of your place, your work or you." : "The big picture at the top. Until you add your own, a stock photo shows."}>
                  <PhotoPick busy={busy === "cover"} src={cover ? allPhotos[cover.path] : bp.business.cover ? photos[bp.business.cover.path] : stockUrl(`stock:${stock.hero.src}`, 400)} label={cover || bp.business.cover ? "Change the photo" : "Add your own photo"} onPick={async (f) => { const r = await put(f, "cover"); if (r) setCover(r); }} onClear={cover ? () => setCover(null) : undefined} />
                </Field>
                <Field label="Photos of your work" hint="Up to 6, shown together on the page. Until you add some, stock photos show.">
                  <div className="grid grid-cols-3 gap-2">
                    {gallery.map((g) => (
                      <div key={g.path} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element -- local preview of an upload */}
                        <img src={allPhotos[g.path]} alt="" className="aspect-square w-full rounded-md border border-line object-cover" />
                        <button type="button" aria-label="Remove this photo" onClick={() => setGallery((x) => x.filter((y) => y.path !== g.path))} className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white"><X className="h-3.5 w-3.5" /></button>
                      </div>
                    ))}
                    {gallery.length < 6 && (
                      <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line text-xs text-muted hover:border-accent">
                        {busy === "gallery" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                        Add
                        <input type="file" accept="image/*,.heic,.heif" multiple className="sr-only" disabled={busy === "gallery"} onChange={async (e) => {
                          const files = [...(e.target.files ?? [])].slice(0, 6 - gallery.length);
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
                {nav("Next: words and parts")}
              </>
            ) : (
              <>
                <div>
                  <h2 className="text-[17px] font-semibold">Words and parts</h2>
                  <p className="mt-1 text-sm text-muted">Started from what the app knows about {bp.business.name}. Change anything; you can edit it all again later.</p>
                </div>
                <Field label="Headline">
                  <input className="input" value={words.headline} maxLength={120} onChange={(e) => word("headline", e.target.value)} placeholder={bp.business.name} />
                </Field>
                <Field label="One line about what you do">
                  <input className="input" value={words.line} maxLength={300} onChange={(e) => word("line", e.target.value)} />
                </Field>
                {picked.includes("about") && (
                  <Field label="About" hint="In your own words. The points and steps on the page start from general words for your kind of business; change them on the page after.">
                    <textarea className="input min-h-[120px]" value={words.about} maxLength={3000} onChange={(e) => word("about", e.target.value)} />
                  </Field>
                )}
                <Field label="On the page" hint={`Everything that fits ${bp.business.name} is already on. Untick what you don’t want.`}>
                  <div className="grid gap-1.5">
                    {/* Only the parts that work for this business: everything that fits is ticked already. */}
                    {SITE_PARTS.filter((p) => parts[p.id]).map((p) => (
                      <label key={p.id} className="flex cursor-pointer items-start gap-2.5 rounded-md border border-line px-3 py-2 hover:border-accent">
                        <input type="checkbox" className="mt-0.5" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} />
                        <span>
                          <span className="block text-sm">{p.label}</span>
                          <span className="block text-xs text-muted">{p.hint}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </Field>
                {picked.includes("services") && !liveServices && (
                  <Field label="Services" hint="The cards under Our services. Add, change or remove them.">
                    <TextItems kind="services" items={lists.services} onChange={(x) => list("services", x)} />
                  </Field>
                )}
                {picked.includes("work") && (
                  <Field label="Recent work" hint="Each piece shows as a photo card. Visitors click it to read the whole story.">
                    <WorkItems items={lists.work} previews={allPhotos} photo={(f) => put(f, "work")} onChange={(x) => list("work", x)} />
                  </Field>
                )}
                {picked.includes("faq") && (
                  <Field label="Questions and answers" hint="Started from common questions for your kind of business. Change them to your own.">
                    <TextItems kind="faq" items={lists.faq} onChange={(x) => list("faq", x)} />
                  </Field>
                )}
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
                <details className="rounded-md border border-line px-3 py-2.5" open={!!bp.business.bookingUrl}>
                  <summary className="cursor-pointer text-sm font-medium">Use another booking site <span className="font-normal text-muted">(like Jane App)</span></summary>
                  <p className="mt-1 text-xs text-muted">If clients already book with you somewhere else, paste that link. Every Book button on your website opens it in a new tab.</p>
                  <div className="mt-3">
                    <label className="label" htmlFor="setup-booking-url">Booking link</label>
                    <input id="setup-booking-url" type="text" inputMode="url" autoComplete="url" spellCheck={false} className="input" value={bookingUrl} onChange={(e) => setBookingUrl(e.target.value)} placeholder="https://yourclinic.janeapp.com" />
                  </div>
                </details>
                {nav(null)}
              </>
            )}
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

function PhotoPick({ src, label, busy, onPick, onClear, square = false }: { src?: string; label: string; busy: boolean; onPick: (f: File) => void; onClear?: () => void; square?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- local preview of an upload
        <img src={src} alt="" className={`shrink-0 rounded-md border border-line object-cover ${square ? "h-12 w-12" : "h-12 w-20"}`} />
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
