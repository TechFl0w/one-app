"use client";

import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import { Select } from "@/components/ui/Select";
import { DocumentView, documentFontHref } from "@/components/documents/DocumentView";
import { THEME_FONTS, type DocumentStyle } from "@/schema/blueprint";
import { DEFAULT_DOCUMENT_ACCENT, DEFAULT_DOCUMENT_FONT, defaultDueDays, defaultPaper, formatNumber, type DocLook, type DocView } from "@/engine/documents";
import { ACCENT_PRESETS } from "@/theme/theme";
import { toWebImage } from "@/lib/heic";
import type { FormResult } from "@/app/b/[businessId]/settings-actions";
import type { DocumentSettingsInput } from "@/app/b/[businessId]/document-actions";

type Img = { path: string; name: string };
type Template = NonNullable<DocumentStyle["template"]>;
type LogoMode = NonNullable<DocumentStyle["logo"]>;
type Columns = "auto" | "always" | "never";
type ShowKey = "address" | "phone" | "email" | "website" | "taxNumber" | "clientContact";

export interface DocumentsFormProps {
  style: DocumentStyle | null;
  /** The accent and font a document uses when the shop hasn't picked one (its website or app look). */
  inherited: { accent: string; font: string };
  business: { name: string; currency: string; timezone: string; address: string; phone: string; email: string; website: string; taxNumber: string; taxRate?: number; taxName?: string; logo: Img | null; logoUrl?: string };
  documents: { id: string; kind: "quote" | "invoice"; label: string; prefix: string; footer: string; notes: string; dueDays?: number }[];
  save: (input: DocumentSettingsInput) => Promise<FormResult>;
  upload: (name: string, size: number, mime: string) => Promise<{ path: string; url: string } | { error: string }>;
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: React.ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-0.5 rounded-md border border-line bg-rail p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-xs font-medium ${value === o.value ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-2 px-4 py-3.5 @2xl/form:grid-cols-[150px_1fr] @2xl/form:items-start @2xl/form:gap-3">
      <div>
        <p className="text-sm font-medium">{title}</p>
        {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const TEMPLATES: { value: Template; label: string; hint: string }[] = [
  { value: "classic", label: "Classic", hint: "A thin colour band on top, white letterhead" },
  { value: "bold", label: "Bold", hint: "Your colour across the whole letterhead" },
  { value: "minimal", label: "Minimal", hint: "Black and white with fine lines" },
];

const SHOW: { key: ShowKey; label: string }[] = [
  { key: "address", label: "Address" },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email" },
  { key: "website", label: "Website" },
  { key: "taxNumber", label: "Tax number" },
  { key: "clientContact", label: "Client’s contact details" },
];

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * Settings › Documents: how every quote and invoice looks (layout, colour, font, logo, what shows),
 * the business details on the letterhead, and each document's name, numbering, days to pay, note
 * and small print. A live preview shows the result as the client will see it.
 */
export function DocumentsForm({ style, inherited, business, documents, save, upload }: DocumentsFormProps) {
  const [template, setTemplate] = useState<Template>(style?.template ?? "classic");
  const [accent, setAccent] = useState((style?.accent ?? inherited.accent).toUpperCase());
  const [hexDraft, setHexDraft] = useState(accent);
  const [font, setFont] = useState<string>(style?.font ?? inherited.font);
  const [logoMode, setLogoMode] = useState<LogoMode>(style?.logo ?? "both");
  const [show, setShow] = useState<Record<ShowKey, boolean>>({ address: true, phone: true, email: true, website: true, taxNumber: true, clientContact: true, ...Object.fromEntries(Object.entries(style?.show ?? {}).filter(([k]) => k !== "columns")) });
  const [columns, setColumns] = useState<Columns>(style?.show?.columns ?? "auto");
  const standardPaper = defaultPaper(business.currency);
  const [paper, setPaper] = useState<"letter" | "a4">(style?.paper ?? standardPaper);
  const [payment, setPayment] = useState(style?.payment ?? "");
  const [footer, setFooter] = useState(style?.footer ?? "");
  const [biz, setBiz] = useState({ address: business.address, phone: business.phone, email: business.email, website: business.website, taxNumber: business.taxNumber });
  const [tax, setTax] = useState({ name: business.taxName ?? "", rate: business.taxRate !== undefined ? String(business.taxRate) : "" });
  const [logo, setLogo] = useState<Img | null>(business.logo);
  const [logoUrl, setLogoUrl] = useState<string | undefined>(business.logoUrl);
  const [docs, setDocs] = useState(documents.map((d) => ({ ...d, dueDays: defaultDueDays(d) })));
  const [previewId, setPreviewId] = useState(documents[0]?.id ?? "quote");
  const [result, setResult] = useState<FormResult>({});
  const [uploading, setUploading] = useState(false);
  const [pending, start] = useTransition();

  const build = (): DocumentStyle | null => {
    const s: DocumentStyle = {};
    if (template !== "classic") s.template = template;
    if (accent !== inherited.accent.toUpperCase()) s.accent = accent;
    if (font !== inherited.font) s.font = font as DocumentStyle["font"];
    if (logoMode !== "both") s.logo = logoMode;
    const off = Object.fromEntries(SHOW.filter((x) => !show[x.key]).map((x) => [x.key, false]));
    if (Object.keys(off).length || columns !== "auto") s.show = { ...off, ...(columns !== "auto" ? { columns } : {}) };
    if (payment.trim()) s.payment = payment.trim();
    if (footer.trim()) s.footer = footer.trim();
    if (paper !== standardPaper) s.paper = paper;
    return Object.keys(s).length ? s : null;
  };

  const submit = () =>
    start(async () => {
      const rate = tax.rate.trim() === "" ? null : Number(tax.rate.replace(",", ".").replace("%", ""));
      if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 30)) { setResult({ ok: false, message: "Enter a sales tax rate between 0 and 30%, or leave it empty for none." }); return; }
      setResult(await save({ style: build(), business: { ...biz, taxName: tax.name, taxRate: rate, logo }, documents: docs.map(({ id, label, prefix, footer, notes, dueDays }) => ({ id, label, prefix, footer, notes, dueDays })) }));
    });

  const reset = () => {
    setTemplate("classic"); setAccent(inherited.accent.toUpperCase()); setHexDraft(inherited.accent.toUpperCase()); setFont(inherited.font); setLogoMode("both");
    setShow({ address: true, phone: true, email: true, website: true, taxNumber: true, clientContact: true }); setColumns("auto"); setPayment(""); setFooter(""); setPaper(standardPaper);
  };

  const pickLogo = async (picked: File) => {
    setResult({});
    setUploading(true);
    try {
      // iPhone photos (HEIC) become JPEGs first, so every browser and PDF can show them.
      const file = await toWebImage(picked);
      const t = await upload(file.name, file.size, file.type);
      if ("error" in t) throw new Error(t.error);
      const r = await fetch(t.url, { method: "PUT", body: file, headers: { "content-type": file.type } }).catch(() => null);
      if (!r?.ok) throw new Error("Couldn’t upload the logo. Try again.");
      setLogo({ path: t.path, name: file.name.slice(0, 255) });
      setLogoUrl(URL.createObjectURL(file));
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : "Couldn’t upload the logo." });
    } finally {
      setUploading(false);
    }
  };

  const look: DocLook = {
    template,
    accent: HEX.test(accent) ? accent : DEFAULT_DOCUMENT_ACCENT,
    font,
    logo: logoMode,
    show: { ...show, columns },
    paper,
    ...(payment.trim() ? { payment: payment.trim() } : {}),
    ...(footer.trim() ? { footer: footer.trim() } : {}),
  };
  const previewDoc = docs.find((d) => d.id === previewId) ?? docs[0];
  const previewRate = Number(tax.rate.replace(",", ".").replace("%", ""));
  const sample = sampleDocument(previewDoc, { ...business, taxName: tax.name.trim() || undefined, taxRate: tax.rate.trim() && Number.isFinite(previewRate) && previewRate > 0 && previewRate <= 30 ? previewRate : undefined }, biz, look, logo ? logoUrl : undefined);
  const fontHref = documentFontHref(font);
  const fontOptions = THEME_FONTS.map((f) => ({ value: f, label: f === DEFAULT_DOCUMENT_FONT ? `${f} (standard)` : f }));
  const setDoc = (id: string, patch: Partial<(typeof docs)[number]>) => setDocs((all) => all.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:items-start">
      {fontHref && <link rel="stylesheet" href={fontHref} />}

      <div className="@container/form space-y-5">
        <section className="card divide-y divide-line-soft">
          <header className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">Look</h2><p className="text-xs text-muted">For every quote and invoice, on screen, in the client’s link and when printed.</p></header>
          <Row title="Layout">
            <div className="grid gap-2 @lg/form:grid-cols-3">
              {TEMPLATES.map((t) => (
                <button key={t.value} type="button" onClick={() => setTemplate(t.value)} aria-pressed={template === t.value} className={`rounded-md border p-2.5 text-left ${template === t.value ? "border-accent bg-accent-tint" : "border-line hover:border-muted"}`}>
                  <TemplateThumb template={t.value} accent={look.accent} />
                  <span className="mt-2 block text-sm font-medium">{t.label}</span>
                  <span className="block text-xs text-muted">{t.hint}</span>
                </button>
              ))}
            </div>
          </Row>
          <Row title="Colour" hint="Headings, the total and the letterhead.">
            <div className="flex flex-wrap items-center gap-2">
              {[...new Set([inherited.accent.toUpperCase(), ...ACCENT_PRESETS.map((p) => p.hex)])].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={hex === inherited.accent.toUpperCase() ? "Your brand colour" : hex}
                  title={hex === inherited.accent.toUpperCase() ? "Your brand colour" : ACCENT_PRESETS.find((p) => p.hex === hex)?.label}
                  aria-pressed={accent === hex}
                  onClick={() => { setAccent(hex); setHexDraft(hex); }}
                  className="flex h-7 w-7 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  style={{ background: hex, boxShadow: accent === hex ? `0 0 0 2px var(--card), 0 0 0 4px ${hex}` : undefined }}
                >
                  {accent === hex && <Check className="h-3.5 w-3.5" style={{ color: hex === "#FFFFFF" ? "#000" : "#fff" }} aria-hidden />}
                </button>
              ))}
              <label className="ml-1 flex items-center gap-2">
                <input type="color" value={HEX.test(accent) ? accent : DEFAULT_DOCUMENT_ACCENT} onChange={(e) => { setAccent(e.target.value.toUpperCase()); setHexDraft(e.target.value.toUpperCase()); }} className="h-7 w-7 cursor-pointer rounded-md border border-line bg-card p-0.5" aria-label="Pick any colour" />
                <input value={hexDraft} onChange={(e) => { const v = e.target.value.trim(); setHexDraft(v); if (HEX.test(v)) setAccent(v.toUpperCase()); }} className="input w-28 py-1.5" aria-label="Colour code" maxLength={7} />
              </label>
            </div>
          </Row>
          <Row title="Font">
            <Select ariaLabel="Font" value={font} onChange={(v) => setFont(String(v))} options={fontOptions} searchable />
          </Row>
          <Row title="Logo" hint="Shown at the top left. Square or wide both work.">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-3">
                {logo && logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- preview of the business's own upload
                  <img src={logoUrl} alt="" className="h-12 max-w-[120px] rounded-md border border-line bg-white object-contain p-1" />
                ) : (
                  <span className="flex h-12 w-12 items-center justify-center rounded-md border border-dashed border-line text-xs text-muted">None</span>
                )}
                <label className="btn-ghost cursor-pointer px-2.5 py-1 text-xs">
                  {uploading ? "Uploading…" : logo ? "Change the logo" : "Add your logo"}
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/heic,image/heif,.heic,.heif" className="sr-only" disabled={uploading} onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickLogo(f); e.target.value = ""; }} />
                </label>
                {logo && <button type="button" className="btn-ghost px-2.5 py-1 text-xs" onClick={() => { setLogo(null); setLogoUrl(undefined); }}>Remove</button>}
              </div>
              <Segmented label="Logo and name" value={logoMode} onChange={setLogoMode} options={[{ value: "both", label: "Logo and name" }, { value: "logo", label: "Logo only" }, { value: "name", label: "Name only" }]} />
            </div>
          </Row>
          <Row title="Show on documents">
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {SHOW.map((x) => (
                <label key={x.key} className="inline-flex items-center gap-2 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={show[x.key]} onChange={(e) => setShow((s) => ({ ...s, [x.key]: e.target.checked }))} />
                  {x.label}
                </label>
              ))}
            </div>
          </Row>
          <Row title="Quantity and rate" hint="Columns for each line. Automatic hides them when every line is just one of something.">
            <Segmented label="Quantity and rate columns" value={columns} onChange={setColumns} options={[{ value: "auto", label: "Automatic" }, { value: "always", label: "Always" }, { value: "never", label: "Never" }]} />
          </Row>
          <Row title="Paper size" hint="How the page looks on screen and when you or your client print it.">
            <Segmented label="Paper size" value={paper} onChange={setPaper} options={[{ value: "letter", label: "Letter (US, Canada)" }, { value: "a4", label: "A4" }]} />
          </Row>
        </section>

        <section className="card divide-y divide-line-soft">
          <header className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">Your details</h2><p className="text-xs text-muted">On the letterhead of every document. Your address and phone also show on your booking page and website.</p></header>
          <Row title="Address"><textarea className="input min-h-[60px]" value={biz.address} maxLength={300} onChange={(e) => setBiz({ ...biz, address: e.target.value })} placeholder="12 Main Street, Vancouver BC V5K 0A1" /></Row>
          <Row title="Phone and email">
            <div className="grid gap-2 @lg/form:grid-cols-2">
              <input className="input" value={biz.phone} maxLength={40} onChange={(e) => setBiz({ ...biz, phone: e.target.value })} placeholder="Phone" aria-label="Phone" />
              <input className="input" type="email" value={biz.email} maxLength={254} onChange={(e) => setBiz({ ...biz, email: e.target.value })} placeholder="Email for clients" aria-label="Email" />
            </div>
          </Row>
          <Row title="Website"><input className="input" value={biz.website} maxLength={200} onChange={(e) => setBiz({ ...biz, website: e.target.value })} placeholder="yourshop.com" /></Row>
          <Row title="Sales tax" hint="New quotes and invoices start with this rate. You can still change it on each one. Leave the rate empty if you don’t charge tax.">
            <div className="grid gap-2 @lg/form:grid-cols-[1fr_140px]">
              <input className="input" value={tax.name} maxLength={20} onChange={(e) => setTax({ ...tax, name: e.target.value })} placeholder="GST, HST, VAT" aria-label="Tax name" />
              <div className="relative">
                <input className="input pr-8" inputMode="decimal" value={tax.rate} maxLength={6} onChange={(e) => setTax({ ...tax, rate: e.target.value })} placeholder="5" aria-label="Tax rate in percent" />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">%</span>
              </div>
            </div>
          </Row>
          <Row title="Tax number" hint="Your GST/HST, VAT or other sales-tax registration."><input className="input" value={biz.taxNumber} maxLength={60} onChange={(e) => setBiz({ ...biz, taxNumber: e.target.value })} placeholder="GST/HST 123456789 RT0001" /></Row>
        </section>

        {docs.map((d) => (
          <section key={d.id} className="card divide-y divide-line-soft">
            <header className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">{d.kind === "quote" ? "Quotes" : "Invoices"}</h2></header>
            <Row title="Name and numbers" hint={`Called “${d.label || "…"}”, numbered ${formatNumber(d.prefix, 1)}, ${formatNumber(d.prefix, 2)} and so on.`}>
              <div className="grid gap-2 @lg/form:grid-cols-[1fr_120px]">
                <input className="input" value={d.label} maxLength={60} onChange={(e) => setDoc(d.id, { label: e.target.value })} aria-label="Name" placeholder={d.kind === "quote" ? "Quote, Estimate, Proposal" : "Invoice, Bill"} />
                <input className="input" value={d.prefix} maxLength={10} onChange={(e) => setDoc(d.id, { prefix: e.target.value })} aria-label="Number starts with" placeholder="Prefix" />
              </div>
            </Row>
            <Row title={d.kind === "quote" ? "Valid for" : "Payment due"} hint="Filled in on each new one. You can still change the date on each.">
              <label className="inline-flex items-center gap-2 text-sm">
                <input type="number" min={0} max={365} className="input w-20" value={d.dueDays} onChange={(e) => setDoc(d.id, { dueDays: Math.max(0, Math.min(365, Math.round(Number(e.target.value) || 0))) })} />
                days {d.kind === "quote" ? "after it’s made" : "after it’s issued"} <span className="text-xs text-muted">(0 leaves it empty)</span>
              </label>
            </Row>
            <Row title="Note to the client" hint="A short thank-you or what happens next.">
              <textarea className="input min-h-[60px]" value={d.notes} maxLength={1000} onChange={(e) => setDoc(d.id, { notes: e.target.value })} placeholder={d.kind === "quote" ? "Thanks for considering us. Accept online and we’ll book you in." : "Thank you for your business."} />
            </Row>
            <Row title="Terms" hint="Standard small print. A document’s own terms replace it.">
              <textarea className="input min-h-[80px]" value={d.footer} maxLength={2000} onChange={(e) => setDoc(d.id, { footer: e.target.value })} placeholder={d.kind === "quote" ? "Prices include materials and labour as listed. A 30% deposit confirms the booking." : "Payment by card or e-transfer. Late payments may be charged 2% a month."} />
            </Row>
          </section>
        ))}

        <section className="card divide-y divide-line-soft">
          <header className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">Payments and footer</h2></header>
          <Row title="How to pay" hint="On invoices that aren’t paid yet: e-transfer address, bank details, cheques.">
            <textarea className="input min-h-[70px]" value={payment} maxLength={1000} onChange={(e) => setPayment(e.target.value)} placeholder="E-transfer to payments@yourshop.com, or pay by card with the button on this page." />
          </Row>
          <Row title="Footer" hint="One line at the very bottom of every page.">
            <input className="input" value={footer} maxLength={300} onChange={(e) => setFooter(e.target.value)} placeholder="Thank you for choosing us" />
          </Row>
          <footer className="flex flex-wrap items-center justify-end gap-2 px-4 py-3">
            {result.message && <p role="status" className={`mr-auto text-sm ${result.ok ? "text-accent" : "text-red-700"}`}>{result.message}</p>}
            <button type="button" className="btn-ghost" disabled={pending} onClick={reset}>Reset the look</button>
            <button type="button" className="btn-primary" disabled={pending || uploading || !HEX.test(hexDraft)} onClick={submit}>{pending ? "Saving…" : "Save"}</button>
          </footer>
        </section>
      </div>

      <aside className="space-y-2 xl:sticky xl:top-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-muted">Preview with sample lines</p>
          {docs.length > 1 && (
            <Segmented label="Preview" value={previewId} onChange={setPreviewId} options={docs.map((d) => ({ value: d.id, label: d.label || (d.kind === "quote" ? "Quote" : "Invoice") }))} />
          )}
        </div>
        <div className="rounded-md bg-rail p-2 sm:p-3">
          <DocumentView doc={sample} audience="client" className="rounded-md shadow-[0_1px_3px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.05)]" />
        </div>
      </aside>
    </div>
  );
}

