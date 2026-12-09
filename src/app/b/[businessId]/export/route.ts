import { requireRole } from "@/server/access";
import { getCurrentBlueprint } from "@/server/blueprints";
import { tenantDb } from "@/lib/supabase/tenant";
import { allow, LIMITS } from "@/server/rateLimit";
import { exportZipStream } from "@/server/exportBusiness";
import { slug } from "@/engine/exportData";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/** Everything the business has, as a zip (Settings › General › Your data). Owners and admins; works when read-only too. */
export async function GET(_req: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  let bp;
  try {
    const { supabase } = await requireRole(businessId, ["owner", "admin"], "Only owners and admins can export the business.");
    bp = await getCurrentBlueprint(supabase, businessId);
  } catch (e) {
    return new Response(e instanceof Error ? e.message : "Not allowed", { status: 403 });
  }
  const db = tenantDb(businessId);
  if (!(await allow(db, businessId, "export", LIMITS.exportsPerBusiness))) return new Response("Too many exports in the last hour. Please try again later.", { status: 429 });
  const name = `${slug(bp.business.name, "business")}-${new Date().toISOString().slice(0, 10)}.zip`;
  return new Response(exportZipStream(db, businessId, bp), {
    headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}
