import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasModelCredentials } from "@/agent/chatFlow";
import { pricesFor, requestCost } from "@/agent/usage";
import { recordLabel } from "@/engine/blockData";
import { FILL_PROMPT, FILL_SCHEMA, fillInput, readFill, type FillGathered, type FillPhoto, type FillTable, type SiteFill } from "@/engine/siteFill";
import { availableParts, likelyKind, SITE_PARTS, type SiteKind } from "@/engine/siteStart";
import { cityOf } from "@/engine/siteStock";
import { takesBookings } from "@/engine/bookingLinks";
import { FILES_BUCKET, filePathFor, isBusinessFilePath, isImageFile, safeFileName } from "@/lib/files";
import { recordSetupAi, setupAiSpent } from "./publicAi";
import type { Blueprint, Field } from "@/schema/blueprint";
import { listRecords } from "./records";

/**
 * The AI step of website setup: fills a first website from the business's own app (see
 * engine/siteFill). It's free setup for the shop, paid by Tailor Waves, so it never counts toward
 * the shop's AI allowance; it's capped at $2 of AI cost per business, all runs together, and the
 * cost is kept in public_ai_usage (kind "setup", visitor "b_<business id>") for Control center.
 * When the cap is reached, the model fails or there's no model, the setup keeps its starter parts.
 */

/** Words, judgment and a strict answer: the balanced model, a single request per run. */
const FILL_MODEL = "claude-sonnet-5-5";
const MAX_OUTPUT = 6000;

const usd = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return process.env[name]?.trim() && Number.isFinite(v) && v >= 0 ? v : fallback;
};
/** Most one business's website setup may spend on AI, all runs together (Daan, Dec 29: "Max $2 per site at our cost"). */
export const setupCapUsd = () => usd("ONE_SETUP_AI_USD_PER_SITE", 2);
/** Every business together, per day, so a burst of sign-ups can't run up the bill. */
export const setupDailyUsd = () => usd("ONE_SETUP_AI_USD_PER_DAY", 40);

const MAX_TABLES = 12;
const RECORDS_PER_TABLE = 8;
const MAX_PHOTOS = 40;
const TEXT_TYPES = new Set<Field["type"]>(["text", "long_text", "number", "money", "date", "datetime", "choice", "status", "checkbox", "hours"]);
const PEOPLE_TYPES = new Set<Field["type"]>(["email", "phone", "person"]);

const text = (f: Field, v: unknown): string => {
  if (v === undefined || v === null || v === "") return "";
  if ((f.type === "choice" || f.type === "status") && "options" in f) {
    const ids = Array.isArray(v) ? v : [v];
    return ids.map((id) => f.options.find((o) => o.id === id)?.label ?? "").filter(Boolean).join(", ");
  }
  if (f.type === "checkbox") return v ? "yes" : "";
  if (typeof v === "object") return "";
  return String(v).replace(/\s+/g, " ").trim().slice(0, f.type === "long_text" ? 400 : 160);
};

/** A file field's pictures (a video's still frame counts), as path and name. */
const pictures = (v: unknown): { path: string; name: string }[] =>
  (Array.isArray(v) ? v : v ? [v] : []).flatMap((x) => {
    const file = (x ?? {}) as { path?: unknown; name?: unknown; mime?: unknown; poster?: unknown };
    if (typeof file.path !== "string") return [];
    const name = typeof file.name === "string" ? file.name : "picture";
    if (isImageFile({ mime: typeof file.mime === "string" ? file.mime : undefined, name })) return [{ path: file.path, name }];
    return typeof file.poster === "string" ? [{ path: file.poster, name: `${name.replace(/\.[a-z0-9]+$/i, "")} (still)` }] : [];
  });

/**
 * The short summary the AI reads: the business, each table with a few of its newest records
 * (people's tables: the count only; private fields left out) and their pictures by ref.
 */
