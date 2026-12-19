# Tailor Waves on Zapier

The Zapier app for Tailor Waves. It talks to the Zapier API in the main app
(`src/app/api/zapier`, logic in `src/integrations/zapier.ts`), with a key the owner makes under
**Settings › Integrations › Zapier**.

## What it does

Triggers (Zapier checks every few minutes):
- **New Enquiry**: website forms, quote requests and contact messages.
- **New Booking**: online or made in Tailor Waves.
- **Record Reaches a Status**: pick a table, a status field and a status (quote Accepted, invoice Paid, job Done).
- **New Record** / **Updated Record**: any table.

Actions:
- **Create Record**, **Update Record** (empty fields stay as they are; prices aren't changed from Zapier).
- **Find Record** by any field (a client by email).

Private fields (marked sensitive in Tailor Waves) never go to Zapier, either way. Writes show in the
activity log as "A connected app" and start the business's automations like any other change.

## Publishing it (Daan)

These steps are yours: they make a Zapier developer account and accept Zapier's terms.

1. Make a developer account at https://developer.zapier.com (your own Zapier login works).
2. On your computer: `npm install -g zapier-platform-cli`, then `zapier login`.
3. In this folder: `npm install`, then `zapier register "Tailor Waves"` (once; it writes `.zapierapprc`,
   which is fine to commit), then `zapier push`.
4. Try it: in the developer platform, open the app and copy the invite link (Manage Team › Invite).
   Open it in your Zapier account, make a Zap with a Tailor Waves trigger, and connect with a key
   from Settings › Integrations › Zapier. For staging, also fill in the staging address.
5. Put the invite link in Vercel as `ZAPIER_INVITE_URL` (Production, and Preview for staging) so the
   Zapier page in Tailor Waves links to it. Until the app is public, people need that link.
6. To list it publicly: in the developer platform, fill in the app's logo (the T icon), category,
   description and support email, have a few live Zaps running, then press **Publish** and follow
   Zapier's review checklist. Zapier reviews it; no fee.

Each change after that: bump `version` in `package.json` and `zapier push`, then
`zapier promote <version>` when it's tested.

## Trying it without Zapier

`npm install` here, then with a key from a staging business:

    TW_KEY=one_… TW_SERVER=https://<staging address> npm run smoke

It runs the connection test, the dropdowns and every trigger through Zapier's own runtime, and
creates, finds and updates one test enquiry (set `TW_WRITE=no` to skip the writes).
