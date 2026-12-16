"use client";

import { useEffect, useState } from "react";
import { SiteFrame } from "./SiteFrame";
import type { SiteData } from "@/sandbox/protocol";
import type { SiteStyle, Theme } from "@/schema/blueprint";

export type StaleSection = {
  sectionId: string;
  key: string;
  componentId: string;
  title: string;
  compiled: string;
  css?: string;
  library?: Record<string, string>;
  props: Record<string, unknown>;
  fonts?: string[];
  site: SiteData;
};

/** How long one section gets to render and be saved before the next one starts. */
const PER_SECTION_MS = 15_000;

/**
 * Brings the saved search copies of website sections up to date (a library part or the style
 * changed, so every page that shows it has an old copy). One hidden frame at a time, off screen,
 * while the owner has Website open; nothing loads for visitors.
 */
export function SnapshotRefresher({ sections, theme, style, photos, save }: {
  sections: StaleSection[];
  theme?: Theme;
  style?: SiteStyle;
  photos: Record<string, string>;
  save: (sectionId: string, key: string, html: string) => Promise<{ ok: boolean }>;
}) {
  const [index, setIndex] = useState(0);
  const [saved, setSaved] = useState(0);
  const current = sections[index];
  // A section that never renders (or never answers) doesn't hold up the rest.
  useEffect(() => {
    if (index >= sections.length) return;
    const t = setTimeout(() => setIndex((i) => (i === index ? i + 1 : i)), PER_SECTION_MS);
    return () => clearTimeout(t);
  }, [index, sections.length]);
  if (!sections.length) return null;
  const done = index >= sections.length;
  return (
    <>
      <p className="mb-3 text-[13px] text-muted" role="status" aria-live="polite">
        {done
          ? saved === sections.length
            ? "Search engines have the latest version of every page."
            : `Updated ${saved} of ${sections.length} sections for search engines. The rest update when you open their page.`
          : `Updating what search engines see: ${index + 1} of ${sections.length} changed sections…`}
      </p>
      {current && (
        <div aria-hidden className="pointer-events-none fixed top-0 -left-[10000px] w-[1280px] opacity-0" inert>
          <SiteFrame
            key={current.sectionId}
            componentId={current.componentId}
            title={current.title}
            compiled={current.compiled}
            css={current.css}
            library={current.library}
            props={current.props}
            site={current.site}
            theme={theme}
            style={style}
            fonts={current.fonts}
            bookHref={null}
            contact={null}
            preview
            photos={photos}
            capture={(html) => {
              const at = index;
              void save(current.sectionId, current.key, html)
                .then((r) => r.ok && setSaved((n) => n + 1))
                .catch(() => {})
                .finally(() => setIndex((i) => (i === at ? i + 1 : i)));
            }}
          />
        </div>
      )}
    </>
  );
}
