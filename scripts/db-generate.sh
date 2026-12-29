#!/usr/bin/env bash
# pnpm db:generate: fresh test database with all migrations, then in the runner the schema snapshot (pg_dump from the pinned
# image, ADR 0042) and the Drizzle schema (scripts/db-introspect.mjs). Then this script puts them in place.
# All three files are generated: never edit them by hand (framework §6).
set -euo pipefail
cd "$(dirname "$0")/.."

# Cloud route without docker (lessons #1079 and #1047): the files from the job log of the red check:snapshot of the PR.
# --from-pr is the English synonym (spec english-conversion-expand, D22; test/scripts/expand-cli.test.ts keeps the pair
# equal to bilingual.mjs).
case "${1:-}" in
  --van-pr|--from-pr)
    shift
    exec node scripts/kit/snapshot-from-ci.mjs "$@"
    ;;
esac
if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "✗ db:generate: docker is not reachable here (the runner needs it). In a cloud session: commit and push the" \
    "migration, wait for the red gate:slow (check:snapshot) and then run pnpm pr:snapshot <nr> (or pnpm db:generate --from-pr <nr>)" \
    "(docs/operations/agent-walkthrough.md, \"Migration in the cloud\")." >&2
  exit 1
fi

rm -rf .runner-output/gen
scripts/runner.sh gen "$@"
# pg_dump ≥ 17.6 puts a random \restrict key in the dump; without those lines the snapshot is stable.
grep -v -E '^\\(un)?restrict ' .runner-output/gen/schema.snapshot.sql > db/schema.snapshot.sql
mkdir -p src/api/db src/core/api/db
cp .runner-output/gen/schema.ts src/api/db/schema.ts
cp .runner-output/gen/core-schema.ts src/core/api/db/schema.ts
echo "✓ db/schema.snapshot.sql, src/api/db/schema.ts and src/core/api/db/schema.ts updated; commit them with the migration."
