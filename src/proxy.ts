import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { clerkMiddleware } from "@clerk/nextjs/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isClerkConfigured } from "@/lib/clerkEnv";
import { forwardUrl, isAppAddress, isReservedSiteSlug, sitePath, siteRoute } from "@/engine/siteAddress";
import { LANDING_PATH, frontDoorRoute } from "@/engine/frontDoor";

// Open to signed-out visitors, but still run through Clerk so they can see who is signed in:
// sign-in pages, onboarding, shop-owner invites (the token is the key), the MCP server (it checks its own OAuth / personal tokens)
// and the connection check's client document (the sign-in service fetches it).
const PUBLIC_PATHS = ["/login", "/sign-up", "/start", "/invite", "/api/mcp", "/api/mcp-check/client.json", "/api/oauth-metadata", "/.well-known"];

/** Routes the request: public pages and self-authenticating APIs pass; the rest needs a Clerk session. */
export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const path = request.nextUrl.pathname;
  // Business websites on their own address: <slug>.<SITE_DOMAIN> (e.g. mila.tailorwaves.site) shows
  // /s/<slug>; its booking page stays at /book/<slug> on the same host.
  const siteDomain = process.env.SITE_DOMAIN?.toLowerCase();
  const host = (request.headers.get("host") ?? "").toLowerCase().split(":")[0];
  // Sites moved to a new site domain: <slug>.<SITE_DOMAIN_PREVIOUS>/<path> → <slug>.<SITE_DOMAIN>/<path>.
  const previous = process.env.SITE_DOMAIN_PREVIOUS?.toLowerCase();
  if (previous && siteDomain && host.endsWith(`.${previous}`)) {
    const slug = host.slice(0, -previous.length - 1);
    if (/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug) && !isReservedSiteSlug(slug)) {
      return NextResponse.redirect(`https://${slug}.${siteDomain}${path}${request.nextUrl.search}`, 308);
    }
  }
  // The site domain itself (and www) is no one's site: send visitors to the app.
  if (siteDomain && (host === siteDomain || host === `www.${siteDomain}`)) {
    const app = process.env.NEXT_PUBLIC_APP_URL;
    return app ? NextResponse.redirect(app, 308) : new NextResponse("Not found", { status: 404 });
  }
  if (siteDomain && host.endsWith(`.${siteDomain}`)) {
    const slug = host.slice(0, -siteDomain.length - 1);
    if (isReservedSiteSlug(slug)) return new NextResponse("Not found", { status: 404 });
    if (/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug) && !path.startsWith("/book/") && !path.startsWith("/_next/") && !path.startsWith("/api/")) {
      const to = request.nextUrl.clone();
      to.pathname = path === "/" ? `/s/${slug}` : siteRoute(`/s/${slug}${path}`);
      return NextResponse.rewrite(to);
    }
    return NextResponse.next();
  }
  // The owner's own domain: example.com / www (the website) and go.example.com (landing pages).
  if (!isAppHost(host, siteDomain)) {
    const site = await siteForHost(host);
    if (site?.kind === "forward" && site.forward_to) {
      // An old landing address: the same page on the current one, ad tracking parameters and all.
      // Temporary (307), so browsers don't remember it if the address is ever used again.
      // Its front page goes straight to the landing page it opens (go.example.com/headache).
      const front = (path === "/" || path === "") && site.landing_home ? `/${site.landing_home}` : path;
      return NextResponse.redirect(forwardUrl(site.forward_to, front, request.nextUrl.search), 307);
    }
    if (site && site.kind !== "forward") {
      if (path.startsWith("/book/") || path.startsWith("/_next/") || path.startsWith("/api/")) return NextResponse.next();
      const home = site.root ? `https://${site.domain}` : `${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}/s/${site.slug}`;
      const to = sitePath(site.kind, site.slug, path, home, { landingHome: site.landing_home, root: site.root });
      if ("redirect" in to) return NextResponse.redirect(to.redirect);
      const url = request.nextUrl.clone();
      url.pathname = to.rewrite;
      return NextResponse.rewrite(url);
    }
    // An owner's domain that isn't (or is no longer) connected to a site: never Tailor Waves itself.
    return new NextResponse("This address isn’t set up yet.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  // Our own front door: tailorwaves.com (and www) shows the landing page; the rest lives on the app's address.
  const door = frontDoorRoute(host, path, request.nextUrl.search, process.env.NEXT_PUBLIC_APP_URL);
  if (door && "rewrite" in door) {
    const url = request.nextUrl.clone();
    url.pathname = door.rewrite;
    return NextResponse.rewrite(url);
  }
  if (door && "redirect" in door) return NextResponse.redirect(door.redirect, door.permanent ? 308 : 307);
  if (door) return NextResponse.next();
  // The landing page is open to everyone on the app's address too (previews show it there).
  if (path === LANDING_PATH) return NextResponse.next();
  // The demo and the onboarding preview run without a session or database.
  // /demo?type=mechanic picks which business type the demo shows (remembered in a cookie).
  if (path === "/demo" && request.nextUrl.searchParams.has("type")) {
    const res = NextResponse.redirect(new URL("/demo", request.url));
    res.cookies.set("demo_type", request.nextUrl.searchParams.get("type")!.replace(/[^a-z_]/g, "").slice(0, 30), { path: "/demo", sameSite: "lax" });
    return res;
  }
  if (siteRoute(path) !== path) {
    const url = request.nextUrl.clone();
    url.pathname = siteRoute(path);
    return NextResponse.rewrite(url);
  }
  // A hidden website's private preview link (/s/<slug>?preview=<key>): keep the key in a cookie for
  // that site's pages, so every page and link of the preview works, and show a clean address.
  // The key itself is checked where the site loads (server/site.ts); here it only moves.
  const previewSite = /^\/s\/([a-z0-9][a-z0-9-]{2,39})(\/|$)/.exec(path);
  const previewKey = request.nextUrl.searchParams.get("preview");
  if (previewSite && previewKey && /^[A-Za-z0-9_-]{16,64}$/.test(previewKey)) {
    const clean = request.nextUrl.clone();
    clean.searchParams.delete("preview");
    const res = NextResponse.redirect(clean);
    res.cookies.set("tw_site_preview", previewKey, { path: `/s/${previewSite[1]}`, httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", maxAge: 60 * 60 * 24 * 30 });
    res.headers.set("cache-control", "no-store");
    return res;
  }
  if (path === "/demo" || path.startsWith("/demo/") || path.startsWith("/book/") || path.startsWith("/texts/") || path.startsWith("/s/") || path.startsWith("/d/") || path.startsWith("/c/") || path === "/paid") return NextResponse.next();
  // Terms, privacy and the security contact are for everyone, signed in or not.
  if (path.startsWith("/legal") || path.startsWith("/.well-known/security.txt")) return NextResponse.next();
  // Cron routes (CRON_SECRET) and webhooks (signatures) authenticate themselves, not with a session.
  if (path.startsWith("/api/cron/") || path.startsWith("/api/webhooks/") || path.startsWith("/api/hooks/") || path.startsWith("/api/cal/") || path.startsWith("/api/zapier/") || path === "/api/bugs" || path.startsWith("/api/bugs/") || path.startsWith("/api/test/") || path === "/api/fn/kit" || path === "/api/site/click" || path === "/api/health") return NextResponse.next(); // signed or token, no session
  // Sandbox runtime files for generated components (static, public).
  if (path.startsWith("/sandbox/")) return NextResponse.next();
  // Without Supabase and Clerk configured (local dev), only the demo works.
  if (!isSupabaseConfigured() || !isClerkConfigured()) {
    return NextResponse.redirect(new URL("/demo", request.url));
  }
  return withClerk(request, event);
}

const isAppHost = (host: string, siteDomain?: string) => isAppAddress(host, { appUrl: process.env.NEXT_PUBLIC_APP_URL, siteDomain });

type HostSite = { slug: string; kind: "home" | "landing" | "forward"; domain: string; root: boolean; landing_home?: string | null; forward_to?: string | null };
const hostCache = new Map<string, { at: number; site: HostSite | null }>();

/**
 * Which business site a custom domain belongs to, cached per server instance: a minute for a
 * site, 10 seconds for "none" (so a domain just saved on Website › Domain works almost at once).
 */
async function siteForHost(host: string): Promise<HostSite | null> {
  const hit = hostCache.get(host);
  if (hit && Date.now() - hit.at < (hit.site ? 60_000 : 10_000)) return hit.site;
  if (!isSupabaseConfigured()) return null;
  let site: HostSite | null = null;
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/site_for_host`, {
      method: "POST",
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, "Content-Type": "application/json" },
      body: JSON.stringify({ p_host: host }),
    });
    const rows = res.ok ? ((await res.json()) as HostSite[]) : [];
    site = rows[0] ?? null;
  } catch {
    return null; // not cached: try again on the next request
  }
  if (hostCache.size > 500) hostCache.clear();
  hostCache.set(host, { at: Date.now(), site });
  return site;
}

/** Signed-out visitors go to /login (APIs answer 401). Sign-in pages themselves are open. */
const withClerk = clerkMiddleware(async (auth, request) => {
  const path = request.nextUrl.pathname;
  if (PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`))) return NextResponse.next();
  const { userId } = await auth();
  if (userId) return NextResponse.next();
  // Signed-out visitors to the home page start onboarding rather than a sign-in form.
  if (path === "/") return NextResponse.redirect(new URL("/start", request.url));
  if (path.startsWith("/api/")) {
    return NextResponse.json({ error: { code: "unauthenticated", message: "Sign in first" } }, { status: 401 });
  }
  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = "";
  login.searchParams.set("next", path + request.nextUrl.search);
  return NextResponse.redirect(login);
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sandbox/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
