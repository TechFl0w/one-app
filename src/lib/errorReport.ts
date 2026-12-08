/**
 * Optional error reporting to Sentry (or any Sentry-compatible endpoint) when SENTRY_DSN is set.
 * Uses the plain envelope API, so no SDK is bundled. Sends only the error, the route and the
 * request method/path — never headers, cookies, bodies or query strings (they can hold tokens and
 * customer data).
 */
export type ErrorContext = { path?: string; method?: string; routePath?: string; routeType?: string; businessId?: string };

export function parseDsn(dsn: string): { endpoint: string; key: string } | null {
  try {
    const u = new URL(dsn);
    const project = u.pathname.replace(/^\/+/, "");
    if (!u.username || !project || !/^\d+$/.test(project.split("/").at(-1)!)) return null;
    const parts = project.split("/");
    const id = parts.pop()!;
    const prefix = parts.length ? `/${parts.join("/")}` : "";
    return { endpoint: `${u.protocol}//${u.host}${prefix}/api/${id}/envelope/`, key: u.username };
  } catch {
    return null;
  }
}

/**
 * The path without its query string or fragment. Ids are kept (they're not secrets); the segments
 * that are bearer tokens — booking links, document links, calendar feeds — are replaced.
 */
export function scrubPath(path: string | undefined): string | undefined {
  if (!path) return undefined;
  return path
    .split(/[?#]/)[0]
    .replace(/^(\/book\/[^/]+\/b\/)[^/]+/, "$1[token]")
    .replace(/^(\/d\/)[^/]+/, "$1[token]")
    .replace(/^(\/api\/cal\/)[^/]+/, "$1[token]");
}

export function buildEnvelope(e: unknown, ctx: ErrorContext, now = new Date()): string {
  const err = e instanceof Error ? e : new Error(String(e));
  const eventId = crypto.randomUUID().replace(/-/g, "");
  const frames = (err.stack ?? "")
    .split("\n")
    .slice(1, 30)
    .map((l) => l.trim().replace(/^at /, ""))
    .filter(Boolean)
    .reverse()
    .map((f) => ({ function: f.split(" (")[0], filename: f.match(/\(([^)]+)\)$/)?.[1]?.replace(/:\d+:\d+$/, "") }));
  const event = {
    event_id: eventId,
    timestamp: now.toISOString(),
    platform: "node",
    level: "error",
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    release: process.env.VERCEL_GIT_COMMIT_SHA,
    transaction: ctx.routePath,
    tags: { route_type: ctx.routeType, ...(ctx.businessId ? { business_id: ctx.businessId } : {}) },
    request: ctx.path ? { method: ctx.method, url: scrubPath(ctx.path) } : undefined,
    exception: { values: [{ type: err.name, value: err.message.slice(0, 500), stacktrace: frames.length ? { frames } : undefined }] },
  };
  return [JSON.stringify({ event_id: eventId, sent_at: now.toISOString() }), JSON.stringify({ type: "event" }), JSON.stringify(event)].join("\n");
}

export async function reportError(e: unknown, ctx: ErrorContext = {}): Promise<void> {
  const dsn = process.env.SENTRY_DSN;
  const target = dsn ? parseDsn(dsn) : null;
  if (!target) return;
  try {
    await fetch(target.endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-sentry-envelope", "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${target.key}, sentry_client=one-app/1` },
      body: buildEnvelope(e, ctx),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Reporting must never take a request down with it.
  }
}
