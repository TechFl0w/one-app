import { CalendarCheck, Check, Clock, Mail, MapPin, Phone, Quote, Star } from "lucide-react";
import { socialName } from "@/engine/siteImport";
import type { Blueprint, SiteSection, WeeklyHours } from "@/schema/blueprint";
import type { Catalog } from "@/booking/service";
import { iconFor, initials, moneyFmt } from "@/components/booking/parts";
import { ContactForm } from "./ContactForm";
import { EditableText } from "./EditableText";
import { WorkGrid } from "./WorkSection";
import { siteData, type SiteCode, type SiteTextKey } from "@/engine/site";
import { siteLayout } from "@/engine/siteTemplates";
import { photoAlt } from "@/engine/seo";
import { stockSetFor } from "@/engine/siteStock";
import { SiteFrame } from "./SiteFrame";
import type { PickedElement } from "@/sandbox/protocol";
import { marketingConsentField } from "@/integrations/consent";
import { themeFontsHref, themeVars } from "@/theme/theme";

const DAYS: [keyof WeeklyHours, string][] = [["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"], ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"]];
const hm = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return new Intl.DateTimeFormat("en-CA", { hour: "numeric", minute: m ? "2-digit" : undefined, timeZone: "UTC" }).format(new Date(Date.UTC(2020, 0, 1, h, m)));
};

/**
 * A business's public website: its sections top to bottom, in its theme. Services, team and
 * hours come from the app's own data; booking links to the booking page; the contact form adds
 * a lead. Phones first.
 */
