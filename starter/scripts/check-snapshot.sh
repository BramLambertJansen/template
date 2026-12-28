#!/usr/bin/env bash
# Starter overlay of scripts/check-snapshot.sh (scripts/kit/starter-assemble.mjs): without docker the files come from the CI
# log through scripts/kit/schema-from-ci.mjs. Derived by scripts/kit/starter-overlays.mjs.
# pnpm check:snapshot (gate:slow): the generated files equal what the migrations produce.
# Runs the same generation as `pnpm db:generate` in the runner, but writes nothing into the repo: only compares.
# Difference = a migration without an updated snapshot, or a manual change in a generated file.
# With an added migration that is older than an existing one, a second build in order of arrival follows (at the bottom).
set -euo pipefail
cd "$(dirname "$0")/.."

# What to do when a migration of a release is the cause: the last part of the messages of a failing build.
kit_case="if this PR brings a migration of the kit, also when the one that fails is your own and already on main, the update waits for the kit: leave the PR open and report it as a kit lesson. Nobody edits a migration of the kit or gives it a new timestamp"

rm -rf .runner-output/gen
if ! scripts/runner.sh gen "$@" || [[ ! -s .runner-output/gen/schema.snapshot.sql ]]; then
  if [[ -s .runner-output/gen/schema-error.txt ]]; then
    echo "✗ check:snapshot: every migration applied, but the schema files could not be generated, so nothing is compared." >&2
    # Actions accepts legacy ##[ commands anywhere in a line, even with a prefix.
    awk '{ sub(/\r$/, ""); gsub(/\r/, "\n  | "); gsub(/##[[]/, "# #["); print "  | " $0 }' .runner-output/gen/schema-error.txt >&2 || true
    echo "Fix the cause above and commit the fix." >&2
    exit 1
  fi
  # The runner also fails without a migration being the cause (an image that cannot be pulled), so the message says "if".
  echo "✗ check:snapshot: the build in version order fails, so nothing is compared. The first error in the runner output above is the starting point; dbmate does not reach a later migration. If a migration fails that is your own and not on main yet, repair it; $kit_case." >&2
  exit 1
fi
# Not compared: the \restrict key (random per dump) and the two comment lines with the version of Postgres and
# pg_dump. A patch release of the image (17.11 → 17.12) does not change the schema and may not turn CI red.
ONSTABIEL='^\\(un)?restrict |^-- Dumped (from database|by pg_dump) version '
grep -v -E "$ONSTABIEL" .runner-output/gen/schema.snapshot.sql > .runner-output/gen/schema.snapshot.stabiel.sql
grep -v -E "$ONSTABIEL" db/schema.snapshot.sql > .runner-output/gen/schema.snapshot.repo.sql

# Only in CI and only on a difference: every generated file in full in the job log, exactly as `pnpm db:generate`
# writes it (without \restrict, with the version lines), as numbered base64 lines between markers with sha256, after the
# ids of what they are made from. Without docker, `pnpm schema:from-ci` (scripts/kit/schema-from-ci.mjs) takes them from
# there. stop-commands makes sure a line from a file that starts with `::` does not become a workflow command.
print_generated() {
  local token file source_file ids
  grep -v -E '^\\(un)?restrict ' .runner-output/gen/schema.snapshot.sql > .runner-output/gen/schema.snapshot.db-generate.sql
  token="schema-$(sha256sum < .runner-output/gen/schema.snapshot.db-generate.sql | cut -c1-16)"
  echo "::stop-commands::$token"
  # Without these ids the command refuses the log.
  if ids="$(git rev-parse HEAD:db/migrations HEAD:db/ids.json HEAD:db/init HEAD:scripts/db HEAD:scripts/db-introspect.mjs 2>/dev/null)"; then
    echo "schema-from-ci inputs ${ids//$'\n'/ }"
  fi
  for file in db/schema.snapshot.sql src/api/db/schema.ts src/core/api/db/schema.ts; do
    case "$file" in
      db/schema.snapshot.sql) source_file=.runner-output/gen/schema.snapshot.db-generate.sql ;;
      src/api/db/schema.ts) source_file=.runner-output/gen/schema.ts ;;
      *) source_file=.runner-output/gen/core-schema.ts ;;
    esac
    echo ">>> schema-from-ci begin $file sha256=$(sha256sum < "$source_file" | cut -d' ' -f1)"
    # Every line of the file as numbered base64 with a fixed prefix: the Actions log interleaves stdout and stderr of a step
    # per line, so the reader keeps only prefixed lines. Base64 also survives secret masking, `##[`, tabs and trailing spaces.
    base64 < "$source_file" | fold -w 76 | awk -v name="$file" '{ print "schema-from-ci b64 " name " " NR - 1 " " $0 }'
    echo "<<< schema-from-ci end $file"
  done
  echo "::$token::"
}

