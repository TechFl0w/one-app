import type { Metadata } from "next";
import { AppShell } from "@/components/shell/AppShell";
import { forBrowser } from "@/server/clientBlueprint";
import { menuCounts } from "@/engine/menuCounts";
import { withComputed } from "@/engine/computed";
import { memoryStore } from "@/engine/store";
import { startPlan } from "@/server/startPlan";
import { planBase, planBridge } from "../bridge";

export const metadata: Metadata = { title: "Preview", robots: { index: false, follow: false } };

/** The app onboarding is about to build, with sample records, shown inside the wizard. Nothing is saved. */
export default async function StartPreviewLayout({ children, params }: LayoutProps<"/start/preview/[plan]">) {
  const { plan } = await params;
  const { blueprint, records } = startPlan(plan);
  const counts = await menuCounts(blueprint, withComputed(memoryStore(records), blueprint)).catch(() => ({}));
  return (
    <AppShell blueprint={forBrowser(blueprint)} mode={{ kind: "local" }} chat={false} counts={counts} basePath={planBase(plan)} sandbox={planBridge(plan)}>
      {children}
    </AppShell>
  );
}
