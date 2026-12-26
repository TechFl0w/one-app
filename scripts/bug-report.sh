#!/usr/bin/env bash
# Records Claude Code's triage or fix on a bug fix request: ./scripts/bug-report.sh <id> '<json>'
# JSON keys: status, severity, reason, duplicate_of, fix_status, fix_note, pr_url (see src/server/bugReports.ts).
set -euo pipefail
id="${1:?report id}"
body="${2:?json}"
[[ "$id" =~ ^[0-9a-f-]{36}$ ]] || { echo "bad id" >&2; exit 1; }
echo "$body" | jq -e 'type == "object"' >/dev/null
curl -fsS --max-time 30 -X PATCH -H "Authorization: Bearer ${BUG_FIXER_SECRET:?}" -H "Content-Type: application/json" --data-binary "$body" "${BUG_API:?}/api/bugs/$id"
echo