fail=0
diff -u .runner-output/gen/schema.snapshot.repo.sql .runner-output/gen/schema.snapshot.stabiel.sql || fail=1
diff -u src/api/db/schema.ts .runner-output/gen/schema.ts || fail=1
diff -u src/core/api/db/schema.ts .runner-output/gen/core-schema.ts || fail=1
if [[ "$fail" -ne 0 ]]; then
  if [[ "${GITHUB_ACTIONS:-}" == "true" ]]; then
    print_generated
    # Keep the diagnostic on the same stream so Actions cannot insert it inside a snapshot block.
    exec 2>&1
  fi
  echo "✗ check:snapshot: generated files differ from the migrations → run pnpm db:generate and commit the result, except src/core/api/db/schema.ts: that file is the kit's. When it differs, a migration of this app changed a table of the kit: undo that with a new migration." >&2
  echo "  Without docker: commit and push, open the PR, and when this check is red there run pnpm schema:from-ci. It takes the files from the log." >&2
  exit 1
fi

# Second build: if an added migration is not later than the newest existing one, it runs in
# production after that newer one and on a fresh database before it. The helper script then names all added migrations; only then
# does the runner build the schema once more in order of arrival (gen-volgorde puts them in its temporary input directory, never in
# the worktree, in their version order after the existing ones) and
# that dump must equal the first. Both targets write to .runner-output/gen: the first dump is set aside first.
hernoemingen="$(node scripts/kit/migratie-volgorde.mjs)"
if [[ -n "$hernoemingen" ]]; then
  namen=""
  while read -r van _; do namen="${namen:+$namen, }$van"; done <<<"$hernoemingen"
  herstel="give an older migration of your own, not on main yet, a newer timestamp; $kit_case"
  rm -rf .runner-output/volgorde
  mkdir -p .runner-output/volgorde
  cp .runner-output/gen/schema.snapshot.stabiel.sql .runner-output/volgorde/versievolgorde.sql
  rm -rf .runner-output/gen
  if ! scripts/runner.sh gen-volgorde "$@" || [[ ! -s .runner-output/gen/schema.snapshot.sql ]]; then
    # dbmate does not reach a later migration: it stops at the failing migration, also in production.
    echo "✗ check:snapshot: the build in order of arrival fails (first the existing migrations, then $namen) → in production, where the existing migrations are already applied, one of these migrations fails. The first error in the runner output above is the starting point; dbmate does not reach a later migration. If the failing migration is your own and not on main yet, give it a newer timestamp; $kit_case." >&2
    exit 1
  fi
  grep -v -E "$ONSTABIEL" .runner-output/gen/schema.snapshot.sql > .runner-output/volgorde/binnenkomst.sql
  if ! diff -u .runner-output/volgorde/versievolgorde.sql .runner-output/volgorde/binnenkomst.sql; then
    echo "✗ check:snapshot: in order of arrival (first the existing migrations, then $namen) the schema differs from the one in version order → one of these migrations and an existing, newer migration touch the same object; $herstel." >&2
    exit 1
  fi
  echo "✓ check:snapshot: db/schema.snapshot.sql, src/api/db/schema.ts and src/core/api/db/schema.ts equal the migrations, also in order of arrival ($namen)"
  exit 0
fi
echo "✓ check:snapshot: db/schema.snapshot.sql, src/api/db/schema.ts and src/core/api/db/schema.ts equal the migrations"
