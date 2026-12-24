import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasModelCredentials } from "@/agent/chatFlow";
import { requestCost, type TurnUsage } from "@/agent/usage";
import { FILES_BUCKET, filePathFor, safeFileName } from "@/lib/files";
import { SeoFetchError, getPublic } from "@/server/seoFetch";
import {
  READING_PROMPT,
  READING_SCHEMA,
  DETAILS_SCHEMA,
  DETAILS_PROMPT,
  candidateImages,
  cleanReading,
  oldSitePages,
  pickSubpages,
  detailLinks,
  readPage,
  readingInput,
  siteUrl,
  type Gathered,
  type ModelReading,
  type OldPage,
  type PageRead,
  type SiteImport,
} from "@/engine/siteImport";
import { imageSize, logoShapeFor } from "@/engine/imageSize";

/**
 * Reads an owner's current website on the server: the home page and a few of its own pages
 * (about, services, team, contact), within time and size limits, then a small model call turns
 * the words into a business's details. Public addresses only (the fetcher checks every hop).
 */

/** The cheapest model: reading a few pages is easy, and onboarding runs on a public budget. */
const READ_MODEL = "claude-haiku-5-5";
const PAGE_BYTES = 1_500_000;
const MAX_SUBPAGES = 7;
/** All the fetching together (the model's reading comes after). */
const TOTAL_MS = 40_000;
const PAGE_MS = 15_000;
/**
 * Reads as a browser, so sites that only answer browsers still answer. Safari first: some site
 * firewalls drop every request that says it's Chrome but doesn't connect like Chrome (a WordPress
 * landscaper's photos never came over that way), then Chrome for the ones that want Chrome.
 */
const BROWSER_UAS = [
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
] as const;
/** A refusal worth asking again as the other browser (the site answered, or hung up, but said no). */
const refused = (e: unknown, status?: number) =>
  status !== undefined ? status === 401 || status === 403 || status === 406 || status === 429 || status === 503 : e instanceof SeoFetchError ? /ECONNRESET|EPIPE|HPE_|NO_ANSWER|EPROTO/.test(e.code ?? "NO_ANSWER") : true;
/**
 * A reading service that opens the page in a real browser, for sites whose firewall turns away
 * everything but browsers (or that only build their page in the browser). Only public pages go
 * there, and what comes back is read like any other page.
 */
const HOSTED_READER = "https://r.jina.ai/";

export type ReadFailure = "bad_url" | "not_found" | "unreachable" | "slow" | "blocked" | "certificate" | "not_html" | "empty";
export type ReadResult = { ok: true; import: SiteImport; cost: number; usage?: TurnUsage; full: boolean; why?: string } | { ok: false; reason: ReadFailure; message: string };

const FAIL: Record<ReadFailure, string> = {
  bad_url: "That doesn’t look like a website address. Try something like yourbusiness.com.",
  not_found: "I couldn’t find a website at that address. Check the spelling, or paste your details below instead.",
  unreachable: "That website didn’t answer when I tried it. It may be down for a moment, so try again, or paste your details below instead.",
  slow: "That website took too long to answer. Try again, or paste your details below instead.",
  blocked: "That website’s security settings stopped me reading it. Paste your details below instead.",
  certificate: "That website’s security certificate has a problem, so I couldn’t read it safely. Paste your details below instead.",
  not_html: "That address isn’t a web page. Try your home page’s address.",
  empty: "That website builds its pages in a way I can’t read. Paste your details below instead.",
};
const fail = (reason: ReadFailure): ReadResult => ({ ok: false, reason, message: FAIL[reason] });

type Fetched = { page: PageRead; finalUrl: string } | { status: number; type?: string } | { error: string };

