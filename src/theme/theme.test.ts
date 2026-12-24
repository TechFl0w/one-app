import { describe, expect, it } from "vitest";
import { accentSet, contrast, mixHex, onColor, readableOn, siteThemeVars, styleTextAdjusted, themeCss, themeFontsHref, themeVars } from "./theme";

describe("theme", () => {
  it("maps a theme to CSS variables and fonts", () => {
    expect(themeVars(undefined)).toEqual({});
    expect(themeVars({ colors: { accent: "#AA3366", ground: "#000000" }, font: "Inter", radius: 4, squareButtons: true })).toEqual({
      "--ground": "#000000", "--accent": "#AA3366", "--on-accent": "#FFFFFF", "--font-body": '"Inter", ui-sans-serif, system-ui, sans-serif', "--card-radius": "4px", "--button-radius": "4px",
    });
    expect(themeFontsHref({ font: "Inter" })).toBeNull();
    expect(themeFontsHref({ font: "DM Sans", headingFont: "Playfair Display" })).toBe("https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@400;500;600;700&display=swap");
  });

  it("keeps a business's colours out of dark mode, except a lifted accent", () => {
    expect(themeCss(undefined)).toBe("");
    const css = themeCss({ colors: { accent: "#AA3366", ground: "#F0F0F0" }, radius: 4 });
    expect(css).toContain(":root{--card-radius:4px}");
    expect(css).toContain(":root:not(.dark){--ground:#F0F0F0;--accent:#AA3366;--on-accent:#FFFFFF}");
    expect(css).toContain(":root.dark{--accent:color-mix(in srgb, #AA3366 62%, #ffffff)");
    expect(css).not.toMatch(/:root\.dark\{[^}]*--ground/);
  });

  it("derives hover and tint from one accent", () => {
    expect(mixHex("#000000", "#FFFFFF", 0.5)).toBe("#808080");
    expect(accentSet("#17694f")).toEqual({ accent: "#17694F", accentHover: "#135641", accentTint: "#E8F0ED" });
  });

  it("puts readable text on the accent, dark or light", () => {
    expect(onColor("#000066")).toBe("#FFFFFF");
    expect(onColor("#F5C518")).toBe("#141414");
    expect(themeVars({ colors: { accent: "#000066" } })["--on-accent"]).toBe("#FFFFFF");
    expect(themeVars({ colors: { accent: "#FFE066" } })["--on-accent"]).toBe("#141414");
  });

  it("keeps a picked text colour readable on the background", () => {
    const fixed = readableOn("#B8E515", "#F3F3F0");
    expect(contrast(fixed, "#F3F3F0")).toBeGreaterThanOrEqual(4.5);
    expect(readableOn("#141414", "#FFFFFF")).toBe("#141414");
    expect(contrast(readableOn("#1A237E", "#101010"), "#101010")).toBeGreaterThanOrEqual(4.5);
  });

  it("lays the website's own style over the theme", () => {
    const theme = { colors: { accent: "#0E4F63", ground: "#F3F3F0", ink: "#18191A" } };
    const v = siteThemeVars(theme, { colors: { brand: "#F5C518", text: "#B8E515" }, buttons: "pill", headingFont: "Outfit" });
    expect(v["--accent"]).toBe("#F5C518");
    expect(v["--on-accent"]).toBe("#141414");
    expect(contrast(v["--ink"], "#F3F3F0")).toBeGreaterThanOrEqual(4.5);
    expect(v["--button-radius"]).toBe("9999px");
    expect(v["--font-heading"]).toContain("Outfit");
    expect(styleTextAdjusted(theme, { colors: { text: "#B8E515" } })).toBe(true);
    expect(styleTextAdjusted(theme, { colors: { text: "#222222" } })).toBe(false);
    const dark = siteThemeVars(theme, { colors: { background: "#101418" } });
    expect(dark["--ink"]).toBe("#FFFFFF");
    expect(siteThemeVars(theme, undefined)).toEqual(themeVars(theme));
  });
});
