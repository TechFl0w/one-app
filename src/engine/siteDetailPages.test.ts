import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { candidateImages, cleanImport, cleanReading, detailLinks, READING_SCHEMA, readPage, readingInput, type Gathered, type ModelReading } from "./siteImport";
import { buildSite, startWords } from "./siteTemplates";
import { withLayout } from "./siteOldPages";
import { templateById } from "@/templates";
import { SiteContent } from "@/schema/blueprint";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SiteView } from "@/components/site/SiteView";

/**
 * Denman Chiropractic's real pages (saved without scripts and styles): its menu has a page for each
 * practitioner and each treatment. Each becomes a page of the new website, made of its own
 * sections, with that person's portrait, fees, hours and own Jane link.
 */
const BASE = "https://www.vancouver-chiropractor.com/";
const page = (n: string, path: string) => readPage(readFileSync(join(__dirname, "__fixtures__/denman", `${n}.html`), "utf8"), `${BASE}${path}`);
const home = page("home", "");
const yen = page("dr-yen-cam-naturopathic-doctor", "dr-yen-cam-naturopathic-doctor/");
const cara = page("dr-cara-barkham", "dr-cara-barkham/");
const acu = page("acupuncture", "acupuncture/");
const pages = [home, page("office-hours", "office-hours/"), yen, cara, acu];
const links = detailLinks(home);
const g: Gathered = { home: BASE, pages, images: candidateImages(pages, 80), details: links };
const pic = (file: string) => g.images.findIndex((im) => im.src.includes(file));

