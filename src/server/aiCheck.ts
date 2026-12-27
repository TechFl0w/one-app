import "server-only";
import { aiProblem, type AiProblem } from "@/agent/aiErrors";
import { defaultAiModel } from "@/agent/models";
import { anthropicModel, type ModelCall } from "@/agent/ownerAgent";

/**
 * The hourly AI check: one tiny request made the way the assistant makes it (same model, the
 * refusal-fallback option, the same retry), so a refused key, an empty account or a retired model
 * reaches the platform admins before a shop owner or a demo finds it. Its few tokens are Tailor
 * Waves' own cost: nothing is logged against any shop's AI credit.
 */
export interface AiCheckResult {
  ok: boolean;
  model: string;
  /** Set when it failed: what to alert about. Null when the failure is passing (busy, timeout). */
  problem: AiProblem | null;
  ms: number;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function checkAi(opts: { model?: ModelCall; retryDelayMs?: number } = {}): Promise<AiCheckResult> {
  const call = opts.model ?? anthropicModel();
  const model = defaultAiModel();
  const started = Date.now();
  const once = () =>
    call({
      model,
      max_tokens: 5,
      ...(model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
      messages: [{ role: "user", content: "Reply with OK." }],
    } as Parameters<ModelCall>[0]);
  let last: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await once();
      return { ok: true, model, problem: null, ms: Date.now() - started };
    } catch (e) {
      last = e;
      const p = aiProblem(e);
      // A busy or slow provider usually passes: try once more before calling it a failure.
      if (attempt === 0 && (!p || p.kind === "busy" || p.kind === "timeout")) {
        await wait(opts.retryDelayMs ?? 5_000);
        continue;
      }
      break;
    }
  }
  return { ok: false, model, problem: alertFor(last), ms: Date.now() - started };
}

/** What to tell the admins. Our own setup problems always alert; a still-busy provider doesn't. */
export function alertFor(e: unknown): AiProblem | null {
  const p = aiProblem(e);
  if (!p) {
    // Not shaped like a provider error (no key at all, a network failure): still ours to fix.
    const message = e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300);
    return { kind: "platform_setup", text: "", retry: true, alertAdmins: true, provider: { message } };
  }
  if (p.kind === "busy" || p.kind === "timeout") return null;
  // A model or request the provider won't take (e.g. a retired model) also stops every shop.
  return p.alertAdmins ? p : { ...p, kind: "platform_setup", alertAdmins: true };
}
