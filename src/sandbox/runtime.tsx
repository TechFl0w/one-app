/**
 * Runs inside the sandboxed iframe (opaque origin, no network). Bundled separately by
 * scripts/build-sandbox.mjs into public/sandbox/runtime.js. It evaluates one compiled component
 * and gives it the kit; every data call goes to the host over postMessage.
 */
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { toJpeg } from "html-to-image";
import { createClickFeedback, unsavedMessage, type FbElement, type Outcome } from "@/lib/clickFeedback";
import type { CallMethod, FrameToHost, HostToFrame, SandboxRecord, SandboxSchema, SiteData } from "./protocol";
import { ITEM_KEY, MAX_ITEMS, copyKey, resolveItems } from "./siteItems";
import { useBoardDrag } from "@/lib/boardDrag";
import { columnKey, inBoardOrder, placeAt, type CardPosition } from "@/engine/boardOrder";

const { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } = React;

// ---------- bridge ----------

const post = (m: FrameToHost) => window.parent.postMessage(m, "*");
let nextId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; method: CallMethod }>();
/** Calls that save something: a refusal the screen doesn't handle itself is still shown (see below). */
const SAVES = new Set<CallMethod>(["records.create", "records.update", "records.remove", "files.upload", "bookings.book"]);
const UNSAVED = Symbol("unsaved");
function call<T>(method: CallMethod, ...args: unknown[]): Promise<T> {
  const id = nextId++;
  const work = new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, method });
    post({ type: "call", id, method, args });
  });
  // The button that was just pressed spins until this ends, then ticks (or shakes if it was refused;
  // the screen or the host says why, so no extra toast).
  if (method !== "toast" && clicks.isArmed()) clicks.track(work.then((): Outcome => "ok", (): Outcome => "rejected"), (o) => o);
  return work;
}

// ---------- click feedback (same as the app's: src/lib/clickFeedback.ts) ----------

const clicks = createClickFeedback({
  now: () => Date.now(),
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (t) => window.clearTimeout(t as number),
  prepare: (fe) => {
    const el = fe as unknown as HTMLElement;
    const cs = getComputedStyle(el);
    el.style.setProperty("--fb-color", cs.color);
    if (cs.position === "static") {
      el.style.position = "relative";
      el.dataset.fbPos = "1";
    }
  },
  restore: (fe) => {
    const el = fe as unknown as HTMLElement;
    el.style.removeProperty("--fb-color");
    if (el.dataset.fbPos) {
      el.style.removeProperty("position");
      delete el.dataset.fbPos;
    }
  },
  toast: (m) => void call("toast", m),
});
if (typeof window !== "undefined") {
  // A save the screen fires without catching its error (no try/catch, no toast) would fail
  // without a word: the owner thinks it saved. Every such refusal is shown, whatever the screen.
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as (Error & { [UNSAVED]?: true }) | undefined;
    if (!r?.[UNSAVED] || /^cancelled\b/.test(r.message)) return;
    void call("toast", unsavedMessage(r.message));
  });
}
if (typeof document !== "undefined") {
  const asEl = (t: EventTarget | null) => (t instanceof Element ? (t as unknown as FbElement) : null);
  document.addEventListener("click", (e) => clicks.arm(asEl(e.target)), true);
  document.addEventListener("submit", (e) => clicks.arm(asEl((e as SubmitEvent).submitter ?? e.target)), true);
  const clip = navigator.clipboard;
  if (clip?.writeText) {
    const write = clip.writeText.bind(clip);
    try {
      clip.writeText = (text: string) => {
        const p = write(text);
        p.then(() => clicks.copied(true), () => clicks.copied(false));
        return p;
      };
    } catch {
      /* read-only here */
    }
  }
}

// ---------- context ----------

interface Ctx {
  schema: SandboxSchema;
  props: Record<string, unknown>;
  site?: SiteData;
}
const KitContext = createContext<Ctx>({ schema: { business: { name: "", timezone: "UTC", currency: "CAD" }, tables: [] }, props: {} });
let currentSchema: SandboxSchema = { business: { name: "", timezone: "UTC", currency: "CAD" }, tables: [] };
// Writes from any component bump this, so every useRecords on the page refreshes.
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

// ---------- kit: data ----------

type Query = { table: string; filters?: { field: string; op: string; value?: unknown }[]; sort?: { field: string; dir: "asc" | "desc" }[]; limit?: number; offset?: number };

// The bridge serves at most PAGE rows per call; bigger limits are fetched page by page (up to MAX_ROWS).
const PAGE = 500;
const MAX_ROWS = 5000;
async function listAll(q: Query) {
  const want = Math.min(Math.max(1, Math.floor(Number(q.limit) || 50)), MAX_ROWS);
  const start = Math.max(0, Math.floor(Number(q.offset) || 0));
  if (want <= PAGE) return call<{ records: SandboxRecord[]; total: number }>("records.list", { ...q, limit: want, offset: start });
  const out: SandboxRecord[] = [];
  let total = 0;
  while (out.length < want) {
    const page = await call<{ records: SandboxRecord[]; total: number }>("records.list", { ...q, limit: Math.min(PAGE, want - out.length), offset: start + out.length });
    out.push(...page.records);
    total = page.total;
    if (page.records.length < PAGE || start + out.length >= total) break;
  }
  return { records: out, total };
}

const records = {
  list: (q: Query) => listAll(q),
  get: (table: string, id: string) => call<SandboxRecord>("records.get", table, id),
  create: async (table: string, data: Record<string, unknown>) => {
    const r = await call<SandboxRecord>("records.create", table, data);
    changed();
    return r;
  },
  update: async (table: string, id: string, data: Record<string, unknown>) => {
    const r = await call<SandboxRecord>("records.update", table, id, data);
    changed();
    return r;
  },
  remove: async (table: string, id: string) => {
    const ok = await call<boolean>("records.remove", table, id);
    if (ok) changed();
    return ok;
  },
};

function useRefresh() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const l = () => setN((x) => x + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return n;
}

function useRecords(query: Query) {
  const key = JSON.stringify(query);
  const tick = useRefresh();
  const [state, setState] = useState<{ records: SandboxRecord[]; total: number; loading: boolean; error: string | null }>({ records: [], total: 0, loading: true, error: null });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    records
      .list(JSON.parse(key))
      .then((r) => live && setState({ records: r.records, total: r.total, loading: false, error: null }))
      .catch((e: Error) => live && setState({ records: [], total: 0, loading: false, error: e.message }));
    return () => {
      live = false;
    };
  }, [key, tick, again]);
  return useErrorGuard(state, () => setAgain((x) => x + 1));
}

/**
 * A load error is never shown as an empty list: unless the component reads `error` itself, the
 * error goes to the frame's error card (with Retry), and Tailor Waves shows it too.
 */
function useErrorGuard<S extends { error: string | null }>(state: S, reload: () => void) {
  const handled = useRef(false);
  if (state.error && !handled.current) throw new Error(state.error);
  const out = { ...state, reload } as S & { reload: () => void };
  Object.defineProperty(out, "error", {
    enumerable: true,
    get: () => {
      // Read lazily by the component during render: remembers that it handles errors itself.
      // eslint-disable-next-line react-hooks/immutability
      handled.current = true;
      return state.error;
    },
  });
  return out;
}

function useRecord(table: string, id: string | null | undefined) {
  const tick = useRefresh();
  const [again, setAgain] = useState(0);
  const [state, setState] = useState<{ record: SandboxRecord | null; loading: boolean; error: string | null }>({ record: null, loading: !!id, error: null });
  useEffect(() => {
    if (!id) return setState({ record: null, loading: false, error: null });
    let live = true;
    records
      .get(table, id)
      .then((r) => live && setState({ record: r, loading: false, error: null }))
      .catch((e: Error) => live && setState({ record: null, loading: false, error: e.message }));
    return () => {
      live = false;
    };
  }, [table, id, tick, again]);
  return useErrorGuard(state, () => setAgain((x) => x + 1));
}

const useSchema = () => useContext(KitContext).schema;
const useProps = () => useContext(KitContext).props;

