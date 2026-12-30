import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { portalPage } from "@/server/portal";
import { cssDeclarations, themeFontsHref, themeVars } from "@/theme/theme";
import { UnitPortal } from "@/components/portal/CustomerPortal";

export const metadata: Metadata = { title: "Your unit", robots: { index: false, follow: false } };

/** One of the customer's units from their portal: details, service history, billing and a request. */
export default async function PortalUnitPage({ params, searchParams }: PageProps<"/c/[token]/u/[unitId]">) {
  const { token, unitId } = await params;
  const sp = await searchParams;
  const paid = !!sp.paid;
  const sent = !!sp.sent;
  const page = await portalPage(token);
  // Only their own units: anything else reads as not found.
  if (!page || !page.view.units?.items.some((u) => u.id === unitId)) notFound();
  const vars = themeVars(page.theme);
  const fonts = themeFontsHref(page.theme);
  return (
    <main className="mx-auto w-full max-w-[880px] flex-1 px-3 py-6 sm:px-4 md:py-10">
      {fonts && <link rel="stylesheet" href={fonts} />}
      {Object.keys(vars).length > 0 && <style>{`:root{${cssDeclarations(vars)}}`}</style>}
      <UnitPortal token={token} page={page} unitId={unitId} paid={paid} sent={sent} />
    </main>
  );
}