/** A small sketch of each layout for the picker. */
function TemplateThumb({ template, accent }: { template: Template; accent: string }) {
  const head = template === "bold" ? accent : "#fff";
  const ink = template === "minimal" ? "#18191A" : accent;
  return (
    <span className="block overflow-hidden rounded-[4px] border border-line bg-white" aria-hidden>
      {template === "classic" && <span className="block h-1" style={{ background: accent }} />}
      <span className="flex items-center justify-between px-2 py-1.5" style={{ background: head }}>
        <span className="h-2 w-8 rounded-sm" style={{ background: template === "bold" ? "rgba(255,255,255,0.85)" : "#D8D6D0" }} />
        <span className="h-2.5 w-6 rounded-sm" style={{ background: template === "bold" ? "rgba(255,255,255,0.85)" : ink }} />
      </span>
      <span className="block space-y-1 px-2 py-1.5">
        <span className="block h-1.5 rounded-sm" style={{ background: template === "minimal" ? "#fff" : `color-mix(in srgb, ${accent} 12%, white)`, borderBottom: template === "minimal" ? "1px solid #18191A" : undefined }} />
        <span className="block h-1 w-4/5 rounded-sm bg-[#ECEBE7]" />
        <span className="block h-1 w-3/5 rounded-sm bg-[#ECEBE7]" />
        <span className="ml-auto block h-2 w-10 rounded-sm" style={{ background: template === "minimal" ? "#18191A" : accent }} />
      </span>
    </span>
  );
}

