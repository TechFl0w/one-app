/**
 * What to tell people when the AI provider fails. The provider's own error (status codes, JSON,
 * "go to Plans & Billing") is never shown: an owner sees a short, plain message, their message is
 * kept so they can send it again, and problems on Tailor Waves' side (our provider account out of
 * credit, or its key rejected) alert the platform admins instead of reading as the shop's fault.
 *
 * Errors are read by shape (status, error.type, message), so this works on the SDK's error classes
 * and on anything that wraps or copies them.
 */

export type AiProblemKind =
  /** Tailor Waves' own provider account is out of credit. */
  | "platform_credit"
  /** Tailor Waves' provider key or account was refused. */
  | "platform_setup"
  /** The provider is overloaded or limiting requests: try again shortly. */
  | "busy"
  /** The provider didn't answer in time, or couldn't be reached. */
  | "timeout"
  /** The message (usually its images) was more than the model can read at once. */
  | "too_large"
  /** Any other provider failure. */
  | "other";

export interface AiProblem {
  kind: AiProblemKind;
  /** Plain text for the owner. Never contains the provider's own wording. */
  text: string;
  /** Sending the same message again later can work. */
  retry: boolean;
  /** The platform admins should hear about it (it's ours to fix, not the shop's). */
  alertAdmins: boolean;
  /** The provider's request id, for the admin alert and the logs (never shown to owners). */
  requestId?: string;
  /**
   * What the provider answered (HTTP status, error type and its own message), for the admin alert
   * and the logs only, so whoever fixes it sees why without guessing. Never shown to owners.
   */
  provider?: { status?: number; type?: string; message?: string };
}

const TEXT: Record<AiProblemKind, string> = {
  platform_credit:
    "The assistant is paused for a moment on our side. It isn’t anything you did, and none of your AI credit was used. Your message is kept, so send it again in a little while.",
  platform_setup:
    "The assistant can’t connect right now because of a problem on our side. It isn’t anything you did, and none of your AI credit was used. Your message is kept, so send it again in a little while.",
  busy: "The assistant is very busy right now. Wait a minute, then send your message again. It’s kept below.",
  timeout: "The assistant took too long to answer. Send your message again. It’s kept below.",
  too_large: "That was more than the assistant can read at once. Try fewer images, or start a new chat from the clock icon.",
  other: "The assistant couldn’t answer just now. Send your message again in a moment. It’s kept below.",
};

const PARTWAY: Record<AiProblemKind, string> = {
  platform_credit: "I stopped partway because the assistant paused on our side. It isn’t anything you did. Everything I’d done before that is kept, so tell me to continue in a little while.",
  platform_setup: "I stopped partway because the assistant lost its connection on our side. It isn’t anything you did. Everything I’d done before that is kept, so tell me to continue in a little while.",
  busy: "I stopped partway because the assistant got very busy. Everything I’d done before that is kept, so tell me to continue in a minute.",
  timeout: "I stopped partway because the assistant stopped answering. Everything I’d done before that is kept, so tell me to continue.",
  too_large: "I stopped partway because this chat got too big to read at once. Everything I’d done is kept. Start a new chat from the clock icon to carry on.",
  other: "I stopped partway because the assistant couldn’t answer. Everything I’d done before that is kept, so tell me to continue in a moment.",
};

/** For a turn that stopped partway: what was done before the failure is kept. */
export const partwayText = (kind: AiProblemKind) => PARTWAY[kind];

export const problemText = (kind: AiProblemKind) => TEXT[kind];

