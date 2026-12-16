import type Anthropic from "@anthropic-ai/sdk";

type Message = Anthropic.Beta.BetaMessageParam;
type Block = Anthropic.Beta.BetaContentBlockParam;

/** Why a tool call has no result: the reply stopped before it ran. Shown to the model, not the owner. */
export const NOT_RUN = "Not run: the reply stopped before this step could run. Nothing was changed by it. If it's still needed, do it again, in smaller parts if it was long.";

const blocks = (m: Message): Block[] => (typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content as Block[]));
const toolUseIds = (m: Message): string[] => (m.role === "assistant" && Array.isArray(m.content) ? m.content.filter((b) => b.type === "tool_use").map((b) => (b as { id: string }).id) : []);
const isResult = (b: Block): b is Anthropic.Beta.BetaToolResultBlockParam => b.type === "tool_result";

/**
 * The model API needs every tool call answered by a result at the start of the next message, and
 * no result without its call. A history that breaks this (a reply cut off mid-call, a turn that
 * stopped early, or an older saved chat) is rejected outright, so the chat would stop working.
 * This mends it: missing results become "not run" results, stray results are dropped, and a
 * history that ends on calls gets one message with their results. Everything else is kept as is.
 */
export function pairToolCalls(history: Message[]): Message[] {
  const out: Message[] = [];
  for (let i = 0; i < history.length; i++) {
    const m = history[i];
    if (m.role === "user") {
      const prev = out.at(-1);
      const asked = new Set(prev ? toolUseIds(prev) : []);
      if (typeof m.content === "string" && !asked.size) {
        out.push(m);
        continue;
      }
      const content = blocks(m);
      // Only results that answer the message just before count; they go first, in the calls' order.
      const answered = new Map(content.filter(isResult).filter((b) => asked.has(b.tool_use_id)).map((b) => [b.tool_use_id, b]));
      const rest = content.filter((b) => !isResult(b));
      const results = [...asked].map((id) => answered.get(id) ?? notRun(id));
      const next = [...results, ...rest];
      if (!next.length) continue;
      const same = next.length === content.length && next.every((b, j) => b === content[j]);
      out.push(same ? m : { role: "user", content: next });
      continue;
    }
    const prev = out.at(-1);
    // Calls followed straight by another assistant message: answer them in between.
    if (prev && toolUseIds(prev).length) out.push({ role: "user", content: toolUseIds(prev).map(notRun) });
    out.push(m);
  }
  const last = out.at(-1);
  if (last && toolUseIds(last).length) out.push({ role: "user", content: toolUseIds(last).map(notRun) });
  return out;
}

function notRun(id: string): Anthropic.Beta.BetaToolResultBlockParam {
  return { type: "tool_result", tool_use_id: id, content: NOT_RUN, is_error: true };
}
