import Link from "next/link";
import { loadIntegrity } from "@/server/control";
import { FINDING_KINDS, type FindingKind } from "@/server/integrity";
import { KIND_EXPLAINED, SEVERITY_LABEL, SEVERITY_ORDER, type Severity } from "@/engine/integrityAssess";
import { Reassess, RunCheck } from "./Buttons";

/** "Run check now" checks every business and asks the AI, which can take most of a minute. */
export const maxDuration = 60;

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Winnipeg" });

const BADGE: Record<Severity, string> = {
  action: "bg-bad/10 text-bad",
  check: "bg-warn/10 text-warn",
  fine: "bg-line-soft text-muted",
};

function Badge({ severity }: { severity: Severity }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded px-1.5 text-xs font-medium leading-[20px] before:h-1.5 before:w-1.5 before:rounded-[2px] before:bg-current ${BADGE[severity]}`}>
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

/**
 * The nightly integrity check: per business, values that don't fit their field, repeats in unique
 * fields, records of removed tables, and files missing from or left in storage, each explained and
 * rated by the AI (or the built-in explanation). It only reports; nothing is changed.
 */
export default async function Integrity({ searchParams }: PageProps<"/control/integrity">) {
  const want = (await searchParams).business;
  const selected = typeof want === "string" ? want : undefined;
  const { rows, unchecked, findings } = await loadIntegrity(selected);
  const withFindings = rows.filter((r) => r.findings > 0);
  const current = rows.find((r) => r.businessId === selected);
  const lastRun = rows.reduce<string | null>((m, r) => (!m || r.checkedAt > m ? r.checkedAt : m), null);
  const count = (s: Severity) => withFindings.filter((r) => r.verdict === s).length;
  const overall: Severity | null = SEVERITY_ORDER.find((s) => count(s) > 0) ?? null;

  return (
    <main className="mx-auto w-full max-w-[1200px] flex-1 space-y-5 px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Integrity</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            Every night each business’s records and files are checked for data that isn’t as it should be. It only reports: nothing here is changed automatically.{" "}
            {lastRun ? <>Last checked {when(lastRun)} (Winnipeg time)</> : <>Not checked yet</>}
            {unchecked ? <>, <span className="num">{unchecked}</span> {unchecked === 1 ? "business" : "businesses"} not checked yet</> : null}.
          </p>
        </div>
        <RunCheck />
      </div>

      {rows.length > 0 && (
        <section className={`rounded-lg px-4 py-3 text-sm ${overall === "action" ? "bg-bad/10 text-bad" : overall === "check" ? "bg-warn/10 text-warn" : "bg-accent-tint text-accent"}`}>
          {overall === "action" ? (
            <>
              <span className="font-semibold">{count("action")} {count("action") === 1 ? "business has" : "businesses have"} something that needs action.</span> Open it below for what to do.
            </>
          ) : overall === "check" ? (
            <>
              <span className="font-semibold">Nothing is broken.</span> {count("check")} {count("check") === 1 ? "business has" : "businesses have"} something worth a look.
            </>
          ) : withFindings.length ? (
            <>
              <span className="font-semibold">Nothing needs action.</span> {rows.length - withFindings.length} of {rows.length} businesses are clean; the rest only have harmless leftovers.
            </>
          ) : (
            <>
              <span className="font-semibold">All clear.</span> No business has findings.
            </>
          )}
        </section>
      )}
      {!rows.length && <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">No business has been checked yet. Run the check to see how their data looks.</p>}

      {withFindings.length > 0 && (
        <section className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Business</th>
                <th className="px-3 py-2 font-medium">Verdict</th>
                <th className="px-3 py-2 font-medium">In short</th>
                <th className="px-4 py-2 text-right font-medium">Checked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {withFindings.map((r) => (
                <tr key={r.businessId} className={r.businessId === selected ? "bg-accent-tint" : "hover:bg-ink/[0.025]"}>
                  <td className="px-4 py-2 align-top">
                    <Link className="font-medium text-accent hover:underline" href={`/control/integrity?business=${r.businessId}`}>{r.name}</Link>
                    <div className="text-xs text-muted">
                      <span className="num">{r.findings}</span> {r.findings === 1 ? "finding" : "findings"}
                    </div>
                  </td>
                  <td className="px-3 py-2 align-top">{r.verdict && <Badge severity={r.verdict} />}</td>
                  <td className="px-3 py-2 align-top text-muted">{r.assessment?.summary}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right align-top text-xs text-muted">{when(r.checkedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {current && current.assessment && (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold">
              {current.name}{" "}
              <span className="font-normal text-muted">
                · <Link className="text-accent hover:underline" href={`/control/apps/${current.businessId}`}>open app</Link>
              </span>
            </h2>
            <Reassess businessId={current.businessId} />
          </div>
          <p className="px-4 pt-3 text-sm">{current.assessment.summary}</p>
          <p className="px-4 pb-1 pt-1 text-xs text-muted">
            {current.assessment.by === "ai" ? `Assessed by AI on ${when(current.assessment.at)}` : "Built-in explanation"}
            {current.stale ? " (the findings changed since the AI looked: press Assess again)" : ""}.
          </p>
          <ul className="space-y-2 p-4">
            {current.assessment.groups.map((g) => (
              <li key={g.key} className="rounded-lg border border-line p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge severity={g.severity} />
                  <span className="text-sm font-medium">{g.title}</span>
                </div>
                <p className="mt-1.5 text-sm text-ink">{g.explanation}</p>
                <p className="mt-1 text-sm text-muted">
                  <span className="font-medium text-ink">Next step:</span> {g.nextStep}
                </p>
              </li>
            ))}
          </ul>
          <details className="border-t border-line">
            <summary className="cursor-pointer px-4 py-2.5 text-xs font-medium text-muted">Show the {findings.length} raw findings</summary>
            <ul className="divide-y divide-line-soft border-t border-line-soft">
              {findings.map((f, i) => (
                <li key={i} className="flex flex-wrap gap-3 px-4 py-2 text-sm">
                  <span className="w-56 shrink-0 text-xs font-medium text-muted">{FINDING_KINDS[f.kind]}</span>
                  <span className="font-mono text-xs text-muted">{[f.tableId, f.fieldId, f.recordId].filter(Boolean).join(" · ")}</span>
                  <span className="min-w-0 flex-1 break-all">{f.detail}</span>
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}

      <details className="card">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">What each check means</summary>
        <dl className="space-y-3 border-t border-line px-4 py-3 text-sm">
          {(Object.keys(FINDING_KINDS) as FindingKind[]).map((k) => (
            <div key={k}>
              <dt className="font-medium">{FINDING_KINDS[k]}</dt>
              <dd className="text-muted">{KIND_EXPLAINED[k]}</dd>
            </div>
          ))}
          <div>
            <dt className="font-medium">How serious</dt>
            <dd className="text-muted">
              <span className="font-medium text-bad">Needs action</span>: an owner or their customers see something broken now. <span className="font-medium text-warn">Worth a look</span>: the data may be wrong. <span className="font-medium text-ink">No action needed</span>: harmless leftovers, or kept on purpose.
            </dd>
          </div>
        </dl>
      </details>
    </main>
  );
}
