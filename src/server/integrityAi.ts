import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { hasModelCredentials } from "@/agent/chatFlow";
import { requestCost } from "@/agent/usage";
import { ASSESS_PROMPT, ASSESS_SCHEMA, assessInput, mergeAssessment, type Assessment, type FindingGroup } from "@/engine/integrityAssess";

/**
 * The AI assessment of one business's integrity findings (control center › Integrity). A small
 * model with a strict JSON schema; it sees setup facts and counts only, never record values. A
 * platform cost (not a business's): a few hundredths of a cent per business, only when findings change.
 */
const MODEL = "claude-haiku-5-5";

export async function assessWithModel(business: { name: string; type?: string }, groups: FindingGroup[], at: string): Promise<Assessment | null> {
  if (!hasModelCredentials() || !groups.length) return null;
  try {
    const response = await new Anthropic({ maxRetries: 1, timeout: 45_000 }).messages.create({
      model: MODEL,
      max_tokens: 3000,
      output_config: { format: { type: "json_schema", schema: ASSESS_SCHEMA as unknown as Record<string, unknown> } },
      system: ASSESS_PROMPT,
      messages: [{ role: "user", content: assessInput(business, groups) }],
    });
    const cost = requestCost(MODEL, response.usage).costUsd;
    if (response.stop_reason !== "end_turn") {
      console.error("integrity assessment stopped:", response.stop_reason);
      return null;
    }
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const merged = mergeAssessment(groups, JSON.parse(text), { model: MODEL, costUsd: Number(cost.toFixed(6)), at });
    return merged.by === "ai" ? merged : null;
  } catch (e) {
    console.error("integrity assessment failed", e instanceof Error ? e.message : e);
    return null;
  }
}
