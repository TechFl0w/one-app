import Link from "next/link";
import { SettingsTabs } from "@/components/settings/SettingsTabs";
import { company, LEGAL_VERSION } from "@/legal/company";
import { Logo } from "@/components/brand/Brand";

export const metadata = { title: "Legal — Tailor Waves" };

/** Terms, privacy, the DPA, sub-processors and security: public, with a tab menu across the top. */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  const c = company();
  const tabs = [
    { href: "/legal/terms", label: "Terms" },
    { href: "/legal/privacy", label: "Privacy" },
    { href: "/legal/data-deletion", label: "Delete your data" },
    { href: "/legal/staff-texts", label: "Text messages" },
    { href: "/legal/dpa", label: "Data processing" },
    { href: "/legal/subprocessors", label: "Sub-processors" },
    { href: "/legal/security", label: "Security" },
  ];
  return (
    <div className="min-h-full bg-ground px-4 py-10">
      <div className="mx-auto max-w-3xl">
        <Link href="/" aria-label="Tailor Waves" className="inline-flex text-ink">
          <Logo size={32} />
        </Link>
      </div>
      <div className="mt-6">
        <SettingsTabs tabs={tabs} />
      </div>
      <article className="legal mx-auto max-w-3xl space-y-4 text-[15px] leading-relaxed">
        {!c.reviewed && (
          <p role="note" className="rounded-lg border border-line bg-card px-4 py-3 text-sm text-warn">
            Draft — these texts haven’t been reviewed by a lawyer yet and may change before launch.
          </p>
        )}
        {children}
        <p className="border-t border-line pt-4 text-[13px] text-muted">
          Version {LEGAL_VERSION} · {c.who} · Questions: {c.supportEmail}
          {c.statusUrl && (
            <>
              {" "}· <a href={c.statusUrl} className="underline">System status</a>
            </>
          )}
        </p>
      </article>
    </div>
  );
}
