/**
 * A picture's width and height, read from the first bytes of its file (PNG, JPEG, GIF, WebP, SVG),
 * without decoding it. Null when it can't be read.
 */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const ok = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);
  const u16be = (i: number) => (b[i] << 8) | b[i + 1];
  const u16le = (i: number) => b[i] | (b[i + 1] << 8);
  const u24le = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const u32be = (i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const ascii = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b.length < 24) return null;
  // PNG: the IHDR chunk comes first.
  if (b[0] === 0x89 && ascii(1, 3) === "PNG") return ok(u32be(16), u32be(20));
  // GIF
  if (ascii(0, 3) === "GIF") return ok(u16le(6), u16le(8));
  // WebP: lossy, lossless or extended.
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP" && b.length >= 30) {
    const kind = ascii(12, 4);
    if (kind === "VP8 ") return ok(u16le(26) & 0x3fff, u16le(28) & 0x3fff);
    if (kind === "VP8L") {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return ok((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
    }
    if (kind === "VP8X") return ok(u24le(24) + 1, u24le(27) + 1);
    return null;
  }
  // JPEG: walk the markers to the frame header.
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) {
        i++;
        continue;
      }
      const len = u16be(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return ok(u16be(i + 7), u16be(i + 5));
      i += 2 + len;
    }
    return null;
  }
  // SVG: its width and height, else its viewBox.
  const head = new TextDecoder().decode(b.subarray(0, 4000));
  const svg = head.match(/<svg\b[^>]*>/i)?.[0];
  if (svg) {
    const num = (name: string) => Number(svg.match(new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, "i"))?.[1] ?? NaN);
    const w = num("width");
    const h = num("height");
    if (w > 0 && h > 0) return ok(w, h);
    const vb = svg.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
    if (vb) return ok(Number(vb[1]), Number(vb[2]));
  }
  return null;
}

/** At least this much wider than tall, a logo is a wide one (the name written out beside or under a mark). */
export const WIDE_LOGO = 1.3;

/** How a logo of this size is best shown: wide, or in a square. */
export const logoShapeFor = (s: { width: number; height: number } | null): "wide" | "square" | null => (s ? (s.width / s.height >= WIDE_LOGO ? "wide" : "square") : null);
