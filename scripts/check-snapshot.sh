#!/usr/bin/env bash
# pnpm check:snapshot (gate:slow, framework §6): the generated files equal what the migrations produce.
# Runs the same generation as `pnpm db:generate` in the runner, but writes nothing into the repo: only compares.
# Difference = a migration without an updated snapshot, or a manual change in a generated file.
# With an added migration that is older than an existing one, a second build in order of arrival follows (at the bottom).
set -euo pipefail
cd "$(dirname "$0")/.."

# What to do when a migration of a release is the cause: the last part of the messages of a failing build.
kit_case="if it comes from a template release, hold the update back (leave the PR open) until that cause has a fix that can be carried out (docs/new-app.md, error table)"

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
UNSTABLE='^\\(un)?restrict |^-- Dumped (from database|by pg_dump) version '
grep -v -E "$UNSTABLE" .runner-output/gen/schema.snapshot.sql > .runner-output/gen/schema.snapshot.stable.sql
grep -v -E "$UNSTABLE" db/schema.snapshot.sql > .runner-output/gen/schema.snapshot.repo.sql

# Lessons #1079 and #1047: only in CI and only on a difference every generated file in full in the job log, exactly as
# `pnpm db:generate` writes it (without \restrict, with the version lines), between markers with sha256. A cloud session without
# docker fetches them (as numbered base64 lines) with `pnpm pr:snapshot <nr>` (scripts/kit/snapshot-from-ci.mjs). stop-commands makes sure a line
# from a file that starts with `::` does not become a workflow command.
print_generated() {
  local token file_path source_file
  grep -v -E '^\\(un)?restrict ' .runner-output/gen/schema.snapshot.sql > .runner-output/gen/schema.snapshot.db-generate.sql
  token="snapshot-$(sha256sum < .runner-output/gen/schema.snapshot.db-generate.sql | cut -c1-16)"
  echo "::stop-commands::$token"
  for file_path in db/schema.snapshot.sql src/api/db/schema.ts src/core/api/db/schema.ts; do
    case "$file_path" in
      db/schema.snapshot.sql) source_file=.runner-output/gen/schema.snapshot.db-generate.sql ;;
      src/api/db/schema.ts) source_file=.runner-output/gen/schema.ts ;;
      *) source_file=.runner-output/gen/core-schema.ts ;;
    esac
    echo ">>> snapshot-from-ci begin $file_path sha256=$(sha256sum < "$source_file" | cut -d' ' -f1)"
    # Every line of the file as numbered base64 with a fixed prefix: the Actions log interleaves stdout and stderr of a step
    # per line (PR #1482: pnpm's `[ELIFECYCLE]` landed inside the file), so the reader keeps only prefixed lines. Base64 also
    # survives secret masking, `##[`, tabs and trailing spaces.
    base64 < "$source_file" | fold -w 76 | awk -v file_path="$file_path" '{ print "snapshot-from-ci b64 " file_path " " NR - 1 " " $0 }'
    echo "<<< snapshot-from-ci end $file_path"
  done
  echo "::$token::"
}

fail=0
diff -u .runner-output/gen/schema.snapshot.repo.sql .runner-output/gen/schema.snapshot.stable.sql || fail=1
diff -u src/api/db/schema.ts .runner-output/gen/schema.ts || fail=1
diff -u src/core/api/db/schema.ts .runner-output/gen/core-schema.ts || fail=1
if [[ "$fail" -ne 0 ]]; then
  if [[ "${GITHUB_ACTIONS:-}" == "true" ]]; then
    print_generated
    # Keep the diagnostic on the same stream so Actions cannot insert it inside a snapshot block (#1395).
    exec 2>&1
  fi
  echo "✗ check:snapshot: generated files differ from the migrations → run pnpm db:generate and commit the result (without docker, in a cloud session: pnpm pr:snapshot <nr>, or pnpm db:generate --from-pr <nr>)." >&2
  exit 1
fi

# Second build (spec template-update, AC-7): if an added migration is not later than the newest existing one, it runs in
# production after that newer one and on a fresh database before it. The helper script then names all added migrations; only then
# does the runner build the schema once more in order of arrival (gen-order puts them in its temporary input directory, never in
# the worktree, in their version order after the existing ones) and
# that dump must equal the first. Both targets write to .runner-output/gen: the first dump is set aside first.
renames="$(node scripts/kit/migration-order.mjs)"
if [[ -n "$renames" ]]; then
  names=""
  while read -r from _; do names="${names:+$names, }$from"; done <<<"$renames"
  repair="record the intended end result in a new migration (docs/new-app.md, \"Een template-update binnenhalen\")"
  rm -rf .runner-output/order
  mkdir -p .runner-output/order
  cp .runner-output/gen/schema.snapshot.stable.sql .runner-output/order/version-order.sql
  rm -rf .runner-output/gen
  if ! scripts/runner.sh gen-order "$@" || [[ ! -s .runner-output/gen/schema.snapshot.sql ]]; then
    # dbmate does not reach a later migration: it stops at the failing migration, also in production (lesson #810).
    echo "✗ check:snapshot: the build in order of arrival fails (first the existing migrations, then $names) → in production, where the existing migrations are already applied, one of these migrations fails. The first error in the runner output above is the starting point; dbmate does not reach a later migration. If the failing migration is your own and not on main yet, give it a newer timestamp; $kit_case." >&2
    exit 1
  fi
  grep -v -E "$UNSTABLE" .runner-output/gen/schema.snapshot.sql > .runner-output/order/arrival.sql
  if ! diff -u .runner-output/order/version-order.sql .runner-output/order/arrival.sql; then
    echo "✗ check:snapshot: in order of arrival (first the existing migrations, then $names) the schema differs from the one in version order → one of these migrations and an existing, newer migration touch the same object; $repair." >&2
    exit 1
  fi
  echo "✓ check:snapshot: db/schema.snapshot.sql, src/api/db/schema.ts and src/core/api/db/schema.ts equal the migrations, also in order of arrival ($names)"
  exit 0
fi
echo "✓ check:snapshot: db/schema.snapshot.sql, src/api/db/schema.ts and src/core/api/db/schema.ts equal the migrations"
