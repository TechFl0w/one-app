import { withComputed } from "@/engine/computed";
import { memoryStore } from "@/engine/store";
import { getDevice } from "@/server/context";
import { startPlan } from "@/server/startPlan";
import { RecordPageView } from "@/components/page/RecordPageView";
import { notSaved, planBase, planBridge, planDevice } from "../../../../bridge";

export default async function StartPreviewRecord({ params, searchParams }: PageProps<"/start/preview/[plan]/r/[tableId]/[recordId]">) {
  const { plan, tableId, recordId } = await params;
  const { blueprint, records } = startPlan(plan);
  const query = await searchParams;
  return (
    <RecordPageView
      tableId={tableId}
      recordId={recordId}
      device={planDevice(query.view, await getDevice())}
      env={{ params: query, blueprint, store: withComputed(memoryStore(records), blueprint), formAction: notSaved, sandbox: { basePath: planBase(plan), bridge: planBridge(plan) } }}
    />
  );
}
