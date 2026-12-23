import "server-only";
import http from "node:http";
import https from "node:https";
import { lookup as dnsLookup } from "node:dns";
import { isIP, type LookupFunction } from "node:net";
import type { FetchedPage } from "@/engine/seo";

/**
 * Fetches a public web page for the SEO checkup, the way a search engine would. Only public
 * addresses: http(s) on the usual ports, never a private, local or cloud-internal IP (checked on
 * every connection, redirects included, so a domain can't point us inside the network).
 */

const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 4;
const UA = "Mozilla/5.0 (compatible; TailorWavesSEOCheck/1.0; +https://tailorwaves.com)";

export class SeoFetchError extends Error {}

/** True for addresses that aren't on the public internet (private, loopback, link-local, CGNAT, multicast…). */
export function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return s === "::" || s === "::1" || /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || /^ff/.test(s) || s.startsWith("64:ff9b:") || s.startsWith("2001:db8");
  }
  return true;
}

/** A clean public http(s) address, or an error saying why not. */
export function publicUrl(input: string): URL {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    throw new SeoFetchError("That isn't a web address.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new SeoFetchError("Only http and https addresses can be checked.");
  if (u.username || u.password) throw new SeoFetchError("Addresses with a user name or password can't be checked.");
  if (u.port && u.port !== "80" && u.port !== "443") throw new SeoFetchError("Only addresses on the usual web ports can be checked.");
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(host) ? isPrivateIp(host) : !host.includes(".") || /(^|\.)(localhost|local|internal|localdomain|home|lan|corp)$/.test(host)) throw new SeoFetchError("Only public websites can be checked.");
  u.hash = "";
  return u;
}

/** DNS lookup that refuses any private address, used by the socket itself (no gap for a second answer). */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, list) => {
    if (err) return callback(err, "", 4);
    if (!list.length || list.some((a) => isPrivateIp(a.address))) return callback(new SeoFetchError("Only public websites can be checked."), "", 4);
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

interface Got {
  status: number;
  location?: string;
  body: string;
  robots?: string;
  type?: string;
}

function getOnce(u: URL): Promise<Got> {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.get(u, { lookup: safeLookup, headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,text/plain,application/xml;q=0.9,*/*;q=0.5", "accept-language": "en" }, timeout: TIMEOUT_MS }, (res) => {
      const status = res.statusCode ?? 0;
      const location = typeof res.headers.location === "string" ? res.headers.location : undefined;
      const robots = [res.headers["x-robots-tag"]].flat().filter(Boolean).join(", ") || undefined;
      const type = typeof res.headers["content-type"] === "string" ? res.headers["content-type"] : undefined;
      if (status >= 300 && status < 400) {
        res.resume();
        return resolve({ status, location, body: "", robots, type });
      }
      let size = 0;
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BYTES) {
          res.destroy();
          return;
        }
        chunks.push(c);
      });
      res.on("close", () => resolve({ status, location, body: Buffer.concat(chunks).toString("utf8"), robots, type }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new SeoFetchError("The website took too long to answer.")));
    req.on("error", (e) => reject(e instanceof SeoFetchError ? e : new SeoFetchError(`The website couldn't be reached (${(e as NodeJS.ErrnoException).code ?? "no answer"}).`)));
  });
}

/** GET with redirects followed by hand, each hop checked again. */
async function get(input: string | URL): Promise<Got & { finalUrl: string }> {
  let u = typeof input === "string" ? publicUrl(input) : input;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const r = await getOnce(u);
    if (r.status >= 300 && r.status < 400 && r.location) {
      u = publicUrl(new URL(r.location, u).toString());
      continue;
    }
    return { ...r, finalUrl: u.toString() };
  }
  throw new SeoFetchError("The website redirects too many times.");
}

/** The page plus its host's robots.txt and sitemap, as the checkup needs them. */
export async function fetchForSeo(input: string): Promise<FetchedPage> {
  const start = Date.now();
  const page = await get(input);
  const ms = Date.now() - start;
  if (page.type && !/html|xml|text\/plain/i.test(page.type) && page.status < 400) throw new SeoFetchError("That address isn't a web page.");
  const origin = new URL(page.finalUrl).origin;
  const robots = await get(`${origin}/robots.txt`).catch(() => null);
  const robotsTxt = robots && robots.status === 200 && !/html/i.test(robots.type ?? "") ? robots.body.slice(0, 50_000) : null;
  const named = robotsTxt?.match(/^\s*sitemap:\s*(\S+)/im)?.[1];
  const sitemapAt = named && /^https?:\/\//i.test(named) ? named : `${origin}/sitemap.xml`;
  const sitemap = await get(sitemapAt)
    .then((r) => r.status === 200 && /<(urlset|sitemapindex)\b/i.test(r.body))
    .catch(() => false);
  return { url: input, finalUrl: page.finalUrl, status: page.status, html: page.body, robotsHeader: page.robots ?? null, ms, robotsTxt, sitemap };
}

/**
 * A public file's bytes (a picture an AI app links to), with the same rules as the page fetch:
 * public addresses only, checked on every connection and redirect. `cut` when it's over `maxBytes`.
 */
export async function getPublicBytes(input: string, o: { maxBytes: number; timeoutMs?: number; accept?: string }): Promise<{ status: number; type?: string; bytes: Buffer; cut: boolean; finalUrl: string }> {
  let u = publicUrl(input);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const r = await new Promise<{ status: number; location?: string; type?: string; bytes: Buffer; cut: boolean }>((resolve, reject) => {
      const mod = u.protocol === "https:" ? https : http;
      const headers = { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", accept: o.accept ?? "image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8", "accept-language": "en" };
      const req = mod.get(u, { lookup: safeLookup, headers, timeout: o.timeoutMs ?? 15_000 }, (res) => {
        const status = res.statusCode ?? 0;
        const location = typeof res.headers.location === "string" ? res.headers.location : undefined;
        const type = typeof res.headers["content-type"] === "string" ? res.headers["content-type"] : undefined;
        if (status >= 300 && status < 400) {
          res.resume();
          return resolve({ status, location, type, bytes: Buffer.alloc(0), cut: false });
        }
        let size = 0;
        let cut = false;
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > o.maxBytes) {
            cut = true;
            res.destroy();
            return;
          }
          chunks.push(c);
        });
        res.on("close", () => resolve({ status, location, type, bytes: Buffer.concat(chunks), cut }));
        res.on("error", (e) => (cut ? resolve({ status, location, type, bytes: Buffer.concat(chunks), cut }) : reject(e)));
      });
      req.on("timeout", () => req.destroy(new SeoFetchError("The website took too long to answer.")));
      req.on("error", (e) => reject(e instanceof SeoFetchError ? e : new SeoFetchError(`The website couldn't be reached (${(e as NodeJS.ErrnoException).code ?? "no answer"}).`)));
    });
    if (r.status >= 300 && r.status < 400 && r.location) {
      u = publicUrl(new URL(r.location, u).toString());
      continue;
    }
    return { status: r.status, type: r.type, bytes: r.bytes, cut: r.cut, finalUrl: u.toString() };
  }
  throw new SeoFetchError("The website redirects too many times.");
}
