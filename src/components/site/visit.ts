/** The ad or post's tags on the visitor's address (?utm_source=instagram&utm_campaign=…), read in the browser. */
export function utmFromLocation(): Record<"utm_source" | "utm_medium" | "utm_campaign", string> {
  const q = typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search);
  return { utm_source: (q.get("utm_source") ?? "").slice(0, 100), utm_medium: (q.get("utm_medium") ?? "").slice(0, 100), utm_campaign: (q.get("utm_campaign") ?? "").slice(0, 100) };
}
