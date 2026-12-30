"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Maximize2, MessageSquarePlus, Minimize2, Monitor, MousePointerClick, Smartphone, Sparkles, X } from "lucide-react";
import { shortPageName } from "@/engine/siteNames";
import { askAssistant } from "@/components/chat/askAssistant";
import { commentLabel, siteCommentsMessage, siteCommentsShown, type SiteCommentTarget } from "@/engine/siteComments";
import { useEditOptional } from "@/components/edit/editContext";
import type { Catalog } from "@/booking/service";
import type { Blueprint, Site, SitePage } from "@/schema/blueprint";
import { publishableSections, setSectionText, type SiteCode } from "@/engine/site";
import { pageFor, pageSource, withPageLink, type PageLinkRef } from "@/engine/sitePages";
import type { Operation } from "@/schema/changeSet";
import { SiteView } from "./SiteView";
import { CommentBox } from "@/components/edit/CommentBox";
import { addSection, editSection, newSectionId, sectionLabel, SITE_SECTION_KINDS, type SiteEditOp, type SiteSectionKind } from "@/engine/siteEdit";
import type { SiteEditor } from "./SiteEditChrome";
import { SiteMediaPicker, type UploadTarget } from "./SiteMediaPicker";
import { SitePreviewFrame } from "./SitePreviewFrame";
import type { SiteLists } from "@/engine/siteLists";

/** A comment pinned where the owner clicked (x, y within the page preview). */
interface Pin {
  id: string;
  target: SiteCommentTarget;
  text: string;
  x: number;
  y: number;
  /** The preview's width when it was placed (keeps the comment box on the page). */
  width: number;
}

const noContact = async () => ({ message: "This is a preview — the form works on your live website." });

/**
 * The website as visitors see it, with its words click-to-type. Comment mode: click anything
 * (also inside custom sections) to pin a comment on it; the comments go to the assistant together. Links and the contact form don't
 * go anywhere here; Save publishes the words through the same change set as the section editor.
 */
