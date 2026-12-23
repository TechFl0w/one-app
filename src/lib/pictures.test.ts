import { describe, expect, it } from "vitest";
import { decodePictureData, nameFromUrl, pictureFileName, pictureType } from "./pictures";

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 3, 8, 6, 0, 0, 0]);
const b64 = Buffer.from(png).toString("base64");

describe("pictures from outside", () => {
  it("reads the type from the bytes, never the name", () => {
    expect(pictureType(png)).toBe("image/png");
    expect(pictureType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(20).fill(0)]))).toBe("image/jpeg");
    expect(pictureType(new TextEncoder().encode("GIF89a........"))).toBe("image/gif");
    expect(pictureType(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(pictureType(new TextEncoder().encode("\0\0\0\x1cftypavif\0\0\0\0"))).toBe("image/avif");
    // SVG (can carry script), HTML and PDFs are not pictures here.
    expect(pictureType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'))).toBeNull();
    expect(pictureType(new TextEncoder().encode("<!doctype html><html>"))).toBeNull();
    expect(pictureType(new TextEncoder().encode("%PDF-1.7 ......"))).toBeNull();
  });

  it("decodes base64, URL-safe base64 and data: URLs", () => {
    for (const s of [b64, `data:image/png;base64,${b64}`, b64.replace(/\+/g, "-").replace(/\//g, "_"), `${b64.slice(0, 10)}\n${b64.slice(10)}`]) {
      const d = decodePictureData(s);
      expect("bytes" in d && pictureType(d.bytes)).toBe("image/png");
    }
    expect(decodePictureData("data:image/png,rawtext")).toEqual({ error: expect.stringMatching(/isn’t base64/) });
    expect(decodePictureData("not base64 at all!")).toEqual({ error: expect.stringMatching(/isn’t base64/) });
    expect(decodePictureData(Buffer.alloc(2000).toString("base64"), 1000)).toEqual({ error: expect.stringMatching(/send it as a link/) });
  });

  it("names files tidily with the real extension", () => {
    expect(pictureFileName("Shot 12 – bunker.png", undefined, 0, "image/jpeg")).toBe("Shot-12-bunker.jpg");
    expect(pictureFileName(undefined, "IMG_0042.JPG", 3, "image/webp")).toBe("IMG_0042.webp");
    expect(pictureFileName("../../etc/passwd", undefined, 0, "image/png")).toBe("passwd.png");
    expect(pictureFileName("", undefined, 4, "image/gif")).toBe("picture-5.gif");
    expect(nameFromUrl("https://example.com/a/My%20photo.jpg?x=1")).toBe("My photo.jpg");
    expect(nameFromUrl("not a url")).toBeUndefined();
  });
});