/** What a failed fetch means, in the few kinds the owner is told about. */
function failureOf(f: Exclude<Fetched, { page: PageRead }>): ReadFailure {
  if ("status" in f) return f.status === 401 || f.status === 403 || f.status === 429 || f.status === 503 ? "blocked" : f.status >= 400 ? "unreachable" : "not_html";
  const c = f.error;
  if (c === "ENOTFOUND" || c === "EAI_AGAIN" || c === "ENODATA") return "not_found";
  if (c === "TIMEOUT" || c === "ETIMEDOUT") return "slow";
  if (/CERT|SELF_SIGNED|ISSUER|LEAF|ALTNAME|TLS|SSL|EPROTO/i.test(c)) return "certificate";
  if (c === "ECONNRESET" || c === "EPIPE" || c === "HPE_INVALID" || c.startsWith("HPE_")) return "blocked";
  return "unreachable";
}

async function fetchPage(url: string, until: number, hosted = false): Promise<Fetched> {
  const left = until - Date.now();
  if (left < 1500) return { error: "TIMEOUT" };
  try {
    const asBrowser = async () => {
      for (const [i, ua] of BROWSER_UAS.entries()) {
        const last = i === BROWSER_UAS.length - 1;
        const wait = Math.min(PAGE_MS, until - Date.now());
        if (wait < 1500) throw new SeoFetchError("TIMEOUT", "TIMEOUT");
        try {
          const r = await getPublic(url, { maxBytes: PAGE_BYTES, timeoutMs: wait, ua, browser: true });
          if (last || !refused(null, r.status)) return r;
        } catch (e) {
          if (last || !refused(e)) throw e;
        }
      }
      throw new SeoFetchError("NO_ANSWER", "NO_ANSWER");
    };
    const r = hosted
      ? await getPublic(`${HOSTED_READER}${url}`, { maxBytes: PAGE_BYTES, timeoutMs: Math.min(PAGE_MS + 10_000, left), accept: "text/html", headers: { "x-return-format": "html", "x-timeout": "15" } })
      : await asBrowser();
    if (r.status >= 400) return { status: r.status, type: r.type };
    const html = r.bytes.toString("utf8");
    if (hosted ? !/<(html|body|div|p)\b/i.test(html) : r.type && !/html|xhtml/i.test(r.type)) return { status: r.status, type: r.type };
    const finalUrl = hosted ? url : r.finalUrl;
    return { page: readPage(html, finalUrl), finalUrl };
  } catch (e) {
    const code = e instanceof SeoFetchError ? (e.code ?? "NO_ANSWER") : e instanceof Error ? e.message.slice(0, 80) : "NO_ANSWER";
    console.error(`website import: ${hosted ? "hosted " : ""}fetch of ${url} failed: ${code}`);
    return { error: code };
  }
}

/** The addresses to try for a site: as typed, with and without www., then plain http. */
export function addressesToTry(url: string): string[] {
  const u = new URL(url);
  const other = new URL(url);
  other.hostname = u.hostname.startsWith("www.") ? u.hostname.slice(4) : `www.${u.hostname}`;
  const list = [u.href, other.href];
  if (u.protocol === "https:") for (const x of [u, other]) list.push(x.href.replace(/^https:/, "http:"));
  return [...new Set(list)];
}

/** The home page: each address in turn, then the hosted reader. The worst failure is kept to explain. */
async function fetchHome(url: string, until: number): Promise<{ home: { page: PageRead; finalUrl: string }; hosted: boolean } | { failure: ReadFailure }> {
  const failures: ReadFailure[] = [];
  for (const a of addressesToTry(url)) {
    const r = await fetchPage(a, until);
    if ("page" in r) return { home: r, hosted: false };
    const f = failureOf(r);
    failures.push(f);
    // A name that doesn't exist won't exist over http either; a page that isn't html is an answer.
    if (f === "not_html") return { failure: f };
    if (f === "not_found" && a !== url && failures.every((x) => x === "not_found")) break;
  }
  const hosted = await fetchPage(url, until + 10_000, true);
  if ("page" in hosted && hosted.page.text.length >= 200) return { home: hosted, hosted: true };
  const order: ReadFailure[] = ["blocked", "certificate", "slow", "unreachable", "not_found"];
  return { failure: order.find((f) => failures.includes(f)) ?? "unreachable" };
}

