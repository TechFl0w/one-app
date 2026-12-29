import { redirect } from "next/navigation";
import { ownersOnlyPage } from "@/server/settingsAccess";

/** The Search screen is now a tab on the Website page; old links land there. */
export default async function WebsiteSearchPage({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  await ownersOnlyPage(businessId);
  redirect(`/b/${businessId}/website?view=search`);
}
