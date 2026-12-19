import { redirect } from "next/navigation";
import { keepStaffOut } from "@/server/settingsAccess";

/** The website moved to its own menu item; old links still land there. */
export default async function OldWebsiteSettings({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const sp = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  if (sp.get("view") === "landing") redirect(`/b/${businessId}/landing-pages`);
  redirect(`/b/${businessId}/website${sp.size ? `?${sp}` : ""}`);
}