const tableOf = (id: string) => currentSchema.tables.find((t) => t.id === id);
function recordLabel(table: string, r: SandboxRecord) {
  const t = tableOf(table);
  const f = t?.fields.find((x) => x.id === t.primaryField) ?? t?.fields.find((x) => x.type === "text");
  const v = f ? r.data[f.id] : undefined;
  if (v == null || v === "") return "Untitled";
  return f?.options?.find((o) => o.id === v)?.label ?? String(v);
}
function optionLabel(table: string, field: string, optionId: unknown) {
  const f = tableOf(table)?.fields.find((x) => x.id === field);
  return f?.options?.find((o) => o.id === optionId)?.label ?? (optionId == null ? "" : String(optionId));
}
const navigate = (pageId: string) => void call("navigate", pageId);
/** Opens a record's own page (or its form, for tables that open in a pop-up). */
const openRecord = (table: string, recordId: string) => void call("record.open", table, recordId);
/** "1 tenant", "3 tenants" (or a given plural: plural(n, "person", "people")). */
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Add/edit screen as a modal drawn by Tailor Waves over the whole page. Resolves the saved record, or null if cancelled. */
async function openRecordForm(opts: { table: string; recordId?: string; fields?: string[]; title?: string; submitLabel?: string; defaults?: Record<string, unknown> }) {
  const r = await call<SandboxRecord | null>("form.open", opts);
  // Refresh even when nothing came back: the record may have been deleted from the form.
  changed();
  return r;
}
const toast = (message: string) => void call("toast", message);

// ---------- kit: websites ----------

const NO_SITE: SiteData = { business: { name: "" }, services: [], team: [], hours: null, currency: "CAD", images: [], booking: false, contact: false, lists: {} };
/** Website sections: what the public site shows (services, team, hours, photos, listed tables), live from the app. */
const useSite = () => {
  const site = useContext(KitContext).site ?? NO_SITE;
  return site.lists ? site : { ...site, lists: {} };
};
/** Website contact form: adds the visitor as a lead. Resolves the thank-you text; rejects with a message to show. */
const sendContact = (fields: { name?: string; email?: string; phone?: string; message?: string; service?: string; address?: string; details?: Record<string, string | number | boolean> | string }) => call<string>("site.contact", fields);
/** Website: open the booking page. */
const openBooking = () => void call("site.link", "#book", "Book");
/** Website: count a moment on the page ("Quiz started", "Video played"); shows with the page's clicks. */
const trackEvent = (name: string) => void call("site.track", String(name ?? "").slice(0, 60)).catch(() => {});

/** Website sections: an editable part's id (lower case, digits and _, like "hero_title"). */
const okKey = (id: unknown): id is string => typeof id === "string" && /^[a-z][a-z0-9_]{0,48}$/.test(id);
/**
 * Website sections: words the owner can change. Shows the owner's own words for this id, else the
 * words written inside it. In the editor they're click-to-type. Use it for every heading,
 * paragraph, label and button text a visitor reads.
 */
function SiteText({ id, as, className, style, children }: { id: string; as?: keyof React.JSX.IntrinsicElements; className?: string; style?: React.CSSProperties; children?: React.ReactNode }) {
  const own = useContext(KitContext).site?.content?.[id];
  const Tag = (as ?? "span") as React.ElementType;
  return (
    <Tag data-tw-text={okKey(id) ? id : undefined} className={className} style={own?.includes("\n") ? { whiteSpace: "pre-line", ...style } : style}>
      {own ?? children}
    </Tag>
  );
}
/** Website sections: the address of the owner's photo for this id, else `fallback` (for a background or a library part that takes an address). */
const useSitePhoto = (id: string, fallback?: string): string | undefined => useContext(KitContext).site?.slots?.[id] ?? fallback;
/** Website sections: the owner's words for this id, else `fallback` (for alt text, an aria-label or a library part's text prop). */
const useSiteText = (id: string, fallback: string): string => useContext(KitContext).site?.content?.[id] ?? fallback;
/** Website sections: makes any element (a banner, a card with a background photo) open the photo picker for this id in the editor. */
const sitePhotoSpot = (id: string) => (okKey(id) ? { "data-tw-photo": id } : {});
/** Website sections: a photo the owner can change (click it in the editor). `src` shows until they pick their own. */
function SitePhoto({ id, src, alt, className, style, loading }: { id: string; src?: string; alt: string; className?: string; style?: React.CSSProperties; loading?: "lazy" | "eager" }) {
  const url = useSitePhoto(id, src);
  const text = useSiteText(`${id}_alt`, alt);
  // eslint-disable-next-line @next/next/no-img-element -- runs in the sandbox, not in Next.
  return url ? <img {...sitePhotoSpot(id)} src={url} alt={text} className={className} style={style} loading={loading} /> : <div {...sitePhotoSpot(id)} className={className} style={{ background: "rgba(0,0,0,.06)", ...style }} aria-label={alt} />;
}

/**
 * Website sections: a repeating part (cards, seasons, steps) the owner can add to, remove from and
 * reorder in the editor. Pass the code's items; you get them back in the owner's order, each with a
 * `key`. Put {...siteItem(id, item.key)} on each item's outer element, and the item's key in its
 * SiteText and SitePhoto ids ("season_" + s.key + "_title"), so each copy keeps its own words.
 */
function useSiteItems<T extends object>(id: string, items: T[]): (T & { key: string })[] {
  const order = useContext(KitContext).site?.order?.[id];
  return resolveItems(Array.isArray(items) ? items : [], okKey(id) ? order : undefined);
}
/** Website sections: marks an item of a repeating part (useSiteItems), so the editor shows its move, copy and remove buttons. */
const siteItem = (id: string, key: string) => (okKey(id) && typeof key === "string" && ITEM_KEY.test(key) ? { "data-tw-items": id, "data-tw-item": key } : {});

/** Website editor: the small bar over a repeating part's item (move, copy, remove). Lives outside #root, so snapshots and pictures leave it out. */
let itemBar: HTMLDivElement | null = null;
let itemFor: HTMLElement | null = null;
let itemHide: ReturnType<typeof setTimeout> | undefined;
const itemsOf = (id: string) => [...document.querySelectorAll<HTMLElement>("[data-tw-items]")].filter((el) => el.getAttribute("data-tw-items") === id);
/** An id with the item's key in it, as the copy's (or nothing when the key isn't one of its parts). */
const withKey = (textId: string, from: string, to: string) => {
  const parts = textId.split("_");
  const i = parts.indexOf(from);
  if (i < 0) return null;
  parts[i] = to;
  const next = parts.join("_");
  return okKey(next) ? next : null;
};
function itemAction(el: HTMLElement, act: "back" | "forward" | "copy" | "remove") {
  const id = el.getAttribute("data-tw-items");
  const key = el.getAttribute("data-tw-item");
  if (!okKey(id) || !key) return;
  const keys = itemsOf(id).map((x) => x.getAttribute("data-tw-item") ?? "");
  const at = keys.indexOf(key);
  if (at < 0) return;
  const order = [...keys];
  if (act === "back" && at > 0) [order[at - 1], order[at]] = [order[at], order[at - 1]];
  else if (act === "forward" && at < order.length - 1) [order[at + 1], order[at]] = [order[at], order[at + 1]];
  else if (act === "remove" && order.length > 1) order.splice(at, 1);
  else if (act === "copy" && order.length < MAX_ITEMS) {
    const fresh = copyKey(key, keys);
    if (!fresh) return;
    order.splice(at + 1, 0, fresh);
    post({ type: "items", id, order });
    // The copy starts with the words the item shows now, the owner's own included.
    for (const t of el.querySelectorAll<HTMLElement>("[data-tw-text]")) {
      const next = withKey(t.getAttribute("data-tw-text") ?? "", key, fresh);
      if (next) post({ type: "text", id: next, value: t.innerText.slice(0, 3000) });
    }
    return hideItemBar();
  } else return;
  post({ type: "items", id, order });
  // A removed item's own words go with it.
  if (act === "remove") for (const t of el.querySelectorAll<HTMLElement>("[data-tw-text]")) {
    const tid = t.getAttribute("data-tw-text") ?? "";
    if (tid.split("_").includes(key)) post({ type: "text", id: tid, value: "" });
  }
  hideItemBar();
}
function hideItemBar() {
  clearTimeout(itemHide);
  if (itemBar) itemBar.style.display = "none";
  itemFor = null;
}
function showItemBar(el: HTMLElement) {
  clearTimeout(itemHide);
  const id = el.getAttribute("data-tw-items") ?? "";
  const all = itemsOf(id);
  const at = all.indexOf(el);
  if (at < 0) return;
  if (!itemBar) {
    itemBar = document.createElement("div");
    itemBar.setAttribute("role", "toolbar");
    itemBar.setAttribute("aria-label", "Item");
    itemBar.style.cssText = "position:absolute;z-index:2147483000;display:none;gap:2px;padding:3px;border-radius:8px;background:#0e4f63;box-shadow:0 2px 8px rgba(0,0,0,.25);font:500 12px/1 system-ui,sans-serif";
    itemBar.addEventListener("mouseenter", () => clearTimeout(itemHide));
    itemBar.addEventListener("mouseleave", () => (itemHide = setTimeout(hideItemBar, 250)));
    itemBar.addEventListener("click", (e) => {
      const b = (e.target as Element | null)?.closest?.("button[data-act]");
      if (!b || !itemFor) return;
      e.preventDefault();
      e.stopPropagation();
      itemAction(itemFor, b.getAttribute("data-act") as "back" | "forward" | "copy" | "remove");
    });
    document.body.appendChild(itemBar);
  }
  // Items side by side get ← →, items in a column ↑ ↓.
  const r = el.getBoundingClientRect();
  const other = all[at + 1] ?? all[at - 1];
  const across = !!other && Math.abs(other.getBoundingClientRect().top - r.top) < r.height / 2;
  const btn = (act: string, label: string, text: string, off: boolean) =>
    off ? "" : `<button type="button" data-act="${act}" aria-label="${label}" title="${label}" style="all:unset;cursor:pointer;color:#fff;padding:5px 8px;border-radius:5px">${text}</button>`;
  itemBar.innerHTML =
    btn("back", across ? "Move left" : "Move up", across ? "←" : "↑", at === 0) +
    btn("forward", across ? "Move right" : "Move down", across ? "→" : "↓", at === all.length - 1) +
    btn("copy", "Add a copy after this one", "+ Copy", all.length >= MAX_ITEMS) +
    btn("remove", "Remove this one", "Remove", all.length <= 1);
  itemBar.style.display = "flex";
  itemBar.style.top = `${Math.max(0, r.top + window.scrollY - 6)}px`;
  itemBar.style.left = `${Math.max(4, r.right + window.scrollX - itemBar.offsetWidth - 6)}px`;
  itemFor = el;
}

