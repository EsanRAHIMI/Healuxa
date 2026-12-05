#!/usr/bin/env bash
# Claude Code SessionStart hook (.claude/settings.json): make sure the development infrastructure is
# running and ready in every new, resumed, cleared or compacted cloud session.
#
# - Cloud sessions only (CLAUDE_CODE_REMOTE=true); on anyone's own machine it does nothing.
# - Runs scripts/cloud/setup.sh, which restarts PostgreSQL / Redis / NATS / MongoDB when a restored
#   VM lost its processes and reinstalls npm / Python dependencies only when their inputs changed.
# - Exports .cloud/env.sh into later Bash commands through CLAUDE_ENV_FILE.
# - Prints a one-line status for the session; never blocks the session (always exits 0).
set -uo pipefail

[ "${CLAUDE_CODE_REMOTE:-}" = true ] || [ "${HEALUXA_FORCE_SESSION_START:-0}" = 1 ] || exit 0

root="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
mkdir -p "$root/.cloud"
logfile="$root/.cloud/session-start.log"
start=$(date +%s)

if bash "$root/scripts/cloud/setup.sh" >"$logfile" 2>&1; then
  status="ready"
else
  status="NOT READY"
fi

if [ -n "${CLAUDE_ENV_FILE:-}" ] && [ -f "$root/.cloud/env.sh" ]; then
  grep '^export ' "$root/.cloud/env.sh" >> "$CLAUDE_ENV_FILE"
fi

summary="$(grep -E '^\[cloud-ready\]' "$logfile" | sed 's/^\[cloud-ready\] *//' | tr -s ' ' | tr '\n' ';' | sed 's/;$//; s/;/; /g')"
echo "HEALUXA cloud infrastructure $status after $(( $(date +%s) - start ))s: ${summary:-see .cloud/session-start.log}."
if [ "$status" != ready ]; then
  echo "Bootstrap log: .cloud/session-start.log (last lines below). If mongod cannot be installed, the environment's network policy must allow repo.mongodb.org and pgp.mongodb.com (owner action)."
  tail -n 15 "$logfile"
fi
exit 0