export function SiteLiveEditor({ bp, site, catalog, lists, photos: saved, bookHref, currency, code, capture, page, inDraft, upload, linkBase, commentsInto, fill, library }: {
  /** The editor's own address (without ?page=): the website's menu and links to its pages open that page here. */
  linkBase?: string;
  /** The id of an element elsewhere on the screen (the assistant's column) where the comments are listed. */
  commentsInto?: string;
  /** The website's photos (Website › Images) with signed links: the picker offers them too, also ones no page uses yet. */
  library?: { path: string; name: string; url: string }[];
  /** Fills its box (the setup review): no full-screen button, no frame. */
  fill?: boolean; /** A landing page instead of the home page. */ page?: SitePage; /** Edits go into a draft, not the live site. */ inDraft?: boolean; bp: Blueprint; site: Site; catalog: Catalog | null; /** Tables the website reads live (site.lists). */ lists?: SiteLists | null; photos: Record<string, string>; bookHref: string | null; currency: string; code?: SiteCode; capture?: { keys: Record<string, string>; save: (sectionId: string, key: string, html: string) => Promise<unknown> }; /** Where a new photo goes (without it, no uploading here). */ upload?: UploadTarget }) {
  const edit = useEditOptional();
  const original = page?.sections ?? site.sections;
  const [sections, setSections] = useState(original);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [commenting, setCommenting] = useState(false);
  const [pins, setPins] = useState<Pin[]>([]);
  const [draft, setDraft] = useState<Omit<Pin, "id" | "text"> | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [lit, setLit] = useState<string | null>(null);
  // Full screen: the page fills the window, with the toolbar on top (Escape or the button closes it).
  const [full, setFull] = useState(false);
  // Click to edit: what's selected (a section's bar or a card), the photo and icon picker, and computer or phone.
  const [selected, setSelected] = useState<string | null>(null);
  const [picking, setPicking] = useState<{ section: string; item?: number; kind: "card" | "photo" | "gallery" | "slot"; slot?: string } | null>(null);
  const [device, setDevice] = useState<"computer" | "phone">("computer");
  // Photos uploaded here, shown before they're saved.
  const [fresh, setFresh] = useState<Record<string, string>>({});
  const photos = { ...saved, ...fresh };
  const page$ = useRef<HTMLDivElement>(null);
  // The assistant's column, where the comments are listed (when the screen has one).
  const [commentsHere, setCommentsHere] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the element is only there once the screen is drawn
    if (commentsInto) setCommentsHere(document.getElementById(commentsInto));
  }, [commentsInto]);
  const router = useRouter();
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || picking) return;
      if (e.target instanceof HTMLElement && e.target.isContentEditable) return;
      setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, picking]);
  useEffect(() => {
    if (!full) return;
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      // Escape first closes an open comment box or the assistant; only then full screen.
      if (e.key !== "Escape" || e.defaultPrevented || draft) return;
      if (e.target instanceof Element && e.target.closest("[data-comment-ui], [role=dialog]")) return;
      setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = was;
      window.removeEventListener("keydown", onKey);
    };
  }, [full, draft]);
  if (!edit) return null;

  /** A point on screen → a point on the preview page (scrolls with it). */
  const local = (clientX: number, clientY: number) => {
    const r = page$.current!.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top, width: r.width };
  };
  /** An element, also one inside the phone view's frame (another window, so instanceof doesn't hold). */
  const elOf = (t: EventTarget | null) => (t && typeof (t as Element).closest === "function" ? (t as Element) : null);
  const ui = (t: EventTarget | null) => !!elOf(t)?.closest("[data-comment-ui]");
  /** What a click means: an icon as a whole, and click-to-type words as the heading or paragraph they're in. */
  const subject = (raw: Element) => {
    const el = raw.closest("svg") ?? raw;
    const up = el.getAttribute("role") === "textbox" ? el.parentElement : null;
    return up && /^(H[1-6]|P|BLOCKQUOTE|FIGCAPTION|DIV)$/.test(up.tagName) && up.closest("[data-site-section]") ? up : el;
  };
  const pickHere = (e: React.MouseEvent) => {
    if (!commenting || ui(e.target) || e.target instanceof HTMLIFrameElement) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type !== "click") return;
    const el = subject(e.target as Element);
    const sec = el.closest<HTMLElement>("[data-site-section]");
    if (!sec) return;
    const text = (el instanceof HTMLElement ? el.innerText : el.textContent) || el.getAttribute("alt") || "";
    setDraft({
      target: { sectionId: sec.dataset.siteSection!, sectionType: sec.dataset.siteSectionType ?? sec.dataset.siteSection!, tag: el.tagName.toLowerCase(), text: text.replace(/\s+/g, " ").trim().slice(0, 160) },
      ...local(e.clientX, e.clientY),
    });
  };
  const addPin = (text: string) => {
    if (!draft || !text.trim()) return;
    setPins((x) => [...x, { ...draft, id: crypto.randomUUID(), text: text.trim().slice(0, 1000) }]);
    setDraft(null);
  };
  const sendComments = () => {
    const comments = pins.map(({ target, text }) => ({ target, text }));
    const ok = askAssistant({ message: siteCommentsMessage(comments, page ? { id: page.id, title: page.title } : undefined), shown: siteCommentsShown(comments) });
    if (!ok) return setMsg({ text: "The assistant isn’t available here.", bad: true });
    setPins([]);
    setDraft(null);
    setCommenting(false);
    setMsg({ text: "Sent to the assistant." });
  };

  /** This page saved with these sections (the home page with the whole site, else the page). */
  const saveOp = (secs: typeof sections): Operation =>
    page ? { op: "putSitePage", page: { ...page, sections: publishableSections(secs) } } : { op: "setSite", site: { ...site, sections: publishableSections(secs) } };
  // The website's other pages a card can link to, and their stand-in addresses here (links don't go anywhere in the editor).
  const others = (bp.site?.pages ?? []).filter((p) => p.id !== page?.id).map((p) => ({ id: p.id, name: p.menu || shortPageName(p.title, p.slug) }));
  const hrefOf = (id: string) => {
    if (!linkBase) return "#";
    const u = new URL(linkBase, "https://x.invalid");
    if (id) u.searchParams.set("page", id);
    else u.searchParams.delete("page");
    return `${u.pathname}${u.search}`;
  };
  const pageLinks = Object.fromEntries((bp.site?.pages ?? []).map((p) => [p.id, hrefOf(p.id)]));
  /** A link clicked in the page: one of the website's pages opens here; any other says where it goes. */
  const follow = (a: HTMLAnchorElement) => {
    const raw = a.getAttribute("href") ?? "";
    if (!raw || raw === "#" || raw.startsWith("#")) return;
    if (linkBase && raw.startsWith(new URL(linkBase, "https://x.invalid").pathname)) {
      if (dirty && !window.confirm("Leave this page without saving your changes?")) return;
      router.push(raw);
      return;
    }
    let where = raw;
    try {
      const u = new URL(raw, window.location.href);
      where = u.protocol === "tel:" ? `a call to ${decodeURIComponent(u.pathname)}` : u.protocol === "mailto:" ? `an email to ${decodeURIComponent(u.pathname)}` : u.origin === window.location.origin ? (u.pathname.startsWith("/book") ? "your booking page" : u.pathname) : u.hostname.replace(/^www\./, "");
    } catch {
      // keep it as written
    }
    setMsg({ text: `On your live website this goes to ${where}.` });
  };
  const setLink = async (ref: PageLinkRef, to: string | null) => {
    setMsg(null);
    if (to !== "new") {
      setSections((x) => withPageLink(x, ref, to));
      setDirty(true);
      return;
    }
    // Make a page from the card (its words and photo), link it, save, and open it to fill in.
    const src = pageSource(sections, ref, catalog?.services ?? []);
    if (!src) return setMsg({ text: "Save your changes first, then make the page.", bad: true });
    const made = pageFor(bp, src, { menu: src.kind === "allWork" });
    setBusy(true);
    // The page's own save comes first: saving the home page saves the whole site, pages included.
    const err = await edit.applyNow([saveOp(withPageLink(sections, ref, made.id)), { op: "putSitePage", page: made }], `Make a page for ${src.title || "a card"}`);
    setBusy(false);
    if (err) return setMsg({ text: err, bad: true });
    setDirty(false);
    const u = new URL(window.location.href);
    u.searchParams.set("page", made.id);
    router.push(`${u.pathname}${u.search}`);
  };

  const save = async () => {
    setBusy(true);
    setMsg(null);
    const err = await edit.applyNow([saveOp(sections)], page ? `Edit the words of ${page.title}` : "Edit the website’s words");
    setBusy(false);
    if (err) return setMsg({ text: err, bad: true });
    setDirty(false);
    setMsg({ text: inDraft ? "Saved in the preview. Visitors see it once you publish." : "Saved — your website is updated." });
  };

  const change = (next: (x: typeof sections) => typeof sections) => {
    setSections(next);
    setDirty(true);
    setMsg(null);
  };
  const services = !!catalog?.services?.length;
  const editor: SiteEditor = {
    selected,
    select: setSelected,
    op: (id: string, e: SiteEditOp) => change((x) => editSection(x, id, e)),
    add: (afterId: string | null, kind: SiteSectionKind) => {
      const id = newSectionId(site, sections, kind, page);
      change((x) => addSection(x, afterId, kind, id));
      setSelected(`sec:${id}`);
      // Bring the new section into view once it's drawn.
      setTimeout(() => page$.current?.ownerDocument.querySelector(`[data-site-section="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
    },
    media: (t) => (upload ? setPicking(t) : setMsg({ text: "Photos can’t be added here.", bad: true })),
    link: { pages: others, set: (ref, to) => void setLink(ref, to) },
    buttons: [...(bookHref ? (["book"] as const) : []), ...(site.contact ? (["contact"] as const) : []), ...(bp.business.phone ? (["call"] as const) : [])],
    kinds: SITE_SECTION_KINDS.map((k) => k.kind).filter((k) => (k !== "contact" || site.contact) && (k !== "services" || services) && (k !== "team" || !!catalog?.practitioners?.length)),
  };
  // The picker: what it's for, and the photos already on the website to pick from.
  const target = picking && sections.find((x) => x.id === picking.section);
  const item = target && picking?.item !== undefined && (target.type === "features" || target.type === "work") ? target.items[picking.item] : undefined;
  const usedPhotos = (() => {
    const seen = new Map<string, { path: string; name: string; url: string }>();
    const put = (im?: { path: string; name: string }) => { if (im && photos[im.path] && !seen.has(im.path)) seen.set(im.path, { ...im, url: photos[im.path] }); };
    put(bp.business.cover);
    for (const x of sections) {
      if ("image" in x) put(x.image);
      if (x.type === "gallery") x.images.forEach(put);
      if (x.type === "work" || x.type === "features") x.items.forEach((i) => put(i.image));
    }
    for (const [path, url] of Object.entries(fresh)) if (!seen.has(path)) seen.set(path, { path, name: path.split("/").pop() ?? "photo", url });
    for (const im of library ?? []) if (!seen.has(im.path)) seen.set(im.path, im);
    return [...seen.values()];
  })();
  const remember = (imgs: { path: string; url: string }[]) => setFresh((f) => ({ ...f, ...Object.fromEntries(imgs.filter((i) => !saved[i.path]).map((i) => [i.path, i.url])) }));

  const view = (
    <SiteView
      bp={bp}
      sections={sections}
      catalog={catalog}
      lists={lists}
      photos={photos}
      bookHref={bookHref}
      contact={site.contact ? noContact : null}
      currency={currency}
      code={code}
      capture={capture}
      {...(page ? { chrome: page.chrome ?? "standard", pageId: page.id, homeHref: hrefOf("") } : {})}
      pageLinks={pageLinks}
      linking={commenting ? undefined : { pages: others, set: (ref, to) => void setLink(ref, to) }}
      editor={commenting ? undefined : editor}
      edit={(id, key, value) => change((x) => setSectionText(x, id, key, value))}
      pick={commenting ? (sectionId, p) => {
        const sec = page$.current?.querySelector<HTMLElement>(`[data-site-section="${CSS.escape(sectionId)}"]`);
        setDraft({
          target: { sectionId, sectionType: "custom", component: sec?.dataset.siteComponent, tag: p.tag, text: p.text, path: p.path },
          ...local(p.clientX, p.clientY),
        });
      } : undefined}
    />
  );

  const toggleFull = () => {
    setDraft(null);
    setHover(null);
    setFull((f) => !f);
  };

  return (
    <div className={full ? "fixed inset-0 z-[35] flex flex-col bg-card" : fill ? "flex h-full min-h-0 flex-col overflow-hidden bg-card" : "overflow-hidden rounded-card border border-line"} {...(full ? { role: "region", "aria-label": "Page editor, full screen" } : {})}>
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-card px-4 py-2.5">
        {full && <span className="max-w-[16rem] truncate text-sm font-semibold text-ink">{shortPageName(page?.title ?? "Home", "Home")}</span>}
        {commenting ? <MessageSquarePlus className="h-4 w-4 text-accent" /> : <MousePointerClick className="h-4 w-4 text-accent" />}
        <p className="min-w-0 flex-1 text-[13px] text-muted">
          {commenting ? "Click anything on the page to leave a comment, then send them to the assistant." : "Click words to type over them, or a card or section to move, copy, hide or change it. Use + to add."}
        </p>
        {msg && <span role="status" className={`text-[13px] ${msg.bad ? "text-bad" : "text-accent"}`}>{msg.text}</span>}
        {dirty && (
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" disabled={busy} onClick={() => { setSections(original); setDirty(false); setMsg(null); }}>
            Discard
          </button>
        )}
        {device === "computer" && (
          <div role="group" aria-label="What a click does" className="inline-flex gap-0.5 rounded-md border border-line bg-rail p-0.5">
            {([false, true] as const).map((c) => (
              <button
                key={String(c)}
                type="button"
                aria-pressed={commenting === c}
                onClick={() => {
                  setCommenting(c);
                  setDraft(null);
                  setHover(null);
                }}
                title={c ? "Click a spot on the page to tell the assistant what to change there" : "Click words to type over them"}
                className={`inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-xs font-medium ${commenting === c ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}
              >
                {c ? <MessageSquarePlus className="h-3.5 w-3.5" /> : <MousePointerClick className="h-3.5 w-3.5" />} {c ? "Comment" : "Edit"}
              </button>
            ))}
          </div>
        )}
        <div role="group" aria-label="Show the page on" className="inline-flex gap-0.5 rounded-md border border-line bg-rail p-0.5">
          {(["computer", "phone"] as const).map((d) => (
            <button key={d} type="button" aria-pressed={device === d} onClick={() => { setDevice(d); setSelected(null); setDraft(null); setHover(null); }} title={d === "computer" ? "As on a computer" : "As on a phone"} className={`inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-xs font-medium ${device === d ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}>
              {d === "computer" ? <Monitor className="h-3.5 w-3.5" /> : <Smartphone className="h-3.5 w-3.5" />} {d === "computer" ? "Computer" : "Phone"}
            </button>
          ))}
        </div>
        <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={!dirty || busy} onClick={save}>
          {busy ? "Saving…" : "Save"}
        </button>
        {full && (
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => askAssistant({ message: "" })} title="The assistant can see this page and change it for you">
            <Sparkles className="h-4 w-4" /> Ask the assistant
          </button>
        )}
        {!fill && <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={toggleFull} title={full ? "Back to the normal view (Esc)" : "Edit the page using the whole window"} aria-pressed={full}>
          {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />} {full ? "Exit full screen" : "Full screen"}
        </button>}
      </div>
      {pins.length > 0 && !commentsHere && (
        <div className="border-b border-line bg-card px-4 py-3">
          <ol className="space-y-1.5" aria-label="Your comments">
            {pins.map((p, i) => (
              <li key={p.id} className={`flex items-start gap-2.5 rounded-md px-1.5 py-1 text-[13px] ${lit === p.id ? "bg-accent-tint" : ""}`} onMouseEnter={() => setLit(p.id)} onMouseLeave={() => setLit(null)}>
                <span className="num mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-on-accent">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-muted">{commentLabel(p.target)}</span>
                  <span className="block whitespace-pre-line text-ink">{p.text}</span>
                </span>
                <button type="button" className="rounded-md p-1 text-muted hover:bg-ink/[0.05] hover:text-ink" onClick={() => setPins((x) => x.filter((y) => y.id !== p.id))} aria-label={`Remove comment ${i + 1}`}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ol>
          <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
            {dirty && <span className="text-[13px] text-muted">Save or discard your word changes first.</span>}
            <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setPins([])}>Clear</button>
            <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={dirty} onClick={sendComments}>
              <Sparkles className="h-4 w-4" /> <span>Send {pins.length === 1 ? "comment" : `${pins.length} comments`} to the assistant</span>
            </button>
          </div>
        </div>
      )}
      {pins.length > 0 && commentsHere && createPortal(<div data-comment-ui><div className="border-b border-line bg-card px-4 py-3">
          <ol className="space-y-1.5" aria-label="Your comments">
            {pins.map((p, i) => (
              <li key={p.id} className={`flex items-start gap-2.5 rounded-md px-1.5 py-1 text-[13px] ${lit === p.id ? "bg-accent-tint" : ""}`} onMouseEnter={() => setLit(p.id)} onMouseLeave={() => setLit(null)}>
                <span className="num mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-on-accent">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-muted">{commentLabel(p.target)}</span>
                  <span className="block whitespace-pre-line text-ink">{p.text}</span>
                </span>
                <button type="button" className="rounded-md p-1 text-muted hover:bg-ink/[0.05] hover:text-ink" onClick={() => setPins((x) => x.filter((y) => y.id !== p.id))} aria-label={`Remove comment ${i + 1}`}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ol>
          <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
            {dirty && <span className="text-[13px] text-muted">Save or discard your word changes first.</span>}
            <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setPins([])}>Clear</button>
            <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={dirty} onClick={sendComments}>
              <Sparkles className="h-4 w-4" /> <span>Send {pins.length === 1 ? "comment" : `${pins.length} comments`} to the assistant</span>
            </button>
          </div>
        </div></div>, commentsHere)}
      {/* A preview: links stay put, so a stray click doesn't leave the editor. */}
      <div
        className={full || fill ? "min-h-0 flex-1 overflow-y-auto" : "max-h-[calc(100dvh-6.5rem)] min-h-[520px] overflow-y-auto"}
        onClickCapture={(e) => {
          if (commenting) return pickHere(e);
          const t = elOf(e.target);
          const a = t?.closest("a");
          if (a) {
            e.preventDefault();
            if (!ui(e.target) && !t?.closest("[contenteditable=true]")) follow(a as HTMLAnchorElement);
          }
          // A click outside the selected card or section's bar puts the bar away.
          if (selected && !ui(e.target) && !t?.closest("[data-edit-item]")) setSelected(null);
        }}
        // Comment mode: clicks pick things — no typing into words, no buttons pressing.
        onMouseDownCapture={pickHere}
        onMouseMove={(e) => {
          if (!commenting) return;
          const t = e.target as Element;
          if (ui(t) || t instanceof HTMLIFrameElement || !t.closest("[data-site-section]")) return setHover(null);
          const r = subject(t).getBoundingClientRect();
          const at = local(r.left, r.top);
          setHover({ x: at.x, y: at.y, w: r.width, h: r.height });
        }}
        onMouseLeave={() => setHover(null)}
      >
        <div ref={page$} className={`relative ${commenting ? "cursor-crosshair [&_*]:cursor-crosshair" : ""}`}>
        {device === "phone" ? (
          <div className="flex justify-center bg-rail px-3 py-6">
            <div className="w-[402px] max-w-full overflow-hidden rounded-[30px] border-[6px] border-[#1d2427] bg-white shadow-[0_16px_40px_-16px_rgb(0_0_0/0.4)]">
              <SitePreviewFrame theme={bp.theme} width={390} height={760} label="Your website on a phone">{view}</SitePreviewFrame>
            </div>
          </div>
        ) : (
          view
        )}
        {hover && <div aria-hidden className="pointer-events-none absolute z-40 rounded-[3px] border-2 border-accent bg-accent/[0.06]" style={{ left: hover.x - 2, top: hover.y - 2, width: hover.w + 4, height: hover.h + 4 }} />}
        {pins.map((p, i) => (
          <span
            key={p.id}
            data-comment-ui
            title={p.text}
            onMouseEnter={() => setLit(p.id)}
            onMouseLeave={() => setLit(null)}
            className={`num absolute z-40 flex h-6 w-6 -translate-y-full items-center justify-center rounded-full rounded-bl-none border-2 border-card bg-accent text-[11px] font-semibold text-on-accent shadow-pop ${lit === p.id ? "ring-2 ring-accent ring-offset-1" : ""}`}
            style={{ left: p.x, top: p.y }}
          >
            {i + 1}
          </span>
        ))}
        {draft && <CommentBox key={`${draft.x}:${draft.y}`} at={draft} label={commentLabel(draft.target)} onAdd={addPin} onCancel={() => setDraft(null)} />}
        </div>
      </div>
      {picking && target && upload && (
        <SiteMediaPicker
          title={picking.kind === "gallery" ? "Add photos" : picking.kind === "photo" || picking.kind === "slot" ? `Photo: ${sectionLabel(target)}` : `Picture for “${item?.title || "this card"}”`}
          icons={picking.kind === "card" && target.type === "features"}
          many={picking.kind === "gallery"}
          hint={item ? `${item.title} ${item.text} ${bp.business.name}` : bp.business.name}
          current={{ icon: item && "icon" in item && typeof item.icon === "string" ? item.icon : undefined, image: picking.kind === "slot" ? (target.type === "custom" && picking.slot ? target.slots?.[picking.slot]?.path : undefined) : (item?.image?.path ?? ("image" in target && picking.kind === "photo" ? target.image?.path : undefined)) }}
          used={usedPhotos}
          upload={upload}
          onIcon={(name) => { editor.op(target.id, { op: "media", index: picking.item ?? 0, media: { icon: name } }); setPicking(null); }}
          onPhotos={(imgs) => {
            remember(imgs);
            const pics = imgs.map(({ path, name }) => ({ path, name }));
            if (picking.kind === "slot") editor.op(target.id, { op: "slot", key: picking.slot ?? "", image: pics[0] });
            else if (picking.kind === "gallery") editor.op(target.id, { op: "addPhotos", images: pics });
            else if (picking.kind === "photo") editor.op(target.id, { op: "photo", image: pics[0] });
            else editor.op(target.id, { op: "media", index: picking.item ?? 0, media: { image: pics[0] } });
            setPicking(null);
          }}
          onClear={picking.kind === "card" ? () => { editor.op(target.id, { op: "media", index: picking.item ?? 0, media: null }); setPicking(null); } : picking.kind === "slot" && target.type === "custom" && picking.slot && target.slots?.[picking.slot] ? () => { editor.op(target.id, { op: "slot", key: picking.slot ?? "", image: null }); setPicking(null); } : undefined}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  );
}
