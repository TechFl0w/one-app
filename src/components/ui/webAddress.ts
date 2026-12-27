/** A cell value that is one web address (nothing else) → its link and a short label; anything else → null. */
export function webAddress(value: unknown): { href: string; label: string } | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^https?:\/\/[^\s<>"]+$/i.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const bare = (url.host.replace(/^www\./, "") + url.pathname.replace(/\/$/, "") + url.search).replace(/\?$/, "");
  return { href: url.href, label: bare.length > 48 ? `${bare.slice(0, 47)}…` : bare };
}
