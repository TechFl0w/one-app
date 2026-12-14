import { describe, expect, it } from "vitest";
import { imageTiles } from "./imageTiles";

describe("sending pictures to the assistant", () => {
  it("sends an ordinary screenshot as one image, longest side 1280", () => {
    expect(imageTiles(2880, 1800)).toEqual([{ sx: 0, sy: 0, sw: 2880, sh: 1800, w: 1280, h: 800 }]);
    expect(imageTiles(800, 600)).toEqual([{ sx: 0, sy: 0, sw: 800, sh: 600, w: 800, h: 600 }]);
  });

  it("sends a long page design as readable pieces that cover it top to bottom", () => {
    // The chiropractor's landing page design: 2756 × 8000.
    const tiles = imageTiles(2756, 8000);
    expect(tiles.length).toBeGreaterThan(1);
    expect(tiles.length).toBeLessThanOrEqual(6);
    expect(tiles[0].sy).toBe(0);
    const last = tiles.at(-1)!;
    expect(last.sy + last.sh).toBeGreaterThanOrEqual(7999);
    for (const t of tiles) {
      expect(t.w).toBeGreaterThanOrEqual(1000);
      expect(Math.max(t.w, t.h)).toBeLessThanOrEqual(1200);
    }
    // Neighbouring pieces overlap, so no line of text is cut in two.
    for (let i = 1; i < tiles.length; i++) expect(tiles[i].sy).toBeLessThan(tiles[i - 1].sy + tiles[i - 1].sh);
  });

  it("narrows a very long page rather than send more pieces than allowed", () => {
    const tiles = imageTiles(1440, 40000, 6);
    expect(tiles).toHaveLength(6);
    const last = tiles.at(-1)!;
    expect(last.sy + last.sh).toBeGreaterThanOrEqual(39999);
  });

  it("falls back to one image when only one piece is allowed", () => {
    expect(imageTiles(1440, 8000, 1)).toHaveLength(1);
  });
});
