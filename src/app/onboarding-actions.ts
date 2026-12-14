"use server";

import Anthropic from "@anthropic-ai/sdk";
import { hasModelCredentials } from "@/agent/chatFlow";
import { usageCost } from "@/agent/ownerAgent";
import { ONBOARDING_MODEL } from "@/agent/models";
import { cleanPick, PICK_SCHEMA, pickPrompt, type Pick } from "@/templates/aiPick";
import { publicAiLeft, recordPublicAi, visitorKey } from "@/server/publicAi";

// Balanced, not Fast: the smallest model too often picked the wrong app from the owner's words.
const PICK_MODEL = ONBOARDING_MODEL;

/**
 * Onboarding: which ready-made app fits the owner's own words (one short model call). Open
 * to signed-out visitors, so it's on the public daily budget. Null when it can't say (no key, no
 * budget, an error): the wizard then keeps its keyword guess.
 */
export async function pickTemplateFromWords(text: string): Promise<Pick | null> {
  const words = String(text ?? "").trim().slice(0, 600);
  if (words.length < 15 || !hasModelCredentials()) return null;
  try {
    const visitor = await visitorKey();
    if ((await publicAiLeft("pick", visitor)) < 0.005) return null;
    const response = await new Anthropic({ maxRetries: 1, timeout: 20_000 }).messages.create({
      model: PICK_MODEL,
      max_tokens: 2000,
      output_config: { effort: "low", format: { type: "json_schema", schema: PICK_SCHEMA as unknown as Record<string, unknown> } },
      system: pickPrompt(),
      messages: [{ role: "user", content: words }],
    });
    const u = response.usage;
    await recordPublicAi("pick", visitor, usageCost({ model: PICK_MODEL, inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0 }));
    if (response.stop_reason !== "end_turn") return null;
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return cleanPick(JSON.parse(text));
  } catch (e) {
    console.error("template pick failed", e);
    return null;
  }
}
