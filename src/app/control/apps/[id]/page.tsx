import Link from "next/link";
import { Eye } from "lucide-react";
import { loadApp } from "@/server/control";
import { menuPages } from "@/engine/layout";
import { PageIcon } from "@/components/shell/Icon";
import { LayoutSketch } from "@/components/control/LayoutSketch";
import { AppEmailsCard } from "@/components/control/AppEmails";

const when = (iso: string) => new Intl.DateTimeFormat("en-CA", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const SOURCE: Record<string, string> = { ui: "Owner", ai: "Assistant", undo: "Undo", system: "System" };

/** One user's app: its pages, data model, automations, and every change since it was set up. */
export default async function ControlApp({ params }: PageProps<"/control/apps/[id]">) {
  const { id } = await params;
  const { business, blueprint: bp, history, emails } = await loadApp(id);
  const pages = menuPages(bp).filter((p) => !p.recordOf);
  return (
    <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-5 px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-end gap-4">
        <div className="mr-auto">
          <Link href="/control" className="text-sm text-muted hover:text-ink">‹ Apps</Link>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{business.name}</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            {business.type} · created {when(business.created_at)} · version {bp.version} · {bp.tables.length} tables · {bp.components?.length ?? 0} custom screens · {bp.documents?.length ?? 0} documents
          </p>
        </div>
        <Link href={`/control/apps/${id}/preview`} className="btn-primary">
          <Eye className="h-4 w-4" /> Open with sample data
        </Link>
      </div>

      <div id="emails" className="scroll-mt-4">
        <AppEmailsCard emails={emails} />
      </div>

      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold">Pages</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          {pages.map((p) => (
            <Link key={p.id} href={`/control/apps/${id}/preview/p/${p.id}`} className="card block p-4 transition-colors hover:border-[color-mix(in_srgb,var(--ink)_22%,var(--line))]">
              <p className="mb-3 flex items-center gap-2 text-sm font-semibold">
                <PageIcon name={p.icon} className="h-4 w-4 text-muted" /> {p.label}
                {p.badge && <span className="rounded bg-line-soft px-1.5 text-xs font-medium leading-[18px] text-muted">count</span>}
              </p>
              <LayoutSketch blueprint={bp} blocks={p.layout.blocks} />
            </Link>
          ))}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <section className="card p-5">
          <h2 className="mb-3 text-[15px] font-semibold">Data</h2>
          <ul className="space-y-3 text-sm">
            {bp.tables.map((t) => (
              <li key={t.id}>
                <p className="font-medium">{t.label}</p>
                <p className="text-[13px] text-muted">{t.fields.map((f) => `${f.label} (${f.type})`).join(" · ")}</p>
              </li>
            ))}
          </ul>
          {bp.automations.length > 0 && (
            <>
              <h3 className="mb-2 mt-5 text-sm font-semibold">Automations</h3>
              <ul className="space-y-1 text-sm">
                {bp.automations.map((a) => (
                  <li key={a.id} className={a.enabled ? "" : "text-muted line-through"}>{a.label}</li>
                ))}
              </ul>
            </>
          )}
        </section>
        <section className="card p-5">
          <h2 className="mb-3 text-[15px] font-semibold">Changes since setup</h2>
          {!history.length && <p className="text-sm text-muted">Not changed since it was set up.</p>}
          <ol className="space-y-2.5 text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex gap-3">
                <span className={`mt-px inline-flex shrink-0 items-center gap-1.5 rounded px-1.5 text-xs font-medium leading-[18px] before:h-1.5 before:w-1.5 before:rounded-[2px] before:bg-current ${h.source === "ai" ? "bg-blue-50 text-blue-800" : h.source === "ui" ? "bg-accent-tint text-accent" : "bg-line-soft text-muted"}`}>
                  {SOURCE[h.source] ?? h.source}
                </span>
                <span className="min-w-0">
                  <span className="block">{h.summary ?? "Changed the setup"}</span>
                  <span className="num text-xs text-muted">{when(h.created_at)} · v{h.from_version} → v{h.to_version}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </main>
  );
}
