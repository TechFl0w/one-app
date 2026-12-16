import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";

/**
 * An onboarding plan packed into a short text for a link (the preview of a business that doesn't
 * exist yet): JSON, deflated, base64url. Works in the browser and on the server.
 */
export interface PlanCode {
  /** template id */
  t: string;
  /** business name */
  n: string;
  /** time zone */
  tz: string;
  /** answers (with suggested starting items) */
  a: Record<string, string | string[]>;
  /** pages taken out */
  h: string[];
  /** the model's tailoring, if any (checked again on the server) */
  x?: unknown;
}

const MAX = 16_000;

export function encodePlan(plan: PlanCode): string {
  const bytes = deflateSync(strToU8(JSON.stringify(plan)), { level: 9 });
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodePlan(code: string): PlanCode | null {
  if (typeof code !== "string" || !code || code.length > MAX || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
  try {
    const bin = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const text = strFromU8(inflateSync(bytes));
    if (text.length > 200_000) return null;
    const p = JSON.parse(text) as Partial<PlanCode>;
    if (!p || typeof p.t !== "string" || typeof p.n !== "string") return null;
    const answers: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(p.a && typeof p.a === "object" ? p.a : {}).slice(0, 40)) {
      if (typeof v === "string") answers[k] = v.slice(0, 200);
      else if (Array.isArray(v)) answers[k] = v.filter((x): x is string => typeof x === "string").slice(0, 40).map((x) => x.slice(0, 80));
    }
    return {
      t: p.t.slice(0, 60),
      n: p.n.trim().slice(0, 80) || "Your business",
      tz: typeof p.tz === "string" && p.tz.length < 60 ? p.tz : "UTC",
      a: answers,
      h: Array.isArray(p.h) ? p.h.filter((x): x is string => typeof x === "string").slice(0, 40) : [],
      x: p.x,
    };
  } catch {
    return null;
  }
}
