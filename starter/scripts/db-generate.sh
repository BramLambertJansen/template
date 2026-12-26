#!/usr/bin/env bash
# Starter overlay of scripts/db-generate.sh (scripts/kit/starter-assemble.mjs): without docker the files come from the CI
# log through scripts/kit/schema-from-ci.mjs. Derived by scripts/kit/starter-overlays.mjs.
# pnpm db:generate: fresh test database with all migrations, then in the runner the schema snapshot (pg_dump from the pinned
# image) and the Drizzle schema (scripts/db-introspect.mjs). Then this script puts them in place.
# All three files are generated: never edit them by hand.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "✗ db:generate: docker is not reachable here (the runner needs it). Start docker and run pnpm db:generate again. Without docker: commit and push the migration, open the PR, wait until check:snapshot is red and run pnpm schema:from-ci." >&2
  exit 1
fi

rm -rf .runner-output/gen
scripts/runner.sh gen "$@"
# pg_dump ≥ 17.6 puts a random \restrict key in the dump; without those lines the snapshot is stable.
grep -v -E '^\\(un)?restrict ' .runner-output/gen/schema.snapshot.sql > db/schema.snapshot.sql
mkdir -p src/api/db src/core/api/db
cp .runner-output/gen/schema.ts src/api/db/schema.ts
cp .runner-output/gen/core-schema.ts src/core/api/db/schema.ts
echo "✓ db/schema.snapshot.sql, src/api/db/schema.ts and src/core/api/db/schema.ts updated; commit the first two with the migration. The third is the kit's: when it changed, a migration of this app changed a table of the kit: undo that with a new migration."
