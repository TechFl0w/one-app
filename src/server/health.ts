import type { SupabaseClient } from "@supabase/supabase-js";

/** How late each cron job may be before health turns red (its schedule plus slack). */
export const HEARTBEATS: Record<string, number> = {
  automations: 20 * 60, // every 5 minutes
  integrity: 26 * 60 * 60, // daily
};

export type HealthReport = {
  ok: boolean;
  checks: {
    database: { ok: boolean; error?: string };
    schema: { ok: boolean; expected: string | null; actual: string | null };
    heartbeats: Record<string, { ok: boolean; lastAt: string | null; lagSeconds: number | null }>;
  };
};

/** Each cron job stamps this when it finishes, so a job that stopped running shows as lag. */
export async function stampHeartbeat(admin: SupabaseClient, name: string, details: Record<string, unknown> = {}) {
  const { error } = await admin.from("system_heartbeats").upsert({ name, at: new Date().toISOString(), details });
  if (error) console.error(`heartbeat ${name}: ${error.message}`);
}

export async function healthReport(
  admin: SupabaseClient,
  expectedSchema: string | null = process.env.ONE_SCHEMA_VERSION || null,
  now = new Date(),
): Promise<HealthReport> {
  const [beats, version] = await Promise.all([
    admin.from("system_heartbeats").select("name, at"),
    admin.rpc("schema_version"),
  ]);
  const dbError = beats.error?.message ?? version.error?.message;
  const actual = (version.data as string | null) ?? null;
  // No migration table (local/tests) means we can't tell: only a known, older version fails.
  const schemaOk = !expectedSchema || actual === null || actual >= expectedSchema;

  const seen = new Map((beats.data ?? []).map((b: { name: string; at: string }) => [b.name, b.at]));
  const heartbeats: HealthReport["checks"]["heartbeats"] = {};
  for (const [name, maxLag] of Object.entries(HEARTBEATS)) {
    const lastAt = seen.get(name) ?? null;
    const lagSeconds = lastAt ? Math.max(0, Math.round((now.getTime() - new Date(lastAt).getTime()) / 1000)) : null;
    heartbeats[name] = { ok: lagSeconds !== null && lagSeconds <= maxLag, lastAt, lagSeconds };
  }

  const database = { ok: !dbError, ...(dbError ? { error: dbError } : {}) };
  return {
    ok: database.ok && schemaOk && Object.values(heartbeats).every((h) => h.ok),
    checks: { database, schema: { ok: schemaOk, expected: expectedSchema, actual }, heartbeats },
  };
}
