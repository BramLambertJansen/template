#!/usr/bin/env bash
# pnpm db:generate: verse test-database met alle migraties, dan in de runner het schema-snapshot (pg_dump uit het gepinde
# image, ADR 0042) en het Drizzle-schema (scripts/db-introspect.mjs). Daarna zet dit script ze op hun plek.
# Beide bestanden zijn gegenereerd: nooit met de hand bewerken (framework §6).
set -euo pipefail
cd "$(dirname "$0")/.."

# Cloudroute zonder docker (leerpunten #1079 en #1047): de bestanden uit de joblog van de rode check:snapshot van de PR.
# --from-pr is het Engelse synoniem (spec english-conversion-expand, D22; test/scripts/expand-cli.test.ts houdt het paar
# gelijk aan bilingual.mjs).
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
# pg_dump ≥ 17.6 zet een willekeurige \restrict-sleutel in de dump; zonder die regels is de snapshot stabiel.
grep -v -E '^\\(un)?restrict ' .runner-output/gen/schema.snapshot.sql > db/schema.snapshot.sql
mkdir -p src/api/db
cp .runner-output/gen/schema.ts src/api/db/schema.ts
echo "✓ db/schema.snapshot.sql en src/api/db/schema.ts bijgewerkt; commit ze met de migratie."
