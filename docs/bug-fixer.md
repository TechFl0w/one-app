# Bug fix requests and the bug fixer

Control center › Learning › **Bug fix requests** lists the problems owners ran into:
- owner messages in assistant chats that say something doesn't work (or where the assistant said it couldn't fix it),
- problems the assistant passed on with its `report_problem` tool (in the app and in AI apps over MCP),
- automations and server code that failed (one report per kind of error).

They're collected into `platform_bug_reports` (src/server/bugReports.ts) when the page opens and on every
bug fixer run. Test businesses are left out.

## The bug fixer (Claude Code in GitHub Actions)
`.github/workflows/bug-fixer.yml` runs every 30 minutes. When there's something to sort or fix it starts
Claude Code with the owner's **Claude subscription** (not the Anthropic API), following `.github/bug-fixer.md`:
it sorts each report (bug, feature, template, fixed, duplicate, noise), and for clear bugs opens a tested
PR into `staging`. It never merges and never pushes to `main`. A super admin can press **Fix it** on any
report to queue it for the next run, or **Not a bug** to drop it.

## Setup (once)
1. On a computer with Claude Code signed in to the subscription: `claude setup-token`, copy the token.
2. GitHub › TechFl0w/one-app › Settings › Secrets and variables › Actions › New repository secret:
   - `CLAUDE_CODE_OAUTH_TOKEN`: the token from step 1.
   - `BUG_FIXER_SECRET`: a new random value, e.g. from `openssl rand -hex 32`.
3. Vercel › one-app › Settings › Environment Variables: `BUG_FIXER_SECRET` with the same value, for
   Production (and Preview to try it on staging). Redeploy.
4. GitHub › Settings › Branches: protect `main` (require a pull request), so no bot can push to live.
5. Optional: a repository variable `BUG_FIXER_APP_URL` (e.g. the staging address) to read reports from
   another app than https://app.tailorwaves.com.

GitHub only runs scheduled workflows from `main`, so the fixer starts once this file is on `main`.
