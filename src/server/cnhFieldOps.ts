import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { alertConnectionBroken } from "./connectionAlerts";
import { getCurrentBlueprint } from "./blueprints";
import { createRecord } from "./records";
import {
  cnhConfigured,
  cnhEnv,
  cnhGet,
  CnhError,
  exchangeCode,
  farmTables,
  machinesFrom,
  planMachines,
  refreshAccess,
  revokeRefresh,
  whoAmI,
  type CnhEnv,
} from "@/integrations/cnhFieldOps";

/**
 * CNH FieldOps for a farm: one FieldOps account per business. Connecting keeps a refresh token in
 * Vault; "Bring in machines" adds the farm's Case IH / New Holland machines to Equipment (matched by
 * serial or VIN, so nothing doubles up) and a new hours reading where the meter went up.
 * Farm records are never overwritten or deleted by a sync.
 */

type Conn = { business_id: string; environment: CnhEnv; account_name: string | null; access_token: string | null; expires_at: string | null; status: string };

const now = () => new Date().toISOString();
const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
/** Must match the callback address saved on the app in CNH's Developer Portal, exactly. */
export const cnhRedirectUri = (origin = appUrl()) => `${origin}/api/integrations/cnh/callback`;

/**
 * Where FieldOps lists the farm's machines (ISO 15143-3 fleet snapshot). To check against the
 * endpoint list in CNH's portal before this goes live.
 */
export const FLEET_PATH = process.env.CNH_FLEET_PATH || "/Fleet/1";

type State = { businessId: string; userId: string; origin: string };
/** The sign-in round trip carries who is connecting which business, signed so it can't be swapped. */
export function signState(v: State): string {
  const body = Buffer.from(JSON.stringify({ ...v, at: Date.now() })).toString("base64url");
  const sig = createHmac("sha256", process.env.CNH_CLIENT_SECRET ?? "").update(body).digest("base64url");
  return `${body}.${sig}`;
}
export function readState(state: string): State | null {
  const [body, sig] = state.split(".");
  if (!body || !sig || !process.env.CNH_CLIENT_SECRET) return null;
  const want = createHmac("sha256", process.env.CNH_CLIENT_SECRET).update(body).digest("base64url");
  if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as State & { at: number };
    return Date.now() - v.at < 15 * 60_000 ? { businessId: v.businessId, userId: v.userId, origin: v.origin } : null;
  } catch {
    return null;
  }
}

/** After CNH's sign-in: keep the tokens and who signed in. */
export async function connectCnh(db: SupabaseClient, v: { businessId: string; userId: string; code: string; redirectUri: string }): Promise<{ account: string | null }> {
  const env = cnhEnv();
  const t = await exchangeCode(v.code, v.redirectUri, env);
  if (!t.refresh_token) throw new CnhError("no_offline_access");
  const who = await whoAmI(t.access_token, env);
  const row = {
    business_id: v.businessId,
    environment: env,
    account_id: who.id,
    account_name: who.name,
    account_email: who.email,
    access_token: t.access_token,
    expires_at: new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString(),
    status: "ok",
    last_error: null,
    last_sync_error: null,
    connected_by: v.userId,
    updated_at: now(),
  };
  const { error } = await db.from("cnh_connections").upsert(row, { onConflict: "business_id" });
  if (error) throw new Error(`Couldn’t save the connection: ${error.message}`);
  const { error: e2 } = await db.rpc("set_cnh_token", { p_business_id: v.businessId, p_token: t.refresh_token });
  if (e2) throw new Error(`Couldn’t keep the FieldOps access safely: ${e2.message}`);
  return { account: who.name ?? who.email };
}

/** Removes the connection here and tells CNH to stop the access. Farm records stay as they are. */
export async function disconnectCnh(db: SupabaseClient, businessId: string) {
  const { data: refresh } = await db.rpc("cnh_token", { p_business_id: businessId });
  const { data: c } = await db.from("cnh_connections").select("environment").eq("business_id", businessId).maybeSingle();
  if (typeof refresh === "string" && refresh) await revokeRefresh(refresh, (c?.environment as CnhEnv) ?? cnhEnv());
  await db.from("cnh_connections").delete().eq("business_id", businessId);
}

async function connection(db: SupabaseClient, businessId: string): Promise<Conn | null> {
  const { data } = await db.from("cnh_connections").select("business_id, environment, account_name, access_token, expires_at, status").eq("business_id", businessId).maybeSingle();
  return (data as Conn | null) ?? null;
}

async function markBroken(db: SupabaseClient, c: Conn, why: string) {
  if (c.status !== "ok") return;
  c.status = "error";
  await db.from("cnh_connections").update({ status: "error", last_error: why, updated_at: now() }).eq("business_id", c.business_id);
  await alertConnectionBroken(db, c.business_id, "cnh", c.account_name);
}

