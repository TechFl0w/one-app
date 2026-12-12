import { describe, expect, it } from "vitest";
import { KEY_PRESETS, cleanHost, keyNameFor, keySettings, presetForHost } from "./keyPresets";

describe("key presets", () => {
  it("YouTube's key goes in X-Goog-Api-Key with nothing before it (not Bearer)", () => {
    expect(keySettings({ host: "https://youtube.googleapis.com/youtube/v3/videos" })).toEqual({ name: "YOUTUBE", host: "youtube.googleapis.com", header: "X-Goog-Api-Key", prefix: "", known: true });
  });

  it("any other googleapis host uses Google's key header", () => {
    expect(presetForHost("sheets.googleapis.com")).toMatchObject({ header: "X-Goog-Api-Key", prefix: "", name: "SHEETS" });
  });

  it("unknown hosts fall back to Authorization: Bearer", () => {
    expect(keySettings({ host: "api.example.com" })).toEqual({ name: "EXAMPLE", host: "api.example.com", header: "Authorization", prefix: "Bearer ", known: false });
  });

  it("explicit settings win, including an empty prefix", () => {
    expect(keySettings({ host: "api.openai.com", prefix: "", name: "AI" })).toMatchObject({ name: "AI", header: "Authorization", prefix: "" });
  });

  it("cleans hosts and makes valid names", () => {
    expect(cleanHost(" HTTPS://Api.GoShippo.com:443/v1?x=1 ")).toBe("api.goshippo.com");
    expect(keyNameFor("api.goshippo.com")).toBe("GOSHIPPO");
    expect(keyNameFor("3d.example.com")).toBe("KEY_3D");
  });

  it("every preset is valid for saving", () => {
    for (const p of KEY_PRESETS) {
      expect(p.name).toMatch(/^[A-Z][A-Z0-9_]{0,39}$/);
      expect(p.host).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
      expect(p.header).toMatch(/^[A-Za-z0-9-]{1,40}$/);
    }
    expect(new Set(KEY_PRESETS.map((p) => p.name)).size).toBe(KEY_PRESETS.length);
  });
});
