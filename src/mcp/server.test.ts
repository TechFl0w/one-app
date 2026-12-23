import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildMcpServer } from "./server";
import { memoryBackend } from "@/agent/memoryBackend";
import { demoBlueprint, demoRecords } from "@/demo/salon";
import type { PendingAction } from "@/agent/types";
import { bearerToken, hashToken, newToken } from "./tokens";

async function connect() {
  const { backend } = memoryBackend({ blueprint: demoBlueprint, records: demoRecords() });
  const approvals: PendingAction[] = [];
  const server = buildMcpServer({ backend, requestApproval: async (a) => (approvals.push(a), { approvalUrl: "https://app/approvals" }), now: () => new Date("2026-11-26T18:00:00Z") });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, backend, approvals };
}
const body = (r: unknown) => JSON.parse(((r as { content: { text: string }[] }).content[0]).text);

describe("MCP server", () => {
  it("lists the owner agent's tools plus get_setup", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain("get_setup");
    expect(names).toContain("get_build_guide");
    expect(names).toContain("write_component");
    expect(names).toContain("query_records");
    expect(names).toContain("delete_record");
    expect(tools.every((t) => t.inputSchema.type === "object")).toBe(true);
  });

  it("runs safe tools and validates input", async () => {
    const { client } = await connect();
    const r = await client.callTool({ name: "query_records", arguments: { table: "tbl_clients", limit: 2 } });
    expect(r.isError).toBeFalsy();
    expect(body(r).records.length).toBe(2);
    const bad = await client.callTool({ name: "query_records", arguments: { table: "nope" } });
    expect(bad.isError).toBe(true);
    const setup = await client.callTool({ name: "get_setup", arguments: {} });
    expect((setup.content as { text: string }[])[0].text).toContain("tbl_clients");
  });

  it("serves the build guide without the in-app render check", async () => {
    const { client } = await connect();
    const r = await client.callTool({ name: "get_build_guide", arguments: {} });
    const guide = (r.content as { text: string }[])[0].text;
    expect(guide).toContain("@one/kit");
    expect(guide).toContain("App rules");
    expect(guide).toContain("Data that stays true");
    expect(guide).not.toContain("[Automatic check]");
  });

  it("answers setup changes that would drift with fix_these_next", async () => {
    const { client } = await connect();
    const table = { id: "tbl_leases", label: "Leases", fields: [
      { id: "fld_tenant", label: "Tenant", type: "text" },
      { id: "fld_end", label: "End", type: "date" },
      { id: "fld_state", label: "Status", type: "status", options: [{ id: "opt_active", label: "Active" }, { id: "opt_ended", label: "Ended" }] },
    ] };
    const r = await client.callTool({ name: "change_setup", arguments: { summary: "Add leases", ops: [{ op: "addTable", table }] } });
    expect(r.isError).toBeFalsy();
    expect(body(r).result.fix_these_next[0]).toMatch(/Leases › Status .* follow the dates/);
    const fixed = { ...table, id: "tbl_leases2", fields: [table.fields[0], table.fields[1], { ...table.fields[2], derive: { rules: [{ when: [{ field: "fld_end", op: "lt", value: "@today" }], option: "opt_ended" }], otherwise: "opt_active" } }] };
    const ok = await (await connect()).client.callTool({ name: "change_setup", arguments: { summary: "Add leases", ops: [{ op: "addTable", table: fixed }] } });
    expect(body(ok).applied).toBeTruthy();
    expect(body(ok).result.fix_these_next).toBeUndefined();
  });

  it("applies the safe part of a mixed setup change now and sends only the rest for approval", async () => {
    const { client, backend, approvals } = await connect();
    const table = { id: "tbl_notes", label: "Notes", fields: [{ id: "fld_n_text", label: "Text", type: "text" }] };
    const automation = { id: "aut_n", label: "Note added", enabled: true, trigger: { type: "record_created", table: "tbl_notes" }, conditions: [], actions: [{ type: "notify", message: "New note" }] };
    const r = await client.callTool({ name: "change_setup", arguments: { summary: "Notes", ops: [{ op: "addTable", table }, { op: "addAutomation", automation }] } });
    expect(body(r).status).toBe("partly_applied");
    expect((await backend.blueprint()).tables.some((t) => t.id === "tbl_notes")).toBe(true);
    expect((await backend.blueprint()).automations.some((a) => a.id === "aut_n")).toBe(false);
    expect(approvals).toHaveLength(1);
    expect((approvals[0].input as { ops: { op: string }[] }).ops.map((o) => o.op)).toEqual(["addAutomation"]);
  });

  it("never runs risky tools — sends them for approval", async () => {
    const { client, backend, approvals } = await connect();
    const { records } = await backend.query({ table: "tbl_clients", limit: 1 });
    const r = await client.callTool({ name: "delete_record", arguments: { table: "tbl_clients", id: records[0].id } });
    expect(body(r).status).toBe("sent_to_owner_for_approval");
    expect(approvals).toHaveLength(1);
    expect(approvals[0].tool).toBe("delete_record");
    await expect(backend.getRecord("tbl_clients", records[0].id)).resolves.toBeTruthy();
  });
});

