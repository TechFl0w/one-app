import Link from "next/link";
import { getBusinessContext } from "@/server/context";
import { siteDomainState, siteUrlsFor } from "@/server/siteDomain";
import { checkSite, googleProfileGuide } from "@/engine/seo";
import { tagline } from "@/engine/site";
import { SeoFindings, SeoPageCheck, SeoScore } from "@/components/site/SeoCheckup";
import { checkWebsite } from "./actions";

/** Website › Search: how well the website can be found on Google, what to fix, and the Google Business Profile steps. */
export default async function WebsiteSearchPage({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  const { supabase, blueprint: bp } = await getBusinessContext(businessId);
  const site = bp.site;
  const [urls, domain] = site ? await Promise.all([siteUrlsFor(supabase, businessId).catch(() => null), siteDomainState(supabase, businessId).catch(() => null)]) : [null, null];
  const report = site ? checkSite(bp, { customDomain: !!domain?.verified, starterDescription: `${bp.business.name}: ${tagline(bp)}`.slice(0, 200) }) : null;
  const home = urls?.home && /^https:\/\//.test(urls.home) ? urls.home : undefined;
  const guide = googleProfileGuide(bp, { website: home });
  return (
    <div className="mx-auto max-w-4xl">
      <Link href={`/b/${businessId}/website`} className="text-[13px] text-muted hover:text-ink">← Website</Link>
      <h1 className="mt-1 text-[22px] font-semibold tracking-[-0.02em]">Search</h1>
      <p className="mb-5 mt-1 max-w-2xl text-sm text-muted">How well your website can be found on Google, and what to fix first. Your site already has a sitemap and tells Google your business type, address, phone, hours and services.</p>

      {!site || !report ? (
        <div className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">
          You don’t have a website yet. <Link href={`/b/${businessId}/website`} className="text-accent hover:underline">Make your website</Link> and its checkup shows here.
        </div>
      ) : (
        <div className="space-y-5">
          <section className="card p-5">
            <SeoScore score={report.score} label="your website’s setup" />
            <div className="mt-3">
              <SeoFindings findings={report.findings} />
            </div>
          </section>

          <section className="card p-5">
            <h2 className="text-[15px] font-semibold">Check a live page</h2>
            <p className="mb-3 mt-0.5 text-[13px] text-muted">Reads the page the way Google does. Try your own address, or a shop’s current website to show what it’s missing.</p>
            <SeoPageCheck action={checkWebsite.bind(null, businessId)} defaultUrl={home} />
          </section>

          <section className="card p-5">
            <h2 className="text-[15px] font-semibold">Google Business Profile</h2>
            <p className="mb-3 mt-0.5 text-[13px] text-muted">{guide.why}</p>
            <div className="mb-3 rounded-md border border-line bg-ground p-3 text-[13px]">
              <p className="text-xs text-muted">Use exactly these, the same as on your website</p>
              <p className="mt-1 font-medium">{guide.consistent.name}</p>
              {guide.consistent.address && <p>{guide.consistent.address}</p>}
              {guide.consistent.phone && <p>{guide.consistent.phone}</p>}
            </div>
            <ol className="list-decimal space-y-1.5 pl-5 text-[13px]">
              {guide.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
            {home && (
              <p className="mt-3 text-[13px] text-muted">
                Also add your site to Google Search Console and submit <span className="font-mono text-xs">{home.replace(/\/$/, "")}/sitemap.xml</span>, so Google finds every page.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
