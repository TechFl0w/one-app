import { timingSafeEqual } from "node:crypto";
import { notices, validationCode } from "@/integrations/cnhFieldOps";

/**
 * CNH FieldOps change notices (Azure Event Grid), set up in CNH's Developer Portal with this address
 * and CNH_WEBHOOK_TOKEN as the subscription's token. For now it answers CNH's one-time check and
 * accepts notices; reading the changes (fields, operations, files) comes with the field and jobs sync.
 */
const sameToken = (a: string | null, b: string) => !!a && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function POST(req: Request) {
  const want = process.env.CNH_WEBHOOK_TOKEN;
  if (!want) return new Response("Not set up", { status: 404 });
  const body = await req.json().catch(() => null);
  const code = validationCode(body);
  if (code) return Response.json({ validationResponse: code });
  const list = notices(body);
  if (!list.length || !list.every((n) => sameToken(n.token, want))) return new Response("Unknown sender", { status: 401 });
  console.log("cnh notices", list.map((n) => `${n.eventType}:${n.companyId ?? "-"}`).join(", "));
  return new Response(null, { status: 200 });
}
