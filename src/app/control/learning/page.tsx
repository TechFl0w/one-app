import { BugRequests } from "./BugRequests";
import { TemplateIdeas } from "./TemplateIdeas";

const TABS = [
  { id: "bugs", label: "Bug fix requests" },
  { id: "ideas", label: "Template ideas" },
] as const;

/**
 * What Tailor Waves learns from its users: the problems they ran into (sorted by Claude Code into
 * bug fix requests, with fix PRs into staging) and what they change after setup (template ideas).
 */
export default async function Learning({ searchParams }: PageProps<"/control/learning">) {
  const sp = await searchParams;
  const tab = sp.tab === "ideas" ? "ideas" : "bugs";
  return (
    <main className="mx-auto w-full max-w-[1200px] flex-1 space-y-5 px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Learning</h1>
        <nav className="inline-flex gap-0.5 rounded-md border border-line bg-rail p-0.5" aria-label="Learning">
          {TABS.map((t) => (
            <a
              key={t.id}
              href={t.id === "bugs" ? "/control/learning" : `/control/learning?tab=${t.id}`}
              aria-current={tab === t.id ? "page" : undefined}
              className={`rounded-[4px] px-3 py-1 text-sm font-medium ${tab === t.id ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}
            >
              {t.label}
            </a>
          ))}
        </nav>
      </div>
      {tab === "bugs" ? <BugRequests /> : <TemplateIdeas want={sp.type} />}
    </main>
  );
}
