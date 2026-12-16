import { redirect } from "next/navigation";
import { menuPages } from "@/engine/layout";
import { startPlan } from "@/server/startPlan";
import { planBase } from "../bridge";

export default async function StartPreviewHome({ params }: PageProps<"/start/preview/[plan]">) {
  const { plan } = await params;
  const first = menuPages(startPlan(plan).blueprint).find((p) => !p.recordOf);
  redirect(first ? `${planBase(plan)}/p/${first.id}` : "/start");
}
