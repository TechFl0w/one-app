import { describe, expect, it } from "vitest";
import { Blueprint, type SiteList } from "@/schema/blueprint";
import type { RecordRow } from "@/schema/records";
import { applyChangeSet, undoChangeSet } from "./changeSet";
import { defaultSite, siteData, sitePhotoPaths } from "./site";
import { buildSiteLists, describeSiteLists, loadSiteLists, siteListsKey } from "./siteLists";
import { publishOps } from "./siteDraft";

/** A clinic: practitioners with a "Show on website" tick box, and fees linked to them. */
function clinic(lists?: SiteList[]): Blueprint {
  const bp = Blueprint.parse({
    version: 1,
    business: { name: "Denman Chiro", type: "chiropractor", timezone: "America/Vancouver" },
    tables: [
      {
        id: "tbl_team",
        label: "Practitioners",
        primaryField: "fld_name",
        fields: [
          { id: "fld_name", label: "Name", type: "text", required: true },
          { id: "fld_title", label: "Title", type: "text" },
          { id: "fld_bio", label: "Bio", type: "long_text" },
          { id: "fld_email", label: "Email", type: "email" },
          { id: "fld_hours", label: "Working hours", type: "hours" },
          { id: "fld_photo", label: "Photo", type: "file" },
          { id: "fld_on_website", label: "Show on website", type: "checkbox" },
          { id: "fld_type", label: "Type", type: "choice", options: [{ id: "opt_chiro", label: "Chiropractor" }, { id: "opt_acu", label: "Acupuncturist" }] },
        ],
      },
      {
        id: "tbl_fees",
        label: "Fees",
        primaryField: "fld_fee_name",
        fields: [
          { id: "fld_fee_name", label: "Fee", type: "text", required: true },
          { id: "fld_fee_practitioner", label: "Practitioner", type: "link", to: "tbl_team" },
          { id: "fld_fee_price", label: "Price", type: "money" },
          { id: "fld_fee_order", label: "Order", type: "number" },
        ],
      },
    ],
    pages: [],
    automations: [],
    connections: [],
    modules: [],
  });
  bp.site = { ...defaultSite(bp), ...(lists ? { lists } : {}) };
  return bp;
}

const row = (id: string, data: Record<string, unknown>): RecordRow => ({ id, data }) as RecordRow;
const team = [
  row("p_cara", { fld_name: "Dr. Cara Barkham", fld_title: "Chiropractor", fld_bio: "Grew up in BC.", fld_email: "cara@x.ca", fld_on_website: true, fld_type: "opt_chiro", fld_photo: { path: "b/1/cara.jpg", name: "cara.jpg" }, fld_hours: { mon: [["15:00", "19:00"]] } }),
  row("p_naoum", { fld_name: "Dr. Naoum Nounopoulos", fld_on_website: true, fld_type: "opt_chiro" }),
  row("p_gone", { fld_name: "Dr. Away", fld_on_website: false }),
];
const fees = [
  row("f2", { fld_fee_name: "Subsequent visit", fld_fee_practitioner: "p_cara", fld_fee_price: 80, fld_fee_order: 2 }),
  row("f1", { fld_fee_name: "Initial visit", fld_fee_practitioner: "p_cara", fld_fee_price: 140, fld_fee_order: 1 }),
  row("f3", { fld_fee_name: "Initial visit", fld_fee_practitioner: "p_gone", fld_fee_price: 150, fld_fee_order: 1 }),
];
const PRACTITIONERS: SiteList = { key: "practitioners", table: "tbl_team", fields: ["fld_title", "fld_bio", "fld_hours", "fld_photo", "fld_type"], show: { field: "fld_on_website" } };
const FEES: SiteList = { key: "fees", table: "tbl_fees", fields: ["fld_fee_practitioner", "fld_fee_price", "fld_fee_order"], sort: { field: "fld_fee_order" } };
const rows = new Map([["tbl_team", team], ["tbl_fees", fees]]);