describe("tokens", () => {
  it("makes unguessable tokens stored only as hashes", () => {
    const a = newToken();
    const b = newToken();
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toBe(hashToken(a.token));
    expect(a.hash).toHaveLength(64);
    expect(bearerToken(`Bearer ${a.token}`)).toBe(a.token);
    expect(bearerToken("Bearer sk_other")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});

describe("stateless HTTP", () => {
  it("answers initialize and tools/call as separate requests (one server per request, like the route)", async () => {
    const { WebStandardStreamableHTTPServerTransport } = await import("@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js");
    const { backend } = memoryBackend({ blueprint: demoBlueprint, records: demoRecords() });
    const post = async (body: unknown) => {
      const server = buildMcpServer({ backend, requestApproval: async () => ({ approvalUrl: "x" }) });
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await server.connect(transport);
      const res = await transport.handleRequest(
        new Request("https://app/api/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" }, body: JSON.stringify(body) }),
      );
      await server.close();
      return res.json();
    };
    const init = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
    expect(init.result.serverInfo.name).toBe("tailor-waves");
    const call = await post({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "query_records", arguments: { table: "tbl_services", limit: 1 } } });
    expect(JSON.parse(call.result.content[0].text).records).toHaveLength(1);
  });
});

describe("OAuth discovery", () => {
  it("points AI apps at Clerk for this business's server", async () => {
    const { clerkFrontendApi, protectedResourceMetadata, resourceMetadataUrl } = await import("./urls");
    expect(resourceMetadataUrl("https://app.one", "b1")).toBe("https://app.one/.well-known/oauth-protected-resource/api/mcp/b1");
    // The publishable key encodes the Frontend API host, followed by "$".
    const key = `pk_live_${btoa("clerk.app.one$")}`;
    expect(clerkFrontendApi(key)).toBe("https://clerk.app.one");
    expect(clerkFrontendApi("pk_test_bm90IGEgaG9zdCE/$")).toBeNull();
    expect(clerkFrontendApi("")).toBeNull();
    expect(protectedResourceMetadata("https://app.one", "/api/mcp/b1", "https://clerk.app.one")).toEqual({
      resource: "https://app.one/api/mcp/b1",
      authorization_servers: ["https://clerk.app.one"],
      bearer_methods_supported: ["header"],
      resource_name: "Tailor Waves",
    });
  });

  it("uploads pictures and puts them in records' file fields", async () => {
    const { backend } = memoryBackend({ blueprint: demoBlueprint, records: demoRecords() });
    const stored: { url?: string; data?: string; name?: string; folder: string }[] = [];
    backend.files = {
      uploadPictures: async (items) =>
        items.map((p) => {
          stored.push(p);
          if (p.url?.includes("private")) return { error: "The picture couldn’t be fetched: Only public websites can be used." };
          const name = p.name ?? "pic";
          return { file: { path: `biz/${p.folder}/id-${stored.length}/${name}.png`, name: `${name}.png`, mime: "image/png", size: 10, width: 4, height: 3 } };
        }),
    };
    const server = buildMcpServer({ backend, requestApproval: async () => ({ approvalUrl: "https://app/approvals" }) });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "1" });
    await Promise.all([server.connect(a), client.connect(b)]);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain("upload_pictures");

    const shots = { id: "tbl_shots", label: "Shots", fields: [
      { id: "fld_s_title", label: "Title", type: "text" },
      { id: "fld_s_pic", label: "Picture", type: "file" },
      { id: "fld_s_more", label: "References", type: "file", multiple: true },
    ] };
    await client.callTool({ name: "change_setup", arguments: { summary: "Shots", ops: [{ op: "addTable", table: shots }] } });
    const s1 = await backend.createRecord("tbl_shots", { fld_s_title: "Opening" });
    const s2 = await backend.createRecord("tbl_shots", { fld_s_title: "Bunker" });

    const r = await client.callTool({ name: "upload_pictures", arguments: { pictures: [
      { url: "https://example.com/1.png", name: "opening", attach_to: { table: "tbl_shots", id: s1.id, field: "fld_s_pic" } },
      { data: "data:image/png;base64,AAAA", name: "bunker", attach_to: { table: "tbl_shots", id: s2.id, field: "fld_s_pic" } },
      { url: "https://example.com/ref1.png", name: "ref1", attach_to: { table: "tbl_shots", id: s2.id, field: "fld_s_more" } },
      { url: "https://example.com/ref2.png", name: "ref2", attach_to: { table: "tbl_shots", id: s2.id, field: "fld_s_more" } },
      { url: "https://example.com/x.png", attach_to: { table: "tbl_shots", id: s2.id, field: "fld_s_title" } },
      { url: "https://example.com/y.png", attach_to: { table: "tbl_shots", id: "00000000-0000-4000-8000-000000000000", field: "fld_s_pic" } },
      { url: "https://example.com/z.png", attach_to: { table: "tbl_shots", id: s1.id, field: "fld_s_pic" } },
      { url: "http://private.example/q.png" },
      { url: "https://example.com/loose.png", name: "loose" },
    ] } });
    expect(r.isError).toBeFalsy();
    const out = body(r);
    expect(out.pictures[0].attached).toBe("Picture of shot “Opening”");
    expect(out.pictures[1].file.path).toBe("biz/tbl_shots/id-2/bunker.png");
    expect(out.pictures[2].attached).toMatch(/^References of shot/);
    expect(out.pictures[4].error).toMatch(/no file field fld_s_title/);
    expect(out.pictures[5].error).toMatch(/no shot record/);
    expect(out.pictures[6].error).toMatch(/holds one picture/);
    expect(out.pictures[7].error).toMatch(/public/);
    expect(out.pictures[8].file.path).toMatch(/^biz\/files\//);
    expect(out.use_them).toMatch(/update_record/);
    expect(out.note).toMatch(/^4 of 9/);
    // Bad targets never reach storage; good ones are stored in their table's folder.
    expect(stored.map((p) => p.folder)).toEqual(["tbl_shots", "tbl_shots", "tbl_shots", "tbl_shots", "files", "files"]);

    const one = await backend.getRecord("tbl_shots", s1.id);
    expect(one.data.fld_s_pic).toMatchObject({ name: "opening.png", mime: "image/png" });
    const two = await backend.getRecord("tbl_shots", s2.id);
    expect((two.data.fld_s_more as { name: string }[]).map((f) => f.name)).toEqual(["ref1.png", "ref2.png"]);

    // A gallery keeps what it had and adds new ones at the end; website pictures go in the site folder.
    await client.callTool({ name: "upload_pictures", arguments: { pictures: [{ url: "https://example.com/ref3.png", name: "ref3", attach_to: { table: "tbl_shots", id: s2.id, field: "fld_s_more" } }] } });
    expect(((await backend.getRecord("tbl_shots", s2.id)).data.fld_s_more as { name: string }[]).map((f) => f.name)).toEqual(["ref1.png", "ref2.png", "ref3.png"]);
    const site = body(await client.callTool({ name: "upload_pictures", arguments: { for_website: true, pictures: [{ url: "https://example.com/hero.png" }] } }));
    expect(site.pictures[0].file.path).toMatch(/^biz\/site\//);
    expect(site.use_them).toMatch(/edit_site_section/);

    const both = await client.callTool({ name: "upload_pictures", arguments: { pictures: [{ url: "https://example.com/a.png", data: "AAAA" }] } });
    expect(both.isError).toBe(true);
  });
});
