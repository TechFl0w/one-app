"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { FrameToHost, HostToFrame, SandboxSchema, SiteData } from "@/sandbox/protocol";
import type { Theme } from "@/schema/blueprint";
import { sandboxSrcdoc } from "@/components/sandbox/srcdoc";
import { registerCapture } from "@/components/sandbox/captureRegistry";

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
 */
export function SiteFrame({ componentId, title, compiled, css, props, site, theme, fonts, bookHref, contact, preview }: {
  componentId: string;
  title: string;
  compiled: string;
  css?: string;
  props: Record<string, unknown>;
  site: SiteData;
  theme?: Theme;
  fonts?: string[];
  bookHref: string | null;
  contact: ContactAction | null;
  preview?: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => null);
  const [height, setHeight] = useState<number | null>(null);
  const [crash, setCrash] = useState<string | null>(null);
  const crashRef = useRef<string | null>(null);
  const fontKey = (fonts ?? []).join("|");
  const themeKey = JSON.stringify(theme ?? null);
  const srcDoc = useMemo(() => (origin ? sandboxSrcdoc(origin, JSON.parse(themeKey) ?? undefined, css, false, { fonts: fontKey ? fontKey.split("|") : [] }) : undefined), [origin, themeKey, css, fontKey]);
  const schema: SandboxSchema = useMemo(() => ({ business: { name: site.business.name, timezone: "UTC", currency: site.currency }, tables: [] }), [site.business.name, site.currency]);
  const init = useRef<HostToFrame>({ type: "init", compiled, props, schema, autoHeight: true, site });
  useEffect(() => {
    init.current = { type: "init", compiled, props, schema, autoHeight: true, site };
  }, [compiled, props, schema, site]);

  useEffect(() => {
    const send = (m: HostToFrame) => frame.current?.contentWindow?.postMessage(m, "*");
    const onMessage = async (e: MessageEvent<FrameToHost>) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = e.data;
      if (m?.type === "ready") return send(init.current);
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
          const r = await contact({}, form);
          if (!r.ok) throw new Error(r.message ?? "Something went wrong. Please try again.");
          value = r.message ?? "Thanks — we’ll be in touch.";
        } else if (m.method === "site.link") {
          const href = text(a[0], 2000);
          if (preview) value = false; // the editor's preview stays put
          else if (href === "#book") {
            if (!bookHref) throw new Error("Online booking isn’t on.");
            window.location.assign(bookHref);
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
  }, [contact, bookHref, preview]);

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

  // A broken section disappears for visitors; the owner's preview says what went wrong.
  if (crash && !preview) return null;
  return (
    <>
      {crash && <p role="alert" className="mx-auto my-4 max-w-3xl rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-700">This section couldn’t load: {crash}</p>}
      {srcDoc && (
        <iframe
          ref={frame}
          title={title}
          // allow-forms: website forms fire submit (sendContact); the frame's CSP (form-action 'none') still blocks real submissions.
          sandbox="allow-scripts allow-forms"
          srcDoc={srcDoc}
          className="block w-full border-0"
          style={{ height: height ?? 480, display: crash ? "none" : undefined }}
        />
      )}
    </>
  );
}
