---
status: approved # #732
namespace: template-update
---

# Bringing in a template update: procedure and order of migrations

## Goal

An app brings in a new template version with one complete procedure, and a migration runs in production in the same place as on a fresh database, also when it arrives through a template update.

## Roles and who sees what

No change: no route, permission or screen. It affects whoever updates an app (the owner or an agent) and what `check:migrations` and `check:snapshot` refuse.

## The problem

- **The procedure is incomplete.** `docs/nieuwe-app.md` has the section "Naslag: template-updates naar de app" (branch, merge, push, ruleset), but says nothing about the version, the "Bij een update" notes, migrations, the generated schema or what to do on a red check.
- **Order.** dbmate (2.36.0, here everywhere without `--strict`) applies every migration not yet applied in version order, the timestamp in the name. A migration with an older timestamp than one already applied therefore runs in production after the newer one, and on a fresh database before it. If the two touch the same object, production differs from what the tests see. This behavior of dbmate is an assumption from outside the repo; the fixture of AC-7 proves it. `check:migrations` now checks only the name form and that a version is unique.
- It arises in two ways: a branch with an older migration is merged later than a branch with a newer one, and a template update brings along a template migration that is older than a migration the app has already applied. The second happens often (the template keeps developing, apps merge later) and the app cannot solve it: renaming a template migration is not allowed.

## Design

Two PRs (see OV-2). **PR 1: the rule for own migrations and the procedure.**

