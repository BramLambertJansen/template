---
status: approved
namespace: ac-toets
---

# Every new or changed AC names its test file

## Goal

An acceptance criterion that is new or changes in a PR names, after `Toets:`, the test file that tests it; without
that field the ratchet is red, so that an AC without a test stands out at the spec already and not only at `gebouwd` (lesson #793, #834).

## Roles and who sees what

No user roles: a check in `pnpm ratchet` (local, pre-push through `gate:fast`, CI). Whoever writes a spec (the architect
in an app, the main session in the template) sees the message with the spec, the AC id and the form that is missing.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no route or permission.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/reading-budget.mjs` — `basisVan`, `toen` and `zonderBasis`: compare with `git merge-base origin/main HEAD`,
  the worktree as the new state; without a base red locally and in CI (spec gate-basis).
- `scripts/kit/ratchet.mjs` — registration in `strikt`: never in `.kit/baseline.json`, not even with `--update`.
- `scripts/kit/suppressions.mjs` — recognise renames with `git diff -M` between the merge-base and the worktree.
- `scripts/kit/check-docs.mjs` — `SPEC_BESTAND` (which files), the boundary of an item as in `NIEUWE_AC`, `TESTBESTAND`
  (what a test path is) and `VERVALLEN_AC` with `vervallenAcs` (when an AC is withdrawn); export and reuse,
  no third parser.
- `scripts/kit/ac-coverage.mjs` — `dekkingTegenBasis`: the built ACs in the worktree and on the merge-base, the trees and the
  renames (AC-7, AC-8); `dekt` from `rails/hooks/lib/ac-coverage.mjs` for "the file names the id". The parser of an AC item and its
  `Toets:` fields is there too, because the coverage reads the same fields (gebouwd-zonder-nummer/AC-31, AC-32).

## Reuse and UX

n/a — no UI; the message follows the form of the other ratchet messages (`✗ <check>: <sleutel>` and one line of explanation).

## Acceptance criteria

An AC item is a line `- **<ns>/AC-<n>** …` in column 0, with `<ns>` equal to the file name or the `namespace` of the
spec, plus the continuation lines up to a line that starts with `-` or `#` or is empty (as `NIEUWE_AC`). Only files directly in
`docs/specs/` or `docs/template/specs/` count (`SPEC_BESTAND`: not `archief/`, not `_template.md`, `_mini.md` or another
`_` file), and only tracked files as they are in the worktree, also when they are not committed yet; an untracked
file counts only after `git add`, as with `check-docs`. A `Toets:` counts when it is followed by a path in backticks that is a
test file according to `TESTBESTAND`, ends in a file name with an extension and holds no `<` (a placeholder); an
AC item may have more `Toets:` fields, one valid one is enough. The comparison is on the whole item, id included, after
normalizing: every run of whitespace (also line ends and indentation) becomes one space, and the markers `(vervallen)`,
`(nieuw)` and `(voorbeeld)` are dropped (owner decision 2026-11-19).

- **ac-toets/AC-1** — Given a spec with an AC item that is missing on the merge-base and has no `Toets:` with a path in
  backticks that is a test file, when `pnpm ratchet` runs, then the result is red with key
  `docs:ac-toets:<bestand>:<regel>:<AC-n>` and a message that names the file, the line and the required form; with a valid
  test path, also with `(nieuw)` after it, no message. It stays red with only a placeholder (`<testbestand>`), a
  command (`pnpm test:unit`), a bare directory (`test/`) or a path that is not a test file (`src/x.ts` (example)).
  Test: `test/rails/ac-check.test.ts`
- **ac-toets/AC-2** — Given an AC item that has an equally normalized item in the same file on the merge-base, then
  no message, also without `Toets:`; that also holds when only whitespace, line breaking or a marker `(vervallen)`,
  `(nieuw)` or `(voorbeeld)` differs. If the text differs otherwise, AC-1 applies.
  Test: `test/rails/ac-check.test.ts`
- **ac-toets/AC-3** — Given a spec that does not exist on the merge-base, then every AC item counts as new; if git recognises the
  file as renamed (`git diff -M` between the merge-base and the worktree), then it is compared with the old file and AC-2 applies
  (owner decision 2026-11-19). Test: `test/rails/ac-check.test.ts`
- **ac-toets/AC-4** — No message for an AC item that is withdrawn as rule 6 of `check-docs` counts it (`VERVALLEN_AC`
  with an accepted ADR in the ADR directory next to the spec directory), for a spec with `status: vervallen` and for files outside
  `SPEC_BESTAND`; an AC with `Vervallen door ADR 9999` (unknown) without a valid `Toets:` is red.
  Test: `test/rails/ac-check.test.ts`
- **ac-toets/AC-5** — Without a base (no `origin/main` or a shallow checkout; the base comes from `vergelijkingsbasis`,
  spec gate-basis) the check tests nothing and is red locally and in CI with the strict violation
  `docs:ac-toets:geen-basis` and the text from gate-basis; the ratchet no longer has a "note" line for it.
  Test: `test/rails/ac-check.test.ts`
- **ac-toets/AC-6** — The check is in `strikt` of `scripts/kit/ratchet.mjs`: a violation is always red and
  `pnpm ratchet:update` does not take it into `.kit/baseline.json`. Test: `test/rails/ac-check.test.ts`
- **ac-toets/AC-7** — Given an own AC that is named in the worktree (it is in `genoemd` of the AC coverage of
  ADR 0104: any test file names `<ns>/AC-n`, also with status `voorstel`) and that is new or changed against the merge-base as AC-2 and AC-3 determine it, or was not yet
  named there, or is in `gebouwd` now and was not there, then the check tests every `Toets:` path of that item that has the form of AC-1 and is not directly (after whitespace
  with at most one line end) followed by `(vervallen)` or `(voorbeeld)`: if `(nieuw)` follows it, red with
  key `docs:ac-toets:<bestand>:<AC-n>:nieuw:<pad>`; if the path does not exist in the worktree (tracked), red with
  `docs:ac-toets:<bestand>:<AC-n>:bestaat-niet:<pad>`; if that file does not name `<naam>/AC-n` or `<namespace>/AC-n` as a whole
  word (`dekt`), red with `docs:ac-toets:<bestand>:<AC-n>:noemt-niet:<pad>`. Every message names the file, the AC and the path and starts
  with `<bestand>: <AC-n> is named by a test, but the Test: path `: the AC need not count as built (gebouwd-zonder-nummer/AC-31).
  Test: `test/rails/ac-check.test.ts`
- **ac-toets/AC-8** — No message of AC-7 for an AC that no test file names in the worktree (`(nieuw)` may then stay),
  for an AC that a test file already named on the merge-base, that this PR does not newly bring into `gebouwd`, and whose item is
  equally normalized (existing specs: no mass change), for a withdrawn AC (AC-4) and for a spec with `status: vervallen`. An AC item without `Toets:`
  falls under AC-1, not under AC-7. Test: `test/rails/ac-check.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Existing built spec, AC unchanged | no message (AC-2) | n/a |
| Existing AC only gets `(vervallen)` after a path | no message (AC-2) | n/a |
| AC becomes `Vervallen door ADR …` with an accepted ADR | no message (AC-4) | n/a |
| New AC in a built spec (without a marker, ADR 0104) | new: `Toets:` needed (AC-1) | n/a |
| An old AC only loses `(nog niet gebouwd)` | text changed (not a marker): `Toets:` needed (AC-1) | n/a |
| `Toets:` without backticks, with an empty path or a placeholder | does not count (AC-1) | n/a |
| Spec renamed without a change in content | no message (AC-3) | n/a |
| Same AC id twice in a spec | each item tested separately; the line in the key tells them apart | n/a |
| Spec tracked but not committed | the worktree counts as the new state | n/a |
| Spec not tracked | counts only after `git add` | n/a |
| Build PR leaves `(nieuw)` after the path | red (AC-7) | n/a |
| Another test file names the id, the `Toets:` path does not | red (AC-7): the path points to the real test; the AC does not count as built (gebouwd-zonder-nummer/AC-31) | n/a |
| Spec in a decision PR, build in a following PR (app) | the build PR makes the AC built, so AC-7 tests it there | n/a |
| Built AC with two `Toets:` paths (unit and e2e) | each path must exist and name the id (AC-7), deliberately stricter than AC-1 | n/a |
| AC that a test newly names, with a non-existent path without a marker | AC-7 `bestaat-niet` (strict); in a `goedgekeurde` spec also rule 14 `dood-pad` (baseline), which reads the same `genoemd` (gebouwd-zonder-nummer/AC-22) | n/a |
| Built AC, unchanged, test file renamed later | no message of AC-7; AC loss (gebouwd-zonder-nummer/AC-18, strict) and rule 14 of `check-docs` (dead path, baseline) | n/a |

## Also affects

With gebouwd-zonder-nummer/AC-31: the message of AC-7 in `scripts/kit/ac-check.mjs` changes. No existing test asserts its old text
(`git grep -n -F 'is built, but'` finds only the script); `test/rails/ac-check.test.ts` gets the new text per key. The parameters `gebouwdNu`
and `gebouwdToen` of `toetsPadViolations` keep their names, because `test/rails/expand-document-words.test.ts` passes them by name;
their JSDoc says that they hold `genoemd`, which is the set they hold today.

`scripts/kit/ac-check.mjs`, `scripts/kit/ratchet.mjs` (strict, messages and header comment),
`scripts/kit/check-docs.mjs` (exports for reuse), `scripts/kit/ac-coverage.mjs` (AC-7, AC-8),
`scripts/kit/gates.mjs` (description of `pnpm ratchet`),
`test/rails/ac-check.test.ts`, `test/scripts/ratchet-modules-loose.test.ts` (the new module, lesson #752),
`docs/specs/_template.md`, `docs/specs/_mini.md` and `scripts/kit/templates/spec.md.tmpl` (the sentence about what the checks
test), skill `spec` steps 2 and 6, a changelog fragment. `check:migrations`, `check:secdef`, `test:db`/policies,
`test/security/resources.ts` and permission tests: n/a (no database, route or permission).

## Out of scope

Adding `Toets:` to existing specs (owner decision 2026-11-19); a `Toets:` path of an AC that was already built on the
merge-base and is unchanged (rule 14 of `check-docs` reports a dead path there in the baseline).

## Test plan

`test/rails/ac-check.test.ts`: per AC a temporary git repository with an `origin/main` (base) and a worktree (head),
as `test/rails/reading-budget.test.ts` tests the shrink check; the pure comparison of AC items beside it as a unit test.
Per AC at least one wrong case that must be red (R-PRIN-04).

## Open questions

- **OV-1 ✅ decided** — Only new or changed ACs, no existing specs (owner 2026-11-19).
- **OV-2 ✅ decided** — Recognise renames with `git diff -M` (owner 2026-11-19).
- **OV-3 ✅ decided** — Markers `(vervallen)`, `(nieuw)`, `(voorbeeld)` do not count as a change (owner 2026-11-19).
- **OV-4 ✅ decided** — The promise in the spec template is kept: a built AC has an existing `Toets:` path
  without `(nieuw)` that names the id, in the strict channel (assignment WP13, finding `toets-claim-not-enforced`, 2026-12-01).