export async function gatherForFill(db: SupabaseClient, businessId: string, bp: Blueprint, services: string[]): Promise<FillGathered> {
  const ok = availableParts(bp);
  const sc = bp.scheduling;
  // Bookings name clients: their table (and any table of people) is read as a count only.
  const clientField = sc ? bp.tables.find((t) => t.id === sc.bookings.table)?.fields.find((f) => f.id === sc.bookings.client) : undefined;
  const peopleTables = new Set([sc?.bookings.table, clientField?.type === "link" ? clientField.to : undefined].filter((x): x is string => !!x));
  const tables: FillTable[] = [];
  const photos: FillPhoto[] = [];
  for (const t of bp.tables.slice(0, MAX_TABLES)) {
    const people = peopleTables.has(t.id) || t.fields.some((f) => PEOPLE_TYPES.has(f.type));
    const shown = t.fields.filter((f) => !f.sensitive && (TEXT_TYPES.has(f.type) || f.type === "file"));
    let rows: Awaited<ReturnType<typeof listRecords>> = { records: [], total: 0 };
    try {
      rows = await listRecords(db, businessId, { table: t.id, sort: [{ field: "_created_at", dir: "desc" }], limit: people ? 1 : RECORDS_PER_TABLE }, bp);
    } catch (e) {
      console.error("setup fill: records unreadable", t.id, e instanceof Error ? e.message : e);
    }
    if (people) {
      tables.push({ label: t.label, count: rows.total, people: true, fields: [], records: [] });
      continue;
    }
    const records = rows.records.map((r) => {
      const values: Record<string, string> = {};
      const refs: string[] = [];
      for (const f of shown) {
        if (f.type === "file") {
          for (const p of pictures(r.data[f.id])) {
            if (photos.length >= MAX_PHOTOS || !isBusinessFilePath(businessId, p.path)) continue;
            const ref = `p${photos.length + 1}`;
            photos.push({ ref, path: p.path, name: p.name, from: `${t.label}: ${recordLabel(t, r)}` });
            refs.push(ref);
          }
          continue;
        }
        const v = text(f, r.data[f.id]);
        if (v && f.id !== t.primaryField) values[f.label] = v;
      }
      return { title: recordLabel(t, r), values, photos: refs };
    });
    tables.push({ label: t.label, count: rows.total, people: false, fields: shown.map((f) => f.label), records });
  }
  const kinds: SiteKind[] = takesBookings(bp) ? ["bookings", "creator", "shop"] : ["creator", "shop"];
  return {
    business: {
      name: bp.business.name,
      type: bp.business.type.replace(/[_-]+/g, " "),
      ...(cityOf(bp.business.address) ? { town: cityOf(bp.business.address) } : {}),
      ...(bp.business.website ? { website: bp.business.website } : {}),
      socials: bp.business.socials ?? [],
    },
    kinds,
    likely: likelyKind(bp),
    allowed: SITE_PARTS.map((p) => p.id).filter((p) => ok[p]),
    liveServices: !!sc,
    services,
    tables,
    photos,
  };
}

export type FillResult = { ok: true; fill: SiteFill; costUsd: number } | { ok: false; reason: "no_model" | "cap" | "busy" | "failed"; message: string };

/**
 * Fills a first website from the business's app, within the cap. The pictures it picks are copied
 * into the website's own folder, so the site never depends on a record's file (deleting a record
 * keeps the site whole) and the owner sees exactly what visitors will.
 */
