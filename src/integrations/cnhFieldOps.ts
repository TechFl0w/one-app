/**
 * CNH FieldOps (Case IH, New Holland, Steyr), over plain HTTPS: the farmer's sign-in (OAuth 2.0
 * authorization code, CNH's Auth0), and the farm's machines and hours mapped into the Farm Hub
 * tables. Pure functions plus a fetch parameter, so it's testable.
 *
 * Addresses are CNH's published "Environment Variables" (develop.cnh.com, Dec 2026). Staging and
 * production are separate: separate app keys, separate farmer accounts, separate data.
 * Machine data follows ISO 15143-3 (AEMP 2.0), which CNH's Equipment and Telemetry APIs use.
 */

export type CnhEnv = "stage" | "production";

const ENV: Record<CnhEnv, { auth: string; api: string; audience: string; connection: string }> = {
  stage: { auth: "https://stg.identity.cnhind.com", api: "https://stg.api-data.cnh.com/v1", audience: "https://sandbox.api-data.cnh.com/", connection: "STG-ADFS-CONN" },
  production: { auth: "https://identity.cnhind.com", api: "https://api-data.cnh.com/v1", audience: "https://api-data.cnh.com/", connection: "PROD-ADFS-CONN" },
};

/** CNH_ENV=production for the live app; anything else is CNH's staging setup. */
export const cnhEnv = (): CnhEnv => (process.env.CNH_ENV === "production" ? "production" : "stage");
export const cnhApiBase = (env: CnhEnv = cnhEnv()) => ENV[env].api;

/** Off (the card says "Coming soon") until this environment's app keys are set. */
export const cnhConfigured = () => !!(process.env.CNH_CLIENT_ID && process.env.CNH_CLIENT_SECRET && process.env.CNH_SUBSCRIPTION_KEY);

/** Something CNH refused. `revoked`: the farmer's access is gone and they need to connect again. */
export class CnhError extends Error {
  constructor(message: string, readonly revoked = false) {
    super(message);
  }
}

type Fetch = typeof fetch;

/** CNH's sign-in page, where the farmer signs in with their FieldOps account and allows the app. */
export function authUrl(redirectUri: string, state: string, env: CnhEnv = cnhEnv()): string {
  const e = ENV[env];
  const q = new URLSearchParams({
    response_type: "code",
    client_id: process.env.CNH_CLIENT_ID ?? "",
    redirect_uri: redirectUri,
    // offline_access: a refresh token, so the farm stays connected without signing in again.
    scope: "offline_access",
    audience: e.audience,
    connection: e.connection,
    state,
  });
  return `${e.auth}/authorize?${q}`;
}

export interface Tokens {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  id_token?: string;
}

