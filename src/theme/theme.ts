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

const hex2 = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
/** Mix two #RRGGBB colours (`t` = share of `b`). */
export function mixHex(a: string, b: string, t: number): string {
  const p = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => hex2(p(a, i) * (1 - t) + p(b, i) * t)).join("")}`.toUpperCase();
}

/** An accent with its hover and tint, so owners only pick one colour. */
export const accentSet = (accent: string) => ({ accent: accent.toUpperCase(), accentHover: mixHex(accent, "#000000", 0.18), accentTint: mixHex(accent, "#FFFFFF", 0.9) });

/** Accent choices offered in Settings › Appearance (any hex also works). */
export const ACCENT_PRESETS = [
  { label: "Twill", hex: "#0E4F63" },
  { label: "Forest", hex: "#17694F" },
  { label: "Harbour", hex: "#1D5B79" },
  { label: "Ink", hex: "#1F2328" },
  { label: "Teal", hex: "#0E7490" },
  { label: "Clay", hex: "#A4512F" },
  { label: "Ochre", hex: "#94650F" },
  { label: "Rose", hex: "#B0436A" },
  { label: "Cobalt", hex: "#2C5AA8" },
] as const;

/** The app's cloth on buttons and boxes, switched off inside a customer page shown in the app. */
const NO_CLOTH = ["--btn-cloth", "--btn-cloth-hover", "--btn-cloth-ink", "--btn-weave", "--btn-stitch", "--sand-cloth", "--sand-cloth-hover", "--sand-cloth-ink", "--sand-weave", "--sand-stitch", "--sand-line"];

/**
 * Inline style that makes one part of an app screen look like the business's own website: its
 * colours, fonts and corners, light, and without Tailor Waves' cloth buttons. Load
 * `themeFontsHref(theme)` alongside it for the fonts.
 */
export function siteScopeStyle(theme: Theme | undefined): Record<string, string> {
  const s: Record<string, string> = { "--on-accent": "#ffffff", colorScheme: "light" };
  for (const v of NO_CLOTH) s[v] = "initial";
  Object.assign(s, themeVars(theme));
  s.backgroundColor = "var(--ground)";
  s.color = "var(--ink)";
  s.fontFamily = "var(--font-body)";
  return s;
}
