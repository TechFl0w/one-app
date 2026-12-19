import { getBusinessContext } from "@/server/context";
import { AppearanceForm } from "@/components/settings/AppearanceForm";
import { saveAppearance } from "../../appearance-actions";
import { keepStaffOut } from "@/server/settingsAccess";

/** Settings › Appearance: light or dark and the menu for the app; the booking page and website look. */
export default async function AppearancePage({ params }: PageProps<"/b/[businessId]/settings/appearance">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const { blueprint } = await getBusinessContext(businessId);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Appearance</h1>
        <p className="mt-1 text-sm text-muted">Light or dark and the menu for the app, and the colours and fonts your clients see on your booking page and website. You can also ask the assistant (“make it look like our shop”).</p>
      </div>
      <AppearanceForm theme={blueprint.theme ?? null} save={saveAppearance.bind(null, businessId)} />
    </div>
  );
}
