"use client";

import { useEffect, useMemo, useState } from "react";
import { CLICK_KINDS, CLICK_KIND_LABEL, type PageClicks } from "@/engine/siteClicks";
import { toWebImage } from "@/lib/heic";
import Link from "next/link";
import QRCode from "qrcode";
import { Copy, Download, ExternalLink, ImagePlus, Megaphone, Plus, Scissors, Search, Share2 } from "lucide-react";
import { Needle } from "@/components/brand/SewingIcons";
import { DatePicker } from "@/components/ui/DatePicker";
import { useEditOptional } from "@/components/edit/editContext";
import { Dialog } from "@/components/edit/Dialog";
import { CopyButton } from "@/components/booking/ShareBookingLink";
import { duplicateLandingPage, landingSlug, newLandingPage, offerState } from "@/engine/site";
import { RESERVED_PAGE_SLUGS, type Blueprint, type SitePage } from "@/schema/blueprint";

type Stats = Record<string, { views: number; leads: number }>;
type Upload = (name: string, size: number, mime: string) => Promise<{ path: string; url: string } | { error: string }>;

/** Where a link gets shared: its tags, so visits and leads show which post or ad they came from. */
const CHANNELS: { label: string; source: string; medium: string }[] = [
  { label: "Instagram (bio or story)", source: "instagram", medium: "social" },
  { label: "Facebook post", source: "facebook", medium: "social" },
  { label: "Facebook / Instagram ad", source: "meta", medium: "paid" },
  { label: "Google ad", source: "google", medium: "cpc" },
  { label: "TikTok", source: "tiktok", medium: "social" },
  { label: "LinkedIn", source: "linkedin", medium: "social" },
  { label: "Email newsletter", source: "newsletter", medium: "email" },
  { label: "Flyer or QR code", source: "flyer", medium: "print" },
];
const tagged = (url: string, slug: string, c: { source: string; medium: string }) => `${url}?utm_source=${c.source}&utm_medium=${c.medium}&utm_campaign=${slug}`;

/**
 * Landing pages: one page per offer, campaign or ad, each with its own link and link preview.
 * Visits and leads per page (last 30 days) show which posts and ads work.
 */
