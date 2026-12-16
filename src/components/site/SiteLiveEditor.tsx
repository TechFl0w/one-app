"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Maximize2, MessageSquarePlus, Minimize2, MousePointerClick, Sparkles, X } from "lucide-react";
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
export function SiteLiveEditor({ bp, site, catalog, photos, bookHref, currency, code, capture, page, inDraft }: { /** A landing page instead of the home page. */ page?: SitePage; /** Edits go into a draft, not the live site. */ inDraft?: boolean; bp: Blueprint; site: Site; catalog: Catalog | null; photos: Record<string, string>; bookHref: string | null; currency: string; code?: SiteCode; capture?: { keys: Record<string, string>; save: (sectionId: string, key: string, html: string) => Promise<unknown> } }) {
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
  const page$ = useRef<HTMLDivElement>(null);
  const router = useRouter();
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
  const ui = (t: EventTarget | null) => t instanceof Element && !!t.closest("[data-comment-ui]");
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
  const others = (bp.site?.pages ?? []).filter((p) => p.id !== page?.id).map((p) => ({ id: p.id, name: shortPageName(p.title, p.slug) }));
  const pageLinks = Object.fromEntries((bp.site?.pages ?? []).map((p) => [p.id, "#"]));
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
    setMsg({ text: inDraft ? "Saved in your draft. Visitors see it once you publish." : "Saved — your website is updated." });
  };

  const toggleFull = () => {
    setDraft(null);
    setHover(null);
    setFull((f) => !f);
  };

  return (
    <div className={full ? "fixed inset-0 z-[35] flex flex-col bg-card" : "overflow-hidden rounded-card border border-line"} {...(full ? { role: "region", "aria-label": "Page editor, full screen" } : {})}>
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-card px-4 py-2.5">
        {full && <span className="max-w-[16rem] truncate text-sm font-semibold text-ink">{shortPageName(page?.title ?? "Home", "Home")}</span>}
        {commenting ? <MessageSquarePlus className="h-4 w-4 text-accent" /> : <MousePointerClick className="h-4 w-4 text-accent" />}
        <p className="min-w-0 flex-1 text-[13px] text-muted">
          {commenting ? "Click anything on the page to leave a comment, then send them to the assistant." : "Click any words on the page to change them. Services, team and hours come from your app."}
        </p>
        {msg && <span role="status" className={`text-[13px] ${msg.bad ? "text-bad" : "text-accent"}`}>{msg.text}</span>}
        {dirty && (
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" disabled={busy} onClick={() => { setSections(original); setDirty(false); setMsg(null); }}>
            Discard
          </button>
        )}
        <button
          type="button"
          aria-pressed={commenting}
          className={`btn-ghost px-3 py-1.5 text-sm ${commenting ? "border-accent bg-accent-tint text-ink" : ""}`}
          onClick={() => {
            setCommenting((c) => !c);
            setDraft(null);
            setHover(null);
          }}
        >
          <MessageSquarePlus className="h-4 w-4" /> {commenting ? "Done commenting" : "Comment"}
        </button>
        <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={!dirty || busy} onClick={save}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={toggleFull} title={full ? "Back to the normal view (Esc)" : "Edit the page using the whole window"} aria-pressed={full}>
          {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />} {full ? "Exit full screen" : "Full screen"}
        </button>
      </div>
      {pins.length > 0 && (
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
      {/* A preview: links stay put, so a stray click doesn't leave the editor. */}
      <div
        className={full ? "min-h-0 flex-1 overflow-y-auto" : "max-h-[calc(100dvh-6.5rem)] min-h-[520px] overflow-y-auto"}
        onClickCapture={(e) => {
          if (commenting) return pickHere(e);
          if ((e.target as HTMLElement).closest("a")) e.preventDefault();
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
        <SiteView
          bp={bp}
          sections={sections}
          catalog={catalog}
          photos={photos}
          bookHref={bookHref}
          contact={site.contact ? noContact : null}
          currency={currency}
          code={code}
          capture={capture}
          {...(page ? { chrome: page.chrome ?? "standard", pageId: page.id, homeHref: "#" } : {})}
          pageLinks={pageLinks}
          linking={commenting ? undefined : { pages: others, set: (ref, to) => void setLink(ref, to) }}
          edit={(id, key, value) => {
            setSections((x) => setSectionText(x, id, key, value));
            setDirty(true);
            setMsg(null);
          }}
          pick={commenting ? (sectionId, p) => {
            const sec = page$.current?.querySelector<HTMLElement>(`[data-site-section="${CSS.escape(sectionId)}"]`);
            setDraft({
              target: { sectionId, sectionType: "custom", component: sec?.dataset.siteComponent, tag: p.tag, text: p.text, path: p.path },
              ...local(p.clientX, p.clientY),
            });
          } : undefined}
        />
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
    </div>
  );
}
