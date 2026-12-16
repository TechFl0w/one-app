import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { TEMPLATES } from "@/templates";
import { applyChangeSet } from "./changeSet";
import {
  bookingLink,
  cleanImport,
  cleanReading,
  fromJsonLd,
  hoursLine,
  importDescription,
  importDetails,
  importRows,
  importSections,
  keptImport,
  money,
  parseOpeningHours,
  pickSubpages,
  readPage,
  siteUrl,
  socialName,
  type Gathered,
  type SiteImport,
} from "./siteImport";
import { buildSite, partsWith, recommendedTemplate, startWords, templateFor } from "./siteTemplates";
import { DEFAULT_PARTS, likelyKind } from "./siteStart";

const HOME = "https://www.sparkyelectric.ca/";
const html = `<!doctype html><html><head>
<title>Sparky Electric | Electricians in Kelowna</title>
<meta name="description" content="Licensed electricians for homes and businesses in Kelowna.">
<meta property="og:site_name" content="Sparky Electric">
<meta property="og:image" content="https://www.sparkyelectric.ca/wp-content/uploads/van.jpg">
<link rel="icon" href="/favicon.ico">
<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Electrician",
  name: "Sparky Electric Ltd.",
  telephone: "+1 250-555-0134",
  address: { "@type": "PostalAddress", streetAddress: "12 Main St", addressLocality: "Kelowna", addressRegion: "BC", postalCode: "V1Y 1A1" },
  openingHoursSpecification: [{ dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], opens: "08:00", closes: "17:00" }],
  sameAs: ["https://www.facebook.com/sparkyelectric", "https://instagram.com/sparkyelectric/"],
})}</script>
<script>var ignored = "call 999-999-9999";</script>
<style>.x{}</style>
</head><body>
<nav><a href="/about-us/">About us</a> <a href="/services/panel-upgrades">Services</a> <a href="/blog/news">Blog</a> <a href="/contact">Contact</a> <a href="https://other.example.org/x">Partner</a> <a href="/privacy-policy">Privacy</a></nav>
<h1>Powering Kelowna since 1998</h1>
<p>We are a family-run electrical contractor. Call <a href="tel:+12505550134">250-555-0134</a> or email <a href="mailto:Info@SparkyElectric.ca">us</a>.</p>
<h2>Panel upgrades</h2><p>Upgrade to 200 amp service. From $2,400.</p>
<h2>EV charger installs</h2><p>Level 2 chargers for your garage.</p>
<h2>Meet Jordan Lee, master electrician</h2>
<img src="/wp-content/uploads/logo.png" alt="Sparky Electric logo" width="200" height="60">
<img src="/wp-content/uploads/crew-1024x683.jpg" alt="Our crew" width="1024" height="683">
<img src="/wp-content/uploads/tiny.png" width="20" height="20">
<img src="/wp-content/uploads/icon.svg">
<a href="https://www.facebook.com/sharer/sharer.php?u=x">Share</a> <a href="https://www.facebook.com/sparkyelectric/">Facebook</a>
<p>Do you do commercial work? Yes, we wire offices and shops.</p>
</body></html>`;

