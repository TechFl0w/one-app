import { redirect } from "next/navigation";
import { myRole } from "@/server/settingsAccess";
import { getBusinessContext } from "@/server/context";
import { ImportWizard } from "@/components/import/ImportWizard";
import { importSpreadsheet } from "../import-actions";

export default async function ImportPage({ params }: PageProps<"/b/[businessId]/import">) {
  const { businessId } = await params;
  const { blueprint } = await getBusinessContext(businessId);
  if ((await myRole(businessId)) === "staff") redirect(`/b/${businessId}`);
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-5 text-[22px] font-semibold tracking-[-0.02em]">Import a spreadsheet</h1>
      <ImportWizard tables={blueprint.tables} basePath={`/b/${businessId}`} run={importSpreadsheet.bind(null, businessId)} />
    </div>
  );
}
