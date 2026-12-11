import Link from "next/link";
import { loadIntegrity } from "@/server/control";
import { FINDING_KINDS, type FindingKind } from "@/server/integrity";

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";

/**
 * The nightly integrity check: per business, values that don't fit their field, repeats in unique
 * fields, records of removed tables, and files missing from or left in storage. It only reports.
 */
export default async function Integrity({ searchParams }: PageProps<"/control/integrity">) {
  const want = (await searchParams).business;
  const selected = typeof want === "string" ? want : undefined;
  const { rows, unchecked, findings } = await loadIntegrity(selected);
  const withFindings = rows.filter((r) => r.findings > 0);
  const current = rows.find((r) => r.businessId === selected);
  return (
    <main className="mx-auto w-full max-w-[1200px] flex-1 space-y-5 px-4 py-6 md:px-8">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Integrity</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Checked every night. <span className="num">{rows.length}</span> businesses checked, <span className="num">{withFindings.length}</span> with something to look at
          {unchecked ? <>, <span className="num">{unchecked}</span> not checked yet</> : null}. Nothing here is changed automatically.
        </p>
      </div>
      {!withFindings.length && <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">All clear — no business has findings.</p>}
      {withFindings.length > 0 && (
        <section className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Business</th>
                {Object.entries(FINDING_KINDS).map(([k, label]) => (
                  <th key={k} className="px-3 py-2 text-right font-medium">{label}</th>
                ))}
                <th className="px-4 py-2 text-right font-medium">Checked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {withFindings.map((r) => (
                <tr key={r.businessId} className={r.businessId === selected ? "bg-accent-tint" : "hover:bg-ink/[0.025]"}>
                  <td className="px-4 py-2">
                    <Link className="font-medium text-accent hover:underline" href={`/control/integrity?business=${r.businessId}`}>{r.name}</Link>
                  </td>
                  {Object.keys(FINDING_KINDS).map((k) => (
                    <td key={k} className="num px-3 py-2 text-right">{r.byKind[k as FindingKind] ?? ""}</td>
                  ))}
                  <td className="px-4 py-2 text-right text-xs text-muted">{when(r.checkedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {current && (
        <section className="card overflow-hidden">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">
            {current.name} <span className="font-normal text-muted">· {findings.length} findings · <Link className="text-accent hover:underline" href={`/control/apps/${current.businessId}`}>open app</Link></span>
          </h2>
          <ul className="divide-y divide-line-soft">
            {findings.map((f, i) => (
              <li key={i} className="flex flex-wrap gap-3 px-4 py-2 text-sm">
                <span className="w-56 shrink-0 text-xs font-medium text-muted">{FINDING_KINDS[f.kind]}</span>
                <span className="font-mono text-xs text-muted">{[f.tableId, f.fieldId, f.recordId].filter(Boolean).join(" · ")}</span>
                <span className="min-w-0 flex-1 break-all">{f.detail}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
