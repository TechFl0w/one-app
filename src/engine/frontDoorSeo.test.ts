import { describe, expect, it } from "vitest";
import { frontDoorJsonLd, frontDoorRobots, frontDoorSitemap } from "./frontDoorSeo";

const app = "https://app.tailorwaves.com";

describe("front door SEO files", () => {
  it("lets every crawler in and points at the sitemap", () => {
    expect(frontDoorRobots(app)).toBe("User-agent: *\nAllow: /\n\nSitemap: https://tailorwaves.com/sitemap.xml\n");
    expect(frontDoorRobots(undefined)).toBe("User-agent: *\nAllow: /\n");
  });

  it("lists the landing page on the bare domain", () => {
    const xml = frontDoorSitemap(app);
    expect(xml).toContain("<loc>https://tailorwaves.com/</loc>");
    expect(xml).not.toContain("app.tailorwaves.com");
    expect(frontDoorSitemap(undefined)).not.toContain("<url>");
  });

  it("describes Tailor Waves as an organization, a website and an app", () => {
    const ld = frontDoorJsonLd(app) as { "@type": string; url?: string }[];
    expect(ld.map((x) => x["@type"])).toEqual(["Organization", "WebSite", "SoftwareApplication"]);
    for (const x of ld) expect(x.url).toBe("https://tailorwaves.com/");
    expect(frontDoorJsonLd(undefined)).toEqual([]);
  });
});
