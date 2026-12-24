import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { candidateImages, cleanReading, importPictures, importSections, readPage, readingInput, type Gathered, type ModelReading } from "./siteImport";
import { buildSite, recommendedTemplate, templateFor } from "./siteTemplates";
import { DEFAULT_PARTS, likelyKind } from "./siteStart";
import { templateById } from "@/templates";
import { Blueprint } from "@/schema/blueprint";

/**
 * Beacon Landscaping's real pages (saved without scripts and styles): the reading keeps each
 * service's own photo and points and each page's own opening, and the website built from it has
 * them on its pages. The model's answer is given (the pictures by the numbers the pages show).
 */
const BASE = "https://beaconlandscaping.ca/";
const page = (n: string, path: string) => readPage(readFileSync(join(__dirname, "__fixtures__/beacon", `${n}.html`), "utf8"), `${BASE}${path}`);
const pages = [page("home", ""), page("services", "services/"), page("gallery", "gallery/"), page("testimonials", "testimonials/"), page("contact", "contact/")];
const g: Gathered = { home: BASE, pages, images: candidateImages(pages) };
const pic = (file: string) => g.images.findIndex((im) => im.src.includes(file));

const SERVICES: [string, string, string[]][] = [
  ["Hardscape Installation", "Retaining-wall-installation", ["Paver & flagstone patios", "Engineered retaining walls", "Walkways & steps", "Fire features & natural stone"]],
  ["Landscape Design", "Vancouver-landscaping-company-scaled", ["Site consultation", "Scaled drawings"]],
  ["Landscape Lighting", "Landscape-Lighting-in-Vancouver", ["Path & step lighting", "Tree uplighting"]],
];
const reading: Partial<ModelReading> = {
  name: "Beacon Landscaping",
  services: [
    ...SERVICES.map(([name, file, points]) => ({ name, description: "Built to last.", price: null, picture: pic(file), points })),
    { name: "Garden Care", description: "Seasonal bed care.", price: null, picture: null, points: ["Invented point nobody wrote"] },
  ],
  team: [],
  pages: [{ url: `${BASE}services/`, heading: "Landscaping Services in Coquitlam, Port Coquitlam, Port Moody & all of metro Vancouver", line: "From the first sketch to the final pruning visit, every Beacon service is delivered by people who care how your landscape looks in ten years, not just on a handover day.", picture: pic("Retaining-wall-installation"), intro_heading: "Full-Service Landscaping in Coquitlam & the Tri-Cities.", intro: "We offer a wide variety of services, and pride ourselves on each one." }],
  photos: [pic("IMG_1814"), pic("IMG_0098")].filter((n) => n >= 0),
  logo: pic("BeaconLandscapingLogo.png"),
};

describe("Beacon Landscaping's own pages", () => {
  it("shows the reader each picture where it stands on the page", () => {
    const text = readingInput(g, 36_000);
    const services = text.slice(text.indexOf(`## Page: ${BASE}services/`));
    expect(services.indexOf(`[picture ${pic("Retaining-wall-installation")}]`)).toBeLessThan(services.indexOf("Hardscape Installation"));
    expect(services).toContain(`[picture ${pic("Landscape-Lighting-in-Vancouver")}]`);
  });

  const imp = cleanReading(g, reading);
  it("keeps each service's photo and points, and only points the site lists", () => {
    expect(imp.services?.[0]).toMatchObject({ name: "Hardscape Installation", points: SERVICES[0][2] });
    expect(imp.services?.[0].image).toContain("Retaining-wall-installation");
    expect(imp.services?.[2].image).toContain("Landscape-Lighting");
    expect(imp.services?.[3]).not.toHaveProperty("points");
  });
  it("keeps what the services page opens with", () => {
    const svc = imp.pages?.find((p) => p.kind === "services");
    expect(svc?.heading).toMatch(/^Landscaping Services in Coquitlam/);
    expect(svc?.line).toMatch(/^From the first sketch/);
    expect(svc?.image).toContain("Retaining-wall-installation");
    expect(svc?.introTitle).toBe("Full-Service Landscaping in Coquitlam & the Tri-Cities.");
  });

  it("builds pages that open with the old page's heading and photo, and services as rows", () => {
    const files = Object.fromEntries(importPictures(imp).map((u, i) => [u, { path: `b1/site/p${i}.jpg`, name: `p${i}.jpg` }]));
    const file = (u: string | undefined) => (u ? files[u] : undefined);
    const bp = Blueprint.parse({ ...templateById("contractor")!.build({ name: "Beacon", timezone: "UTC" }, {}).blueprint, version: 1 });
    const kind = likelyKind(bp);
    const template = recommendedTemplate(kind);
    const site = buildSite(bp, {
      template, kind, parts: DEFAULT_PARTS[kind], design: templateFor(template).design,
      words: { headline: "Beacon", line: "", about: "" },
      gallery: [{ path: "b1/site/g1.jpg", name: "g1.jpg" }, { path: "b1/site/g2.jpg", name: "g2.jpg" }],
      extra: importSections(imp, file),
      pages: (imp.pages ?? []).map((p) => ({ ...p, ...(file(p.image) ? { photo: file(p.image) } : {}) })),
    });
    for (const p of site.pages ?? []) {
      const hero = p.sections[0];
      expect(hero.type).toBe("hero");
      expect(hero.type === "hero" && hero.image, `${p.slug} has a photo`).toBeTruthy();
      expect(hero.type === "hero" && hero.subtitle, `${p.slug} has a line`).toBeTruthy();
    }
    const services = site.pages!.find((p) => p.slug === "services")!;
    const hero = services.sections[0];
    expect(hero.type === "hero" && hero.title).toMatch(/^Landscaping Services in Coquitlam/);
    expect(hero.type === "hero" && hero.image?.path).toBe(file(imp.pages![0].image)!.path);
    expect(services.sections[1]).toMatchObject({ type: "about", title: "Full-Service Landscaping in Coquitlam & the Tri-Cities." });
    const rows = services.sections.find((s) => s.type === "features" && s.layout === "rows");
    expect(rows?.type === "features" && rows.items[0]).toMatchObject({ title: "Hardscape Installation", points: SERVICES[0][2], image: file(imp.services![0].image) });
    const contact = site.pages!.find((p) => p.slug === "contact")!;
    expect(contact.sections.some((s) => s.type === "cta")).toBe(false);
    expect(() => Blueprint.parse({ ...bp, site })).not.toThrow();
  });
});
