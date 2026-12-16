import { NextResponse } from "next/server";
import { checkClientDocument } from "@/server/mcpCheck";

/** The connection check's client ID metadata document: the sign-in service reads it to know the check. */
export function GET(req: Request) {
  return NextResponse.json(checkClientDocument(new URL(req.url).origin), {
    headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" },
  });
}