describe("website lists", () => {
  it("shows only published records, only the listed fields, in a shape website code can use", () => {
    const lists = buildSiteLists(clinic([PRACTITIONERS, FEES]), rows);
    expect(lists.practitioners.map((p) => p.name)).toEqual(["Dr. Cara Barkham", "Dr. Naoum Nounopoulos"]);
    const cara = lists.practitioners[0];
    expect(cara).toMatchObject({ id: "p_cara", fld_title: "Chiropractor", fld_bio: "Grew up in BC.", fld_type: "Chiropractor", fld_photo: { path: "b/1/cara.jpg" }, fld_hours: { mon: [{ start: "15:00", end: "19:00" }] } });
    // Not listed: the email and the tick box stay in the app.
    expect(cara).not.toHaveProperty("fld_email");
    expect(cara).not.toHaveProperty("fld_on_website");
  });

  it("gives an empty field as null, and hours with no times as null (not closed all week)", () => {
    const withBlankHours = new Map(rows);
    withBlankHours.set("tbl_team", [...team, row("p_blank", { fld_name: "Dr. Blank", fld_on_website: true, fld_hours: { mon: [], tue: [] } })]);
    const lists = buildSiteLists(clinic([PRACTITIONERS]), withBlankHours);
    const naoum = lists.practitioners.find((p) => p.id === "p_naoum")!;
    expect(naoum.fld_hours).toBeNull();
    expect(naoum.fld_bio).toBeNull();
    expect(lists.practitioners.find((p) => p.id === "p_blank")!.fld_hours).toBeNull();
    // Days without times are left out, so a missing day reads as closed.
    expect(buildSiteLists(clinic([PRACTITIONERS]), new Map([["tbl_team", [row("p_x", { fld_name: "X", fld_on_website: true, fld_hours: { mon: [["09:00", "17:00"]], tue: [] } })]]])).practitioners[0].fld_hours).toEqual({ mon: [{ start: "09:00", end: "17:00" }] });
  });

  it("orders by the sort field, and drops links to records the linked list hides", () => {
    const { fees: out } = buildSiteLists(clinic([PRACTITIONERS, FEES]), rows);
    expect(out.map((f) => [f.name, f.fld_fee_price])).toEqual([["Initial visit", 140], ["Initial visit", 150], ["Subsequent visit", 80]]);
    // Dr. Away is unpublished: her fee loses its practitioner, so the website can leave it out.
    expect(out.find((f) => f.id === "f3")?.fld_fee_practitioner).toBeNull();
    expect(out.find((f) => f.id === "f1")?.fld_fee_practitioner).toBe("p_cara");
  });

  it("keeps every link when the linked table isn't listed", () => {
    const { fees: out } = buildSiteLists(clinic([FEES]), rows);
    expect(out.find((f) => f.id === "f3")?.fld_fee_practitioner).toBe("p_gone");
  });

  it("shows by choice options too", () => {
    const acuOnly: SiteList = { key: "acu", table: "tbl_team", fields: [], show: { field: "fld_type", options: ["opt_chiro"] } };
    expect(buildSiteLists(clinic([acuOnly]), rows).acu.map((p) => p.id)).toEqual(["p_cara", "p_naoum"]);
  });

  it("gives website code photo URLs, and signs list photos with the page", () => {
    const bp = clinic([PRACTITIONERS]);
    const lists = buildSiteLists(bp, rows);
    expect(sitePhotoPaths(bp, null, lists)).toContain("b/1/cara.jpg");
    const site = siteData(bp, null, { "b/1/cara.jpg": "https://signed/cara" }, { booking: false, contact: false, currency: "CAD", lists });
    expect(site.lists?.practitioners[0].fld_photo).toBe("https://signed/cara");
    // A photo with no signed URL is left out rather than sent as a storage path.
    expect(siteData(bp, null, {}, { booking: false, contact: false, currency: "CAD", lists }).lists?.practitioners[0]).not.toHaveProperty("fld_photo");
  });

  it("loads each listed table once, and a failing table is an empty list", async () => {
    const asked: string[] = [];
    const lists = await loadSiteLists(clinic([PRACTITIONERS, FEES, { key: "staff", table: "tbl_team", fields: [] }]), {
      query: async (q) => {
        asked.push(q.table);
        if (q.table === "tbl_fees") throw new Error("down");
        return { records: rows.get(q.table) ?? [], total: 0 };
      },
    });
    expect(asked.sort()).toEqual(["tbl_fees", "tbl_team"]);
    expect(lists.fees).toEqual([]);
    expect(lists.staff).toHaveLength(3);
  });

  it("changes the search-copy key when what the lists show changes, and none without lists", () => {
    const bp = clinic([PRACTITIONERS, FEES]);
    const before = siteListsKey(buildSiteLists(bp, rows));
    const cheaper = new Map(rows);
    cheaper.set("tbl_fees", fees.map((f) => (f.id === "f1" ? row("f1", { ...f.data, fld_fee_price: 130 }) : f)));
    expect(siteListsKey(buildSiteLists(bp, cheaper))).not.toBe(before);
    expect(siteListsKey(buildSiteLists(bp, rows))).toBe(before);
    expect(siteListsKey({})).toBe("");
  });

  it("describes the lists for the assistant", () => {
    const lines = describeSiteLists(clinic([PRACTITIONERS, FEES]));
    expect(lines[0]).toContain("useSite().lists.practitioners");
    expect(lines[0]).toContain('"Show on website" ticked');
    expect(lines[1]).toContain('fld_fee_practitioner "Practitioner" link → tbl_team');
  });
});

