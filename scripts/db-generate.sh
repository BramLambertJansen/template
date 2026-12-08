#!/usr/bin/env bash
# pnpm db:generate: fresh test database with all migrations, then in the runner the schema snapshot (pg_dump from the pinned
# image, ADR 0042) and the Drizzle schema (scripts/db-introspect.mjs). Then this script puts them in place.
# Both files are generated: never edit them by hand (framework §6).
set -euo pipefail
cd "$(dirname "$0")/.."

# Cloud route without docker (lessons #1079 and #1047): the files from the job log of the red check:snapshot of the PR.
# --from-pr is the English synonym (spec english-conversion-expand, D22; test/scripts/expand-cli.test.ts keeps the pair
# equal to bilingual.mjs).
case "${1:-}" in
  --van-pr|--from-pr)
    shift
    exec node scripts/kit/snapshot-van-ci.mjs "$@"
    ;;
esac
if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "✗ db:generate: docker is hier niet bereikbaar (de runner heeft het nodig). In een cloudsessie: commit en push de" \
    "migratie, wacht op de rode gate:slow (check:snapshot) en draai dan pnpm db:generate --van-pr <nr>" \
    "(docs/operations/agent-doorloop.md, \"Migratie in de cloud\")." >&2
  exit 1
fi

rm -rf .runner-output/gen
scripts/runner.sh gen "$@"
# pg_dump ≥ 17.6 puts a random \restrict key in the dump; without those lines the snapshot is stable.
grep -v -E '^\\(un)?restrict ' .runner-output/gen/schema.snapshot.sql > db/schema.snapshot.sql
mkdir -p src/api/db
cp .runner-output/gen/schema.ts src/api/db/schema.ts
echo "✓ db/schema.snapshot.sql en src/api/db/schema.ts bijgewerkt; commit ze met de migratie."
