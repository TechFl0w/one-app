import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicDocument } from "@/server/documents";
import { DocumentView, documentFontHref } from "@/components/documents/DocumentView";
import { formatMoney } from "@/components/blocks/format";
import { CustomerActions } from "./CustomerActions";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** A quote or invoice a business sent: read it, accept it or pay it. No account needed. */
export default async function DocumentPage({ params, searchParams }: PageProps<"/d/[token]">) {
  const { token } = await params;
  const paid = !!(await searchParams).paid;
  const doc = await publicDocument(token, { viewed: true });
  if (!doc) notFound();
  const v = doc.view;
  const fontHref = documentFontHref(v.look.font);
  return (
    <main className="mx-auto w-full max-w-[880px] flex-1 px-3 py-6 sm:px-4 md:py-12">
      {fontHref && <link rel="stylesheet" href={fontHref} precedence="default" />}
      {paid && v.state !== "paid" && <p className="no-print mb-4 rounded-lg border border-[color-mix(in_srgb,var(--ok)_25%,var(--card))] bg-green-50 px-4 py-3 text-sm font-medium text-ok">Thank you — your payment went through. It can take a moment to show here.</p>}
      <DocumentView doc={v} audience="client" className="mx-auto rounded-[10px] shadow-[0_1px_3px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.05)]" />
      <div className="mt-4">
        <CustomerActions token={token} canAccept={v.canAccept} canPay={v.canPay} kind={v.kind} amount={formatMoney(v.balance ?? v.total, v.business.currency)} />
      </div>
    </main>
  );
}
