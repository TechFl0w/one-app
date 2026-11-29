/**
 * Branded HTML for every email a business sends, built from the plain text: their logo or name
 * at the top in their colour, paragraphs, links as buttons ("Book online: https://…" becomes a
 * "Book online" button), their sign-off and a footer with how to reach them. Email-client safe:
 * tables and inline styles only. The plain text is always sent alongside.
 */

export interface EmailStyle {
  /** Brand colour (#RRGGBB) for the header strip and buttons. */
  accent?: string;
  /** Show the logo (when the business has one) instead of the name. */
  logo?: boolean;
  /** Sign-off under every message ("— Sarah & the team"). */
  signature?: string;
  /** Address, phone and website at the bottom. */
  footer?: boolean;
}

export interface EmailBrand {
  name: string;
  logoUrl?: string | null;
  address?: string | null;
  phone?: string | null;
  website?: string | null;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const safeAccent = (c: unknown, fallback = "#17694F") => (typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c : fallback);

/** Text on the accent colour: white on dark colours, near-black on light ones. */
function onAccent(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? "#1F1B14" : "#FFFFFF";
}

const URL_RE = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/g;

function button(href: string, label: string, accent: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 16px"><tr><td style="border-radius:999px;background:${accent}"><a href="${esc(href)}" style="display:inline-block;padding:12px 22px;border-radius:999px;color:${onAccent(accent)};font-weight:700;text-decoration:none;font-size:15px">${esc(label)}</a></td></tr></table>`;
}

/** One paragraph: a "Label: link" line becomes a button; other links become plain links. */
function paragraph(block: string, accent: string): string {
  const lines = block.split("\n");
  return lines
    .map((line) => {
      const t = line.trim();
      const labelled = /^(.{2,80}?):?\s+(https?:\/\/\S+)$/.exec(t);
      if (labelled) {
        // "Need to change it? Manage your booking: link" → the question as text, the last part on the button.
        const prefix = labelled[1].replace(/[:\s]+$/, "");
        const cut = Math.max(prefix.lastIndexOf(". "), prefix.lastIndexOf("? "), prefix.lastIndexOf("! "));
        const lead = cut >= 0 ? prefix.slice(0, cut + 1) : "";
        const label = (cut >= 0 ? prefix.slice(cut + 2) : prefix).slice(0, 40) || "Open";
        return `${lead ? `<p style="margin:0">${esc(lead)}</p>` : ""}${button(labelled[2], label, accent)}`;
      }
      if (/^https?:\/\/\S+$/.test(t)) return button(t, "Open", accent);
      const linked = esc(line).replace(URL_RE, (u) => `<a href="${u}" style="color:${accent}">${u}</a>`);
      return `<p style="margin:0">${linked || "&nbsp;"}</p>`;
    })
    .join("");
}

export function renderEmailHtml(text: string, brand: EmailBrand, style: EmailStyle = {}): string {
  const accent = safeAccent(style.accent);
  const blocks = text.replace(/\r/g, "").trim().split(/\n{2,}/);
  const body = blocks.map((b) => `<div style="margin:0 0 16px">${paragraph(b, accent)}</div>`).join("");
  const head = style.logo !== false && brand.logoUrl
    ? `<img src="${esc(brand.logoUrl)}" alt="${esc(brand.name)}" height="48" style="height:48px;max-width:200px;border-radius:12px;display:block">`
    : `<span style="font-size:20px;font-weight:800;color:${onAccent(accent)}">${esc(brand.name)}</span>`;
  const headBg = style.logo !== false && brand.logoUrl ? "#FFFFFF" : accent;
  const sign = style.signature?.trim() ? `<p style="margin:16px 0 0;color:#4A463F">${esc(style.signature.trim()).replace(/\n/g, "<br>")}</p>` : "";
  const footBits = [brand.address, brand.phone, brand.website].filter((x): x is string => !!x && !!x.trim());
  const foot = style.footer !== false && footBits.length
    ? `<tr><td style="padding:18px 28px;color:#8A8273;font-size:12px;line-height:1.6;text-align:center">${esc(brand.name)}<br>${footBits.map(esc).join(" · ")}</td></tr>`
    : "";
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F7F5F0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F5F0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:20px;overflow:hidden;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1F1B14;font-size:15px;line-height:1.55">
<tr><td style="padding:20px 28px;background:${headBg};border-bottom:4px solid ${accent}">${head}</td></tr>
<tr><td style="padding:24px 28px 20px">${body}${sign}</td></tr>
${foot}
</table></td></tr></table></body></html>`;
}
