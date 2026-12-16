# Sign-in (Clerk)

Clerk handles accounts: sign-up, sign-in (Google, Apple, email code, password, passkeys — whatever is
switched on in the Clerk dashboard), account management, and the OAuth login AI apps use for the
MCP server. Supabase stays the database: it accepts Clerk's session tokens as a **third-party auth
provider**, so row-level security works as before. The JWT's `sub` (a Clerk id like `user_2abc…`)
is the user id everywhere; `public.current_user_id()` reads it (never `auth.uid()`, which expects a uuid).

## Flow
- `/start`: anyone answers the setup questions. The last step opens Clerk's sign-up over the page
  (answers wait in localStorage), then Clerk returns to `/start?resume=1`, which builds the app with
  the same answers and lands on `/b/<id>/welcome`. Signed-out visits to `/` go to `/start`.
- `/login` and `/sign-up` are Clerk's own components, themed with the Ledger tokens (light and dark).
  `/sign-up` makes just the account and goes to `/` (existing owners get their businesses moved
  over there); new owners sign up from `/start`, which builds their app.
- Settings › General › Your account opens Clerk's account manager; sign out is there too.
- Code reads the person with `getClaims()` / `verifiedEmail()` from `src/lib/auth.ts`;
  `createClient()` (`src/lib/supabase/server.ts`) sends their Clerk token to Supabase.

## Accounts made before Clerk
They were Supabase Auth users (uuid ids). Their rows keep the uuid (as text) until they sign in with
Clerk using the same, **verified** email: `claimLegacyAccount()` (`src/server/account.ts`) then calls
`claim_legacy_account(old, new)` (service role only) to move memberships, conversations, tokens and
history to the Clerk id. `records.created_by/updated_by` keep the old id (attribution only).

## Setup (once)
1. Clerk dashboard: create the application; choose sign-in methods (recommended: Google, Apple,
   email code). Paths: sign-in `/login`, sign-up `/sign-up`.
2. Clerk → Integrations → **Supabase**: activate. It adds `role: "authenticated"` to session tokens
   and shows the Clerk domain to copy.
3. Supabase → Authentication → Sign In / Providers → **Third-party auth** → add Clerk with that domain.
4. Apply `supabase/migrations/20261211000000_clerk_auth.sql`.
5. Vercel env (production and preview): `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`.
6. AI apps, in **each** Clerk instance (development for staging and previews, production for live): Configure → **OAuth applications** → turn on **client ID metadata documents** (how ChatGPT and Claude register themselves; dynamic client registration is Clerk's older, deprecated way). Then run **Test the connection** on Connect AI apps on that copy. Sign-in details for Muse are made per instance, so details made on staging never work on live.
   The MCP server's discovery document names Clerk as the
   authorization server (`/.well-known/oauth-protected-resource/api/mcp/<business>`), and
   `src/server/mcpHttp.ts` verifies Clerk OAuth access tokens. Personal access tokens are unchanged.
7. Supabase Auth's own OAuth server (used before) can be switched off.
