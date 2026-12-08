/** Runs once when a server instance starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertEnv } = await import("@/lib/env");
  assertEnv();
}

/** Every uncaught server error: one structured log line, and a scrubbed report when SENTRY_DSN is set. */
export async function onRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routePath: string; routeType: string },
) {
  const { log } = await import("@/lib/log");
  const { reportError, scrubPath } = await import("@/lib/errorReport");
  log.error("request.failed", { path: scrubPath(request.path), method: request.method, route: context.routePath }, error);
  await reportError(error, { path: request.path, method: request.method, routePath: context.routePath, routeType: context.routeType });
}
