import "server-only";
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import zlib from "node:zlib";
import { X509Certificate } from "node:crypto";
import type { Readable } from "node:stream";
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

/** `code`: the network's own error code (ENOTFOUND, ECONNRESET, a certificate error…), or "TIMEOUT". */
export class SeoFetchError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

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
interface GotBytes extends Omit<Got, "body"> {
  bytes: Buffer;
  /** Cut off at the size limit. */
  cut: boolean;
}
/**
 * `browser`: ask the way a browser does (its usual headers, compressed answers), for sites behind
 * firewalls that turn away anything else. `ca`: certificates to trust besides the usual ones (a
 * site's missing intermediate certificate, fetched from the address the site's own certificate gives).
 */
type GetOptions = { maxBytes?: number; timeoutMs?: number; accept?: string; ua?: string; browser?: boolean; ca?: string[]; headers?: Record<string, string> };

const BROWSER_HEADERS = {
  "accept-language": "en-CA,en-US;q=0.9,en;q=0.8",
  "accept-encoding": "gzip, deflate, br",
  "cache-control": "no-cache",
  pragma: "no-cache",
  "upgrade-insecure-requests": "1",
  "sec-fetch-dest": "document",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "none",
  "sec-fetch-user": "?1",
};

function getOnce(u: URL, o: GetOptions = {}): Promise<GotBytes> {
  const max = o.maxBytes ?? MAX_BYTES;
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { "user-agent": o.ua ?? UA, accept: o.accept ?? "text/html,application/xhtml+xml,text/plain,application/xml;q=0.9,*/*;q=0.5", "accept-language": "en", ...(o.browser ? BROWSER_HEADERS : {}), ...(o.headers ?? {}) };
    const opts = { lookup: safeLookup, headers, timeout: o.timeoutMs ?? TIMEOUT_MS, ...(o.ca && u.protocol === "https:" ? { ca: o.ca } : {}) };
    const onRes = (res: http.IncomingMessage) => {
      const status = res.statusCode ?? 0;
      const location = typeof res.headers.location === "string" ? res.headers.location : undefined;
      const robots = [res.headers["x-robots-tag"]].flat().filter(Boolean).join(", ") || undefined;
      const type = typeof res.headers["content-type"] === "string" ? res.headers["content-type"] : undefined;
      if (status >= 300 && status < 400) {
        res.resume();
        return resolve({ status, location, bytes: Buffer.alloc(0), cut: false, robots, type });
      }
      // Compressed answers are unpacked; the size limit counts the unpacked bytes.
      const enc = String(res.headers["content-encoding"] ?? "").trim().toLowerCase();
      const body: Readable = enc === "gzip" || enc === "x-gzip" ? res.pipe(zlib.createGunzip()) : enc === "br" ? res.pipe(zlib.createBrotliDecompress()) : enc === "deflate" ? res.pipe(zlib.createInflate()) : res;
      let size = 0;
      let cut = false;
      let done = false;
      const chunks: Buffer[] = [];
      const finish = () => {
        if (done) return;
        done = true;
        resolve({ status, location, bytes: Buffer.concat(chunks), cut, robots, type });
      };
      body.on("data", (c: Buffer) => {
        if (cut) return;
        size += c.length;
        if (size > max) {
          cut = true;
          res.destroy();
          if (body !== res) body.destroy();
          finish();
          return;
        }
        chunks.push(c);
      });
      body.on("end", finish);
      body.on("close", finish);
      body.on("error", (e) => (chunks.length ? finish() : reject(new SeoFetchError("The website sent a page that couldn't be read.", (e as NodeJS.ErrnoException).code ?? "BAD_BODY"))));
      if (body !== res) res.on("error", reject);
    };
    const req = u.protocol === "https:" ? https.get(u, opts, onRes) : http.get(u, opts, onRes);
    req.on("timeout", () => req.destroy(new SeoFetchError("The website took too long to answer.", "TIMEOUT")));
    req.on("error", (e) => {
      if (e instanceof SeoFetchError) return reject(e);
      const code = (e as NodeJS.ErrnoException).code ?? "NO_ANSWER";
      reject(new SeoFetchError(`The website couldn't be reached (${code}).`, code));
    });
  });
}

