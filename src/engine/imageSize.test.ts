import { describe, expect, it } from "vitest";
import { imageSize, logoShapeFor } from "./imageSize";

const bytes = (...parts: (number[] | string)[]) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)).concat(new Array(40).fill(0)));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >> 8) & 255];
const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];

describe("imageSize", () => {
  it("reads PNG, GIF, JPEG, WebP and SVG sizes", () => {
    expect(imageSize(bytes([0x89], "PNG", [13, 10, 26, 10], be32(13), "IHDR", be32(350), be32(220)))).toEqual({ width: 350, height: 220 });
    expect(imageSize(bytes("GIF89a", le16(64), le16(32)))).toEqual({ width: 64, height: 32 });
    // SOI, an APP0 of 16 bytes, then SOF0: length, precision, height, width.
    expect(imageSize(bytes([0xff, 0xd8, 0xff, 0xe0], be16(16), new Array(14).fill(0), [0xff, 0xc0], be16(17), [8], be16(300), be16(1200)))).toEqual({ width: 1200, height: 300 });
    expect(imageSize(bytes("RIFF", [0, 0, 0, 0], "WEBP", "VP8X", [10, 0, 0, 0], [0, 0, 0, 0], le24(799), le24(199)))).toEqual({ width: 800, height: 200 });
    expect(imageSize(new TextEncoder().encode(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 100"><rect/></svg>`))).toEqual({ width: 400, height: 100 });
    expect(imageSize(new TextEncoder().encode(`<svg width="120px" height="120px" xmlns="http://www.w3.org/2000/svg">                 </svg>`))).toEqual({ width: 120, height: 120 });
    expect(imageSize(bytes("not a picture at all, just words"))).toBeNull();
  });

  it("calls a logo wide from about 4:3", () => {
    expect(logoShapeFor({ width: 350, height: 220 })).toBe("wide");
    expect(logoShapeFor({ width: 120, height: 100 })).toBe("square");
    expect(logoShapeFor(null)).toBeNull();
  });
});
