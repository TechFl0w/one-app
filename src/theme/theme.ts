import type { Theme } from "@/schema/blueprint";

/** The font the app ships with (no Google Fonts request needed). */
export const BUILT_IN_FONT = "Inter";

/** CSS variables for a business theme (the defaults live in globals.css). */
export function themeVars(theme: Theme | undefined): Record<string, string> {
  if (!theme) return {};
  const c = theme.colors ?? {};
  const v: Record<string, string> = {};
  const map: [keyof NonNullable<Theme["colors"]>, string][] = [
    ["ground", "--ground"], ["card", "--card"], ["ink", "--ink"], ["muted", "--muted"], ["line", "--line"],
    ["accent", "--accent"], ["accentHover", "--accent-hover"], ["accentTint", "--accent-tint"],
  ];
  for (const [k, css] of map) if (c[k]) v[css] = c[k]!;
  if (theme.font) v["--font-body"] = `"${theme.font}", ui-sans-serif, system-ui, sans-serif`;
  if (theme.headingFont) v["--font-heading"] = `"${theme.headingFont}", ui-serif, Georgia, serif`;
  if (theme.radius !== undefined) v["--card-radius"] = `${theme.radius}px`;
  if (theme.squareButtons) v["--button-radius"] = `${Math.min(theme.radius ?? 6, 12)}px`;
  return v;
}

/**
 * Dark mode keeps the dark palette and only carries the business's accent over, lifted so it reads
 * on a dark ground (a forest green becomes a lighter green; text on it turns dark).
 */
export function darkThemeVars(theme: Theme | undefined): Record<string, string> {
  const a = theme?.colors?.accent;
  if (!a) return {};
  return {
    "--accent": `color-mix(in srgb, ${a} 62%, #ffffff)`,
    "--accent-hover": `color-mix(in srgb, ${a} 50%, #ffffff)`,
    "--accent-tint": `color-mix(in srgb, ${a} 24%, var(--card))`,
    "--on-accent": "#0b0d0c",
  };
}

/** Colour variables a business's theme sets only for light mode (dark keeps its own palette). */
const LIGHT_ONLY = new Set(["--ground", "--card", "--ink", "--muted", "--line", "--accent", "--accent-hover", "--accent-tint"]);

/** Light and dark style rules for a theme ("" when it changes nothing). */
export function themeCss(theme: Theme | undefined): string {
  const all = Object.entries(themeVars(theme));
  const shared = Object.fromEntries(all.filter(([k]) => !LIGHT_ONLY.has(k)));
  const light = Object.fromEntries(all.filter(([k]) => LIGHT_ONLY.has(k)));
  const dark = darkThemeVars(theme);
  return [
    [":root", shared],
    [":root:not(.dark)", light],
    [":root.dark", dark],
  ]
    .filter(([, v]) => Object.keys(v as object).length)
    .map(([sel, v]) => `${sel}{${cssDeclarations(v as Record<string, string>)}}`)
    .join("\n");
}

/** Google Fonts stylesheet for the theme's fonts (null when it uses the built-in font). */
export function themeFontsHref(theme: Theme | undefined): string | null {
  const fonts = [...new Set([theme?.font, theme?.headingFont].filter((f) => !!f && f !== BUILT_IN_FONT) as string[])];
  if (!fonts.length) return null;
  return `https://fonts.googleapis.com/css2?${fonts.map((f) => `family=${f.replace(/ /g, "+")}:wght@400;500;600;700`).join("&")}&display=swap`;
}

export const cssDeclarations = (vars: Record<string, string>) => Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";");
