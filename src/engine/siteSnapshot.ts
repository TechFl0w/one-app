import type { SiteSection, SiteStyle } from "@/schema/blueprint";
import type { SiteCode } from "./site";

/**
 * Static snapshots of a website's custom sections (docs/generated-code.md › Websites in any look).
 * The owner's sandboxed preview renders the section and hands over its HTML; it is untrusted and
 * sanitized on the server (siteSanitize.ts). Photos travel as "/__photo/<path>" and get fresh signed links when served.
 */

const PHOTO = "/__photo/";

/** In the preview: signed photo links → "/__photo/<path>" (signed links expire within the hour). */
export function tokenizePhotos(html: string, photos: Record<string, string>): string {
  let out = html;
  for (const [path, url] of Object.entries(photos)) {
    const token = PHOTO + encodeURIComponent(path);
    out = out.split(url).join(token).split(url.replace(/&/g, "&amp;")).join(token);
  }
  return out;
}

/** When served: "/__photo/<path>" → today's signed link (photos the page didn't sign are dropped). */
export function resolvePhotos(html: string, photos: Record<string, string>): string {
  return html.replace(/\/__photo\/([^"'\s)]+)/g, (_, p: string) => {
    let path = "";
    try {
      path = decodeURIComponent(p);
    } catch {
      return "";
    }
    return (photos[path] ?? "").replace(/&/g, "&amp;");
  });
}

/**
 * Everything a section's snapshot depends on; a snapshot saved for another version isn't served.
 * That includes the library parts it shows and the website style, so changing a part or the style
 * marks exactly the sections it changes. (Sections without either keep their old keys.)
 */
export function snapshotInput(section: Extract<SiteSection, { type: "custom" }>, code: Pick<SiteCode[string], "compiled" | "css" | "library"> | undefined, style?: SiteStyle): string {
  const base = [code?.compiled ?? "", code?.css ?? "", section.component, section.props ?? null, section.images ?? null, section.fonts ?? null];
  const library = code?.library ? Object.entries(code.library).sort(([a], [b]) => a.localeCompare(b)) : null;
  return JSON.stringify(library || style ? [...base, library, style ?? null] : base);
}
