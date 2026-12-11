import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { demoBlueprint } from "@/demo/salon";
import { RecordError, recordSaveError } from "./records";

const clients = demoBlueprint.tables.find((t) => t.id === "tbl_clients")!;
const marking = (fieldId: string) => {
  const bp = structuredClone(demoBlueprint);
  Object.assign(bp.tables.find((t) => t.id === "tbl_clients")!.fields.find((f) => f.id === fieldId)!, { unique: true });
  return Blueprint.safeParse(bp);
};

describe("unique fields", () => {
  it("are allowed on text, email, phone and number fields only", () => {
    expect(marking("fld_email").success).toBe(true);
    expect(marking("fld_whatsapp").success).toBe(true);
    const r = marking("fld_vip");
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toMatch(/only text, email, phone and number/);
  });

  it("the database's refusal names the field for the owner", () => {
    const e = recordSaveError(clients, { code: "23505", message: "fld_email must be unique", details: "unique:tbl_clients:fld_email" });
    expect(e).toBeInstanceOf(RecordError);
    expect(e.message).toBe("Another record already has this Email");
    expect(recordSaveError(clients, { code: "23514", message: "boom" }).message).toBe("Could not save record: boom");
  });
});