/**
 * Website editor, typing mode: <SiteText> parts are click-to-type (sent to the host when the owner
 * leaves one) and a click on a <SitePhoto> part asks the host for the photo picker.
 */
let editing = false;
function markEditable() {
  for (const el of document.querySelectorAll<HTMLElement>("[data-tw-text]")) {
    if (editing) {
      if (el.getAttribute("contenteditable")) continue;
      try {
        el.contentEditable = "plaintext-only";
      } catch {
        el.contentEditable = "true";
      }
      el.spellcheck = true;
    } else el.removeAttribute("contenteditable");
  }
}
let editWired = false;
function setEditing(on: boolean) {
  editing = on;
  if (!on) hideItemBar();
  document.documentElement.toggleAttribute("data-tw-editing", on);
  markEditable();
  if (editWired) return;
  editWired = true;
  const style = document.createElement("style");
  style.textContent = "[data-tw-editing] [data-tw-text]{outline:1px dashed transparent;outline-offset:3px;cursor:text;border-radius:2px}[data-tw-editing] [data-tw-text]:hover{outline-color:rgba(14,79,99,.55)}[data-tw-editing] [data-tw-text]:focus{outline:2px solid #0e4f63}[data-tw-editing] [data-tw-photo]{cursor:pointer}[data-tw-editing] [data-tw-photo]:hover{outline:2px dashed rgba(14,79,99,.7);outline-offset:-2px}[data-tw-editing] [data-tw-item]:hover{box-shadow:0 0 0 1px rgba(14,79,99,.35)}";
  document.head.appendChild(style);
  const root = document.getElementById("root");
  if (root) new MutationObserver(() => editing && markEditable()).observe(root, { subtree: true, childList: true });
  // A repeating part's item shows its bar while the pointer is over it (or tabs into it).
  const overItem = (e: Event) => {
    if (!editing) return hideItemBar();
    const el = (e.target as Element | null)?.closest?.("[data-tw-item]") as HTMLElement | null;
    if (el) showItemBar(el);
    else if (itemFor && !(e.target as Element | null)?.closest?.("[role=toolbar]")) itemHide = setTimeout(hideItemBar, 250);
  };
  document.addEventListener("mouseover", overItem);
  document.addEventListener("focusin", overItem);
  document.addEventListener("focusout", (e) => {
    const el = (e.target as Element | null)?.closest?.("[data-tw-text]") as HTMLElement | null;
    const id = el?.getAttribute("data-tw-text");
    if (!editing || !el || !okKey(id)) return;
    post({ type: "text", id, value: el.innerText.slice(0, 3000) });
  });
  document.addEventListener("keydown", (e) => {
    // Enter leaves a one-line part (a heading, a button); Shift+Enter makes a new line.
    const el = (e.target as Element | null)?.closest?.("[data-tw-text]") as HTMLElement | null;
    if (!editing || !el || e.key !== "Enter" || e.shiftKey) return;
    if (/^(H[1-6]|SPAN|A|BUTTON|LABEL|LI)$/.test(el.tagName)) {
      e.preventDefault();
      el.blur();
    }
  });
  document.addEventListener(
    "click",
    (e) => {
      if (!editing) return;
      const t = e.target as Element | null;
      // Typing in a button or link mustn't follow it.
      if (t?.closest?.("[data-tw-text]")) return void e.preventDefault();
      const spot = t?.closest?.("[data-tw-photo]");
      const id = spot?.getAttribute("data-tw-photo");
      if (!spot || !okKey(id)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      post({ type: "photo", id });
    },
    true,
  );
}

/**
 * Website sections: ordinary links work. "#section" scrolls the visitor's page to the element with
 * that id (the frame is as tall as its content, so the page scrolls, not the frame); "#book" opens
 * booking; other addresses (tel:, mailto:, https:) are opened by the host.
 */
function siteLinks(fullPage: boolean) {
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]");
    // While editing, typing in a link or picking its photo stops it (the editing handler cancels the
    // click); any other link still works, so the owner can go to another page of the site from here.
    if (!a || e.defaultPrevented) return;
    const href = a.getAttribute("href") ?? "";
    e.preventDefault();
    // What the visitor saw on it, so the owner's click counts say "Book with Jane", not a URL.
    const text = ((a as HTMLElement).innerText || a.getAttribute("aria-label") || a.getAttribute("title") || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (href === "#book" || !href.startsWith("#")) return void call("site.link", href, text).catch(() => {});
    if (href.length > 1) void call("site.jump", href, text).catch(() => {});
    const el = href.length > 1 ? document.getElementById(decodeURIComponent(href.slice(1))) : document.body;
    if (!el) return;
    // A whole-page site is its own scrolling window (so sticky headers work): scroll here.
    if (fullPage) el.scrollIntoView({ behavior: "smooth", block: "start" });
    else post({ type: "scroll", y: Math.max(0, el.getBoundingClientRect().top + window.scrollY) });
  });
}
/** Addresses an app screen may open in a new tab (from Tailor Waves; the frame can't open windows). */
const OUTSIDE_LINK = /^(https?:\/\/|mailto:|tel:)/i;
/** App screens: open an outside address (a post on YouTube, a supplier's site) in a new tab. */
function openLink(url: string) {
  const href = String(url ?? "").trim();
  if (OUTSIDE_LINK.test(href)) void call("link.open", href.slice(0, 2000)).catch(() => {});
}
/** App screens: <a href="https://…"> links open in a new tab, like anywhere else in the app. */
function appLinks() {
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]");
    if (!a || e.defaultPrevented) return;
    const href = a.getAttribute("href") ?? "";
    if (!OUTSIDE_LINK.test(href)) return;
    e.preventDefault();
    openLink(href);
  });
}

/**
 * Website editor, comment mode: an outline follows the pointer, and a click reports the element
 * (tag, text, a CSS path) instead of doing what it normally does.
 */