/** What visitors clicked on each page: buttons and links by kind, and the page's own moments. */
export function ClickBreakdown({ pages, clicks }: { pages: { id: string; title: string }[]; clicks: PageClicks }) {
  const withClicks = pages.filter((p) => clicks[p.id]?.total);
  const [pick, setPick] = useState<string | null>(null);
  const current = withClicks.find((p) => p.id === pick) ?? withClicks[0];
  return (
    <section className="card overflow-hidden">
      <div className="border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold">What visitors clicked</h2>
        <p className="mt-0.5 text-[13px] text-muted">Every button and link on your website and landing pages is counted: booking, calls, emails, directions, other sites, and moments a page reports (like “Quiz started”).</p>
      </div>
      {!current ? (
        <p className="px-4 py-6 text-center text-sm text-muted">No clicks yet. They show here as soon as visitors use your pages.</p>
      ) : (
        <>
          {withClicks.length > 1 && (
            <div className="flex flex-wrap gap-1.5 border-b border-line px-4 py-2.5 text-sm">
              {withClicks.map((p) => (
                <button key={p.id} type="button" onClick={() => setPick(p.id)} aria-pressed={p.id === current.id} className={`rounded-md border px-2.5 py-1 ${p.id === current.id ? "border-accent bg-accent-tint text-ink" : "border-line text-muted hover:text-ink"}`}>
                  {p.title} <span className="num text-faint">{clicks[p.id].total}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2 px-4 pt-3">
            {CLICK_KINDS.filter((k) => clicks[current.id].byKind[k]).map((k) => (
              <span key={k} className="rounded-md bg-ground px-2 py-1 text-xs text-muted">{CLICK_KIND_LABEL[k]} <span className="num text-ink">{clicks[current.id].byKind[k]}</span></span>
            ))}
          </div>
          <table className="mt-2 w-full text-sm">
            <tbody>
              {clicks[current.id].items.slice(0, 25).map((it) => (
                <tr key={`${it.kind}:${it.label}`} className="border-t border-line-soft">
                  <td className="px-4 py-2">{it.label}</td>
                  <td className="px-3 py-2"><span className={`rounded px-1.5 py-0.5 text-xs font-medium ${it.kind === "book" ? "bg-accent-tint text-accent" : it.kind === "event" ? "bg-info/10 text-info" : "bg-ink/[0.06] text-muted"}`}>{CLICK_KIND_LABEL[it.kind]}</span></td>
                  <td className="num px-4 py-2 text-right">{it.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

export function LandingPages({ bp, siteUrl, editBase, stats, clicks = {}, photos, upload }: { bp: Blueprint; siteUrl: string; editBase: string; stats: Stats; clicks?: PageClicks; photos: Record<string, string>; upload: Upload }) {
  const edit = useEditOptional();
  const pages = useMemo(() => bp.site?.pages ?? [], [bp.site?.pages]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<{ page: SitePage | null } | null>(null);
  const [share, setShare] = useState<SitePage | null>(null);
  const [removing, setRemoving] = useState<SitePage | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!edit) return null;
  const shown = pages.filter((p) => `${p.title} ${p.slug} ${p.description ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  const home = stats.home ?? { views: 0, leads: 0 };
  const rate = (s: { views: number; leads: number }) => (s.views ? `${Math.round((s.leads / s.views) * 1000) / 10}%` : "–");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <p className="min-w-0 flex-1 text-sm text-muted">A page for each offer, campaign or ad, with its own link for posts and ads. Leads say which page and which post or ad they came from.</p>
        <button type="button" className="btn-primary" onClick={() => setOpen({ page: null })}><Plus className="h-4 w-4" /> New landing page</button>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5">
          <label className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <input className="input py-1.5 pl-8" placeholder="Search landing pages" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search landing pages" />
          </label>
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setOpen({ page: null })}><Plus className="h-4 w-4" /> Add</button>
        </div>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr className="border-b border-line">
              <th className="px-4 py-2 font-medium">Page</th>
              <th className="num px-3 py-2 text-right font-medium">Visits</th>
              <th className="num px-3 py-2 text-right font-medium">Leads</th>
              <th className="num hidden px-3 py-2 text-right font-medium md:table-cell" title="Clicks on booking buttons and links (Tailor Waves' booking page or a booking site like Jane)">Booking clicks</th>
              <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Converts</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-line-soft text-muted">
              <td className="px-4 py-2.5">Home page <span className="text-faint">/</span></td>
              <td className="num px-3 py-2.5 text-right">{home.views}</td>
              <td className="num px-3 py-2.5 text-right">{home.leads}</td>
              <td className="num hidden px-3 py-2.5 text-right md:table-cell">{clicks.home?.byKind.book ?? 0}</td>
              <td className="num hidden px-3 py-2.5 text-right sm:table-cell">{rate(home)}</td>
              <td />
            </tr>
            {shown.map((p) => {
              const s = stats[p.id] ?? { views: 0, leads: 0 };
              const url = `${siteUrl}/${p.slug}`;
              return (
                <tr key={p.id} className="border-b border-line-soft last:border-0 hover:bg-ground/60">
                  <td className="px-4 py-2.5">
                    <Link href={`${editBase}?page=${p.id}`} className="font-medium hover:underline">{p.title}</Link>
                    <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                      <span className="truncate">/{p.slug}{p.noindex ? " · hidden from search" : ""}</span>
                      <OfferBadge page={p} tz={bp.business.timezone} />
                    </span>
                  </td>
                  <td className="num px-3 py-2.5 text-right">{s.views}</td>
                  <td className="num px-3 py-2.5 text-right">{s.leads}</td>
                  <td className="num hidden px-3 py-2.5 text-right md:table-cell">{clicks[p.id]?.byKind.book ?? 0}</td>
                  <td className="num hidden px-3 py-2.5 text-right sm:table-cell">{rate(s)}</td>
                  <td className="px-4 py-2.5">
                    <span className="flex justify-end gap-1">
                      <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setShare(p)}><Share2 className="h-3.5 w-3.5" /> Share</button>
                      <a className="rounded-md p-1.5 text-muted hover:bg-ground hover:text-ink" href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${p.title}`}><ExternalLink className="h-4 w-4" /></a>
                      <button type="button" className="rounded-md p-1.5 text-muted hover:bg-ground hover:text-ink" onClick={() => setOpen({ page: p })} aria-label={`Settings for ${p.title}`}><Needle className="h-4 w-4" /></button>
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-muted hover:bg-ground hover:text-ink"
                        aria-label={`Duplicate ${p.title}`}
                        title="Duplicate (for the next campaign or a variant)"
                        onClick={async () => {
                          const copy = duplicateLandingPage(bp, p);
                          const err = await edit.applyNow([{ op: "putSitePage", page: copy }], `Duplicate landing page ${p.title}`);
                          setMsg(err ?? `Made a copy at /${copy.slug}.`);
                        }}
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                      <button type="button" className="rounded-md p-1.5 text-muted hover:bg-ground hover:text-bad" onClick={() => setRemoving(p)} aria-label={`Delete ${p.title}`}><Scissors className="h-4 w-4" /></button>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!pages.length && (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
            <Megaphone className="h-6 w-6 text-faint" />
            <p className="text-sm font-medium">No landing pages yet</p>
            <p className="max-w-sm text-[13px] text-muted">Make one for your next offer, post or ad — or ask the assistant: “make a landing page for our December sale, in the style of this picture”.</p>
          </div>
        )}
        {pages.length > 0 && !shown.length && <p className="px-4 py-6 text-center text-sm text-muted">No landing pages match “{q}”.</p>}
      </div>
      {msg && <p role="status" className="text-[13px] text-accent">{msg}</p>}
      <p className="text-xs text-faint">Visits, leads and clicks are for the last 30 days. Each visitor counts once per button per visit. Day by day and per page: <Link href={editBase.replace(/\/website$/, "/analytics")} className="text-accent hover:underline">Analytics</Link>.</p>

      <ClickBreakdown pages={[{ id: "home", title: "Home page" }, ...pages.map((p) => ({ id: p.id, title: p.title }))]} clicks={clicks} />

      {open && <PageDialog bp={bp} page={open.page} photos={photos} upload={upload} onClose={() => setOpen(null)} onSaved={(t) => { setOpen(null); setMsg(t); }} />}

      <Dialog open={!!share} onClose={() => setShare(null)} title={share ? `Share “${share.title}”` : "Share"}>
        {share && (
          <div className="space-y-3">
            <p className="text-[13px] text-muted">Use a different link for each place you share it, so you can see which one brings visits and leads.</p>
            <Row label="Plain link" text={`${siteUrl}/${share.slug}`} />
            {CHANNELS.map((c) => <Row key={c.source + c.medium} label={c.label} text={tagged(`${siteUrl}/${share.slug}`, share.slug, c)} />)}
            <QrCode url={tagged(`${siteUrl}/${share.slug}`, share.slug, { source: "flyer", medium: "print" })} name={share.slug} />
          </div>
        )}
      </Dialog>

      <Dialog open={!!removing} onClose={() => setRemoving(null)} title="Delete this landing page?" size="sm">
        {removing && (
          <div className="space-y-4">
            <p className="text-sm text-muted">Links to /{removing.slug} in posts and ads will stop working. You can undo this from the change history.</p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setRemoving(null)}>Cancel</button>
              <button
                type="button"
                className="btn bg-bad text-white hover:opacity-90"
                onClick={async () => {
                  const err = await edit.applyNow([{ op: "removeSitePage", pageId: removing.id }], `Delete landing page ${removing.title}`);
                  setRemoving(null);
                  setMsg(err ?? `Deleted ${removing.title}.`);
                }}
              >
                Delete
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

/** "Ends in 3 days" / "Ended" next to a page with an end date (worked out from today, never stored). */
function OfferBadge({ page, tz }: { page: SitePage; tz: string }) {
  const o = offerState(page, tz);
  if (!page.endsOn) return null;
  if (o.state === "ended") return <span className="rounded bg-ink/[0.06] px-1.5 text-xs font-medium text-muted">Ended</span>;
  const soon = (o.daysLeft ?? 99) <= 3;
  return <span className={`rounded px-1.5 text-xs font-medium ${soon ? "bg-red-50 text-red-700" : "bg-accent-tint text-accent"}`}>{o.daysLeft === 0 ? "Ends today" : `Ends in ${o.daysLeft} day${o.daysLeft === 1 ? "" : "s"}`}</span>;
}

/** A QR code of the flyer link, to download for posters, flyers and the counter. */
function QrCode({ url, name }: { url: string; name: string }) {
  const [png, setPng] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(url, { width: 1024, margin: 2, color: { dark: "#1f1b14", light: "#ffffff" } }).then((d) => live && setPng(d)).catch(() => {});
    return () => {
      live = false;
    };
  }, [url]);
  if (!png) return null;
  return (
    <div className="flex items-center gap-3 border-t border-line pt-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
      <img src={png} alt={`QR code for /${name}`} className="h-24 w-24 rounded-md border border-line" />
      <div className="text-[13px] text-muted">
        <p className="font-medium text-ink">QR code for flyers and posters</p>
        <p>Scans count as “flyer” visits.</p>
        <a href={png} download={`${name}-qr.png`} className="btn-ghost mt-2 px-3 py-1.5 text-sm"><Download className="h-4 w-4" /> Download</a>
      </div>
    </div>
  );
}

function Row({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="label">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md border border-line-soft bg-ground px-2.5 py-1.5 font-mono text-xs">{text}</code>
        <CopyButton text={text} label="Copy" />
      </div>
    </div>
  );
}

/** New landing page (title, offer, address) or a page's settings (also its link preview and search visibility). */
function PageDialog({ bp, page, photos, upload, onClose, onSaved }: { bp: Blueprint; page: SitePage | null; photos: Record<string, string>; upload: Upload; onClose: () => void; onSaved: (msg: string) => void }) {
  const edit = useEditOptional()!;
  const [title, setTitle] = useState(page?.title ?? "");
  const [offer, setOffer] = useState(page?.description ?? "");
  const [slug, setSlug] = useState(page?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(!!page);
  const [noindex, setNoindex] = useState(!!page?.noindex);
  const [image, setImage] = useState(page?.image);
  const [preview, setPreview] = useState(page?.image ? photos[page.image.path] : undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const autoSlug = slugTouched ? slug : title ? landingSlug(title, bp) : "";
  const taken = (bp.site?.pages ?? []).some((p) => p.slug === autoSlug && p.id !== page?.id) || RESERVED_PAGE_SLUGS.includes(autoSlug);

  const pick = async (picked: File | undefined) => {
    if (!picked) return;
    const f = await toWebImage(picked).catch((e: Error) => { setErr(e.message); return null; });
    if (!f) return;
    const t = await upload(f.name, f.size, f.type);
    if ("error" in t) return setErr(t.error);
    const r = await fetch(t.url, { method: "PUT", body: f, headers: { "content-type": f.type } }).catch(() => null);
    if (!r?.ok) return setErr("Couldn’t upload the photo.");
    setImage({ path: t.path, name: f.name.slice(0, 255) });
    setPreview(URL.createObjectURL(f));
  };
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const endsOn = String(new FormData(e.currentTarget).get("endsOn") ?? "").slice(0, 10);
    if (!title.trim() || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(autoSlug) || taken) return;
    setBusy(true);
    setErr(null);
    const base = page ?? newLandingPage(bp, { title: title.trim(), offer: offer.trim() || undefined, slug: autoSlug });
    const next: SitePage = { ...base, title: title.trim().slice(0, 80), slug: autoSlug, ...(offer.trim() ? { description: offer.trim().slice(0, 200) } : {}), ...(image ? { image } : {}), ...(noindex ? { noindex: true } : {}) };
    if (!offer.trim()) delete next.description;
    if (!image) delete next.image;
    if (!noindex) delete next.noindex;
    if (/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) next.endsOn = endsOn;
    else delete next.endsOn;
    const failed = await edit.applyNow([{ op: "putSitePage", page: next }], page ? `Update landing page ${next.title}` : `Add landing page ${next.title}`);
    setBusy(false);
    if (failed) return setErr(failed);
    onSaved(page ? "Saved." : `Made /${next.slug}. Open it to change the words, or ask the assistant to design it.`);
  };

  return (
    <Dialog open onClose={onClose} title={page ? "Landing page settings" : "New landing page"}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="lp-title">Headline</label>
          <input id="lp-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="20% off your first visit" maxLength={80} required autoFocus />
        </div>
        <div>
          <label className="label" htmlFor="lp-offer">The offer, in a sentence</label>
          <textarea id="lp-offer" className="input" rows={2} value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="Book any service before December 31 and save 20%." maxLength={200} />
          <p className="mt-1 text-xs text-muted">Also the text people see when the link is posted.</p>
        </div>
        <div>
          <label className="label" htmlFor="lp-slug">Address</label>
          <div className="flex items-center gap-1 text-sm">
            <span className="text-muted">/</span>
            <input id="lp-slug" className="input num" value={autoSlug} onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 60)); }} required />
          </div>
          {taken && <p className="mt-1 text-xs text-bad">That address is taken.</p>}
          {page && slug !== page.slug && <p className="mt-1 text-xs text-red-700">Links already shared to /{page.slug} will stop working.</p>}
        </div>
        <div>
          <p className="label">Picture when the link is shared</p>
          <div className="flex items-center gap-3">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed storage URL or a local preview
              <img src={preview} alt="" className="h-16 w-28 rounded-md border border-line object-cover" />
            ) : (
              <span className="flex h-16 w-28 items-center justify-center rounded-md border border-dashed border-line text-faint"><ImagePlus className="h-5 w-5" /></span>
            )}
            <label className="btn-ghost cursor-pointer text-sm">
              {preview ? "Change" : "Add a photo"}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
            </label>
            {preview && <button type="button" className="text-xs text-muted hover:text-ink" onClick={() => { setImage(undefined); setPreview(undefined); }}>Remove</button>}
          </div>
          <p className="mt-1 text-xs text-muted">Wide photos work best (1200 × 630). Without one, your cover photo is used.</p>
        </div>
        <div>
          <label className="label" htmlFor="lp-ends">Offer ends <span className="font-normal text-muted">(optional)</span></label>
          <div className="max-w-[220px]"><DatePicker id="lp-ends" name="endsOn" defaultValue={page?.endsOn ?? ""} /></div>
          <p className="mt-1 text-xs text-muted">After this day the page says the offer has ended, so old posts and ads don’t promise it.</p>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={noindex} onChange={(e) => setNoindex(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--accent)]" />
          <span>Keep it out of Google <span className="block text-xs text-muted">For pages only meant for an ad or a short offer.</span></span>
        </label>
        {err && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800">{err}</p>}
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy || taken || !title.trim()}>{busy ? "Saving…" : page ? "Save" : "Make the page"}</button>
        </div>
      </form>
    </Dialog>
  );
}