describe("setSiteList", () => {
  const apply = (bp: Blueprint, ops: unknown[]) => applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops });

  it("adds, replaces and removes a list, and undo puts it back", () => {
    const bp = clinic();
    const added = apply(bp, [{ op: "setSiteList", key: "fees", list: FEES }]);
    expect(added.blueprint.site?.lists).toEqual([FEES]);
    const changed = apply(added.blueprint, [{ op: "setSiteList", key: "fees", list: { ...FEES, fields: ["fld_fee_price"] } }]);
    expect(changed.blueprint.site?.lists?.[0].fields).toEqual(["fld_fee_price"]);
    const removed = apply(changed.blueprint, [{ op: "setSiteList", key: "fees", list: null }]);
    expect(removed.blueprint.site?.lists).toBeUndefined();
    const back = undoChangeSet(removed.blueprint, removed.inverse);
    expect(back.blueprint.site?.lists?.[0].fields).toEqual(["fld_fee_price"]);
  });

  it("renames a list in place", () => {
    const bp = clinic([PRACTITIONERS, FEES]);
    const r = apply(bp, [{ op: "setSiteList", key: "practitioners", list: { ...PRACTITIONERS, key: "team" } }]);
    expect(r.blueprint.site?.lists?.map((l) => l.key)).toEqual(["team", "fees"]);
  });

  it("refuses fields that don't exist or can't go public, and show rules that don't fit", () => {
    const bp = clinic();
    expect(() => apply(bp, [{ op: "setSiteList", key: "x", list: { key: "x", table: "tbl_nope", fields: [] } }])).toThrow(/not found/);
    expect(() => apply(bp, [{ op: "setSiteList", key: "x", list: { key: "x", table: "tbl_team", fields: ["fld_nope"] } }])).toThrow(/not found/);
    expect(() => apply(bp, [{ op: "setSiteList", key: "x", list: { key: "x", table: "tbl_team", fields: [], show: { field: "fld_title" } } }])).toThrow(/tick box/);
    expect(() => apply(bp, [{ op: "setSiteList", key: "x", list: { key: "x", table: "tbl_team", fields: [], show: { field: "fld_type" } } }])).toThrow(/options/);
  });

  it("never shows a table of customers or their messages", () => {
    const bp = clinic();
    bp.site!.contact = { table: "tbl_team", name: "fld_name" };
    expect(() => apply(bp, [{ op: "setSiteList", key: "x", list: { key: "x", table: "tbl_team", fields: [] } }])).toThrow(/customers/);
    // A list that got there some other way still shows nothing.
    bp.site!.lists = [PRACTITIONERS];
    expect(buildSiteLists(bp, rows)).toEqual({});
  });

  it("changes an open draft too, so publishing keeps the list", () => {
    const bp = clinic();
    bp.site!.draft = { site: structuredClone({ ...bp.site!, draft: undefined }), from: 1, rev: 1, started: "2026-12-18" };
    delete (bp.site!.draft.site as { draft?: unknown }).draft;
    const r = apply(bp, [{ op: "setSiteList", key: "fees", list: FEES }]);
    expect(r.blueprint.site?.draft?.site.lists).toEqual([FEES]);
    expect(r.blueprint.site?.draft?.rev).toBe(2);
    const published = apply(r.blueprint, publishOps(r.blueprint));
    expect(published.blueprint.site?.lists).toEqual([FEES]);
  });
});