describe("reading a current website", () => {
  it("makes the typed address whole, and refuses addresses that aren't public websites", () => {
    expect(siteUrl("blackdiamondelectrical.com")).toBe("https://blackdiamondelectrical.com/");
    expect(siteUrl(" http://shop.ca/about#team ")).toBe("http://shop.ca/about");
    for (const bad of ["", "not a site", "ftp://x.com", "localhost", "https://localhost:3000", "http://192.168.1.10", "http://[::1]/", "https://user:pw@x.com", "https://x.com:8080", "intranet.corp", "javascript:alert(1)", "printer.local"]) expect(siteUrl(bad), bad).toBeNull();
  });

  it("reads a page's words, links, pictures, contact links and structured data", () => {
    const p = readPage(html, HOME);
    expect(p.title).toContain("Sparky Electric");
    expect(p.siteName).toBe("Sparky Electric");
    expect(p.text).toContain("Powering Kelowna since 1998");
    expect(p.text).not.toContain("999-999-9999");
    expect(p.links).toContain("https://www.sparkyelectric.ca/about-us/");
    expect(p.links.some((l) => l.includes("other.example.org"))).toBe(false);
    expect(p.phones).toContain("+12505550134");
    expect(p.emails).toContain("info@sparkyelectric.ca");
    expect(p.socials).toEqual(expect.arrayContaining([expect.stringContaining("facebook.com/sparkyelectric")]));
    expect(p.socials.some((s) => s.includes("sharer"))).toBe(false);
    const srcs = p.images.map((i) => i.src);
    expect(srcs).toContain("https://www.sparkyelectric.ca/wp-content/uploads/crew-1024x683.jpg");
    expect(srcs.some((s) => s.endsWith("tiny.png") || s.endsWith(".svg"))).toBe(false);
    expect(p.jsonLd.length).toBe(1);
  });

  it("picks the business's own about, services, team and contact pages, not the blog or legal pages", () => {
    const pages = pickSubpages(readPage(html, HOME).links, HOME);
    expect(pages).toEqual(expect.arrayContaining(["https://www.sparkyelectric.ca/about-us", "https://www.sparkyelectric.ca/contact", "https://www.sparkyelectric.ca/services/panel-upgrades"]));
    expect(pages.some((u) => /blog|privacy/.test(u))).toBe(false);
    expect(pages.length).toBeLessThanOrEqual(5);
  });

  it("picks up the business's online booking (its own Jane page, not one practitioner's)", () => {
    expect(bookingLink("https://vancouver-chiropractor.janeapp.com/#/staff_member/1")).toBe("https://vancouver-chiropractor.janeapp.com");
    expect(bookingLink("https://calendly.com/sparky/estimate?month=2026-12")).toBe("https://calendly.com/sparky/estimate?month=2026-12");
    expect(bookingLink("https://calendly.com/")).toBeNull();
    expect(bookingLink("http://clinic.janeapp.com/")).toBeNull();
    expect(bookingLink("https://janeapp.com.evil.ca/")).toBeNull();
    const page = readPage(`<a href="https://denman.janeapp.com/#/staff_member/2">Book with Cara</a><a href="https://denman.janeapp.com/">Book online</a><a href="https://www.facebook.com/denman">fb</a>`, HOME);
    expect(page.bookings).toEqual(["https://denman.janeapp.com"]);
    expect(page.socials).toEqual(["https://www.facebook.com/denman"]);
    const g: Gathered = { home: HOME, pages: [page], images: [] };
    const imp = cleanReading(g, null);
    expect(imp.booking).toBe("https://denman.janeapp.com");
    expect(importRows(imp).find((r) => r.key === "booking")?.value).toBe("denman.janeapp.com");
    expect(keptImport(imp, []).booking).toBe("https://denman.janeapp.com");
    expect(keptImport(imp, ["booking"]).booking).toBeUndefined();
    expect(cleanImport({ url: HOME, booking: "https://evil.example.com/x" })?.booking).toBeUndefined();
    expect(cleanImport({ url: HOME, booking: "https://denman.janeapp.com" })?.booking).toBe("https://denman.janeapp.com");
  });

  it("keeps only the amount of money as a service's price", () => {
    expect(money("Acupuncture Treatment (75 Minutes) $110")).toBe("$110");
    expect(money("Initial Consult and Treatment (60-90 Min)")).toBe("");
    expect(money("From $85.50")).toBe("From $85.50");
    expect(money("$65 – $90")).toBe("$65 – $90");
    expect(money("120 CAD")).toBe("120 CAD");
  });

  it("reads a clinic's hours, fees and practitioner pages too", () => {
    const links = ["/office-hours/", "/fee-schedule/", "/dr-cara-barkham-chiropractor/", "/acupuncture/", "/blog/post-1/", "/privacy-policy/"].map((p) => `https://www.vancouver-chiropractor.com${p}`);
    const picked = pickSubpages(links, "https://www.vancouver-chiropractor.com/", 7);
    expect(picked).toEqual(expect.arrayContaining(["https://www.vancouver-chiropractor.com/office-hours", "https://www.vancouver-chiropractor.com/fee-schedule", "https://www.vancouver-chiropractor.com/dr-cara-barkham-chiropractor", "https://www.vancouver-chiropractor.com/acupuncture"]));
    expect(picked.some((u) => /blog|privacy/.test(u))).toBe(false);
  });

  it("reads the business's details from its structured data", () => {
    const ld = fromJsonLd(readPage(html, HOME).jsonLd);
    expect(ld).toMatchObject({ name: "Sparky Electric Ltd.", phone: "+1 250-555-0134", address: "12 Main St, Kelowna, BC V1Y 1A1" });
    expect(ld.hours?.mon).toEqual([["08:00", "17:00"]]);
    expect(ld.hours?.sat).toBeUndefined();
    expect(ld.socials).toHaveLength(2);
    expect(parseOpeningHours(["Mo-Fr 09:00-17:00", "Sa 10:00-14:00"])).toMatchObject({ mon: [["09:00", "17:00"]], fri: [["09:00", "17:00"]], sat: [["10:00", "14:00"]] });
    expect(socialName("https://www.instagram.com/sparky")).toBe("Instagram");
  });

  it("keeps only what the pages back up: no invented services, people, numbers or prices", () => {
    const page = readPage(html, HOME);
    const g: Gathered = { home: HOME, pages: [page], images: [{ src: "https://www.sparkyelectric.ca/wp-content/uploads/logo.png", alt: "logo" }, { src: "https://www.sparkyelectric.ca/wp-content/uploads/crew.jpg", alt: "crew" }] };
    const r = cleanReading(g, {
      name: "Sparky Electric",
      tagline: "Powering Kelowna since 1998",
      about: "A family-run electrical contractor.",
      industry: "electrician",
      phone: "604-000-1111",
      email: "boss@gmail.com",
      address: null,
      hours: [],
      services: [
        { name: "Panel upgrades", description: "Upgrade to 200 amp service.", price: "From $2,400" },
        { name: "Solar panels", description: "Made up", price: null },
        { name: "EV charger installs", description: "Level 2 chargers.", price: "$999" },
      ],
      team: [{ name: "Jordan Lee", role: "Master electrician" }, { name: "Pat Nobody", role: "Apprentice" }],
      faq: [{ question: "Do you do commercial work?", answer: "Yes, we wire offices and shops." }],
      logo: 0,
      photos: [1, 0, 7],
    });
    expect(r.phone).toBe("+1 250-555-0134");
    expect(r.email).toBe("info@sparkyelectric.ca");
    expect(r.address).toBe("12 Main St, Kelowna, BC V1Y 1A1");
    expect(r.hours?.wed).toEqual([["08:00", "17:00"]]);
    expect(r.services?.map((s) => s.name)).toEqual(["Panel upgrades", "EV charger installs"]);
    expect(r.services?.[0].price).toBe("From $2,400");
    expect(r.services?.[1].price).toBeUndefined();
    expect(r.team).toEqual([{ name: "Jordan Lee", role: "Master electrician" }]);
    expect(r.faq).toHaveLength(1);
    expect(r.logo).toBe(g.images[0].src);
    expect(r.photos).toEqual([g.images[1].src]);
  });

  it("without a reading, still gives the site's own details and its larger pictures", () => {
    const page = readPage(html, HOME);
    const r = cleanReading({ home: HOME, pages: [page], images: [{ src: "https://x.ca/logo.png", alt: "" }, { src: "https://x.ca/crew.jpg", alt: "" }] }, null);
    expect(r).toMatchObject({ name: "Sparky Electric Ltd.", phone: "+1 250-555-0134" });
    expect(r.services).toBeUndefined();
    expect(r.logo).toBe("https://x.ca/logo.png");
    expect(r.photos).toEqual(["https://x.ca/crew.jpg"]);
  });
});

