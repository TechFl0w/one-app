"use server";

import Anthropic from "@anthropic-ai/sdk";
import { hasModelCredentials } from "@/agent/chatFlow";
import { usageCost } from "@/agent/ownerAgent";
import { ONBOARDING_MODEL } from "@/agent/models";
import { templateById, type Answers } from "@/templates";
import { cleanSuggestions, cleanTailoring, TAILOR_SCHEMA, tailorPrompt, type TailorResult } from "@/templates/tailor";
import { publicAiLeft, recordPublicAi, visitorKey } from "@/server/publicAi";

const TAILOR_MODEL = ONBOARDING_MODEL;

/** What one tailoring needs left in the visitor's and the day's budget before it starts. */
const NEEDS_USD = 0.02;

/**
 * Onboarding: shapes the chosen ready-made app to the owner's own words (names, a few fields,
 * starting items, sample records for the preview). One model call, on the same signed-out budget
 * as the pick. Null when it can't (no key, no budget, an error): the plan then stays the template.
 */
export async function tailorPlan(input: { text: string; templateId: string; name: string; answers: Answers; given: string[] }): Promise<(TailorResult & { costUsd: number }) | null> {
  const words = String(input?.text ?? "").trim().slice(0, 600);
  const template = templateById(String(input?.templateId ?? ""));
  if (words.length < 15 || !template || template.id === "blank" || !hasModelCredentials()) return null;
  const answers: Answers = {};
  for (const q of template.questions) {
    const v = input.answers?.[q.id];
    if (typeof v === "string") answers[q.id] = v.slice(0, 200);
    else if (Array.isArray(v)) answers[q.id] = v.filter((x) => typeof x === "string").slice(0, 40).map((x) => x.slice(0, 80));
  }
  const given = (Array.isArray(input.given) ? input.given : []).filter((x) => typeof x === "string" && x in answers);
  try {
    const visitor = await visitorKey();
    if ((await publicAiLeft("pick", visitor)) < NEEDS_USD) return null;
    const built = template.build({ name: String(input.name ?? "").trim().slice(0, 80) || "Your business", timezone: "UTC" }, answers);
    const response = await new Anthropic({ maxRetries: 1, timeout: 45_000 }).messages.create({
      model: TAILOR_MODEL,
      max_tokens: 3500,
      output_config: { effort: "low", format: { type: "json_schema", schema: TAILOR_SCHEMA as unknown as Record<string, unknown> } },
      system: tailorPrompt(template, built.blueprint, built.seed, answers, given),
      messages: [{ role: "user", content: words }],
    });
    const u = response.usage;
    const costUsd = usageCost({ model: TAILOR_MODEL, inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0 });
    await recordPublicAi("pick", visitor, costUsd);
    console.info("onboarding tailor", { template: template.id, input: u.input_tokens, output: u.output_tokens, costUsd });
    if (response.stop_reason !== "end_turn") return null;
    const raw = JSON.parse(response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("")) as Record<string, unknown>;
    const tailoring = cleanTailoring(raw, template.id);
    if (!tailoring) return null;
    const suggested = cleanSuggestions(raw.suggest, template);
    for (const id of given) delete suggested[id];
    return { tailoring, suggested, costUsd };
  } catch (e) {
    console.error("onboarding tailor failed", e);
    return null;
  }
}