/** A working access token: the stored one, or a fresh one. Access removed at CNH marks the connection. */
async function token(db: SupabaseClient, c: Conn): Promise<string> {
  if (c.access_token && c.expires_at && Date.parse(c.expires_at) > Date.now()) return c.access_token;
  const { data: refresh, error } = await db.rpc("cnh_token", { p_business_id: c.business_id });
  if (error || typeof refresh !== "string" || !refresh) {
    await markBroken(db, c, "The saved FieldOps access is missing — connect again");
    throw new CnhError("FieldOps access is missing — connect again", true);
  }
  try {
    const t = await refreshAccess(refresh, c.environment);
    const expires = new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString();
    await db.from("cnh_connections").update({ access_token: t.access_token, expires_at: expires, updated_at: now() }).eq("business_id", c.business_id);
    // Auth0 can rotate refresh tokens: keep the new one.
    if (t.refresh_token && t.refresh_token !== refresh) await db.rpc("set_cnh_token", { p_business_id: c.business_id, p_token: t.refresh_token });
    c.access_token = t.access_token;
    c.expires_at = expires;
    return t.access_token;
  } catch (e) {
    if (e instanceof CnhError && e.revoked) await markBroken(db, c, "FieldOps access was removed — connect again");
    throw e;
  }
}

export interface CnhStatus {
  ok: boolean;
  environment: CnhEnv;
  account: string | null;
  error: string | null;
  syncedAt: string | null;
  syncError: string | null;
  lastSync: { machinesAdded?: number; machinesMatched?: number; hoursAdded?: number };
}

/** For Settings › Integrations: how the connection is doing (never the token). */
export async function cnhStatus(db: SupabaseClient, businessId: string): Promise<CnhStatus | null> {
  const { data: c } = await db.from("cnh_connections").select("status, environment, account_name, account_email, last_error, last_synced_at, last_sync_error, last_sync").eq("business_id", businessId).maybeSingle();
  if (!c) return null;
  return {
    ok: c.status === "ok",
    environment: c.environment as CnhEnv,
    account: (c.account_name as string | null) ?? (c.account_email as string | null),
    error: c.last_error as string | null,
    syncedAt: c.last_synced_at as string | null,
    syncError: c.last_sync_error as string | null,
    lastSync: (c.last_sync ?? {}) as CnhStatus["lastSync"],
  };
}

/** Whether this business has the Farm Hub tables a FieldOps sync writes to. */
export async function hasFarmTables(db: SupabaseClient, businessId: string): Promise<boolean> {
  const bp = await getCurrentBlueprint(db, businessId).catch(() => null);
  return !!bp && !!farmTables(bp);
}

type Row = { id: string; data: Record<string, unknown> };

async function rows(db: SupabaseClient, businessId: string, tableId: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; from < 10_000; from += 1000) {
    const { data, error } = await db.from("records").select("id, data").eq("business_id", businessId).eq("table_id", tableId).order("created_at").range(from, from + 999);
    if (error) throw new Error(`Couldn’t load records: ${error.message}`);
    out.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

/**
 * "Bring in machines": FieldOps machines into Equipment, and hours readings where the meter went up.
 * Returns what changed. Errors are kept on the connection for the card.
 */
export async function syncCnhMachines(db: SupabaseClient, businessId: string): Promise<{ machinesAdded: number; machinesMatched: number; hoursAdded: number }> {
  if (!cnhConfigured()) throw new Error("CNH FieldOps isn’t switched on for this app yet.");
  const c = await connection(db, businessId);
  if (!c) throw new Error("Connect FieldOps first.");
  if (c.status !== "ok") throw new Error("FieldOps needs connecting again (access was removed).");
  const bp = await getCurrentBlueprint(db, businessId);
  const t = farmTables(bp);
  if (!t) throw new Error("This business has no Farm Hub equipment and hours tables to bring machines into.");
  try {
    const snapshot = await cnhGet<unknown>(await token(db, c), FLEET_PATH, fetch, c.environment);
    const machines = machinesFrom(snapshot);
    const equipment = await rows(db, businessId, t.equipment.table);
    const latest = new Map<string, number>();
    for (const r of await rows(db, businessId, t.hours.table)) {
      const m = r.data[t.hours.machine];
      const h = Number(r.data[t.hours.hours]);
      if (typeof m === "string" && Number.isFinite(h)) latest.set(m, Math.max(latest.get(m) ?? -1, h));
    }
    const typeField = bp.tables.find((x) => x.id === t.equipment.table)?.fields.find((f) => f.id === t.equipment.type) as { options?: { id: string }[] } | undefined;
    const plan = planMachines(t, machines, equipment, latest, now().slice(0, 10), (typeField?.options ?? []).map((o) => o.id));
    const ids = new Map(plan.matched.map((m) => [m.vin, m.recordId]));
    for (const a of plan.add) ids.set(a.vin, (await createRecord(db, businessId, t.equipment.table, a.data)).id);
    let hoursAdded = 0;
    for (const h of plan.hours) {
      const machine = h.recordId ?? ids.get(h.vin);
      if (!machine) continue;
      await createRecord(db, businessId, t.hours.table, { ...h.data, [t.hours.machine]: machine });
      hoursAdded++;
    }
    const result = { machinesAdded: plan.add.length, machinesMatched: plan.matched.length, hoursAdded };
    await db.from("cnh_connections").update({ last_synced_at: now(), last_sync_error: null, last_sync: result, updated_at: now() }).eq("business_id", businessId);
    return result;
  } catch (e) {
    if (e instanceof CnhError && e.revoked) await markBroken(db, c, e.message);
    else await db.from("cnh_connections").update({ last_sync_error: e instanceof Error ? e.message.slice(0, 300) : "Couldn’t reach FieldOps", updated_at: now() }).eq("business_id", businessId);
    throw e;
  }
}
