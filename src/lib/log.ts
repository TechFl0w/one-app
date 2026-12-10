/**
 * Structured logs: one JSON line per event, so Vercel's log search can filter by business or event.
 * Never pass record values, message bodies or tokens in `fields` — ids and counts only.
 */
type Level = "info" | "warn" | "error";
export type LogFields = { businessId?: string; [key: string]: unknown };

function errorFields(e: unknown) {
  if (e instanceof Error) return { error: e.message, errorName: e.name, stack: e.stack?.split("\n").slice(0, 6).join("\n") };
  return { error: String(e) };
}

export function logLine(level: Level, event: string, fields: LogFields = {}, e?: unknown): string {
  const { businessId, ...rest } = fields;
  return JSON.stringify({
    level,
    event,
    at: new Date().toISOString(),
    ...(businessId ? { business_id: businessId } : {}),
    ...rest,
    ...(e === undefined ? {} : errorFields(e)),
  });
}

export const log = {
  info: (event: string, fields?: LogFields) => console.log(logLine("info", event, fields)),
  warn: (event: string, fields?: LogFields, e?: unknown) => console.warn(logLine("warn", event, fields, e)),
  error: (event: string, fields?: LogFields, e?: unknown) => console.error(logLine("error", event, fields, e)),
};
