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

export type FrontDoorRoute = { rewrite: string } | { redirect: string } | { pass: true };

/** The landing page's own route; also open on the app's address (previews). */
export const LANDING_PATH = "/welcome";

/**
 * What a request to the front door does: its home page shows the landing page, its assets and legal
 * pages load as usual, and every other path continues on the app's address (sign-in, onboarding,
 * the app itself), so there's one place to be signed in. Null for any other host.
 */
export function frontDoorRoute(host: string, path: string, search: string, appUrl?: string): FrontDoorRoute | null {
  if (!frontDoorHosts(appUrl).includes(host)) return null;
  if (path === "/" || path === "") return { rewrite: LANDING_PATH };
  if (path === LANDING_PATH || path.startsWith("/_next/") || path === "/legal" || path.startsWith("/legal/") || path.startsWith("/.well-known/")) return { pass: true };
  return { redirect: `${new URL(appUrl!).origin}${path}${search}` };
}
