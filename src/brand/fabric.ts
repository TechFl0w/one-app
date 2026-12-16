/**
 * The cloth around the mark, drawn to any size: a pinked (zig-zag) seam that follows a gentle wave,
 * and the dashed stitches either side of it. Used by the welcome banner, empty states and the loader.
 */

export interface Wave {
  /** Drawing width (user units). */
  width: number;
  /** Seam height at rest. */
  base: number;
  /** How far the wave rises and falls. */
  amp: number;
  /** Waves across the width. */
  waves?: number;
  /** Where along the wave it starts (radians). */
  phase?: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
export const waveY = (w: Wave, x: number) => w.base - w.amp * Math.sin((2 * Math.PI * (w.waves ?? 1) * x) / w.width + (w.phase ?? 0));

/** The pinked edge, closed down to `bottom`: fill it with the lower cloth. */
export function pinkedPath(w: Wave, { step, tooth, bottom }: { step: number; tooth: number; bottom: number }): string {
  const pts: string[] = [];
  let up = true;
  for (let x = -step * 2; x <= w.width + step * 2; x += step, up = !up) pts.push(`${r2(x)} ${r2(waveY(w, x) + (up ? -tooth / 2 : tooth / 2))}`);
  const last = r2(w.width + step * 2);
  return `M${pts.join(" L")} L${last} ${bottom} L${r2(-step * 2)} ${bottom} Z`;
}

/** Running stitches `offset` away from the seam (negative = above it). */
export function stitchPath(w: Wave, { offset, dash, gap }: { offset: number; dash: number; gap: number }): string {
  const parts: string[] = [];
  for (let x = -dash; x < w.width + dash; x += dash + gap) {
    const seg: string[] = [];
    for (let t = 0; t <= dash + 1e-9; t += dash / 6) seg.push(`${r2(x + t)} ${r2(waveY(w, x + t) + offset)}`);
    parts.push(`M${seg.join(" L")}`);
  }
  return parts.join("");
}
