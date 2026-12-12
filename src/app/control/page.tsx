import { loadOverview } from "@/server/control";
import { OverviewView, PERIODS } from "./OverviewView";

/** Tailor Waves at a glance (the control center's home): see OverviewView. */
export default async function Overview({ searchParams }: PageProps<"/control">) {
  const want = Number((await searchParams).days);
  const days = PERIODS.find((p) => p === want) ?? 30;
  return <OverviewView days={days} {...await loadOverview(days)} />;
}
