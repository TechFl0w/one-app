import { collectBugSignals, listBugReports, type BugReport } from "@/server/bugReports";
import { log } from "@/lib/log";
import { timeAgo } from "@/engine/enquiries";
import { BugActions } from "./BugActions";

const SOURCE: Record<BugReport["source"], string> = { chat: "Owner in chat", assistant: "Filed by the assistant", automation: "Automation failed", function: "Server code failed" };
const SEVERITY: Record<string, string> = { high: "bg-bad/10 text-bad", medium: "bg-warn/10 text-warn", low: "bg-line-soft text-muted" };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric" });

/** Where a fix stands, in a few words. */
function FixState({ r }: { r: BugReport }) {
  if (r.fix_status === "pr" && r.pr_url)
    return (
      <a href={r.pr_url} target="_blank" rel="noreferrer" className="inline-flex items-center rounded bg-accent-tint px-1.5 text-xs font-medium leading-[18px] text-accent underline">
        Fix PR ready on staging #{r.pr_url.split("/").pop()}
      </a>
    );
  const text: Partial<Record<BugReport["fix_status"], string>> = { queued: "Waiting for Claude Code", working: "Claude Code is fixing it", failed: "Fix didn’t work out" };
  const t = text[r.fix_status];
  return t ? <span className={`inline-flex items-center rounded px-1.5 text-xs font-medium leading-[18px] ${r.fix_status === "failed" ? "bg-bad/10 text-bad" : "bg-line-soft text-muted"}`}>{t}</span> : null;
}

function Row({ r, actions }: { r: BugReport; actions: ("fix" | "not_bug" | "reopen")[] }) {
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-start gap-3">
        {r.severity && <span className={`mt-0.5 w-16 shrink-0 rounded px-1.5 text-center text-xs font-medium leading-[18px] ${SEVERITY[r.severity]}`}>{r.severity}</span>}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-sm font-medium">{r.title}</div>
          <div className="text-xs text-muted">
            {r.business_name ?? "Tailor Waves"} · {SOURCE[r.source]} · {day(r.occurred_at)}
          </div>
          {r.reason && <p className="text-sm text-ink/80">{r.reason}</p>}
          {r.fix_note && r.fix_status !== "none" && <p className="text-xs text-muted">{r.fix_note}</p>}
          <details className="text-xs text-muted">
            <summary className="cursor-pointer select-none hover:text-ink">What happened</summary>
            <p className="mt-1.5 whitespace-pre-wrap rounded-md bg-ground p-2 text-ink">{r.detail}</p>
            {r.context && <p className="mt-1.5 whitespace-pre-wrap">{r.context}</p>}
          </details>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <FixState r={r} />
          <BugActions id={r.id} show={actions} />
        </div>
      </div>
    </li>
  );
}

function Section({ title, hint, rows, actions, open = true }: { title: string; hint: string; rows: BugReport[]; actions: (r: BugReport) => ("fix" | "not_bug" | "reopen")[]; open?: boolean }) {
  if (!rows.length) return null;
  const body = (
    <ul className="divide-y divide-line-soft">
      {rows.map((r) => (
        <Row key={r.id} r={r} actions={actions(r)} />
      ))}
    </ul>
  );
  return (
    <section className="card overflow-hidden">
      {open ? (
        <>
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">
            {title} <span className="num font-normal text-muted">{rows.length}</span> <span className="ml-1 font-normal text-muted">· {hint}</span>
          </h2>
          {body}
        </>
      ) : (
        <details>
          <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold">
            {title} <span className="num font-normal text-muted">{rows.length}</span> <span className="ml-1 font-normal text-muted">· {hint}</span>
          </summary>
          <div className="border-t border-line">{body}</div>
        </details>
      )}
    </section>
  );
}

const RANK = { high: 0, medium: 1, low: 2 } as const;

/** Problems owners ran into, sorted by Claude Code into bugs (with fix PRs), feature requests and the rest. */
export async function BugRequests() {
  // New problems show up as soon as the page opens, before Claude Code's next run sorts them.
  await collectBugSignals().catch((e) => log.error("bugs.collect.failed", {}, e));
  const { reports, lastRun } = await listBugReports();
  const by = (s: BugReport["status"]) => reports.filter((r) => r.status === s);
  const bugs = by("bug").sort((a, b) => (RANK[a.severity ?? "low"] ?? 2) - (RANK[b.severity ?? "low"] ?? 2) || b.occurred_at.localeCompare(a.occurred_at));
  const open = bugs.filter((r) => r.fix_status !== "pr");
  const prs = bugs.filter((r) => r.fix_status === "pr");
  const waiting = by("new");
  const features = by("feature");
  const done = reports.filter((r) => ["fixed", "noise", "duplicate", "template"].includes(r.status));
  const fixable = (r: BugReport): ("fix" | "not_bug" | "reopen")[] => (["queued", "working"].includes(r.fix_status) ? ["not_bug"] : ["fix", "not_bug"]);
  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-sm text-muted">
        Problems owners ran into: what they told the assistant, problems the assistant passed on, and automations or server code that failed. Claude Code sorts them on your plan and opens a fix
        PR into staging for clear bugs. Nothing goes live until you merge it.
      </p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Bugs to fix", open.length],
          ["Fix PRs ready", prs.length],
          ["Feature requests", features.length],
          ["Waiting to be sorted", waiting.length],
        ].map(([label, n]) => (
          <div key={label} className="card px-4 py-3">
            <div className="text-xs text-muted">{label}</div>
            <div className="num text-[22px] font-semibold">{n}</div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">
        {lastRun ? `Claude Code last checked ${timeAgo(lastRun.at)}.` : "Claude Code hasn’t checked yet: it starts once the bug fixer is set up in GitHub (docs/bug-fixer.md)."}
      </p>
      {!reports.length && <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">No problems found yet. When owners run into one, it shows up here.</p>}
      <Section title="Fix PRs ready" hint="tested on staging, merge to go live" rows={prs} actions={() => ["reopen"]} />
      <Section title="Bugs to fix" hint="real problems owners hit" rows={open} actions={fixable} />
      <Section title="Waiting to be sorted" hint="Claude Code looks at these next" rows={waiting} actions={() => ["fix", "not_bug"]} />
      <Section title="Feature requests" hint="something owners want, not something broken" rows={features} actions={() => ["fix", "not_bug"]} />
      <Section title="Fixed, duplicates and not bugs" hint="kept for the record" rows={done} actions={() => ["reopen"]} open={false} />
    </div>
  );
}
