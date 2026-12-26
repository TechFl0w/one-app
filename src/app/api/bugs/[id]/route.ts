import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { isBugFixerRequest } from "@/lib/cronAuth";
import { log } from "@/lib/log";
import { updateFromFixer } from "@/server/bugReports";

/** Claude Code's bug fixer records what a report is (triage) and how its fix went (PR link). */
export async function PATCH(request: NextRequest, { params }: RouteContext<"/api/bugs/[id]">) {
  if (!isBugFixerRequest(request.headers.get("authorization"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  try {
    await updateFromFixer(id, await request.json());
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, { status: 400 });
    const message = e instanceof Error ? e.message : "failed";
    if (message === "not found" || message === "invalid id") return NextResponse.json({ error: message }, { status: 404 });
    log.error("bugs.update.failed", { id }, e);
    return NextResponse.json({ error: "couldn't save that" }, { status: 500 });
  }
}
