import { frontDoorOrigin } from "./frontDoor";

/**
 * What search engines read on tailorwaves.com itself (not business sites, which have their own):
 * robots.txt opens the front door to every crawler and points at the sitemap; the sitemap lists
 * the pages that live there. Everything else on the bare domain moves to the app's address.
 */
// Only the landing page for now: the legal pages also answer on the app's address, so they'd be
// listed twice. Add new marketing pages here as they're made.
export const FRONT_DOOR_PAGES = ["/"];

export function frontDoorRobots(appUrl?: string): string {
  const origin = frontDoorOrigin(appUrl);
  return ["User-agent: *", "Allow: /", ...(origin ? ["", `Sitemap: ${origin}/sitemap.xml`] : []), ""].join("\n");
}

export function frontDoorSitemap(appUrl?: string): string {
  const origin = frontDoorOrigin(appUrl);
  const urls = origin ? FRONT_DOOR_PAGES.map((p) => `  <url><loc>${origin}${p}</loc></url>`) : [];
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, "</urlset>", ""].join("\n");
}

/** The landing page's structured data: who makes Tailor Waves and what it is. */
export function frontDoorJsonLd(appUrl?: string): object[] {
  const origin = frontDoorOrigin(appUrl);
  if (!origin) return [];
  const org = { "@type": "Organization", "@id": `${origin}/#organization`, name: "Tailor Waves", url: `${origin}/`, logo: `${origin}/tw-icon-512.png` };
  return [
    { "@context": "https://schema.org", ...org },
    { "@context": "https://schema.org", "@type": "WebSite", "@id": `${origin}/#website`, name: "Tailor Waves", url: `${origin}/`, publisher: { "@id": org["@id"] } },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Tailor Waves",
      url: `${origin}/`,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      description:
        "Business software for local shops and small businesses: online booking, client records, products, quotes, invoices and a website, set up by an AI assistant from a description of the business.",
      publisher: { "@id": org["@id"] },
    },
  ];
}
