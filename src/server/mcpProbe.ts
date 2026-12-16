import "server-only";
import { initParams, rpc } from "./mcpCheck";

/**
 * TEST BRANCH ONLY (never merged): runs a list of tool calls over MCP with a real OAuth token,
 * like an AI app. "$N" in an argument is replaced by call N's created id (0-based).
 */
export async function probeQuote(resource: string, token: string, kind: string, callsJson: string) {
  await rpc(resource, token, 1, "initialize", initParams());
  const list = await rpc(resource, token, 2, "tools/list", {});
  const names = ((list.tools as { name: string }[]) ?? []).map((t) => t.name);
  const out: { name: string; isError: boolean; text: string }[] = [];
  const ids: string[] = [];
  const fill = (v: unknown): unknown =>
    typeof v === "string" && /^\$\d+$/.test(v) ? ids[Number(v.slice(1))] : Array.isArray(v) ? v.map(fill) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v;
  const calls = kind === "calls" ? (JSON.parse(callsJson) as { name: string; arguments: unknown }[]) : [{ name: "get_setup", arguments: {} }];
  let n = 3;
  for (const c of calls) {
    const r = await rpc(resource, token, n++, "tools/call", { name: c.name, arguments: fill(c.arguments) }).catch((e: Error) => ({ isError: true, content: [{ type: "text", text: e.message }] }));
    const text = ((r.content as { text?: string }[]) ?? []).map((x) => x.text ?? "").join("\n");
    let id = "";
    try {
      const j = JSON.parse(text);
      id = j?.created?.id ?? j?.invoice?.id ?? "";
    } catch {}
    ids.push(id);
    out.push({ name: c.name, isError: !!r.isError, text: text.slice(0, 6000) });
  }
  return { tools: names.length, has_new_tools: names.filter((x) => x === "document_links" || x === "send_document"), results: out };
}
