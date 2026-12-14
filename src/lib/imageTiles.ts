/** One piece of a picture to draw: the part of the original (s*) and its size once drawn (w, h). */
export interface Tile {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  w: number;
  h: number;
}

const LONGEST = 1280;
const TALL_WIDTH = 1200;
const OVERLAP = 40;

/**
 * How to send a picture to the assistant. Most pictures go as one image, longest side 1280px. A
 * long page design (a full-page export is often 1440×8000) would shrink to a few hundred pixels
 * wide that way and its text would be unreadable, so it goes as a few readable pieces from top to
 * bottom instead (each about 1200px square, overlapping a little so no line is cut in two).
 */
export function imageTiles(width: number, height: number, maxTiles = 6): Tile[] {
  if (width <= 0 || height <= 0) return [];
  if (height <= width * 2 || maxTiles < 2) {
    const scale = Math.min(1, LONGEST / Math.max(width, height));
    return [{ sx: 0, sy: 0, sw: width, sh: height, w: Math.round(width * scale), h: Math.round(height * scale) }];
  }
  // Fit the width to a readable size, then use as few pieces as cover the page (narrower if
  // even the most pieces wouldn't).
  let scale = Math.min(1, TALL_WIDTH / width);
  const piece = TALL_WIDTH;
  let count = Math.ceil((height * scale - OVERLAP) / (piece - OVERLAP));
  if (count > maxTiles) {
    scale = (maxTiles * (piece - OVERLAP) + OVERLAP) / height;
    count = maxTiles;
  }
  const step = (height - piece / scale) / Math.max(1, count - 1);
  const sh = Math.min(height, piece / scale);
  return Array.from({ length: count }, (_, i) => {
    const sy = count === 1 ? 0 : Math.round(i * step);
    return { sx: 0, sy, sw: width, sh: Math.round(sh), w: Math.round(width * scale), h: Math.round(sh * scale) };
  });
}
