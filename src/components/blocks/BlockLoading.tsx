import type { Block, Blueprint } from "@/schema/blueprint";
import { BlockFrame } from "./BlockFrame";
import { blockTitle } from "./BlockView";

/** A block's frame while its data loads: its title, with a quiet placeholder underneath. */
export function BlockLoading({ block, blueprint }: { block: Block; blueprint: Blueprint }) {
  return (
    <BlockFrame title={blockTitle(block, blueprint)}>
      <div role="status" aria-label="Loading" className="space-y-2 p-1">
        <span className="block h-3 w-2/3 animate-pulse rounded bg-ground" />
        <span className="block h-3 w-1/2 animate-pulse rounded bg-ground" />
      </div>
    </BlockFrame>
  );
}
