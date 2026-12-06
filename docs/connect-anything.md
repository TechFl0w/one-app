# Connect anything, learn from everyone, share setups

The owner says what they want ("integrate QuickBooks", "pull my DJI flights in", "connect my New Holland
tractor") and One App builds it. Every connection a business builds makes the next one easier for
everyone else, and good setups can be shared like skills.

Builds on what exists: server functions in a sandbox with saved API keys (`docs/generated-code.md`),
connection health (`docs/integrations.md`) and learning from owners' changes (`docs/control-center.md`).

## 1. "Connect X" in chat

One flow, whatever X is. The owner agent:

1. **Finds out what X offers**: a built-in connector (Stripe, Mailchimp, Google Calendar…), a proven
   recipe from the library (§3), or nothing yet. For "nothing yet" it reads X's public API docs
   (web fetch tool, owner agent only) and says plainly what is possible, e.g. "New Holland machines report
   through the MyPLM Connect / FieldOps cloud, not the tractor itself; I can pull engine hours, location
   and fuel every hour."
2. **Asks what the owner wants from it**, as a short checklist: which data comes in, what goes out, how
   often. Defaults come from the recipe or from what owners of this business type usually pick.
3. **Builds it as one change set**: a `connector` entry (below), the server functions, any new tables or
   fields for the incoming data (e.g. Machines, Engine hours), the sync automations and a block on a
   relevant page. Preview → Keep/Undo as always.
4. **Gets access, in the chat**: a "Sign in to QuickBooks" button (OAuth) or a secure key form
   (name/host/header fixed by the connector; the value never reaches the model or the chat history).
   No sending owners to Settings › API keys.
5. **Tests it** (`test_function`, owner confirms), shows the first records it fetched, and turns the
   schedule on. The connection appears in Settings › Integrations with its health.

What X has decides the shape, never the chat text:

| X offers | We build |
| --- | --- |
| REST/GraphQL API + API key | functions + secret (exists today) |
| OAuth API | functions + token from the OAuth broker (§2) |
| Webhooks | a `webhook: true` function + the URL to paste into X |
| Only exports (CSV, Excel, shapefile) | an import mapping + "forward the export to your inbox address" |
| Nothing (a machine with no cloud) | say so; offer manual entry or a forms-based log. Never pretend. |

### Connector in the blueprint (built)

`blueprint.connectors[]` (`Connector` in `src/schema/blueprint.ts`), next to the built-in `connections[]`:

```jsonc
{ "id": "con_flighthub", "label": "DJI FlightHub", "app": "dji_flighthub",
  "docs": "https://developer.dji.com/…",           // what the assistant read
  "auth": { "kind": "api_key", "secret": "DJI", "host": "api.dji.com", "header": "X-Api-Key",
            "prefix": "", "howTo": "FlightHub 2 › Settings › Organization › API key." },  // or webhook / none
  "functions": ["fn_dji_flights"], "tables": ["tbl_flights"],
  "does": ["New flights come in every hour"] }
```

- Ops `putConnector` / `removeConnector` (safe, undoable). Its functions must exist, and a function a
  connector uses can't be removed.
- Owner tool `connect_app` registers it first; `write_function` with `connector` links the code in the
  same change set. When the key isn't saved, the reply carries `keyRequest` and the chat shows a key
  form. `saveConnectorKey` takes name, host and header from the blueprint (not the browser) and stores
  the value in Vault; the model never sees it. The chat then tells the assistant to carry on and test.
- The owner agent has Anthropic's web search and web fetch, to read the app's API docs.
- Kit `records.upsert(table, { field, value }, data)` updates by the app's own id or creates, so syncs
  never duplicate. The app's id is an ordinary field.
- Settings › Integrations shows each connected app: missing key, unfinished, last sync failed, or
  working (`src/integrations/connectors.ts`).
- Not yet: OAuth-only apps (§2), recipes (§3), packs (§4), daily alerts for a broken connected app.

## 2. Access without owner set-up

- **OAuth broker** (`src/integrations/oauth/`): one place that runs the sign-in, stores tokens in Vault per
  business, refreshes them, and lets the sandbox firewall add the token for that connector's hosts only
  (same trick as `secret()` today: code never sees it).
- Popular apps (QuickBooks, Xero, Shopify, Square, Google, Microsoft) use our own registered OAuth apps.
  The long tail goes through an integration service (Nango / Composio) behind the same broker.
- Apps that need the owner's own developer account (some machinery and drone platforms) get a guided
  step list written by the AI, plus the key form.

## 3. Recipes: One App learns from best practice

A **recipe** is a connector with everything business-specific removed: source, hosts, auth shape, the
mapping to standard concepts (client, invoice, payment, job, machine…), sync schedule, and the test that
proved it works. Never records, secrets or the business's names.

- Every connector a business keeps becomes a candidate recipe automatically (extends
  `engine/learning.ts`). Its health over time counts: runs that succeed, owners who keep it, errors fixed.
- In the control center the team **promotes** a candidate to the library (reviewed code, hosts checked),
  merges duplicates, or marks a newer version that fixes an error everyone hit.
- The agent prefers a library recipe over writing new code, and adapts its mapping to this business's
  tables. When X changes its API and recipe runs start failing across businesses, one fixed version is
  offered to all of them (as a change set each owner keeps or undoes).
- The same loop covers more than connectors: pages, dashboards and automations that many owners of a
  type build or keep are already surfaced by Learning; promoted ones become recipes too.

## 4. Packs: share setups like skills

A **pack** is a slice of a blueprint someone can install: tables/fields, pages and dashboards, custom
components, automations, connectors. "The best job-costing dashboard for landscapers", "Farm machinery
tracker with New Holland sync".

- **Make**: "Share my machinery dashboard" → the agent collects what it depends on and drops records,
  secrets, people and private fields. The owner sees exactly what is in it.
- **Install**: a change set with preview. Ids are re-made; the agent maps the pack's tables to ones the
  business already has (by meaning: their "Customers" = the pack's "Clients") instead of duplicating.
  Code is re-compiled on our server; functions still need the owner's confirmation and show their hosts.
- **Where they come from**: the One App library (promoted recipes and templates), packs an owner shares
  by link, and later a public gallery ranked by real use (installed and kept, health, business type) —
  not by stars alone. Public packs are reviewed before they are listed.
- Updates: the installer is told when the pack has a newer version and can take it or keep theirs.

## Safety (unchanged rules, applied here)

- Connector and pack code is generated code: sandboxed, no platform secrets, hosts allow-listed.
- Adding a connector, saving functions, test runs, and installing a pack with code are risky changes.
- Customer agents never get connector-building tools.
- A recipe or pack never contains another business's data. Checked by code at export, not by the prompt.
