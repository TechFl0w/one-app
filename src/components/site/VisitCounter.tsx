"use client";

import { useEffect } from "react";

/** Counts one visit per page per browser session, once the page shows (crawlers and link previews don't run it). */
export function VisitCounter({ pageId, count }: { pageId: string; count: (pageId: string) => Promise<void> }) {
  useEffect(() => {
    const key = `one-visit:${pageId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // Private mode without storage: count anyway.
    }
    void count(pageId).catch(() => {});
  }, [pageId, count]);
  return null;
}