/** The model's reading of the gathered pages, within the budget. */
/** One request to the reading model with a strict JSON schema; null (and why) when it doesn't come back whole. */
async function askReader(system: string, schema: unknown, input: string, maxTokens: number): Promise<{ out: unknown; cost: number; usage?: TurnUsage; why: string }> {
  try {
    const response = await new Anthropic({ maxRetries: 1, timeout: 90_000 }).messages.create({
      model: READ_MODEL,
      max_tokens: maxTokens,
      output_config: { format: { type: "json_schema", schema: schema as Record<string, unknown> } },
      system,
      messages: [{ role: "user", content: input }],
    });
    const c = requestCost(READ_MODEL, response.usage);
    const usage: TurnUsage = { model: READ_MODEL, requests: 1, inputTokens: c.inputTokens, outputTokens: c.outputTokens, cacheReadTokens: c.cacheReadTokens, cacheWriteTokens: c.cacheWriteTokens, costUsd: c.costUsd };
    if (response.stop_reason !== "end_turn") {
      console.error("website reading stopped:", response.stop_reason);
      return { out: null, cost: c.costUsd, usage, why: `stopped: ${response.stop_reason}` };
    }
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return { out: JSON.parse(text), cost: c.costUsd, usage, why: "" };
  } catch (e) {
    console.error("website reading failed", e);
    return { out: null, cost: 0, why: e instanceof Error ? e.message.slice(0, 200) : "model error" };
  }
}

const addUsage = (a: TurnUsage | undefined, b: TurnUsage | undefined): TurnUsage | undefined =>
  !a ? b : !b ? a : { ...a, requests: a.requests + b.requests, inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens, cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens, cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens, costUsd: a.costUsd + b.costUsd };

/**
 * The model's reading of the gathered pages: the site as a whole, and (in a request of its own,
 * alongside) the pages about one person or treatment. Losing the second never loses the first.
 */
async function readGathered(gathered: Gathered, budget: number): Promise<{ reading: Partial<ModelReading> | null; cost: number; usage?: TurnUsage; why: string }> {
  const why = !hasModelCredentials() ? "no model" : budget <= 0.002 ? `budget ${budget.toFixed(4)}` : "";
  if (why) return { reading: null, cost: 0, why };
  const detailPages = gathered.details?.length ? gathered.pages.filter((p) => gathered.details!.some((d) => d.href.replace(/\/+$/, "") === p.url.replace(/\/+$/, ""))) : [];
  const [main, more] = await Promise.all([
    askReader(READING_PROMPT, READING_SCHEMA, readingInput({ ...gathered, pages: gathered.pages.filter((p) => !detailPages.includes(p)) }, 36_000), 8000),
    detailPages.length ? askReader(DETAILS_PROMPT, DETAILS_SCHEMA, readingInput({ ...gathered, pages: detailPages }, 40_000), 10_000) : Promise.resolve(null),
  ]);
  if (more && !more.out) console.error("website reading: person and treatment pages:", more.why);
  const reading = main.out ? ({ ...(main.out as Partial<ModelReading>), ...(more?.out ? { details: (more.out as { details?: ModelReading["details"] }).details ?? [] } : {}) }) : null;
  return { reading, cost: main.cost + (more?.cost ?? 0), usage: addUsage(main.usage, more?.usage), why: main.why };
}

/**
 * The owner's site, read. `budget` is what this read may spend on the model (0: no model, only
 * the site's own structured data and links are used).
 */
