import { CheckCircle2, AlertTriangle } from "lucide-react";
import { SuperAdminMark } from "@/components/settings/SuperAdminMark";

export interface CheckResult {
  check?: string;
  mode?: string;
  signin?: string;
  tools?: string;
  same?: string;
  step?: string;
  why?: string;
}

const STEP: Record<string, string> = {
  address: "reading the address",
  signin: "signing in",
  token: "getting access after sign-in",
  tools: "using your business",
  plan: "checking your plan",
  start: "starting",
};

/**
 * "Test connection": runs the whole sign-in an AI app does, against this business, and says what
 * happened (src/server/mcpCheck.ts). A plain link, so it works without the page's scripts.
 */
export function ConnectionCheck({ businessId, signinHost, result, superAdmin = false }: { businessId: string; signinHost: string | null; result: CheckResult; superAdmin?: boolean }) {
  const how = result.mode === "details" ? "with sign-in details (like Muse)" : "like ChatGPT and Claude";
  return (
    <section className="card" id="check">
      <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Test the connection{superAdmin && <SuperAdminMark />}</h2>
      <div className="space-y-4 p-5">
        <p className="text-sm text-muted">
          Runs the same sign-in an AI app does, uses your business once, then throws the access away. You’ll sign in{signinHost ? <> at <span className="num">{signinHost}</span></> : null} and allow it.
        </p>
        {result.check === "ok" && (
          <p className="flex gap-2 rounded-md border border-line bg-accent-tint px-3 py-2 text-sm">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <span>
              It works {how}. Sign-in went through <span className="num">{result.signin}</span>{result.same === "1" ? " with your account" : " with a different account than the one on this page"}, and {result.tools} tools answered.
            </span>
          </p>
        )}
        {result.check === "fail" && (
          <p className="flex gap-2 rounded-md border border-line bg-ground px-3 py-2 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <span>It stopped while {STEP[result.step ?? ""] ?? "testing"} ({how}): {result.why}</span>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <a className="btn-primary" href={`/api/mcp-check/start?business=${businessId}&mode=app`}>Test like ChatGPT or Claude</a>
          <a className="btn-ghost" href={`/api/mcp-check/start?business=${businessId}&mode=details`}>Test with sign-in details, like Muse</a>
        </div>
      </div>
    </section>
  );
}