describe("a page for each practitioner and treatment", () => {
  it("finds them in the menu's drop-downs", () => {
    expect(links.filter((l) => l.kind === "person").map((l) => l.label)).toEqual(["Dr. Cara Barkham Chiropractor", "Dr. Naoum Nounopoulos Chiropractor", "Jacob Larmour Acupuncturist & Herbalist", "Dr. Yen Cam Naturopathic Doctor"]);
    expect(links.filter((l) => l.kind === "treatment").map((l) => l.label)).toEqual(["Chiropractic Care", "Acupuncture", "Naturopathic Medicine"]);
  });
  it("tells the reader which pages are about one person, and keeps each person's own booking link", () => {
    const text = readingInput(g, 64_000);
    expect(text).toContain(`## Page (about one person): ${BASE}dr-yen-cam-naturopathic-doctor/`);
    expect(text).toContain(`## Page (about one treatment): ${BASE}acupuncture/`);
    expect(yen.ownBookings).toContain("https://vancouver-chiropractor.janeapp.com/#/staff_member/10");
  });

  const reading: Partial<ModelReading> = {
    team: [{ name: "Dr. Yen Cam", role: "Naturopathic Doctor", picture: pic("dr-yen-cam.jpg") }],
    details: [
      {
        url: `${BASE}dr-yen-cam-naturopathic-doctor/`,
        name: "Dr. Yen Cam",
        role: "Naturopathic Doctor",
        heading: "Vancouver Chiropractor Naturopathic Doctor Dr. Yen Cam",
        text: "Dr. Cam, (she/her/hers) is a queer identifying, 1st generation Chinese immigrant, and self-proclaimed culinary artist.",
        picture: pic("dr-yen-cam.jpg"),
        prices: [
          { name: "Initial Visit Adult (ages 13-64)", detail: "75 Minutes", price: "$225" },
          // Not on the page: dropped.
          { name: "Free massage", detail: "", price: "$5" },
        ],
        hours: [{ day: "Monday", time: "2:00 pm - 7:00 pm" }],
      },
    ],
  };
  const imp = cleanReading(g, reading);
  const yenPage = imp.details?.[0];

  it("keeps only what her page says, her portrait and her own Jane link", () => {
    expect(yenPage).toMatchObject({ kind: "person", name: "Dr. Yen Cam", role: "Naturopathic Doctor", slug: "dr-yen-cam-naturopathic-doctor", booking: "https://vancouver-chiropractor.janeapp.com/#/staff_member/10" });
    expect(yenPage?.photo).toContain("dr-yen-cam.jpg");
    expect(yenPage?.prices).toEqual([{ name: "Initial Visit Adult (ages 13-64)", detail: "75 Minutes", price: "$225" }]);
    expect(yenPage?.hours).toEqual([{ day: "Monday", time: "2:00 pm - 7:00 pm" }]);
    expect(imp.photos ?? []).not.toContain(yenPage?.photo);
    // Kept through the browser and back.
    expect(cleanImport(JSON.parse(JSON.stringify(imp)))?.details).toEqual(imp.details);
  });

  it("makes her a page of the website's own sections that books with her, linked from her card", () => {
    const t = templateById("appointments")!;
    const bp = t.build({ name: "Denman", timezone: "America/Vancouver" }, { kind: "health", team: ["Dr. Yen Cam"] }).blueprint;
    const photo = { path: "biz/import/website/yen.jpg", name: "yen.jpg" };
    const { photo: _url, booking: _b, ...rest } = yenPage!;
    void _url;
    void _b;
    const details = [{ ...rest, photo }];
    const refs = { members: [{ id: "rec_yen", name: "Yen Cam" }] };
    const site = buildSite(bp, {
      template: "fresh",
      design: { accent: "#0E7490", background: "white", fonts: "clean", corners: "round" },
      kind: "bookings",
      parts: ["about", "services", "team", "hours", "contact"],
      words: startWords(bp, "bookings"),
      pages: [{ kind: "team", label: "Practitioners", slug: "practitioners" }],
      details,
      refs,
    });
    expect(SiteContent.safeParse(site).success).toBe(true);
    const her = site.pages?.find((p) => p.slug === "dr-yen-cam-naturopathic-doctor");
    expect(her).toBeDefined();
    expect(her!.menu).toBeUndefined();
    expect(her!.sections.map((s) => s.type)).toEqual(["hero", "about", "features", "features", "cta"]);
    const [hero, about, fees, hours, cta] = her!.sections;
    expect(hero).toMatchObject({ title: "Dr. Yen Cam", subtitle: "Naturopathic Doctor", bookWith: "rec_yen", button: "Book with Dr. Cam" });
    expect(about).toMatchObject({ image: photo, imageSize: "small" });
    expect(fees).toMatchObject({ title: "Fees", layout: "list", items: [{ title: "Initial Visit Adult (ages 13-64)", text: "75 Minutes", price: "$225" }] });
    expect(hours).toMatchObject({ layout: "list", items: [{ title: "Monday", price: "2:00 pm - 7:00 pm" }] });
    expect(cta).toMatchObject({ bookWith: "rec_yen" });
    // Her card links to her page, on the home page and on the Practitioners page.
    const teams = [site.sections, ...(site.pages ?? []).map((p) => p.sections)].flat().filter((s) => s.type === "team");
    expect(teams.length).toBeGreaterThan(0);
    for (const s of teams) expect(s.type === "team" && s.pages?.rec_yen).toBe(her!.id);
    // On the page: her Book buttons open her own Jane page; her card says "More about Dr. Cam"… "Yen".
    const shown = { ...bp, business: { ...bp.business, bookingUrl: "https://vancouver-chiropractor.janeapp.com", bookingUrls: { rec_yen: "https://vancouver-chiropractor.janeapp.com/#/staff_member/10" } }, site };
    const catalog = { practitioners: [{ id: "rec_yen", name: "Dr. Yen Cam" }], services: [] } as unknown as Parameters<typeof SiteView>[0]["catalog"];
    const view = (sections: typeof site.sections, pageId?: string) =>
      renderToStaticMarkup(createElement(SiteView, { bp: shown, sections, catalog, photos: {}, bookHref: "https://vancouver-chiropractor.janeapp.com", contact: null, currency: "CAD", pageId, homeHref: "/s/denman", pageLinks: Object.fromEntries((site.pages ?? []).map((p) => [p.id, `/s/denman/${p.slug}`])) }));
    const herHtml = view(her!.sections, her!.id);
    expect(herHtml).toContain('href="https://vancouver-chiropractor.janeapp.com/#/staff_member/10"');
    expect(herHtml).toContain("$225");
    expect(view(site.sections)).toContain('href="/s/denman/dr-yen-cam-naturopathic-doctor"');
    // One page: the person's page goes too; a full website again: back.
    const one = withLayout(bp, site, "one");
    expect(one.pages ?? []).toHaveLength(0);
    const again = withLayout(bp, one, "pages", [{ kind: "team", label: "Practitioners", slug: "practitioners" }], { details, refs });
    expect(again.pages?.some((p) => p.slug === "dr-yen-cam-naturopathic-doctor")).toBe(true);
  });
});

describe("the reading schema", () => {
  // The API refuses a strict schema with more than 16 nullable (union-typed) fields, and then every
  // website is read without the model: no team, no services. Keep the count at the limit or under.
  it("stays within the structured-output limit on union types", () => {
    let unions = 0;
    const walk = (s: unknown) => {
      if (!s || typeof s !== "object") return;
      const o = s as { type?: unknown; anyOf?: unknown; properties?: Record<string, unknown>; items?: unknown };
      if ((Array.isArray(o.type) && o.type.length > 1) || o.anyOf) unions++;
      for (const v of Object.values(o.properties ?? {})) walk(v);
      walk(o.items);
    };
    walk(READING_SCHEMA);
    expect(unions).toBeLessThanOrEqual(16);
  });
});
