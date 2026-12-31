import { draftBlueprint } from "@/engine/siteDraft";
import { afterEach, describe, expect, it, vi } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { OWNER_SYSTEM, runConfirmedAction, runOwnerTurn, setupSummary, type ModelCall } from "./ownerAgent";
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
      "query_records", "get_record", "create_record", "update_record", "delete_record", "change_setup", "write_component", "plan_build", "read_component", "edit_component", "write_function", "read_function", "list_api_keys", "test_function", "create_invoice_from_quote", "invoice_work", "document_links", "send_document", "find_free_times", "book_appointment", "create_payment_link",
      "site_activity", "edit_site_setup", "read_site", "edit_site_section", "read_old_website", "copy_old_website_pictures", "save_site_photos", "upload_pictures", "check_in_unit", "edit_site_list", "make_site_page", "publish_website", "link_site_page", "set_booking_link", "domain_status", "seo_check", "list_payments", "refund_payment", "cancel_recurring_charge",
      "youtube_overview", "youtube_comments", "youtube_comment_action", "youtube_post_video", "youtube_cancel_upload", "report_problem", "explain_automation", "web_search", "web_fetch",
    ]);
    expect(JSON.stringify(req.messages[0].content)).toContain('looking at page \\"Today\\" (pg_today)');
    expect(r.usage).toMatchObject({ model: "claude-opus-5-5" });
    expect(r.response).toEqual({ text: "Hi!", changed: false });
    expect(r.history).toHaveLength(2);
  });

  it("works on the website setup the owner has open: sees it and adds a question to it", async () => {
    const { backend } = setup();
    const open = {
      step: 2,
      words: { headline: "Spark Electrics", line: "Wiring done right.", about: "" },
      parts: ["about", "faq", "contact"] as ("about" | "faq" | "contact")[],
      available: ["about", "faq", "work", "contact"] as ("about" | "faq" | "work" | "contact")[],
      lists: { faq: [{ title: "Do you give quotes?", text: "Yes, free." }], services: [], work: [] },
      liveServices: false,
    };
    const faq = [...open.lists.faq, { title: "Where do you work?", text: "All over the Lower Mainland. For a specific location, just reach out." }];
    const { model, requests } = scripted(call("edit_site_setup", { faq }), say("Added it to your questions."));
    const r = await runOwnerTurn({ backend, history: [], message: "add a question: where do you work?", siteSetup: open, model });
    const first = JSON.stringify(requests[0].messages[0].content);
    expect(first).toContain("Website › Make your website, step 2 of 2");
    expect(first).toContain("never say there's no website");
    expect(first).toContain("Do you give quotes?");
    expect(lastToolResult(requests[1]).isError).toBe(false);
    expect(r.response.siteSetup?.lists.faq).toEqual(faq);
    expect(r.response.siteSetup?.parts).toContain("faq");
    // Nothing was saved: the setup lives in the browser until the owner builds it.
    expect(r.response.changed).toBe(false);
  });

  it("refuses edit_site_setup when no setup is open", async () => {
    const { backend } = setup();
    const { model, requests } = scripted(call("edit_site_setup", { headline: "Hi" }), say("Ok."));
    const r = await runOwnerTurn({ backend, history: [], message: "change the headline", model });
    expect(lastToolResult(requests[1]).isError).toBe(true);
    expect(r.response.siteSetup).toBeUndefined();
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
    for (const t of ownerToolDefinitions({ chat: true })) {
      expect(t.input_schema.type).toBe("object");
      expect(t.input_schema).not.toHaveProperty("$schema");
    }
    // AI apps don't get the tools that act on what's open in the browser.
    expect(ownerToolDefinitions().some((t) => t.name === "edit_site_setup")).toBe(false);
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
  const filler = Array.from({ length: 300 }, (_, i) => `      <p className="mt-2"><SiteText id="line_${i}">Line ${i} of the page, kept as it is.</SiteText></p>`).join("\n");
  const site = `import { SiteText } from "@one/kit";\nexport default function Site() {\n  return (\n    <div>\n      <header className="sticky top-0"><span><SiteText id="brand">Van Chiro</SiteText></span></header>\n${filler}\n      <form id="quiz"><SiteText id="quiz">Quiz</SiteText></form>\n    </div>\n  );\n}`;

  it("reads the whole source, then changes only the header", async () => {
    const { backend, state } = setup();
    expect(site.length).toBeGreaterThan(12_000);
    const { model, requests } = scripted(
      call("write_component", { id: "cmp_site", label: "Website", source: site, summary: "Website", site: { section: "sec_page", wholePage: true } }, "t1"),
      call("read_component", { id: "cmp_site" }, "t2"),
      call("edit_component", { id: "cmp_site", summary: "Logo in the header", edits: [{ find: "<span><SiteText id=\"brand\">", replace: "<span className=\"logo\"><SiteText id=\"logo\">VC</SiteText></span><span><SiteText id=\"brand\">" }] }, "t3"),
      call("edit_component", { id: "cmp_site", summary: "Nope", edits: [{ find: "kept as it is", replace: "x" }] }, "t4"),
      say("Done."),
    );
    await runOwnerTurn({ backend, history: [], message: "nicer header with a logo", model });
    expect(JSON.parse(lastToolResult(requests[2]).content).source).toBe(site);
    expect(JSON.parse(lastToolResult(requests[3]).content).component).toBe("cmp_site");
    expect(lastToolResult(requests[4])).toMatchObject({ isError: true, content: expect.stringMatching(/more than once/) });
    // The new website is published once made, so the edit waits in the preview, built on the preview's own version.
    const view = draftBlueprint(state.blueprint);
    const after = view.components!.find((c) => c.id === "cmp_site")!;
    expect(after.source).toBe(site.replace("<span><SiteText id=\"brand\">", "<span className=\"logo\"><SiteText id=\"logo\">VC</SiteText></span><span><SiteText id=\"brand\">"));
    expect(after.compiled).toContain("logo");
    expect(view.site?.sections).toEqual([expect.objectContaining({ id: "sec_page", type: "custom", component: "cmp_site" })]);
    expect(state.blueprint.components!.find((c) => c.id === "cmp_site")!.source).toBe(site);
    expect(JSON.parse(lastToolResult(requests[3]).content)).toMatchObject({ in_preview: true });
  });
});

