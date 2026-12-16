import { createHash, timingSafeEqual } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { hasModelCredentials } from "@/agent/chatFlow";
import { usageCost } from "@/agent/ownerAgent";
import { isAiModel } from "@/agent/models";
import { cleanPick, PICK_SCHEMA, pickPrompt } from "@/templates/aiPick";
import { HAIR_VARIANTS, PICK_SCENARIOS, summarize, wizardAfterPick, type PickRun } from "@/templates/pickEval";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Onboarding scenario test (preview deployments only): runs the template pick exactly as the
 * wizard does, several times per owner sentence, and reports how steady it is and what it costs.
 * Spends on the app's AI key but not on the signed-out visitors' budget, so it has its own cap.
 * Open only with the key whose hash is below; never on production.
 */
const KEY_SHA256 = "e2960484491effdde1e19e350780ddba0c49d076b80d3bb96921f3b94fb4cc53";
const CAP_USD = 4;

const allowed = (key: string | null) => {
  if (process.env.VERCEL_ENV === "production" || !key) return false;
  const a = Buffer.from(createHash("sha256").update(key).digest("hex"));
  return timingSafeEqual(a, Buffer.from(KEY_SHA256));
};

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!allowed(url.searchParams.get("key"))) return new Response("Not found", { status: 404 });
  if (!hasModelCredentials()) return Response.json({ error: "no AI key on this deployment" }, { status: 503 });
  const model = url.searchParams.get("model") ?? "claude-sonnet-5-5";
  if (!isAiModel(model)) return Response.json({ error: "unknown model" }, { status: 400 });
  const effort = (["low", "medium", "high"] as const).find((e) => e === url.searchParams.get("effort")) ?? "low";
  const set = url.searchParams.get("set") === "hair" ? HAIR_VARIANTS : PICK_SCENARIOS;
  const runs = Math.min(5, Math.max(1, Number(url.searchParams.get("runs")) || 3));
  const from = Math.max(0, Number(url.searchParams.get("from")) || 0);
  const to = Math.min(set.length, Number(url.searchParams.get("to")) || set.length);

  const client = new Anthropic({ maxRetries: 1, timeout: 20_000 });
  const system = pickPrompt();
  const jobs: { scenario: number; run: number }[] = [];
  for (let i = from; i < to; i++) for (let r = 0; r < runs; r++) jobs.push({ scenario: i, run: r });
  const out: PickRun[] = [];
  let spent = 0;
  const one = async ({ scenario, run }: { scenario: number; run: number }) => {
    if (spent > CAP_USD) return;
    const text = set[scenario].text;
    const started = Date.now();
    const row: PickRun = { scenario, run, model, outcome: "error", picked: null, shown: "", asks: [], answered: [], inputTokens: 0, outputTokens: 0, costUsd: 0, ms: 0 };
    let pick = null;
    try {
      // The same call as pickTemplateFromWords (src/app/onboarding-actions.ts), but for the model asked.
      const response = await client.messages.create({
        model,
        max_tokens: 2000,
        output_config: { effort, format: { type: "json_schema", schema: PICK_SCHEMA as unknown as Record<string, unknown> } },
        system,
        messages: [{ role: "user", content: text }],
      });
      const u = response.usage;
      row.inputTokens = u.input_tokens ?? 0;
      row.outputTokens = u.output_tokens ?? 0;
      row.costUsd = usageCost({ model, inputTokens: row.inputTokens, outputTokens: row.outputTokens, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0 });
      spent += row.costUsd;
      if (response.stop_reason !== "end_turn") row.outcome = "cut_off";
      else {
        try {
          pick = cleanPick(JSON.parse(response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("")));
          row.outcome = !pick ? "bad_json" : pick.templateId === "blank" ? "none" : "template";
          row.picked = pick?.templateId ?? null;
        } catch {
          row.outcome = "bad_json";
        }
      }
    } catch (e) {
      row.error = e instanceof Error ? e.message.slice(0, 200) : "failed";
    }
    row.ms = Date.now() - started;
    Object.assign(row, wizardAfterPick(text, pick));
    out.push(row);
  };
  // A few at a time, so it's quick but gentle on rate limits.
  const queue = [...jobs];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let j = queue.shift(); j; j = queue.shift()) await one(j);
  }));
  out.sort((a, b) => a.scenario - b.scenario || a.run - b.run);
  return Response.json({ model, effort, runsPerScenario: runs, stoppedAtCap: spent > CAP_USD, summary: summarize(out, set), runs: out }, { headers: { "cache-control": "no-store" } });
}
