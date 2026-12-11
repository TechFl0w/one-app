import { describe, expect, it } from "vitest";
import { demoBlueprint } from "@/demo/salon";
import { csvCell, exportReadme, recordFiles, tableCsv, tableFileNames, zipPathForFile, type ExportRecord } from "./exportData";

const bp = demoBlueprint;
const rec = (table_id: string, data: Record<string, unknown>, id = "r1"): ExportRecord => ({ id, table_id, data, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" });

describe("data export", () => {
  it("quotes CSV cells and defuses spreadsheet formulas", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("-12.5")).toBe("-12.5");
    expect(csvCell(null)).toBe("");
  });

  it("writes a table with labels as headers and choices as their labels", () => {
    const table = bp.tables.find((t) => t.fields.some((f) => f.type === "choice"))!;
    const choice = table.fields.find((f) => f.type === "choice")!;
    const opt = choice.type === "choice" ? choice.options[0] : null;
    const csv = tableCsv(table, [rec(table.id, { [choice.id]: opt!.id })]);
    const [head, row] = csv.trim().split("\r\n");
    expect(head.split(",")[0]).toBe("id");
    expect(head).toContain(choice.label);
    expect(row).toContain(opt!.label);
    expect(row).not.toContain(opt!.id);
  });

  it("gives every table its own file name", () => {
    const names = [...tableFileNames(bp).values()];
    expect(new Set(names).size).toBe(bp.tables.length);
    expect(names.every((n) => /^[a-z0-9_-]+$/.test(n))).toBe(true);
  });

  it("finds each attached file once, and keeps same-named files apart", () => {
    const table = { ...bp.tables[0], fields: [...bp.tables[0].fields, { id: "fld_photo", label: "Photo", type: "file" as const }] };
    const b = { ...bp, tables: [table, ...bp.tables.slice(1)] } as typeof bp;
    const f = (id: string) => ({ path: `biz/${table.id}/${id}/a.jpg`, name: "a.jpg" });
    const files = recordFiles(b, [rec(table.id, { fld_photo: f("x") }), rec(table.id, { fld_photo: f("x") }, "r2"), rec(table.id, { fld_photo: f("y") }, "r3")]);
    expect(files).toHaveLength(2);
    expect(zipPathForFile(files[0].path, files[0].name)).not.toBe(zipPathForFile(files[1].path, files[1].name));
    expect(zipPathForFile("biz/t/../../x", "../../evil")).not.toMatch(/\.\.\//);
  });

  it("explains itself", () => {
    expect(exportReadme(bp, { tables: {}, files: 3, filesSkipped: 1 }, new Date("2026-12-09T10:00:00Z"))).toMatch(/files-not-included\.csv/);
  });
});
