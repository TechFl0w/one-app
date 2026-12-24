import { getBusinessContext } from "@/server/context";
import { signPhotos } from "@/server/site";
import { DocumentsForm } from "@/components/settings/DocumentsForm";
import { DEFAULT_DOCUMENT_ACCENT, DEFAULT_DOCUMENT_FONT } from "@/engine/documents";
import { saveDocumentSettings } from "../../document-actions";
import { siteImageTarget } from "../../website/actions";
import { keepStaffOut } from "@/server/settingsAccess";

/** Settings › Documents: how quotes and invoices look, and what's on them. */
export default async function DocumentsSettingsPage({ params }: PageProps<"/b/[businessId]/settings/documents">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const { blueprint: bp } = await getBusinessContext(businessId);
  const b = bp.business;
  const logoUrl = b.logo ? (await signPhotos(businessId, [b.logo.path]).catch(() => ({}) as Record<string, string>))[b.logo.path] : undefined;
  const documents = (bp.documents ?? []).map((d) => ({ id: d.id, kind: d.kind, label: d.label, prefix: d.prefix ?? "", footer: d.footer ?? "", notes: d.notes ?? "", dueDays: d.dueDays }));
  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <div className="max-w-3xl">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Documents</h1>
        <p className="mt-1 text-sm text-muted">
          How your quotes and invoices look to clients, on screen, in the link you send and printed. You can also ask the assistant (“make our invoices match our website”).
        </p>
        {!documents.length && <p className="mt-2 text-sm text-muted">You don’t have quotes or invoices yet. Ask the assistant to add them, and they’ll use this look.</p>}
      </div>
      <DocumentsForm
        style={bp.documentStyle ?? null}
        inherited={{ accent: bp.site?.style?.colors?.brand ?? bp.theme?.colors?.accent ?? DEFAULT_DOCUMENT_ACCENT, font: bp.theme?.font ?? DEFAULT_DOCUMENT_FONT }}
        business={{
          name: b.name,
          currency: b.currency ?? "CAD",
          timezone: b.timezone,
          address: b.address ?? "",
          phone: b.phone ?? "",
          email: b.email ?? "",
          website: b.website ?? "",
          taxNumber: b.taxNumber ?? "",
          taxRate: b.taxRate,
          taxName: b.taxName,
          logo: b.logo ?? null,
          logoUrl,
        }}
        documents={documents}
        save={saveDocumentSettings.bind(null, businessId)}
        upload={siteImageTarget.bind(null, businessId)}
      />
    </div>
  );
}
