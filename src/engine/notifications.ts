/**
 * Where an owner notification leads. Notifications are written by the server (automations,
 * the customer agent, AI credit warnings) with a small `link` object; this turns it into a path.
 */
export type NotificationLink = { conversationId?: unknown; tableId?: unknown; recordId?: unknown; page?: unknown } | null;

const SAFE = /^[A-Za-z0-9_-]{1,80}$/;
const safe = (v: unknown): v is string => typeof v === "string" && SAFE.test(v);

export function notificationHref(basePath: string, link: NotificationLink): string | null {
  if (!link || typeof link !== "object") return null;
  if (safe(link.conversationId)) return `${basePath}/inbox?tab=whatsapp&c=${link.conversationId}`;
  if (safe(link.tableId) && safe(link.recordId)) return `${basePath}/r/${link.tableId}/${link.recordId}`;
  if (link.page === "settings") return `${basePath}/settings`;
  if (link.page === "integrations") return `${basePath}/settings/integrations`;
  if (link.page === "billing") return `${basePath}/settings/billing`;
  if (link.page === "team") return `${basePath}/settings/team`;
  if (link.page === "website") return `${basePath}/website`;
  if (link.page === "enquiries") return `${basePath}/enquiries`;
  return null;
}