describe("a website preview keeps what's already waiting in it", () => {
  const src = (word: string) => `import { SiteText } from "@one/kit";\nexport default function S() { return <section><h2><SiteText id="title">${word}</SiteText></h2></section>; }`;
  it("adds a second section to the preview without dropping the first", async () => {
    const { backend, state } = setup();
    const { model } = scripted(
      call("write_component", { id: "cmp_a", label: "A", source: src("First"), summary: "A", site: { section: "sec_a" } }, "t1"),
      call("write_component", { id: "cmp_b", label: "B", source: src("Second"), summary: "B", site: { section: "sec_b" } }, "t2"),
      call("write_component", { id: "cmp_c", label: "C", source: src("Third"), summary: "C", site: { section: "sec_c" } }, "t3"),
      say("Done."),
    );
    await runOwnerTurn({ backend, history: [], message: "three banners", model });
    const ids = (s: { id: string }[] | undefined) => (s ?? []).map((x) => x.id);
    expect(ids(state.blueprint.site?.sections)).toContain("sec_a");
    expect(ids(state.blueprint.site?.sections)).not.toContain("sec_b");
    expect(ids(draftBlueprint(state.blueprint).site?.sections)).toEqual(expect.arrayContaining(["sec_a", "sec_b", "sec_c"]));
  });
});

