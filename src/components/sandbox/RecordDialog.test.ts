import { describe, expect, it } from "vitest";
import { amountText, newRecordDefaults, parseFormRequest } from "./RecordDialog";
import { TEMPLATES } from "@/templates";
import { sandboxSchema } from "@/sandbox/schema";
import { tableOrThrow, validateRecordInput } from "@/engine/records";
import type { SandboxSchema } from "@/sandbox/protocol";

const schema: SandboxSchema = {
  business: { name: "Test", timezone: "UTC", currency: "EUR" },
  tables: [{ id: "tbl_tenants", label: "Tenants", primaryField: "fld_name", fields: [{ id: "fld_name", label: "Name", type: "text" }, { id: "fld_room", label: "Room", type: "link", to: "tbl_rooms" }] }],
};

describe("openRecordForm requests from a frame", () => {
  it("accepts a known table and keeps only known fields", () => {
    expect(parseFormRequest({ table: "tbl_tenants", fields: ["fld_room", "fld_nope", 3], title: "New tenant", defaults: { fld_room: "r1" } }, schema)).toEqual({
      table: "tbl_tenants", recordId: undefined, fields: ["fld_room"], title: "New tenant", submitLabel: undefined, defaults: { fld_room: "r1" },
    });
  });
  it("rejects unknown tables and junk", () => {
    expect(() => parseFormRequest({ table: "tbl_secret" }, schema)).toThrow("Unknown table");
    expect(() => parseFormRequest("tbl_tenants", schema)).toThrow();
    expect(parseFormRequest({ table: "tbl_tenants", fields: [] }, schema).fields).toBeUndefined();
  });
});

describe("a new record's starting values", () => {
  // The "+ New" form sends these with every create: they must never include a calculated field
  // (a milestone's status follows its tasks; setting it is refused).
  it.each(TEMPLATES.map((t) => [t.id, t] as const))("are accepted on every table of %s", (_id, template) => {
    for (const answers of [{}, ...template.questions.filter((q) => q.kind === "multi").map((q) => ({ [q.id]: q.options.map((o) => o.id) }))]) {
      const bp = template.build({ name: "Co", timezone: "UTC" }, answers).blueprint;
      for (const t of sandboxSchema(bp).tables) {
        const defaults = newRecordDefaults(t);
        expect(t.fields.filter((f) => f.computed && f.id in defaults).map((f) => f.id), `${t.id}`).toEqual([]);
        // Only the defaults (required fields aside): nothing the server refuses as calculated.
        try {
          validateRecordInput(tableOrThrow(bp, t.id), defaults, "update");
        } catch (e) {
          throw new Error(`${template.id} ${t.id}: ${JSON.stringify((e as { errors?: unknown }).errors ?? String(e))}`);
        }
      }
    }
  });

  it("drops calculated fields a screen tries to prefill", () => {
    const t = { id: "tbl_m", label: "Milestones", fields: [
      { id: "fld_s", label: "Status", type: "status", computed: true, options: [{ id: "opt_on_track", label: "On track" }] },
      { id: "fld_p", label: "Project", type: "link", to: "tbl_p" },
    ] } as SandboxSchema["tables"][number];
    expect(newRecordDefaults(t, { fld_s: "opt_on_track", fld_p: "p1" })).toEqual({ fld_p: "p1" });
  });
});

describe("the amount question in the form's footer", () => {
  const t = { fields: [{ id: "fld_price", label: "Purchase price" }] };
  it("names the field and both amounts", () => {
    expect(amountText(t, [{ field: "fld_price", from: 850000, to: 890000 }], "CAD")).toMatch(/^Purchase price changes from .*850,000.* to .*890,000.*\.$/);
    expect(amountText(t, [{ field: "fld_price", from: 10, to: null }], "CAD")).toMatch(/^Purchase price gets cleared/);
    expect(amountText(t, [], "CAD")).toBe("This changes an amount.");
  });
});