export async function readWebsite(input: string, budget: number): Promise<ReadResult> {
  const url = siteUrl(input);
  if (!url) return fail("bad_url");
  const until = Date.now() + TOTAL_MS;
  const got = await fetchHome(url, until);
  if ("failure" in got) return fail(got.failure);
  const { home, hosted } = got;
  const pages: PageRead[] = [home.page];
  const more = pickSubpages(home.page.links, home.finalUrl, MAX_SUBPAGES);
  // Pages about each person and treatment in the menu's drop-downs (a practitioner's own page).
  const details = detailLinks(home.page);
  const extra = details.map((d) => d.href).filter((u) => !more.includes(u));
  const subs = await Promise.all([...more, ...extra].map((u) => fetchPage(u, until, hosted)));
  for (const g of subs) if ("page" in g && !pages.some((p) => p.url === g.finalUrl)) pages.push(g.page);

  const words = pages.reduce((n, p) => n + p.text.length, 0);
  const structured = pages.some((p) => p.jsonLd.length);
  if (words < 200 && !structured) return fail("empty");

  const gathered: Gathered = { home: home.finalUrl, pages, images: candidateImages(pages, 80), ...(details.length ? { details } : {}) };
  const { reading, cost, usage, why } = await readGathered(gathered, budget);
  return { ok: true, import: cleanReading(gathered, reading), cost, ...(usage ? { usage } : {}), full: !!reading, ...(why ? { why } : {}) };
}

/**
 * The pages in the site's own menu, read again without the model (a reading kept from before pages
 * were read, or one whose menu didn't come through). Empty when the site can't be read now.
 */
export async function readSiteMenu(input: string): Promise<OldPage[]> {
  const url = siteUrl(input);
  if (!url) return [];
  const until = Date.now() + 20_000;
  for (const a of addressesToTry(url).slice(0, 2)) {
    const r = await fetchPage(a, until);
    if (!("page" in r)) continue;
    const more = pickSubpages(r.page.links, r.finalUrl, MAX_SUBPAGES);
    const subs = await Promise.all(more.map((u) => fetchPage(u, until)));
    return oldSitePages(r.page, [r.page, ...subs.flatMap((g) => ("page" in g ? [g.page] : []))]);
  }
  return [];
}

/**
 * Words the owner pasted (their services, team, hours, about) when their site couldn't be read,
 * read the same way as a page of their site. `url`: the site they typed, kept as where it's from.
 */
export async function readPastedText(input: string, text: string, budget: number): Promise<ReadResult> {
  const url = siteUrl(input);
  if (!url) return fail("bad_url");
  const clean = String(text ?? "").slice(0, 30_000).trim();
  if (clean.length < 30) return { ok: false, reason: "empty", message: "Paste a bit more: your services, team, hours or a few lines about the business." };
  const escaped = clean.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const page = readPage(`<html><body><main>${escaped.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("")}</main></body></html>`, url);
  const gathered: Gathered = { home: url, pages: [page], images: [] };
  const { reading, cost, usage, why } = await readGathered(gathered, budget);
  if (!reading) return { ok: false, reason: "empty", message: "I couldn’t read what you pasted just now. Try again in a minute, or carry on and fill things in yourself." };
  return { ok: true, import: cleanReading(gathered, reading), cost, ...(usage ? { usage } : {}), full: true, ...(why ? { why } : {}) };
}

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

/**
 * Copies pictures the owner kept from their site into the business's website folder, so the new
 * site never depends on the old one. Each result lines up with `urls`; null where one couldn't be
 * copied (gone, too big, not a picture).
 */
/** A picture from the owner's site, asked for as each browser in turn until one is answered. */
export async function fetchImage(src: string, maxBytes = 8_000_000) {
  const referer = (() => {
    try {
      return `${new URL(src).origin}/`;
    } catch {
      return undefined;
    }
  })();
  for (const [i, ua] of BROWSER_UAS.entries()) {
    const last = i === BROWSER_UAS.length - 1;
    try {
      const r = await getPublic(src, { maxBytes, timeoutMs: 10_000, accept: "image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8", ua, ...(referer ? { headers: { referer } } : {}) });
      if (last || !refused(null, r.status)) return r;
    } catch (e) {
      if (last || !refused(e)) throw e;
    }
  }
  throw new SeoFetchError("NO_ANSWER", "NO_ANSWER");
}

