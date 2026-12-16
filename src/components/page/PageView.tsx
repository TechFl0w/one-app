import { Suspense } from "react";
import type { Page } from "@/schema/blueprint";
import type { Device } from "@/engine/layout";
import { BlockView, type BlockEnv } from "@/components/blocks/BlockView";
import { BlockLoading } from "@/components/blocks/BlockLoading";
import { EditablePage } from "./EditablePage";
import { isFullPageComponent } from "@/sandbox/schema";

/** Server part of a page: renders every block's content, then hands layout to EditablePage. */
export function PageView({ page, device, userId, env }: { page: Page; device: Device; userId?: string; env: BlockEnv }) {
  const blocks = new Map(
    [page.layout.blocks, ...Object.values(page.layoutOverrides ?? {}).map((o) => o?.blocks ?? [])].flat().map((b) => [b.id, b]),
  );
  const fullPage = isFullPageComponent(page.layout.blocks);
  // Each block shows as soon as its own data is in, so one slow list doesn't hold up the page.
  // Screens the assistant wrote load nothing here, so they render straight away.
  const rendered = Object.fromEntries(
    [...blocks.values()].map((b) => {
      const view = <BlockView key={b.id} block={b} env={env} fullPage={fullPage} />;
      return [b.id, b.type === "custom" ? view : <Suspense key={b.id} fallback={<BlockLoading block={b} blueprint={env.blueprint} />}>{view}</Suspense>];
    }),
  );
  return <EditablePage pageId={page.id} device={device} userId={userId} rendered={rendered} />;
}
