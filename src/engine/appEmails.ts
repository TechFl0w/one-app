/**
 * Control center: which email addresses are connected to each app (pure parts). Three kinds:
 * - people who sign in to it (owner, admin, staff), from memberships + the sign-in service;
 * - people invited who haven't joined yet;
 * - outside accounts the shop connected (Google Calendar, YouTube, Mailchimp, CNH) and the address
 *   customer email replies go to.
 * Server side: listAppEmails in src/server/control.ts.
 */

export type AppEmailKind = "member" | "invite" | "account";

export interface AppEmail {
  email: string;
  kind: AppEmailKind;
  /** member/invite: owner, admin or staff. account: the service, e.g. "Google Calendar". */
  label: string;
  name?: string | null;
  /** invite: not opened in time. account: the connection has stopped working. */
  stale?: boolean;
}

export interface MemberRow { business_id: string; user_id: string; role: string }
export interface InviteRow { business_id: string; email: string; owner_name: string | null; role: string | null; expires_at: string }
export interface AccountRow { business_id: string; service: string; email: string | null; status?: string | null }
export interface Person { email: string | null; name: string | null }

const ROLE_ORDER: Record<string, number> = { owner: 0, admin: 1, staff: 2 };
const KIND_ORDER: Record<AppEmailKind, number> = { member: 0, invite: 1, account: 2 };

/** Every business's connected emails, members first (owner, admin, staff), then invites, then accounts. */
export function groupAppEmails(
  input: { members: MemberRow[]; invites: InviteRow[]; accounts: AccountRow[]; people: Map<string, Person> },
  now = new Date(),
): Map<string, AppEmail[]> {
  const out = new Map<string, AppEmail[]>();
  const add = (businessId: string, e: AppEmail) => {
    const list = out.get(businessId) ?? [];
    list.push(e);
    out.set(businessId, list);
  };
  for (const m of input.members) {
    const p = input.people.get(m.user_id);
    // Someone whose account is gone from the sign-in service still holds a seat: show it, so it can be cleaned up.
    add(m.business_id, { email: p?.email ?? "(no email on file)", kind: "member", label: m.role, name: p?.name ?? null });
  }
  for (const i of input.invites) {
    const email = i.email.trim().toLowerCase();
    const joined = (out.get(i.business_id) ?? []).some((e) => e.kind === "member" && e.email.toLowerCase() === email);
    if (joined) continue;
    add(i.business_id, { email, kind: "invite", label: i.role ?? "owner", name: i.owner_name, stale: new Date(i.expires_at).getTime() <= now.getTime() });
  }
  for (const a of input.accounts) {
    const email = a.email?.trim();
    if (!email) continue;
    add(a.business_id, { email, kind: "account", label: a.service, stale: a.status === "error" });
  }
  for (const [id, list] of out) {
    list.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (ROLE_ORDER[a.label] ?? 9) - (ROLE_ORDER[b.label] ?? 9) || a.label.localeCompare(b.label) || a.email.localeCompare(b.email));
    out.set(id, list);
  }
  return out;
}

/** The Apps search box: a business name, type or any connected email containing the words. */
export function matchesAppSearch(app: { name: string; type: string; emails: AppEmail[] }, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [app.name, app.type, ...app.emails.map((e) => e.email), ...app.emails.map((e) => e.name ?? "")].some((v) => v.toLowerCase().includes(s));
}
