import "server-only";
import { headers } from "next/headers";

/**
 * The address this request came in on (live, staging or a preview), for links Tailor Waves
 * makes while answering it. Undefined outside a request: callers fall back to the app's address.
 */
export async function requestOrigin(): Promise<string | undefined> {
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    if (!host || !/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return undefined;
    const proto = h.get("x-forwarded-proto") === "http" ? "http" : "https";
    return `${proto}://${host}`;
  } catch {
    return undefined;
  }
}