- **Own migrations: always later.** `check:migrations` refuses a migration that was added in this branch and whose version is not later than that of every migration at the point where the branch forked from `origin/main`. The fix is to give the own, not yet merged migration a new timestamp. Two added migrations with the same version are caught by the existing rule for duplicate versions; without migrations at the fork point every version is later.
- **Exception for a template migration.** Only in an app, and only if there is an older added migration (otherwise no network and no lookup): the file is in the template with the same content. The ref is locally `refs/remotes/template/main` and in CI a fetch of `template.repository` from `origin/main:.claude/gates.json` (spec `template-repo`) to a ref of its own, as `check-core` does in `guard.yml`; `check:migrations` runs in `gate:fast`, where that ref does not exist now, so the check fetches it itself. If the template cannot be read, the check is red with the reason and the command to fetch it. Equal content is a durable recognition: a migration never changes, not in the template either. `migratieFouten(root, base, templateRef)` gets the ref as a parameter, so that a test can set it with a fixture repo.
- **Check on main afterwards** (owner decision 2026-11-15). A PR that was green against an older main may be merged without updating (the ruleset does not demand an up-to-date branch), so two PRs with a migration each can still reach main in the wrong order. If `HEAD` is already in `origin/main` (equal to it, or behind it: a repeated run of an older push on main, or a branch without its own commits that is only behind; lesson #809, owner decision 2026-11-24), `check:migrations` compares with the first parent of `HEAD`: what the last merge added must be later than what was already there. The CI on main then turns red; the fix is a new migration, not a renamed one.
- **The template recognizes itself** by `onderhoud.repository` in `.claude/gates.json` (`pnpm app:init` removes that line); there the exception does not exist.
- **An app from the starter** has no `.claude/gates.json` and no template ref: it recognizes a migration of the kit by its birth card (spec [kit-migrations](kit-migrations.md)). The rest of this spec, the order rule and the second build, holds there too.
- **Procedure.** (Now in `docs/operations/template-app.md`: it holds only for an app made from the template itself.) The existing section in `docs/nieuwe-app.md` is extended and is called "Een template-update binnenhalen" (the reference to it earlier in the document follows): read the version and the "When updating" notes in `docs/template-changelog.md` and carry them out per version; a branch from `origin/main`; `git fetch --no-tags template main`, fetch the tags `template-v*` and `git merge --no-edit template-v<x.y.z>` as a real merge commit (no squash; spec `template-release`, ADR 0094); resolve conflicts (`CHANGELOG.md` belongs to the app); `pnpm install`; `pnpm db:migrate` (the local database, not production) and `pnpm db:generate`, and commit the generated schema; `pnpm gate:fast`; push (with `.github/workflows/` the owner pushes), PR, CI, merge by the owner; `scripts/github-ruleset.sh` if the mandatory checks changed. With, per red check, what to do: `check:migrations`, `check:snapshot`, `check-core`.

**PR 2: proof that the order does not matter** (OV-1).

- `check:snapshot` also builds the schema in order of arrival if there is an added migration with an older version than an existing one: in the runner's temporary input directory every added migration (not only the older one) gets a name with a version later than all existing ones, in their mutual version order, and one plain `dbmate up` on a fresh database then gives the order production saw. If that schema differs from the build in version order, or that build fails, the check is red with the names of the migrations. Without such a migration the second build does not run.
- **How.** `node scripts/kit/migratie-volgorde.mjs` prints, as soon as there is an added migration that is older than an existing one (the same selection as the order rule in `check:migrations`, on main against the previous commit), one line `<bestandsnaam> <nieuwe bestandsnaam>` per added migration; otherwise nothing. All added migrations, because production already has the existing ones and then applies all new ones in version order: a later added migration that depends on an older added one must therefore stay behind it. The new name has a version later than every version in `db/migrations`, in the mutual version order. `scripts/runner.sh gen-volgorde` does the same as `gen`, but builds only the SQL dump (no `schema.ts`; lesson #812) and first renames those files in the temporary input directory (never in the worktree). `scripts/check-snapshot.sh` first runs `gen` as now and, only if the helper script gives lines, then `gen-volgorde`, and compares the two schema dumps (without the unstable lines). `pg_dump --schema-only` contains no rows of `schema_migrations`, so the different version numbers themselves give no difference.
- Until PR 2 an older template migration is exempted without proof; that is in the changelog.

## Data changes (with grants)

n/a — the spec touches the order of migrations, not a schema or grants; `check:migrations` and `check:snapshot` only read.

## Routes and error codes

n/a — no API routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/check-migrations.mjs` with `test/rails/check-migrations.test.ts` (pure function `migratieRegels` plus fixture repos).
- `scripts/kit/check-core.mjs` for fetching and reading the template.
- `scripts/check-snapshot.sh` and the temporary input directory in `scripts/runner.sh`.

## Reuse and UX

No screens. The messages of the two checks say what is wrong and what the fix is, in one line per migration; if the template cannot be read, one line with all names involved, because then there is one cause and one fix.

## Acceptance criteria

PR 1. Documentation, checked by the reviewer and not by a test (a test pins behavior, not wording): `docs/operations/template-app.md` has one section "Een template-update binnenhalen" with the steps from the design and no second procedure next to it; the reference to it is correct; `docs/template-changelog.md` refers to it at the top of `[Unreleased]`.

- **template-update/AC-1**: An added migration with a version later than all existing ones: `check:migrations` green. With a version earlier than an existing one: red, with the name of the migration, the newest existing version and the hint to renew the timestamp. Without migrations at the fork point: green. Test: `test/rails/check-migrations-volgorde.test.ts`
- **template-update/AC-2**: Two added migrations in one branch, both later than all existing ones: green, regardless of their mutual order; with the same version: red through the existing rule for duplicate versions. Test: `test/rails/check-migrations-volgorde.test.ts`
- **template-update/AC-3**: In an app: an added, older migration that is in the template ref with the same content: green. With different content: red. Template ref unreadable: red, with the reason and the command. Without an older added migration the template ref is not read (the check also passes if the ref does not exist). Test: `test/rails/check-migrations-volgorde.test.ts`
- **template-update/AC-4**: In the template (with `onderhoud.repository` in `.claude/gates.json`) the exception does not exist: every added migration must be later, also when the template ref exists. Test: `test/rails/check-migrations-volgorde.test.ts`
- **template-update/AC-5**: The existing rules of `check:migrations` stay: changed or deleted migration, name form, duplicate version, unreadable `origin/main`. Test: `test/rails/check-migrations-volgorde.test.ts`
- **template-update/AC-8**: On main itself (`HEAD` is already in `origin/main`: equal to it, a repeated run of an older push, or a branch without its own commits that is behind; the same outcome as with `HEAD` equal to `origin/main` at that commit), with worktree and index for tracked files equal to HEAD (with tracked changes the base is HEAD, spec gate-basis): if the last merge added a migration that is older than a migration of the first parent, `check:migrations` is red with the name and the hint that the fix is a new migration; if it added a later one, or nothing, green. A first commit without a parent: green. The comparison applies to every commit on main, also a plain one (not a merge). The exception of AC-3 applies here too: in an app an older migration that is in the template ref with the same content is green, otherwise main would stay red after every template update with an older template migration. Test: `test/rails/check-migrations-volgorde.test.ts`, `test/rails/migratie-volgorde-main-rerun.test.ts`

PR 2:

- **template-update/AC-7**: `check:snapshot` with an added, older migration that touches nothing a newer one touches: green. With an older migration whose result depends on the order (two migrations that set the same column default): red, with the names of the added migrations. If the build in order of arrival fails (fixture: an older migration that makes a column mandatory after a newer one has inserted rows): red, with the name of the migration. Without an added older migration the second build does not run. Tested at two levels: the helper script with fixture repos (which migrations, which new names, also in an app with a template migration and on main), and `check-snapshot.sh` with a mocked `scripts/runner.sh` that writes a fixed dump per target (equal, different, failing). The real double build with dbmate runs only in the runner: in CI as soon as a PR has such a migration, or at the owner. Test: `test/scripts/check-snapshot-volgorde.test.ts`

## Edge cases

n/a — the edge cases are per AC in the acceptance criteria (fork point without migrations, unreadable template ref, main itself, first commit) and under Out of scope.

## Also affects

- Risk work (a gate, the order of migrations on existing rows): separate tester. R-DB-07 changes, so the owner approves.
- PR 1: `scripts/kit/check-migrations.mjs`, `test/rails/check-migrations.test.ts` follows only if an existing case pins an older added migration as green, `.github/workflows/ci.yml` only if `gate:fast` needs the template URL as an environment variable (protected path: the owner merges the PR, ADR 0093), `docs/nieuwe-app.md`, `docs/template-changelog.md`, `docs/framework.md` R-DB-07 with a mirror in `.claude/rules/database.md`, the skill `migration`.
- PR 2: `scripts/check-snapshot.sh` and `scripts/runner.sh` (files the host runs: the runner runs them only after the merge or with `--sta-wijzigingen-toe` by the owner).

## Out of scope

- The check on main afterwards does not see every commit: the CI cancels a running run on main when a new merge comes (`cancel-in-progress`), and the check compares only the last commit with its parent. With merges in quick succession a migration that is too old in an earlier merge can therefore go unreported. Closing that takes a workflow change (comparing with the previous pushed state, or no cancellation on main); that is a follow-up for the owner.
- The branch in which the check fetches the template itself (in CI, when the local ref is missing) has no test; the first proof is the CI of an app with an older template migration.
- Data effects: the comparison in PR 2 is `pg_dump` of the schema; rows that a migration inserts or updates fall outside it.
- The second build gives the order of arrival if main is rolled out after every merge. If an app rolls out several merges at once, production runs them in version order and that coincides with the fresh build; both cases are therefore covered.
- App configuration next to template configuration; a migration runbook for production (part C); `dbmate --strict` in the rollout (makes an update just as stuck as refusing).

## Test plan

Per AC the test file behind `Test:` or in this list: PR 1 `test/rails/check-migrations-volgorde.test.ts`, `test/rails/migratie-volgorde.test.ts` and `test/rails/migratie-volgorde-main-rerun.test.ts`; PR 2 `test/scripts/check-snapshot-volgorde.test.ts` and `test/scripts/runner-gen-volgorde.test.ts`. The reviewer checks the documentation of PR 1.

## Open questions

None. Decided by the owner on 2026-11-15:

- **OV-1**: prove that the order does not matter, with the second build in `check:snapshot` (PR 2).
- **OV-3**: the gap of an outdated but green PR gets a check on main afterwards (AC-8); the ruleset does not demand an up-to-date branch.

Choice of the main session, with the agreement of the spec review: two PRs, first the rule and the procedure, then the second build (OV-2).
