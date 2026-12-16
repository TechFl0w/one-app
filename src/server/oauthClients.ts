import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { isClerkConfigured } from "@/lib/clerkEnv";
import { MAX_OAUTH_CLIENTS, oauthClientLabel, oauthClientName } from "@/mcp/oauthClients";

/** A business's sign-in details for AI apps (Clerk OAuth applications; see src/mcp/oauthClients.ts). */
export interface OAuthClientRow {
  id: string;
  label: string;
  clientId: string;
  callbackUrl: string;
  createdAt: number;
}

export async function listOAuthClients(businessId: string): Promise<OAuthClientRow[]> {
  if (!isClerkConfigured()) return [];
  const { data } = await (await clerkClient()).oauthApplications.list({ nameQuery: businessId, limit: 50 });
  return data.flatMap((a) => {
    const label = oauthClientLabel(a.name, businessId);
    return label === null ? [] : [{ id: a.id, label, clientId: a.clientId, callbackUrl: a.redirectUris[0] ?? "", createdAt: a.createdAt }];
  });
}

/** Makes a confidential client for one app; the secret is returned only now. */
export async function createOAuthClient(businessId: string, label: string, callbackUrl: string) {
  if (!isClerkConfigured()) throw new Error("Sign-in for AI apps isn’t switched on for this server yet.");
  if ((await listOAuthClients(businessId)).length >= MAX_OAUTH_CLIENTS) throw new Error(`You have ${MAX_OAUTH_CLIENTS} sign-in details — remove one first.`);
  const app = await (await clerkClient()).oauthApplications.create({ name: oauthClientName(label, businessId), redirectUris: [callbackUrl], scopes: "profile email", public: false });
  if (!app.clientSecret) throw new Error("Couldn’t make the secret. Try again.");
  return { clientId: app.clientId, clientSecret: app.clientSecret };
}

/** Removes a client, only if it's this business's (the app is cut off at once). */
export async function removeOAuthClient(businessId: string, id: string) {
  const clerk = await clerkClient();
  const app = await clerk.oauthApplications.get(id);
  if (oauthClientLabel(app.name, businessId) === null) throw new Error("Not found");
  await clerk.oauthApplications.delete(id);
}

/** Removes this business's sign-in details with one label (the connection check's leftovers). */
export async function removeOAuthClientsLabelled(businessId: string, label: string) {
  for (const c of await listOAuthClients(businessId)) if (c.label === label) await removeOAuthClient(businessId, c.id).catch(() => undefined);
}