async function tokenCall(body: Record<string, string>, env: CnhEnv, fetcher: Fetch): Promise<Tokens> {
  const r = await fetcher(`${ENV[env].auth}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_id: process.env.CNH_CLIENT_ID ?? "", client_secret: process.env.CNH_CLIENT_SECRET ?? "", ...body }),
  });
  const j = (await r.json().catch(() => null)) as (Tokens & { error?: string; error_description?: string }) | null;
  if (!r.ok || !j?.access_token) {
    const revoked = j?.error === "invalid_grant" || r.status === 401 || r.status === 403;
    throw new CnhError(revoked ? "CNH access was removed — connect FieldOps again" : `CNH sign-in failed: ${j?.error_description ?? j?.error ?? r.status}`, revoked);
  }
  return { access_token: j.access_token, refresh_token: j.refresh_token, expires_in: Number(j.expires_in) || 3600, id_token: j.id_token };
}

/** The code CNH sent back after the farmer allowed access → access and refresh tokens. */
export function exchangeCode(code: string, redirectUri: string, env: CnhEnv = cnhEnv(), fetcher: Fetch = fetch): Promise<Tokens> {
  return tokenCall({ grant_type: "authorization_code", code, redirect_uri: redirectUri }, env, fetcher);
}

export function refreshAccess(refreshToken: string, env: CnhEnv = cnhEnv(), fetcher: Fetch = fetch): Promise<Tokens> {
  return tokenCall({ grant_type: "refresh_token", refresh_token: refreshToken }, env, fetcher);
}

/** Disconnect: tells CNH to stop the refresh token. Best effort; the connection goes either way. */
export async function revokeRefresh(refreshToken: string, env: CnhEnv = cnhEnv(), fetcher: Fetch = fetch): Promise<void> {
  await fetcher(`${ENV[env].auth}/oauth/revoke`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_id: process.env.CNH_CLIENT_ID ?? "", client_secret: process.env.CNH_CLIENT_SECRET ?? "", token: refreshToken }),
  }).catch(() => undefined);
}

export interface Account {
  id: string | null;
  name: string | null;
  email: string | null;
}

/** Who signed in (OpenID userinfo), for "Connected as …". Never fails the connection. */
export async function whoAmI(accessToken: string, env: CnhEnv = cnhEnv(), fetcher: Fetch = fetch): Promise<Account> {
  try {
    const r = await fetcher(`${ENV[env].auth}/userinfo`, { headers: { authorization: `Bearer ${accessToken}` } });
    if (!r.ok) return { id: null, name: null, email: null };
    const j = (await r.json()) as { sub?: string; name?: string; nickname?: string; email?: string };
    return { id: j.sub ?? null, name: j.name ?? j.nickname ?? null, email: j.email ?? null };
  } catch {
    return { id: null, name: null, email: null };
  }
}

/** A FieldOps data call: the farmer's token plus this app's subscription key (Azure API Management). */
export async function cnhGet<T>(accessToken: string, path: string, fetcher: Fetch = fetch, env: CnhEnv = cnhEnv()): Promise<T> {
  const r = await fetcher(`${ENV[env].api}${path}`, {
    headers: { authorization: `Bearer ${accessToken}`, "Ocp-Apim-Subscription-Key": process.env.CNH_SUBSCRIPTION_KEY ?? "", accept: "application/json" },
  });
  if (r.status === 401) throw new CnhError("CNH access was removed — connect FieldOps again", true);
  if (!r.ok) {
    const text = (await r.text().catch(() => "")).slice(0, 200);
    if (r.status === 403 && /EULA/i.test(text)) throw new CnhError("A machine’s data licence (EULA) isn’t accepted in FieldOps yet — accept it there");
    throw new CnhError(`CNH answered ${r.status}${text ? `: ${text}` : ""}`);
  }
  return (await r.json()) as T;
}

// ---------- Webhooks (Azure Event Grid) ----------

type EventLike = { eventType?: string; data?: Record<string, unknown> & { validationCode?: string; companyId?: string | number }; token?: string; subscriptionId?: string };
const events = (body: unknown): EventLike[] => (Array.isArray(body) ? body : body && typeof body === "object" ? [body] : []) as EventLike[];

/** The one-time check when a subscription is made: answer with the same code, or no subscription. */
export function validationCode(body: unknown): string | null {
  for (const e of events(body)) {
    const code = e.data?.validationCode;
    if (typeof code === "string" && (e.eventType ?? "").toLowerCase().includes("validation")) return code;
  }
  return null;
}

export interface Notice {
  eventType: string;
  companyId: string | null;
  token: string | null;
}

/** CNH's change notices (Grower, Farm, FarmField, FieldBoundary, Task, Operation, File). */
export function notices(body: unknown): Notice[] {
  return events(body)
    .filter((e) => typeof e.eventType === "string")
    .map((e) => ({ eventType: e.eventType as string, companyId: e.data?.companyId !== undefined ? String(e.data.companyId) : null, token: typeof e.token === "string" ? e.token : null }));
}

// ---------- Farm Hub tables ----------

/** The Farm Hub module's tables and fields a FieldOps sync writes to. */
export interface FarmTables {
  equipment: { table: string; name: string; make: string; model: string; year: string; serial: string; type: string; meter: string };
  hours: { table: string; machine: string; date: string; hours: string };
}

type Bp = { tables: { id: string; fields: { id: string }[] }[] };

/** The business has the Farm Hub module when its equipment and hours tables are there. */
export function farmTables(bp: Bp): FarmTables | null {
  const t = (id: string, fields: string[]) => {
    const table = bp.tables.find((x) => x.id === id);
    return table && fields.every((f) => table.fields.some((x) => x.id === f)) ? table : null;
  };
  const eq = t("tbl_equipment", ["fld_eq_name", "fld_eq_serial"]);
  const hr = t("tbl_hours", ["fld_hr_machine", "fld_hr_date", "fld_hr_hours"]);
  if (!eq || !hr) return null;
  return {
    equipment: { table: eq.id, name: "fld_eq_name", make: "fld_eq_make", model: "fld_eq_model", year: "fld_eq_year", serial: "fld_eq_serial", type: "fld_eq_type", meter: "fld_eq_meter" },
    hours: { table: hr.id, machine: "fld_hr_machine", date: "fld_hr_date", hours: "fld_hr_hours" },
  };
}

/** A machine as FieldOps reports it (ISO 15143-3 equipment header and its latest hours). */
export interface Machine {
  vin: string;
  make: string | null;
  model: string | null;
  year: number | null;
  hours: number | null;
  hoursAt: string | null;
}

/** Reads a key whatever its casing (ISO 15143-3 JSON is PascalCase; some APIs use camelCase). */
function pick(o: unknown, ...keys: string[]): unknown {
  if (!o || typeof o !== "object") return undefined;
  const rec = o as Record<string, unknown>;
  for (const k of keys) {
    const hit = Object.keys(rec).find((x) => x.toLowerCase() === k.toLowerCase());
    if (hit !== undefined && rec[hit] !== null && rec[hit] !== undefined) return rec[hit];
  }
  return undefined;
}
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const numOrNull = (v: unknown) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** A fleet or equipment snapshot → machines. Entries without a VIN or serial are skipped. */
export function machinesFrom(snapshot: unknown): Machine[] {
  const list = pick(snapshot, "Equipment", "equipment", "items", "data") ?? (Array.isArray(snapshot) ? snapshot : []);
  const out: Machine[] = [];
  for (const e of Array.isArray(list) ? list : []) {
    const h = pick(e, "EquipmentHeader") ?? e;
    const vin = str(pick(h, "PIN", "VIN", "SerialNumber", "EquipmentID"));
    if (!vin) continue;
    const hrs = pick(e, "CumulativeOperatingHours");
    out.push({
      vin: vin.toUpperCase(),
      make: str(pick(h, "OEMName", "Make", "Brand")),
      model: str(pick(h, "Model")),
      year: numOrNull(pick(h, "ModelYear", "Year")),
      hours: numOrNull(pick(hrs, "Hour", "Hours")),
      hoursAt: str(pick(hrs, "datetime", "DateTime")),
    });
  }
  return out;
}

const TYPE: [RegExp, string][] = [
  [/axial.?flow|^cr\s?\d|combine/i, "opt_combine"],
  [/patriot|guardian|sprayer/i, "opt_eq_sprayer"],
  [/windrower|swather|^wd\d|^wr\d|speedrower/i, "opt_eq_swather"],
  [/precision air|air (drill|cart|hoe)|p20\d\d/i, "opt_eq_airdrill"],
  [/steiger|magnum|puma|farmall|maxxum|optum|quadtrac|^t[4-9]|tractor/i, "opt_tractor"],
];

/** A machine's type from its model name, when the table has that choice. */
export function guessType(model: string | null, options: string[]): string | null {
  if (!model) return null;
  const hit = TYPE.find(([re]) => re.test(model));
  return hit && options.includes(hit[1]) ? hit[1] : null;
}

type Row = { id: string; data: Record<string, unknown> };

export interface MachinePlan {
  /** New machines to add to Equipment. */
  add: { vin: string; data: Record<string, unknown> }[];
  /** Machines already in Equipment (same serial or VIN): matched, left as the farm has them. */
  matched: { vin: string; recordId: string }[];
  /** New hour readings, one per machine whose hours went up since the last reading. */
  hours: { vin: string; recordId: string | null; data: Record<string, unknown> }[];
}

const day = (iso: string | null, today: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : today);
const norm = (s: unknown) => (typeof s === "string" ? s.replace(/[\s-]/g, "").toUpperCase() : "");

/**
 * What a sync would change: machines FieldOps has that Equipment doesn't (matched by serial or VIN),
 * and a new hours reading where the meter went up. Nothing already in the farm's records is overwritten.
 * `latestHours`: the newest reading per equipment record id.
 */
export function planMachines(t: FarmTables, machines: Machine[], equipment: Row[], latestHours: Map<string, number>, today: string, typeOptions: string[] = []): MachinePlan {
  const bySerial = new Map(equipment.map((r) => [norm(r.data[t.equipment.serial]), r.id]).filter(([k]) => k) as [string, string][]);
  const plan: MachinePlan = { add: [], matched: [], hours: [] };
  const seen = new Set<string>();
  for (const m of machines) {
    const key = norm(m.vin);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const existing = bySerial.get(key) ?? null;
    if (existing) plan.matched.push({ vin: m.vin, recordId: existing });
    else {
      const name = [m.make, m.model].filter(Boolean).join(" ") || `Machine ${m.vin.slice(-6)}`;
      const type = guessType(m.model, typeOptions);
      plan.add.push({
        vin: m.vin,
        data: {
          [t.equipment.name]: name,
          [t.equipment.serial]: m.vin,
          ...(m.make ? { [t.equipment.make]: m.make } : {}),
          ...(m.model ? { [t.equipment.model]: m.model } : {}),
          ...(m.year ? { [t.equipment.year]: m.year } : {}),
          ...(type ? { [t.equipment.type]: type } : {}),
        },
      });
    }
    if (m.hours !== null && m.hours > 0 && (existing === null || m.hours > (latestHours.get(existing) ?? -1))) {
      plan.hours.push({ vin: m.vin, recordId: existing, data: { [t.hours.date]: day(m.hoursAt, today), [t.hours.hours]: Math.round(m.hours * 10) / 10 } });
    }
  }
  return plan;
}
