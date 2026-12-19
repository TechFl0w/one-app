import { describe, expect, it } from "vitest";
import { demoBlueprint } from "@/demo/salon";
import { TEMPLATES } from "@/templates";
import type { Blueprint } from "@/schema/blueprint";
import { applyChangeSet } from "./changeSet";
import { checkDataRules } from "./dataRules";
import { contactTarget } from "./site";
import { EQ, ENQUIRY_TABLE, detailsText, enquiryClientTable, enquiryTableOps, enquiryValues, replySubject, timeAgo } from "./enquiries";

const withInbox = (bp: Blueprint) => applyChangeSet(bp, { baseVersion: bp.version, source: "system", summary: "Add an Enquiries inbox", ops: enquiryTableOps(bp) }).blueprint;

describe("the Enquiries inbox table", () => {
  it("is added once, linked to the business's clients, and then left alone", () => {
    const ops = enquiryTableOps(demoBlueprint);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ op: "addTable", table: { id: ENQUIRY_TABLE, label: "Enquiries", primaryField: EQ.name } });
    const bp = withInbox(demoBlueprint);
    const t = bp.tables.find((x) => x.id === ENQUIRY_TABLE)!;
    expect(t.fields.find((f) => f.id === EQ.client)).toMatchObject({ type: "link", to: demoBlueprint.scheduling!.clients.table });
    expect(t.fields.find((f) => f.id === EQ.status)).toMatchObject({ type: "status", options: expect.arrayContaining([expect.objectContaining({ id: "opt_eq_new", label: "New" }), expect.objectContaining({ id: "opt_eq_lost", label: "Lost" })]) });
    expect(enquiryTableOps(bp)).toEqual([]);
  });

  it("works for every template, with or without a clients table", () => {
    for (const tpl of TEMPLATES) {
      const base = tpl.build({ name: "Biz", timezone: "America/Vancouver" }, {}).blueprint;
      const bp = withInbox(base);
      expect(bp.tables.filter((t) => t.id === ENQUIRY_TABLE)).toHaveLength(1);
      expect(enquiryTableOps(bp)).toEqual([]);
      expect(checkDataRules(bp)).toEqual(checkDataRules(base));
      const link = bp.tables.find((t) => t.id === ENQUIRY_TABLE)!.fields.find((f) => f.id === EQ.client);
      expect(link ? (link as { to: string }).to : undefined).toBe(enquiryClientTable(base)?.id);
    }
  });

  it("gets its client link when a clients table turns up later", () => {
    const noClients: Blueprint = { ...demoBlueprint, scheduling: undefined, tables: demoBlueprint.tables.filter((t) => !/client/i.test(t.label) && !t.fields.some((f) => f.type === "link")), pages: [], automations: [], documents: undefined, recurring: undefined, site: undefined };
    const ops = enquiryTableOps(noClients);
    expect(ops).toHaveLength(1);
    const table = (ops[0] as { table: { fields: { id: string }[] } }).table;
    expect(table.fields.some((f) => f.id === EQ.client)).toBe(false);
    const later = { ...noClients, tables: [...noClients.tables, table as never, { id: "tbl_customers", label: "Customers", fields: [{ id: "fld_cust_name", label: "Name", type: "text" }] } as never] };
    expect(enquiryTableOps(later)).toEqual([{ op: "addField", tableId: ENQUIRY_TABLE, field: { id: EQ.client, label: "Client", type: "link", to: "tbl_customers" } }]);
  });
});

describe("enquiry values", () => {
  it("maps the form to field ids, new and received now, leaving out what's empty", () => {
    const now = new Date("2026-12-16T18:00:00Z");
    expect(enquiryValues({ name: " Sam Lee ", email: "sam@example.com", phone: "", message: "Leaky tap", service: "Plumbing", address: "12 Main St", details: "Budget: $500", from: "Website", clientId: "c1" }, now)).toEqual({
      [EQ.name]: "Sam Lee",
      [EQ.email]: "sam@example.com",
      [EQ.message]: "Leaky tap",
      [EQ.service]: "Plumbing",
      [EQ.address]: "12 Main St",
      [EQ.details]: "Budget: $500",
      [EQ.from]: "Website",
      [EQ.status]: "opt_eq_new",
      [EQ.received]: "2026-12-16T18:00:00.000Z",
      [EQ.client]: "c1",
    });
    expect(enquiryValues({ name: "" }, now)[EQ.name]).toBe("Someone");
  });

  it("saves as a valid record of the inbox", async () => {
    const { validateRecordInput } = await import("./records");
    const t = withInbox(demoBlueprint).tables.find((x) => x.id === ENQUIRY_TABLE)!;
    expect(() => validateRecordInput(t, enquiryValues({ name: "Sam", email: "sam@example.com", phone: "+1 604 555 1234" }), "create")).not.toThrow();
  });

  it("turns extra form answers into lines", () => {
    expect(detailsText({ Budget: "$5k", Rooms: 3, "": "x", Empty: " " })).toBe("Budget: $5k\nRooms: 3");
    expect(detailsText(" just text ")).toBe("just text");
    expect(detailsText(undefined)).toBe("");
  });

  it("words times and reply subjects plainly", () => {
    const now = new Date("2026-12-16T18:00:00Z");
    expect(timeAgo("2026-12-16T17:59:50Z", now)).toBe("just now");
    expect(timeAgo("2026-12-16T17:55:00Z", now)).toBe("5 minutes ago");
    expect(timeAgo("2026-12-16T15:00:00Z", now)).toBe("3 hours ago");
    expect(timeAgo("2026-12-15T17:00:00Z", now)).toBe("yesterday");
    expect(timeAgo("2026-12-12T18:00:00Z", now)).toBe("4 days ago");
    expect(replySubject("Bathroom refit", "Maple Plumbing")).toBe("Your enquiry about Bathroom refit");
    expect(replySubject(undefined, "Maple Plumbing")).toBe("Your enquiry to Maple Plumbing");
  });
});

describe("the website contact form's table", () => {
  it("is never the Enquiries inbox", () => {
    const bp = withInbox(demoBlueprint);
    expect(contactTarget(bp)?.table).toBe(demoBlueprint.scheduling!.clients.table);
    // Even a business with nothing else to add people to doesn't send the form into the inbox.
    const only = { ...bp, tables: bp.tables.filter((t) => t.id === ENQUIRY_TABLE).map((t) => ({ ...t, fields: t.fields.filter((f) => f.type !== "link") })), scheduling: undefined };
    expect(contactTarget(only as Blueprint)).toBeUndefined();
  });
});
