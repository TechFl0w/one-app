import { describe, expect, it } from "vitest";
import { TEMPLATES } from "@/templates";
import { resolveSeed } from "@/templates/types";
import { memoryStore } from "./store";
import { withComputed } from "./computed";
import { billingOf, loadPortal, portalFields, portalPaymentRecord, portalPlan, requestRecord, type ListBy } from "./portal";
import { validateRecordInput, tableOrThrow } from "./records";

const business = { name: "Test Co", timezone: "America/Los_Angeles" };

function shop(id: string) {
  const tpl = TEMPLATES.find((t) => t.id === id)!;
  const { blueprint, seed } = tpl.build(business, {});
  const ids = new Map<string, string>();
  const rows = seed.map((s, i) => {
    const rid = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    const row = { id: rid, tableId: s.table, data: resolveSeed(s.data, ids), createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" };
    if (s.ref) ids.set(s.ref, rid);
    return row;
  });
  const store = withComputed(memoryStore(rows), blueprint);
  const listBy: ListBy = async (table, via, idList) => {
    const mine = rows.filter((r) => r.tableId === table && idList.includes(String(r.data[via])));
    return store.getMany(table, mine.map((r) => r.id));
  };
  return { blueprint, rows, store, listBy, ids };
}

describe("customer portal plan", () => {
  it("finds customers, units, jobs, quote lines and payments in the mechanic setup", () => {
    const { blueprint } = shop("mechanic");
    const plan = portalPlan(blueprint)!;
    expect(plan.customers.table).toBe("tbl_customers");
    expect(plan.customers.email).toBe("fld_c_email");
    expect(plan.units).toEqual({ table: "tbl_vehicles", via: "fld_v_owner" });
    expect(plan.work).toMatchObject({ table: "tbl_jobs", viaCustomer: "fld_j_customer", viaUnit: "fld_j_vehicle", title: "fld_j_title", stage: "fld_j_stage", concern: "fld_j_concern", balance: "fld_j_balance", total: "fld_j_total", paid: "fld_j_paid", date: "fld_j_booked" });
    expect(plan.lines).toMatchObject({ table: "tbl_lines", via: "fld_l_job", approval: "fld_l_approval", description: "fld_l_desc", qty: "fld_l_qty", price: "fld_l_price", total: "fld_l_total" });
    expect(plan.pay).toMatchObject({ table: "tbl_payments", via: "fld_pay_job", amount: "fld_pay_amount" });
  });

  it("never picks the team as the customer", () => {
    for (const t of TEMPLATES) {
      const plan = portalPlan(t.build(business, {}).blueprint);
      if (plan) expect(plan.customers.table).not.toMatch(/tech|staff|team/);
    }
  });

  it("keeps workshop notes, technicians, bays and costs out of what customers see", () => {
    const { blueprint } = shop("mechanic");
    const jobs = blueprint.tables.find((t) => t.id === "tbl_jobs")!;
    const shown = portalFields(jobs, { linkOk: ["tbl_vehicles"] }).map((f) => f.id);
    expect(shown).not.toContain("fld_j_notes");
    expect(shown).not.toContain("fld_j_tech");
    expect(shown).not.toContain("fld_j_bay");
    expect(shown).not.toContain("fld_j_photo");
    const parts = blueprint.tables.find((t) => t.id === "tbl_parts")!;
    expect(portalFields(parts).map((f) => f.id)).not.toContain("fld_p_cost");
  });
});

describe("customer portal view", () => {
  it("shows a customer their own cars and jobs, with the quote lines to answer", async () => {
    const { blueprint, rows, store, listBy, ids } = shop("mechanic");
    const plan = portalPlan(blueprint)!;
    const [dana] = await store.getMany("tbl_customers", [ids.get("dana")!]);
    const view = await loadPortal(blueprint, plan, dana, listBy);
    expect(view.customer.name).toBe("Dana Ruiz");
    expect(view.units!.items.map((u) => u.title)).toEqual(["BC 9RT 07"]);
    const all = [...view.work!.open, ...view.work!.past];
    expect(all.length).toBeGreaterThan(0);
    // Only Dana's jobs.
    const danaJobs = rows.filter((r) => r.tableId === "tbl_jobs" && r.data.fld_j_customer === dana.id).map((r) => r.id);
    expect(all.map((w) => w.id).sort()).toEqual(danaJobs.sort());
    expect(all.every((w) => w.unit === "BC 9RT 07")).toBe(true);
    const service = all.find((w) => w.title === "60,000 km service")!;
    expect(service.stage?.label).toBe("Waiting approval");
    expect(service.open).toBe(true);
    expect(service.lines.length).toBeGreaterThan(0);
    expect(service.facts.some((f) => f.field.id === "fld_j_notes")).toBe(false);
  });

  it("puts collected jobs under past work", async () => {
    const { blueprint, store, listBy, rows } = shop("mechanic");
    const plan = portalPlan(blueprint)!;
    const collected = rows.find((r) => r.tableId === "tbl_jobs" && blueprint.tables.find((t) => t.id === "tbl_jobs")!.fields.find((f) => f.id === "fld_j_stage" && "options" in f && f.options.find((o) => o.id === r.data.fld_j_stage)?.label === "Collected"));
    if (!collected) return;
    const [cust] = await store.getMany("tbl_customers", [String(collected.data.fld_j_customer)]);
    const view = await loadPortal(blueprint, plan, cust, listBy);
    expect(view.work!.past.map((w) => w.id)).toContain(collected.id);
  });

  it("turns a service request into a valid job in the first stage", () => {
    const { blueprint, ids } = shop("mechanic");
    const plan = portalPlan(blueprint)!;
    const data = requestRecord(plan, ids.get("dana")!, { unit: ids.get("civic"), text: "Brakes squeal when stopping.\nUnit is at the yard." });
    expect(data).toMatchObject({ fld_j_customer: ids.get("dana"), fld_j_vehicle: ids.get("civic"), fld_j_concern: "Brakes squeal when stopping.\nUnit is at the yard." });
    expect(data.fld_j_title).toBe("Brakes squeal when stopping");
    const stage = blueprint.tables.find((t) => t.id === "tbl_jobs")!.fields.find((f) => f.id === "fld_j_stage")!;
    expect("options" in stage && stage.options.find((o) => o.id === data.fld_j_stage)?.label).toBe("Booked");
    expect(() => validateRecordInput(tableOrThrow(blueprint, "tbl_jobs"), data, "create")).not.toThrow();
  });

  it("names a long request by its first words", () => {
    const { blueprint, ids } = shop("mechanic");
    const plan = portalPlan(blueprint)!;
    const data = requestRecord(plan, ids.get("dana")!, { text: "Air leak on the trailer brakes and the truck loses pressure overnight at the yard, needs a look" });
    expect(String(data.fld_j_title).length).toBeLessThanOrEqual(61);
    expect(String(data.fld_j_title)).toMatch(/^Air leak on the trailer brakes.*…$/);
  });

  it("records an online payment against the job", () => {
    const { blueprint } = shop("mechanic");
    const plan = portalPlan(blueprint)!;
    const data = portalPaymentRecord(plan, "00000000-0000-4000-8000-000000000001", 120.5, "2026-12-30");
    expect(data).toMatchObject({ fld_pay_job: "00000000-0000-4000-8000-000000000001", fld_pay_amount: 120.5, fld_pay_on: "2026-12-30" });
    expect(() => validateRecordInput(tableOrThrow(blueprint, "tbl_payments"), data, "create")).not.toThrow();
  });
});

describe("customer portal units and billing", () => {
  it("ties each job to its unit, loads its payments and adds up the account", async () => {
    const { blueprint, rows, store, listBy } = shop("mechanic");
    const plan = portalPlan(blueprint)!;
    // The customer with the most payments in the sample data.
    const payJob = new Map(rows.filter((r) => r.tableId === "tbl_jobs").map((r) => [r.id, r.data.fld_j_customer as string]));
    const counts = new Map<string, number>();
    for (const p of rows.filter((r) => r.tableId === "tbl_payments")) {
      const c = payJob.get(p.data.fld_pay_job as string)!;
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    const [who] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    const [cust] = await store.getMany("tbl_customers", [who]);
    const view = await loadPortal(blueprint, plan, cust, listBy);
    const all = [...view.work!.open, ...view.work!.past];
    expect(view.hasBilling).toBe(true);
    expect(all.every((w) => !!w.unitId && view.units!.items.some((u) => u.id === w.unitId))).toBe(true);
    const payments = all.flatMap((w) => w.payments);
    expect(payments.length).toBe(counts.get(who));
    expect(payments.every((p) => p.amount > 0)).toBe(true);
    const b = billingOf(all);
    expect(b.paid).toBeCloseTo(all.reduce((s, w) => s + (w.paid ?? 0), 0), 2);
    expect(b.owing).toBeCloseTo(all.reduce((s, w) => s + Math.max(0, w.balance ?? 0), 0), 2);
    expect(b.owingWork.every((w) => (w.balance ?? 0) > 0)).toBe(true);
    expect(b.payments.length).toBe(payments.length);
    // Newest first by the job's date.
    const dates = all.filter((w) => w.date).map((w) => w.date!);
    expect([...view.work!.past.map((w) => w.date ?? "")]).toEqual([...view.work!.past.map((w) => w.date ?? "")].sort().reverse());
    expect(dates.length).toBeGreaterThan(0);
  });

  it("works out billing from payments when a job has no paid field", () => {
    const w = { id: "a", title: "A", open: false, facts: [], lines: [], total: 100, payments: [{ id: "p", workId: "a", amount: 40 }] };
    expect(billingOf([w])).toMatchObject({ billed: 100, paid: 40, owing: 60 });
  });
});

