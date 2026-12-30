import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { portalPage } from "@/server/portal";
import { cssDeclarations, themeFontsHref, themeVars } from "@/theme/theme";
import { CustomerPortal } from "@/components/portal/CustomerPortal";

export const metadata: Metadata = { title: "Your account", robots: { index: false, follow: false } };

/** A customer's private portal: their units, jobs, work to approve, what they owe, and requests. */
export default async function PortalPage({ params, searchParams }: PageProps<"/c/[token]">) {
  const { token } = await params;
  const sp = await searchParams;
  const paid = !!sp.paid;
  const sent = !!sp.sent;
  const page = await portalPage(token);
  if (!page) notFound();
  const vars = themeVars(page.theme);
  const fonts = themeFontsHref(page.theme);
  return (
    <main className="mx-auto w-full max-w-[880px] flex-1 px-3 py-6 sm:px-4 md:py-10">
      {fonts && <link rel="stylesheet" href={fonts} />}
      {Object.keys(vars).length > 0 && <style>{`:root{${cssDeclarations(vars)}}`}</style>}
      <CustomerPortal token={token} page={page} paid={paid} sent={sent} />
    </main>
  );
}
