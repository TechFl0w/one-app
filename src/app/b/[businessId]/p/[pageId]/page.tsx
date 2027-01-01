import { cookies } from "next/headers";
import { withComputed } from "@/engine/computed";
import { scopesFromCookies } from "@/engine/scope";
import { getBusinessContext, getDevice } from "@/server/context";
import { supabaseStore } from "@/server/store";
import { PageView } from "@/components/page/PageView";
import { EditablePage } from "@/components/page/EditablePage";
import { submitRecordForm } from "../../actions";
import { NewEnquiries } from "@/components/enquiries/NewEnquiries";
import { sandboxCreate, sandboxGet, sandboxList, sandboxListMany, sandboxFileUrl, sandboxFileUrls, sandboxSendDocument, sandboxDocumentLink, sandboxInvoiceFromQuote, sandboxInvoiceWork, sandboxFreeTimes, sandboxBookTime, sandboxRemove, sandboxUpdate, sandboxUploadTarget, sandboxReadPlate, sandboxPositions, sandboxReorder, sandboxCheckInPlate, sandboxPortalLink, sandboxSendPortalLink } from "../../sandbox-actions";

export default async function BusinessPage({ params, searchParams }: PageProps<"/b/[businessId]/p/[pageId]">) {
  const { businessId, pageId } = await params;
  const [{ blueprint, userId, supabase }, device, jar] = await Promise.all([getBusinessContext(businessId), getDevice(), cookies()]);
  const page = blueprint.pages.find((p) => p.id === pageId);
  // A page only in the unsaved Edit-mode draft (or removed) is resolved on the client.
  if (!page) return <EditablePage pageId={pageId} device={device} userId={userId} rendered={{}} />;
  // Today starts with website enquiries nobody has answered yet.
  const today = pageId === "pg_today" ? <NewEnquiries supabase={supabase} businessId={businessId} blueprint={blueprint} /> : null;
  return (
    <>
    {today}
    <PageView
      page={page}
      device={device}
      userId={userId}
      env={{
        params: await searchParams,
        // The build site (or unit, project) picked above boards and calendars.
        scopes: scopesFromCookies(jar.getAll()),
        // Used on the server only (BlockView renders each screen with its own code).
        blueprint,
        store: withComputed(supabaseStore(supabase, businessId), blueprint),
        formAction: (tableId, fields) => submitRecordForm.bind(null, businessId, tableId, fields),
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
    </>
  );
}
