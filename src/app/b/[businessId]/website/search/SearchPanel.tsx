import Link from "next/link";
import type { Blueprint } from "@/schema/blueprint";
import { checkSite, googleProfileGuide } from "@/engine/seo";
import { tagline } from "@/engine/site";
import { SeoFindings, SeoPageCheck, SeoScore } from "@/components/site/SeoCheckup";
import { checkWebsite } from "./actions";

/**
 * Website › Search: how well the live website can be found on Google, what to fix first, a check of
 * any live page, and the Google Business Profile steps. Checks the live site (what Google sees), not a draft.
 */
export function SearchPanel({ businessId, blueprint: bp, home, ownDomain }: { businessId: string; blueprint: Blueprint; home?: string; ownDomain: boolean }) {
  const report = checkSite(bp, { customDomain: ownDomain, starterDescription: `${bp.business.name}: ${tagline(bp)}`.slice(0, 200) });
  const website = home && /^https:\/\//.test(home) ? home : undefined;
  const guide = googleProfileGuide(bp, { website });
  // Only name what the site's structured data actually carries, so this line never contradicts a finding below.
  const facts = ["your business type", bp.business.address && "address", bp.business.phone && "phone", bp.scheduling?.hours && Object.keys(bp.scheduling.hours).length > 0 && "opening hours", "services"].filter(Boolean) as string[];
  const told = facts.length > 1 ? `${facts.slice(0, -1).join(", ")} and ${facts[facts.length - 1]}` : facts[0];
  return (
    <div className="max-w-3xl space-y-5">
      <p className="text-sm text-muted">How well your website can be found on Google, and what to fix first. Your site already has a sitemap and tells Google {told}.</p>

      <section className="card p-5">
        <SeoScore score={report.score} label="your website’s setup" />
        <div className="mt-3">
          <SeoFindings findings={report.findings} />
        </div>
        <p className="mt-4 border-t border-line pt-3 text-[13px] text-muted">
          Change a page’s search title and description under{" "}
          <Link href={`/b/${businessId}/website`} className="text-accent hover:underline">
            Pages
          </Link>
          , or ask the assistant to fix what it can.
        </p>
      </section>

      <section className="card p-5">
        <h2 className="text-[15px] font-semibold">Check a live page</h2>
        <p className="mb-3 mt-0.5 text-[13px] text-muted">Reads the page the way Google does. Try your own address, or a shop’s current website to show what it’s missing.</p>
        <SeoPageCheck action={checkWebsite.bind(null, businessId)} defaultUrl={website} />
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
        {website && (
          <p className="mt-3 text-[13px] text-muted">
            Also add your site to Google Search Console and submit <span className="font-mono text-xs">{website.replace(/\/$/, "")}/sitemap.xml</span>, so Google finds every page.
          </p>
        )}
      </section>
    </div>
  );
}