let picking = false;
let pickBox: HTMLDivElement | null = null;
const pickable = (t: EventTarget | null): Element | null => {
  const el = t instanceof Element ? (t.closest("svg") ?? t) : null;
  const root = document.getElementById("root");
  return el && root && root.contains(el) && el !== root ? el : null;
};
function cssPath(el: Element): string {
  const root = document.getElementById("root");
  const parts: string[] = [];
  for (let e: Element | null = el; e && e !== root && parts.length < 6; e = e.parentElement) {
    const tag = e.tagName.toLowerCase();
    if (e.id) {
      parts.unshift(`${tag}#${e.id}`);
      break;
    }
    const cls = [...e.classList].filter((c) => /^[\w-]+$/.test(c)).slice(0, 2).map((c) => `.${c}`).join("");
    const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e!.tagName) : [];
    parts.unshift(`${tag}${cls}${same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : ""}`);
  }
  return parts.join(" > ");
}
function setPicking(on: boolean) {
  picking = on;
  if (!pickBox) {
    pickBox = document.createElement("div");
    pickBox.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #0e4f63;background:rgba(14,79,99,.08);border-radius:3px;display:none;transition:all 60ms";
    document.body.appendChild(pickBox);
    const stop = (e: Event) => {
      if (!picking || !pickable(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    for (const type of ["pointerdown", "mousedown", "mouseup", "submit", "focusin"]) document.addEventListener(type, stop, true);
    document.addEventListener("mousemove", (e) => {
      const el = picking ? pickable(e.target) : null;
      if (!pickBox) return;
      if (!el) return void (pickBox.style.display = "none");
      const r = el.getBoundingClientRect();
      Object.assign(pickBox.style, { display: "block", left: `${r.left - 2}px`, top: `${r.top - 2}px`, width: `${r.width + 4}px`, height: `${r.height + 4}px` });
    }, true);
    document.addEventListener("mouseleave", () => pickBox && (pickBox.style.display = "none"));
    document.addEventListener("click", (e) => {
      const el = picking ? pickable(e.target) : null;
      if (!el) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const text = (el instanceof HTMLElement ? el.innerText : el.textContent) || el.getAttribute("alt") || el.getAttribute("aria-label") || "";
      post({ type: "picked", target: { tag: el.tagName.toLowerCase(), text: text.replace(/\s+/g, " ").trim().slice(0, 160), path: cssPath(el), x: e.clientX, y: e.clientY } });
    }, true);
  }
  if (!on) pickBox.style.display = "none";
  document.documentElement.style.cursor = on ? "crosshair" : "";
}

function formatMoney(n: number | null | undefined, currency?: string) {
  if (n == null || Number.isNaN(n)) return "—";
  const code = typeof currency === "string" && /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : currentSchema.business.currency || "CAD";
  return new Intl.NumberFormat(undefined, { style: "currency", currency: code }).format(n);
}
function formatDate(iso: string | null | undefined, style: "date" | "datetime" | "time" | "relative" = "date") {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const timeZone = currentSchema.business.timezone || undefined;
  if (style === "relative") {
    const diff = (d.getTime() - Date.now()) / 60000;
    const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
    const abs = Math.abs(diff);
    return abs < 60 ? rtf.format(Math.round(diff), "minute") : abs < 1440 ? rtf.format(Math.round(diff / 60), "hour") : rtf.format(Math.round(diff / 1440), "day");
  }
  const o: Intl.DateTimeFormatOptions =
    style === "time" ? { hour: "numeric", minute: "2-digit" } : style === "datetime" ? { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { weekday: "short", month: "short", day: "numeric", year: "numeric" };
  return new Intl.DateTimeFormat(undefined, { ...o, timeZone: iso.length === 10 ? "UTC" : timeZone }).format(d);
}

// ---------- kit: UI ----------

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type Kids = { children?: React.ReactNode; className?: string };

function Card({ title, actions, className, children, padded = true }: Kids & { title?: React.ReactNode; actions?: React.ReactNode; padded?: boolean }) {
  return (
    <section className={cx("rounded-[var(--card-radius)] border border-line bg-card", className)}>
      {(title || actions) && (
        <header className="flex min-h-[46px] items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          {title && <h2 className="truncate text-sm font-semibold">{title}</h2>}
          {actions}
        </header>
      )}
      <div className={padded ? "p-4" : ""}>{children}</div>
    </section>
  );
}

function Button({ variant = "primary", size = "md", type = "button", disabled, onClick, className, children }: Kids & { variant?: "primary" | "ghost" | "danger" | "link"; size?: "sm" | "md"; type?: "button" | "submit"; disabled?: boolean; onClick?: () => void }) {
  const base = variant === "link" ? "font-medium text-accent hover:underline disabled:opacity-50" : cx("inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--button-radius)] border font-medium leading-5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50", size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-1.5 text-sm");
  const ghost = "border-line bg-card shadow-[0_1px_1px_rgb(0_0_0/0.03)] hover:border-[color-mix(in_srgb,var(--color-ink)_22%,var(--color-line))] hover:bg-ground";
  const look = variant === "primary" ? "border-accent bg-accent text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_1px_2px_rgb(0_0_0/0.12)] hover:border-accent-hover hover:bg-accent-hover" : variant === "danger" ? cx(ghost, "text-red-600") : variant === "ghost" ? cx(ghost, "text-ink") : "";
  return (
    <button type={type} disabled={disabled} onClick={onClick} className={cx(base, look, className)}>
      {children}
    </button>
  );
}

function Badge({ color, children, className }: Kids & { color?: string }) {
  return (
    <span
      className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded px-1.5 text-xs font-medium leading-[18px]", !color && "bg-ink/[0.06] text-muted", className)}
      style={color ? { background: `color-mix(in srgb, ${color} 12%, var(--color-card))`, color: `color-mix(in srgb, ${color} 82%, var(--color-ink))` } : undefined}
    >
      {color && <span className="h-1.5 w-1.5 shrink-0 rounded-[2px]" style={{ background: color }} />}
      {children}
    </span>
  );
}

const Chevron = ({ open, className }: { open?: boolean; className?: string }) => (
  <svg viewBox="0 0 24 24" className={cx("h-4 w-4 transition-transform", open && "rotate-180", className)} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m6 9 6 6 6-6" />
  </svg>
);

function Collapsible({ title, defaultOpen = true, actions, className, children }: Kids & { title: React.ReactNode; defaultOpen?: boolean; actions?: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={cx("rounded-[var(--card-radius)] border border-line bg-card", className)}>
      <header className="flex min-h-[46px] items-center gap-3 px-4 py-2.5">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="truncate text-sm font-semibold">{title}</span>
          <span className="ml-auto rounded-md p-1 text-muted hover:bg-ink/[0.04] hover:text-ink"><Chevron open={open} /></span>
        </button>
        {actions}
      </header>
      {open && <div className="border-t border-line p-4">{children}</div>}
    </section>
  );
}

function Tabs({ tabs, defaultTab, className }: { tabs: { id: string; label: React.ReactNode; content: React.ReactNode }[]; defaultTab?: string; className?: string }) {
  const [active, setActive] = useState(defaultTab ?? tabs[0]?.id);
  return (
    <div className={className}>
      <div className="mb-4 flex flex-wrap gap-x-5 border-b border-line" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === active} onClick={() => setActive(t.id)} className={cx("-mb-px border-b-2 py-2.5 text-sm font-medium transition-colors", t.id === active ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink")}>
            {t.label}
          </button>
        ))}
      </div>
      {tabs.find((t) => t.id === active)?.content}
    </div>
  );
}

const inputCls = "w-full rounded-[var(--button-radius)] border border-line bg-card px-3 py-2 text-sm leading-5 text-ink outline-none placeholder:text-faint focus:border-accent focus:ring-3 focus:ring-[color-mix(in_srgb,var(--color-accent)_18%,transparent)]";
// `popover`: no <label> element, because a click inside a label is forwarded to its first
// button — clicking an option would reopen the dropdown.
const Labelled = ({ label, children, className, popover }: Kids & { label?: React.ReactNode; popover?: boolean }) =>
  label && popover ? (
    <div className={cx("block", className)}>
      <span className="mb-1.5 block text-[13px] font-medium">{label}</span>
      {children}
    </div>
  ) : label ? (
    <label className={cx("block", className)}>
      <span className="mb-1.5 block text-[13px] font-medium">{label}</span>
      {children}
    </label>
  ) : (
    <div className={className}>{children}</div>
  );

function Input({ value, onChange, placeholder, type = "text", label, className }: { value: string; onChange: (v: string) => void; placeholder?: string; type?: string; label?: React.ReactNode; className?: string }) {
  return (
    <Labelled label={label} className={className}>
      <input className={inputCls} type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </Labelled>
  );
}
function Textarea({ value, onChange, placeholder, rows = 3, label, className }: { value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; label?: React.ReactNode; className?: string }) {
  return (
    <Labelled label={label} className={className}>
      <textarea className={inputCls} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </Labelled>
  );
}

// Only one dropdown/calendar is open at a time; any click outside, Escape, or a click in the
// app around the frame closes it.
let closeOpenPopover: (() => void) | null = null;
function usePopover() {
  const [open, setOpenState] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const closer = useRef<() => void>(() => setOpenState(false));
  const setOpen = useCallback((v: boolean) => {
    if (v) {
      if (closeOpenPopover && closeOpenPopover !== closer.current) closeOpenPopover();
      closeOpenPopover = closer.current;
    } else if (closeOpenPopover === closer.current) closeOpenPopover = null;
    setOpenState(v);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onBlur = () => setOpen(false);
    // Capture phase, so component code that stops propagation can't keep it open.
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [open, setOpen]);
  useEffect(() => () => {
    if (closeOpenPopover === closer.current) closeOpenPopover = null;
  }, []);
  return { open, setOpen, ref };
}

function Select({ value, onChange, options, placeholder = "Choose…", label, className }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string; label?: React.ReactNode; className?: string }) {
  const { open, setOpen, ref } = usePopover();
  const current = options.find((o) => o.value === value);
  return (
    <Labelled label={label} className={className} popover>
      <div ref={ref} className="relative">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={cx(inputCls, "relative truncate pr-9 text-left")}>
          <span className={current ? "" : "text-faint"}>{current?.label ?? placeholder}</span>
          <Chevron open={open} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
        </button>
        {open && (
          <ul role="listbox" className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-[var(--card-radius)] border border-line bg-card p-1 shadow-[0_1px_2px_rgb(20_20_18/0.06),0_12px_40px_-8px_rgb(20_20_18/0.22)]">
            {options.map((o) => (
              <li
                key={o.value}
                role="option"
                aria-selected={o.value === value}
                onClick={(e) => {
                  e.preventDefault();
                  setOpen(false);
                  onChange(o.value);
                }}
                className={cx("cursor-pointer truncate rounded-[4px] px-2.5 py-1.5 text-sm hover:bg-ink/[0.04]", o.value === value && "bg-accent-tint font-medium text-accent")}
              >
                {o.label}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Labelled>
  );
}

// A wall-clock time ("09:30") in the viewer's 12/24-hour style — no timezone shift.
const timeLabel = (t: string) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(new Date(`1970-01-01T${t}:00Z`));
const TIMES = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`);
function DateTimeInput({ value, onChange, withTime = false, label, className }: { value: string; onChange: (v: string) => void; withTime?: boolean; label?: React.ReactNode; className?: string }) {
  const date = value.slice(0, 10);
  const time = value.slice(11, 16) || "09:00";
  const set = (d: string, t: string) => onChange(withTime ? (d ? `${d}T${t}` : "") : d);
  // Calendar grid picker for the date; our Select for the time.
  const { open, setOpen, ref } = usePopover();
  const base = date ? new Date(`${date}T12:00:00`) : new Date();
  const [view, setView] = useState({ y: base.getFullYear(), m: base.getMonth() });
  const first = new Date(view.y, view.m, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(view.y, view.m + 1, 0).getDate();
  const iso = (d: number) => `${view.y}-${String(view.m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return (
    <Labelled label={label} className={className} popover>
      <div className="flex gap-2">
        <div ref={ref} className="relative flex-1">
          <button type="button" onClick={() => setOpen(!open)} className={cx(inputCls, "relative pr-9 text-left tabular-nums")}>
            <span className={date ? "" : "text-faint"}>{date ? formatDate(date) : "Pick a date"}</span>
            <Chevron open={open} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
          </button>
          {open && (
            <div className="absolute left-0 top-full z-50 mt-1 w-72 rounded-[var(--card-radius)] border border-line bg-card p-3 shadow-[0_1px_2px_rgb(20_20_18/0.06),0_12px_40px_-8px_rgb(20_20_18/0.22)]">
              <div className="mb-2 flex items-center">
                <button type="button" className="rounded-md px-2 py-1 text-muted hover:bg-ink/[0.04] hover:text-ink" onClick={() => setView((v) => ({ y: v.m ? v.y : v.y - 1, m: (v.m + 11) % 12 }))} aria-label="Previous month">‹</button>
                <span className="flex-1 text-center text-sm font-semibold">{new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(first)}</span>
                <button type="button" className="rounded-md px-2 py-1 text-muted hover:bg-ink/[0.04] hover:text-ink" onClick={() => setView((v) => ({ y: v.m === 11 ? v.y + 1 : v.y, m: (v.m + 1) % 12 }))} aria-label="Next month">›</button>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-faint">{["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => <span key={d}>{d}</span>)}</div>
              <div className="mt-1 grid grid-cols-7 gap-1">
                {Array.from({ length: offset }, (_, i) => <span key={`x${i}`} />)}
                {Array.from({ length: days }, (_, i) => (
                  <button key={i} type="button" onClick={(e) => { e.preventDefault(); setOpen(false); set(iso(i + 1), time); }} className={cx("h-8 rounded-md text-sm tabular-nums", iso(i + 1) === date ? "bg-accent font-medium text-on-accent" : "hover:bg-ink/[0.05]")}>
                    {i + 1}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {withTime && (
          <Select className="w-32" value={time} onChange={(t) => set(date || new Date().toISOString().slice(0, 10), t)} options={TIMES.map((t) => ({ value: t, label: timeLabel(t) }))} />
        )}
      </div>
    </Labelled>
  );
}

function Spinner({ className }: { className?: string }) {
  return <span className={cx("inline-block h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent", className)} aria-label="Loading" />;
}
function Empty({ children, className }: Kids) {
  return <p className={cx("rounded-[var(--card-radius)] border border-dashed border-line px-4 py-6 text-center text-sm text-muted", className)}>{children ?? "Nothing here yet."}</p>;
}
function Icon({ name, className }: { name: string; className?: string }) {
  return <span className={cx("inline-block", className)} aria-hidden data-icon={name} />;
}

/** Create/edit form for any table, with the right input per field type. */
function RecordForm({ table, fields, recordId, submitLabel = "Save", onSaved, className }: { table: string; fields?: string[]; recordId?: string; submitLabel?: string; onSaved?: (r: SandboxRecord) => void; className?: string }) {
  const schema = useSchema();
  const t = schema.tables.find((x) => x.id === table);
  const { record } = useRecord(table, recordId);
  // A new record starts with each status at its first option (so it shows up on boards).
  const fresh = () => (recordId ? {} : Object.fromEntries((t?.fields ?? []).filter((f) => f.type === "status" && f.options?.length).map((f) => [f.id, f.options![0].id])));
  const [values, setValues] = useState<Record<string, unknown>>(fresh);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (record) setValues(record.data);
  }, [record]);
  const shown = useMemo(() => {
    const all = (t?.fields ?? []).filter((f) => !["rollup", "formula", "hours"].includes(f.type) && !f.computed);
    return fields ? fields.map((id) => all.find((f) => f.id === id)).filter((f): f is NonNullable<typeof f> => !!f) : all;
  }, [t, fields]);
  if (!t) return <Empty>Unknown table {table}</Empty>;
  const set = (id: string, v: unknown) => setValues((x) => ({ ...x, [id]: v }));
  const submit = async () => {
    const missing = shown.filter((f) => f.required && f.type !== "checkbox" && (values[f.id] == null || values[f.id] === "" || (Array.isArray(values[f.id]) && !(values[f.id] as unknown[]).length)));
    if (missing.length) return setError(`Please fill in ${missing.map((f) => f.label).join(", ")}.`);
    setBusy(true);
    setError(null);
    try {
      const data = Object.fromEntries(shown.map((f) => [f.id, values[f.id] === "" ? null : (values[f.id] ?? null)]).filter(([, v]) => v !== null || recordId));
      const saved = recordId ? await records.update(table, recordId, data) : await records.create(table, data);
      if (!recordId) setValues(fresh());
      toast(recordId ? "Saved" : `${t.label}: added`);
      onSaved?.(saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className={cx("grid gap-3", className)} noValidate onSubmit={(e) => { e.preventDefault(); if (!busy) void submit(); }}>
      {shown.map((f) => (
        <FieldInput key={f.id} field={f} value={values[f.id]} onChange={(v) => set(f.id, v)} table={table} />
      ))}
      {error && <p className="rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</p>}
      <div><Button type="submit" disabled={busy}>{busy ? "Saving…" : submitLabel}</Button></div>
    </form>
  );
}

function LinkOptions({ to, render }: { to: string; render: (o: { value: string; label: string }[]) => React.ReactNode }) {
  const { records: rows } = useRecords({ table: to, limit: 200 });
  return <>{render(rows.map((r) => ({ value: r.id, label: recordLabel(to, r) })))}</>;
}

function FieldInput({ field: f, value, onChange, table }: { field: SandboxSchema["tables"][number]["fields"][number]; value: unknown; onChange: (v: unknown) => void; table: string }) {
  const label = <>{f.label}{f.required && <span className="text-accent"> *</span>}</>;
  const str = value == null ? "" : String(value);
  switch (f.type) {
    case "checkbox":
      return (
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
          {f.label}
        </label>
      );
    case "long_text":
      return <Textarea label={label} value={str} onChange={onChange} />;
    case "number":
    case "money":
      return <Input label={label} type="number" value={str} onChange={(v) => onChange(v === "" ? null : Number(v))} />;
    case "date":
      return <DateTimeInput label={label} value={str} onChange={onChange} />;
    case "datetime":
      return <DateTimeInput label={label} value={str ? toLocalInput(str) : ""} onChange={(v) => onChange(v ? new Date(v).toISOString() : null)} withTime />;
    case "status":
    case "choice":
      return <Select label={label} value={str} onChange={onChange} options={(f.options ?? []).map((o) => ({ value: o.id, label: o.label }))} />;
    case "link":
      return f.to ? <LinkOptions to={f.to} render={(opts) => <Select label={label} value={str} onChange={onChange} options={opts} />} /> : null;
    case "file":
      return <FileInput label={label} table={table} field={f.id} value={value} onChange={onChange} multiple={f.multiple} accept={f.multiple || /photo|picture|image|logo|cover|video|before|after/i.test(f.label) ? "image/*,video/*" : "*/*"} />;
    case "email":
      return <Input label={label} type="email" value={str} onChange={onChange} />;
    case "phone":
      return <Input label={label} type="tel" value={str} onChange={onChange} />;
    default:
      return <Input label={label} value={str} onChange={onChange} />;
  }
}
function toLocalInput(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ---------- kit: files ----------

type FileValue = { path: string; name: string; size?: number; mime?: string; poster?: string; width?: number; height?: number };
const asFileValue = (v: unknown): FileValue | null => {
  const x = Array.isArray(v) ? v[0] : v;
  return x && typeof x === "object" && typeof (x as FileValue).path === "string" && typeof (x as FileValue).name === "string" ? (x as FileValue) : null;
};
/** A file field's value as a list: galleries hold several, single fields one or none. */
const asFileList = (v: unknown): FileValue[] => (Array.isArray(v) ? v : v ? [v] : []).map(asFileValue).filter((f): f is FileValue => !!f);
const isImage = (f: FileValue) => !!f.mime?.startsWith("image/") || /\.(png|jpe?g|gif|webp|avif|heic)$/i.test(f.name);
const isVideo = (f: FileValue) => !!f.mime?.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(f.name);

const Glyph = ({ d, className }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}><path d={d} /></svg>
);
const IMAGE_D = "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01";
const FILE_D = "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6";
const PLUS_D = "M12 5v14M5 12h14";

/** Uploads a file the owner picked into a file field's storage (photos are shrunk, videos get a still); save the result in that field. */
async function uploadFile(table: string, field: string, file: File): Promise<FileValue> {
  return call<FileValue>("files.upload", table, field, file, file.name);
}

// The frame has no network: the host sends the bytes, shown here as blob: URLs (cached per file).
const fileUrls = new Map<string, Promise<string>>();
function fileUrlOf(path: string) {
  let p = fileUrls.get(path);
  if (!p) {
    p = call<Blob>("files.read", path).then((b) => URL.createObjectURL(b));
    p.catch(() => fileUrls.delete(path));
    fileUrls.set(path, p);
  }
  return p;
}
function usePathUrl(path: string | undefined): string | null {
  const [state, setState] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    let live = true;
    if (path) fileUrlOf(path).then((url) => live && setState({ path, url }), () => {});
    return () => {
      live = false;
    };
  }, [path]);
  return state && state.path === path ? state.url : null;
}
/** A viewable URL for a file field's value; for a video, its still frame. */
function useFileUrl(value: unknown): string | null {
  const f = asFileValue(value);
  return usePathUrl(f ? (isVideo(f) ? f.poster : f.path) : undefined);
}
/** Opens a file (a lease, a receipt) in a new tab, from Tailor Waves. */
function openFile(value: unknown) {
  const f = asFileValue(value);
  if (f) void call("files.open", f.path);
}
/** Shows photos and videos full screen (swipe through; videos play). */
function viewFiles(value: unknown, index = 0) {
  const list = asFileList(value);
  if (list.length) void call("files.view", list, index);
}

/**
 * Shows a file field: the photo itself, a video's still with a play button, or a chip for other
 * files. Tapping opens it full screen. A gallery value shows its first item. Empty: a soft placeholder.
 */
function FileImage({ file, alt = "", className, fit = "cover", onClick }: { file: unknown; alt?: string; className?: string; fit?: "cover" | "contain"; onClick?: () => void }) {
  const f = asFileValue(file);
  const url = useFileUrl(f && (isImage(f) || isVideo(f)) ? f : null);
  const box = className ?? "h-24 w-24 rounded-lg";
  if (!f) return <div className={cx("flex items-center justify-center bg-ground text-muted", box)}><Glyph d={IMAGE_D} className="h-6 w-6" /></div>;
  if (!isImage(f) && !isVideo(f))
    return (
      <button type="button" onClick={() => openFile(f)} className={cx("inline-flex max-w-full items-center gap-2 rounded-md border border-line bg-card px-2.5 py-1.5 text-sm hover:bg-ground", className)}>
        <Glyph d={FILE_D} className="h-4 w-4 shrink-0 text-muted" />
        <span className="truncate">{f.name}</span>
      </button>
    );
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); if (onClick) onClick(); else viewFiles(file); }} className={cx("relative block overflow-hidden bg-ground", box)} aria-label={`Open ${alt || f.name}`}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- runs in the sandbox frame, not Next
        <img src={url} alt={alt} className={cx("h-full w-full", fit === "cover" ? "object-cover" : "object-contain")} />
      ) : (
        <span className={cx("block h-full w-full", isVideo(f) && !f.poster ? "bg-black/70" : "animate-pulse bg-ground")} />
      )}
      {isVideo(f) && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white shadow-lg">
            <svg viewBox="0 0 24 24" className="ml-0.5 h-5 w-5" fill="currentColor" aria-hidden><path d="M8 5v14l11-7z" /></svg>
          </span>
        </span>
      )}
    </button>
  );
}

/** A grid of photos and videos (a gallery field, or several files); tap one to view them all full screen. */
function Gallery({ files, className, itemClassName = "aspect-square w-full rounded-lg", empty }: { files: unknown; className?: string; itemClassName?: string; empty?: React.ReactNode }) {
  const list = asFileList(files);
  if (!list.length) return <>{empty ?? null}</>;
  return (
    <div className={cx("grid grid-cols-3 gap-2 sm:grid-cols-4", className)}>
      {list.map((f, i) => (
        <FileImage key={f.path} file={f} className={itemClassName} onClick={() => viewFiles(list, i)} />
      ))}
    </div>
  );
}

/**
 * The upload control for a file field: tap (a phone offers the camera), drop or paste files.
 * `multiple` for gallery fields — onChange then gets the whole list. Uploads start right away.
 */
function FileInput({ table, field, value, onChange, label, accept = "image/*,video/*", multiple, className }: { table: string; field: string; value: unknown; onChange: (v: FileValue | FileValue[] | null) => void; label?: React.ReactNode; accept?: string; multiple?: boolean; className?: string }) {
  const files = asFileList(value);
  const [busy, setBusy] = useState(0);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const latestRef = useRef(files);
  useEffect(() => {
    latestRef.current = files;
  });
  const add = async (picked: File[]) => {
    const list = multiple ? picked : picked.slice(0, 1);
    if (!list.length) return;
    setError(null);
    setBusy((b) => b + list.length);
    for (const file of list) {
      try {
        const up = await uploadFile(table, field, file);
        latestRef.current = multiple ? [...latestRef.current, up] : [up];
        onChange(multiple ? latestRef.current : up);
      } catch (e) {
        setError(`${file.name}: ${e instanceof Error ? e.message.replace(/^[a-z_]+: /, "") : "Upload failed"}`);
      } finally {
        setBusy((b) => b - 1);
      }
    }
  };
  const remove = (path: string) => {
    latestRef.current = files.filter((f) => f.path !== path);
    onChange(multiple ? latestRef.current : null);
  };
  const media = /image|video/.test(accept);
  return (
    <Labelled label={label} className={className} popover>
      <div
        className={cx("rounded-[var(--card-radius)]", over && "bg-accent-tint ring-2 ring-accent")}
        onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void add([...e.dataTransfer.files]); }}
        onPaste={(e) => { const p = [...e.clipboardData.files]; if (p.length) { e.preventDefault(); void add(p); } }}
      >
        <input ref={input} type="file" className="hidden" accept={accept} multiple={multiple} onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ""; }} />
        {!files.length && !busy ? (
          <button type="button" onClick={() => input.current?.click()} className="flex w-full flex-col items-center gap-1.5 rounded-[var(--card-radius)] border border-dashed border-line bg-ground px-4 py-6 text-sm text-muted hover:border-accent hover:text-accent">
            <Glyph d={IMAGE_D} className="h-6 w-6" />
            <span className="font-medium text-ink">{media ? (multiple ? "Add photos or videos" : "Add a photo") : "Add a file"}</span>
            <span className="text-xs">Drop here, paste, or tap{media ? " — on a phone you can take one" : ""}</span>
          </button>
        ) : (
          <div className="flex flex-wrap gap-2">
            {files.map((f, i) => (
              <div key={f.path} className="relative">
                <FileImage file={f} className="h-20 w-20 rounded-lg border border-line" onClick={() => viewFiles(files, i)} />
                <button type="button" onClick={() => remove(f.path)} className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-ink text-xs text-ground ring-2 ring-card" aria-label={`Remove ${f.name}`}>✕</button>
              </div>
            ))}
            {Array.from({ length: busy }, (_, i) => (
              <div key={`up${i}`} className="flex h-20 w-20 items-center justify-center rounded-lg border border-line bg-ground" aria-label="Uploading"><Spinner /></div>
            ))}
            {(multiple || !files.length) && !(!multiple && busy) && (
              <button type="button" onClick={() => input.current?.click()} className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line text-xs text-muted hover:border-accent hover:text-accent">
                <Glyph d={PLUS_D} className="h-5 w-5" /> Add
              </button>
            )}
            {!multiple && files.length > 0 && !busy && (
              <button type="button" onClick={() => input.current?.click()} className="self-end text-sm font-medium text-accent hover:underline">Replace</button>
            )}
          </div>
        )}
        {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
      </div>
    </Labelled>
  );
}

// ---------- kit: bookings ----------

type FreeTime = { start: string; end: string; practitionerId: string; local: string };
/**
 * Free times for a service on a date (YYYY-MM-DD, the business's time zone), optionally with one
 * staff member — from the same engine as online booking (hours, time off, clean-up, other bookings).
 */
function useFreeTimes(service: string | null | undefined, date: string | null | undefined, practitioner?: string | null, days = 1): { slots: FreeTime[]; loading: boolean; error: string | null; timezone?: string } {
  const [state, setState] = useState<{ key: string; slots: FreeTime[]; error: string | null; timezone?: string } | null>(null);
  const key = `${service}|${date}|${practitioner ?? ""}|${days}`;
  useEffect(() => {
    let live = true;
    if (!service || !date) return;
    call<{ timezone: string; slots: FreeTime[] }>("bookings.freeTimes", service, date, practitioner ?? undefined, days).then(
      (r) => live && setState({ key, slots: r.slots, error: null, timezone: r.timezone }),
      (e) => live && setState({ key, slots: [], error: e instanceof Error ? e.message.replace(/^[a-z_]+: /, "") : "Couldn’t load free times" }),
    );
    return () => {
      live = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = state && state.key === key ? state : null;
  return { slots: cur?.slots ?? [], loading: !!service && !!date && !cur, error: cur?.error ?? null, timezone: cur?.timezone };
}
/** Books a free time (from useFreeTimes) for a client — found by email/phone or added. Refuses a time that's no longer free. */
function bookTime(service: string, start: string, client: { name: string; email?: string; phone?: string }, practitioner?: string): Promise<{ bookingId: string; state: string }> {
  return call("bookings.book", service, start, client, practitioner);
}

// ---------- kit: board ----------

/**
 * A kanban board whose cards can always be dragged (mouse and pen: press and move; touch: press and
 * hold) to any spot in their column or another one (lib/boardDrag): dropping in another column saves
 * the card's `field`, and the spot is kept as the column's order (engine/boardOrder), shared with
 * the app's own board on the same field. Columns default to the field's options. Clicking a card
 * opens its record page unless onCardClick is given.
 */
function Board({ table, field, records: rows, renderCard, columns, onCardClick, className }: { table: string; field: string; records: SandboxRecord[]; renderCard: (r: SandboxRecord) => React.ReactNode; columns?: { id: string; label: string; color?: string }[]; onCardClick?: (r: SandboxRecord) => void; className?: string }) {
  const schema = useContext(KitContext).schema;
  const f = schema.tables.find((t) => t.id === table)?.fields.find((x) => x.id === field);
  const cols = columns ?? (f?.options ?? []).map((o) => ({ id: o.id, label: o.label, color: o.color }));
  const locked = !!f?.computed;
  // Moves shown before the records come back with them, and column orders before they're saved.
  const [moved, setMoved] = useState<Record<string, string>>({});
  const [order, setOrder] = useState<Record<string, string[]>>({});
  const [positions, setPositions] = useState<CardPosition[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const idsKey = rows.map((r) => r.id).join(",");
  useEffect(() => {
    let live = true;
    const ids = idsKey ? idsKey.split(",") : [];
    call<CardPosition[]>("records.positions", table, field, ids).then(
      (list) => live && setPositions(Array.isArray(list) ? list : []),
      () => live && setPositions((p) => p ?? []),
    );
    return () => {
      live = false;
    };
  }, [table, field, idsKey]);
  // A move is shown until the records come back with it.
  useEffect(() => {
    setMoved((m) => {
      const left = Object.fromEntries(Object.entries(m).filter(([id, to]) => rows.some((r) => r.id === id && String(r.data[field] ?? "") !== to)));
      return Object.keys(left).length === Object.keys(m).length ? m : left;
    });
  }, [rows, field]);
  const groupOf = (r: SandboxRecord) => moved[r.id] ?? String(r.data[field] ?? "");
  const sorted = inBoardOrder(rows, (r) => columnKey(groupOf(r)), positions ?? []);
  const inColumn = (c: string) => {
    const ids = sorted.filter((r) => groupOf(r) === c).map((r) => r.id);
    const o = order[c];
    return o ? [...o.filter((id) => ids.includes(id)), ...ids.filter((id) => !o.includes(id))] : ids;
  };
  const fail = (e: unknown, fallback: string) => {
    setError(e instanceof Error ? e.message.replace(/^[a-z_]+: /, "") : fallback);
    setTimeout(() => setError(null), 4000);
  };
  const drop = async (id: string, to: string | null, index: number) => {
    const r = rows.find((x) => x.id === id);
    if (!r || to === null) return;
    const from = groupOf(r);
    const column = inColumn(to);
    const next = placeAt(column, id, index);
    if (from === to && next.join() === column.join()) return;
    setOrder((o) => ({ ...o, [to]: next }));
    if (from !== to) {
      setMoved((m) => ({ ...m, [id]: to }));
      try {
        await records.update(table, id, { [field]: to });
      } catch (e) {
        setMoved((m) => {
          const n = { ...m };
          delete n[id];
          return n;
        });
        setOrder((o) => {
          const n = { ...o };
          delete n[to];
          return n;
        });
        return fail(e, "Couldn’t move it");
      }
    }
    try {
      await call("records.reorder", table, field, to, next);
      // Saved: the column's new spots replace its old ones here too.
      setPositions((p) => [...(p ?? []).filter((x) => !next.includes(x.id)), ...next.map((x, i) => ({ id: x, group: to, position: i + 1 }))]);
    } catch (e) {
      if (from === to) fail(e, "Couldn’t keep the order");
    } finally {
      setOrder((o) => {
        const n = { ...o };
        delete n[to];
        return n;
      });
    }
  };
  const { drag, cardProps, onClickCapture } = useBoardDrag({ enabled: !locked, scroller, onDrop: (id, to, index) => void drop(id, to, index) });
  const dragged = drag ? rows.find((r) => r.id === drag.id) : undefined;
  const origin = dragged ? groupOf(dragged) : null;
  const gap = drag ? (drag.over != null ? { column: drag.over, index: drag.index } : drag.over === undefined && origin !== null ? { column: origin, index: inColumn(origin).indexOf(drag.id) } : null) : null;
  return (
    <div className={cx("relative", className)}>
      {locked && <p className="mb-2 text-xs text-muted">{f?.label} follows the dates, so cards move by themselves.</p>}
      <div ref={scroller} className="flex gap-3 overflow-x-auto pb-2" onClickCapture={onClickCapture}>
        {cols.map((c) => {
          const ids = positions ? inColumn(c.id) : [];
          const others = gap && drag ? ids.filter((id) => id !== drag.id) : ids;
          const gapAt = gap && gap.column === c.id ? Math.min(gap.index, others.length) : -1;
          const gapBox = drag && gapAt >= 0 ? <div aria-hidden className="rounded-[var(--card-radius)] border-2 border-dashed border-accent bg-accent-tint" style={{ height: drag.h }} /> : null;
          return (
            <div key={c.id} data-board-column={c.id} className="flex max-h-[80vh] w-64 shrink-0 flex-col rounded-[var(--card-radius)] border border-line bg-ground p-1.5">
              <div className="flex items-center gap-2 px-2 py-1.5">
                <span className="h-1.5 w-1.5 shrink-0 rounded-[2px]" style={{ background: c.color ?? "var(--color-muted)" }} />
                <span className="truncate text-[13px] font-semibold">{c.label}</span>
                <span className="ml-auto text-xs tabular-nums text-faint">{positions ? ids.length : ""}</span>
              </div>
              <div data-board-list className="flex min-h-12 flex-col gap-2 overflow-y-auto p-0.5">
                {ids.map((id) => {
                  const r = rows.find((x) => x.id === id)!;
                  const held = !!drag && drag.id === id;
                  return (
                    <React.Fragment key={id}>
                      {!held && others.indexOf(id) === gapAt && gapBox}
                      <div
                        {...cardProps(id)}
                        className={cx(!locked && "cursor-grab select-none [-webkit-touch-callout:none] active:cursor-grabbing", held && (gap ? "hidden" : "opacity-30"))}
                        onClick={() => (onCardClick ? onCardClick(r) : openRecord(table, r.id))}
                      >
                        {renderCard(r)}
                      </div>
                    </React.Fragment>
                  );
                })}
                {gapAt >= 0 && gapAt >= others.length && gapBox}
              </div>
            </div>
          );
        })}
      </div>
      {dragged && drag && (
        <div className="pointer-events-none fixed z-50 rotate-1 opacity-95 shadow-[0_1px_2px_rgb(20_20_18/0.06),0_12px_40px_-8px_rgb(20_20_18/0.22)]" style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.w }}>
          {renderCard(dragged)}
        </div>
      )}
      {error && <p className="mt-2 rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}

const kit = {
  useRecords, useRecord, useSchema, useProps, records, recordLabel, optionLabel, navigate, openRecord, openRecordForm, toast, plural, formatMoney, formatDate,
  useSite, sendContact, openBooking, trackEvent, SiteText, SitePhoto, useSiteText, useSitePhoto, sitePhotoSpot, useSiteItems, siteItem,
  uploadFile, useFileUrl, openFile, openLink, viewFiles, useFreeTimes, bookTime,
  Card, Button, Badge, Collapsible, Tabs, Input, Textarea, Select, DateTimeInput, RecordForm, Spinner, Empty, Icon, FileImage, FileInput, Gallery, Board,
};

// ---------- boot ----------

/** The section's words and photos can change in the editor without restarting the frame. */
const siteState: { set: ((site: SiteData) => void) | null } = { set: null };
const setSiteData = (site: SiteData) => siteState.set?.(site);
function SiteState({ schema, props, site: first, children }: { schema: SandboxSchema; props: Record<string, unknown>; site?: SiteData; children: React.ReactNode }) {
  const [site, setSite] = React.useState(first);
  React.useEffect(() => {
    siteState.set = first ? setSite : null;
  }, [first]);
  return <KitContext.Provider value={{ schema, props, site }}>{children}</KitContext.Provider>;
}

class Boundary extends React.Component<{ children: React.ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  componentDidCatch(e: unknown) {
    post({ type: "crash", message: e instanceof Error ? e.message : String(e) });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="m-1 rounded-[var(--card-radius)] border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-600">
        <p className="font-semibold">This part couldn’t load.</p>
        <p className="mt-1 break-words">{this.state.error}</p>
        <button type="button" className="mt-3 rounded-[var(--button-radius)] border border-line bg-card px-3 py-1.5 font-medium text-ink hover:bg-ground" onClick={() => this.setState({ error: null })}>
          Try again
        </button>
      </div>
    );
  }
}

/** Elements a browser already treats as clickable: the frame's base styles give them the hand. */
const NATIVELY_CLICKABLE = new Set(["a", "button", "input", "select", "textarea", "label", "summary", "option"]);

/**
 * Generated code sometimes puts onClick on a div, an image or a row. Those get data-clickable, so
 * the frame's base styles (INTERACTION_CSS) show the hand over them like over a button.
 */
function markClickable(type: unknown, props: Record<string, unknown> | null | undefined) {
  if (typeof type !== "string" || !props || typeof props.onClick !== "function" || NATIVELY_CLICKABLE.has(type) || "data-clickable" in props) return props;
  return { ...props, "data-clickable": "" };
}

const generatedJsx = {
  ...jsxRuntime,
  jsx: (type: React.ElementType, props: Record<string, unknown>, key?: React.Key) => jsxRuntime.jsx(type, markClickable(type, props) as never, key),
  jsxs: (type: React.ElementType, props: Record<string, unknown>, key?: React.Key) => jsxRuntime.jsxs(type, markClickable(type, props) as never, key),
};

const MODULES: Record<string, unknown> = { react: React, "react/jsx-runtime": generatedJsx, "@one/kit": kit };

/**
 * "@site/library": the website's shared parts. Each part's code runs the first time something
 * renders it (a page only gets the parts it uses), and parts may use other parts.
 */
function siteLibrary(parts: Record<string, string>): Record<string, unknown> {
  const lib: Record<string, unknown> = {};
  const loaded = new Map<string, React.ComponentType>();
  for (const name of Object.keys(parts)) {
    Object.defineProperty(lib, name, {
      enumerable: true,
      get() {
        if (!loaded.has(name)) loaded.set(name, load(parts[name], lib));
        return loaded.get(name);
      },
    });
  }
  return lib;
}

function load(compiled: string, library?: Record<string, unknown>): React.ComponentType {
  const mod = { exports: {} as Record<string, unknown> };
  const require = (name: string) => {
    if (name === "@site/library" && library) return library;
    if (!(name in MODULES)) throw new Error(`Can't import ${name}`);
    return MODULES[name];
  };
  new Function("require", "module", "exports", compiled)(require, mod, mod.exports);
  const C = mod.exports.default;
  if (typeof C !== "function") throw new Error("The component has no default export");
  return C as React.ComponentType;
}

function watchHeight() {
  let last = 0;
  // The content's own height (the document is never shorter than the frame, so it can't shrink).
  // scrollHeight includes open dropdowns positioned inside the component.
  const root = document.getElementById("root")!;
  const send = () => {
    const h = Math.ceil(Math.max(root.scrollHeight, root.getBoundingClientRect().height));
    if (h !== last) {
      last = h;
      post({ type: "resize", height: h });
    }
  };
  new ResizeObserver(send).observe(root);
  new MutationObserver(send).observe(root, { subtree: true, childList: true, attributes: true });
  send();
}

window.addEventListener("message", (e: MessageEvent<HostToFrame>) => {
  if (e.source !== window.parent) return;
  const m = e.data;
  if (m?.type === "result") {
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(m.value);
    else {
      const err = new Error(m.error);
      if (SAVES.has(p.method)) (err as Error & { [UNSAVED]?: true })[UNSAVED] = true;
      p.reject(err);
    }
  } else if (m?.type === "capture") {
    // A picture of the component for the assistant's self-check. Web fonts can't be fetched from
    // in here (no network), so the picture uses fallback fonts; layout and colours are exact.
    const root = document.getElementById("root")!;
    toJpeg(root, { quality: 0.82, backgroundColor: getComputedStyle(document.body).backgroundColor === "rgba(0, 0, 0, 0)" ? "#ffffff" : undefined, skipFonts: true, pixelRatio: 1, cacheBust: false })
      .then((dataUrl) => post({ type: "captured", id: m.id, dataUrl }))
      .catch(() => post({ type: "captured", id: m.id, dataUrl: null }));
  } else if (m?.type === "snapshot") {
    // The section as HTML for search engines and first paint (the host sanitizes it on the server).
    post({ type: "snapshotted", id: m.id, html: document.getElementById("root")!.innerHTML.slice(0, 600_000) });
  } else if (m?.type === "pick") {
    setPicking(!!m.on);
  } else if (m?.type === "edit") {
    setEditing(!!m.on);
  } else if (m?.type === "site") {
    if (m.site && typeof m.site === "object") setSiteData(m.site);
  } else if (m?.type === "init") {
    currentSchema = m.schema;
    const root = document.getElementById("root")!;
    try {
      const C = load(m.compiled, m.library && typeof m.library === "object" ? siteLibrary(m.library) : undefined);
      createRoot(root).render(
        <SiteState schema={m.schema} props={m.props} site={m.site}>
          <Boundary>
            <C />
          </Boundary>
        </SiteState>,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      root.textContent = `This part couldn’t start: ${message}`;
      post({ type: "crash", message });
    }
    if (m.autoHeight) watchHeight();
    if (m.site) siteLinks(!!m.fullPage);
    else appLinks();
  }
});
void useCallback;
post({ type: "ready" });
