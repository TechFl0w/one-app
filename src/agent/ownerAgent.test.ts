import { afterEach, describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { runConfirmedAction, runOwnerTurn, setupSummary, type ModelCall } from "./ownerAgent";
import { ownerToolDefinitions } from "./ownerTools";
import { connectionsFrom } from "./connections";
import { memoryBackend } from "./memoryBackend";
import { demoBlueprint, demoRecords } from "@/demo/salon";

type Block = Anthropic.Beta.BetaContentBlock;
const msg = (content: Block[], stop: Anthropic.Beta.BetaMessage["stop_reason"]) =>
  ({ id: "msg", type: "message", role: "assistant", model: "claude-opus-5-5", content, stop_reason: stop, stop_sequence: null, usage: {} }) as unknown as Anthropic.Beta.BetaMessage;
const say = (text: string) => msg([{ type: "text", text, citations: null } as Block], "end_turn");
const call = (name: string, input: unknown, id = `tu_${name}`) => msg([{ type: "tool_use", id, name, input } as Block], "tool_use");

/** A model that replays scripted replies and records every request. */
function scripted(...replies: Anthropic.Beta.BetaMessage[]) {
  const requests: Anthropic.Beta.MessageCreateParamsNonStreaming[] = [];
  const model: ModelCall = async (params) => {
    requests.push(structuredClone(params));
    const next = replies.shift();
    if (!next) throw new Error("model called more often than scripted");
    return next;
  };
  return { model, requests };
}

const lastToolResult = (req: Anthropic.Beta.MessageCreateParamsNonStreaming) => {
  const last = req.messages.at(-1)!;
  const block = (last.content as Anthropic.Beta.BetaToolResultBlockParam[])[0];
  return { content: String(block.content), isError: !!block.is_error };
};

const setup = () => memoryBackend({ blueprint: demoBlueprint, records: demoRecords() }, (() => { let n = 0; return () => `00000000-0000-4000-9000-${String(++n).padStart(12, "0")}`; })());
const ids = { ava: "00000000-0000-4000-8000-000000000010", booking: "00000000-0000-4000-8000-000000000031" };

describe("owner agent", () => {
  it("sends the right request: model, fallbacks, cached system prompt, setup summary, tools, page context", async () => {
    const { backend } = setup();
    const { model, requests } = scripted(say("Hi!"));
    const r = await runOwnerTurn({ backend, history: [], message: "make this bigger", pageId: "pg_today", model });
    const req = requests[0];
    expect(req.model).toBe("claude-opus-5-5");
    expect(req.fallbacks).toBe("default");
    expect(req.output_config).toEqual({ effort: "medium" });
    const system = req.system as Anthropic.Beta.BetaTextBlockParam[];
    expect(system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(system).toHaveLength(1);
    expect(req.cache_control).toEqual({ type: "ephemeral" });
    expect(JSON.stringify(req.messages[0].content)).toContain('blk_cal calendar \\"Today’s calendar\\" from tbl_bookings');
    expect(req.tools!.map((t) => (t as Anthropic.Beta.BetaTool).name)).toEqual([
      "query_records", "get_record", "create_record", "update_record", "delete_record", "change_setup", "write_component", "plan_build", "read_component", "edit_component", "write_function", "read_function", "list_api_keys", "request_api_key", "report_missing_feature", "test_function", "create_invoice_from_quote", "invoice_work", "find_free_times", "book_appointment", "create_payment_link",
      "site_activity", "domain_status", "list_payments", "refund_payment", "cancel_recurring_charge", "explain_automation",
    ]);
    expect(JSON.stringify(req.messages[0].content)).toContain('looking at page \\"Today\\" (pg_today)');
    expect(r.usage).toMatchObject({ model: "claude-opus-5-5" });
    expect(r.response).toEqual({ text: "Hi!", changed: false });
    expect(r.history).toHaveLength(2);
  });

  it("uses the business's chosen model (no refusal fallback on the fast model)", async () => {
    const { backend } = setup();
    const { model, requests } = scripted(say("Hi!"), say("Hi!"));
    const r = await runOwnerTurn({ backend, history: [], message: "hi", model, modelId: "claude-sonnet-5-5" });
    expect(requests[0].model).toBe("claude-sonnet-5-5");
    expect(requests[0].fallbacks).toBe("default");
    expect(r.usage.model).toBe("claude-sonnet-5-5");
    await runOwnerTurn({ backend, history: [], message: "hi", model, modelId: "claude-haiku-5-5" });
    expect(requests[1].model).toBe("claude-haiku-5-5");
    expect(requests[1].fallbacks).toBeUndefined();
  });

  it("runs read tools and feeds results back", async () => {
    const { backend } = setup();
    const { model, requests } = scripted(
      call("query_records", { table: "tbl_clients", filters: [{ field: "fld_vip", op: "eq", value: true }] }),
      say("You have 2 VIP clients: Ava and Elena."),
    );
    const r = await runOwnerTurn({ backend, history: [], message: "who are my VIPs?", model });
    const res = lastToolResult(requests[1]);
    expect(res.isError).toBe(false);
    expect(JSON.parse(res.content).total).toBe(2);
    expect(r.response.text).toBe("You have 2 VIP clients: Ava and Elena.");
  });

  it("applies safe setup changes immediately with Keep/Undo", async () => {
    const { backend, state } = setup();
    const { model } = scripted(
      call("change_setup", { summary: "Rename Clients to Guests", ops: [{ op: "rename", target: { kind: "page", pageId: "pg_clients" }, label: "Guests" }] }),
      say("Done — the Clients page is now called Guests."),
    );
    const r = await runOwnerTurn({ backend, history: [], message: "call clients guests", model });
    expect(state.blueprint.pages.find((p) => p.id === "pg_clients")!.label).toBe("Guests");
    expect(r.response.changed).toBe(true);
    expect(r.response.preview?.ops).toEqual([{ op: "rename", risk: "safe", description: "Rename page “Clients” to “Guests”" }]);
    expect(r.response.buttons?.map((b) => b.action)).toEqual(["keep", "undo"]);
    expect(r.pending).toEqual([]);
  });

  it("keeps the history cacheable: setup notes are appended (only when the setup changed), usage is summed", async () => {
    const { backend } = setup();
    const withUsage = (m: Anthropic.Beta.BetaMessage, u: Record<string, number>) => ({ ...m, usage: u }) as unknown as Anthropic.Beta.BetaMessage;
    const { model, requests } = scripted(
      withUsage(call("query_records", { table: "tbl_clients" }, "tu_q"), { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 5000 }),
      withUsage(call("change_setup", { summary: "Rename", ops: [{ op: "rename", target: { kind: "page", pageId: "pg_clients" }, label: "Guests" }] }), { input_tokens: 200, output_tokens: 100, cache_read_input_tokens: 6000, cache_creation_input_tokens: 300 }),
      withUsage(say("Done."), { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 6500, cache_creation_input_tokens: 200 }),
    );
    const r = await runOwnerTurn({ backend, history: [], message: "rename clients", model });
    const texts = (m: Anthropic.Beta.BetaMessageParam) => (Array.isArray(m.content) ? m.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text) : []);
    // Read-only step: no new note. Setup change: an updated note after the tool result.
    expect(texts(requests[1].messages.at(-1)!)).toEqual([]);
    expect(texts(requests[2].messages.at(-1)!).join("")).toContain('"Guests"');
    // Earlier messages are never rewritten between steps.
    expect(requests[2].messages.slice(0, requests[1].messages.length)).toEqual(requests[1].messages);
    expect(r.usage).toMatchObject({ requests: 3, inputTokens: 1300, outputTokens: 250, cacheReadTokens: 12500, cacheWriteTokens: 5500 });
    expect(r.usage.costUsd).toBeCloseTo((1300 * 4 + 250 * 20 + 12500 * 0.2 + 5500 * 5) / 1e6, 8);
  });

  it("stops before a call would go over the AI allowance, and nothing carries on by itself", async () => {
    const { backend } = setup();
    const withUsage = (m: Anthropic.Beta.BetaMessage, u: Record<string, number>) => ({ ...m, usage: u }) as unknown as Anthropic.Beta.BetaMessage;
    // Each step costs 0.03 USD on the default model (1500 output tokens × $20 / 1M).
    const step = { input_tokens: 0, output_tokens: 1500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    const { model, requests } = scripted(
      withUsage(call("query_records", { table: "tbl_clients" }, "tu_1"), step),
      withUsage(call("query_records", { table: "tbl_clients" }, "tu_2"), step),
      withUsage(call("query_records", { table: "tbl_clients" }, "tu_3"), step),
      withUsage(say("Done."), step),
    );
    const r = await runOwnerTurn({ backend, history: [], message: "build it", model, spendLimitUsd: 0.1 });
    // 0.03 + 0.05 fits, then 0.06 + 0.05 > 0.10: two calls, then it stops.
    expect(requests).toHaveLength(2);
    expect(r.usage.costUsd).toBeLessThanOrEqual(0.1);
    expect(r.response.allowanceUsed).toBe(true);
    expect(r.response.text).toMatch(/free AI building/);
  });

  it("an allowance too small for one call makes no call at all", async () => {
    const { backend } = setup();
    const { model, requests } = scripted(say("Hi"));
    const r = await runOwnerTurn({ backend, history: [], message: "hi", model, spendLimitUsd: 0.01 });
    expect(requests).toHaveLength(0);
    expect(r.response.allowanceUsed).toBe(true);
  });

  it("holds risky actions for confirmation and runs them only when confirmed", async () => {
    const { backend, state } = setup();
    const { model, requests } = scripted(
      call("delete_record", { table: "tbl_clients", id: ids.ava }),
      say("I’ll delete Ava Thompson once you confirm."),
    );
    const r = await runOwnerTurn({ backend, history: [], message: "delete ava", model, newId: () => "act_1" });
    expect(JSON.parse(lastToolResult(requests[1]).content).status).toBe("waiting_for_owner_confirmation");
    expect(state.records.some((x) => x.id === ids.ava)).toBe(true); // not deleted yet
    expect(r.pending).toEqual([{ id: "act_1", tool: "delete_record", input: { table: "tbl_clients", id: ids.ava }, items: ["Delete client “Ava Thompson” (linked to 2 bookings, which stay)"] }]);
    expect(r.response.confirm).toEqual({ items: ["Delete client “Ava Thompson” (linked to 2 bookings, which stay)"], actionIds: ["act_1"] });
    expect(r.response.buttons?.map((b) => b.action)).toEqual(["confirm", "cancel"]);

    const done = await runConfirmedAction(backend, r.pending[0]);
    expect(done.effects.changed).toBe(true);
    expect(state.records.some((x) => x.id === ids.ava)).toBe(false);
  });

  it("treats price changes as risky but other edits as safe", async () => {
    const { backend, state } = setup();
    const { model } = scripted(
      msg(
        [
          { type: "tool_use", id: "a", name: "update_record", input: { table: "tbl_bookings", id: ids.booking, values: { fld_amount: 60 } } } as Block,
          { type: "tool_use", id: "b", name: "update_record", input: { table: "tbl_bookings", id: ids.booking, values: { fld_notes: "Prefers almond shape" } } } as Block,
        ],
        "tool_use",
      ),
      say("Noted the shape; the price change needs your OK."),
    );
    const r = await runOwnerTurn({ backend, history: [], message: "...", model });
    const booking = state.records.find((x) => x.id === ids.booking)!;
    expect(booking.data.fld_notes).toBe("Prefers almond shape");
    expect(booking.data.fld_amount).toBe(48);
    expect(r.pending.map((p) => p.tool)).toEqual(["update_record"]);

    await runConfirmedAction(backend, r.pending[0]);
    expect(state.records.find((x) => x.id === ids.booking)!.data.fld_amount).toBe(60);
    await expect(backend.updateRecord("tbl_bookings", ids.booking, { fld_amount: 1 })).rejects.toThrow(/needs confirmation/);
  });

  it("treats setup changes that remove data or touch automations as risky", async () => {
    const { backend, state } = setup();
    const { model } = scripted(
      call("change_setup", { summary: "Pause reminders", ops: [{ op: "toggleAutomation", automationId: "aut_reminder", enabled: false }] }),
      say("Confirm below to pause the reminder."),
    );
    const r = await runOwnerTurn({ backend, history: [], message: "stop reminders", model });
    expect(state.blueprint.automations[0].enabled).toBe(true);
    expect(r.response.confirm?.items).toEqual(["Turn off automation “Reminder 24h before”"]);
    await runConfirmedAction(backend, r.pending[0]);
    expect(state.blueprint.automations[0].enabled).toBe(false);
  });

  it("returns validation problems to the model as tool errors", async () => {
    const { backend } = setup();
    const { model, requests } = scripted(
      call("create_record", { table: "tbl_clients", values: { fld_email: "not an email" } }),
      call("change_setup", { summary: "x", ops: [{ op: "dropDatabase" }] }),
      call("nope", {}),
      say("Sorry — I need a name for the client."),
    );
    await runOwnerTurn({ backend, history: [], message: "add a client", model });
    expect(lastToolResult(requests[1])).toMatchObject({ isError: true, content: expect.stringContaining("Name is required") });
    expect(lastToolResult(requests[2])).toMatchObject({ isError: true, content: expect.stringContaining("Invalid input") });
    expect(lastToolResult(requests[3])).toMatchObject({ isError: true, content: "Unknown tool nope" });
  });

  it("handles refusals and stops runaway loops", async () => {
    const { backend } = setup();
    const refused = await runOwnerTurn({ backend, history: [], message: "x", model: scripted(msg([], "refusal")).model });
    expect(refused.response.text).toBe("I can’t help with that one.");

    const forever: ModelCall = async () => call("query_records", { table: "tbl_team" });
    const looped = await runOwnerTurn({ backend, history: [], message: "x", model: forever });
    expect(looped.history.length).toBe(1 + 16 * 2);
    expect(looped.response.text).toBe("Done.");
  });
});

describe("tool definitions and setup summary", () => {
  it("generates JSON schemas for every tool", () => {
    for (const t of ownerToolDefinitions()) {
      expect(t.input_schema.type).toBe("object");
      expect(t.input_schema).not.toHaveProperty("$schema");
    }
    const changeSetup = ownerToolDefinitions().find((t) => t.name === "change_setup")!;
    expect(JSON.stringify(changeSetup.input_schema)).toContain("addField");
  });

  it("summarizes the setup with ids, options and links", () => {
    const s = setupSummary(demoBlueprint, new Date("2026-11-24T20:00:00Z"));
    expect(s).toContain("now 2026-11-24 ");
    expect(s).toContain("currency CAD");
    expect(s).toContain('fld_status "Status" status options: opt_requested="Requested"');
    expect(s).toContain('fld_client "Client" link required → tbl_clients');
    expect(s).toContain('pg_settings "Settings" (hidden)');
  });
});

describe("booking tools", () => {
  // The date asked about must stay in the future: free times before "now" (the real clock) are left out.
  afterEach(() => vi.useRealTimers());
  it("finds free times and books one", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-30T12:00:00Z"), toFake: ["Date"] });
    const { backend, state } = setup();
    const { model, requests } = scripted(
      call("find_free_times", { service: "00000000-0000-4000-8000-000000000020", practitioner: "00000000-0000-4000-8000-000000000002", date: "2026-12-02" }),
      say("Priya is free from 9."),
    );
    await runOwnerTurn({ backend, history: [], message: "when is priya free wed", model, now: new Date("2026-11-30T12:00:00Z") });
    const free = JSON.parse(lastToolResult(requests[1]).content);
    expect(free.count).toBeGreaterThan(10);

    const { model: m2 } = scripted(
      call("book_appointment", { service: "00000000-0000-4000-8000-000000000020", start: free.slots[0].start, practitioner: "00000000-0000-4000-8000-000000000002", client: { name: "Zoe", email: "zoe@example.com" } }),
      say("Booked."),
    );
    const r = await runOwnerTurn({ backend, history: [], message: "book zoe", model: m2 });
    expect(r.response.changed).toBe(true);
    expect(state.records.some((x) => x.tableId === "tbl_bookings" && x.data.fld_start === free.slots[0].start)).toBe(true);
  });
});

describe("writing custom components", () => {
  const good = `import { Collapsible, RecordForm } from "@one/kit";\nexport default function Hub() {\n  return <Collapsible title="New booking"><RecordForm table="tbl_bookings" /></Collapsible>;\n}`;
  const bad = `import { Collapsible } from "@one/kit";\nexport default function Hub() {\n  return <Collapsible>oops</Collapsible>;\n}`;

  it("sends compile errors back, then places the fixed component over the replaced blocks", async () => {
    const { backend, state } = setup();
    const page = state.blueprint.pages.find((p) => p.id === "pg_bookings")!;
    const replaced = page.layout.blocks.map((b) => b.id);
    const input = (source: string, inlineForm?: boolean) => ({ id: "cmp_booking_hub", label: "Bookings hub", source, summary: "Collapsible new-booking form above the board", page: "pg_bookings", replaceBlocks: replaced.slice(0, 1), position: { x: 0, y: 0, w: 12, h: 4 }, ...(inlineForm ? { inlineForm } : {}) });
    const { model, requests } = scripted(call("write_component", input(bad), "t1"), call("write_component", input(good), "t2"), call("write_component", input(good, true), "t3"), say("Done."));
    const r = await runOwnerTurn({ backend, history: [], message: "make the new booking form collapsible with a chevron", model });

    const first = lastToolResult(requests[1]);
    expect(first.isError).toBe(true);
    expect(first.content).toMatch(/didn't compile[\s\S]*Line 3:.*title/);
    // An add form on the page is refused unless the owner asked for it (here they did).
    expect(lastToolResult(requests[2])).toMatchObject({ isError: true, content: expect.stringMatching(/pop-up[\s\S]*openRecordForm/) });
    expect(JSON.parse(lastToolResult(requests[3]).content).component).toBe("cmp_booking_hub");

    expect(state.blueprint.components?.[0]).toMatchObject({ id: "cmp_booking_hub", source: good });
    expect(state.blueprint.components?.[0].compiled).toContain("require(\"@one/kit\")");
    const blocks = state.blueprint.pages.find((p) => p.id === "pg_bookings")!.layout.blocks;
    expect(blocks.map((b) => b.id)).not.toContain(replaced[0]);
    expect(blocks.find((b) => b.type === "custom")).toMatchObject({ id: "blk_booking_hub", options: { component: "cmp_booking_hub" } });
    expect(r.response.buttons?.map((b) => b.action)).toEqual(["keep", "undo"]);
    expect(setupSummary(state.blueprint)).toContain('cmp_booking_hub "Bookings hub"');
  });
});

describe("editing part of a long website component", () => {
  // Longer than a normal tool result (12,000 characters): it must come back whole to be edited safely.
  const filler = Array.from({ length: 300 }, (_, i) => `      <p className="mt-2">Line ${i} of the page, kept as it is.</p>`).join("\n");
  const site = `export default function Site() {\n  return (\n    <div>\n      <header className="sticky top-0"><span>Van Chiro</span></header>\n${filler}\n      <form id="quiz">Quiz</form>\n    </div>\n  );\n}`;

  it("reads the whole source, then changes only the header", async () => {
    const { backend, state } = setup();
    expect(site.length).toBeGreaterThan(12_000);
    const { model, requests } = scripted(
      call("write_component", { id: "cmp_site", label: "Website", source: site, summary: "Website", site: { section: "sec_page", wholePage: true } }, "t1"),
      call("read_component", { id: "cmp_site" }, "t2"),
      call("edit_component", { id: "cmp_site", summary: "Logo in the header", edits: [{ find: "<span>Van Chiro</span>", replace: "<span className=\"logo\">VC</span><span>Van Chiro</span>" }] }, "t3"),
      call("edit_component", { id: "cmp_site", summary: "Nope", edits: [{ find: "kept as it is", replace: "x" }] }, "t4"),
      say("Done."),
    );
    await runOwnerTurn({ backend, history: [], message: "nicer header with a logo", model });
    expect(JSON.parse(lastToolResult(requests[2]).content).source).toBe(site);
    expect(JSON.parse(lastToolResult(requests[3]).content).component).toBe("cmp_site");
    expect(lastToolResult(requests[4])).toMatchObject({ isError: true, content: expect.stringMatching(/more than once/) });
    const after = state.blueprint.components!.find((c) => c.id === "cmp_site")!;
    expect(after.source).toBe(site.replace("<span>Van Chiro</span>", "<span className=\"logo\">VC</span><span>Van Chiro</span>"));
    expect(after.compiled).toContain("logo");
    expect(state.blueprint.site?.sections).toEqual([expect.objectContaining({ id: "sec_page", type: "custom", component: "cmp_site" })]);
  });
});

describe("writing server code", () => {
  const good = `import { records, secret, type RunContext } from "@one/server";\nexport default async function run(ctx: RunContext) {\n  const res = await fetch("https://api.goshippo.com/shipments/", { headers: { Authorization: secret("SHIPPO") } });\n  if (ctx.record) await records.update(ctx.record.table, ctx.record.id, { fld_notes: String(res.status) });\n  return res.status;\n}`;
  const bad = `import { records } from "@one/server";\nexport default async function run() { return records.nope(); }`;

  it("fixes compile errors first, then waits for confirmation before saving", async () => {
    const { backend, state } = setup();
    const input = (source: string) => ({ id: "fn_shippo", label: "Create shipping labels", source, hosts: ["api.goshippo.com"] });
    const { model, requests } = scripted(call("write_function", input(bad), "t1"), call("write_function", input(good), "t2"), say("I’ll save it once you confirm."));
    const r = await runOwnerTurn({ backend, history: [], message: "connect shippo", model, newId: () => "act_fn" });
    expect(lastToolResult(requests[1])).toMatchObject({ isError: true });
    expect(lastToolResult(requests[1]).content).toMatch(/didn't compile[\s\S]*nope/);
    expect(JSON.parse(lastToolResult(requests[2]).content).status).toBe("waiting_for_owner_confirmation");
    expect(state.blueprint.functions).toBeUndefined();
    expect(r.pending[0].items).toEqual(["Add background task “Create shipping labels” that connects to api.goshippo.com"]);

    const done = await runConfirmedAction(backend, r.pending[0]);
    expect(done.ok).toBe(true);
    expect(state.blueprint.functions?.[0]).toMatchObject({ id: "fn_shippo", hosts: ["api.goshippo.com"], source: good });
    expect(setupSummary(state.blueprint)).toContain('fn_shippo "Create shipping labels" hosts: api.goshippo.com');
  });
});

describe("asking for an API key", () => {
  it("shows a secure key box with YouTube's settings filled in (no Bearer), never asking the owner for them", async () => {
    const { backend } = setup();
    backend.functions = { apiKeys: async () => [], test: async () => ({ ok: true, logs: [] }) };
    const { model, requests } = scripted(call("request_api_key", { service: "YouTube", host: "youtube.googleapis.com" }), say("Paste your YouTube key below."));
    const r = await runOwnerTurn({ backend, history: [], message: "connect my youtube channel", model, newId: () => "x" });
    expect(r.response.keyRequest).toMatchObject({ label: "YouTube", name: "YOUTUBE", host: "youtube.googleapis.com", header: "X-Goog-Api-Key", prefix: "" });
    expect(r.response.keyRequest?.help).toMatch(/YouTube Data API/);
    expect(JSON.parse(lastToolResult(requests[1]).content).key.sentAs).toBe("X-Goog-Api-Key: <key>");
    expect(r.pending).toEqual([]);
  });

  it("an unknown API gets the assistant's settings, defaulting to Bearer", async () => {
    const { backend } = setup();
    backend.functions = { apiKeys: async () => [], test: async () => ({ ok: true, logs: [] }) };
    const { model } = scripted(call("request_api_key", { service: "Acme", host: "api.acme.io", header: "X-Api-Key", prefix: "" }), say("ok"));
    expect((await runOwnerTurn({ backend, history: [], message: "x", model, newId: () => "x" })).response.keyRequest).toMatchObject({ name: "ACME", header: "X-Api-Key", prefix: "" });
    const b2 = setup().backend;
    b2.functions = backend.functions;
    const s2 = scripted(call("request_api_key", { service: "Acme", host: "api.acme.io" }), say("ok"));
    expect((await runOwnerTurn({ backend: b2, history: [], message: "x", model: s2.model, newId: () => "x" })).response.keyRequest).toMatchObject({ header: "Authorization", prefix: "Bearer " });
  });
});

describe("passing on what the app can't do", () => {
  it("records the request once per topic and needs no confirmation", async () => {
    const { backend, state } = setup();
    const input = { kind: "integration", topic: "Instagram", detail: "Post finished work to Instagram automatically", blocker: "Instagram needs a sign-in with Instagram (OAuth)" };
    const { model, requests } = scripted(call("report_missing_feature", input, "t1"), call("report_missing_feature", { ...input, topic: "instagram" }, "t2"), say("I’ve passed this on to the team."));
    const r = await runOwnerTurn({ backend, history: [], message: "post my photos to instagram", model, newId: () => "x" });
    expect(r.pending).toEqual([]);
    expect(state.featureRequests).toEqual([input]);
    expect(JSON.parse(lastToolResult(requests[1]).content)).toEqual({ passedOn: true });
    expect(JSON.parse(lastToolResult(requests[2]).content).note).toMatch(/already asked/);
  });

  it("rejects unknown kinds", async () => {
    const { backend } = setup();
    const { model, requests } = scripted(call("report_missing_feature", { kind: "bug", topic: "X thing", detail: "y" }), say("ok"));
    await runOwnerTurn({ backend, history: [], message: "x", model, newId: () => "x" });
    expect(lastToolResult(requests[1]).isError).toBe(true);
  });
});

describe("picking up limits without anyone asking", () => {
  const verdict = (input: unknown) => msg([{ type: "tool_use", id: "v", name: "verdict", input } as Block], "tool_use");

  it("records a \"can't\" the assistant didn't pass on, and tells the owner", async () => {
    const { backend, state } = setup();
    const { model, requests } = scripted(
      say("I can’t connect to Instagram — it needs a sign-in with Instagram, which isn’t supported yet."),
      verdict({ missing: true, kind: "integration", topic: "Instagram", detail: "Post photos of finished work to Instagram", blocker: "Instagram sign-in (OAuth)" }),
    );
    const r = await runOwnerTurn({ backend, history: [], message: "post my photos to instagram every friday", model, newId: () => "x" });
    expect(state.featureRequests).toEqual([{ kind: "integration", topic: "Instagram", detail: "Post photos of finished work to Instagram", blocker: "Instagram sign-in (OAuth)", source: "detected" }]);
    expect(r.response.text).toMatch(/passed this on to the Tailor Waves team/);
    expect(requests[1].tool_choice).toEqual({ type: "tool", name: "verdict" });
    expect(JSON.stringify(requests[1].messages)).toContain("post my photos to instagram");
    expect(r.usage.requests).toBe(2);
  });

  it("records nothing when the check says it isn't a platform limit", async () => {
    const { backend, state } = setup();
    const { model } = scripted(say("I can’t find a client called Jo — which one do you mean?"), verdict({ missing: false }));
    const r = await runOwnerTurn({ backend, history: [], message: "book Jo in", model, newId: () => "x" });
    expect(state.featureRequests).toEqual([]);
    expect(r.response.text).not.toMatch(/passed this on/);
  });

  it("skips the check when nothing sounds impossible or the assistant already reported it", async () => {
    const { backend } = setup();
    const a = scripted(say("Done — the field is added."));
    await runOwnerTurn({ backend, history: [], message: "add a field", model: a.model, newId: () => "x" });
    expect(a.requests).toHaveLength(1);
    const b = scripted(call("report_missing_feature", { kind: "integration", topic: "TikTok", detail: "Post videos" }), say("That isn’t possible yet; I’ve passed it on."));
    await runOwnerTurn({ backend, history: [], message: "post to tiktok", model: b.model, newId: () => "x" });
    expect(b.requests).toHaveLength(2);
  });

  it("tells the owner once when something they wanted is built", async () => {
    const { backend, state } = setup();
    state.builtNews = [{ ids: ["r1", "r2"], topic: "Instagram", resolution: "Ask the assistant to connect Instagram." }];
    const first = scripted(say("Good news: Instagram works now!"));
    await runOwnerTurn({ backend, history: [], message: "hi", model: first.model, newId: () => "x" });
    expect(JSON.stringify(first.requests[0].messages)).toContain("Good news to pass on");
    expect(JSON.stringify(first.requests[0].messages)).toContain("Instagram: Ask the assistant to connect Instagram.");
    expect(state.told).toEqual(["r1", "r2"]);
    const again = scripted(say("Hello"));
    await runOwnerTurn({ backend, history: [], message: "hi", model: again.model, newId: () => "x" });
    expect(JSON.stringify(again.requests[0].messages)).not.toContain("Good news to pass on");
  });
});

describe("designs in the chat", () => {
  it("sends attached images to the model, applies a theme, and keeps images out of stored history", async () => {
    const { withoutImages } = await import("./ownerAgent");
    const { backend, state } = setup();
    const { model, requests } = scripted(
      call("change_setup", { summary: "Match the design's colours and font", ops: [{ op: "setTheme", theme: { colors: { accent: "#B5482B", ground: "#FBF7F2" }, font: "DM Sans", radius: 8 } }] }),
      say("Matched the colours and font."),
    );
    const r = await runOwnerTurn({ backend, history: [], message: "make it look like this", images: [{ mediaType: "image/jpeg", data: "QUJD" }], model });
    const first = requests[0].messages[0].content as Anthropic.Beta.BetaContentBlockParam[];
    expect(first[0]).toEqual({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "QUJD" } });
    expect(state.blueprint.theme).toEqual({ colors: { accent: "#B5482B", ground: "#FBF7F2" }, font: "DM Sans", radius: 8 });
    expect(r.response.preview?.ops[0].description).toBe("Change the look (colours, fonts, shape)");
    const stored = JSON.stringify(withoutImages(r.history));
    expect(stored).not.toContain("QUJD");
    expect(stored).toContain("[The owner attached an image here.]");
  });

  it("tells the model where attached photos were saved, so it can place them on the website", async () => {
    const { withoutImages } = await import("./ownerAgent");
    const { backend, state } = setup();
    const file = { path: "biz_1/chat/0b6c/photo-1.jpg", name: "photo-1.jpg" };
    const { model, requests } = scripted(
      call("change_setup", { summary: "Add your photo to About", ops: [{ op: "setSite", site: { enabled: true, sections: [{ id: "sec_about", type: "about", text: "Hi", image: file }] } }] }),
      say("Your photo is next to your story now."),
    );
    const r = await runOwnerTurn({ backend, history: [], message: "put my photo on the site", images: [{ mediaType: "image/jpeg", data: "QUJD" }], imageFiles: [{ ...file, mime: "image/jpeg", size: 3 }], model });
    const first = JSON.stringify(requests[0].messages[0].content);
    expect(first).toContain(file.path);
    expect(state.blueprint.site?.sections[0]).toMatchObject({ type: "about", image: file });
    // Later turns ("put it next to …") can still use the file.
    expect(JSON.stringify(withoutImages(r.history))).toContain(file.path);
  });

  it("rejects odd attachments", async () => {
    const { cleanImages } = await import("./ownerAgent");
    expect(cleanImages([{ mediaType: "image/gif", data: "QUJD" }, { mediaType: "image/png", data: "not base64!" }, { mediaType: "image/png", data: "QUJD" }, 5])).toEqual([{ mediaType: "image/png", data: "QUJD" }]);
  });
});

describe("multi-step builds", () => {
  it("returns the plan so the chat can continue it", async () => {
    const { backend } = setup();
    const plan = { goal: "Recreate the app", steps: [{ id: "a", title: "Dashboard", done: true }, { id: "b", title: "Clients", done: false }] };
    const { model, requests } = scripted(call("plan_build", plan), say("Next up: Clients."));
    const r = await runOwnerTurn({ backend, history: [], message: "recreate this", model });
    expect(JSON.parse(lastToolResult(requests[1]).content)).toEqual({ next: "Clients", remaining: 1 });
    expect(r.response.plan).toEqual(plan);
  });

  it("stops at the time budget and the next turn picks up cleanly", async () => {
    const { backend } = setup();
    const slow: ModelCall = async () => {
      await new Promise((res) => setTimeout(res, 30));
      return call("query_records", { table: "tbl_clients", limit: 1 });
    };
    const r = await runOwnerTurn({ backend, history: [], message: "do lots", model: slow, budgetMs: 10 });
    expect(r.response.text).toMatch(/continue/i);
    // History ends with tool results (a user message); the next message joins it so roles still alternate.
    expect(r.history.at(-1)!.role).toBe("user");
    const { model, requests } = scripted(say("Done."));
    await runOwnerTurn({ backend, history: r.history, message: "continue", model });
    const roles = requests[0].messages.map((m) => m.role);
    for (let i = 1; i < roles.length; i++) expect(roles[i]).not.toBe(roles[i - 1]);
  });
});

describe("setupSummary: online booking", () => {
  it("tells the agent the business has a booking page and where the owner finds it", () => {
    const s = setupSummary(demoBlueprint, new Date("2026-07-06T16:00:00Z"));
    expect(s).toContain("Online booking:");
    expect(s).toContain("Settings › Booking");
  });
  it("gives the real link when it's known", () => {
    const s = setupSummary(demoBlueprint, new Date("2026-07-06T16:00:00Z"), { url: "https://app.example/book/studio-mila", enabled: true });
    expect(s).toContain("Public booking page: https://app.example/book/studio-mila (taking bookings)");
  });
  it("says nothing about booking when bookings aren't set up", () => {
    const s = setupSummary({ ...demoBlueprint, scheduling: undefined }, new Date("2026-07-06T16:00:00Z"));
    expect(s).not.toContain("Online booking:");
  });
});

describe("setupSummary: connections", () => {
  const at = new Date("2026-07-06T16:00:00Z");
  it("tells the agent what's connected and to ask for what's missing in one line", () => {
    const s = setupSummary(demoBlueprint, at, null, { stripe: "not_connected", messaging: "sms_only" });
    expect(s).toContain("- Stripe (clients pay invoices, deposits and payment links online): not connected.");
    expect(s).toContain("texts live; WhatsApp waiting for approval");
    expect(s).toContain("Connect Stripe so Sarah can pay this invoice online");
  });
  it("doesn't nudge when everything is connected, or offer what the server can't do", () => {
    const all = setupSummary(demoBlueprint, at, null, { stripe: "connected", messaging: "whatsapp" });
    expect(all).toContain("Connections (Settings › Integrations):");
    expect(all).not.toContain("say in one line what to connect");
    expect(setupSummary(demoBlueprint, at, null, { stripe: "unavailable", messaging: "unavailable" })).not.toContain("say in one line what to connect");
    expect(setupSummary(demoBlueprint, at)).not.toContain("Connections (");
  });
  it("is read once per turn and goes in the setup note", async () => {
    const { backend } = setup();
    let reads = 0;
    const withConns = { ...backend, connections: async () => (reads++, { stripe: "unfinished" as const, messaging: "not_connected" as const }) };
    const { model, requests } = scripted(call("query_records", { table: "tbl_clients" }), say("Done."));
    await runOwnerTurn({ backend: withConns, history: [], message: "hi", model });
    expect(reads).toBe(1);
    const firstNote = JSON.stringify(requests[0].messages[0].content);
    expect(firstNote).toContain("started but not finished");
  });
});

describe("connection status", () => {
  it("maps stored state to what the assistant is told", () => {
    const on = { stripe: true, twilio: true };
    expect(connectionsFrom(on, null, null)).toEqual({ stripe: "not_connected", messaging: "not_connected" });
    expect(connectionsFrom(on, { chargesEnabled: false }, { phone: "+16045550199", status: "registering" })).toEqual({ stripe: "unfinished", messaging: "sms_only" });
    expect(connectionsFrom(on, { chargesEnabled: true }, { phone: "+16045550199", status: "online" })).toEqual({ stripe: "connected", messaging: "whatsapp" });
    expect(connectionsFrom({ stripe: false, twilio: false }, { chargesEnabled: true }, null)).toEqual({ stripe: "unavailable", messaging: "unavailable" });
  });
});

describe("times the assistant reads", () => {
  it("every date-time comes with its local time, as the calendar shows it", async () => {
    const { withLocalTimes } = await import("./ownerTools");
    const bp = { business: { timezone: "America/Vancouver" }, tables: [{ id: "tbl_b", fields: [{ id: "fld_start", type: "datetime" }, { id: "fld_day", type: "date" }] }] };
    const r = withLocalTimes(bp, "tbl_b", { id: "1", fld_start: "2026-12-01T17:00:00Z", fld_day: "2026-12-01" });
    expect(r._local).toEqual({ fld_start: expect.stringMatching(/^2026-12-01 \d\d:00 \(UTC−0[78]:00\)$/) });
    expect(withLocalTimes(bp, "tbl_b", { id: "2", fld_day: "2026-12-01" })).not.toHaveProperty("_local");
  });
});
