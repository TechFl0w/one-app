import { loadFeatureRequests } from "@/server/control";
import { Status } from "./Status";

const FILTERS = [
  { id: "open", label: "Open" },
  { id: "integration", label: "Integrations" },
  { id: "feature", label: "Features" },
  { id: "all", label: "All" },
] as const;

const day = (iso: string) => new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date(iso));

/**
 * What owners wanted that the app couldn't do: the assistant passes it on (report_missing_feature)
 * whenever it has to say no, and owners vote in Settings › Integrations. Ranked by businesses asking.
 */
export default async function Requests({ searchParams }: PageProps<"/control/requests">) {
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.id === sp.show)?.id ?? "open";
  const q = typeof sp.q === "string" ? sp.q.trim().toLowerCase() : "";
  const all = await loadFeatureRequests();
  const shown = all.filter(
    (g) =>
      (filter === "all" || (filter === "open" ? g.status === "new" || g.status === "planned" : g.kind === filter)) &&
      (!q || g.topic.toLowerCase().includes(q) || g.requests.some((r) => r.detail.toLowerCase().includes(q) || r.businessType.toLowerCase().includes(q))),
  );
  const href = (show: string) => `/control/requests?show=${show}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  return (
    <main className="mx-auto w-full max-w-[1200px] flex-1 space-y-5 px-4 py-6 md:px-8">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Requests</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          What owners wanted that the app couldn’t do yet — passed on by the assistant whenever it had to say no (an integration it can’t connect, a missing building block…), plus “I want this” votes in
          Settings › Integrations. Most-asked first.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <nav className="inline-flex flex-wrap gap-0.5 rounded-md border border-line bg-rail p-0.5" aria-label="Show">
          {FILTERS.map((f) => (
            <a key={f.id} href={href(f.id)} className={`rounded-[4px] px-2.5 py-1 text-xs font-medium ${filter === f.id ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}>
              {f.label}
            </a>
          ))}
        </nav>
        <form className="ml-auto" action="/control/requests">
          <input type="hidden" name="show" value={filter} />
          <input name="q" defaultValue={q} placeholder="Search requests" className="input h-8 w-64 text-sm" aria-label="Search requests" />
        </form>
      </div>
      {!shown.length && <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">{all.length ? "Nothing matches." : "No requests yet — when the assistant can’t do something an owner asks, it shows up here."}</p>}
      <div className="space-y-3">
        {shown.map((g) => (
          <details key={g.key} className={`card overflow-hidden ${g.status === "done" || g.status === "declined" ? "opacity-60" : ""}`}>
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-4 py-3 hover:bg-ink/[0.025]">
              <span className="w-24 shrink-0 text-xs font-medium text-muted">{g.kind === "integration" ? "Integration" : "Feature"}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{g.topic}</span>
                <span className="text-xs text-muted">
                  {g.businesses ? `${g.businesses} business${g.businesses > 1 ? "es" : ""} via the assistant` : "Not asked in the chat"}
                  {g.catalogVotes ? ` · ${g.catalogVotes} catalog vote${g.catalogVotes > 1 ? "s" : ""}` : ""}
                  {g.types.length ? ` · ${g.types.join(", ")}` : ""}
                  {g.latest ? ` · latest ${day(g.latest)}` : ""}
                </span>
              </span>
              <span className="num text-[20px] font-semibold tabular-nums">{g.businesses + g.catalogVotes}</span>
              {g.requests.length > 0 && <Status topic={g.topic} status={g.status} waiting={new Set(g.requests.filter((r) => r.status !== "done").map((r) => r.businessId)).size} />}
            </summary>
            {g.requests.length > 0 && (
              <ul className="divide-y divide-line-soft border-t border-line">
                {g.requests.map((r) => (
                  <li key={r.id} className="px-4 py-2.5 text-sm">
                    <p>{r.detail}</p>
                    {r.blocker && <p className="mt-0.5 text-[13px] text-muted">Blocked by: {r.blocker}</p>}
                    {r.resolution && <p className="mt-0.5 text-[13px] text-accent">Told owners: {r.resolution}</p>}
                    <p className="mt-1 text-xs text-faint">
                      <a href={`/control/apps/${r.businessId}`} className="hover:text-ink hover:underline">{r.businessName}</a> · {r.businessType} · {r.channel === "mcp" ? "AI app (MCP)" : "chat"} · {r.source === "detected" ? "picked up automatically" : "passed on by the assistant"}{r.toldAt ? " · owner told in chat" : ""} · <span className="num">{day(r.createdAt)}</span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </details>
        ))}
      </div>
    </main>
  );
}
