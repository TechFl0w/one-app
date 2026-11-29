import { describe, expect, it } from "vitest";
import { accentSet, mixHex, themeCss, themeFontsHref, themeVars } from "./theme";

describe("theme", () => {
  it("maps a theme to CSS variables and fonts", () => {
    expect(themeVars(undefined)).toEqual({});
    expect(themeVars({ colors: { accent: "#AA3366", ground: "#000000" }, font: "Inter", radius: 4, squareButtons: true })).toEqual({
      "--ground": "#000000", "--accent": "#AA3366", "--font-body": '"Inter", ui-sans-serif, system-ui, sans-serif', "--card-radius": "4px", "--button-radius": "4px",
    });
    expect(themeFontsHref({ font: "Inter" })).toBeNull();
    expect(themeFontsHref({ font: "DM Sans", headingFont: "Playfair Display" })).toBe("https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@400;500;600;700&display=swap");
  });

  it("keeps a business's colours out of dark mode, except a lifted accent", () => {
    expect(themeCss(undefined)).toBe("");
    const css = themeCss({ colors: { accent: "#AA3366", ground: "#F0F0F0" }, radius: 4 });
    expect(css).toContain(":root{--card-radius:4px}");
    expect(css).toContain(":root:not(.dark){--ground:#F0F0F0;--accent:#AA3366}");
    expect(css).toContain(":root.dark{--accent:color-mix(in srgb, #AA3366 62%, #ffffff)");
    expect(css).not.toMatch(/:root\.dark\{[^}]*--ground/);
  });

  it("derives hover and tint from one accent", () => {
    expect(mixHex("#000000", "#FFFFFF", 0.5)).toBe("#808080");
    expect(accentSet("#17694f")).toEqual({ accent: "#17694F", accentHover: "#135641", accentTint: "#E8F0ED" });
  });
});
