"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { reportEvent, reportLink } from "./clickReporter";
import { sitePageHref, type SitePageLinks } from "@/engine/sitePages";
import type { FrameToHost, HostToFrame, PickedElement, SandboxSchema, SiteData } from "@/sandbox/protocol";
import type { SiteStyle, Theme } from "@/schema/blueprint";
import { sandboxSrcdoc } from "@/components/sandbox/srcdoc";
import { registerCapture } from "@/components/sandbox/captureRegistry";
import { tokenizePhotos } from "@/engine/siteSnapshot";
import { track, utmFromLocation } from "./visit";
import { detailsText } from "@/engine/enquiries";
import { useHumanCheck } from "./useHumanCheck";

type ContactAction = (prev: { ok?: boolean; message?: string }, form: FormData) => Promise<{ ok?: boolean; message?: string }>;
const noop = () => () => {};
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Where an #anchor scroll happens: the closest scrolling box around the frame (the editor's preview), else the page. */
function scroller(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/**
 * One custom section of the public website, in the same sandbox as generated screens. Unlike an
 * app screen it gets no records bridge at all: only what the site already shows (`site`), the
 * contact form, and links. `preview` (the owner's editor) keeps links from leaving the page.
 *
 * `fullPage`: the section is the whole website, so the frame is the visitor's scrolling window
 * (full screen) and sticky headers inside it work. `snapshot`: the saved static HTML, rendered
 * underneath as real page content (search engines, first paint, and a fallback if the live
 * section fails); the live frame covers it once it's running. `capture`: in the editor, the
 * rendered HTML is handed over to be saved as the new snapshot.
 */
export function SiteFrame({ componentId, title, compiled, css, library, props, site, theme, style, fonts, bookHref, contact, preview, fullPage, snapshot, capture, photos, pageId, pick, editText, editPhoto, editItems, sitePages }: {
  componentId: string;
  title: string;
  compiled: string;
  css?: string;
  /** Website library parts it imports, compiled, by name (siteCode). */
  library?: Record<string, string>;
  /** The website's shared colours, fonts and shapes. */
  style?: SiteStyle;
  props: Record<string, unknown>;
  site: SiteData;
  theme?: Theme;
  fonts?: string[];
  /** Where "#book" goes: Tailor Waves' booking page, or the business's own booking site (opened in a new tab). */
  bookHref: string | null;
  contact: ContactAction | null;
  preview?: boolean;
  fullPage?: boolean;
  snapshot?: string;
  capture?: (html: string) => void;
  /** Signed photo links shown in the section (so a snapshot stores paths, not expiring links). */
  photos?: Record<string, string>;
  /** The landing page it's on (leads show where they came from). */
  pageId?: string;
  /** Editor, comment mode: clicks pick an element (reported with page coordinates) instead of acting. */
  pick?: (picked: PickedElement & { clientX: number; clientY: number }) => void;
  /** Editor, typing mode: the owner typed over a <SiteText id> part. */
  editText?: (id: string, value: string) => void;
  /** Editor, typing mode: the owner clicked a <SitePhoto id> part (open the photo picker). */
  editPhoto?: (id: string) => void;
  /** Website editor: the owner added, removed or moved an item of a repeating part (useSiteItems id); the new order of item keys. */
  editItems?: (id: string, order: string[]) => void;
  /** Where a link to one of the website's own pages ("/", "/gallery", "/about#team") goes here; null when it isn't one. */
  /** Where links to the site's own pages go here (see sitePageHref). */
  sitePages?: SitePageLinks;
}) {
  // Full screen only on the live site; the editor shows a full page in a scrolling box of its own.
  const screen = fullPage && !preview;
  // A contact form in a custom section is checked here, by the page around it: the sandboxed
  // section can't run Cloudflare's check itself. It loads on the first send.
  const human = useHumanCheck("contact", { off: !contact || preview });
  const humanRef = useRef(human);
  useEffect(() => {
    humanRef.current = human;
  });
  const scrollsItself = !!fullPage;
  const [live, setLive] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => null);
  const [height, setHeight] = useState<number | null>(null);
  const [crash, setCrash] = useState<string | null>(null);
  const crashRef = useRef<string | null>(null);
  const fontKey = (fonts ?? []).join("|");
  const themeKey = JSON.stringify(theme ?? null);
  const styleKey = JSON.stringify(style ?? null);
  const srcDoc = useMemo(() => (origin ? sandboxSrcdoc(origin, JSON.parse(themeKey) ?? undefined, css, false, { fonts: fontKey ? fontKey.split("|") : [], style: JSON.parse(styleKey) ?? undefined }) : undefined), [origin, themeKey, css, fontKey, styleKey]);
  const schema: SandboxSchema = useMemo(() => ({ business: { name: site.business.name, timezone: "UTC", currency: site.currency }, tables: [] }), [site.business.name, site.currency]);
  const init = useRef<HostToFrame>({ type: "init", compiled, props, schema, autoHeight: !scrollsItself, site, fullPage: scrollsItself, ...(library ? { library } : {}) });
  useEffect(() => {
    init.current = { type: "init", compiled, props, schema, autoHeight: !scrollsItself, site, fullPage: scrollsItself, ...(library ? { library } : {}) };
  }, [compiled, props, schema, site, scrollsItself, library]);
  const snaps = useRef(new Map<number, (html: string | null) => void>());
  const captureRef = useRef(capture);
  const photosRef = useRef(photos);
  const pickRef = useRef(pick);
  const textRef = useRef(editText);
  const photoRef = useRef(editPhoto);
  const itemsRef = useRef(editItems);
  const sitePageRef = useRef(sitePages);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    captureRef.current = capture;
    photosRef.current = photos;
    pickRef.current = pick;
    textRef.current = editText;
    photoRef.current = editPhoto;
    itemsRef.current = editItems;
    sitePageRef.current = sitePages;
  }, [capture, photos, pick, editText, editPhoto, editItems, sitePages]);
  // Typing mode follows the editor (off while commenting); sent again whenever the frame (re)starts.
  const typing = !!editText && !pick;
  const typingRef = useRef(typing);
  useEffect(() => {
    typingRef.current = typing;
    frame.current?.contentWindow?.postMessage({ type: "edit", on: typing } satisfies HostToFrame, "*");
  }, [typing]);
  // A new photo (or words changed elsewhere) shows in the running frame.
  const ownKey = JSON.stringify([site.content ?? null, site.slots ?? null, site.order ?? null]);
  const firstOwn = useRef(ownKey);
  useEffect(() => {
    if (ownKey === firstOwn.current) return;
    firstOwn.current = ownKey;
    frame.current?.contentWindow?.postMessage({ type: "site", site } satisfies HostToFrame, "*");
  }, [ownKey, site]);
  // Comment mode follows the editor; sent again whenever the frame (re)starts.
  const picking = !!pick;
  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: "pick", on: picking } satisfies HostToFrame, "*");
  }, [picking]);

  useEffect(() => {
    const send = (m: HostToFrame) => frame.current?.contentWindow?.postMessage(m, "*");
    const onMessage = async (e: MessageEvent<FrameToHost>) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = e.data;
      if (m?.type === "ready") {
        send(init.current);
        if (pickRef.current) send({ type: "pick", on: true });
        if (typingRef.current) send({ type: "edit", on: true });
        // Shown once it has had a moment to render; until then the snapshot (if any) shows.
        setTimeout(() => setLive(true), 250);
        if (captureRef.current)
          setTimeout(() => {
            const id = -Date.now();
            snaps.current.set(id, (html) => html && captureRef.current?.(tokenizePhotos(html, photosRef.current ?? {})));
            send({ type: "snapshot", id });
          }, 2500);
        return;
      }
      if (m?.type === "snapshotted") {
        const done = snaps.current.get(m.id);
        snaps.current.delete(m.id);
        return done?.(typeof m.html === "string" ? m.html : null);
      }
      if (m?.type === "picked") {
        const t = m.target;
        if (!pickRef.current || !t || typeof t.x !== "number" || typeof t.y !== "number") return;
        const r = frame.current.getBoundingClientRect();
        return pickRef.current({ tag: String(t.tag).slice(0, 20), text: String(t.text ?? "").slice(0, 160), path: String(t.path ?? "").slice(0, 300), x: t.x, y: t.y, clientX: r.left + t.x, clientY: r.top + t.y });
      }
      if (m?.type === "text") return typeof m.id === "string" && typeof m.value === "string" ? textRef.current?.(m.id, m.value) : undefined;
      if (m?.type === "photo") return typeof m.id === "string" ? photoRef.current?.(m.id) : undefined;
      if (m?.type === "items") return typeof m.id === "string" && Array.isArray(m.order) ? itemsRef.current?.(m.id, m.order.filter((k): k is string => typeof k === "string").slice(0, 60)) : undefined;
      if (m?.type === "resize") return setHeight(Math.min(Math.max(m.height, 40), 40_000));
      if (m?.type === "crash") {
        crashRef.current = String(m.message).slice(0, 300);
        return setCrash(crashRef.current);
      }
      if (m?.type === "scroll") {
        if (typeof m.y !== "number" || !Number.isFinite(m.y)) return;
        const box = scroller(frame.current);
        const top = frame.current.getBoundingClientRect().top - (box ? box.getBoundingClientRect().top : 0) + m.y;
        return (box ?? window).scrollBy({ top, behavior: "smooth" });
      }
      if (m?.type === "captured") {
        const done = captures.current.get(m.id);
        captures.current.delete(m.id);
        return done?.(typeof m.dataUrl === "string" && m.dataUrl.startsWith("data:image/jpeg;base64,") ? m.dataUrl : null);
      }
      if (m?.type !== "call" || typeof m.id !== "number") return;
      const a = Array.isArray(m.args) ? m.args : [];
      try {
        let value: unknown = true;
        if (m.method === "site.contact") {
          if (!contact) throw new Error("This form isn’t available right now.");
          const f = a[0] && typeof a[0] === "object" ? (a[0] as Record<string, unknown>) : {};
          const form = new FormData();
          const email = text(f.email, 200);
          const phone = text(f.phone, 40);
          form.set("name", text(f.name, 100) || email || phone);
          form.set("email", email);
          form.set("phone", phone);
          form.set("message", text(f.message, 2000));
          // Quote forms: what they need, where, and any other answers (a list of "Label: value").
          form.set("service", text(f.service, 200));
          form.set("address", text(f.address, 300));
          form.set("details", detailsText(f.details && typeof f.details === "object" && !Array.isArray(f.details) ? (f.details as Record<string, unknown>) : text(f.details, 4000)));
          if (pageId) form.set("page", pageId);
          for (const [k, v] of Object.entries(utmFromLocation())) if (v) form.set(k, v);
          if (humanRef.current.on) form.set("human", await humanRef.current.token());
          const r = await contact({}, form);
          if (!r.ok) throw new Error(r.message ?? "Something went wrong. Please try again.");
          if (!preview) track("lead");
          value = r.message ?? "Thanks — we’ll be in touch.";
        } else if (m.method === "site.jump" || m.method === "site.track") {
          if (!preview && m.method === "site.jump") reportLink(text(a[0], 200), text(a[1], 80));
          else if (!preview) reportEvent(text(a[0], 60));
        } else if (m.method === "site.link") {
          const href = text(a[0], 2000);
          if (!preview) reportLink(href, text(a[1], 80));
          // A link to another page of this website opens that page: here in the editor or preview,
          // or (on the live site) at its real address, also when the site lives under /s/<slug>.
          // It's clicked as a link in the page, so the editor or preview around it opens the page
          // its own way (and asks about unsaved changes); on the live site it's an ordinary link.
          const own = /^\/(?!\/)/.test(href) ? (sitePageRef.current ? sitePageHref(href, sitePageRef.current) : null) : null;
          if (own && boxRef.current) {
            const link = document.createElement("a");
            link.href = own;
            link.hidden = true;
            boxRef.current.appendChild(link);
            link.click();
            link.remove();
          } else if (preview) value = false; // any other link: the editor's preview stays put
          else if (href === "#book") {
            if (!bookHref) throw new Error("Online booking isn’t on.");
            // The business's own booking site (Jane App…) opens in a new tab; Tailor Waves' booking page in this one.
            if (/^https?:\/\//i.test(bookHref)) window.open(bookHref, "_blank", "noopener,noreferrer");
            else window.location.assign(bookHref);
          } else if (/^(tel|mailto|sms):/i.test(href)) window.location.assign(href);
          else if (/^https?:\/\//i.test(href)) window.open(href, "_blank", "noopener,noreferrer");
          else if (/^\/(?!\/)/.test(href)) window.location.assign(href);
          else throw new Error("Unknown link");
        } else if (m.method !== "toast") throw new Error("Not available on a website");
        send({ type: "result", id: m.id, ok: true, value });
      } catch (err) {
        send({ type: "result", id: m.id, ok: false, error: err instanceof Error ? err.message.slice(0, 300) : "Failed" });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [contact, bookHref, preview, pageId]);

  // The assistant's self-check pictures the section the same way it pictures app screens.
  const captures = useRef(new Map<number, (url: string | null) => void>());
  useEffect(() => {
    let next = 1;
    return registerCapture(componentId, async () => ({
      crash: crashRef.current,
      image: await new Promise<string | null>((resolve) => {
        const id = next++;
        captures.current.set(id, resolve);
        frame.current?.contentWindow?.postMessage({ type: "capture", id } satisfies HostToFrame, "*");
        setTimeout(() => {
          if (captures.current.delete(id)) resolve(null);
        }, 8000);
      }),
    }));
  }, [componentId, srcDoc]);

  // A full-page site on screen: the page underneath (the snapshot) mustn't scroll behind it.
  const shown = live && !crash;
  useEffect(() => {
    if (!screen || !shown) return;
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = before;
    };
  }, [screen, shown]);

  const frameStyle: React.CSSProperties = screen
    ? { position: "fixed", inset: 0, width: "100%", height: "100dvh", zIndex: 40 }
    : scrollsItself
      ? { height: "calc(100dvh - 13rem)", minHeight: 420 }
      : { position: snapshot ? "absolute" : undefined, top: 0, left: 0, height: height ?? 480 };
  return (
    <div ref={boxRef} style={{ position: "relative", ...(!screen && !scrollsItself && snapshot && shown && height ? { height, overflow: "hidden" } : {}) }}>
      {crash && preview && <p role="alert" className="mx-auto my-4 max-w-3xl rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-700">This section couldn’t load: {crash}</p>}
      {/* Real HTML for search engines and first paint; covered (not hidden) once the live section runs. */}
      {snapshot && !preview && <div suppressHydrationWarning dangerouslySetInnerHTML={{ __html: snapshot }} />}
      {srcDoc && !(crash && !preview) && (
        <iframe
          ref={frame}
          title={title}
          // allow-forms: website forms fire submit (sendContact); the frame's CSP (form-action 'none') still blocks real submissions.
          sandbox="allow-scripts allow-forms"
          srcDoc={srcDoc}
          className="block w-full border-0"
          style={{
            ...frameStyle,
            // Until it runs, the snapshot underneath is what visitors see and use.
            ...(snapshot && !preview && !shown ? { opacity: 0, pointerEvents: "none" } : {}),
            ...(crash ? { display: "none" } : {}),
            background: "var(--ground)",
          }}
        />
      )}
      {/* Cloudflare's tick box, only if it asks this visitor for one (above a full-page section too). */}
      {human.slot && <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2">{human.slot}</div>}
    </div>
  );
}
