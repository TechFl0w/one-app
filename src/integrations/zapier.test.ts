import { describe, expect, it } from "vitest";
import type { Blueprint, Table } from "@/schema/blueprint";
import { ENQUIRY_TABLE } from "@/engine/enquiries";
import { inputFields, linkedIds, outputFields, resolveTable, statusFields, zapierInput, zapierRecord, zapierTables, ZapierInputError } from "./zapier";

const clients: Table = {
  id: "tbl_clients",
  label: "Clients",
  primaryField: "fld_name",
  fields: [
    { id: "fld_name", label: "Name", type: "text", required: true },
    { id: "fld_email", label: "Email", type: "email" },
    { id: "fld_alarm", label: "Alarm code", type: "text", sensitive: true },
  ],
};

const bookings: Table = {
  id: "tbl_bookings",
  label: "Bookings",
  fields: [
    { id: "fld_title", label: "Title", type: "text" },
    { id: "fld_client", label: "Client", type: "link", to: "tbl_clients" },
    { id: "fld_status", label: "Status", type: "status", options: [{ id: "opt_booked", label: "Booked" }, { id: "opt_done", label: "Done" }] },
    { id: "fld_tags", label: "Tags", type: "choice", multiple: true, options: [{ id: "opt_new", label: "New client" }, { id: "opt_vip", label: "VIP" }] },
    { id: "fld_price", label: "Price", type: "money" },
    { id: "fld_paid", label: "Paid", type: "checkbox" },
    { id: "fld_start", label: "Start", type: "datetime" },
    { id: "fld_photo", label: "Photo", type: "file" },
    { id: "fld_total", label: "Total", type: "formula", expression: "fld_price * 2" },
  ],
};

const enquiries: Table = { id: ENQUIRY_TABLE, label: "Enquiries", fields: [{ id: "fld_eq_name", label: "Name", type: "text" }] };

const bp = {
  tables: [bookings, clients, enquiries, { id: "tbl_aaa", label: "Animals", fields: [] }],
  scheduling: { bookings: { table: "tbl_bookings" }, clients: { table: "tbl_clients" } },
  documents: [],
} as unknown as Blueprint;

describe("tables", () => {
  it("resolves ids and aliases, and says plainly when a business has no such table", () => {
    expect(resolveTable(bp, "tbl_clients").id).toBe("tbl_clients");
    expect(resolveTable(bp, "@bookings").id).toBe("tbl_bookings");
    expect(resolveTable(bp, "@enquiries").id).toBe(ENQUIRY_TABLE);
    expect(() => resolveTable(bp, "@invoices")).toThrow("no invoices");
    expect(() => resolveTable(bp, "tbl_nope")).toThrow(ZapierInputError);
    expect(() => resolveTable(bp, null)).toThrow("Pick a table");
  });

  it("lists enquiries, bookings and clients first", () => {
    expect(zapierTables(bp).map((t) => t.label)).toEqual(["Enquiries", "Bookings", "Clients", "Animals"]);
  });
});

describe("fields", () => {
  it("offers only fields a Zap may write, with choices and list flags", () => {
    const f = inputFields(bookings, bp.tables);
    expect(f.map((x) => x.key)).toEqual(["fld_title", "fld_client", "fld_status", "fld_tags", "fld_price", "fld_paid", "fld_start"]);
    expect(f.find((x) => x.key === "fld_status")?.choices).toEqual({ opt_booked: "Booked", opt_done: "Done" });
    expect(f.find((x) => x.key === "fld_tags")?.list).toBe(true);
    expect(f.find((x) => x.key === "fld_client")?.helpText).toMatch(/Clients/);
    expect(inputFields(clients, bp.tables).map((x) => x.key)).toEqual(["fld_name", "fld_email"]);
    expect(inputFields(clients, bp.tables)[0].required).toBe(true);
    expect(inputFields(clients, bp.tables, { forUpdate: true })[0].required).toBeUndefined();
  });

  it("describes output without private fields, with a name beside each link", () => {
    const keys = outputFields(bookings).map((x) => x.key);
    expect(keys).toContain("fld_client__name");
    expect(keys).toContain("fld_total");
    expect(outputFields(clients).map((x) => x.key)).not.toContain("fld_alarm");
  });

  it("lists single status fields for the status trigger", () => {
    expect(statusFields(bookings).map((f) => f.id)).toEqual(["fld_status"]);
  });
});

describe("records out", () => {
  const row = {
    id: "11111111-1111-4111-8111-111111111111",
    tableId: "tbl_bookings",
    createdAt: "2026-12-19T01:00:00.000Z",
    updatedAt: "2026-12-19T02:00:00.000Z",
    data: { fld_title: "Adjustment", fld_client: "22222222-2222-4222-8222-222222222222", fld_status: "opt_booked", fld_tags: ["opt_vip"], fld_photo: { path: "b/x.jpg", name: "x.jpg" } },
  };

  it("flattens with labels and link names", () => {
    const names = new Map([["22222222-2222-4222-8222-222222222222", "Kim Lee"]]);
    const out = zapierRecord(bookings, row, { names });
    expect(out).toMatchObject({ id: row.id, record_id: row.id, fld_status: "Booked", fld_tags: ["VIP"], fld_client: "22222222-2222-4222-8222-222222222222", fld_client__name: "Kim Lee", fld_photo: "x.jpg" });
    expect(linkedIds(bookings, [row])).toEqual(["22222222-2222-4222-8222-222222222222"]);
  });

  it("gives each change and each status its own id, so a Zap runs once per change", () => {
    expect(zapierRecord(bookings, row, { idMode: "change" }).id).toBe(`${row.id}:2026-12-19T02:00:00.000Z`);
    expect(zapierRecord(bookings, row, { idMode: { field: "fld_status" } }).id).toBe(`${row.id}:fld_status:opt_booked`);
  });

  it("never sends private fields", () => {
    const out = zapierRecord(clients, { ...row, tableId: "tbl_clients", data: { fld_name: "Kim", fld_alarm: "1234" } });
    expect(out).not.toHaveProperty("fld_alarm");
    expect(Object.values(out)).not.toContain("1234");
  });
});

describe("records in", () => {
  it("takes ids or labels, choice labels, and plain numbers", () => {
    expect(zapierInput(bookings, { Title: "Walk-in", fld_status: "Done", Tags: "VIP, New client", Price: "$1,049.50", Paid: "yes", Start: "2026-12-20T17:00:00Z" })).toEqual({
      fld_title: "Walk-in",
      fld_status: "opt_done",
      fld_tags: ["opt_vip", "opt_new"],
      fld_price: 1049.5,
      fld_paid: true,
      fld_start: "2026-12-20T17:00:00.000Z",
    });
  });

  it("skips fields Zapier left empty instead of clearing them", () => {
    expect(zapierInput(bookings, { fld_title: "", fld_status: null, fld_tags: [] })).toEqual({});
  });

  it("refuses unknown fields, wrong choices, private and computed fields with a message to act on", () => {
    expect(() => zapierInput(bookings, { Colour: "red" })).toThrow("no field called “Colour”");
    expect(() => zapierInput(bookings, { fld_status: "Lost" })).toThrow("Booked, Done");
    expect(() => zapierInput(bookings, { fld_price: "lots" })).toThrow("needs a number");
    expect(() => zapierInput(clients, { fld_alarm: "1234" })).toThrow("can’t be set");
    expect(() => zapierInput(bookings, { fld_total: 3 })).toThrow("can’t be set");
    expect(() => zapierInput(bookings, [1])).toThrow(ZapierInputError);
  });
});
