import { Suspense } from "react";
import { BlockLoading } from "@/components/blocks/BlockLoading";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type { Blueprint } from "@/schema/blueprint";
import type { Device } from "@/engine/layout";
import { recordLabel } from "@/engine/blockData";
import { listPageFor, recordPageFor } from "@/engine/recordPage";
import { parentFieldOf } from "@/engine/hierarchy";
import { PortalShare } from "@/components/portal/PortalShare";
import { portalPlan } from "@/engine/portal";
import { InvoiceWork } from "@/components/documents/InvoiceWork";
import { BlockView, type BlockEnv } from "@/components/blocks/BlockView";
import { PageView } from "./PageView";

/**
 * A record's own page: everything about one car, job or customer. The table's designed record
 * page when there is one (editable like any page), else the default: details + every list of
 * linked records.
 */
export async function RecordPageView({ tableId, recordId, device, userId, env }: { tableId: string; recordId: string; device: Device; userId?: string; env: BlockEnv & { blueprint: Blueprint } }) {
  const bp = env.blueprint;
  const table = bp.tables.find((t) => t.id === tableId);
  const found = recordPageFor(bp, tableId);
  const [record] = table ? await env.store.getMany(tableId, [recordId]) : [];
  const basePath = env.sandbox?.basePath ?? "";
  // Back to the page that lists this table best: a full list of it (no filters) beats a filtered one.
  const listPage = listPageFor(bp, tableId);
  // A record that belongs to another (a pet to its owner, a room to its building) leads with it.
  const parentF = table ? parentFieldOf(bp.tables, tableId) : undefined;
  const parentId = parentF && record ? record.data[parentF.id] : undefined;
  const parentTable = parentF && "to" in parentF ? bp.tables.find((t) => t.id === parentF.to) : undefined;
  const [parent] = parentTable && typeof parentId === "string" ? await env.store.getMany(parentTable.id, [parentId]) : [];
  // A client whose work is invoiced by period gets "Invoice work".
  const billing = bp.documents?.find((d) => d.kind === "invoice" && d.bill && bp.tables.find((t) => t.id === d.bill!.table)?.fields.some((f) => f.id === d.bill!.customer && f.type === "link" && f.to === tableId));
  // A customer (of a shop with jobs or units) gets their private portal link.
  const plan = table && record ? portalPlan(bp) : null;
  const portal = plan?.customers.table === tableId ? plan : null;
  const header = (
    <div className="mb-4 flex items-center gap-1 text-[13px] text-muted">
      {listPage ? (
        <Link href={`${basePath}/p/${listPage.id}`} className="-ml-2 inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-ink/[0.04] hover:text-ink">
          <ChevronLeft className="h-4 w-4" /> {listPage.label}
        </Link>
      ) : (
        <span>{table?.label}</span>
      )}
      {parent && parentTable && (
        <Link href={`${basePath}/r/${parentTable.id}/${parent.id}`} className="truncate rounded-md px-2 py-1 hover:bg-ink/[0.04] hover:text-ink">
          › {recordLabel(parentTable, parent)}
        </Link>
      )}
      {record && table && <span className="truncate font-medium text-ink">› {recordLabel(table, record)}</span>}
      {billing && record && table && <InvoiceWork table={billing.table} client={record.id} label={recordLabel(table, record)} />}
      {portal && record && table && <PortalShare table={table.id} id={record.id} label={recordLabel(table, record)} hasEmail={!!portal.customers.email && !!record.data[portal.customers.email]} />}
    </div>
  );
  if (!table || !found || !record) {
    return (
      <div className="mx-auto max-w-[1400px]">
        {header}
        <div className="rounded-lg border border-dashed border-line p-10 text-center text-sm text-muted">{table ? "This record was deleted or doesn’t exist." : "This table doesn’t exist (anymore)."}</div>
      </div>
    );
  }
  const scoped: BlockEnv = { ...env, recordId };
  if (found.designed) {
    return (
      <div>
        <div className="mx-auto max-w-[1400px]">{header}</div>
        <PageView page={found.page} device={device} userId={userId} env={scoped} />
      </div>
    );
  }
  // Default layout: details left, linked lists right, each as tall as its content (stacked on
  // phones). Half and half on wide screens so a long name and its facts have room to breathe;
  // with nothing linked, the details stay a readable width.
  const [details, ...lists] = found.page.layout.blocks;
  const show = (b: (typeof lists)[number]) => (
    <Suspense key={b.id} fallback={<BlockLoading block={b} blueprint={scoped.blueprint} />}>
      <BlockView block={b} env={scoped} />
    </Suspense>
  );
  return (
    <div className="mx-auto max-w-[1400px]">
      {header}
      {lists.length ? (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <div className="min-w-0">{details && show(details)}</div>
          <div className="flex min-w-0 flex-col gap-4">{lists.map(show)}</div>
        </div>
      ) : (
        <div className="max-w-3xl">{details && show(details)}</div>
      )}
    </div>
  );
}
