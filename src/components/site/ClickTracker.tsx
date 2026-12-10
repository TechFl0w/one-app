"use client";

import { useEffect } from "react";
import { reportLink, startClickReporting } from "./clickReporter";

/**
 * Website and landing pages: counts clicks on links in the page's own sections (booking, call,
 * email, directions, other sites, in-page jumps). Clicks inside generated sections are reported by
 * their frame, so nothing is counted twice.
 */
export function ClickTracker({ slug, pageId }: { slug: string; pageId: string }) {
  useEffect(() => {
    const stop = startClickReporting(slug, pageId);
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a) return;
      const text = (a as HTMLElement).innerText || a.getAttribute("aria-label") || a.getAttribute("title") || "";
      reportLink(a.getAttribute("href") ?? "", text);
    };
    document.addEventListener("click", onClick, true);
    return () => {
      stop();
      document.removeEventListener("click", onClick, true);
    };
  }, [slug, pageId]);
  return null;
}
