import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasModelCredentials } from "@/agent/chatFlow";
import { requestCost, type TurnUsage } from "@/agent/usage";
import { FILES_BUCKET, filePathFor, safeFileName } from "@/lib/files";
import { getPublic } from "@/server/seoFetch";
import {
  READING_PROMPT,
  READING_SCHEMA,
  candidateImages,
  cleanReading,
  pickSubpages,
  readPage,
  readingInput,
  siteUrl,
  type Gathered,
  type ModelReading,
  type PageRead,
  type SiteImport,
} from "@/engine/siteImport";

/**
 * Reads an owner's current website on the server: the home page and a few of its own pages
 * (about, services, team, contact), within time and size limits, then a small model call turns
 * the words into a business's details. Public addresses only (the fetcher checks every hop).
 */

/** The cheapest model: reading a few pages is easy, and onboarding runs on a public budget. */
const READ_MODEL = "claude-haiku-5-5";
const PAGE_BYTES = 1_500_000;
const MAX_SUBPAGES = 5;
const TOTAL_MS = 25_000;
/** Reads as a browser, so sites that only answer browsers still answer. */
const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 TailorWavesImport/1.0";

export type ReadFailure = "bad_url" | "unreachable" | "blocked" | "not_html" | "empty";
export type ReadResult = { ok: true; import: SiteImport; cost: number; usage?: TurnUsage; full: boolean; why?: string } | { ok: false; reason: ReadFailure; message: string };

const FAIL: Record<ReadFailure, string> = {
  bad_url: "That doesn’t look like a website address. Try something like yourbusiness.com.",
  unreachable: "I couldn’t reach that website. Check the address, or carry on without it.",
  blocked: "That website didn’t let me read it. You can carry on and fill things in yourself.",
  not_html: "That address isn’t a web page. Try your home page’s address.",
  empty: "That website builds its pages in the browser, so there was nothing I could read. Carry on and fill things in yourself.",
};
const fail = (reason: ReadFailure): ReadResult => ({ ok: false, reason, message: FAIL[reason] });

async function fetchPage(url: string, until: number): Promise<{ page: PageRead; finalUrl: string } | { status: number; type?: string } | null> {
  const left = until - Date.now();
  if (left < 1500) return null;
  try {
    const r = await getPublic(url, { maxBytes: PAGE_BYTES, timeoutMs: Math.min(10_000, left), ua: BROWSER_UA });
    if (r.status >= 400) return { status: r.status, type: r.type };
    if (r.type && !/html|xhtml/i.test(r.type)) return { status: r.status, type: r.type };
    return { page: readPage(r.bytes.toString("utf8"), r.finalUrl), finalUrl: r.finalUrl };
  } catch {
    return null;
  }
}

/**
 * The owner's site, read. `budget` is what this read may spend on the model (0: no model, only
 * the site's own structured data and links are used).
 */
export async function readWebsite(input: string, budget: number): Promise<ReadResult> {
  const url = siteUrl(input);
  if (!url) return fail("bad_url");
  const until = Date.now() + TOTAL_MS;
  const home = await fetchPage(url, until);
  if (!home) return fail("unreachable");
  if (!("page" in home)) return fail(home.status === 401 || home.status === 403 || home.status === 429 ? "blocked" : home.status >= 400 ? "unreachable" : "not_html");
  const pages: PageRead[] = [home.page];
  const more = pickSubpages(home.page.links, home.finalUrl, MAX_SUBPAGES);
  const got = await Promise.all(more.map((u) => fetchPage(u, until)));
  for (const g of got) if (g && "page" in g && !pages.some((p) => p.url === g.finalUrl)) pages.push(g.page);

  const words = pages.reduce((n, p) => n + p.text.length, 0);
  const structured = pages.some((p) => p.jsonLd.length);
  if (words < 200 && !structured) return fail("empty");

  const gathered: Gathered = { home: home.finalUrl, pages, images: candidateImages(pages) };
  let reading: Partial<ModelReading> | null = null;
  let cost = 0;
  let usage: TurnUsage | undefined;
  let why = !hasModelCredentials() ? "no model" : budget <= 0.002 ? `budget ${budget.toFixed(4)}` : "";
  if (!why) {
    try {
      const response = await new Anthropic({ maxRetries: 1, timeout: 30_000 }).messages.create({
        model: READ_MODEL,
        max_tokens: 4000,
        output_config: { format: { type: "json_schema", schema: READING_SCHEMA as unknown as Record<string, unknown> } },
        system: READING_PROMPT,
        messages: [{ role: "user", content: readingInput(gathered) }],
      });
      const c = requestCost(READ_MODEL, response.usage);
      cost = c.costUsd;
      usage = { model: READ_MODEL, requests: 1, inputTokens: c.inputTokens, outputTokens: c.outputTokens, cacheReadTokens: c.cacheReadTokens, cacheWriteTokens: c.cacheWriteTokens, costUsd: c.costUsd };
      if (response.stop_reason !== "end_turn") why = `stopped: ${response.stop_reason}`;
      else {
        const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
        reading = JSON.parse(text) as Partial<ModelReading>;
      }
    } catch (e) {
      console.error("website reading failed", e);
      why = e instanceof Error ? e.message.slice(0, 200) : "model error";
    }
  }
  return { ok: true, import: cleanReading(gathered, reading), cost, ...(usage ? { usage } : {}), full: !!reading, ...(why ? { why } : {}) };
}

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

/**
 * Copies pictures the owner kept from their site into the business's website folder, so the new
 * site never depends on the old one. Each result lines up with `urls`; null where one couldn't be
 * copied (gone, too big, not a picture).
 */
export async function copySitePhotos(db: SupabaseClient, businessId: string, urls: string[]): Promise<({ path: string; name: string } | null)[]> {
  return Promise.all(
    urls.slice(0, 12).map(async (src, i) => {
      try {
        const r = await getPublic(src, { maxBytes: 8_000_000, timeoutMs: 10_000, accept: "image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8", ua: BROWSER_UA });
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
        return { path, name };
      } catch {
        return null;
      }
    }),
  );
}
