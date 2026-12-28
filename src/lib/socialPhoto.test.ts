import { describe, expect, it } from "vitest";
import { socialPhotoBox } from "./socialPhoto";

describe("socialPhotoBox", () => {
  it("leaves a photo that fits alone (only shrinks it)", () => {
    expect(socialPhotoBox(1080, 1080)).toEqual({ width: 1080, height: 1080, x: 0, y: 0, drawW: 1080, drawH: 1080 });
    expect(socialPhotoBox(4000, 3000)).toMatchObject({ width: 1440, height: 1080, x: 0, y: 0 });
  });
  it("pads a tall phone photo to 4:5", () => {
    const b = socialPhotoBox(1080, 1920);
    expect(b.drawH).toBe(1440);
    expect(b.width / b.height).toBeGreaterThanOrEqual(0.8);
    expect(b.x).toBeGreaterThan(0);
  });
  it("pads a panorama to 1.91:1", () => {
    const b = socialPhotoBox(3000, 1000);
    expect(b.width / b.height).toBeLessThanOrEqual(1.91);
    expect(b.y).toBeGreaterThan(0);
  });
});
