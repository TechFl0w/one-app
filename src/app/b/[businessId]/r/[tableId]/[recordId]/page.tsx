import { withComputed } from "@/engine/computed";
import { getBusinessContext, getDevice } from "@/server/context";
import { supabaseStore } from "@/server/store";
import { getAccount } from "@/server/payments";
import { signPhotos } from "@/server/site";
import { RecordPageView } from "@/components/page/RecordPageView";
import { submitRecordForm } from "../../../actions";
import { sandboxCreate, sandboxGet, sandboxList, sandboxListMany, sandboxFileUrl, sandboxFileUrls, sandboxSendDocument, sandboxDocumentLink, sandboxInvoiceFromQuote, sandboxInvoiceWork, sandboxFreeTimes, sandboxBookTime, sandboxRemove, sandboxUpdate, sandboxUploadTarget, sandboxReadPlate, sandboxPositions, sandboxReorder, sandboxCheckInPlate, sandboxPortalLink, sandboxSendPortalLink } from "../../../sandbox-actions";

/** A record's own page (docs: record pages). */
export default async function RecordPage({ params, searchParams }: PageProps<"/b/[businessId]/r/[tableId]/[recordId]">) {
  const { businessId, tableId, recordId } = await params;
  const [{ blueprint, userId, supabase }, device] = await Promise.all([getBusinessContext(businessId), getDevice()]);
  const hasInvoices = blueprint.documents?.some((d) => d.kind === "invoice" && d.table === tableId);
  const isDocument = blueprint.documents?.some((d) => d.table === tableId);
  const [account, photos] = await Promise.all([
    hasInvoices ? getAccount(supabase, businessId).catch(() => null) : null,
    // Quotes and invoices carry the business's logo.
    isDocument && blueprint.business.logo ? signPhotos(businessId, [blueprint.business.logo.path]).catch(() => ({}) as Record<string, string>) : ({} as Record<string, string>),
  ]);
  const documentLogo = blueprint.business.logo ? photos[blueprint.business.logo.path] : undefined;
  return (
    <RecordPageView
      tableId={tableId}
      recordId={recordId}
      device={device}
      userId={userId}
      env={{
        params: await searchParams,
        blueprint,
        ...(hasInvoices ? { payments: { ready: !!account?.chargesEnabled, settingsHref: `/b/${businessId}/settings/payments` } } : {}),
        ...(isDocument ? { documentSettingsHref: `/b/${businessId}/settings/documents`, ...(documentLogo ? { documentLogo } : {}) } : {}),
        store: withComputed(supabaseStore(supabase, businessId), blueprint),
        formAction: (t, fields) => submitRecordForm.bind(null, businessId, t, fields),
        sandbox: {
          basePath: `/b/${businessId}`,
          bridge: {
            list: sandboxList.bind(null, businessId),
            listMany: sandboxListMany.bind(null, businessId),
            get: sandboxGet.bind(null, businessId),
            create: sandboxCreate.bind(null, businessId),
            update: sandboxUpdate.bind(null, businessId),
            remove: sandboxRemove.bind(null, businessId),
            uploadTarget: sandboxUploadTarget.bind(null, businessId),
            readPlate: sandboxReadPlate.bind(null, businessId),
            positions: sandboxPositions.bind(null, businessId),
            reorder: sandboxReorder.bind(null, businessId),
            checkInPlate: sandboxCheckInPlate.bind(null, businessId),
            portalLink: sandboxPortalLink.bind(null, businessId),
            sendPortalLink: sandboxSendPortalLink.bind(null, businessId),
            fileUrl: sandboxFileUrl.bind(null, businessId),
            fileUrls: sandboxFileUrls.bind(null, businessId),
            sendDocument: sandboxSendDocument.bind(null, businessId),
            documentLink: sandboxDocumentLink.bind(null, businessId),
            invoiceFromQuote: sandboxInvoiceFromQuote.bind(null, businessId),
            invoiceWork: sandboxInvoiceWork.bind(null, businessId),
            freeTimes: sandboxFreeTimes.bind(null, businessId),
            bookTime: sandboxBookTime.bind(null, businessId),
          },
        },
      }}
    />
  );
}
