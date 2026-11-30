import { getBusinessContext } from "@/server/context";
import { AppearanceForm } from "@/components/settings/AppearanceForm";
import { saveAppearance } from "../../appearance-actions";

/** Settings › Appearance: accent, font, corners, buttons and where the menu sits. */
export default async function AppearancePage({ params }: PageProps<"/b/[businessId]/settings/appearance">) {
  const { businessId } = await params;
  const { blueprint } = await getBusinessContext(businessId);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Appearance</h1>
        <p className="mt-1 text-sm text-muted">How the app looks for you and your team. You can also ask the assistant (“make it look like our shop”).</p>
      </div>
      <AppearanceForm theme={blueprint.theme ?? null} save={saveAppearance.bind(null, businessId)} />
    </div>
  );
}
