"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Theme } from "@/schema/blueprint";
import { themeFontsHref, themeVars } from "@/theme/theme";

const noop = () => () => {};
const EMPTY = "<!doctype html><html><head><meta charset=\"utf-8\"></head><body></body></html>";

/**
 * A website shown inside the app as visitors will see it: drawn in its own frame, so it gets the
 * business's colours and fonts, never the app's own (or dark mode), and its own width, so the phone
 * view lays out like a phone. Links and forms don't go anywhere. The frame is `width` wide and
 * scaled down to fit the space it's given.
 */
export function SitePreviewFrame({ theme, width, height, label, children, className = "", still = false }: { theme: Theme | undefined; width: number; height: number; label: string; children: React.ReactNode; className?: string; /** A thumbnail: no scrolling inside it. */ still?: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [scale, setScale] = useState(1);
  // Drawn after the page loads, so the frame's load is never missed.
  const mounted = useSyncExternalStore(noop, () => true, () => false);

  // Fit the frame to the space it has.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / width));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);

  // Once the empty frame has loaded: the app's stylesheets and font classes, and no navigating away.
  const ready = () => {
    const doc = frame.current?.contentDocument;
    if (!doc || doc.body.dataset.ready) return;
    doc.body.dataset.ready = "1";
    for (const n of document.head.querySelectorAll('link[rel="stylesheet"], style')) doc.head.appendChild(n.cloneNode(true));
    doc.documentElement.className = document.documentElement.className.replace(/\bdark\b/g, "").trim();
    doc.documentElement.style.colorScheme = "light";
    if (still) {
      doc.documentElement.style.overflow = "hidden";
      // A still: the website's motion is off, so every part shows at once.
      doc.documentElement.dataset.still = "1";
    }
    doc.body.className = document.body.className;
    doc.addEventListener("click", (e) => {
      if ((e.target as Element | null)?.closest?.("a, button[type=submit]")) e.preventDefault();
    }, true);
    doc.addEventListener("submit", (e) => e.preventDefault(), true);
    setBody(doc.body);
  };

  // The business's look on the frame's page.
  useEffect(() => {
    const doc = body?.ownerDocument;
    if (!doc) return;
    const root = doc.documentElement;
    const vars = themeVars(theme);
    for (const p of [...root.style]) if (p.startsWith("--")) root.style.removeProperty(p);
    // Always light, whatever the app is in; the frame has no Tailor Waves cloth on its buttons.
    root.style.setProperty("--on-accent", "#ffffff");
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    const href = themeFontsHref(theme);
    let link = doc.getElementById("site-fonts") as HTMLLinkElement | null;
    if (href) {
      if (!link) {
        link = doc.createElement("link");
        link.id = "site-fonts";
        link.rel = "stylesheet";
        doc.head.appendChild(link);
      }
      if (link.href !== href) link.href = href;
    } else link?.remove();
  }, [body, theme]);

  return (
    <div ref={box} className={`relative overflow-hidden ${className}`} style={{ height: height * scale }}>
      {mounted && <iframe
        ref={frame}
        title={label}
        srcDoc={EMPTY}
        onLoad={ready}
        className="absolute left-0 top-0 origin-top-left border-0 bg-white"
        style={{ width, height, transform: `scale(${scale})` }}
        tabIndex={-1}
      />}
      {body && createPortal(children, body)}
    </div>
  );
}