describe("website words the owner can edit", () => {
  it("refuses a website section with words written straight into the code", async () => {
    const { backend, state } = setup();
    const plain = `export default function Site() { return <main><h1>Van Chiro</h1></main>; }`;
    const { model, requests } = scripted(call("write_component", { id: "cmp_site", label: "Website", source: plain, summary: "Website", site: { section: "sec_page", wholePage: true } }, "t1"), say("Fixing."));
    await runOwnerTurn({ backend, history: [], message: "build my site", model });
    expect(lastToolResult(requests[1])).toMatchObject({ isError: true, content: expect.stringMatching(/SiteText id=[\s\S]*"Van Chiro"/) });
    expect(state.blueprint.components ?? []).toHaveLength(0);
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

describe("connecting AI apps", () => {
  it("routes 'connect Muse' and other AI apps to the AI-apps page, not API keys", () => {
    expect(OWNER_SYSTEM).toContain("Connecting an AI app");
    expect(OWNER_SYSTEM).toMatch(/a name you don't recognise — is this, NOT an API key/);
    for (const app of ["ChatGPT (id chatgpt", "Claude (id claude", "Muse (Meta) (id muse"]) expect(OWNER_SYSTEM).toContain(app);
    expect(OWNER_SYSTEM).toContain("tap + and pick Tailor Waves");
    // Muse won't register itself: the owner makes a client ID and secret on the page, never in Clerk.
    expect(OWNER_SYSTEM).toContain("Choose Create sign-in details below and copy the Client ID and Client secret.");
    expect(OWNER_SYSTEM).toContain("owners never use Clerk");
  });
  it("gives the agent the page link to send", () => {
    const page = "https://app.example.com/b/biz_1/settings/connections";
    const s = setupSummary(demoBlueprint, new Date("2026-07-06T16:00:00Z"), null, connectionsFrom({ stripe: true, twilio: true }, null, null, page));
    expect(s).toContain(`- AI apps (ChatGPT, Claude, Muse…): connected on ${page}.`);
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

describe("a reply cut off in the middle of its tool calls", () => {
  const cutOff = msg([{ type: "text", text: "Building the page", citations: null } as Block, { type: "tool_use", id: "tu_a", name: "write_component", input: {} } as Block, { type: "tool_use", id: "tu_b", name: "write_component", input: {} } as Block], "max_tokens");

  it("runs none of the calls, tells the model, and lets it carry on", async () => {
    const { backend } = setup();
    const { model, requests } = scripted(cutOff, say("Done, in smaller parts"));
    const r = await runOwnerTurn({ backend, history: [], message: "build my design", model });
    expect(r.response.text).toBe("Done, in smaller parts");
    const answered = requests[1].messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[];
    expect(answered.map((b) => [b.tool_use_id, b.is_error])).toEqual([["tu_a", true], ["tu_b", true]]);
  });

  it("repairs a saved chat that ended on unanswered calls, so the next message works", async () => {
    const { backend } = setup();
    const { model, requests } = scripted(say("Here's your site"));
    const broken = [
      { role: "user" as const, content: "build my design" },
      { role: "assistant" as const, content: cutOff.content as Anthropic.Beta.BetaContentBlockParam[] },
    ];
    const r = await runOwnerTurn({ backend, history: broken, message: "here it is again", model });
    expect(r.response.text).toBe("Here's your site");
    const next = requests[0].messages.at(-1)!.content as Anthropic.Beta.BetaContentBlockParam[];
    expect(next.slice(0, 2).map((b) => b.type)).toEqual(["tool_result", "tool_result"]);
    expect(next.some((b) => b.type === "text" && b.text.includes("here it is again"))).toBe(true);
  });

  it("never saves a chat that ends on unanswered calls", async () => {
    const { backend } = setup();
    const { model } = scripted(msg([{ type: "tool_use", id: "tu_x", name: "write_component", input: {} } as Block], "refusal"));
    const r = await runOwnerTurn({ backend, history: [], message: "x", model });
    const last = r.history.at(-1)!;
    expect(last.role).toBe("user");
    expect((last.content as Anthropic.Beta.BetaToolResultBlockParam[])[0].tool_use_id).toBe("tu_x");
  });
});

describe("when the AI provider fails", () => {
  const outOfCredit = () =>
    Anthropic.APIError.generate(400, { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." }, request_id: "req_t" }, undefined, new Headers());
  const failing = (...before: Anthropic.Beta.BetaMessage[]) => {
    const { model: scriptedModel, requests } = scripted(...before);
    let calls = 0;
    const model: ModelCall = async (params) => {
      if (calls++ < before.length) return scriptedModel(params);
      throw outOfCredit();
    };
    return { model, requests };
  };

  it("before anything was done: the error reaches the caller, which keeps the owner's message", async () => {
    const { backend } = setup();
    const { model } = failing();
    await expect(runOwnerTurn({ backend, history: [], message: "hi", model })).rejects.toMatchObject({ status: 400 });
  });

  it("partway through: keeps what was done and ends with a plain note, never the raw error", async () => {
    const { backend, state } = setup();
    const { model } = failing(call("change_setup", { summary: "Rename Clients to Guests", ops: [{ op: "rename", target: { kind: "page", pageId: "pg_clients" }, label: "Guests" }] }));
    const r = await runOwnerTurn({ backend, history: [], message: "call clients guests", model });
    expect(state.blueprint.pages.find((p) => p.id === "pg_clients")!.label).toBe("Guests");
    expect(r.response.changed).toBe(true);
    expect(r.response.preview).toBeTruthy();
    expect(r.response.problem).toBe("platform_credit");
    expect(r.problem?.alertAdmins).toBe(true);
    expect(r.response.text).toMatch(/^I stopped partway because the assistant paused on our side/);
    expect(r.response.text).not.toMatch(/credit balance|Anthropic|400/);
    expect(r.usage.requests).toBe(1);
    expect(r.history.at(-1)!.role).toBe("user");
  });
});

describe("a saved chat the provider refuses", () => {
  it("answers from the chat's words instead of failing for good", async () => {
    const { backend } = setup();
    const requests: Anthropic.Beta.MessageCreateParamsNonStreaming[] = [];
    let calls = 0;
    const model: ModelCall = async (params) => {
      requests.push(structuredClone(params));
      if (calls++ === 0) throw Object.assign(new Error("400 bad history"), { status: 400, error: { type: "error", error: { type: "invalid_request_error", message: "bad block" } } });
      return say("Added it.");
    };
    const history = [
      { role: "user", content: "Find fenders" },
      { role: "assistant", content: [{ type: "server_tool_use", id: "s1", name: "web_fetch", input: { url: "https://example.com" } }, { type: "web_fetch_tool_result", tool_use_id: "s1", content: { type: "web_fetch_tool_result_error", error_code: "url_not_in_prior_context" } }, { type: "text", text: "AMD has them." }] },
    ] as unknown as Anthropic.Beta.BetaMessageParam[];
    const r = await runOwnerTurn({ backend, history, message: "Add the AMD one", model });
    expect(r.response.text).toBe("Added it.");
    expect(requests).toHaveLength(2);
    expect(requests[1].messages[0]).toEqual({ role: "user", content: "Find fenders" });
    expect(requests[1].messages[1]).toEqual({ role: "assistant", content: "AMD has them." });
    expect(JSON.stringify(requests[1].messages)).not.toContain("server_tool_use");
  });

  it("answers without web search when our account has it turned off", async () => {
    const { backend } = setup();
    const requests: Anthropic.Beta.MessageCreateParamsNonStreaming[] = [];
    let calls = 0;
    const model: ModelCall = async (params) => {
      requests.push(structuredClone(params));
      if (calls++ === 0) throw Object.assign(new Error("400"), { status: 400, error: { type: "error", error: { type: "invalid_request_error", message: "web_search is not enabled for this organization" } } });
      return say("Here are some makers.");
    };
    const r = await runOwnerTurn({ backend, history: [], message: "Find a radiator", model });
    expect(r.response.text).toBe("Here are some makers.");
    expect(requests).toHaveLength(2);
    const names = (q: Anthropic.Beta.MessageCreateParamsNonStreaming) => (q.tools ?? []).map((t) => ("name" in t ? t.name : ""));
    expect(names(requests[0])).toContain("web_search");
    expect(names(requests[1])).not.toContain("web_search");
    expect(names(requests[1])).not.toContain("web_fetch");
    expect(r.webSearchOff?.alertAdmins).toBe(true);
    expect(r.webSearchOff?.provider?.message).toContain("web_search is not enabled");
    expect(JSON.stringify(requests[1].messages.at(-1))).toContain("web search isn't working right now");
  });

  it("still fails a refused first message with no history", async () => {
    const { backend } = setup();
    const model: ModelCall = async () => {
      throw Object.assign(new Error("400"), { status: 400, error: { type: "error", error: { type: "invalid_request_error", message: "x" } } });
    };
    await expect(runOwnerTurn({ backend, history: [], message: "hi", model })).rejects.toThrow();
  });
});
