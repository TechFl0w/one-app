import type { Blueprint, Component, SitePage, SiteSection, SiteStyle } from "@/schema/blueprint";

/**
 * The website's component library (docs/generated-code.md › Website library). A library part is a
 * website component marked with `library`; other website components import it by name from
 * "@site/library". Pages keep pointing at their own component, and the parts it imports travel
 * with it, so changing a part changes every page that shows it on the next visit.
 */

/** Every library part, in the order they were added. */
export function libraryParts(bp: Blueprint): (Component & { library: NonNullable<Component["library"]> })[] {
  return (bp.components ?? []).filter((c): c is Component & { library: NonNullable<Component["library"]> } => !!c.library);
}

/** What the compiler needs to type-check an import from "@site/library" (a part never sees itself). */
export function libraryEntries(bp: Blueprint, except?: string): { name: string; description?: string }[] {
  return libraryParts(bp)
    .filter((c) => c.id !== except)
    .map((c) => ({ name: c.library.name, ...(c.library.description ? { description: c.library.description } : {}) }));
}

/** The parts a component needs to run: the ones it imports, the ones those import, and so on. */
export function partsFor(bp: Blueprint, component: Pick<Component, "uses"> | undefined): Component[] {
  if (!component?.uses?.length) return [];
  const byName = new Map(libraryParts(bp).map((c) => [c.library.name, c]));
  const out = new Map<string, Component>();
  const queue = [...component.uses];
  while (queue.length) {
    const name = queue.shift()!;
    const part = byName.get(name);
    if (!part || out.has(name)) continue;
    out.set(name, part);
    queue.push(...(part.uses ?? []));
  }
  return [...out.values()];
}

/** A page of the website: the home page (`page` undefined) or a landing page. */
export type SitePlace = { page?: Pick<SitePage, "id" | "title" | "slug">; sections: SiteSection[] };

export function sitePlaces(bp: Blueprint): SitePlace[] {
  if (!bp.site) return [];
  return [{ sections: bp.site.sections }, ...(bp.site.pages ?? []).map((p) => ({ page: { id: p.id, title: p.title, slug: p.slug }, sections: p.sections }))];
}

/**
 * Where each library part shows: the pages (home first) and how many of their sections use it,
 * directly or through another part. Keyed by part name.
 */
export function partUsage(bp: Blueprint): Record<string, { page?: SitePlace["page"]; sections: number }[]> {
  const components = new Map((bp.components ?? []).map((c) => [c.id, c]));
  const out: Record<string, { page?: SitePlace["page"]; sections: number }[]> = {};
  for (const part of libraryParts(bp)) out[part.library.name] = [];
  for (const place of sitePlaces(bp)) {
    const counts = new Map<string, number>();
    for (const s of place.sections) {
      if (s.type !== "custom") continue;
      const own = components.get(s.component);
      const names = new Set(partsFor(bp, own).map((p) => p.library!.name));
      if (own?.library) names.add(own.library.name);
      for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
    }
    for (const [name, sections] of counts) out[name]?.push({ ...(place.page ? { page: place.page } : {}), sections });
  }
  return out;
}

/** Custom sections (any page) whose component shows this part, directly or through another part. */
export function sectionsShowingPart(bp: Blueprint, partName: string): SiteSection[] {
  const components = new Map((bp.components ?? []).map((c) => [c.id, c]));
  return sitePlaces(bp).flatMap((p) => p.sections).filter((s) => {
    if (s.type !== "custom") return false;
    const c = components.get(s.component);
    return c?.library?.name === partName || partsFor(bp, c).some((p) => p.library?.name === partName);
  });
}

const BUTTON_RADIUS: Record<NonNullable<SiteStyle["buttons"]>, (radius: number) => string> = {
  square: () => "0px",
  rounded: (r) => `${Math.min(Math.max(r, 4), 12)}px`,
  pill: () => "9999px",
};

/**
 * The website style as CSS variables (--site-*), which the Tailwind classes bg-site-brand,
 * font-site-heading, rounded-site-button… read. Unset values fall back to the business theme there.
 */
export function siteStyleVars(style: SiteStyle | undefined): string {
  if (!style) return "";
  const c = style.colors ?? {};
  const vars: [string, string | undefined][] = [
    ["--site-brand", c.brand],
    ["--site-dark", c.dark],
    ["--site-bg", c.background],
    ["--site-soft", c.soft],
    ["--site-text", c.text],
    ["--site-highlight", c.highlight],
    ["--site-heading", style.headingFont ? `"${style.headingFont}", ui-serif, Georgia, serif` : undefined],
    ["--site-body", style.bodyFont ? `"${style.bodyFont}", ui-sans-serif, system-ui, sans-serif` : undefined],
    ["--site-radius", style.radius !== undefined ? `${style.radius}px` : undefined],
    ["--site-button-radius", style.buttons ? BUTTON_RADIUS[style.buttons](style.radius ?? 8) : undefined],
  ];
  return vars.filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${v};`).join(" ");
}

/** Google Fonts the style needs loaded. */
export function siteStyleFonts(style: SiteStyle | undefined): string[] {
  return [...new Set([style?.headingFont, style?.bodyFont].filter((f): f is string => !!f))];
}
