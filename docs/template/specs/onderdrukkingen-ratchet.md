---
status: approved # #459
namespace: onderdrukkingen-ratchet
---

# Ratchet on ESLint suppressions

## Goal

`eslint-suppressions.json` may only shrink, and every PR sees how many are left and which suppressions it can clean up.
Background: finding P5 of the review of 3 November 2026 (123 suppressions, a day later 174, without a target or limit);
the why of the ratchet is in R-CI-02.

## Roles and who sees what

n/a — `pnpm ratchet` locally and in CI; no app users.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/leesbudget.mjs` — comparing with `git merge-base origin/main HEAD` and the behavior without a base
  (`zonderBasis`)
- `scripts/kit/ratchet.mjs` — the channels `strikt` (never in the baseline) and `meldingen` (never a different exit code)

## Reuse and UX

n/a — no UI. A violation names the lint rule, the count on the base and now, and what the agent can do.

## Acceptance criteria

- **onderdrukkingen-ratchet/AC-1** — `pnpm ratchet` compares every pair (file, lint rule) in `eslint-suppressions.json`
  in the worktree with the same pair on `git merge-base origin/main HEAD`. If `count` is now larger, `pnpm ratchet` is red
  with one violation per pair in the channel `strikt` (never in `.kit/baseline.json`). Equal or smaller is green. A file
  that `git diff -M --name-status <basis>` shows as a rename (`R`) carries over the counts of its old path; a copy (`C`)
  does not. The state per lint rule (sum over all files) is only a notice (AC-4).
  Test: `test/rails/onderdrukkingen-ratchet.test.ts`
- **onderdrukkingen-ratchet/AC-2** — A pair that is missing or 0 on the base falls under AC-1, also when the lint rule was
  suppressed nowhere on the base (`--suppress-rule` on a rule from a preset, or suppressing again after `pnpm lint:prune`
  down to zero). The only exception: this PR introduces the lint rule, that is, the name in quotes (`'x'` for `rails/x`,
  otherwise the full name) is now in `eslint.config.js` and was not on the base. Then `pnpm ratchet` gives a notice with
  the count instead of a violation. Test: `test/rails/onderdrukkingen-ratchet.test.ts`
- **onderdrukkingen-ratchet/AC-3** — Without a base (no `origin/main` or a shallow checkout) `pnpm ratchet` does not
  compare and is red locally and in CI (`onderdrukkingen:geen-basis`, spec gate-basis). With an invalid
  `eslint-suppressions.json` on the base it does not compare either: in CI that is red (`GITHUB_ACTIONS=true`), locally a
  notice, without a different exit code. If `eslint.config.js` is missing on the base, no lint rule counts as introduced
  (AC-2). An invalid file in the worktree (no JSON, no object, or a `count` that is not a whole number ≥ 0) is always red.
  If the file is missing in the worktree, every count is 0; if it is missing on the base, every pair is new (AC-2).
  Test: `test/rails/onderdrukkingen-ratchet.test.ts`
- **onderdrukkingen-ratchet/AC-4** — `pnpm ratchet` reports (without a violation) per lint rule the sum now and on the
  base, and for every file that the worktree changes compared with the base and that has suppressions: the file, the lint
  rule and the count. That way the agent sees which suppressions can be cleaned up in its PR (the falling target per lint
  rule is in issue #1884, R-CI-02). Test: `test/rails/onderdrukkingen-ratchet.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `pnpm lint:prune` removes resolved suppressions | decrease: green, notice with the new count (AC-1, AC-4) | n/a |
| `eslint --suppress-all` or `--suppress-rule` for new violations | red per pair (AC-1, AC-2) | n/a |
| Cleanup in file A, new suppression in file B under the same rule | red for B (AC-1) | n/a |
| `git mv` of a file with suppressions | green (AC-1); a `mv` that git does not see as a rename (too much changed, or not staged) is red | n/a |
| One lint rule falls, another rises by the same amount | red for the rising one (AC-1) | n/a |
| New rail in `eslint.config.js` with suppressed existing cases | notice (AC-2) | n/a |
| Lint rule renamed in `eslint.config.js` | the new name counts as introduced: notice (AC-2); the limit is the owner review of `eslint.config.js` (Out of scope) | n/a |
| Lint rule with a key without quotes (`complexity: …`) | never introduced: every increase red (AC-2) | n/a |
| Shallow checkout or invalid base in CI | red (AC-3) | n/a |
| New file that is not yet in git | AC-4 does not name it (`git diff` sees only tracked files); AC-1 does count it | n/a |
| `count: 1.5`, `count: -1` or broken JSON in the worktree | red (AC-3) | n/a |

## Also affects

`scripts/kit/ratchet.mjs` (registration in `strikt` and `meldingen`), `scripts/kit/gates.mjs` (description),
`docs/framework.md` R-CI-02, `docs/roadmap.md` (one item with the count and the target per suppressed lint rule). On a
notice from AC-2 the reviewer checks whether the PR names the suppressions per file.

## Out of scope

A red check for a PR that touches a file with suppressions without cleaning them up (AC-4 only reports; a small fix in
`rails/hooks/lib/rolhek.mjs` with 10 suppressions stays small). Turning off or renaming a lint rule, or excluding files in
`eslint.config.js` (`off`, `files`, `ignores`): after that `pnpm lint:prune` removes the suppressions and the count falls;
this check does not test that change. The limit there is that `eslint.config.*` is a gate path (`.claude/gates.json`) with
owner review. Within one pair the check sees only the count: fixing one violation and adding another in the same file
under the same rule stays invisible (that also holds for ESLint itself). `.kit/baseline.json`: it already has its own
ratchet (R-CI-02).

## Test plan

Table tests in `test/rails/onderdrukkingen-ratchet.test.ts` for the pure functions (AC-1 to AC-4 and every edge case) and
one test against a temporary git repo with `origin/main` for the link with git. Every negative test fails on the current
code (R-PRIN-04).

## Open questions

- **OV-1 ✅ decided** — Per pair (file, lint rule) instead of a sum per lint rule: with a sum, cleaning up in one file buys
  a new suppression in another. Renaming stays green through the rename detection of git. Only a lint rule that this PR
  itself introduces in `eslint.config.js` is a notice: a new rail makes the code stricter, and the config is a gate path
  with owner review. Every other rule without a suppression on the base (a preset rule, or a rule that had already been
  cleaned up to zero) is simply strict.
