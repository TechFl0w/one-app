import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { eventRows, verifySignature, verifySubscription } from "@/integrations/metaWebhook";
import { applyStoryInsights } from "@/server/instagram";

/**
 * Meta webhooks for Instagram, Messenger and Facebook Pages (Tailor Waves Meta app).
 * Meta app › use case › Configure webhooks: callback URL <app>/api/webhooks/meta, verify token =
 * META_WEBHOOK_VERIFY_TOKEN. Events are signed with the app secret (META_APP_SECRET).
 */

/** Meta's "Verify and save": echo hub.challenge when the verify token matches. */
export async function GET(request: NextRequest) {
  const challenge = verifySubscription(request.nextUrl.searchParams, process.env.META_WEBHOOK_VERIFY_TOKEN);
  if (challenge === null) return new NextResponse("Forbidden", { status: 403 });
  return new NextResponse(challenge, { headers: { "content-type": "text/plain" } });
}

export async function POST(request: NextRequest) {
  // Meta signs with the app secret; Instagram's own webhooks can be signed with the Instagram app
  // secret (Instagram use case › API setup), so either is accepted when both are set.
  const secrets = [process.env.META_APP_SECRET, process.env.META_INSTAGRAM_APP_SECRET].map((x) => x?.trim()).filter((x): x is string => !!x);
  if (!secrets.length) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const raw = await request.text();
  const signature = request.headers.get("x-hub-signature-256");
  if (!secrets.some((secret) => verifySignature(raw, signature, secret))) {
    console.warn("meta webhook: signature didn't match META_APP_SECRET or META_INSTAGRAM_APP_SECRET");
    return NextResponse.json({ error: "invalid signature" }, { status: 403 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "bad body" }, { status: 400 });
  }
  const rows = eventRows(body);
  if (rows.length) {
    const { error } = await createAdminClient("public").from("meta_webhook_events").insert(rows);
    if (error) {
      console.error("meta webhook store failed", error);
      // 500 makes Meta retry.
      return NextResponse.json({ error: "failed" }, { status: 500 });
    }
    // A story's final numbers (Meta keeps story stats for 24 hours only).
    const stories = rows.filter((r) => r.object === "instagram" && r.fields.includes("story_insights"));
    if (stories.length) await applyStoryInsights(createAdminClient("public"), stories).catch((e) => console.error("story insights failed", e));
  }
  return NextResponse.json({ ok: true, stored: rows.length });
}
