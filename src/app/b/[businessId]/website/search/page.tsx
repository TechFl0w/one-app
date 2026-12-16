import { redirect } from "next/navigation";

/** The Search screen is now a tab on the Website page; old links land there. */
export default async function WebsiteSearchPage({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  redirect(`/b/${businessId}/website?view=search`);
}
