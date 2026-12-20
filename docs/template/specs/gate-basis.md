---
status: approved
namespace: gate-basis
---

# One comparison base for the gates, and check-docs robust against the state of git

## Goal

Every gate that compares against `origin/main` determines its base with one shared function and follows one policy when
that base is missing (red, with the hint `git fetch origin main`), and `check-docs` gives a readable result instead of a
stack trace for an unstaged delete or a non-ASCII path; so green locally also means green in CI (review 2026-12-01, T7, WP11).

## Roles and who sees what

No user roles: scripts in `pnpm ratchet`, `pnpm check:roadmap` and `pnpm check:migrations` (local, pre-push via
`gate:fast`, CI). Whoever runs a gate sees, for a missing base, one red line per check with the cause and the command
that fixes it.

## Data changes (with grants)

n/a — no database; only scripts under `scripts/kit/` and tests.

## Routes and error codes

n/a — no API routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/check-migrations.mjs` — `vergelijkingspunt`: merge-base, and on main the first parent of HEAD (lesson
  #809); `baseOnleesbaar` for the text with `git fetch origin main`.
- `scripts/kit/leesbudget.mjs` — `basisVan` (already shared with `scripts/kit/ac-dekking.mjs` and `scripts/kit/check-docs.mjs`) and `zonderBasis`.
- `scripts/kit/check-roadmap.mjs` — `existsSync` filter on `git ls-files -z`.

## Reuse and UX

n/a — no UI. The message without a base follows the shape of the existing ratchet messages (`✗ <check>: <sleutel>` and
one line of explanation). Texts:

- Without a base (`fout` from `vergelijkingsbasis`, with `<base>` the short name of the ref, default `origin/main`):
  `no base: <base> is missing or has no merge-base with HEAD; fetch it with git fetch origin main (in CI: fetch-depth: 0)`.
  Shallow clone on main without a readable parent:
  `no base: the clone is shallow and HEAD^1 is missing; fetch the history with git fetch --unshallow origin (in CI: fetch-depth: 0)`.
  `git diff --quiet HEAD` errors (status `<n>`, other than 0 or 1):
  `no base: git diff --quiet HEAD failed with status <n>: <stderr>` (`<stderr>` is git's stderr, trimmed; for a spawn
  error with status null, the error message comes first, joined with `; `).
- A check that turns red on `fout` puts `<wat>: ` in front of it (`<wat>` per check, see AC-5) and may put a reference
  in parentheses after it, as it does now with `(ac-toets/AC-5)`; the tests check that the message starts with `<wat>: <fout>`.
- `check:roadmap` and `check:migrations` keep their existing text (`origin/main cannot be read; …`); it already names
  `git fetch origin main`.
- A path in the index that is not on disk, key `docs:index-zonder-bestand:<pad>`, strict:
  `<path> is in the index but not on disk; git rm <path> (delete) or git restore <path> (restore)`.

## Ontwerp

New module `scripts/kit/basis.mjs` with `vergelijkingsbasis(root, base = 'refs/remotes/origin/main')`. Result:
`{ basis: string | null, opMain: boolean, fout: string | null }`.

| State | `basis` | `opMain` | `fout` |
|---|---|---|---|
| `base` not readable, or no merge-base with HEAD (shallow clone, unrelated history) | null | false | text |
| merge-base = HEAD, clean worktree, HEAD has a parent according to the commit but it is not readable (`git rev-parse --is-shallow-repository` is true) | null | true | text (shallow) |
| merge-base ≠ HEAD (branch with its own commits, PR merge in CI) | merge-base | false | null |
| merge-base = HEAD and tracked files in worktree or index differ from HEAD (`git diff --quiet HEAD` exits with 1) | HEAD | false | null |
| merge-base = HEAD and `git diff --quiet HEAD` errors (any status other than 0 or 1, for example an unreadable object) | null | false | text with git's stderr |
| merge-base = HEAD, worktree and index equal to HEAD (push on main, repeated run, branch without its own work) | HEAD^1 | true | null |
| as above, but HEAD has no parent and the repo is not shallow (first commit, new app) | null | true | null |

`basis: null` with `fout: null` means: nothing to compare, green. `basis: null` with `fout` means: red. The row with a
dirty worktree keeps local work on a fresh branch (no commit yet) comparable with HEAD; without that row the previous
merge on main would be counted and a fixture with one commit would compare with nothing.

Users: `ac-toets.mjs`, `schaduw.mjs` (`schaduw-register`), `leesbudget.mjs` (`basisVan`, `zonderBasis`, so also the
shrink check, `ac-dekking.mjs` and, in `check-docs.mjs`, fragment and changelog retention and the AC coverage), `onderdrukkingen.mjs`,
`check-roadmap.mjs` and `check-migrations.mjs` (also via `migratie-volgorde.mjs`). None of those files still calls
`git merge-base` itself. Without a base the "let op" lines and the difference between local and CI disappear: `acToetsUitGit` and
`registerViolations` no longer get `inCi`/`ci`, `acToetsMeldingen` is removed and `zonderBasis` gives only a
violation. `onderdrukkingenUitGit` keeps `inCi` only for an invalid `eslint-suppressions.json` on the base
(onderdrukkingen-ratchet/AC-3, unchanged). `schaduw-termijn` keeps its `ci` if it governs something there other than the
base. `GITHUB_ACTIONS` keeps determining the prefix `::error::` of `check:roadmap`.

`check-migrations` compares the rules for changed and deleted migrations and the order against `basis` (so on main
HEAD^1, so that a commit on main is also checked afterwards for changed migrations); name shape and duplicate version
also run with `basis: null` without `fout` (template-update/AC-5). `migratie-volgorde.mjs` follows `opMain` from the table: with an
uncommitted migration on a fresh branch it proposes a rename instead of "op main niet te hernoemen".

`check-docs.mjs` reads the tracked files with `git ls-files -z` (split on `\0`). A path that is in the index but not on
disk drops out of the list for all rules and gives the strict violation from Reuse and UX in `docsKrimp`.

## Acceptance criteria

- **gate-basis/AC-1** — Given a temporary repo with `origin/main` and a branch with its own commit, when
  `vergelijkingsbasis` runs, then `basis` is the merge-base, `opMain` false and `fout` null; with the same branch plus an
  uncommitted change, nothing different. Test: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-2** — Given HEAD equal to `origin/main` with two commits and a clean worktree, then `basis` is the
  first parent of HEAD and `opMain` true; likewise with HEAD an ancestor of `origin/main` (repeated run); with one commit
  (no parent) `basis` is null, `opMain` true and `fout` null; in a shallow clone (`git clone --depth 1`) on `origin/main`
  `basis` is null and `fout` names `git fetch --unshallow`. Test: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-3** — Given HEAD equal to `origin/main` and a changed or staged tracked file, then `basis`
  is HEAD and `opMain` false; an untracked file alone does not change that (row 4 applies). Test: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-4** — Given a repo without `refs/remotes/origin/main`, or with an `origin/main` without common
  history with HEAD, then `basis` is null and `fout` names `git fetch origin main`; the result is the same with and without
  `GITHUB_ACTIONS=true`. Test: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-5** — Given a worktree without `origin/main` and without `GITHUB_ACTIONS`, when `pnpm ratchet` runs,
  then the result is red with strict violations `docs:normen:geen-basis`, `docs:ac-toets:geen-basis` (`<wat>`: ac-toets),
  `onderdrukkingen:geen-basis` (`<wat>`: "de ratchet op eslint-suppressions.json") and `geen-basis` in
  `schaduw-register` (was `merge-base`; `<wat>`: schaduw-register), each starting with `<wat>: ` and the text from Reuse
  and UX; `<wat>` of `docs:normen:geen-basis` is: "de krimpcontrole, het fragment- en changelogbehoud, de AC-dekking en de
  AC-tekst tegenover main". No message in the ratchet starts with `let op: geen merge-base` any more. With `GITHUB_ACTIONS=true`
  the same keys.
  Test: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-6** — Given a repo in which HEAD is at `origin/main` with a clean worktree and the last commit adds an
  AC without `Toets:`, then `ac-toets` is red for that AC; if the last commit adds an `[x]` without evidence to
  `docs/roadmap.md`, then `check:roadmap` is red; without such a change in the last commit, green. So on main the diff
  gates compare the last commit with its first parent, not HEAD with HEAD. Test: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-7** — Changed by spec schaduwmodus-weg (`schaduw.mjs` is gone): none of `scripts/kit/ac-toets.mjs`, `leesbudget.mjs`, `onderdrukkingen.mjs`,
  `check-roadmap.mjs`, `check-migrations.mjs` and `check-docs.mjs` passes `'merge-base'` as an argument to git (the text
  `['merge-base'`), and each one that compares against the base
  imports `vergelijkingsbasis` (directly or via `basisVan` from `leesbudget.mjs`). Test: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-8** — Given a tracked file `docs/café.md` and a tracked document that links to it
  (a Markdown link with that path), when `docsViolations` runs (default `core.quotePath`), then no dead link and no missing path
  for `docs/café.md`. Test: `test/rails/check-docs-index.test.ts`
- **gate-basis/AC-9** — Given a tracked `.md` file deleted with `rm` (not `git rm`), when `pnpm ratchet`
  runs (with `origin/main` in the fixture), then it does not end in an exception: `docsKrimp` gives exactly one violation
  with the key `docs:index-zonder-bestand:<pad>`
  with the text from Reuse and UX, and `docsViolations` and `docsMeldingen` skip the path without an error.
  Test: `test/rails/check-docs-index.test.ts`
- **gate-basis/AC-10** — Given HEAD equal to `origin/main` with two commits and a clean worktree, in which the object of
  `HEAD^{tree}` is unreadable so that `git diff --quiet HEAD` exits with a status of 128 or higher, when
  `vergelijkingsbasis` runs, then `basis` is null, `opMain` false and `fout` starts with
  `no base: git diff --quiet HEAD failed with status ` and contains git's stderr; a git error is never read as a dirty
  worktree (HEAD against HEAD, fail open). Test: `test/rails/gate-basis.test.ts`

Revised ACs in other specs (R-TEST-02: the behaviour changes, the test gets a `GEWIJZIGD` line):

- `ac-toets/AC-5`, `krimp-op-normen/AC-5`, `onderdrukkingen-ratchet/AC-3` (only the part without a merge-base; an
  invalid file on the base stays a message locally and red in CI), `gebouwd-zonder-nummer/AC-26`: without a base, red
  locally and in CI according to gate-basis/AC-5.
- `template-update/AC-8`: "on main" follows the table in Ontwerp; a branch without its own commits but with tracked changes
  compares with HEAD.
- `template-update/AC-7` (migratie-volgorde): unchanged in text; with tracked changes on a fresh branch `opMain` is
  false according to the table.
- The no-base key of `schaduw-register` (`merge-base` → `geen-basis`) and the sentences about the missing base in
  `schaduwmodus` (Ontwerp and Kopieer de vorm van), `ac-toets` (Kopieer de vorm van) and `gebouwd-zonder-nummer` (Reuse
  and UX, Edge cases) follow along; schaduwmodus has no AC for it, the test falls under gate-basis/AC-5.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Fresh cloud session without `git fetch origin main` | red with the hint (AC-4, AC-5) | n/a |
| Fresh branch on `origin/main`, nothing committed yet, but changed | compares with HEAD (AC-3) | n/a |
| Fresh branch without any change | checks the last main commit against its parent; red means main is red | n/a |
| Shallow clone (depth 1) on main | red with `git fetch --unshallow` (AC-2) | n/a |
| CI changes a tracked file before `gate:fast` | base becomes HEAD; the CI steps before it (`pnpm install --frozen-lockfile`) change nothing tracked | n/a |
| First commit of a new app on main | nothing to compare, green (AC-2) | n/a |
| Corrupt or missing object on main (`git diff HEAD` exits ≥ 128) | red with git's stderr, never HEAD against HEAD (AC-10) | n/a |
| Squash merge on main | the squash commit against its parent (AC-6) | n/a |
| File renamed with `mv` without `git add` | old path: AC-9; new path counts only after `git add` | n/a |
| `format:check` with an unstaged delete | out of scope: prettier reports the path (see Out of scope) | n/a |

## Also affects

`scripts/kit/basis.mjs` (new), `scripts/kit/ac-toets.mjs`, `scripts/kit/schaduw.mjs` (withdrawn), `scripts/kit/leesbudget.mjs`,
`scripts/kit/ac-dekking.mjs`, `scripts/kit/onderdrukkingen.mjs`, `scripts/kit/check-docs.mjs`, `scripts/kit/check-roadmap.mjs`,
`scripts/kit/check-migrations.mjs`, `scripts/kit/migratie-volgorde.mjs`, `scripts/kit/ratchet.mjs` (no more `inCi`, no
"let op" lines without a base, header comment), `scripts/kit/gates.mjs` (description of `pnpm ratchet`),
`test/scripts/ratchet-modules-los.test.ts` (the new module), the existing tests of the revised ACs (among others
`test/rails/ac-toets.test.ts` with `acToetsMeldingen`, `test/rails/leesbudget.test.ts`, `test/rails/krimp-op-normen.test.ts`,
`test/rails/onderdrukkingen-ratchet.test.ts`, `test/rails/ac-dekking-basis.test.ts`, `test/rails/schaduw-register.test.ts` (withdrawn)
and `test/rails/schaduw-termijn.test.ts` (withdrawn) with `{ ci }`, the migration tests of template-update), the specs with
revised ACs, `docs/operations/agent-doorloop.md` (without `origin/main` the ratchet is red), a changelog fragment.
`check:secdef`, `test:db`, `test/security/resources.ts` and permission tests: n/a (no database, route or permission).

## Out of scope

`format:check` and `format` in `package.json` (owner path, decision PR): prettier already fails there with the path in the message.
`leespad.mjs`, `reviewpakket.mjs`, `leerpunt-bewijs.mjs` and `check-core.mjs`: measurement or their own base argument, not a
gate of this kind. `check-docs-drift.mjs`: only a warning (exit 0) with its own merge-base. An invalid
`eslint-suppressions.json` on the base (onderdrukkingen-ratchet/AC-3) keeps its behaviour.

## Test plan

`test/rails/gate-basis.test.ts`: temporary git repos per state from the table (AC-1 to AC-4), the ratchet channels without
`origin/main` with and without `GITHUB_ACTIONS` (AC-5), a repo on main with a bad last commit (AC-6), a text scan
of the scripts (AC-7) and a repo on main whose HEAD tree object was removed (AC-10). `test/rails/check-docs-index.test.ts`: AC-8 and AC-9 in a temporary repo. Per AC at least one failing
case that must be red (R-PRIN-04). The tester first writes the failing tests and the `GEWIJZIGD` lines in the existing
tests; then the build.

## Open questions

- **OV-1 ✅ decided** — Policy without a base: red, locally and in CI, with `git fetch origin main` (owner's assignment
  2026-12-01, WP11).
- **OV-2 ✅ decided** — "On main" also requires a clean worktree for tracked files; otherwise local work on a fresh
  branch compares with the previous merge (main session, this design; the spec review checks it).
