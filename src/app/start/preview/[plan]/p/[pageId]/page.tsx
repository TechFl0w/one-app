import { notFound } from "next/navigation";
import { withComputed } from "@/engine/computed";
import { memoryStore } from "@/engine/store";
import { getDevice } from "@/server/context";
import { startPlan } from "@/server/startPlan";
import { PageView } from "@/components/page/PageView";
import { notSaved, planBase, planBridge, planDevice } from "../../../bridge";

export default async function StartPreviewPage({ params, searchParams }: PageProps<"/start/preview/[plan]/p/[pageId]">) {
  const { plan, pageId } = await params;
  const { blueprint, records } = startPlan(plan);
  const page = blueprint.pages.find((p) => p.id === pageId);
  if (!page) notFound();
  const query = await searchParams;
  return (
    <PageView
      page={page}
      device={planDevice(query.view, await getDevice())}
      env={{ params: query, blueprint, store: withComputed(memoryStore(records), blueprint), formAction: notSaved, sandbox: { basePath: planBase(plan), bridge: planBridge(plan) } }}
    />
  );
}