/** A made-up quote or invoice with the business's real details, to preview the look. */
function sampleDocument(
  doc: DocumentsFormProps["documents"][number] | undefined,
  business: DocumentsFormProps["business"],
  biz: { address: string; phone: string; email: string; website: string; taxNumber: string },
  look: DocLook,
  logo: string | undefined,
): DocView {
  const kind = doc?.kind ?? "quote";
  const quote = kind === "quote";
  const lines = [
    { id: "a", description: "First consultation", qty: 1, unit: "hour", price: 120, total: 120 },
    { id: "b", description: "Follow-up sessions", qty: 4, unit: "hour", price: 85, total: 340 },
    { id: "c", description: "Materials and supplies", qty: 1, unit: "each", price: 40, total: 40 },
  ];
  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  const rate = business.taxRate ?? 0;
  const tax = Math.round(subtotal * rate) / 100;
  const total = subtotal + tax;
  const issued = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const days = doc?.dueDays ?? (quote ? 30 : 14);
  const due = days > 0 ? iso(new Date(issued.getTime() + days * 86_400_000)) : undefined;
  const totals: DocView["totals"] = rate > 0
    ? [{ label: "Subtotal", value: subtotal }, { label: business.taxName || "Tax", value: tax, rate }, { label: "Total", value: total, strong: true }]
    : [{ label: "Total", value: total, strong: true }];
  return {
    id: "sample",
    kind,
    label: doc?.label.trim() || (quote ? "Quote" : "Invoice"),
    number: formatNumber(doc?.prefix ?? (quote ? "Q-" : "INV-"), 7),
    title: quote ? "Service plan" : "Work in December",
    intro: quote ? "A first consultation, four follow-up sessions and the materials we talked about." : undefined,
    notes: doc?.notes.trim() || undefined,
    terms: doc?.footer.trim() || undefined,
    issued: iso(issued),
    due,
    extra: [],
    customer: { name: "Alex Morgan", email: "alex@example.com", phone: "604 555 0182", address: "88 Oak Street, Vancouver BC" },
    business: {
      name: business.name,
      currency: business.currency,
      timezone: business.timezone,
      address: biz.address.trim() || undefined,
      phone: biz.phone.trim() || undefined,
      email: biz.email.trim() || undefined,
      website: biz.website.trim() || undefined,
      taxNumber: biz.taxNumber.trim() || undefined,
      logo,
    },
    look,
    lines,
    totals,
    total,
    ...(quote ? {} : { balance: total }),
    canAccept: false,
    canPay: false,
    state: "sent",
  };
}
