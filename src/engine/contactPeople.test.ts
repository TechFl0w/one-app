import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { demoBlueprint } from "@/demo/salon";
import { contactEmail, contactPeople, defaultSite } from "./site";

/** The salon with an email + "show on website" on the team, and the form addressed to them. */
function withPicker(to: Record<string, unknown>): Blueprint {
  const tables = demoBlueprint.tables.map((t) =>
    t.id === "tbl_team" ? { ...t, fields: [...t.fields, { id: "fld_email", label: "Email", type: "email" as const }, { id: "fld_web", label: "Show on website", type: "checkbox" as const }] } : t,
  );
  const base = { ...demoBlueprint, tables };
  const site = defaultSite(base);
  return { ...base, site: { ...site, contact: { ...site.contact!, to: to as never } } };
}

describe("contact form addressed to a person", () => {
  it("accepts a valid setup and rejects wrong fields", () => {
    expect(Blueprint.safeParse(withPicker({ table: "tbl_team", email: "fld_email", show: "fld_web", link: "fld_fav_tech", label: "Practitioner" })).success).toBe(true);
    expect(Blueprint.safeParse(withPicker({ table: "tbl_team", email: "fld_name" })).success).toBe(false); // not an email field
    expect(Blueprint.safeParse(withPicker({ table: "tbl_team", email: "fld_email", show: "fld_name" })).success).toBe(false); // not a tick box
    expect(Blueprint.safeParse(withPicker({ table: "tbl_team", email: "fld_email", link: "fld_email" })).success).toBe(false); // not a link to the team
  });

  it("offers people with an email who are shown on the website, by name", () => {
    const bp = withPicker({ table: "tbl_team", email: "fld_email", show: "fld_web" });
    const rows = [
      { id: "b", data: { fld_name: "Zoe", fld_email: "zoe@example.com", fld_web: true } },
      { id: "a", data: { fld_name: "Ann", fld_email: "ann@example.com", fld_web: true } },
      { id: "c", data: { fld_name: "Hidden", fld_email: "h@example.com", fld_web: false } },
      { id: "d", data: { fld_name: "No email", fld_web: true } },
      { id: "e", data: { fld_name: "Bad", fld_email: "not-an-email", fld_web: true } },
    ];
    expect(contactPeople(bp, rows)).toEqual([
      { id: "a", name: "Ann", email: "ann@example.com" },
      { id: "b", name: "Zoe", email: "zoe@example.com" },
    ]);
    // Without a "show" box, everyone with an email.
    expect(contactPeople(withPicker({ table: "tbl_team", email: "fld_email" }), rows).map((p) => p.name)).toEqual(["Ann", "Hidden", "Zoe"]);
    // No picker set up: nobody.
    expect(contactPeople(demoBlueprint, rows)).toEqual([]);
  });

  it("writes an email that says who it's for and how to reply", () => {
    const m = contactEmail("Denman Chiro", { name: "Sam Lee", email: "sam@example.com", phone: "604", message: "Sore neck", forName: "Dr. Ann" });
    expect(m.subject).toBe("Website message from Sam Lee for Dr. Ann");
    expect(m.text).toContain("Sore neck");
    expect(m.text).toContain("Email: sam@example.com");
    expect(m.text).toContain("Reply to this email");
    expect(contactEmail("X", { name: "Kim", phone: "604" }).text).toContain("call or text them back");
  });
});
