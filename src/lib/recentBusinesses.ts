/**
 * The businesses this browser opened last, newest first (ids only), so the business picker can put
 * them at the top. Kept per device in localStorage: nothing about it is stored on the server.
 */
const KEY = "tw-recent-businesses";
const KEEP = 12;

export function recentBusinesses(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function rememberBusiness(id: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify([id, ...recentBusinesses().filter((x) => x !== id)].slice(0, KEEP)));
  } catch {}
}
