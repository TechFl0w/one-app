import { describe, expect, it } from "vitest";
import { isHeicFile, jpegName, toWebImage } from "./heic";

describe("Apple photos (HEIC/HEIF)", () => {
  it("are recognised by type or by name", () => {
    expect(isHeicFile({ type: "image/heic", name: "a" })).toBe(true);
    expect(isHeicFile({ type: "image/heif", name: "a" })).toBe(true);
    expect(isHeicFile({ type: "image/heic-sequence", name: "a" })).toBe(true);
    expect(isHeicFile({ type: "", name: "IMG_0042.HEIC" })).toBe(true);
    expect(isHeicFile({ type: "", name: "photo.heif" })).toBe(true);
    expect(isHeicFile({ type: "image/jpeg", name: "photo.jpg" })).toBe(false);
    expect(isHeicFile({ type: "application/pdf", name: "heic.pdf" })).toBe(false);
  });
  it("are renamed to .jpg", () => {
    expect(jpegName("IMG_0042.HEIC")).toBe("IMG_0042.jpg");
    expect(jpegName("photo.heif")).toBe("photo.jpg");
    expect(jpegName(".heic")).toBe("photo.jpg");
  });
  it("leaves other files untouched", async () => {
    const f = new File(["x"], "a.png", { type: "image/png" });
    expect(await toWebImage(f)).toBe(f);
  });
});
