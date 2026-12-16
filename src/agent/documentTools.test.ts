import { describe, expect, it, vi } from "vitest";
import { executeOwnerTool } from "./ownerTools";
import { runConfirmedAction } from "./ownerAgent";
import type { DocumentsBackend, OwnerBackend } from "./types";
import type { Blueprint } from "@/schema/blueprint";

const Q = "00000000-0000-4000-8000-000000000001";
const bp = {
  business: { name: "Spark Electrics", timezone: "America/Vancouver", currency: "CAD" },
  tables: [{ id: "tbl_quotes", label: "Quotes", fields: [] }, { id: "tbl_clients", label: "Clients", fields: [] }],
  documents: [{ id: "doc_quote", table: "tbl_quotes", kind: "quote", label: "Quote" }],
} as unknown as Blueprint;

const preview = { to: "sjon@example.com", name: "Sjonnie", label: "Quote", number: "Q-0001", subject: "Quote Q-0001 from Spark Electrics", text: "Hi Sjonnie,\n\nYou can read it and accept it here:\nhttps://x/d/tok", total: 2000, currency: "CAD" };

function backend(docs: Partial<DocumentsBackend> = {}) {
  const documents: DocumentsBackend = {
    links: vi.fn(async () => ({ label: "Quote", number: "Q-0001", in_app: `https://x/b/biz/r/tbl_quotes/${Q}`, customer_link: "https://x/d/tok", state: "draft" })),
    emailPreview: vi.fn(async () => preview),
    send: vi.fn(async () => ({ link: "https://x/d/tok", emailed: true })),
    ...docs,
  };
  const b = {
    blueprint: async () => bp,
    createRecord: async (_t: string, v: Record<string, unknown>) => ({ id: Q, data: v, createdAt: "", updatedAt: "" }),
    documents,
  } as unknown as OwnerBackend;
  return { b, documents };
}

describe("quote and invoice tools", () => {
  it("gives a new quote's links straight away", async () => {
    const { b } = backend();
    const out = await executeOwnerTool("create_record", { table: "tbl_quotes", values: {} }, b, {}, () => "a1");
    expect(out).toMatchObject({ kind: "result", value: { links: { open_in_tailor_waves: `https://x/b/biz/r/tbl_quotes/${Q}`, customer_link: "https://x/d/tok" } } });
  });

  it("adds no links to other records", async () => {
    const { b, documents } = backend();
    const out = await executeOwnerTool("create_record", { table: "tbl_clients", values: {} }, b, {}, () => "a1");
    expect(out.kind === "result" && "links" in (out.value as object)).toBe(false);
    expect(documents.links).not.toHaveBeenCalled();
  });

  it("answers 'give me the link' with document_links", async () => {
    const { b } = backend();
    const out = await executeOwnerTool("document_links", { table: "tbl_quotes", id: Q }, b, {}, () => "a1");
    expect(out).toEqual({ kind: "result", value: { quote: "Q-0001", state: "draft", open_in_tailor_waves: `https://x/b/biz/r/tbl_quotes/${Q}`, customer_link: "https://x/d/tok" } });
  });

  it("never emails without the owner: send_document waits, showing who gets it and the email", async () => {
    const { b, documents } = backend();
    const out = await executeOwnerTool("send_document", { table: "tbl_quotes", id: Q }, b, {}, () => "a1");
    expect(out.kind).toBe("pending");
    expect(documents.send).not.toHaveBeenCalled();
    if (out.kind !== "pending") return;
    expect(out.action.items[0]).toBe("Email quote Q-0001 ($2,000.00) to Sjonnie at sjon@example.com");
    expect(out.action.items[1]).toBe("Subject: Quote Q-0001 from Spark Electrics");
    expect(out.action.items[2]).toContain("You can read it and accept it here");

    const done = await runConfirmedAction(b, out.action);
    expect(done.ok).toBe(true);
    expect(documents.send).toHaveBeenCalledWith("tbl_quotes", Q);
    expect(done.report).toBe("Emailed. Customer link: https://x/d/tok");
  });

  it("refuses at once when it can't be emailed, instead of asking the owner", async () => {
    const { b } = backend({ emailPreview: vi.fn(async () => { throw new Error("The quote’s client has no email address."); }) });
    const out = await executeOwnerTool("send_document", { table: "tbl_quotes", id: Q }, b, {}, () => "a1");
    expect(out).toEqual({ kind: "error", message: "The quote’s client has no email address." });
  });

  it("refuses a table that isn't a quote or invoice", async () => {
    const { b } = backend();
    const out = await executeOwnerTool("send_document", { table: "tbl_clients", id: Q }, b, {}, () => "a1");
    expect(out).toEqual({ kind: "error", message: "Clients isn’t a quote or invoice table." });
  });
});
