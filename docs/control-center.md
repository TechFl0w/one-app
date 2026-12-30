# Control center and learning from users

`/control` is for Tailor Waves' own team (signed-in users whose email is in `PLATFORM_ADMIN_EMAILS`;
everyone else gets a 404).

- **Apps**: every business, its size (pages, tables, custom screens, automations, records) and how
  much its owner and the assistant changed it after setup.
- **An app**: its pages as layout sketches, its data model and automations, and every change since
  setup (owner / assistant / undo). **Open with sample data** runs the real app (same pages, blocks
  and custom screens) on made-up records (`engine/sampleRecords.ts`) — a business's own records are
  never loaded. Nothing done in a preview is saved.
- **Learning**: owners' changes (`blueprint_history`) turned into patterns per business type
  (`engine/learning.ts`): fields added or removed, renames, new options, pages, blocks, custom
  screens, automations switched off… ranked by how many businesses of that type made the change.
  Undone and system changes don't count.
  - **Teach the builder** → the assistant (chat and MCP `get_setup`) is told what owners of that
    type usually change, so it suggests it when it fits.
  - **Add to template** (fields) → new businesses of that type start with the field
    (`withLearnings` at onboarding).
  - **Ignore** hides it. Decisions live in `platform_learnings` (server only).
- **AI**: what every business's assistant cost and what it's charged, plus our own AI costs that
  aren't charged: the public demo and template pick, and **Website setup AI** (filling a first
  website from the shop's own records, `server/siteFill.ts`): free setup, capped at $2 of our cost
  per site (`ONE_SETUP_AI_USD_PER_SITE`) and $40 a day for everyone (`ONE_SETUP_AI_USD_PER_DAY`),
  kept in `public_ai_usage` (kind `setup`), shown per site.

Over time, patterns that keep coming up should also be built into the template code itself.

## Super admins

Super admins are the control center's people. Either is enough: a verified email in
`PLATFORM_ADMIN_EMAILS`, or a row in `public.platform_admins` (Clerk user id; server-only table, add
rows in Supabase; the app asks `is_platform_admin()`). Code: `src/server/superAdmin.ts` (`isSuperAdmin`, `requireSuperAdmin`).

What shop owners don't see, and super admins do (marked "Super admin" in the app):
- Settings › API & code (API keys, server code, recent runs), and its server actions.
- The assistant's model picker and the Assistant use details page (owners keep the monthly total and AI credit).
- Settings › AI apps › Test the connection (and `/api/mcp-check/start`).
- "API & webhooks" in Integrations › All apps.
- A Tailor Waves card on Settings › General with links to the control center and API & code.

Owners' settings tabs: General, Appearance, Documents, Online booking, Payments, Billing, Integrations.
Email, WhatsApp & texts and AI apps open from Integrations.


## Setting access

- **Super admins:** Control center › Super admins. Add by email (they need an account with that
  email, verified), remove anyone but yourself. Emails in `PLATFORM_ADMIN_EMAILS` show as "Set on
  the server" and are changed in Vercel.
- **A shop's team:** Settings › Team. Everyone sees who's on the shop; the owner invites people by
  email as Admin or Staff, changes their role or removes them. Team invites are `owner_invites` rows
  with `role` admin or staff and use the same `/invite/<token>` page ("Join the team"). The owner
  can't change themselves or another owner here; ownership moves only by the control center's owner
  invite. Code: `src/server/team.ts`, rules in `src/engine/teamAccess.ts`.
