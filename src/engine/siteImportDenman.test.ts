import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { candidateImages, cleanReading, oldSitePages, readPage, readingInput, type Gathered, type ModelReading } from "./siteImport";
import { websiteAnswers } from "./websiteAnswers";
import { templateById } from "@/templates";

/**
 * Denman Chiropractic's real pages (saved without scripts and styles): each practitioner keeps
 * their own portrait (not in the photos), and the app's opening hours, answered from the
 * website, are the website's.
 */
const BASE = "https://www.vancouver-chiropractor.com/";
const page = (n: string, path: string) => readPage(readFileSync(join(__dirname, "__fixtures__/denman", `${n}.html`), "utf8"), `${BASE}${path}`);
const pages = [page("home", ""), page("office-hours", "office-hours/")];
const g: Gathered = { home: BASE, pages, images: candidateImages(pages) };
const pic = (file: string) => g.images.findIndex((im) => im.src.includes(file));
const PEOPLE: [string, string][] = [["Dr. Cara Barkham", "dr-barkham.jpg"], ["Jacob Larmour", "jacob-larmour.jpg"], ["Dr. Yen Cam", "dr-yen-cam.jpg"]];

describe("Denman Chiropractic's own pages", () => {
  it("reads its menu (a list, with headings that only open a list) and names pages short", () => {
    expect(oldSitePages(pages[0], pages).map((p) => [p.kind, p.label])).toEqual([["team", "Practitioners"], ["services", "Services"], ["contact", "Contact Us"]]);
  });
  it("shows each portrait right beside its person's name", () => {
    const text = readingInput(g, 36_000);
    for (const [name, file] of PEOPLE) {
      const at = text.indexOf(`[picture ${pic(file)}]`);
      expect(at, file).toBeGreaterThan(-1);
      expect(text.slice(at, at + 200)).toContain(name);
    }
  });

  const reading: Partial<ModelReading> = {
    team: PEOPLE.map(([name, file]) => ({ name, role: "Practitioner", picture: pic(file) })),
    services: [],
    photos: PEOPLE.map(([, file]) => pic(file)),
    logo: pic("logo2.png"),
  };
  const imp = cleanReading(g, reading);
  it("gives each person their own portrait, and keeps portraits out of the photos", () => {
    for (const [i, [, file]] of PEOPLE.entries()) expect(imp.team?.[i].photo).toContain(file);
    expect(imp.photos ?? []).toEqual([]);
  });
  it("makes the app's opening hours the website's", () => {
    expect(imp.hours?.mon).toEqual([["14:00", "19:00"]]);
    const t = templateById("appointments")!;
    const answers = { kind: "health", ...websiteAnswers(t.questions ?? [], imp) };
    const bp = t.build({ name: "Denman", timezone: "America/Vancouver" }, answers).blueprint;
    expect(bp.scheduling?.hours).toEqual(imp.hours);
    expect(bp.scheduling?.practitioners.photo).toBe("fld_photo");
  });
});
