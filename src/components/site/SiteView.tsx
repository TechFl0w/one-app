import { CalendarCheck, Clock, MapPin, Phone, Quote, Star } from "lucide-react";
import type { Blueprint, SiteSection, WeeklyHours } from "@/schema/blueprint";
import type { Catalog } from "@/booking/service";
import { iconFor, initials, moneyFmt } from "@/components/booking/parts";
import { ContactForm } from "./ContactForm";
import { EditableText } from "./EditableText";
import { siteData, type SiteCode, type SiteTextKey } from "@/engine/site";
import { SiteFrame } from "./SiteFrame";
import { photoAlt } from "@/engine/seo";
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
  const cta = (kind: "book" | "contact" | "call" | undefined, light = false) => {
    const cls = light ? "btn bg-card px-5 py-2.5 text-[15px] text-ink hover:bg-ground" : "btn-primary px-5 py-2.5 text-[15px]";
    if (kind === "book" && bookHref) return <a href={bookHref} className={cls}><CalendarCheck className="h-4 w-4" /> Book online</a>;
    if (kind === "call" && phoneHref) return <a href={phoneHref} className={cls}><Phone className="h-4 w-4" /> Call us</a>;
    if (kind === "contact" && contact) return <a href="#contact" className={cls}>Get in touch</a>;
    return null;
  };
  const img = (p?: { path: string }) => (p ? photos[p.path] : undefined);

  /** One section as visitors see it (null when it has nothing to show). */
  const section = (s: SiteSection): React.ReactNode => {
    switch (s.type) {
      case "hero": {
        const pic = img(s.image) ?? (b.cover ? photos[b.cover.path] : undefined);
        return (
          <header key={s.id} className="relative overflow-hidden">
            {pic ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
              <img src={pic} alt="" className="absolute inset-0 h-full w-full object-cover" />
            ) : (
              <div className="absolute inset-0 bg-accent" style={{ backgroundImage: "radial-gradient(color-mix(in srgb, var(--on-accent) 16%, transparent) 1px, transparent 1.5px)", backgroundSize: "16px 16px" }} />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-black/0" />
            <div className="relative mx-auto flex min-h-[58vh] max-w-6xl flex-col justify-end px-4 pb-12 pt-24 text-white sm:px-6 sm:pb-16">
              <h1 className="max-w-3xl text-[38px] font-semibold leading-[1.05] tracking-[-0.03em] sm:text-[56px]">{edit ? words(s.id, "title", s.title ?? b.name, "Your headline") : (s.title ?? b.name)}</h1>
              {(s.subtitle || edit) && <p className="mt-3 max-w-xl text-base text-white/85 sm:text-lg">{words(s.id, "subtitle", s.subtitle, "A line about what you do")}</p>}
              <div className="mt-7 flex flex-wrap gap-2.5">
                {cta(s.cta, true)}
                {b.address && (
                  <a href={`https://maps.google.com/?q=${encodeURIComponent(b.address)}`} target="_blank" rel="noopener noreferrer" className="btn border border-white/40 px-5 py-2.5 text-[15px] text-white hover:bg-white/10">
                    <MapPin className="h-4 w-4" /> Directions
                  </a>
                )}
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
        return (
          <Section key={s.id} id="services" title={edit ? words(s.id, "title", s.title ?? "Services", "Title") : (s.title ?? "Services")} intro={edit ? words(s.id, "intro", s.intro, "A line under the title (optional)") : s.intro}>
            <div className="space-y-8">
              {groups.map((g) => (
                <div key={g || "all"}>
                  {g && groups.length > 1 && <h3 className="mb-3 text-[15px] font-semibold">{g}</h3>}
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {list.filter((x) => (x.category ?? "") === g).map((x) => {
                      const Icon = iconFor(x.name);
                      const prices = [x.price, ...Object.values(x.variants ?? {}).map((v) => v.price)].filter((p): p is number => p != null);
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
                              {prices.length > 0 && <p className="shrink-0 font-medium">{new Set(prices).size > 1 && <span className="text-xs font-normal text-muted">from </span>}<span className="num">{money(Math.min(...prices))}</span></p>}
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
            {bookHref && <div className="mt-6">{cta("book")}</div>}
          </Section>
        );
      }
      case "team": {
        const people = catalog?.practitioners ?? [];
        if (!people.length) return null;
        return (
          <Section key={s.id} title={edit ? words(s.id, "title", s.title ?? "Our team", "Title") : (s.title ?? "Our team")} intro={edit ? words(s.id, "intro", s.intro, "A line under the title (optional)") : s.intro}>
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
          </Section>
        );
      }
      case "about": {
        const pic = img(s.image);
        return (
          <Section key={s.id} title={edit ? words(s.id, "title", s.title ?? "About us", "Title") : (s.title ?? "About us")}>
            <div className={`grid items-center gap-8 ${pic ? "md:grid-cols-2" : ""}`}>
              <p className="whitespace-pre-line text-[17px] leading-relaxed text-muted">{words(s.id, "text", s.text, "Tell people about your business", true)}</p>
              {pic && (
                // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                <img src={pic} alt={photoAlt(s.image?.name, `${s.title ?? "About"} ${b.name}`)} className="aspect-[4/3] w-full rounded-card border border-line object-cover" />
              )}
            </div>
          </Section>
        );
      }
      case "gallery": {
        const pics = s.images.map((im, i) => ({ url: img(im), alt: photoAlt(im.name, `${s.title ?? "Our work"} at ${b.name}, photo ${i + 1}`) })).filter((x): x is { url: string; alt: string } => !!x.url);
        if (!pics.length) return null;
        return (
          <Section key={s.id} title={edit ? words(s.id, "title", s.title ?? "Our work", "Title") : (s.title ?? "Our work")}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
              {pics.map((p, i) => (
                // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                <img key={i} src={p.url} alt={p.alt} loading="lazy" className={`w-full rounded-card object-cover ${i === 0 ? "col-span-2 row-span-2 aspect-square" : "aspect-square"}`} />
              ))}
            </div>
          </Section>
        );
      }
      case "reviews":
        return (
          <Section key={s.id} title={edit ? words(s.id, "title", s.title ?? "What clients say", "Title") : (s.title ?? "What clients say")}>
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
          </Section>
        );
      case "hours": {
        const hours = bp.scheduling?.hours;
        return (
          <Section key={s.id} id="visit" title={edit ? words(s.id, "title", s.title ?? "Visit us", "Title") : (s.title ?? "Visit us")}>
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
          </Section>
        );
      }
      case "contact":
        return contact ? (
          <Section key={s.id} id="contact" title={edit ? words(s.id, "title", s.title ?? "Get in touch", "Title") : (s.title ?? "Get in touch")} intro={edit ? words(s.id, "intro", s.intro, "A line under the title (optional)") : s.intro}>
            <ContactForm action={contact} optIn={bp.site?.contact && marketingConsentField(bp.tables.find((t) => t.id === bp.site!.contact!.table)) ? `Send me news and offers from ${b.name}` : undefined} pageId={pageId} />
          </Section>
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
      {!bare && (
      <nav data-site-section="nav" className="sticky top-0 z-30 border-b border-line bg-ground/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2.5 px-4 sm:px-6">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-accent text-xs font-semibold text-on-accent">
            {b.logo && photos[b.logo.path] ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
              <img src={photos[b.logo.path]} alt="" className="h-full w-full object-cover" />
            ) : (
              initials(b.name)
            )}
          </span>
          {homeHref ? <a href={homeHref} className="truncate text-[15px] font-semibold tracking-[-0.01em]">{b.name}</a> : <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">{b.name}</span>}
          <span className="ml-auto flex items-center gap-2">
            {phoneHref && <a href={phoneHref} className="num hidden rounded-md px-2.5 py-1.5 text-[13px] text-muted hover:bg-ink/[0.04] hover:text-ink sm:inline-flex">{b.phone}</a>}
            {bookHref ? <a href={bookHref} className="btn-primary py-1.5">Book</a> : contact ? <a href="#contact" className="btn-primary py-1.5">Contact</a> : null}
          </span>
        </div>
      </nav>
      )}

      {sections.map((s) => {
        const el = section(s);
        // Marked so the editor's comment mode knows which section a click was in.
        return el && <div key={s.id} data-site-section={s.id} data-site-section-type={s.type} {...(s.type === "custom" ? { "data-site-component": s.component } : {})}>{el}</div>;
      })}

      {!bare && (
      <footer data-site-section="footer" className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-6 text-[13px] text-muted sm:px-6">
          <span className="font-semibold text-ink">{b.name}</span>
          {b.address && <span>{b.address}</span>}
          {b.phone && <span className="num">{b.phone}</span>}
          <span className="ml-auto text-faint">© <span className="num">{new Date().getFullYear()}</span></span>
        </div>
      </footer>
      )}
    </div>
  );
}

function Section({ id, title, intro, children }: { id?: string; title: React.ReactNode; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <h2 className="text-[28px] font-semibold tracking-[-0.025em] sm:text-[34px]">{title}</h2>
        {intro && <p className="mt-2 max-w-2xl text-base text-muted">{intro}</p>}
        <div className="mt-7">{children}</div>
      </div>
    </section>
  );
}
