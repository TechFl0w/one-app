#!/usr/bin/env bash
# Runs the end-to-end suite (e2e/*.cjs, on /demo) against a production build of the app, with
# the fake Messages API standing in for Claude. Expects `npm run build` to have run.
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${PORT:-3123}"
node e2e/fake-anthropic.cjs 4010 >/tmp/fake-anthropic.log 2>&1 &
FAKE=$!
ANTHROPIC_BASE_URL=http://localhost:4010 ANTHROPIC_API_KEY=test npx next start -p "$PORT" >/tmp/next-e2e.log 2>&1 &
APP=$!
trap 'kill $FAKE $APP 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do curl -sf "http://localhost:$PORT/demo" >/dev/null && break; sleep 1; done
export BASE_URL="http://localhost:$PORT"
npm run e2e