type Shape = { status?: unknown; name?: unknown; message?: unknown; error?: unknown; requestID?: unknown; request_id?: unknown; cause?: unknown };

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** The provider's error body, wherever the error carries it: `error.error`, or JSON in the message. */
function body(e: Shape): { type: string; message: string; requestId: string } {
  const outer = (e.error && typeof e.error === "object" ? e.error : null) as { type?: unknown; message?: unknown; error?: unknown; request_id?: unknown } | null;
  const inner = (outer?.error && typeof outer.error === "object" ? outer.error : outer) as { type?: unknown; message?: unknown } | null;
  let type = str(inner?.type);
  let message = str(inner?.message);
  let requestId = str(e.requestID) || str(e.request_id) || str(outer?.request_id);
  if (!type || !requestId) {
    // The SDK's message is "400 {json}"; a copied error may only keep that string.
    const m = str(e.message).match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const j = JSON.parse(m[0]) as { error?: { type?: unknown; message?: unknown }; request_id?: unknown };
        type ||= str(j.error?.type);
        message ||= str(j.error?.message);
        requestId ||= str(j.request_id);
      } catch {
        // not JSON: fall back to the plain message
      }
    }
  }
  return { type, message: message || str(e.message), requestId };
}

function statusOf(e: Shape): number | undefined {
  if (typeof e.status === "number") return e.status;
  const m = str(e.message).match(/^(\d{3})\s/);
  return m ? Number(m[1]) : undefined;
}

/** The SDK's error class names. */
const PROVIDER_ERRORS =
  /^(AnthropicError|APIError|APIConnectionError|APIConnectionTimeoutError|BadRequestError|AuthenticationError|PermissionDeniedError|NotFoundError|ConflictError|UnprocessableEntityError|RateLimitError|InternalServerError)$/;

/** Whether an error came from the AI provider (as opposed to our own code or the database). */
export function isAiProviderError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const s = e as Shape;
  if (PROVIDER_ERRORS.test(str(s.name))) return true;
  const b = body(s);
  // A provider status with the provider's error body, however the error was wrapped.
  return /_error$|^request_too_large$/.test(b.type) || (typeof s.status === "number" && !!b.type) || /anthropic/i.test(str(s.message));
}

/** Masks anything that looks like a key, in case a provider message ever repeats one. */
const redact = (m: string) => m.replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-…");

/** Reads a provider failure. Returns null for errors that didn't come from the provider. */
export function aiProblem(e: unknown): AiProblem | null {
  if (!isAiProviderError(e)) return null;
  const s = e as Shape;
  const name = str(s.name);
  const status = statusOf(s);
  const { type, message, requestId } = body(s);
  const make = (kind: AiProblemKind): AiProblem => ({
    kind,
    text: TEXT[kind],
    retry: kind !== "too_large",
    alertAdmins: kind === "platform_credit" || kind === "platform_setup",
    ...(requestId ? { requestId } : {}),
    provider: {
      ...(status ? { status } : {}),
      ...(type ? { type } : {}),
      ...(message ? { message: redact(message).slice(0, 300) } : {}),
    },
  });
  // Out of credit, or past the spend limit set on our provider account ("reached your specified API usage limits").
  if (type === "billing_error" || /credit balance|purchase credits|plans\s*&\s*billing|billing|usage limits?|spend(ing)? limit/i.test(message)) return make("platform_credit");
  if (status === 401 || status === 403 || type === "authentication_error" || type === "permission_error") return make("platform_setup");
  if (status === 413 || type === "request_too_large" || /prompt is too long|too many images|image.*(too large|exceeds)|request.*too large/i.test(message)) return make("too_large");
  if (status === 429 || status === 529 || type === "rate_limit_error" || type === "overloaded_error") return make("busy");
  if (/Timeout/.test(name) || /timed? ?out/i.test(message)) return make("timeout");
  if (/ConnectionError/.test(name) || status === 502 || status === 503 || status === 504) return make("timeout");
  return make("other");
}

const GENERIC = "Something went wrong. Try again in a moment.";

/**
 * What an owner sees for any failed chat action: a provider problem in plain words; our own
 * short, plain error messages as they are; anything that looks like a raw error (JSON, a status
 * code, a stack) as a generic line.
 */
export function messageForOwner(e: unknown): { text: string; problem: AiProblem | null } {
  const problem = aiProblem(e);
  if (problem) return { text: problem.text, problem };
  const msg = e instanceof Error ? e.message : "";
  if (!msg || msg.length > 300 || /[{}<>]|^\d{3}\s|\bat .+:\d+:\d+|request_id|stack/i.test(msg)) return { text: GENERIC, problem: null };
  return { text: msg, problem: null };
}
