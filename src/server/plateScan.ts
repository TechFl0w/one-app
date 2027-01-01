import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasModelCredentials } from "@/agent/chatFlow";
import { ALLOWANCE_USED_TEXT } from "@/agent/models";
import { requestCost } from "@/agent/usage";
import { PLATE_PROMPT, PLATE_SCHEMA, cleanVin, fillFromScan, looksLikeVin, readPlateAnswer, readVpic, scanTargets, type ScanResult, type VinDecode } from "@/engine/plateScan";
import type { Blueprint } from "@/schema/blueprint";
import { aiAllowanceLeft, logUsage } from "./ownerChat";

/**
 * Scan a plate (see engine/plateScan): the AI reads a VIN or serial plate from a photo, and a road
 * VIN is decoded by NHTSA's free vPIC service. Nothing is saved here: the form shows the values and
 * the owner saves them. The AI call counts toward the shop's AI allowance like the assistant does
 * (well under a cent a photo).
 */

/** Reading characters off a worn plate: the balanced model, one short request. */
const PLATE_MODEL = "claude-sonnet-5-5";
const MAX_OUTPUT = 1500;
const MAX_IMAGE_BYTES = 3_500_000;
const VPIC = "https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues";

const fail = (message: string, code = "invalid") => Object.assign(new Error(message), { code });

/** vPIC's decode of a road VIN, or null when it can't be reached or knows nothing (the scan still fills what the plate shows). */
export async function decodeVin(vin: string, year?: number | null): Promise<VinDecode | null> {
  try {
    const url = `${VPIC}/${encodeURIComponent(vin)}?format=json${year ? `&modelyear=${year}` : ""}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
    if (!res.ok) return null;
    return readVpic(await res.json());
  } catch (e) {
    console.error("vin decode failed", e instanceof Error ? e.message : e);
    return null;
  }
}

export async function scanPlate(supabase: SupabaseClient, businessId: string, bp: Blueprint, tableId: string, image: { data: string; mime: string }): Promise<ScanResult> {
  const t = bp.tables.find((x) => x.id === tableId);
  const fields = (t?.fields ?? []).map((f) => ({ id: f.id, label: f.label, type: f.type, ...("options" in f ? { options: f.options } : {}) }));
  const targets = t ? scanTargets(fields) : null;
  if (!targets) throw fail("This list has no VIN or serial number field to fill.");
  if (!["image/jpeg", "image/png", "image/webp"].includes(image.mime)) throw fail("Send a photo (JPEG, PNG or WebP).");
  if (!/^[A-Za-z0-9+/=]+$/.test(image.data) || image.data.length * 0.75 > MAX_IMAGE_BYTES) throw fail("That photo is too large. Try again; the app shrinks it first.");
  if (!hasModelCredentials()) throw fail("Plate scanning isn’t available right now. Type the number in instead.", "unavailable");
  const left = await aiAllowanceLeft(supabase, businessId);
  if (left.left <= 0) throw fail(ALLOWANCE_USED_TEXT, "allowance_used");

  let raw: unknown = null;
  let cost: ReturnType<typeof requestCost> | null = null;
  try {
    const response = await new Anthropic({ maxRetries: 1, timeout: 60_000 }).messages.create({
      model: PLATE_MODEL,
      max_tokens: MAX_OUTPUT,
      output_config: { effort: "low", format: { type: "json_schema", schema: PLATE_SCHEMA as unknown as Record<string, unknown> } },
      system: PLATE_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: image.mime as "image/jpeg" | "image/png" | "image/webp", data: image.data } },
            { type: "text", text: "Read this plate." },
          ],
        },
      ],
    });
    cost = requestCost(PLATE_MODEL, response.usage);
    if (response.stop_reason === "end_turn") raw = JSON.parse(response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(""));
    else console.error("plate scan stopped:", response.stop_reason);
  } catch (e) {
    console.error("plate scan failed", e instanceof Error ? e.message : e);
  } finally {
    if (cost) await logUsage(supabase, businessId, { model: PLATE_MODEL, requests: 1, ...cost });
  }
  if (raw === null) throw fail("Couldn’t read the plate just now. Try again, or type the number in.", "error");
  const plate = readPlateAnswer(raw);
  // A 17-character road VIN: tidy the usual misreads, then ask vPIC what the maker filed.
  let decoded: VinDecode | null = null;
  if (plate.identifierKind === "vin") {
    const vin = cleanVin(plate.identifier);
    if (looksLikeVin(vin)) {
      plate.identifier = vin;
      decoded = await decodeVin(vin, plate.year);
    }
  }
  return fillFromScan(targets, fields, plate, decoded);
}
