/**
 * The document loaded into a component frame. The frame is sandboxed without allow-same-origin
 * (opaque origin), and this CSP stops it from talking to the network: scripts only from our
 * /sandbox/ files, connect-src 'none'. Images only from our origin, data/blob URLs and the
 * platforms' own thumbnail hosts (MEDIA_IMAGE_HOSTS); websites may show any https photo.
 */
import type { SiteStyle, Theme } from "@/schema/blueprint";
import { BUILT_IN_FONT, darkThemeVars, themeFontsHref } from "@/theme/theme";
import { siteStyleFonts, siteStyleVars } from "@/engine/siteLibrary";
import { clickFeedbackCss } from "@/lib/clickFeedbackCss";

const LIGHT = { ground: "#fafaf8", card: "#ffffff", line: "#e7e5df", ink: "#18191a", muted: "#6a6862", faint: "#9b9890", accent: "#0e4f63", accentHover: "#0a3d4d", accentTint: "#e3eff2", onAccent: "#ffffff" };
const DARK = { ground: "#111312", card: "#171a18", line: "#282c29", ink: "#e9eae6", muted: "#9a9e98", faint: "#6d716b", accent: "#5bb8cc", accentHover: "#7cc8d8", accentTint: "#12323c", onAccent: "#07161b" };

/**
 * Public video/social thumbnail hosts app screens may show pictures from (a post's thumbnail). Fixed
 * hosts of the platforms themselves: nobody but them can read what an image request carries.
 */
export const MEDIA_IMAGE_HOSTS = [
  "https://i.ytimg.com", "https://img.youtube.com", "https://yt3.ggpht.com", "https://yt3.googleusercontent.com",
  "https://*.cdninstagram.com", "https://*.fbcdn.net",
  "https://*.tiktokcdn.com", "https://*.tiktokcdn-us.com", "https://*.tiktokcdn-eu.com",
  "https://i.vimeocdn.com",
];

/** Changes with every build of the sandbox scripts (see next.config.ts), so they can be cached forever. */
const V = process.env.NEXT_PUBLIC_SANDBOX_VERSION ?? "dev";

