import type { SiteStyle, Theme } from "@/schema/blueprint";

/** The font the app ships with (no Google Fonts request needed). */
export const BUILT_IN_FONT = "Inter";

const HEX = /^#[0-9a-fA-F]{6}$/;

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
  // Text on the accent (buttons, coloured bands) follows the accent: light on dark, dark on light.
  if (c.accent && HEX.test(c.accent)) v["--on-accent"] = onColor(c.accent);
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
const LIGHT_ONLY = new Set(["--ground", "--card", "--ink", "--muted", "--line", "--accent", "--accent-hover", "--accent-tint", "--on-accent"]);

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


/** Relative luminance of a #RRGGBB colour (WCAG). */
export function luminance(hex: string): number {
  const ch = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(0) + 0.7152 * ch(1) + 0.0722 * ch(2);
}

/** WCAG contrast ratio between two #RRGGBB colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** The text colour for a background: white on dark colours, near-black on light ones. */
export function onColor(bg: string): string {
  if (!HEX.test(bg)) return "#FFFFFF";
  return contrast("#FFFFFF", bg) >= contrast("#141414", bg) ? "#FFFFFF" : "#141414";
}

/**
 * A text colour that reads on `bg`: the colour itself when it already does (contrast `min`),
 * otherwise nudged toward black or white (whichever the background needs) until it does.
 */
export function readableOn(fg: string, bg: string, min = 4.5): string {
  if (!HEX.test(fg) || !HEX.test(bg)) return fg;
  let c = fg.toUpperCase();
  const toward = onColor(bg) === "#FFFFFF" ? "#FFFFFF" : "#000000";
  for (let i = 0; i < 24 && contrast(c, bg) < min; i++) c = mixHex(c, toward, 0.1);
  return c;
}

const STYLE_BUTTON_RADIUS: Record<NonNullable<SiteStyle["buttons"]>, (radius: number) => string> = {
  square: () => "0px",
  rounded: (r) => `${Math.min(Math.max(r, 4), 12)}px`,
  pill: () => "9999px",
};

/**
 * The website's CSS variables: the business theme with the site's own style (Website › Style) on
 * top, so a colour, font or shape saved there shows on the built-in parts too. Text colours are
 * kept readable: body text on the background, and text on the brand colour, whatever was picked.
 */
export function siteThemeVars(theme: Theme | undefined, style: SiteStyle | undefined): Record<string, string> {
  const v = themeVars(theme);
  const c = style?.colors ?? {};
  const has = (h: string | undefined): h is string => !!h && HEX.test(h);
  if (has(c.background)) {
    v["--ground"] = c.background;
    v["--card"] = luminance(c.background) < 0.2 ? mixHex(c.background, "#FFFFFF", 0.06) : mixHex(c.background, "#FFFFFF", 0.6);
  }
  const ground = v["--ground"] && HEX.test(v["--ground"]) ? v["--ground"] : null;
  const wantInk = has(c.text) ? c.text : has(c.dark) ? c.dark : null;
  if (wantInk) v["--ink"] = ground ? readableOn(wantInk, ground) : wantInk;
  else if (ground && has(c.background)) v["--ink"] = onColor(ground);
  if (ground && v["--ink"] && (has(c.background) || wantInk)) {
    v["--muted"] = readableOn(mixHex(v["--ink"], ground, 0.35), ground, 4.5);
    v["--line"] = mixHex(v["--ink"], ground, 0.85);
  }
  if (has(c.brand)) {
    v["--accent"] = c.brand.toUpperCase();
    v["--accent-hover"] = mixHex(c.brand, "#000000", 0.18);
    v["--accent-tint"] = mixHex(c.brand, ground ?? "#FFFFFF", 0.88);
  }
  if (has(c.soft)) v["--accent-tint"] = c.soft.toUpperCase();
  if (has(c.highlight)) v["--accent-hover"] = c.highlight.toUpperCase();
  if (v["--accent"] && HEX.test(v["--accent"])) v["--on-accent"] = onColor(v["--accent"]);
  if (style?.bodyFont) v["--font-body"] = `"${style.bodyFont}", ui-sans-serif, system-ui, sans-serif`;
  if (style?.headingFont) v["--font-heading"] = `"${style.headingFont}", ui-serif, Georgia, serif`;
  if (style?.radius !== undefined) v["--card-radius"] = `${style.radius}px`;
  if (style?.buttons) v["--button-radius"] = STYLE_BUTTON_RADIUS[style.buttons](style.radius ?? theme?.radius ?? 8);
  return v;
}

/** Whether the style's text colour had to be changed to read on the site's background. */
export function styleTextAdjusted(theme: Theme | undefined, style: SiteStyle | undefined): boolean {
  const want = style?.colors?.text ?? style?.colors?.dark;
  const shown = siteThemeVars(theme, style)["--ink"];
  return !!want && !!shown && want.toUpperCase() !== shown.toUpperCase();
}
