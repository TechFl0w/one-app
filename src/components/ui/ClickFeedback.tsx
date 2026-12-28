"use client";

import { useEffect, useSyncExternalStore } from "react";
import { actionRejected, createClickFeedback, type FbElement, type Outcome } from "@/lib/clickFeedback";

// ---------- toasts (anyone can call `toast`) ----------

type Toast = { id: number; text: string; tone: "ok" | "bad" };
let toasts: Toast[] = [];
let nextToast = 1;
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());

/** A short note at the bottom of the screen ("Copied", "Saved", "That didn't go through"). */
export function toast(text: string, tone: "ok" | "bad" = "ok") {
  const id = nextToast++;
  // One at a time per text: pressing Copy three times shows one "Copied".
  toasts = [...toasts.filter((t) => t.text !== text), { id, text, tone }].slice(-3);
  emit();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emit();
  }, tone === "bad" ? 5000 : 1800);
}

// ---------- the app-wide click feedback ----------

let installed = false;
let setBar: (on: boolean) => void = () => {};

function headerOf(init: RequestInit | undefined, input: RequestInfo | URL, name: string): string | null {
  const h = init?.headers ?? (input instanceof Request ? input.headers : undefined);
  if (!h) return null;
  if (h instanceof Headers) return h.get(name);
  if (Array.isArray(h)) return h.find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? null;
  const rec = h as Record<string, string>;
  const k = Object.keys(rec).find((x) => x.toLowerCase() === name.toLowerCase());
  return k ? rec[k] : null;
}

function install() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const fb = createClickFeedback({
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
    toast,
    navBar: (on) => setBar(on),
  });

  const asEl = (t: EventTarget | null) => (t instanceof Element ? (t as unknown as FbElement) : null);
  document.addEventListener("click", (e) => fb.arm(asEl(e.target)), true);
  document.addEventListener("submit", (e) => fb.arm(asEl((e as SubmitEvent).submitter ?? e.target)), true);
  // A full page load (a plain link, a form posted to an address, location.href = …): show it's on its way.
  window.addEventListener("beforeunload", () => fb.leaving());
  window.addEventListener("pageshow", () => setBar(false));

  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (!fb.isArmed()) return original(input, init);
    const isAction = headerOf(init, input, "Next-Action") !== null;
    return fb.track(original(input, init), async (res: Response): Promise<Outcome> => {
      if (res.status >= 500) return "failed";
      if (res.status >= 400) return "rejected";
      if (isAction && (res.headers.get("content-type") ?? "").includes("text/x-component")) {
        try {
          return actionRejected(await res.clone().text()) ? "rejected" : "ok";
        } catch {
          return "ok";
        }
      }
      return "ok";
    });
  };

  const clip = navigator.clipboard;
  if (clip?.writeText) {
    const write = clip.writeText.bind(clip);
    try {
      clip.writeText = (text: string) => {
        const p = write(text);
        p.then(() => fb.copied(true), () => fb.copied(false));
        return p;
      };
    } catch {
      /* read-only in this browser: copies just go without the tick */
    }
  }
}

/**
 * Mounted once in the root layout. Gives every button a spinner while its work runs, a tick or a
 * red shake when it ends, "Copied" on copy buttons, a bar at the top while a link loads, and hosts
 * `toast`. Screens get this for free; see docs/design.md "Every click answers".
 */
export function ClickFeedback() {
  const list = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    () => toasts,
    () => toasts,
  );
  useEffect(() => {
    const bar = document.getElementById("fb-nav-bar");
    setBar = (on) => bar?.setAttribute("data-on", on ? "true" : "false");
    install();
  }, []);
  return (
    <>
      <div id="fb-nav-bar" data-on="false" aria-hidden />
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-[1000] flex flex-col items-center gap-2 px-4">
        {list.map((t) => (
          <p key={t.id} role="status" className="flex max-w-md items-center gap-2 rounded-md bg-ink px-3.5 py-2 text-[13px] font-medium text-ground shadow-pop">
            <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-[2px] ${t.tone === "bad" ? "bg-[var(--bad)]" : "bg-[var(--ok)]"}`} />
            {t.text}
          </p>
        ))}
      </div>
    </>
  );
}
