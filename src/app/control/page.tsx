import Link from "next/link";
import { Search } from "lucide-react";
import { listApps } from "@/server/control";
import { matchesAppSearch } from "@/engine/appEmails";
import { AppEmailsCell } from "@/components/control/AppEmails";
import { createAdminClient } from "@/lib/supabase/admin";

const when = (iso?: string) => (iso ? new Intl.DateTimeFormat("en-CA", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso)) : "—");

/** Every app on Tailor Waves: what it is, how big, how much its owner reshaped it. */
export default async function ControlApps({ searchParams }: PageProps<"/control">) {
  const raw = (await searchParams).q;
  const q = (Array.isArray(raw) ? raw[0] : raw ?? "").slice(0, 200);
  const apps = await listApps();
  const shown = apps.filter((a) => matchesAppSearch(a, q));
  // Apps per industry module (src/modules); apps made before modules count under their best guess.
  const byModule = [...apps.reduce((m, a) => m.set(a.module, (m.get(a.module) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const changed = apps.filter((a) => a.ownerChanges + a.aiChanges > 0).length;
  // Integrations owners asked for (Settings › Integrations › "I want this"), most asked first.
  const { data: reqs } = await createAdminClient().from("integration_requests").select("integration");
  const wanted = [...(reqs ?? []).reduce((m, r) => m.set(r.integration as string, (m.get(r.integration as string) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  return (
    <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-5 px-4 py-6 md:px-8">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Apps</h1>
        <p className="mt-1 text-sm text-muted">Every app users have built, and the emails connected to it. Open one to see it with made-up data (their real records are never shown) and how it changed since setup.</p>
      </div>
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Apps", apps.length],
          ["Changed after setup", changed],
          ["Custom screens", apps.reduce((a, x) => a + x.components, 0)],
          ["Owner + AI changes", apps.reduce((a, x) => a + x.ownerChanges + x.aiChanges, 0)],
        ].map(([label, n]) => (
          <div key={label} className="card px-4 py-3.5">
            <p className="text-xs text-muted">{label}</p>
            <p className="num mt-1.5 text-[26px] font-medium tracking-[-0.03em]">{n}</p>
          </div>
        ))}
      </section>
      <div className="flex flex-wrap gap-2">
        {byModule.map(([t, n]) => (
          <span key={t} className="rounded-md border border-line bg-card px-2.5 py-1 text-[13px]">
            {t} <span className="num ml-1 text-muted">{n}</span>
          </span>
        ))}
      </div>
      {wanted.length > 0 && (
        <div className="card px-4 py-3.5">
          <p className="mb-2 text-sm font-semibold">Integrations owners asked for</p>
          <div className="flex flex-wrap gap-2">
            {wanted.map(([id, n]) => (
              <span key={id} className="rounded-md border border-line bg-ground px-2.5 py-1 text-[13px]">{id.replace(/_/g, " ")} <span className="num ml-1 text-muted">{n}</span></span>
            ))}
          </div>
        </div>
      )}
      <form className="relative max-w-md" role="search">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
        <input name="q" defaultValue={q} placeholder="Search by business or email" aria-label="Search apps by business or email" className="w-full rounded-md border border-line bg-card py-1.5 pl-8 pr-3 text-sm placeholder:text-faint" />
      </form>
      <section className="card overflow-x-auto">
        <table className="w-full min-w-max text-sm">
          <thead>
            <tr className="border-b border-line text-left">
              {["Business", "Connected emails", "Module", "Created", "Pages", "Tables", "Screens", "Automations", "Records", "Owner changes", "AI changes", "Last change"].map((h) => (
                <th key={h} scope="col" className="h-8 whitespace-nowrap px-4 text-[11px] font-medium tracking-wide text-faint">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((a) => (
              <tr key={a.id} className="border-b border-line-soft last:border-0 hover:bg-ink/[0.025]">
                <td className="h-10 px-4 align-top font-medium">
                  <Link href={`/control/apps/${a.id}`} className="inline-block py-2.5 text-accent hover:underline">{a.name}</Link>
                </td>
                <td className="max-w-[340px] px-4 align-top">
                  <AppEmailsCell emails={a.emails} href={`/control/apps/${a.id}#emails`} />
                </td>
                <td className="h-10 px-4" title={a.moduleGuessed ? "Made before modules: guessed from the app" : undefined}>
                  {a.module}
                  {a.moduleGuessed && <span className="ml-1 text-[12px] text-faint">(guessed)</span>}
                </td>
                <td className="num h-10 px-4 text-[13px] text-muted">{when(a.createdAt)}</td>
                {[a.pages, a.tables, a.components, a.automations, a.records, a.ownerChanges, a.aiChanges].map((n, i) => (
                  <td key={i} className="num h-10 px-4">{n}</td>
                ))}
                <td className="num h-10 px-4 text-[13px] text-muted">{when(a.lastChangeAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="m-4 rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">{q ? "No apps match that business or email." : "No apps yet."}</p>}
      </section>
    </main>
  );
}
