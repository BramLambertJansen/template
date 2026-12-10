---
status: approved # #443
namespace: samenhang-checks-rollen
---

# One list of mandatory checks, enforcement that exists, roles without contradiction

## Goal

No more contradiction between rules, registry, ruleset and role gate about mandatory checks, enforced boundaries and what the developer may do ([ADR 0068](../adr/0068-samenhang-checks-en-rollen.md)). Trigger: findings C1, C2 and C3 of the review of main on 2 November 2026.

## Roles and who sees what

n/a — role gate, `check-docs`, ESLint and the ruleset test; no app users.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `test/scripts/github-ruleset.test.ts` — `checksUitWorkflows()` (jobs from the workflows against the ruleset)
- `rails/hooks/lib/rolhek.mjs` — `existingTest()` and `decideByRole()` (decision per role and path)
- `eslint.config.js` — the size rules of R-CODE-02 (`max-lines-per-function`, `max-params`, `max-depth`)

## Reuse and UX

n/a — no UI. A refusal by the role gate names the rule and who may do it instead: for a spec the architect, for a test the main session or the tester (AC-4).

## Acceptance criteria

- **samenhang-checks-rollen/AC-1** — `requiredChecks` in `.claude/decisions.json` contains `check-core`. The checks that `scripts/github-ruleset.sh` sets are exactly `requiredChecks`; with `--zonder-codeql` exactly `requiredChecks` without `codeql (actions)` and `codeql (javascript-typescript)`. Every job from `.github/workflows/` (except the matrix parts of `gate:slow`) is in `requiredChecks` or in the list that is deliberately not mandatory, and the other way round. `docs/nieuwe-app.md` keeps its lists for an app; the existing tests (`test/scripts/github-ruleset.test.ts`, `test/scripts/check-app-init.test.ts`) already guard them. Test: `test/scripts/github-ruleset.test.ts`
- **samenhang-checks-rollen/AC-2** — `eslint.config.js` sets `complexity` to `['error', 15]` for the same files as `max-depth`. In a fixture without suppression a function with cyclomatic complexity 16 is red and 15 is green. The violations on the merge-base (at the time of writing: 45; the build PR determines the number on the merge-base) go into `eslint-suppressions.json` with `pnpm exec eslint . --suppress-rule complexity`; the build PR lists them per file with their count, and `eslint-suppressions.json` gets no other change. After that the existing ratchet applies: per file the count may not rise. Test: `test/rails/eslint-complexity.test.ts`
- **samenhang-checks-rollen/AC-4** — The role gate refuses the developer, via Edit and Write (the effect test is withdrawn, ADR 0091): creating, changing, deleting or renaming a file under `docs/specs/`, and changing an existing test file (`**/*.test.*`, `**/*.spec.*`, `db/tests/**`). For a spec the refusal refers to the architect (R-WORK-07) and for a test to the main session (spec or task changes the behaviour) or the tester (test seems wrong), according to R-TEST-02. Still allowed for the developer: resetting a spec to exactly the text on main ("Status from main") and a new test file; no role writes `status: gebouwd` any more, `gebouwd` follows from the AC coverage (ADR 0104). A status back to `voorstel` stays refused for the developer, as now (`test/hooks/rolhek-beslisroute.test.ts`); the architect and the main session do that (R-WORK-08). Nothing changes for the main session, the architect and the tester. The existing gates (deleting, skipping, removing cases, fixtures, setup) stay the same for every role. The rule is in R-ROLE-01. Test: `test/hooks/rolhek-developer.test.ts`, `test/hooks/rolhek-beslisroute.test.ts`
- **samenhang-checks-rollen/AC-5** — `scripts/kit/new-resource.mjs` reports (for a spec on `voorstel` and in the report of a skeleton) that building waits until the spec is on `goedgekeurd` according to R-WORK-08 (the architect sets the status, the merge by the owner is the decision), not that the owner sets the status. Test: `test/rails/samenhang-checks-rollen.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| New workflow job without a place on the list | ruleset test red (AC-1) | n/a |
| `requiredChecks` gets a name that is not a job | ruleset test red (AC-1) | n/a |
| Developer sets only the status line of a spec, also back to `voorstel` | refused, except back to the text on main (AC-4) | n/a |
| Developer deletes or renames a spec | refused (AC-4) | n/a |
| Developer adds a case to an existing test | refused; the main session or the tester does it (AC-4) | n/a |
| Architect changes a spec | unchanged: allowed (write access) | n/a |
| Function in a test file above complexity 15 | red, as elsewhere (AC-2) | n/a |
| Critical work with only a reviewer subagent | the owner also reviews before the merge (R-ROLE-05) | n/a |

## Also affects

`.claude/decisions.json`, `scripts/github-ruleset.sh`, `test/scripts/github-ruleset.test.ts` (existing test; changes with the reason in the PR), `eslint.config.js`, `eslint-suppressions.json`, `rails/hooks/lib/rolhek.mjs`, `test/hooks/rolhek.test.ts` and other role gate tests that let the developer write a spec or an existing test (change with the reason in the PR), `scripts/kit/new-resource.mjs` (lines 67 and 576) and its test, `docs/framework.md` (R-CI-01, R-CODE-02, R-WORK-23, R-ROLE-01, R-ROLE-05, R-ROLE-10, "Enforced by" of §8 and §9), `docs/dod.md`, `AGENTS.md`, `.claude/agents/developer.md`; the `gebouwd` proof of `pnpm docs:status` and `pr:verify` read `requiredChecks` and then also ask for `check-core`.

## Out of scope

A check that tests every "Enforced by" line against an existing mechanism (roadmap item); making the diff guard mandatory (waits for the GitHub App, ADR 0045); cognitive complexity with a plugin.

## Test plan

Table tests per AC: the ruleset test reads `requiredChecks` and the workflows; an ESLint fixture at 15 and 16; role gate tests per role (developer, main session, architect, tester) for spec new, changed, deleted, back to main, back to `voorstel`, test new and changed, via Edit. Every negative test fails on the current code (R-PRIN-04).

## Open questions

None. The owner made the choices for AC-2, AC-4 and the independent review (R-ROLE-05) on 3 November 2026 (ADR 0068).
