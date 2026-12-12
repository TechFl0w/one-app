# Control center and learning from users

`/control` is for Tailor Waves' own team (signed-in users whose email is in `PLATFORM_ADMIN_EMAILS`;
everyone else gets a 404).

- **Overview** (`/control`, the home; 7 / 30 / 90 days, compared with the period before):
  businesses (new, using the assistant, by kind), plans (paying, trial, past due), AI spend per day
  (owner assistant vs replies to customers), turns and cost per turn, cache share, spend by model,
  the top 10 AI users with what's left of this month's allowance, AI credit bought (and what owners
  paid, at `ONE_AI_CREDIT_MARKUP`) vs given by the team, who is out of credit or under 20%, and a
  "Needs attention" list (open requests, out of credit, failed payments, data-check findings).
  AI use is summed in the database (`control_ai_daily`, `control_ai_monthly`, service role only);
  the numbers are built in `engine/controlOverview.ts` (tested). Spend is our estimate from token
  counts (`ai_usage.cost_usd`), not Anthropic's invoice.
- **Apps** (`/control/apps`): every business, its size (pages, tables, custom screens, automations, records) and how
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

Over time, patterns that keep coming up should also be built into the template code itself.

## Requests (what owners wanted that the app couldn't do)

- Whenever the assistant has to say no or only half-do something because of a platform limit (an
  integration it can't connect — OAuth sign-in, key in the URL, no API — a missing block, field type,
  trigger or kit function, a time/size limit), it calls `report_missing_feature` and tells the owner
  it's passed on. Same tool over MCP (channel `mcp`). Stored in `feature_requests` (owners/admins
  add for their own business; only the platform sets the status), one per business and topic per 90
  days. Topics are short and generic ("Instagram", "Recurring invoices") so businesses group; no
  personal details in the text.
- **Owners never file requests.** Besides the tool, a check runs after every turn whose reply says
  something isn't possible (English/Dutch pattern, `agent/missingFeature.ts`) and where the assistant
  didn't report it: one small forced-tool call decides whether it was a platform limit (not a
  question, missing data or permission) and records it with `source = 'detected'`; the reply then
  ends with "I've passed this on… I'll let you know here when it's possible."
- **Requests** (`/control/requests`) groups them by topic, ranked by how many businesses asked, plus
  "I want this" votes from Settings › Integrations (`integration_requests`). Open a row for each
  owner's wording and what blocked it; set the status (New / Planned / Built / Not doing).
- **Telling owners when it's built.** Choosing **Built** asks for a short message to owners. Every
  business that asked gets a notice ("Now possible: … ", linking to `?assistant=1`, which opens a
  fresh chat), and for 60 days its assistant gets the news with the owner's next message and opens
  its reply with it, once (`told_at`).
