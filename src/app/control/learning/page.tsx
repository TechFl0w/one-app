import { loadInsights } from "@/server/control";
import { Decide } from "./Decide";

const KIND: Record<string, string> = { field: "Field", table: "Table", page: "Page", block: "Block", rename: "Rename", option: "Option", layout: "Layout", component: "Custom screen", automation: "Automation", theme: "Look", remove: "Removed" };

/**
 * What owners change after setup, per kind of business, ranked by how many did it. Approving a
 * pattern teaches the builder (it suggests it to owners of that type) or — for fields — puts it in
 * the template so new businesses start with it.
 */
export default async function Learning({ searchParams }: PageProps<"/control/learning">) {
  const { insights, types } = await loadInsights();
  const want = (await searchParams).type;
  const type = typeof want === "string" && types.some((t) => t.type === want) ? want : undefined;
  const shown = insights.filter((i) => !type || i.businessType === type).slice(0, 300);
  const groups = [...new Set(shown.map((i) => i.businessType))];
  return (
    <main className="mx-auto w-full max-w-[1200px] flex-1 space-y-5 px-4 py-6 md:px-8">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Learning</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          What owners (and the assistant on their behalf) changed after their app was set up, by kind of business. The more businesses made the same change, the more likely the
          template should have had it. <b>Teach the builder</b> makes the assistant suggest it to owners of that kind; <b>Add to template</b> gives new businesses the field from the start.
        </p>
      </div>
      <nav className="inline-flex flex-wrap gap-0.5 rounded-md border border-line bg-rail p-0.5" aria-label="Kinds of business">
        <a href="/control/learning" className={`rounded-[4px] px-2.5 py-1 text-xs font-medium ${!type ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}>All</a>
        {types.map((t) => (
          <a key={t.type} href={`/control/learning?type=${encodeURIComponent(t.type)}`} className={`rounded-[4px] px-2.5 py-1 text-xs font-medium ${type === t.type ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}>
            {t.type} <span className="num ml-0.5 text-faint">{t.count}</span>
          </a>
        ))}
      </nav>
      {!shown.length && <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">No changes yet — once owners start reshaping their apps, the patterns show up here.</p>}
      {groups.map((g) => (
        <section key={g} className="card overflow-hidden">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">
            {g} <span className="font-normal text-muted">· {types.find((t) => t.type === g)?.count ?? 0} businesses</span>
          </h2>
          <ul className="divide-y divide-line-soft">
            {shown.filter((i) => i.businessType === g).map((i) => (
              <li key={i.key} className={`flex flex-wrap items-center gap-3 px-4 py-2.5 hover:bg-ink/[0.025] ${i.decision?.status === "dismissed" ? "opacity-50" : ""}`}>
                <span className="w-24 shrink-0 text-xs font-medium text-muted">{KIND[i.kind] ?? i.kind}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{i.text}</span>
                  <span className="text-xs text-muted">
                    {i.businesses} of {types.find((t) => t.type === g)?.count ?? 0} businesses ({Math.round(i.share * 100)}%){i.byAssistant ? ` · ${i.byAssistant} via the assistant` : ""}
                  </span>
                </span>
                <span className="h-1.5 w-24 overflow-hidden rounded-full bg-line-soft" aria-hidden>
                  <span className="block h-full bg-accent" style={{ width: `${Math.max(4, Math.round(i.share * 100))}%` }} />
                </span>
                <Decide input={{ businessType: i.businessType, pattern: i.key, kind: i.kind, text: i.text, payload: i.payload, businesses: i.businesses }} status={i.decision?.status} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
