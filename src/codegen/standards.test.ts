import { describe, expect, it } from "vitest";
import { checkStandards, interactionWarnings } from "./standards";
import { demoBlueprint } from "@/demo/salon";
import type { Blueprint } from "@/schema/blueprint";

const withPhotos = {
  ...demoBlueprint,
  tables: [
    ...demoBlueprint.tables,
    {
      id: "tbl_photos",
      label: "Photos",
      primaryField: "fld_ph_title",
      fields: [
        { id: "fld_ph_title", label: "Caption", type: "text", required: true },
        { id: "fld_ph_file", label: "Photo", type: "file", required: true },
        { id: "fld_ph_date", label: "Taken on", type: "date" },
      ],
    },
  ],
} as Blueprint;

describe("app rules checked in code", () => {
  it("refuses add forms on the page unless asked for", () => {
    const src = '<RecordForm table="tbl_bookings" />';
    expect(checkStandards(src, demoBlueprint).errors[0]).toMatch(/pop-up/);
    expect(checkStandards(src, demoBlueprint, { inlineForm: true }).errors).toEqual([]);
    expect(checkStandards('openRecordForm({ table: "tbl_bookings" })', demoBlueprint).errors).toEqual([]);
  });
  it("asks for the parent to be shown, and for option ids instead of labels", () => {
    const { warnings } = checkStandards('const { records } = useRecords({ table: "tbl_bookings" }); r.data.fld_status === "Booked"', demoBlueprint);
    expect(warnings.join("\n")).toMatch(/Bookings belong to Clients \(fld_client\)/);
    expect(warnings.join("\n")).toMatch(/option id "opt_booked"/);
  });

  it("refuses add forms that leave out a required field", () => {
    const bad = 'openRecordForm({ table: "tbl_photos", fields: ["fld_ph_title", "fld_ph_date"], defaults: { fld_x: { a: 1 } } })';
    expect(checkStandards(bad, withPhotos).errors.join("\n")).toMatch(/leaves out Photo \(fld_ph_file\)/);
    expect(checkStandards('openRecordForm({ table: "tbl_photos", fields: ["fld_ph_title", "fld_ph_file"] })', withPhotos).errors).toEqual([]);
    expect(checkStandards('openRecordForm({ table: "tbl_photos", recordId: r.id, fields: ["fld_ph_title"] })', withPhotos).errors).toEqual([]);
  });
  it("asks for photos to be shown and file inputs to upload", () => {
    const list = 'useRecords({ table: "tbl_photos" }); r.data.fld_ph_title';
    expect(checkStandards(list, withPhotos).warnings.join("\n")).toMatch(/never shows it: show it with FileImage/);
    expect(checkStandards(`${list} <FileImage file={r.data.fld_ph_file} />`, withPhotos).warnings.join("\n")).not.toMatch(/FileImage/);
    expect(checkStandards('<input type="file" />', withPhotos).errors[0]).toMatch(/uploads nothing/);
    expect(checkStandards('<img src={r.data.fld_ph_file.path} />', withPhotos).errors[0]).toMatch(/FileImage/);
  });

  it("only asks about tables a screen lists, not ones it loads to look things up", () => {
    const lookup = 'const photos = useRecords({ table: "tbl_photos" }); const p = photos.records.find((r) => r.id === id);';
    expect(checkStandards(lookup, withPhotos).warnings).toEqual([]);
    const listedViaConst = 'const T = "tbl_photos"; const photos = useRecords({ table: T }); photos.records.map((r) => r.data.fld_ph_title)';
    expect(checkStandards(listedViaConst, withPhotos).warnings.join("\n")).toMatch(/never shows it/);
    expect(checkStandards('const { records } = useRecords({ table: "tbl_photos" }); records.length', withPhotos).warnings.join("\n")).toMatch(/never shows it/);
  });
});

describe("interaction checked in code", () => {
  it("asks for buttons instead of clickable divs and images", () => {
    const w = checkStandards('<div className="p-4 hover:bg-ground" onClick={() => open(r.id)}>x</div>', demoBlueprint).warnings.join("\n");
    expect(w).toMatch(/1 element has onClick on a div/);
    expect(checkStandards('<div role="button" tabIndex={0} className="hover:bg-ground" onClick={go}>x</div>', demoBlueprint).warnings).toEqual([]);
  });
  it("asks for a hover state on buttons the screen styles itself", () => {
    const src = `<button type="button" onClick={() => pick(s.id)} className="min-h-11 text-left">
      <span>{a > b ? "x" : "y"}</span></button>
      <button type="button" onClick={() => setFilter(id)} className={\`rounded-lg \${on ? "bg-accent-tint" : "text-muted"}\`}>{label}</button>`;
    expect(interactionWarnings(src).join("\n")).toMatch(/2 clickable items have no hover state/);
    const fixed = `<button type="button" onClick={() => pick(s.id)} className="text-left transition-colors hover:bg-ink/[0.04]">x</button>
      <button type="button" onClick={go} className={cx("rounded-lg", on && "x", "lg:hover:bg-ground")}>y</button>`;
    expect(interactionWarnings(fixed)).toEqual([]);
  });
  it("leaves the kit's own Button alone and skips buttons that are always off", () => {
    expect(interactionWarnings('<Button onClick={go}>Save</Button><button type="button" disabled className="opacity-50">Soon</button>')).toEqual([]);
    expect(interactionWarnings('<button type="button" disabled={busy} onClick={go} className="disabled:opacity-50">Save</button>').join("\n")).toMatch(/no hover state/);
  });
  it("flags clickable things set to the plain arrow", () => {
    expect(interactionWarnings('<button onClick={go} className="cursor-default hover:bg-ground">x</button>').join("\n")).toMatch(/plain arrow/);
  });
  it("ignores generics and comparisons", () => {
    expect(interactionWarnings("const [a] = useState<boolean>(false); const m = new Map<string, number>(); if (i < n) x();")).toEqual([]);
  });
});

describe("hover states owners can see", () => {
  it("asks white cards for more than an off-white hover", () => {
    const card = (cls: string) => `<button type="button" onClick={go} className={"rounded-xl border p-3 " + (on ? "border-accent bg-accent-tint" : "${cls}")}>x</button>`;
    expect(interactionWarnings(card("border-line bg-card hover:bg-ground")).join("\n")).toMatch(/only off-white on hover/);
    expect(interactionWarnings(card("border-line bg-card hover:border-[color-mix(in_srgb,var(--color-ink)_25%,var(--color-line))] hover:bg-ground"))).toEqual([]);
  });
});
