import sanitizeHtml from "sanitize-html";

/**
 * The preview's rendered HTML is untrusted: only plain markup survives (no scripts, style
 * elements, frames, event handlers or javascript: links). Server only (keeps sanitize-html out
 * of the browser bundle). See siteSnapshot.ts.
 */
export const MAX_SNAPSHOT = 400_000;
const PHOTO = "/__photo/";

const SVG = ["svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "defs", "lineargradient", "radialgradient", "stop", "title"];
const SVG_ATTRS = ["viewbox", "viewBox", "xmlns", "fill", "fill-rule", "clip-rule", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "opacity", "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height", "points", "transform", "offset", "stop-color", "stop-opacity", "gradientUnits"];

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    ...sanitizeHtml.defaults.allowedTags,
    "img", "header", "footer", "nav", "section", "main", "article", "aside", "figure", "figcaption", "h1", "h2", "h3", "h4", "h5", "h6",
    "button", "form", "input", "textarea", "label", "select", "option", "details", "summary", "picture", "video",
    ...SVG,
  ].filter((t) => !["script", "style", "iframe", "object", "embed", "template", "link", "meta", "base", "noscript"].includes(t)),
  allowedAttributes: {
    "*": ["class", "id", "style", "role", "title", "hidden", "aria-*", "data-*", "tabindex", "dir", "lang"],
    a: ["href", "target", "rel"],
    img: ["src", "alt", "width", "height", "loading", "decoding"],
    video: ["poster", "width", "height", "muted", "playsinline"],
    input: ["type", "placeholder", "value", "name", "required", "disabled", "checked", "readonly", "autocomplete"],
    textarea: ["placeholder", "rows", "name", "required", "disabled", "readonly"],
    button: ["type", "disabled"],
    label: ["for"],
    select: ["name", "disabled"],
    option: ["value", "selected"],
    details: ["open"],
    ol: ["start", "reversed"],
    td: ["colspan", "rowspan"],
    th: ["colspan", "rowspan", "scope"],
    ...Object.fromEntries(SVG.map((t) => [t, SVG_ATTRS])),
  },
  allowedSchemes: ["http", "https", "mailto", "tel", "sms"],
  allowedSchemesByTag: { img: ["https"], video: ["https"] },
  allowProtocolRelative: false,
  // Dropped together with their content: they can carry code or styles.
  nonTextTags: ["script", "style", "noscript", "template", "iframe", "object"],
  parser: { lowerCaseAttributeNames: false },
  transformTags: {
    // Links leave the site in a new tab, never with access back to it.
    a: (tag, attribs) => ({ tagName: "a", attribs: attribs.target === "_blank" ? { ...attribs, rel: "noopener noreferrer" } : attribs }),
    // Images: https or one of the business's photos (resolved when served); nothing else.
    img: (tag, attribs) => {
      const src = attribs.src ?? "";
      return { tagName: "img", attribs: src.startsWith(PHOTO) || src.startsWith("https://") ? attribs : { ...attribs, src: "" } };
    },
  },
  exclusiveFilter: (frame) => frame.tag === "img" && !frame.attribs.src,
};

/** Safe markup from the preview's rendered HTML, or null when nothing (or too much) is left. */
export function sanitizeSnapshot(html: string): string | null {
  const clean = sanitizeHtml(html.slice(0, 600_000), OPTIONS)
    // Inline styles may carry url(); only https images and the business's photos are kept.
    .replace(/url\(\s*(['"]?)(?!https:\/\/|\/__photo\/)[^)]*\)/gi, "none");
  return clean.trim() && clean.length <= MAX_SNAPSHOT ? clean : null;
}

