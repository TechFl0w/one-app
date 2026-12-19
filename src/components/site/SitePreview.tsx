"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ExternalLink, Monitor, Smartphone } from "lucide-react";
import Link from "next/link";
import { DraftAction } from "./SiteDraft";

type Result = { ok?: boolean; message?: string };
const MSG = "tw-site-preview";

/**
 * Inside the preview frame: links between the site's own pages open that page of the preview (and
 * tell Website › Preview which page is showing); links that leave the site, booking included,
 * stay put and say why. Anchors on the page work as usual.
 */
export function PreviewLinks({ which, slug, pages, children }: { which: "draft" | "live"; slug: string; pages: { id: string; slug: string }[]; children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = sp.get("page") ?? "";
  // Tell the toolbar which page this is (also after a link inside the page opened another one).
  useEffect(() => {
    window.parent?.postMessage({ type: MSG, page: current }, window.location.origin);
  }, [current]);
  const open = (id: string) => {
    // Keep the rest of the address (full=1 for the full-page preview) as pages change.
    const q = new URLSearchParams(sp.toString());
    q.set("v", which);
    if (id) q.set("page", id);
    else q.delete("page");
    router.push(`${path}?${q}`);
    window.scrollTo(0, 0);
  };
  const say = (text: string) => {
    setNote(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(null), 3500);
  };
  const onClick = (e: React.MouseEvent) => {
    // Custom sections draw inside their own shadow root: the real link is in the event's path.
    const a = (e.nativeEvent.composedPath() as Element[]).find((el) => el instanceof HTMLAnchorElement) as HTMLAnchorElement | undefined;
    if (!a) return;
    const href = a.getAttribute("href") ?? "";
    if (href === "#preview-home") {
      e.preventDefault();
      return open("");
    }
    if (href.startsWith("#")) return;
    e.preventDefault();
    let url: URL;
    try {
      url = new URL(href, window.location.href);
    } catch {
      return;
    }
    const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
    const same = url.origin === window.location.origin;
    // /s/<site>[/<page>] anywhere, or /<page> (and / for home) on this address, as custom sections link.
    const ofSite = parts[0] === "s" && parts[1] === slug;
    const rest = ofSite ? parts.slice(2) : parts[0] === "book" ? null : parts;
    if (rest && !rest.length && (ofSite || same)) return open("");
    const hit = rest && rest.length === 1 ? pages.find((p) => p.slug === rest[0]) : undefined;
    if (hit) return open(hit.id);
    say(parts[0] === "book" ? "Booking opens on your live booking page, not in the preview." : "This link leaves the website, so the preview stays here.");
  };
  return (
    <div onClickCapture={onClick} className="min-h-dvh">
      {children}
      {note && (
        <div role="status" className="fixed inset-x-0 top-4 z-50 mx-auto w-fit max-w-[90vw] rounded-md bg-ink px-3 py-2 text-[13px] text-ground shadow-lg">
          {note}
        </div>
      )}
    </div>
  );
}

/**
 * Website › Preview: the whole website as visitors will see it, page by page, at desktop or phone
 * width, from the draft or as it is live; with a draft, Publish puts it live from here.
 */
export function SitePreview({ businessId, pages, initialPage, hasDraft, changed, publish, editBase, hidden = false, shareUrl = null, start }: {
  businessId: string;
  pages: { id: string; name: string }[];
  initialPage: string;
  hasDraft: boolean;
  /** Something in the draft differs from the live site. */
  changed: boolean;
  publish?: () => Promise<Result>;
  /** Website › Pages (?page= picks the page). */
  editBase: string;
  /** The website isn't published, so visitors see nothing yet. */
  hidden?: boolean;
  /** A hidden site's private preview link, to send someone before publishing. */
  shareUrl?: string | null;
  /** Which version to show, when it isn't the usual (the draft when there is one). */
  start?: "draft" | "live";
}) {
  const [page, setPage] = useState(pages.some((p) => p.id === initialPage) ? initialPage : "");
  const [which, setWhich] = useState<"draft" | "live">(start ?? (hasDraft ? "draft" : "live"));
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [src, setSrc] = useState(() => frameSrc(businessId, which, page));
  // The page takes a moment to render; show that instead of a blank frame.
  const frameKey = `${src}:${device}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== frameKey;
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== MSG || typeof e.data.page !== "string") return;
      if (pages.some((p) => p.id === e.data.page)) setPage(e.data.page);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [pages]);
  const go = (w: "draft" | "live", id: string) => {
    setWhich(w);
    setPage(id);
    setSrc(frameSrc(businessId, w, id));
  };
  // The page showing (a link inside the frame may have opened another), for the new tab.
  const href = `${frameSrc(businessId, which, page)}&full=1`;
  const seg = (on: boolean) => `inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 ${on ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-card px-3 py-2">
        <label className="sr-only" htmlFor="preview-page">Page</label>
        <select id="preview-page" className="input w-auto min-w-[10rem] py-1.5 text-sm" value={page} onChange={(e) => go(which, e.target.value)}>
          {pages.map((p) => (
            <option key={p.id || "home"} value={p.id}>{p.name}</option>
          ))}
        </select>
        {hasDraft && (
          <div role="tablist" aria-label="Which version" className="inline-flex gap-0.5 rounded-md border border-line bg-rail p-0.5 text-xs font-medium">
            <button type="button" role="tab" aria-selected={which === "draft"} className={seg(which === "draft")} onClick={() => go("draft", page)}>Your changes</button>
            <button type="button" role="tab" aria-selected={which === "live"} className={seg(which === "live")} onClick={() => go("live", page)}>Live now</button>
          </div>
        )}
        <div role="tablist" aria-label="Screen size" className="inline-flex gap-0.5 rounded-md border border-line bg-rail p-0.5 text-xs font-medium">
          <button type="button" role="tab" aria-selected={device === "desktop"} className={seg(device === "desktop")} onClick={() => setDevice("desktop")}><Monitor className="h-3.5 w-3.5" aria-hidden /> Computer</button>
          <button type="button" role="tab" aria-selected={device === "phone"} className={seg(device === "phone")} onClick={() => setDevice("phone")}><Smartphone className="h-3.5 w-3.5" aria-hidden /> Phone</button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <a href={href} target="_blank" rel="noopener noreferrer" className="btn-ghost px-3 py-1.5 text-sm"><ExternalLink className="h-4 w-4" aria-hidden /> Open in a new tab</a>
          <Link href={page ? `${editBase}?page=${page}` : editBase} className="btn-ghost px-3 py-1.5 text-sm">Edit this page</Link>
          {hasDraft && publish && (
            <DraftAction label="Publish" primary disabled={!changed} question="Publish your changes? Visitors see them right away, and one undo puts the old site back." action={publish} done="Published." />
          )}
        </div>
      </div>
      <p className="text-[13px] text-muted">
        {which === "draft"
          ? changed
            ? "This is the website with your changes, as visitors will see it once you publish. Click around to look at every page."
            : "Your draft doesn’t change anything yet. Edit a page, then come back here to look it over."
          : hidden
            ? "This is your website as visitors will see it once you publish."
            : "This is what visitors see today."}
      </p>
      {which === "live" && hidden && shareUrl && (
        <p className="-mt-2 text-[13px] text-muted">
          To show someone before you publish, send them this preview link:{" "}
          <a href={shareUrl} target="_blank" rel="noopener noreferrer" className="break-all text-ink underline underline-offset-2">{shareUrl.replace(/^https?:\/\//, "")}</a>
        </p>
      )}
      <div className={`overflow-hidden ${device === "phone" ? "mx-auto w-[390px] max-w-full rounded-[28px] border-[10px] border-ink/80 shadow-lg" : "rounded-lg border border-line"}`}>
        <div className="relative">
          <iframe
            key={frameKey}
            // It can finish loading before the app is ready to hear onLoad: check once it's attached.
            ref={(el) => {
              const doc = el?.contentDocument;
              if (doc && doc.readyState === "complete" && doc.location.href !== "about:blank") setLoadedKey(frameKey);
            }}
            title="Website preview"
            src={src}
            onLoad={() => setLoadedKey(frameKey)} className={`block w-full bg-card ${device === "phone" ? "h-[min(780px,calc(100dvh-15rem))]" : "h-[calc(100dvh-15rem)] min-h-[520px]"}`} />
          {loading && (
            <div role="status" className="absolute inset-0 grid place-items-center bg-card text-[13px] text-muted">
              Loading the page…
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const frameSrc = (businessId: string, which: "draft" | "live", page: string) => `/site-preview/${businessId}?${new URLSearchParams({ v: which, ...(page ? { page } : {}) })}`;