const found: SiteImport = {
  url: "https://sparkyelectric.ca/",
  name: "Sparky Electric",
  tagline: "Powering Kelowna since 1998",
  about: "A family-run electrical contractor.",
  industry: "electrician",
  phone: "250-555-0134",
  email: "info@sparkyelectric.ca",
  address: "12 Main St, Kelowna, BC",
  hours: { mon: [["08:00", "17:00"]], tue: [["08:00", "17:00"]], sat: [["09:00", "12:00"]] },
  socials: ["https://www.facebook.com/sparkyelectric"],
  services: [{ name: "Panel upgrades", text: "200 amp service.", price: "$2,400" }, { name: "EV chargers", text: "Level 2." }],
  team: [{ name: "Jordan Lee", role: "Master electrician" }],
  faq: [{ question: "Commercial work?", answer: "Yes." }],
  logo: "https://sparkyelectric.ca/logo.png",
  photos: ["https://sparkyelectric.ca/a.jpg", "https://sparkyelectric.ca/b.jpg"],
};

describe("the owner's review", () => {
  it("lists one row per thing found, and keeps only the ticked ones", () => {
    const rows = importRows(found);
    expect(rows.map((r) => r.key)).toEqual(expect.arrayContaining(["name", "phone", "hours", "services.0", "services.1", "team.0", "faq.0", "socials.0", "logo", "photos.0", "photos.1"]));
    expect(rows.find((r) => r.key === "hours")?.value).toBe("Mon–Tue 08:00–17:00; Sat 09:00–12:00");
    expect(hoursLine({ sun: [["10:00", "14:00"]] })).toBe("Sun 10:00–14:00");
    const kept = keptImport(found, ["phone", "services.0", "photos.1", "team.0"]);
    expect(kept.phone).toBeUndefined();
    expect(kept.services).toEqual([found.services![1]]);
    expect(kept.photos).toEqual([found.photos![0]]);
    expect(kept.team).toBeUndefined();
    expect(kept.email).toBe(found.email);
  });

  it("checks a reading sent back from the browser again", () => {
    expect(cleanImport(null)).toBeNull();
    expect(cleanImport({ url: "http://localhost/" })).toBeNull();
    const c = cleanImport({ ...found, email: "not an email", logo: "javascript:alert(1)", photos: ["https://x.ca/a.jpg", "data:image/png;base64,AAA"], services: Array.from({ length: 30 }, (_, i) => ({ name: `S${i}`, text: "x".repeat(900) })), hours: { mon: [["8:00", "17:00"]], xyz: [["1", "2"]] }, extra: "dropped" });
    expect(c?.email).toBeUndefined();
    expect(c?.logo).toBeUndefined();
    expect(c?.photos).toEqual(["https://x.ca/a.jpg"]);
    expect(c?.services).toHaveLength(12);
    expect(c?.services?.[0].text.length).toBeLessThanOrEqual(300);
    expect(c?.hours).toEqual({ mon: [["08:00", "17:00"]] });
    expect(c).not.toHaveProperty("extra");
  });
});