export async function fillSiteFromApp(db: SupabaseClient, businessId: string, bp: Blueprint, services: string[]): Promise<FillResult> {
  if (!hasModelCredentials()) return { ok: false, reason: "no_model", message: "The AI isn’t available right now, so the website starts from the usual parts." };
  const gathered = await gatherForFill(db, businessId, bp, services);
  const input = fillInput(gathered);
  // The most this run could cost: every input character as a token (well over), and the full output.
  const [inPrice, outPrice] = pricesFor(FILL_MODEL);
  const worst = (input.length + FILL_PROMPT.length + JSON.stringify(FILL_SCHEMA).length) * (inPrice / 1_000_000) + MAX_OUTPUT * (outPrice / 1_000_000);
  const used = await setupAiSpent(businessId);
  if (!used) return { ok: false, reason: "failed", message: "Couldn’t fill the website from your records just now. It starts from the usual parts." };
  if (used.mine + worst > setupCapUsd()) return { ok: false, reason: "cap", message: "This website has had its AI setup. It starts from the usual parts, and you can change anything on the page." };
  if (used.today + worst > setupDailyUsd()) return { ok: false, reason: "busy", message: "Website setup is busy right now, so it starts from the usual parts. Try filling it again later." };

  let raw: unknown = null;
  let cost = 0;
  try {
    const response = await new Anthropic({ maxRetries: 1, timeout: 120_000 }).messages.create({
      model: FILL_MODEL,
      max_tokens: MAX_OUTPUT,
      output_config: { format: { type: "json_schema", schema: FILL_SCHEMA as unknown as Record<string, unknown> } },
      system: FILL_PROMPT,
      messages: [{ role: "user", content: input }],
    });
    cost = requestCost(FILL_MODEL, response.usage).costUsd;
    console.info(`website setup fill ${businessId}: about ${cost.toFixed(3)} USD, ${gathered.tables.length} tables, ${gathered.photos.length} pictures`);
    if (response.stop_reason === "end_turn") raw = JSON.parse(response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(""));
    else console.error("website setup fill stopped:", response.stop_reason);
  } catch (e) {
    console.error("website setup fill failed", e instanceof Error ? e.message : e);
  } finally {
    await recordSetupAi(businessId, cost);
  }
  const fill = readFill(raw, gathered);
  if (!fill) return { ok: false, reason: "failed", message: "Couldn’t fill the website from your records just now. It starts from the usual parts." };
  return { ok: true, fill: await copyPictures(db, businessId, fill), costUsd: cost };
}

/** The fill's pictures, copied into the website folder (each once); one that can't be copied is left out. */
async function copyPictures(db: SupabaseClient, businessId: string, fill: SiteFill): Promise<SiteFill> {
  const seen = new Map<string, { path: string; name: string } | null>();
  const copy = async (img: { path: string; name: string } | undefined) => {
    if (!img) return undefined;
    if (img.path.split("/")[1] === "site") return img;
    if (!seen.has(img.path)) {
      const name = safeFileName(img.name).slice(0, 120) || "photo";
      const to = filePathFor(businessId, "site", name);
      const { error } = await db.storage.from(FILES_BUCKET).copy(img.path, to);
      if (error) console.error("setup fill: picture not copied", error.message);
      seen.set(img.path, error ? null : { path: to, name: img.name.slice(0, 255) });
    }
    return seen.get(img.path) ?? undefined;
  };
  const items = async <T extends { image?: { path: string; name: string } }>(xs: T[]) =>
    Promise.all(
      xs.map(async (x) => {
        if (!x.image) return x;
        const image = await copy(x.image);
        const { image: _old, ...rest } = x;
        void _old;
        return (image ? { ...rest, image } : rest) as T;
      }),
    );
  const cover = await copy(fill.cover);
  const aboutImage = await copy(fill.filled.aboutImage);
  const gallery = (await Promise.all(fill.gallery.map(copy))).filter((x): x is { path: string; name: string } => !!x);
  const { cover: _c, ...rest } = fill;
  const { aboutImage: _a, ...filled } = fill.filled;
  void _c;
  void _a;
  return {
    ...rest,
    ...(cover ? { cover } : {}),
    gallery,
    lists: { faq: fill.lists.faq, services: await items(fill.lists.services), work: await items(fill.lists.work) },
    filled: { ...filled, ...(aboutImage ? { aboutImage } : {}) },
  };
}
