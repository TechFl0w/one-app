import { describe, expect, it } from "vitest";
import { Blueprint, Theme } from "@/schema/blueprint";
import { demoBlueprint } from "@/demo/salon";
import { TEMPLATES } from "@/templates";
import { applyChangeSet } from "./changeSet";
import { availableParts, defaultParts, likelyKind, startSite, styleTheme, SITE_STYLES } from "./siteStart";

const contractor = () => TEMPLATES.find((t) => t.id === "contractor")!.build({ name: "Green Edge", timezone: "America/Vancouver" }, {}).blueprint;

describe("a new website from the first step", () => {
  it("a bookings business starts with its live parts and a book button", () => {
    expect(likelyKind(demoBlueprint)).toBe("bookings");
    const parts = defaultParts(demoBlueprint, "bookings");
    const site = startSite(demoBlueprint, "bookings", parts);
    expect(site.sections.map((s) => s.type)).toEqual(["hero", "about", "services", "features", "team", "gallery", "features", "hours", "cta", "contact"]);
    expect(site.sections[0]).toMatchObject({ cta: "book", image: { path: expect.stringMatching(/^stock:/) } });
    const r = applyChangeSet(demoBlueprint, { baseVersion: demoBlueprint.version, source: "ui", ops: [{ op: "setSite", site }] });
    expect(Blueprint.parse(r.blueprint).site?.sections).toHaveLength(10);
  });
  it("a business without bookings gets a business site, not a personal one", () => {
    expect(likelyKind(contractor())).toBe("shop");
    expect(likelyKind({ ...contractor(), business: { ...contractor().business, type: "maker_shop", name: "Lens Photography" } })).toBe("creator");
  });
  it("needs no street address, and leaves out parts with nothing behind them", () => {
    const bp = contractor();
    expect(availableParts(bp)).toMatchObject({ services: false, team: false, about: true });
    const site = startSite(bp, "creator", ["about", "services", "contact"]);
    expect(site.sections.map((s) => s.type)).toEqual(["hero", "about", "contact"]);
    expect(site.sections[1]).toMatchObject({ title: "About me", text: "" });
    expect(site.sections[0]).toMatchObject({ cta: "contact" });
  });
});

describe("website styles", () => {
  it("each gives a valid theme and keeps where the app menu sits", () => {
    for (const s of SITE_STYLES) {
      const t = styleTheme(s.id, { menu: "top" });
      expect(Theme.parse(t)).toMatchObject({ menu: "top", colors: { accent: s.accent } });
    }
  });
});