/** `css`: the screen's precompiled styles; without it the frame compiles Tailwind in the browser (older screens). */
/** `site`: a public website section — it may show photos from https addresses and load its own Google Fonts. */
/** `site.style`: the website's shared colours, fonts and shapes (--site-* variables). */
export function sandboxSrcdoc(appOrigin: string, theme?: Theme, css?: string, dark = false, site?: { fonts?: string[]; style?: SiteStyle }): string {
  const fonts = themeFontsHref({ font: theme?.font, headingFont: theme?.headingFont }) ?? "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap";
  const csp = [
    "default-src 'none'",
    // 'unsafe-eval' runs the compiled component (new Function); no inline scripts.
    `script-src ${appOrigin}/sandbox/ 'unsafe-eval'`,
    `style-src 'unsafe-inline' ${appOrigin}/sandbox/ https://fonts.googleapis.com`,
    "font-src https://fonts.gstatic.com",
    // Website photos are signed storage links; nothing private is in a website frame to leak.
    `img-src ${appOrigin} data: blob: ${site ? "https:" : MEDIA_IMAGE_HOSTS.join(" ")}`,
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
  // Older screens without precompiled styles: Tailwind compiles in the browser, same tokens.
  const legacyStyles = `<style type="text/tailwindcss">
@theme {
  --color-ground: var(--one-ground); --color-card: var(--one-card); --color-line: var(--one-line); --color-ink: var(--one-ink); --color-muted: var(--one-muted);
  --color-accent: var(--one-accent); --color-accent-hover: var(--one-accent-hover); --color-accent-tint: var(--one-accent-tint);
  --color-on-accent: var(--one-on-accent); --color-faint: var(--one-faint);
  --radius-lg: 6px; --radius-xl: 8px; --radius-2xl: 8px; --radius-3xl: 12px;
  --font-sans: var(--one-font); --font-serif: var(--one-heading);
  --shadow-soft: 0 1px 2px rgb(20 20 18 / 0.04);
}
</style>
<script src="${appOrigin}/sandbox/tailwind.js?v=${V}"></script>`;
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="${fonts}">
${[...new Set([...siteStyleFonts(site?.style), ...(site?.fonts ?? [])])].filter((f) => /^[A-Za-z0-9 ]{2,40}$/.test(f)).map((f) => `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${f.replace(/ /g, "+")}:wght@400;500;600;700&display=swap">`).join("\n")}
${css === undefined ? legacyStyles : `<link rel="stylesheet" href="${appOrigin}/sandbox/kit.css?v=${V}">\n<style>${css}</style>`}
<style>
${baseCss(theme, dark, ":root", "html, body", site?.style)}
html { color-scheme: ${dark ? "dark" : "light"}; }
</style>
</head><body><div id="root"></div><script src="${appOrigin}/sandbox/runtime.js?v=${V}"></script></body></html>`;
}

/**
 * How clickable things behave in every generated screen and website section, whatever its own code
 * says: a hand over anything that can be clicked, a "no" sign when it's switched off, and a ring
 * when it's reached by keyboard. Tailwind v4's reset gives buttons the plain arrow, and the app's
 * own styles never reach inside the frame, so this is the frame's version of them. It sits in the
 * base layer (under Tailwind's utilities) so a screen's own classes (cursor-grab, focus styles)
 * still win. [data-clickable] is set by the runtime on any other element that has an onClick.
 */
export const INTERACTION_CSS = `@layer base {
:where(button, [role=button], [role=tab], [role=menuitem], [role=option], [role=link], [role=checkbox], [role=switch], a[href], summary, select, label:has(input), input[type=checkbox], input[type=radio], input[type=file], input[type=range], input[type=color], [data-clickable]) { cursor: pointer; }
:where(button:disabled, [aria-disabled=true], select:disabled, input:disabled, label:has(input:disabled)) { cursor: not-allowed; }
:where(button, [role=button], [role=tab], [role=link], a[href], summary, [data-clickable]):focus-visible { outline: 2px solid var(--one-accent); outline-offset: 2px; }
}
${clickFeedbackCss("#b4352a")}`;

/** The frame's tokens and base text styles, for its document (:root) or a shadow root (:host). */
function baseCss(theme: Theme | undefined, dark: boolean, scope: string, body: string, style?: SiteStyle): string {
  // Dark mode keeps the dark palette and only carries the business's accent over (lifted to read on dark).
  const d = dark ? darkThemeVars(theme) : {};
  const base = dark ? DARK : LIGHT;
  const c = dark
    ? { ...base, ...(d["--accent"] ? { accent: d["--accent"], accentHover: d["--accent-hover"], accentTint: d["--accent-tint"], onAccent: d["--on-accent"] } : {}) }
    : { ...base, ...theme?.colors };
  const font = theme?.font ?? BUILT_IN_FONT;
  const heading = theme?.headingFont ?? font;
  return `${scope} {
  --one-ground: ${c.ground}; --one-card: ${c.card}; --one-line: ${c.line}; --one-ink: ${c.ink}; --one-muted: ${c.muted}; --one-faint: ${base.faint};
  --one-accent: ${c.accent}; --one-accent-hover: ${c.accentHover}; --one-accent-tint: ${c.accentTint}; --one-on-accent: ${c.onAccent};
  --one-font: "${font}", ui-sans-serif, system-ui, sans-serif; --one-heading: "${heading}", ui-serif, Georgia, serif;
  --card-radius: ${theme?.radius ?? 8}px; --button-radius: ${theme?.squareButtons ? Math.min(theme.radius ?? 6, 12) : 6}px;${style ? `\n  ${siteStyleVars(style)}` : ""}
}
h1, h2, h3 { font-family: "${heading}", ui-sans-serif, system-ui, sans-serif; }
${INTERACTION_CSS}
${body} { display: block; margin: 0; background: transparent; color: var(--one-ink); font-family: var(--one-font); -webkit-font-smoothing: antialiased; }`;
}

/**
 * A website section's saved snapshot as real HTML on the public page: a declarative shadow root
 * (styles can't leak either way) with the section's own CSS. `html` is already sanitized on the
 * server (sanitizeSnapshot). Search engines read it; visitors see it until the live section loads.
 */
export function snapshotMarkup(html: string, theme: Theme | undefined, css: string | undefined, style?: SiteStyle): string {
  return `<template shadowrootmode="open"><link rel="stylesheet" href="/sandbox/kit.css?v=${V}"><style>${(css ?? "").replace(/</g, "\\3c ")}</style><style>${baseCss(theme, false, ":host", ":host", style).replace(/</g, "\\3c ")}</style><div id="root">${html}</div></template>`;
}
