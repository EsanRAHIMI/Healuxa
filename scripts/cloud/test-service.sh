#!/usr/bin/env bash
# Run one CI job's Python test step locally, with exactly the env and commands CI uses.
# The job definition is read from .github/workflows/ci.yml, so this never drifts from CI.
#
#   scripts/cloud/test-service.sh provider-service      # any job id in ci.yml that runs pytest or migrations
#   scripts/cloud/test-service.sh --list
#
# Needs scripts/cloud/setup.sh first (databases, Redis, NATS and .venv-stack).
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
job="${1:?usage: test-service.sh <ci job id> | --list}"
[ -f "$root/.cloud/env.sh" ] && source "$root/.cloud/env.sh"
export PATH="$root/.venv-stack/bin:$PATH"

plan="$(cd "$root" && node --input-type=module - "$job" <<'NODE'
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
const ci = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
const job = process.argv[2];
const runsPytest = (j) => (j.steps ?? []).some((s) => /pytest|alembic upgrade/.test(s.run ?? ''));
if (job === '--list') {
  console.log(Object.keys(ci.jobs).filter((k) => runsPytest(ci.jobs[k])).join('\n'));
  process.exit(0);
}
const j = ci.jobs[job];
if (!j) { console.error(`no job "${job}" in ci.yml`); process.exit(2); }
const step = (j.steps ?? []).find((s) => /pytest|alembic upgrade/.test(s.run ?? ''));
if (!step) { console.error(`job "${job}" has no test or migration step`); process.exit(2); }
const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;
const lines = [];
for (const [k, v] of Object.entries({ ...(j.env ?? {}), ...(step.env ?? {}) })) {
  if (String(v).includes('${{')) continue; // runner-only expressions
  lines.push(`export ${k}=${q(String(v).replace(/localhost/g, '127.0.0.1'))}`);
}
lines.push(`cd ${q(step['working-directory'] ?? '.')}`);
// pip installs are already done by setup.sh; never install from inside the test step.
lines.push(...step.run.split('\n').filter((l) => !/^\s*pip install/.test(l)));
console.log(lines.join('\n'));
NODE
)"
[ "$job" = --list ] && { echo "$plan"; exit 0; }
echo "[test-service] running CI step for $job" >&2
(cd "$root" && bash -euo pipefail -c "$plan")
