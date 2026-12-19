import "server-only";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantDb } from "@/lib/supabase/tenant";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { bearerToken } from "@/mcp/tokens";
import { RecordError } from "@/engine/records";
import { log } from "@/lib/log";
import { verifyToken } from "./mcp";
import { allow } from "./rateLimit";
import { getCurrentBlueprint } from "./blueprints";
import { ZapierInputError, linkedIds, recordName } from "@/integrations/zapier";
import type { Blueprint, Table } from "@/schema/blueprint";
import type { RecordRow } from "@/schema/records";

/**
 * The Zapier API's door: a Tailor Waves key (one_…, made under Settings › Integrations › Zapier)
 * names the business and the owner or admin it acts for. Everything after runs on a client
 * locked to that business. Writes are labelled "mcp" (an app connection) in the activity log,
 * and they start the business's automations like any other change.
 */

export const ZAPIER_LIMIT = { limit: 300, windowSeconds: 60 };

export interface ZapierCaller {
  businessId: string;
  userId: string;
  db: SupabaseClient;
  bp: Blueprint;
}

export class ZapierAuthError extends Error {}
export class ZapierRateError extends Error {}

/** Zapier sends the key as a bearer token; `X-API-Key` works too (handy with curl). */
function keyFrom(req: Request): string | null {
  const header = req.headers.get("x-api-key");
  if (header) return bearerToken(`Bearer ${header.trim()}`);
  return bearerToken(req.headers.get("authorization"));
}

export async function zapierCaller(req: Request): Promise<ZapierCaller> {
  if (!isSupabaseConfigured()) throw new ZapierAuthError("Tailor Waves isn’t set up on this server.");
  const key = keyFrom(req);
  if (!key) throw new ZapierAuthError("Paste the key from Tailor Waves (Settings › Integrations › Zapier). It starts with one_.");
  const owner = await verifyToken(createAdminClient("mcp"), key);
  if (!owner) throw new ZapierAuthError("That key doesn’t work any more. Make a new one in Tailor Waves under Settings › Integrations › Zapier.");
  const db = tenantDb(owner.businessId, "mcp");
  if (!(await allow(db, owner.businessId, "zapier", ZAPIER_LIMIT))) throw new ZapierRateError("Too many requests from Zapier: try again in a minute.");
  const bp = await getCurrentBlueprint(db, owner.businessId);
  return { businessId: owner.businessId, userId: owner.userId, db, bp };
}

/** Names of the records these rows link to, in one query. */
export async function linkNames(c: ZapierCaller, table: Table, rows: RecordRow[]): Promise<Map<string, string | null>> {
  const ids = linkedIds(table, rows).filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 500);
  const out = new Map<string, string | null>();
  if (!ids.length) return out;
  const { data } = await c.db.from("records").select("id, table_id, data").eq("business_id", c.businessId).in("id", ids);
  for (const r of data ?? []) out.set(r.id as string, recordName(c.bp.tables.find((t) => t.id === r.table_id), (r.data ?? {}) as Record<string, unknown>));
  return out;
}

/** Errors as Zapier shows them: a plain `message`, and the right status (401 asks to reconnect). */
export function zapierError(e: unknown, table?: Table) {
  if (e instanceof ZapierAuthError) return NextResponse.json({ message: e.message }, { status: 401 });
  if (e instanceof ZapierRateError) return NextResponse.json({ message: e.message }, { status: 429, headers: { "retry-after": "60" } });
  if (e instanceof ZapierInputError) return NextResponse.json({ message: e.message }, { status: 400 });
  if (e instanceof RecordError) {
    if (e.code === "needs_confirmation") return NextResponse.json({ message: "Changing a price or amount isn’t done from Zapier. Change it in Tailor Waves." }, { status: 400 });
    const label = (id: string) => table?.fields.find((f) => f.id === id)?.label ?? id;
    const fields = e.fieldErrors.length ? ` (${e.fieldErrors.map((f) => `${label(f.field)}: ${f.message}`).join("; ")})` : "";
    return NextResponse.json({ message: `${e.message}${fields}` }, { status: e.code === "not_found" ? 404 : 400 });
  }
  // A refusal worded for the owner (a unique field, a locked business) is still worth showing.
  if (e instanceof Error && /already|locked|paused|plan/i.test(e.message)) return NextResponse.json({ message: e.message }, { status: 400 });
  log.error("zapier.failed", {}, e);
  return NextResponse.json({ message: "Something went wrong in Tailor Waves. Try again in a minute." }, { status: 500 });
}
