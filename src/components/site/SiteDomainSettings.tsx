"use client";

import { keepTyped } from "@/lib/keepTyped";
import { useActionState, useState } from "react";
import { CheckCircle2, CircleDashed } from "lucide-react";
import type { SiteDomainState } from "@/server/siteDomain";
import { cleanSiteDomain, guessApex } from "@/engine/siteAddress";

type State = { ok?: boolean; message?: string };

/**
 * Website › Domain: the owner's own domain. The website on example.com (and www), landing pages
 * on go.example.com/<page> — or only landing pages, on a subdomain of a site that lives elsewhere
 * (offers.example.com/<page>). Until every record works, links keep using the Tailor Waves address.
 */
export function SiteDomainSettings({ state, pages, oneAppUrl, connect, disconnect, stopForwarding }: { state: SiteDomainState | null; pages: { id: string; slug: string; title: string }[]; oneAppUrl: string; connect: (prev: State, form: FormData) => Promise<State>; disconnect: () => Promise<void>; stopForwarding: (host: string) => Promise<void> }) {
  const [res, submit, pending] = useActionState(connect, {});
  const [domain, setDomain] = useState(state?.domain ?? "");
  const [root, setRoot] = useState(state?.root ?? true);
  const clean = cleanSiteDomain(domain);
  // A subdomain without the main website is only for landing pages: they go on it directly (the server does the same).
  const onlyLanding = !!clean && !root && guessApex(clean) !== clean;
  // Main website elsewhere on a top-level domain: the landing pages need their own subdomain
  // (on the domain itself they'd take over the main website).
  const needsLabel = !!clean && !root && guessApex(clean) === clean;
  const missing = state?.hosts.flatMap((h) => h.records) ?? [];
  const landingNow = state ? (state.landing ? `${state.landing}.${state.domain}` : state.domain) : "";
  // The same record can be asked for by two hosts (a TXT check): list it once.
  const records = [...new Map(missing.map((r) => [`${r.type}|${r.name}|${r.value}`, r])).values()];
  return (
    <div className="grid max-w-2xl gap-4">
      <form onSubmit={keepTyped(submit)} className="card">
        <div className="border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold">Your own domain</h2>
          <p className="mt-0.5 text-[13px] text-muted">
            Until you connect one, your website is at <span className="num text-ink">{oneAppUrl.replace(/^https?:\/\//, "")}</span> and landing pages under it. With your domain, your website is at <span className="num text-ink">yourdomain.com</span> and each landing page at <span className="num text-ink">go.yourdomain.com/page</span>. Website on Wix or Squarespace? Enter a subdomain (like <span className="num text-ink">offers.yourdomain.com</span>) and turn off the main website below.
          </p>
        </div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="d-domain">Domain</label>
            <input id="d-domain" name="domain" className="input num" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="vanchiro.com" autoComplete="off" spellCheck={false} required />
            <p className="mt-1 text-[12px] text-faint">Your domain, or a subdomain of it (offers.vanchiro.com).</p>
          </div>
          {onlyLanding ? (
            <div>
              <p className="label">Landing pages on</p>
              <p className="num py-2 text-sm">{clean}/page</p>
            </div>
          ) : (
            <div>
              <label className="label" htmlFor="d-landing">Landing pages on</label>
              <div className="flex items-center gap-1">
                <input id="d-landing" name="landing" className="input num w-28 shrink-0" defaultValue={state ? state.landing || (state.root ? "" : "go") : "go"} placeholder={needsLabel ? "go" : "(none)"} required={needsLabel} autoComplete="off" spellCheck={false} />
                <span className="num min-w-0 truncate text-sm text-muted" title={`.${clean ?? "domain"}`}>.{clean ?? "domain"}</span>
              </div>
              <p className="mt-1 text-[12px] text-faint">{needsLabel ? "Like go or offers. Your main website stays where it is." : "Empty: on the domain itself."}</p>
            </div>
          )}
          {pages.length > 0 && (
            <div className="sm:col-span-2">
              <label className="label" htmlFor="d-front">Front page of the landing address</label>
              <select id="d-front" name="front" className="input" defaultValue={state?.front && pages.some((p) => p.id === state.front) ? state.front : ""}>
                <option value="">{pages.length === 1 ? `Automatic (${pages[0].title})` : root ? "Automatic (your main website)" : "Automatic (the website home)"}</option>
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>{p.title} (/{p.slug})</option>
                ))}
              </select>
              <p className="mt-1 text-[12px] text-faint">The page people see when they open the landing address without a /page.</p>
            </div>
          )}
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="root" checked={root} onChange={(e) => setRoot(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--accent)]" />
            <span>
              Put my main website on this domain too
              <span className="block text-[12px] text-faint">Turn off if your website lives somewhere else (Squarespace, Wix…): then only the landing pages use your domain, and no records for your main site are asked for.</span>
            </span>
          </label>
          {res.message && <p role={res.ok ? "status" : "alert"} className={`rounded-md px-3 py-2 text-sm sm:col-span-2 ${res.ok ? "bg-accent-tint text-accent" : "bg-bad/10 text-bad"}`}>{res.message}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
          {state && (
            <button type="button" className="btn-ghost" onClick={() => confirm(`Disconnect ${state.domain}? Links go back to the Tailor Waves address.`) && disconnect()}>
              Disconnect
            </button>
          )}
          <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : state ? "Save" : "Connect domain"}</button>
        </div>
      </form>

      {state && (
        <section className="card">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold">Status</h2>
            <span className={`rounded px-2 py-0.5 text-xs font-medium ${state.verified ? "bg-accent-tint text-accent" : "bg-warn/10 text-warn"}`}>{state.verified ? "Live" : "Waiting for DNS"}</span>
          </div>
          <ul className="divide-y divide-line-soft">
            {state.hosts.map((h) => (
              <li key={h.host} className="flex items-center gap-2.5 px-4 py-2.5 text-sm">
                {h.ok ? <CheckCircle2 className="h-4 w-4 text-accent" aria-label="Working" /> : <CircleDashed className="h-4 w-4 text-faint" aria-label="Not yet" />}
                <span className="num">{h.host}</span>
                <span className="ml-auto text-[13px] text-muted">{h.kind === "home" ? "Website" : "Landing pages"}</span>
              </li>
            ))}
          </ul>
          {state.taken && (
            <p className="border-t border-line px-4 py-3 text-[13px] text-warn">Another business on Tailor Waves already uses {state.domain}. If it’s yours, remove it from that business first (or contact support).</p>
          )}
          {!state.verified && !state.taken && records.length > 0 && (
            <div className="border-t border-line p-4">
              <p className="mb-2 text-[13px] text-muted">Add these at your domain provider (GoDaddy, Namecheap, Cloudflare…), then come back to this tab — it checks again each time. DNS can take up to an hour. The TXT record proves the domain is yours; keep it in place.</p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="text-faint">
                    <tr><th className="py-1 pr-4 font-medium">Type</th><th className="py-1 pr-4 font-medium">Name</th><th className="py-1 font-medium">Value</th></tr>
                  </thead>
                  <tbody className="num">
                    {records.map((r) => (
                      <tr key={`${r.type}|${r.name}|${r.value}`} className="border-t border-line-soft">
                        <td className="py-1.5 pr-4">{r.type}</td>
                        <td className="py-1.5 pr-4">{r.name}</td>
                        <td className="break-all py-1.5">{r.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {!state.automatic && (
            <p className="border-t border-line px-4 py-3 text-[13px] text-muted">This address isn’t switched on at Tailor Waves’ hosting yet, so it shows a “not found” page even with the right records. Ask support to switch on {state.hosts.map((h) => h.host).join(", ")} after you add the records.</p>
          )}
        </section>
      )}

      {state && state.forwards.length > 0 && (
        <section className="card">
          <div className="border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold">Old landing addresses</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              Links to these keep working, so ads and printed links never break. {state.verified ? <>Each visit goes to the same page on <span className="num text-ink">{landingNow}</span>.</> : <>They show your pages until <span className="num text-ink">{landingNow}</span> is live, then send visitors there.</>} Keep their DNS records at your domain provider.
            </p>
          </div>
          <ul className="divide-y divide-line-soft">
            {state.forwards.map((h) => (
              <li key={h.host} className="flex items-center gap-2.5 px-4 py-2.5 text-sm">
                {h.ok ? <CheckCircle2 className="h-4 w-4 text-accent" aria-label="Working" /> : <CircleDashed className="h-4 w-4 text-faint" aria-label="Not pointing here" />}
                <span className="num">{h.host}</span>
                <span className="ml-auto text-[13px] text-muted">{state.verified ? `→ ${landingNow}` : "Shows your pages"}</span>
                <button type="button" className="btn-ghost px-2 py-1 text-[13px]" onClick={() => confirm(`Stop forwarding ${h.host}? Links to it will stop working.`) && stopForwarding(h.host)}>
                  Stop
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
