import "server-only";
import { emailDomains } from "@/email/compose";
import { log } from "@/lib/log";
import type { AiProblem } from "@/agent/aiErrors";
import { platformAdmins } from "./control";
import { resendClient } from "./email";

/**
 * Tells Tailor Waves' own admins (PLATFORM_ADMIN_EMAILS) when the AI stops working because of
 * something on our side: our provider account is out of credit, or its key was refused. Shops see
 * a calm "paused on our side" message; the people who can fix it get an email.
 *
 * At most one email per problem per hour: once per server instance in memory, and across instances
 * by Resend's idempotency key (kept for 24 hours), so a busy hour sends one email, not hundreds.
 */

export interface AlertMail {
  from: string;
  to: string[];
  subject: string;
  text: string;
  key: string;
}

const hour = (now: Date) => now.toISOString().slice(0, 13);

/** "401 authentication_error: invalid x-api-key", from what the provider answered. */
function providerLine(problem: AiProblem): string {
  const p = problem.provider;
  if (!p) return "";
  const head = [p.status, p.type].filter(Boolean).join(" ");
  return [head, p.message].filter(Boolean).join(": ");
}

/** The email for one platform problem (pure, for tests). Null when it isn't ours to fix. */
export function platformAlertMail(problem: AiProblem, opts: { admins: string[]; sendDomain: string; appUrl?: string; where?: string; now?: Date }): AlertMail | null {
  if (!problem.alertAdmins || !opts.admins.length) return null;
  const now = opts.now ?? new Date();
  const credit = problem.kind === "platform_credit";
  // The assistant answered without web search because the provider refused it (not the whole key).
  if (opts.where?.endsWith("web search")) {
    const text = [
      "The AI provider refused web search (or reading web pages) for our account, so the shop assistant answered without searching. Owners asking for parts, suppliers or links get answers from memory, with no links.",
      "",
      "To fix it: in the Claude Console, turn on web search and web fetch for the organization or workspace that ANTHROPIC_API_KEY belongs to (the provider's answer below says what it refused). Nothing needs redeploying.",
      "",
      `First seen: ${now.toISOString()} (${opts.where})`,
      ...(problem.requestId ? [`Provider request id: ${problem.requestId}`] : []),
      ...(providerLine(problem) ? [`Provider's answer: ${providerLine(problem)}`] : []),
      "",
      "You'll get at most one of these an hour while it lasts.",
    ].join("\n");
    return { from: `"Tailor Waves" <hello@${opts.sendDomain}>`, to: opts.admins, subject: "Tailor Waves: the AI provider refused web search", text, key: `platform-ai-web-search-${hour(now)}` };
  }
  const subject = credit ? "Tailor Waves: the AI provider account is out of credit" : "Tailor Waves: the AI provider refused our key";
  const fix = credit
    ? "Top up the credit, or raise the spend limit, on the Anthropic account that ANTHROPIC_API_KEY belongs to (the provider's answer below says which). The assistant works again as soon as the credit is there; nothing needs redeploying."
    : "Check ANTHROPIC_API_KEY in Vercel: the key may have been revoked, or the account may be suspended. Redeploy after changing it.";
  const text = [
    credit ? "The AI provider turned down a request because our account is out of credit or past its spend limit." : "The AI provider turned down a request because it didn't accept our key.",
    "",
    "Until it's fixed, shop owners see that the assistant is paused on our side, their message is kept to send again, and none of their AI credit is used. Customer messages on WhatsApp and text go to the shop's Inbox.",
    "",
    `To fix it: ${fix}`,
    "",
    `First seen: ${now.toISOString()}${opts.where ? ` (${opts.where})` : ""}`,
    ...(problem.requestId ? [`Provider request id: ${problem.requestId}`] : []),
    ...(providerLine(problem) ? [`Provider's answer: ${providerLine(problem)}`] : []),
    ...(opts.appUrl ? ["", `Control center: ${opts.appUrl}/control`] : []),
    "",
    "You'll get at most one of these an hour while it lasts.",
  ].join("\n");
  return { from: `"Tailor Waves" <hello@${opts.sendDomain}>`, to: opts.admins, subject, text, key: `platform-ai-${problem.kind}-${hour(now)}` };
}

const sent = new Map<string, number>();

/** Emails the platform admins about a problem on our side. Never throws; skipped when not ours. */
export async function alertPlatformAdmins(problem: AiProblem | null, where?: string): Promise<void> {
  if (!problem?.alertAdmins) return;
  log.error("platform.ai_unavailable", { kind: problem.kind, requestId: problem.requestId ?? null, status: problem.provider?.status ?? null, type: problem.provider?.type ?? null, message: problem.provider?.message ?? null, where: where ?? null });
  try {
    const mail = platformAlertMail(problem, { admins: platformAdmins(), sendDomain: emailDomains().send, appUrl: (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "") || undefined, where });
    const resend = resendClient();
    if (!mail || !resend || sent.has(mail.key)) return;
    sent.set(mail.key, Date.now());
    const { error } = await resend.emails.send({ from: mail.from, to: mail.to, subject: mail.subject, text: mail.text }, { idempotencyKey: mail.key });
    if (error) throw new Error(error.message);
  } catch (e) {
    log.error("platform.alert_not_sent", { kind: problem.kind }, e);
  }
}

export const testing = { sent };