/** A copied picture: where it is now, and (when it could be read) whether it's wide, for a logo. */
export type CopiedPhoto = { path: string; name: string; shape?: "wide" | "square"; width?: number; height?: number };

export async function copySitePhotos(db: SupabaseClient, businessId: string, urls: string[]): Promise<(CopiedPhoto | null)[]> {
  // A few at a time: small sites' hosts turn away a burst of 40 at once.
  const list = urls.slice(0, 40);
  const out: (CopiedPhoto | null)[] = new Array(list.length).fill(null);
  let next = 0;
  const one = async (src: string, i: number): Promise<CopiedPhoto | null> => {
    try {
      const r = await fetchImage(src);
      const type = (r.type ?? "").split(";")[0].trim().toLowerCase();
      const ext = IMAGE_TYPES[type];
      if (r.status !== 200 || r.cut || !ext || r.bytes.length < 500) return null;
      const base = safeFileName(decodeURIComponent(new URL(r.finalUrl).pathname.split("/").pop() ?? "").replace(/\.[a-z0-9]+$/i, "")) || `photo-${i + 1}`;
      const name = `${base.slice(0, 80)}.${ext}`;
      const path = filePathFor(businessId, "site", name);
      const { error } = await db.storage.from(FILES_BUCKET).upload(path, r.bytes, { contentType: type });
      if (error) {
        console.error("site photo copy:", error.message);
        return null;
      }
      const size = imageSize(r.bytes);
      const shape = logoShapeFor(size);
      return { path, name, ...(shape ? { shape } : {}), ...(size ? { width: size.width, height: size.height } : {}) };
    } catch {
      return null;
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(6, list.length) }, async () => {
      while (next < list.length) {
        const k = next++;
        out[k] = await one(list[k], k);
      }
    }),
  );
  return out;
}

/** One page of the owner's own (old) website as the assistant reads it: its words with pictures in place, its pictures, menu and booking links. */
export type OldSitePage = { url: string; title: string; text: string; pictures: { url: string; alt: string }[]; menu: { url: string; label: string; under?: string }[]; booking_links: string[] } | { error: string };

/**
 * A page of the business's own website (`site`: its address; `page`: a path or address on it, the
 * home page when empty). Only that site's pages are read, never another site.
 */
export async function readOldSitePage(site: string, page?: string): Promise<OldSitePage> {
  const root = siteUrl(site);
  if (!root) return { error: "The business has no website address saved." };
  let url: URL;
  try {
    url = new URL(page?.trim() || "/", root);
  } catch {
    return { error: "That isn't an address on their website." };
  }
  const home = new URL(root);
  const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
  if (bare(url.hostname) !== bare(home.hostname) || (url.protocol !== "https:" && url.protocol !== "http:")) return { error: `Only pages of their own website (${home.hostname}) can be read.` };
  const r = await fetchPage(url.href, Date.now() + 25_000);
  if (!("page" in r)) return { error: `The page couldn't be read (${"error" in r ? r.error : `status ${r.status}`}).` };
  const p = r.page;
  const text = (p.marked ?? p.text).replace(/\[\[img:([^\]\s]+)\]\]/g, "[picture: $1]").slice(0, 14_000);
  return {
    url: r.finalUrl,
    title: p.title,
    text,
    pictures: p.images.slice(0, 40).map((im) => ({ url: im.src, alt: im.alt })),
    menu: (p.nav ?? []).map((n) => ({ url: n.href, label: n.label, ...(n.group ? { under: n.group } : {}) })),
    booking_links: [...new Set([...(p.ownBookings ?? []), ...p.bookings])].slice(0, 12),
  };
}
