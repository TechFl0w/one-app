import { guessApex } from "./siteAddress";

/**
 * Tailor Waves' front door: the bare domain (tailorwaves.com) and www show the landing page, while
 * the app lives on its own address (app.tailorwaves.com). Derived from the app's address, so it
 * only applies when the app sits on a subdomain; an app on the bare domain keeps it.
 */
export function frontDoorHosts(appUrl?: string): string[] {
  let app = "";
  try {
    app = new URL(appUrl ?? "").hostname.toLowerCase();
  } catch {
    return [];
  }
  if (!app || app === "localhost" || /^[0-9.]+$/.test(app)) return [];
  const apex = guessApex(app);
  return app === apex || app === `www.${apex}` ? [] : [apex, `www.${apex}`];
}

export type FrontDoorRoute = { rewrite: string } | { redirect: string; permanent?: true } | { pass: true };

/** The landing page's own route; also open on the app's address (previews). */
export const LANDING_PATH = "/welcome";

/** The front door's own robots.txt and sitemap.xml, served from beside the landing page. */
export const FRONT_DOOR_FILES: Record<string, string> = {
  "/robots.txt": `${LANDING_PATH}/robots.txt`,
  "/sitemap.xml": `${LANDING_PATH}/sitemap.xml`,
};

/**
 * The address search engines should know Tailor Waves by: https://tailorwaves.com (the bare domain,
 * never www or the app's address). Undefined when there is no front door (app on the bare domain, local).
 */
export function frontDoorOrigin(appUrl?: string): string | undefined {
  const [apex] = frontDoorHosts(appUrl);
  return apex ? `https://${apex}` : undefined;
}

/**
 * What a request to the front door does: www moves to the bare domain; its home page shows the
 * landing page, robots.txt and sitemap.xml are its own, its assets and legal pages load as usual,
 * and every other path continues on the app's address (sign-in, onboarding, the app itself), so
 * there's one place to be signed in. Null for any other host.
 */
export function frontDoorRoute(host: string, path: string, search: string, appUrl?: string): FrontDoorRoute | null {
  const [apex, www] = frontDoorHosts(appUrl);
  if (!apex || (host !== apex && host !== www)) return null;
  // One address for search engines and shared links: www moves to the bare domain for good.
  if (host === www) return { redirect: `https://${apex}${path || "/"}${search}`, permanent: true };
  if (path === "/" || path === "") return { rewrite: LANDING_PATH };
  if (FRONT_DOOR_FILES[path]) return { rewrite: FRONT_DOOR_FILES[path] };
  if (path === LANDING_PATH || path.startsWith("/_next/") || path === "/legal" || path.startsWith("/legal/") || path.startsWith("/.well-known/")) return { pass: true };
  return { redirect: `${new URL(appUrl!).origin}${path}${search}` };
}
