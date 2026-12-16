import { describe, expect, it } from "vitest";
import { markSvg, BRAND } from "./mark";
import { pinkedPath, stitchPath, waveY } from "./fabric";

describe("Tailor Waves mark", () => {
  it("keeps the coral and teal stitches from 40px up", () => {
    const svg = markSvg(64);
    expect(svg).toContain(`stroke="${BRAND.thread}"`);
    expect(svg).toContain(`stroke="${BRAND.teal}"`);
  });

  it("drops the stitches below 40px (the simple mark)", () => {
    expect(markSvg(32)).not.toContain("stroke=");
    expect(markSvg(16)).toContain('width="16"');
  });

  it("gives each version its own pattern ids", () => {
    expect(markSvg(64)).toContain('id="twmft"');
    expect(markSvg(32)).toContain('id="twmst"');
  });

  it("points each mark at its own cloth when two share a page", () => {
    const a = markSvg(24, "twmA");
    const b = markSvg(24, "twmB");
    expect(a).toContain('fill="url(#twmAst)"');
    expect(b).toContain('fill="url(#twmBst)"');
    expect(b).not.toContain("twmA");
  });
});

describe("fabric", () => {
  const w = { width: 100, base: 10, amp: 2 };

  it("closes the pinked seam down to the given edge", () => {
    expect(pinkedPath(w, { step: 2, tooth: 1, bottom: 20 })).toMatch(/L104 20 L-4 20 Z$/);
  });

  it("puts the stitches on the chosen side of the seam", () => {
    const first = stitchPath(w, { offset: -3, dash: 2, gap: 1 }).match(/^M(-?[\d.]+) (-?[\d.]+)/)!;
    expect(Number(first[2])).toBeCloseTo(waveY(w, Number(first[1])) - 3, 1);
  });
});
