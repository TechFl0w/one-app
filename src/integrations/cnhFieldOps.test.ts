import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { authUrl, cnhGet, CnhError, exchangeCode, farmTables, guessType, machinesFrom, notices, planMachines, refreshAccess, validationCode, whoAmI } from "./cnhFieldOps";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const keep = { ...process.env };

const farmBp = {
  tables: [
    { id: "tbl_equipment", fields: ["fld_eq_name", "fld_eq_type", "fld_eq_make", "fld_eq_model", "fld_eq_year", "fld_eq_serial", "fld_eq_meter"].map((id) => ({ id, type: "text" })) },
    { id: "tbl_hours", fields: ["fld_hr_machine", "fld_hr_date", "fld_hr_hours"].map((id) => ({ id, type: "text" })) },
  ],
};

describe("cnh fieldops", () => {
  beforeEach(() => {
    process.env.CNH_CLIENT_ID = "client-1";
    process.env.CNH_CLIENT_SECRET = "secret-1";
    process.env.CNH_SUBSCRIPTION_KEY = "sub-1";
  });
  afterEach(() => {
    process.env = { ...keep };
  });

  it("sends the farmer to CNH's staging or production sign-in with lasting access", () => {
    const stage = new URL(authUrl("https://app.example.com/api/integrations/cnh/callback", "st", "stage"));
    expect(stage.origin).toBe("https://stg.identity.cnhind.com");
    expect(stage.pathname).toBe("/authorize");
    expect(Object.fromEntries(stage.searchParams)).toMatchObject({ response_type: "code", client_id: "client-1", scope: "offline_access", audience: "https://sandbox.api-data.cnh.com/", connection: "STG-ADFS-CONN", state: "st" });
    const prod = new URL(authUrl("https://app.example.com/cb", "st", "production"));
    expect(prod.origin).toBe("https://identity.cnhind.com");
    expect(prod.searchParams.get("audience")).toBe("https://api-data.cnh.com/");
  });

  it("swaps the code for tokens, and calls a refused refresh revoked", async () => {
    const calls: { url: string; body: Record<string, string> }[] = [];
    const ok = (async (url: string, init?: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return json(200, { access_token: "a1", refresh_token: "r1", expires_in: 86400 });
    }) as unknown as typeof fetch;
    expect(await exchangeCode("c1", "https://cb", "stage", ok)).toEqual({ access_token: "a1", refresh_token: "r1", expires_in: 86400, id_token: undefined });
    expect(calls[0].url).toBe("https://stg.identity.cnhind.com/oauth/token");
    expect(calls[0].body).toMatchObject({ grant_type: "authorization_code", code: "c1", redirect_uri: "https://cb", client_id: "client-1", client_secret: "secret-1" });
    const refused = (async () => json(403, { error: "invalid_grant" })) as unknown as typeof fetch;
    const e = (await refreshAccess("r1", "stage", refused).catch((x: unknown) => x)) as CnhError;
    expect(e).toBeInstanceOf(CnhError);
    expect(e.revoked).toBe(true);
  });

  it("names who signed in, and never fails the connection over it", async () => {
    expect(await whoAmI("a", "stage", (async () => json(200, { sub: "auth0|1", name: "Dave Farmer", email: "dave@example.com" })) as unknown as typeof fetch)).toEqual({ id: "auth0|1", name: "Dave Farmer", email: "dave@example.com" });
    expect(await whoAmI("a", "stage", (async () => json(500, {})) as unknown as typeof fetch)).toEqual({ id: null, name: null, email: null });
  });

  it("sends the subscription key on data calls and explains CNH's refusals", async () => {
    let headers: Record<string, string> = {};
    const ok = (async (_url: string, init?: RequestInit) => {
      headers = init?.headers as Record<string, string>;
      return json(200, { ok: true });
    }) as unknown as typeof fetch;
    await cnhGet("tok", "/x", ok, "stage");
    expect(headers["Ocp-Apim-Subscription-Key"]).toBe("sub-1");
    expect(headers.authorization).toBe("Bearer tok");
    const eula = (async () => new Response("EULA not accepted for the VIN. Login to FieldOps to accept EULA.", { status: 403 })) as unknown as typeof fetch;
    await expect(cnhGet("tok", "/x", eula, "stage")).rejects.toThrow(/EULA/);
    const gone = (async () => new Response("", { status: 401 })) as unknown as typeof fetch;
    const err = (await cnhGet("tok", "/x", gone, "stage").catch((x: unknown) => x)) as CnhError;
    expect(err.revoked).toBe(true);
  });

  it("answers CNH's webhook check and reads its notices", () => {
    expect(validationCode([{ eventType: "Microsoft.EventGrid.SubscriptionValidationEvent", data: { validationCode: "abc-123" } }])).toBe("abc-123");
    expect(validationCode({ eventType: "Operation", data: { validationCode: "x" } })).toBeNull();
    expect(notices([{ eventType: "Operation", token: "t1", data: { companyId: 42, etag: "e", urls: [] } }])).toEqual([{ eventType: "Operation", companyId: "42", token: "t1" }]);
  });

  it("finds the Farm Hub tables, or says the business has none", () => {
    expect(farmTables(farmBp)?.equipment.table).toBe("tbl_equipment");
    expect(farmTables({ tables: [farmBp.tables[0]] })).toBeNull();
  });

  it("reads machines from an ISO 15143-3 fleet snapshot", () => {
    const snap = {
      Fleet: "x",
      Equipment: [
        { EquipmentHeader: { OEMName: "Case IH", Model: "Steiger 620", PIN: "jee0123456" }, CumulativeOperatingHours: { Hour: "1520.4", datetime: "2026-12-20T15:00:00Z" } },
        { EquipmentHeader: { OEMName: "Case IH", Model: "Axial-Flow 8250", SerialNumber: "YJG0001" } },
        { EquipmentHeader: { Model: "No id" } },
      ],
    };
    expect(machinesFrom(snap)).toEqual([
      { vin: "JEE0123456", make: "Case IH", model: "Steiger 620", year: null, hours: 1520.4, hoursAt: "2026-12-20T15:00:00Z" },
      { vin: "YJG0001", make: "Case IH", model: "Axial-Flow 8250", year: null, hours: null, hoursAt: null },
    ]);
  });

  it("guesses a machine's type only when the farm has that choice", () => {
    expect(guessType("Steiger 620", ["opt_tractor"])).toBe("opt_tractor");
    expect(guessType("Axial-Flow 8250", ["opt_combine"])).toBe("opt_combine");
    expect(guessType("Patriot 4440", [])).toBeNull();
    expect(guessType(null, ["opt_tractor"])).toBeNull();
  });

  it("adds new machines, matches known ones by serial, and adds hours only when the meter went up", () => {
    const t = farmTables(farmBp)!;
    const machines = [
      { vin: "JEE0123456", make: "Case IH", model: "Steiger 620", year: 2021, hours: 1520.44, hoursAt: "2026-12-20T15:00:00Z" },
      { vin: "YJG0001", make: "Case IH", model: "Axial-Flow 8250", year: null, hours: 800, hoursAt: null },
      { vin: "ABC999", make: "New Holland", model: "T7.270", year: null, hours: 300, hoursAt: "2026-12-19T10:00:00Z" },
    ];
    const equipment = [
      { id: "11111111-1111-4111-8111-111111111111", data: { fld_eq_name: "Big tractor", fld_eq_serial: "jee-0123456" } },
      { id: "22222222-2222-4222-8222-222222222222", data: { fld_eq_name: "Combine", fld_eq_serial: "YJG0001" } },
    ];
    const latest = new Map([["11111111-1111-4111-8111-111111111111", 1500], ["22222222-2222-4222-8222-222222222222", 800]]);
    const p = planMachines(t, machines, equipment, latest, "2026-12-23", ["opt_tractor", "opt_combine"]);
    expect(p.matched.map((m) => m.vin)).toEqual(["JEE0123456", "YJG0001"]);
    expect(p.add).toEqual([{ vin: "ABC999", data: { fld_eq_name: "New Holland T7.270", fld_eq_serial: "ABC999", fld_eq_make: "New Holland", fld_eq_model: "T7.270", fld_eq_type: "opt_tractor" } }]);
    // The tractor went from 1500 to 1520.4; the combine didn't move; the new machine gets its first reading.
    expect(p.hours).toEqual([
      { vin: "JEE0123456", recordId: "11111111-1111-4111-8111-111111111111", data: { fld_hr_date: "2026-12-20", fld_hr_hours: 1520.4 } },
      { vin: "ABC999", recordId: null, data: { fld_hr_date: "2026-12-19", fld_hr_hours: 300 } },
    ]);
  });
});