describe("using what was kept", () => {
  it("describes the business for onboarding's pick, and fills the shop's details", () => {
    expect(importDescription(found)).toBe("Sparky Electric is an electrician in Kelowna. Services: Panel upgrades, EV chargers. Team: Jordan Lee.");
    expect(importDetails(found)).toEqual({ phone: "250-555-0134", email: "info@sparkyelectric.ca", address: "12 Main St, Kelowna, BC", website: "https://sparkyelectric.ca", socials: ["https://www.facebook.com/sparkyelectric"] });
    expect(importSections(found).services?.[0]).toEqual({ title: "Panel upgrades", text: "200 amp service. From $2,400" });
  });

  it("builds a website with the business's own services, team, questions and hours, which the app accepts", () => {
    const bp = TEMPLATES.find((t) => t.id === "contractor")!.build({ name: "Sparky Electric", timezone: "America/Vancouver" }, {}).blueprint;
    const kind = likelyKind(bp);
    const template = recommendedTemplate(kind);
    const extra = { ...importSections(found), hours: found.hours };
    expect(partsWith(bp, extra)).toMatchObject({ services: true, faq: true, hours: true });
    const site = buildSite(bp, { template, design: templateFor(template).design, kind, parts: DEFAULT_PARTS[kind], words: startWords(bp, kind), extra });
    const offer = site.sections.find((s) => s.id === "sec_offer");
    expect(offer && "items" in offer ? offer.items?.map((i) => i.title) : []).toEqual(["Panel upgrades", "EV chargers"]);
    const hours = site.sections.find((s) => s.type === "hours");
    expect(hours && "opening" in hours ? hours.opening : undefined).toEqual(found.hours);
    expect(site.sections.some((s) => s.id === "sec_people")).toBe(true);
    expect(site.sections.find((s) => s.id === "sec_faq")).toMatchObject({ type: "features" });
    const next = applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: [{ op: "setSite", site }, { op: "updateBusiness", business: { website: "https://sparkyelectric.ca", socials: found.socials, email: found.email } }] }).blueprint;
    expect(Blueprint.parse(next).business.socials).toEqual(found.socials);
  });
});