export function SiteView({ bp, sections, catalog, photos, bookHref, contact, currency, edit, code, snapshots, capture, chrome, pageId, homeHref, pick }: {
  bp: Blueprint;
  sections: SiteSection[];
  catalog: Catalog | null;
  photos: Record<string, string>;
  bookHref: string | null;
  contact: ((prev: { ok?: boolean; message?: string }, form: FormData) => Promise<{ ok?: boolean; message?: string }>) | null;
  currency: string;
  /** Editing in place (Settings › Website): the owner's words become click-to-type. */
  edit?: (sectionId: string, key: SiteTextKey, value: string) => void;
  /** Compiled code of the custom sections (siteCode); a section without it isn't shown. */
  code?: SiteCode;
  /** Saved static HTML of custom sections (public site): crawlable, shown until the live section runs. */
  snapshots?: Record<string, string>;
  /** Editor: sections whose snapshot is missing or old, and how to save a new one. */
  capture?: { keys: Record<string, string>; save: (sectionId: string, key: string, html: string) => Promise<unknown> };
  /** The page's own top bar and footer setting (landing pages); default: the home page's. */
  chrome?: "standard" | "none";
  /** A landing page's id: its forms tell the lead where they came from. */
  pageId?: string;
  /** Landing pages: the business name in the top bar links to the home page. */
  homeHref?: string;
  /** Editor, comment mode: a click inside a custom section picks an element there. */
  pick?: (sectionId: string, picked: PickedElement & { clientX: number; clientY: number }) => void;
}) {
  const bare = (chrome ?? bp.site?.chrome) === "none";
  // One custom section without Tailor Waves' bar and footer is the whole website: it scrolls itself.
  const fullPage = bare && sections.length === 1 && sections[0].type === "custom";
  const money = moneyFmt(currency);
  /** The owner's words: plain text on the live site, click-to-type while editing. */
  const words = (id: string, key: SiteTextKey, value: string | undefined, placeholder: string, multiline = false) =>
    edit ? <EditableText value={value ?? ""} placeholder={placeholder} multiline={multiline} onSave={(v) => edit(id, key, v)} /> : value;
  const b = bp.business;
  const phoneHref = b.phone ? `tel:${b.phone.replace(/[^+\d]/g, "")}` : null;
  // Trades and other quote-first work: the contact buttons ask for a quote.
  const quote = !!stockSetFor(bp).quote;
  const cta = (kind: "book" | "contact" | "call" | undefined, light = false) => {
    const cls = light ? "btn bg-card px-5 py-2.5 text-[15px] text-ink hover:bg-ground" : "btn-primary px-5 py-2.5 text-[15px]";
    if (kind === "book" && bookHref) return <a href={bookHref} className={cls}><CalendarCheck className="h-4 w-4" /> Book online</a>;
    if (kind === "call" && phoneHref) return <a href={phoneHref} className={cls}><Phone className="h-4 w-4" /> Call us</a>;
    if (kind === "contact" && contact) return <a href="#contact" className={cls}>{quote ? "Get a quote" : "Get in touch"}</a>;
    return null;
  };
  const img = (p?: { path: string }) => (p ? photos[p.path] : undefined);
  // The template: how the top bar, opening, lists and headings are laid out.
  const L = siteLayout(bp.site);
  const directions = (light: boolean) =>
    b.address ? (
      <a href={`https://maps.google.com/?q=${encodeURIComponent(b.address)}`} target="_blank" rel="noopener noreferrer" className={`btn px-5 py-2.5 text-[15px] ${light ? "border border-white/40 text-white hover:bg-white/10" : "border border-line text-ink hover:bg-ink/[0.04]"}`}>
        <MapPin className="h-4 w-4" /> Directions
      </a>
    ) : null;
  const logo = (cls: string) => (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden bg-accent font-semibold text-on-accent ${cls}`}>
      {b.logo && photos[b.logo.path] ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
        <img src={photos[b.logo.path]} alt="" className="h-full w-full object-cover" />
      ) : (
        initials(b.name)
      )}
    </span>
  );
  /** A service's lowest price ("from" when its options differ). */
  const price = (x: { price?: number | null; variants?: Record<string, { price?: number | null }> }) => {
    const prices = [x.price, ...Object.values(x.variants ?? {}).map((v) => v.price)].filter((p): p is number => p != null);
    if (!prices.length) return null;
    return <>{new Set(prices).size > 1 && <span className="text-xs font-normal text-muted">from </span>}<span className="num">{money(Math.min(...prices))}</span></>;
  };
  // Sections after the opening take turns on a tinted ground in some templates.
  const SECTIONED = new Set(["services", "team", "about", "features", "work", "gallery", "reviews", "hours", "contact"]);
  const tones = new Map<string, boolean>();
  sections.filter((x) => SECTIONED.has(x.type)).forEach((x, i) => tones.set(x.id, L.alternate && i % 2 === 1));

  /** One section as visitors see it (null when it has nothing to show). */
  const section = (s: SiteSection): React.ReactNode => {
    switch (s.type) {
      case "hero": {
        const pic = img(s.image) ?? (b.cover ? photos[b.cover.path] : undefined);
        const title = edit ? words(s.id, "title", s.title ?? b.name, "Your headline") : (s.title ?? b.name);
        const sub = s.subtitle || edit ? words(s.id, "subtitle", s.subtitle, "A line about what you do") : null;
        // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
        const photo = (cls: string) => <img src={pic} alt="" className={cls} />;
        const dots = { backgroundImage: "radial-gradient(color-mix(in srgb, var(--on-accent) 16%, transparent) 1px, transparent 1.5px)", backgroundSize: "16px 16px" };
        if (L.hero === "split")
          return (
            <header key={s.id} className="border-b border-line">
              <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-12 sm:px-6 md:grid-cols-[1.1fr_1fr] md:gap-12 md:py-20">
                <div>
                  <h1 className="text-[40px] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-[60px]">{title}</h1>
                  {sub && <p className="mt-4 max-w-lg text-lg text-muted">{sub}</p>}
                  <div className="mt-8 flex flex-wrap gap-2.5">{cta(s.cta)}{directions(false)}</div>
                </div>
                {pic ? (
                  photo("aspect-[4/5] max-h-[560px] w-full rounded-card object-cover")
                ) : (
                  <div className="flex aspect-[4/5] max-h-[560px] w-full items-center justify-center rounded-card bg-accent text-[72px] font-semibold tracking-[-0.04em] text-on-accent" style={dots}>{initials(b.name)}</div>
                )}
              </div>
            </header>
          );
        if (L.hero === "centered")
          return (
            <header key={s.id} className="relative overflow-hidden">
              {pic ? photo("absolute inset-0 h-full w-full object-cover") : <div className="absolute inset-0 bg-accent-tint" />}
              {pic && <div className="absolute inset-0 bg-black/45" />}
              <div className={`relative mx-auto flex min-h-[64vh] max-w-3xl flex-col items-center justify-center px-4 py-24 text-center ${pic ? "text-white" : "text-ink"}`}>
                <span aria-hidden className={`mb-6 h-px w-14 ${pic ? "bg-white/70" : "bg-accent"}`} />
                <h1 className="text-[40px] font-medium leading-[1.08] tracking-[-0.02em] sm:text-[60px]">{title}</h1>
                {sub && <p className={`mt-4 max-w-xl text-lg ${pic ? "text-white/85" : "text-muted"}`}>{sub}</p>}
                <div className="mt-8 flex flex-wrap justify-center gap-2.5">{cta(s.cta, !!pic)}{directions(!!pic)}</div>
              </div>
            </header>
          );
        if (L.hero === "type")
          return (
            <header key={s.id} className="mx-auto max-w-6xl px-4 pb-6 pt-16 sm:px-6 sm:pt-24">
              <h1 className="max-w-5xl text-[46px] font-semibold leading-[0.98] tracking-[-0.045em] sm:text-[84px]">{title}</h1>
              <div className="mt-8 flex flex-wrap items-end justify-between gap-6 border-t border-line pt-6">
                {sub ? <p className="max-w-md text-lg text-muted">{sub}</p> : <span />}
                <div className="flex flex-wrap gap-2.5">{cta(s.cta)}{directions(false)}</div>
              </div>
              {pic && photo("mt-10 aspect-[16/9] w-full rounded-card object-cover sm:aspect-[21/9]")}
            </header>
          );
        if (L.hero === "band")
          return (
            <header key={s.id} className="relative overflow-hidden bg-ink text-ground">
              {pic && photo("absolute inset-y-0 right-0 h-full w-full object-cover opacity-35 md:w-1/2 md:opacity-100")}
              {pic && <div className="absolute inset-0 hidden bg-gradient-to-r from-ink via-ink/70 to-transparent md:block" />}
              <div className="relative mx-auto flex min-h-[60vh] max-w-6xl flex-col justify-center px-4 py-20 sm:px-6">
                <span aria-hidden className="mb-7 h-1.5 w-16 bg-accent" />
                <h1 className="max-w-2xl text-[42px] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-[64px]">{title}</h1>
                {sub && <p className="mt-4 max-w-lg text-lg opacity-75">{sub}</p>}
                <div className="mt-8 flex flex-wrap gap-2.5">{cta(s.cta)}{directions(true)}</div>
              </div>
            </header>
          );
        return (
          <header key={s.id} className="relative overflow-hidden">
            {pic ? photo("absolute inset-0 h-full w-full object-cover") : <div className="absolute inset-0 bg-accent" style={dots} />}
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-black/0" />
            <div className="relative mx-auto flex min-h-[58vh] max-w-6xl flex-col justify-end px-4 pb-12 pt-24 text-white sm:px-6 sm:pb-16">
              <h1 className="max-w-3xl text-[38px] font-semibold leading-[1.05] tracking-[-0.03em] sm:text-[56px]">{title}</h1>
              {sub && <p className="mt-3 max-w-xl text-base text-white/85 sm:text-lg">{sub}</p>}
              <div className="mt-7 flex flex-wrap gap-2.5">
                {cta(s.cta, true)}
                {directions(true)}
              </div>
            </div>
          </header>
        );
      }
      case "banner":
        return (
          <div key={s.id} className={`border-b border-line px-4 py-2.5 text-center text-sm font-medium ${s.tone === "amber" ? "bg-amber-50 text-amber-900" : s.tone === "neutral" ? "bg-card text-ink" : "bg-accent text-on-accent"}`}>
            {words(s.id, "text", s.text, "A special or a notice")}
          </div>
        );
      case "services": {
        const list = catalog?.services ?? [];
        if (!list.length) return null;
        const groups = [...new Set(list.map((x) => x.category ?? ""))];
        const inGroup = (g: string) => list.filter((x) => (x.category ?? "") === g);
        const groupTitle = (g: string, cls: string) => g && groups.length > 1 && <h3 className={cls}>{g}</h3>;
        // Rows are numbered down the page, across groups.
        const number = new Map(groups.flatMap(inGroup).map((x, i) => [x.id, String(i + 1).padStart(2, "0")]));
        return (
          <SectionBlock key={s.id} heading={L.heading} tint={!!tones.get(s.id)} id="services" title={edit ? words(s.id, "title", s.title ?? "Services", "Title") : (s.title ?? "Services")} intro={edit ? words(s.id, "intro", s.intro, "A line under the title (optional)") : s.intro}>
            {L.services === "menu" ? (
              <div className="mx-auto max-w-3xl space-y-10">
                {groups.map((g) => (
                  <div key={g || "all"}>
                    {groupTitle(g, "mb-3 text-center text-[13px] font-semibold uppercase tracking-[0.14em] text-accent")}
                    <ul className="divide-y divide-line">
                      {inGroup(g).map((x) => (
                        <li key={x.id} className="py-4">
                          <div className="flex items-baseline gap-3">
                            <span className="text-[17px] font-medium">{x.name}</span>
                            <span aria-hidden className="flex-1 translate-y-[-4px] border-b border-dotted border-line" />
                            <span className="shrink-0 font-medium">{price(x)}</span>
                          </div>
                          {x.description && <p className="mt-1 text-[14px] text-muted">{x.description}</p>}
                          <p className="mt-1 text-[13px] text-muted"><span className="num">{x.durationMin} min</span></p>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : L.services === "rows" ? (
              <div className="space-y-10">
                {groups.map((g) => (
                  <div key={g || "all"}>
                    {groupTitle(g, "mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-muted")}
                    <ol className="border-t border-line">
                      {inGroup(g).map((x) => (
                        <li key={x.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-5 border-b border-line py-5">
                          <span className="num text-[13px] text-faint">{number.get(x.id)}</span>
                          <div className="min-w-0">
                            <p className="text-[19px] font-semibold tracking-[-0.015em] sm:text-[22px]">{x.name}</p>
                            {x.description && <p className="mt-1 max-w-xl text-[14px] text-muted">{x.description}</p>}
                          </div>
                          <div className="text-right">
                            <p className="font-medium">{price(x)}</p>
                            <p className="num mt-0.5 text-[13px] text-muted">{x.durationMin} min</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-8">
                {groups.map((g) => (
                  <div key={g || "all"}>
                    {groupTitle(g, "mb-3 text-[15px] font-semibold")}
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {inGroup(g).map((x) => {
                        const Icon = iconFor(x.name);
                        return (
                          <div key={x.id} className="card flex gap-3.5 p-4">
                            {x.photo && photos[x.photo] ? (
                              // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                              <img src={photos[x.photo]} alt={x.name} className="h-14 w-14 shrink-0 rounded-lg object-cover" />
                            ) : (
                              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-accent-tint text-accent"><Icon className="h-6 w-6" strokeWidth={1.75} /></span>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline justify-between gap-3">
                                <p className="text-[15px] font-semibold leading-snug">{x.name}</p>
                                {price(x) && <p className="shrink-0 font-medium">{price(x)}</p>}
                              </div>
                              {x.description && <p className="mt-1 text-[13px] text-muted">{x.description}</p>}
                              <p className="mt-1.5 flex items-center gap-1 text-[13px] text-muted"><Clock className="h-3.5 w-3.5" /> <span className="num">{x.durationMin} min</span></p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {bookHref && <div className={`mt-6 ${L.services === "menu" ? "text-center" : ""}`}>{cta("book")}</div>}
          </SectionBlock>
        );
      }
      case "team": {
        const people = catalog?.practitioners ?? [];
        if (!people.length) return null;
        return (
          <SectionBlock key={s.id} heading={L.heading} tint={!!tones.get(s.id)} title={edit ? words(s.id, "title", s.title ?? "Our team", "Title") : (s.title ?? "Our team")} intro={edit ? words(s.id, "intro", s.intro, "A line under the title (optional)") : s.intro}>
            {L.team === "round" ? (
              <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4">
                {people.map((p) => (
                  <div key={p.id} className="text-center">
                    {p.photo && photos[p.photo] ? (
                      // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                      <img src={photos[p.photo]} alt={p.name} className="mx-auto aspect-square w-28 rounded-full object-cover sm:w-36" />
                    ) : (
                      <div className="mx-auto flex aspect-square w-28 items-center justify-center rounded-full bg-accent-tint text-3xl font-semibold tracking-[-0.02em] text-accent sm:w-36">{initials(p.name)}</div>
                    )}
                    <p className="mt-3 text-[15px] font-semibold">{p.name}</p>
                  </div>
                ))}
              </div>
            ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {people.map((p) => (
                <div key={p.id} className="card overflow-hidden text-center">
                  {p.photo && photos[p.photo] ? (
                    // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                    <img src={photos[p.photo]} alt={p.name} className="aspect-square w-full object-cover" />
                  ) : (
                    <div className="flex aspect-square w-full items-center justify-center border-b border-line bg-accent-tint text-3xl font-semibold tracking-[-0.02em] text-accent">{initials(p.name)}</div>
                  )}
                  <p className="px-4 py-3 text-sm font-semibold">{p.name}</p>
                </div>
              ))}
            </div>
            )}
          </SectionBlock>
        );
      }
      case "about": {
        const pic = img(s.image);
        return (
          <SectionBlock key={s.id} heading={L.heading} tint={!!tones.get(s.id)} title={edit ? words(s.id, "title", s.title ?? "About us", "Title") : (s.title ?? "About us")}>
            <div className={`grid items-center gap-8 ${pic ? "md:grid-cols-2" : ""}`}>
              <p className="whitespace-pre-line text-[17px] leading-relaxed text-muted">{words(s.id, "text", s.text, "Tell people about your business", true)}</p>
              {pic && (
                // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                <img src={pic} alt={photoAlt(s.image?.name, `${s.title ?? "About"} ${b.name}`)} className="aspect-[4/3] w-full rounded-card border border-line object-cover" />
              )}
            </div>
          </SectionBlock>
        );
      }
      case "gallery": {
        const pics = s.images.map((im, i) => ({ url: img(im), alt: photoAlt(im.name, `${s.title ?? "Our work"} at ${b.name}, photo ${i + 1}`) })).filter((x): x is { url: string; alt: string } => !!x.url);
        if (!pics.length) return null;
        return (
          <SectionBlock key={s.id} heading={L.heading} tint={!!tones.get(s.id)} title={edit ? words(s.id, "title", s.title ?? "Our work", "Title") : (s.title ?? "Our work")}>
            {pics.length === 4 ? (
              // Four photos sit in an even row (a large first photo would leave a gap).
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
                {pics.map((p, i) => (
                  // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                  <img key={i} src={p.url} alt={p.alt} loading="lazy" className="aspect-[4/5] w-full rounded-card object-cover" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
                {pics.map((p, i) => (
                  // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                  <img key={i} src={p.url} alt={p.alt} loading="lazy" className={`w-full rounded-card object-cover ${i === 0 ? "col-span-2 row-span-2 aspect-square" : "aspect-square"}`} />
                ))}
              </div>
            )}
          </SectionBlock>
        );
      }
      case "features": {
        const items = s.items.filter((x) => edit || x.title.trim() || x.text.trim());
        // A section with words but no points (where the business works) shows just its title and line.
        if (!items.length && !s.intro?.trim()) return null;
        const fallback = s.questions ? "Questions people ask" : s.numbered ? "How it works" : "What to expect";
        return (
          <SectionBlock key={s.id} heading={L.heading} tint={!!tones.get(s.id)} title={edit ? words(s.id, "title", s.title ?? fallback, "Title") : (s.title ?? fallback)} intro={edit ? words(s.id, "intro", s.intro, "A line under the title (optional)") : s.intro}>
            {!items.length ? null : s.questions && !edit ? (
              // Questions fold: a visitor taps one to open its answer (no script needed).
              <div className="max-w-3xl divide-y divide-line border-y border-line">
                {items.map((x, i) => (
                  <details key={i} className="group py-5">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-semibold tracking-[-0.01em] [&::-webkit-details-marker]:hidden">
                      <span>{x.title}</span>
                      <span aria-hidden className="text-[22px] font-normal leading-none text-muted transition-transform group-open:rotate-45">+</span>
                    </summary>
                    <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-muted">{x.text}</p>
                  </details>
                ))}
              </div>
            ) : s.questions ? (
              <dl className="max-w-3xl divide-y divide-line border-y border-line">
                {items.map((x, i) => (
                  <div key={i} className="py-5">
                    <dt className="text-[17px] font-semibold tracking-[-0.01em]">{words(s.id, `item.${i}.title`, x.title, "A question")}</dt>
                    <dd className="mt-1.5 text-[15px] leading-relaxed text-muted">{words(s.id, `item.${i}.text`, x.text, "The answer", true)}</dd>
                  </div>
                ))}
              </dl>
            ) : s.numbered ? (
              <ol className={`grid gap-8 ${items.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
                {items.map((x, i) => (
                  <li key={i} className="border-t-2 border-accent pt-5">
                    <span className="num text-[13px] font-semibold tracking-[0.12em] text-accent">{String(i + 1).padStart(2, "0")}</span>
                    <p className="mt-2 text-[19px] font-semibold tracking-[-0.015em]">{words(s.id, `item.${i}.title`, x.title, "A step")}</p>
                    <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{words(s.id, `item.${i}.text`, x.text, "What happens", true)}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <div className={`grid gap-4 ${items.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
                {items.map((x, i) => (
                  <div key={i} className="card p-6">
                    <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-tint text-accent"><Check className="h-4 w-4" /></span>
                    <p className="mt-4 text-[17px] font-semibold tracking-[-0.01em]">{words(s.id, `item.${i}.title`, x.title, "A point")}</p>
                    <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{words(s.id, `item.${i}.text`, x.text, "A sentence about it", true)}</p>
                  </div>
                ))}
              </div>
            )}
          </SectionBlock>
        );
      }
      case "work": {
        const fallback = "Recent work";
        const title = edit ? words(s.id, "title", s.title ?? fallback, "Title") : (s.title ?? fallback);
        const intro = edit ? words(s.id, "intro", s.intro, "A line under the title (optional)") : s.intro;
        if (edit) {
          // Editing in place: every card shows its whole story, click-to-type.
          if (!s.items.length) return null;
          return (
            <SectionBlock key={s.id} heading={L.heading} tint={!!tones.get(s.id)} title={title} intro={intro}>
              <div className={`grid gap-4 ${s.items.length >= 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2"}`}>
                {s.items.map((x, i) => {
                  const url = img(x.image);
                  return (
                    <div key={i} className="card flex flex-col overflow-hidden">
                      {url ? (
                        // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                        <img src={url} alt="" className="aspect-[4/3] w-full object-cover" />
                      ) : (
                        <span aria-hidden className="block aspect-[4/3] w-full bg-accent-tint" />
                      )}
                      <div className="p-5">
                        <p className="text-[17px] font-semibold tracking-[-0.01em]">{words(s.id, `item.${i}.title`, x.title, "What you did")}</p>
                        <p className="mt-1.5 whitespace-pre-line text-[15px] leading-relaxed text-muted">{words(s.id, `item.${i}.text`, x.text, "The story: what the client needed and how it went", true)}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </SectionBlock>
          );
        }
        const items = s.items
          .filter((x) => x.title.trim() || x.text.trim() || img(x.image))
          .map((x, i) => ({ title: x.title, text: x.text, url: img(x.image), alt: photoAlt(x.image?.name, `${x.title || fallback} by ${b.name}, photo ${i + 1}`) }));
        if (!items.length) return null;
        return (
          <SectionBlock key={s.id} heading={L.heading} tint={!!tones.get(s.id)} title={title} intro={intro}>
            <WorkGrid items={items} />
          </SectionBlock>
        );
      }
      case "cta": {
        const button = cta(s.cta, true);
        if (!button && !edit) return null;
        const pic = img(s.image);
        const title = edit ? words(s.id, "title", s.title ?? "Ready when you are", "Title") : (s.title ?? "Ready when you are");
        const text = s.text || edit ? words(s.id, "text", s.text, "A line under the title (optional)") : null;
        return (
          <section key={s.id} className={`relative overflow-hidden ${pic ? "bg-ink text-white" : "bg-accent text-on-accent"}`}>
            {pic && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
                <img src={pic} alt="" className="absolute inset-0 h-full w-full object-cover" />
                <div className="absolute inset-0 bg-black/55" />
              </>
            )}
            <div className="relative mx-auto flex max-w-3xl flex-col items-center px-4 py-16 text-center sm:px-6 sm:py-20">
              <h2 className="text-[30px] font-semibold tracking-[-0.025em] sm:text-[40px]">{title}</h2>
              {text && <p className="mt-3 max-w-xl text-base opacity-85 sm:text-lg">{text}</p>}
              {button && <div className="mt-8 flex flex-wrap justify-center gap-2.5">{button}</div>}
            </div>
          </section>
        );
      }
      case "reviews":
        return (
          <SectionBlock key={s.id} heading={L.heading} tint={!!tones.get(s.id)} title={edit ? words(s.id, "title", s.title ?? "What clients say", "Title") : (s.title ?? "What clients say")}>
            <div className="grid gap-4 md:grid-cols-3">
              {s.quotes.map((q, i) => (
                <figure key={i} className="card flex flex-col p-5">
                  <div className="mb-3 flex gap-0.5 text-accent">{Array.from({ length: 5 }, (_, k) => <Star key={k} className="h-4 w-4" fill="currentColor" />)}</div>
                  <Quote className="h-4 w-4 text-faint" />
                  <blockquote className="mt-1.5 text-[15px] leading-relaxed">{words(s.id, `quote.${i}.text`, q.text, "What they said", true)}</blockquote>
                  <figcaption className="mt-auto pt-4 text-[13px] font-medium text-muted">— {words(s.id, `quote.${i}.name`, q.name, "Their name")}</figcaption>
                </figure>
              ))}
            </div>
            {s.link && b.reviewUrl && <a href={b.reviewUrl} target="_blank" rel="noopener noreferrer" className="mt-5 inline-block text-sm font-medium text-accent hover:underline">Read more reviews</a>}
          </SectionBlock>
        );
      case "hours": {
        const hours = s.opening ?? bp.scheduling?.hours;
        return (
          <SectionBlock key={s.id} heading={L.heading} tint={!!tones.get(s.id)} id="visit" title={edit ? words(s.id, "title", s.title ?? "Visit us", "Title") : (s.title ?? "Visit us")}>
            <div className="grid gap-4 md:grid-cols-2">
              {hours && (
                <div className="card overflow-hidden">
                  <p className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold"><Clock className="h-4 w-4 text-accent" /> Opening hours</p>
                  <dl className="divide-y divide-line-soft px-4 text-sm">
                    {DAYS.map(([d, label]) => (
                      <div key={d} className="flex h-10 items-center justify-between">
                        <dt className="text-muted">{label}</dt>
                        <dd className="num font-medium">{hours[d]?.length ? hours[d]!.map(([a, z]) => `${hm(a)}–${hm(z)}`).join(", ") : "Closed"}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
              <div className="card flex flex-col gap-3 p-5">
                {b.address && (
                  <a href={`https://maps.google.com/?q=${encodeURIComponent(b.address)}`} target="_blank" rel="noopener noreferrer" className="flex items-start gap-2 font-medium hover:underline">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-accent" /> {b.address}
                  </a>
                )}
                {phoneHref && <a href={phoneHref} className="flex items-center gap-2 font-medium hover:underline"><Phone className="h-4 w-4 text-accent" /> <span className="num">{b.phone}</span></a>}
                {!b.address && !phoneHref && <p className="text-sm text-muted">Get in touch below.</p>}
                {bookHref && <div className="mt-auto pt-3">{cta("book")}</div>}
              </div>
            </div>
          </SectionBlock>
        );
      }
      case "contact":
        return contact ? (
          <SectionBlock key={s.id} heading={L.heading} tint={!!tones.get(s.id)} id="contact" title={edit ? words(s.id, "title", s.title ?? "Get in touch", "Title") : (s.title ?? "Get in touch")} intro={edit ? words(s.id, "intro", s.intro, "A line under the title (optional)") : s.intro}>
            <ContactForm action={contact} optIn={bp.site?.contact && marketingConsentField(bp.tables.find((t) => t.id === bp.site!.contact!.table)) ? `Send me news and offers from ${b.name}` : undefined} pageId={pageId} />
          </SectionBlock>
        ) : null;
      case "custom": {
        const c = code?.[s.component];
        if (!c) return null;
        return (
          <section key={s.id} id={s.id.slice(4)}>
            <SiteFrame
              componentId={s.component}
              title={c.label}
              compiled={c.compiled}
              css={c.css}
              library={c.library}
              props={s.props ?? {}}
              site={siteData(bp, catalog, photos, { booking: !!bookHref, contact: !!contact, currency, images: s.images })}
              theme={bp.theme}
              style={bp.site?.style}
              fonts={s.fonts}
              bookHref={bookHref}
              contact={contact}
              preview={!!edit}
              fullPage={fullPage}
              snapshot={snapshots?.[s.id]}
              photos={photos}
              pageId={pageId}
              capture={capture?.keys[s.id] ? (html) => void capture.save(s.id, capture.keys[s.id], html) : undefined}
              pick={pick ? (p) => pick(s.id, p) : undefined}
            />
          </section>
        );
      }
    }
  };

  // The site wears its own theme wherever it shows, the app's editor included (the app itself keeps
  // Tailor Waves' look, so the theme can't come from the page around it).
  const vars: Record<string, string> = themeVars(bp.theme);
  if (vars["--font-body"] && !vars["--font-heading"]) vars["--font-heading"] = vars["--font-body"];
  const fonts = themeFontsHref(bp.theme);
  return (
    <div className="site-plain min-h-screen bg-ground text-ink" style={{ ...vars, ...(vars["--font-body"] ? { fontFamily: "var(--font-body)" } : {}) } as React.CSSProperties}>
      {fonts && <link rel="stylesheet" href={fonts} />}
      {!bare && (() => {
        const dark = L.nav === "dark";
        const name = homeHref ? <a href={homeHref} className="truncate text-[15px] font-semibold tracking-[-0.01em]">{b.name}</a> : <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">{b.name}</span>;
        const phone = phoneHref && <a href={phoneHref} className={`num hidden rounded-md px-2.5 py-1.5 text-[13px] sm:inline-flex ${dark ? "opacity-70 hover:opacity-100" : "text-muted hover:bg-ink/[0.04] hover:text-ink"}`}>{b.phone}</a>;
        const main = bookHref ? <a href={bookHref} className="btn-primary py-1.5">Book</a> : contact ? <a href="#contact" className="btn-primary py-1.5">{quote ? "Get a quote" : "Contact"}</a> : null;
        if (L.nav === "center")
          return (
            <nav data-site-section="nav" className="sticky top-0 z-30 border-b border-line bg-ground/90 backdrop-blur">
              <div className="mx-auto grid h-16 max-w-6xl grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 sm:px-6">
                <span className="min-w-0">{phone}</span>
                <span className="flex min-w-0 items-center gap-2.5" style={{ fontFamily: "var(--font-heading)" }}>{logo("h-8 w-8 rounded-full text-xs")}<span className="hidden sm:contents">{name}</span></span>
                <span className="flex justify-end">{main}</span>
              </div>
            </nav>
          );
        return (
          <nav data-site-section="nav" className={`sticky top-0 z-30 ${dark ? "bg-ink text-ground" : "border-b border-line bg-ground/90 backdrop-blur"}`}>
            <div className="mx-auto flex h-14 max-w-6xl items-center gap-2.5 px-4 sm:px-6">
              {logo("h-8 w-8 rounded-lg text-xs")}
              {name}
              <span className="ml-auto flex items-center gap-2">
                {phone}
                {main}
              </span>
            </div>
          </nav>
        );
      })()}

      {sections.map((s) => {
        const el = section(s);
        // Marked so the editor's comment mode knows which section a click was in.
        return el && <div key={s.id} data-site-section={s.id} data-site-section-type={s.type} {...(s.type === "custom" ? { "data-site-component": s.component } : {})}>{el}</div>;
      })}

      {!bare && (
      <footer data-site-section="footer" className={L.footer === "dark" ? "bg-ink text-ground" : "border-t border-line"}>
        {(() => {
          const dark = L.footer === "dark";
          const soft = dark ? "opacity-70" : "text-muted";
          const hero = sections.find((x) => x.type === "hero");
          const line = hero?.type === "hero" ? hero.subtitle : undefined;
          return (
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
              <div className="grid gap-8 py-10 md:grid-cols-[1.4fr_1fr_auto]">
                <div>
                  <p className="text-[17px] font-semibold tracking-[-0.01em]" style={{ fontFamily: "var(--font-heading)" }}>{b.name}</p>
                  {line && <p className={`mt-1.5 max-w-sm text-sm ${soft}`}>{line}</p>}
                </div>
                {(b.address || b.phone || b.email || b.socials?.length) && (
                  <div className={`space-y-2 text-sm ${soft}`}>
                    {b.address && <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0" /> {b.address}</p>}
                    {phoneHref && <a href={phoneHref} className="flex items-center gap-2 hover:underline"><Phone className="h-4 w-4 shrink-0" /> <span className="num">{b.phone}</span></a>}
                    {b.email && <a href={`mailto:${b.email}`} className="flex items-center gap-2 hover:underline"><Mail className="h-4 w-4 shrink-0" /> {b.email}</a>}
                    {!!b.socials?.length && (
                      <p className="flex flex-wrap gap-x-3 gap-y-1 pt-1">
                        {b.socials.map((u) => <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">{socialName(u) ?? "Link"}</a>)}
                      </p>
                    )}
                  </div>
                )}
                {(bookHref || contact) && (
                  <div className="flex flex-col items-start gap-2 text-sm font-medium">
                    {bookHref && <a href={bookHref} className="hover:underline">Book online</a>}
                    {contact && <a href="#contact" className="hover:underline">Get in touch</a>}
                  </div>
                )}
              </div>
              <div className={`flex border-t py-5 text-[13px] ${dark ? "border-white/15 opacity-50" : "border-line text-faint"}`}>
                <span>© <span className="num">{new Date().getFullYear()}</span> {b.name}</span>
              </div>
            </div>
          );
        })()}
      </footer>
      )}
    </div>
  );
}

function SectionBlock({ id, title, intro, children, heading = "left", tint = false }: { id?: string; title: React.ReactNode; intro?: React.ReactNode; children: React.ReactNode; heading?: "left" | "center" | "rule"; tint?: boolean }) {
  const center = heading === "center";
  return (
    <section id={id} className={`scroll-mt-20 ${tint ? "bg-accent-tint/50" : ""}`}>
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <div className={center ? "text-center" : ""}>
          {heading === "rule" && <span aria-hidden className="mb-4 block h-[3px] w-10 bg-accent" />}
          <h2 className="text-[28px] font-semibold tracking-[-0.025em] sm:text-[34px]">{title}</h2>
          {center && <span aria-hidden className="mx-auto mt-4 block h-px w-12 bg-accent" />}
          {intro && <p className={`mt-2 max-w-2xl text-base text-muted ${center ? "mx-auto mt-4" : ""}`}>{intro}</p>}
        </div>
        <div className="mt-7">{children}</div>
      </div>
    </section>
  );
}
