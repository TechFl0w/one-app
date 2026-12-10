/**
 * A business's browser-tab icon when it has neither an icon nor a logo: its first letter, white
 * on its accent colour (rounded square). Never Tailor Waves' or the framework's icon.
 */
export function letterIcon(name: string, accent?: string): string {
  const letter = [...(name.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? "•")][0].toUpperCase();
  const fill = accent && /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : "#17694F";
  const esc = letter.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${fill}"/><text x="32" y="33" text-anchor="middle" dominant-baseline="central" font-family="Inter,system-ui,sans-serif" font-size="38" font-weight="600" fill="#fff">${esc}</text></svg>`;
}

/** Where a site's icon is served (absolute on the app, so it works on every site address). */
export const siteIconUrl = (appUrl: string, slug: string, version?: number) => `${appUrl.replace(/\/$/, "")}/s/${slug}/icon${version ? `?v=${version}` : ""}`;
