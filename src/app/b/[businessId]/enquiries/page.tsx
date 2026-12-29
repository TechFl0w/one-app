import { recordsById } from "@/server/records";
import { getBusinessContext } from "@/server/context";
import { ensureEnquiryTable } from "@/server/enquiries";
import { formatDateTime } from "@/components/blocks/format";
import { editableDocument } from "@/engine/documentDraft";
import { ENQUIRY_TABLE, EQ, NEW_ENQUIRY, clientFields, enquiryClientTable, isEnquiryStatus, timeAgo } from "@/engine/enquiries";
import { EnquiriesView, type EnquiryItem, type EnquiryTools } from "@/components/enquiries/EnquiriesView";

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);

/** Every website form, quote request and contact message, in one place, with what to do next. */
export default async function EnquiriesPage({ params }: PageProps<"/b/[businessId]/enquiries">) {
  const { businessId } = await params;
  const { supabase, blueprint } = await getBusinessContext(businessId);
  // The inbox is made on first visit (owners and admins), so the page always works.
  const bp = await ensureEnquiryTable(supabase, businessId, blueprint).catch((e) => {
    console.error("enquiries table:", e instanceof Error ? e.message : e);
    return blueprint;
  });
  const table = bp.tables.find((t) => t.id === ENQUIRY_TABLE);
  // Read as the signed-in member may see them (staff access applies).
  const { data } = table
    ? await supabase.rpc("query_records", { p_business_id: businessId, p_table_id: ENQUIRY_TABLE, p_filters: [], p_sort: [{ field: "_created_at", dir: "desc" }], p_limit: 500, p_offset: 0 })
    : { data: [] };
  const rows = (data ?? []) as { id: string; data: Record<string, unknown>; created_at: string }[];

  // Who each enquiry's client is (only when the link points at the business's clients table).
  const client = enquiryClientTable(bp);
  const link = table?.fields.find((f) => f.id === EQ.client);
  const clients = client && link?.type === "link" && link.to === client.id ? client : undefined;
  const cf: { name?: string; email?: string; phone?: string } = clients ? clientFields(clients) : {};
  const clientIds = [...new Set(rows.map((r) => str(r.data[EQ.client])).filter((x): x is string => !!x))];
  const names = new Map<string, string>();
  if (clients && cf.name && clientIds.length) {
    const found = await recordsById(supabase, businessId, clients.id, clientIds.slice(0, 500)).catch(() => []);
    for (const c of found) names.set(c.id, str(c.data[cf.name]) ?? "Client");
  }

  const now = new Date();
  const ctx = { timezone: bp.business.timezone };
  const items: EnquiryItem[] = rows.map((r) => {
    const d = r.data ?? {};
    const received = str(d[EQ.received]) ?? r.created_at;
    const clientId = str(d[EQ.client]);
    const status = d[EQ.status];
    return {
      id: r.id,
      name: str(d[EQ.name]) ?? "Someone",
      email: str(d[EQ.email]),
      phone: str(d[EQ.phone]),
      message: str(d[EQ.message]),
      service: str(d[EQ.service]),
      address: str(d[EQ.address]),
      details: str(d[EQ.details]),
      from: str(d[EQ.from]),
      status: isEnquiryStatus(status) ? status : NEW_ENQUIRY,
      clientId: clientId && names.has(clientId) ? clientId : undefined,
      clientName: clientId ? names.get(clientId) : undefined,
      received,
      ago: timeAgo(received, now),
      exact: formatDateTime(received, ctx),
    };
  });

  // What the one-click actions can do in this business.
  const quote = (bp.documents ?? []).find((d) => d.kind === "quote" && editableDocument(bp, d.table));
  const customer = quote ? bp.tables.find((t) => t.id === quote.table)?.fields.find((f) => f.id === quote.customer) : undefined;
  const bookingUrl = str((bp.business as Record<string, unknown>).bookingUrl);
  const sc = bp.scheduling;
  const tools: EnquiryTools = {
    business: bp.business.name,
    ...(clients ? { clients: { table: clients.id, ...cf } } : {}),
    ...(quote ? { quote: { table: quote.table, label: quote.label, ...(clients && customer?.type === "link" && customer.to === clients.id ? { customer: customer.id } : {}) } } : {}),
    ...(bookingUrl && /^https?:\/\//i.test(bookingUrl)
      ? { booking: { url: bookingUrl } }
      : sc && bp.tables.some((t) => t.id === sc.bookings.table)
        ? { booking: { table: sc.bookings.table, ...(clients && sc.clients.table === clients.id ? { client: sc.bookings.client } : {}) } }
        : {}),
  };

  return (
    <div className="mx-auto max-w-4xl">
      <EnquiriesView items={items} tools={tools} ready={!!table} fresh={bp.version !== blueprint.version} />
    </div>
  );
}
