/** Feature requests owners' assistants passed on, grouped for the control center (docs/control-center.md). */

export type RequestStatus = "new" | "planned" | "done" | "declined";

export interface FeatureRequestRow {
  id: string;
  businessId: string;
  businessName: string;
  businessType: string;
  channel: string;
  kind: "integration" | "feature";
  topic: string;
  detail: string;
  blocker: string | null;
  status: RequestStatus;
  createdAt: string;
  source?: "assistant" | "detected";
  resolution?: string | null;
  toldAt?: string | null;
}

export interface RequestGroup {
  /** Lower-cased topic: requests with the same topic are one group. */
  key: string;
  topic: string;
  kind: "integration" | "feature";
  /** Different businesses that asked (the ranking). */
  businesses: number;
  /** Clicks on "I want this" in Settings › Integrations for the same service. */
  catalogVotes: number;
  types: string[];
  /** The group's status: its newest request's. */
  status: RequestStatus;
  latest: string;
  requests: FeatureRequestRow[];
}

export const topicKey = (topic: string) => topic.trim().toLowerCase().replace(/\s+/g, " ");
/** Catalog ids ("google_calendar") and topics ("Google Calendar") meet here. */
const looseKey = (s: string) => topicKey(s).replace(/[^a-z0-9]/g, "");

/** Most-asked first (by businesses, then catalog votes, then newest); open groups before decided ones. */
export function groupRequests(rows: FeatureRequestRow[], catalog: { integration: string; votes: number }[] = []): RequestGroup[] {
  const groups = new Map<string, RequestGroup>();
  for (const r of [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const key = topicKey(r.topic);
    const g = groups.get(key);
    if (!g) groups.set(key, { key, topic: r.topic.trim(), kind: r.kind, businesses: 0, catalogVotes: 0, types: [], status: r.status, latest: r.createdAt, requests: [r] });
    else g.requests.push(r);
  }
  for (const g of groups.values()) {
    g.businesses = new Set(g.requests.map((r) => r.businessId)).size;
    g.types = [...new Set(g.requests.map((r) => r.businessType))].sort();
    g.catalogVotes = catalog.filter((c) => looseKey(c.integration) === looseKey(g.topic)).reduce((n, c) => n + c.votes, 0);
  }
  // Catalog votes for services nobody asked the assistant about still show.
  const matched = new Set([...groups.values()].map((g) => looseKey(g.topic)));
  const extra = new Map<string, number>();
  for (const c of catalog) if (!matched.has(looseKey(c.integration))) extra.set(c.integration, (extra.get(c.integration) ?? 0) + c.votes);
  for (const [id, votes] of extra) {
    const topic = id.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase());
    groups.set(`catalog:${id}`, { key: `catalog:${id}`, topic, kind: "integration", businesses: 0, catalogVotes: votes, types: [], status: "new", latest: "", requests: [] });
  }
  const open = (s: RequestStatus) => (s === "new" || s === "planned" ? 0 : 1);
  return [...groups.values()].sort((a, b) => open(a.status) - open(b.status) || b.businesses - a.businesses || b.catalogVotes - a.catalogVotes || b.latest.localeCompare(a.latest));
}

/** One piece of "it's built" news per topic (a business may have asked more than once). */
export function builtNewsFrom(rows: { id: string; topic: string; resolution: string | null }[]): { ids: string[]; topic: string; resolution: string | null }[] {
  const by = new Map<string, { ids: string[]; topic: string; resolution: string | null }>();
  for (const r of rows) {
    const k = topicKey(r.topic);
    const n = by.get(k);
    if (n) {
      n.ids.push(r.id);
      n.resolution ??= r.resolution;
    } else by.set(k, { ids: [r.id], topic: r.topic.trim(), resolution: r.resolution });
  }
  return [...by.values()];
}

/** The owner notice when a topic they asked for is built. */
export function builtNotice(topic: string, resolution: string | null): { key: string; message: string; link: { page: "assistant" } } {
  const msg = resolution?.trim() || "Ask the assistant to set it up.";
  return { key: `built:${topicKey(topic).replace(/[^a-z0-9]+/g, "-").slice(0, 60)}`, message: `Now possible: ${topic.trim()}, which you wanted earlier. ${msg}`, link: { page: "assistant" } };
}