/** Certificate errors that mean the site didn't send its whole chain (browsers fill the gap themselves). */
const CHAIN_ERRORS = new Set(["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY", "UNABLE_TO_GET_ISSUER_CERT"]);
const chainCache = new Map<string, string[]>();

/** The "CA Issuers" address in a certificate's access information. */
const issuerUrl = (info: string | Record<string, string[] | undefined> | undefined): string | undefined => {
  if (!info) return undefined;
  if (typeof info === "string") return info.match(/CA Issuers - URI:(\S+)/)?.[1];
  return info["CA Issuers - URI"]?.[0];
};

/**
 * The intermediate certificates a site left out, fetched the way browsers do: its certificate names
 * where its issuer's certificate is published. Up to two levels; nothing is trusted that the usual
 * root certificates don't vouch for (the retry still checks the whole chain).
 */
async function missingIntermediates(host: string, timeoutMs: number): Promise<string[]> {
  const hit = chainCache.get(host);
  if (hit) return hit;
  const leaf = await new Promise<tls.PeerCertificate>((resolve, reject) => {
    const socket = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false, lookup: safeLookup, timeout: timeoutMs }, () => {
      const c = socket.getPeerCertificate(true);
      socket.destroy();
      resolve(c);
    });
    socket.on("timeout", () => socket.destroy(new SeoFetchError("The website took too long to answer.", "TIMEOUT")));
    socket.on("error", reject);
  });
  // The last certificate the site did send.
  let last: tls.DetailedPeerCertificate = leaf as tls.DetailedPeerCertificate;
  for (let i = 0; i < 5 && last.issuerCertificate && last.issuerCertificate !== last && last.issuerCertificate.fingerprint256 !== last.fingerprint256; i++) last = last.issuerCertificate;
  const pems: string[] = [];
  let next = issuerUrl(last.infoAccess as unknown as Record<string, string[]> | undefined);
  for (let level = 0; level < 2 && next; level++) {
    const r = await getPublic(next, { maxBytes: 64_000, timeoutMs, accept: "application/pkix-cert,application/x-x509-ca-cert,*/*" });
    if (r.status !== 200 || !r.bytes.length) break;
    let cert: X509Certificate;
    try {
      cert = new X509Certificate(r.bytes);
    } catch {
      break;
    }
    pems.push(cert.toString());
    if (cert.issuer === cert.subject) break;
    next = issuerUrl(cert.infoAccess);
  }
  if (pems.length) chainCache.set(host, pems);
  return pems;
}

/** GET of a public address, with redirects followed by hand and each hop checked again. */
export async function getPublic(input: string | URL, o: GetOptions = {}): Promise<GotBytes & { finalUrl: string }> {
  let u = typeof input === "string" ? publicUrl(input) : input;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let r: GotBytes;
    try {
      r = await getOnce(u, o);
    } catch (e) {
      // A site that leaves out part of its certificate chain: fetch the missing part and try once more.
      if (!(e instanceof SeoFetchError) || !e.code || !CHAIN_ERRORS.has(e.code) || u.protocol !== "https:" || o.ca) throw e;
      const extra = await missingIntermediates(u.hostname, o.timeoutMs ?? TIMEOUT_MS).catch(() => []);
      if (!extra.length) throw e;
      r = await getOnce(u, { ...o, ca: [...tls.rootCertificates, ...extra] });
    }
    if (r.status >= 300 && r.status < 400 && r.location) {
      u = publicUrl(new URL(r.location, u).toString());
      continue;
    }
    return { ...r, finalUrl: u.toString() };
  }
  throw new SeoFetchError("The website redirects too many times.");
}

/** The same, read as text. */
async function get(input: string | URL): Promise<Got & { finalUrl: string }> {
  const r = await getPublic(input);
  return { status: r.status, location: r.location, robots: r.robots, type: r.type, body: r.bytes.toString("utf8"), finalUrl: r.finalUrl };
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
