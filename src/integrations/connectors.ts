import type { Connector } from "@/schema/blueprint";

/**
 * How an app the business connected by asking is doing, for Settings › Integrations: missing key,
 * unfinished, failing (its latest run failed) or working. Runs are the connector's own functions'.
 */
export type ConnectorHealth = "on" | "off" | "attention";

export interface RunSummary {
  functionId: string;
  status: "running" | "ok" | "error";
  error: string | null;
  startedAt: string;
}

export function connectorHealth(c: Connector, opts: { savedKeys: Set<string>; runs: RunSummary[] }): { health: ConnectorHealth; text: string } {
  if (c.auth.kind === "api_key" && !opts.savedKeys.has(c.auth.secret)) {
    return { health: "attention", text: `Needs your ${c.label} key. Ask the assistant to connect ${c.label} and it shows a form for it.` };
  }
  if (!c.functions.length) return { health: "off", text: `Not finished. Ask the assistant to finish connecting ${c.label}.` };
  const mine = new Set(c.functions);
  const latest = opts.runs
    .filter((r) => mine.has(r.functionId) && r.status !== "running")
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  if (!latest) return { health: "on", text: "Ready. It hasn’t run yet." };
  if (latest.status === "error") return { health: "attention", text: `The last sync failed: ${(latest.error ?? "unknown error").slice(0, 200)}` };
  return { health: "on", text: "Working." };
}
