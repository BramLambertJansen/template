---
status: approved
namespace: compacte-kennisbasis-rails
model: sonnet
---

# Compact knowledge base: rails

## Goal

Rails for [ADR 0063](../adr/0063-compacte-kennisbasis-en-lichtere-werkstraat.md) in three critical build PRs with
owner review: PR 2, 6a, 6b. Until the merge, main determines the permissions (ADR 0046 point 8). The cases of point 7 are here.

## Roles and who sees what

The owner merges and adjusts `.claude/settings.json`; the tester tests first, the developer builds.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no route, permission or error code.

## Integration

n/a — no external service; the rails check documents, the role gate and the workflow checks in the repo itself.

## Copy the shape of

No account management path from `docs/golden-path.md` fits (workflow, no UI).

- `test/rails/document-state-a4.test.ts` — table tests per transition.
- `test/hooks/role-gate-indirect-writes.test.ts` — real payloads.

## Reuse and UX

- Components, states, focus: n/a — no UI.
- Text: a new message names the file and line and a framework § or R-id, not an ADR.

## Acceptance criteria

**PR 2 — archive, references, budget**

- **compacte-kennisbasis-rails/AC-1** — Withdrawn by ADR 0089 points 5 and 7 (`check-document-status` and the ADR archive are gone). Was: `document-status` is green for a byte-equal `git mv` of a superseded or withdrawn
  ADR to `docs/adr/archief/`; red for a changed byte, an `geaccepteerd` ADR, another rename, a move back or
  a new file in `archief/` (`verifyAdrWeg`, `verifyGeenRename`, `verifyDocument`, `decideTransition`).
- **compacte-kennisbasis-rails/AC-2** — Every change or deletion in `archief/` gives `a4`, also in the role gate (`documentKind`).
  Test: `test/rails/archive-document-state.test.ts`
- **compacte-kennisbasis-rails/AC-3** — A number in both directories is red; `feiten adr` counts both for the next number and
  by default shows only `docs/adr/` (`adrs`, `markdownFiles`, `adrFiles`). Test: `test/rails/archive-check-docs.test.ts`
- **compacte-kennisbasis-rails/AC-4** — `vervangen door NNNN` and links (`linkViolations`) resolve to `archief/`, also relatively
  from `archief/`; a path that does not exist is red. Test: `test/rails/archive-check-docs.test.ts`
- **compacte-kennisbasis-rails/AC-5** — `check-docs` checks a spec under `docs/template/specs/` for AC traceability
  ([ADR 0089](../adr/0089-templateregime.md) point 4). As long as `check-document-status` exists (until ADR 0089 point 5),
  `documentKind` recognizes that directory as a spec, and a byte-equal `git mv` to it is only green for a spec on `voorstel`; a
  withdrawn spec then goes to `docs/specs/archief/` ([ADR 0080](../adr/0080-specarchief-en-bouwvorm.md)).
  Test: `test/rails/archive-check-docs.test.ts`
- **compacte-kennisbasis-rails/AC-6** — `framework §N` or `framework.md §N` with N outside §1–§12 and §11a is red, except in
  `docs/adr/` and `archief/` (unchangeable; the anchors stay). Test: `test/rails/archive-check-docs.test.ts`
- **compacte-kennisbasis-rails/AC-7** — A backtick path in `docs/framework.md` that does not exist is red unless directly behind it
  `(nog niet gebouwd)` stands; that marker at an existing path is red too. Test: `test/rails/archive-check-docs.test.ts`
- **compacte-kennisbasis-rails/AC-8** — Red: an R-id in `.claude/rules/*` that is not literally in the rulebook, and a
  duplicate R-id in the rulebook. Without R-ids green. Test: `test/rails/archive-check-docs.test.ts`
- **compacte-kennisbasis-rails/AC-9** — Red (1 KB = 1024 B; baseline with the current overruns): `AGENTS.md` > 100 lines or 9 KB,
  `CLAUDE.md` > 50 lines, growth of or a too generous value in the baseline. Chapter, rulebook, spec and ADR are a metric
  (leesbudget/AC-1 and AC-3, ADR 0065). Test: `test/rails/knowledge-base-budget.test.ts`
- **compacte-kennisbasis-rails/AC-10** — Withdrawn by ADR 0134 (the roadmap gate that looked up an ADR is gone). Was: `heeftAdr` and `mandate-follow-up-docs.test.ts` (fallback path, reason in the PR;
  owner decision 2026-10-30) also find an ADR in `archief/`.

**PR 6a — role gate (ADR 0063 point 7)**

- **compacte-kennisbasis-rails/AC-11** — Every case gives the same result as a write or delete action on the protected
  path itself (deny for a subagent on an existing test):
  Test: `test/hooks/role-gate-write-gaps.test.ts`

  | Kind | Cases |
  |---|---|
  | `find` | `-delete`, `-fprint f`, `-fprint0 f`, `-fprintf f x`, `-fls f` |
  | `awk`, `sort` | `awk '{print > "x"}' f`, `awk '{print >> "x"}' f`, `awk -i inplace '{}' f`, `sort -o f f` |
  | redirect | `cmd >f`, `>>f`, `>\|f` (noclobber override), `>&f`, `&>f`, `&>>f`, `2>f`, `3<>f`; fd duplication (`>&2`, `2>&1`, `>&-`) stays allowed |
  | directory | `find test -name x.test.ts -delete`, `find . -delete`, `rm -r test`, `rm -rf test`, `mv test x`, `cp -r x test`: counts for every path on or under the directory |

- **compacte-kennisbasis-rails/AC-12** — The role gate is not widened: every refusal from before the PR stays, and all existing
  attack tests stay unchanged and green. (An exemption for read commands was dropped; agents read with Read, Grep and
  Glob, a rule in `AGENTS.md` via PR 4.) Test: `test/hooks/role-gate-write-gaps.test.ts`

- **compacte-kennisbasis-rails/AC-13** — `werkstraat.mjs` gives the docs drift reminder only at Stop. Process part withdrawn
  by ADR 0103. Was: "`EVENTS` in `rails/hooks/lib/metrics.mjs` does not change in PR 6a and 6b (owner decision 2026-11-01)".
  Test: `test/hooks/workflow-drift-events.test.ts`

**PR 6b — mandate and label gone**

- **compacte-kennisbasis-rails/AC-14** — Changed by ADR 0100 (point 4: that `docs:decision`, `pr:label-gate`, `gateMarker` and the path mandate are
  gone was shown in the PR that removed them): `readAuthority` still reads an old registry with a decision record, and the record gives no rights
  (AC-15); `guard.yml` runs when a PR is opened, reopened, updated or marked ready, on no other
  event, and its job has no condition.
  Test: `test/hooks/task-mandate-gone.test.ts`, `test/scripts/guard-workflow-trigger.test.ts`
- **compacte-kennisbasis-rails/AC-15** — Per role, path and mode the same result as before the PR without a record, also for a path
  with a mandate record before the PR (the `Taakmandaat:` allow and message disappear):
  Test: `test/hooks/task-mandate-gone.test.ts`

  | Role | Path | Outside maintenance | In maintenance |
  |---|---|---|---|
  | main session | `altijdVragen` / other `voorReview` | ask / ask | ask / message |
  | developer | `altijdVragen` / other `voorReview` | deny / deny | deny / message |
  | main session, developer | other gate | message | message |
  | tester, reviewer, unknown | gate | as before the PR | as before the PR |

  Tests, migrations, generated files and `jsonGates` keep their own result. Also as now: deny for a developer who
  writes `goedgekeurd`/`geaccepteerd`; `gebouwd` only by the main session and the architect (ADR 0095); the A4 base from main, also after Bash; the UI message;
  `readRegistry`; `permissions.ts`, `app.ts`, `new:resource` and the golden path.
- **compacte-kennisbasis-rails/AC-16** — Withdrawn by ADR 0089 point 5 (the diff guard is gone). Was: The diff guard does
  not depend on a label: `transition` if the author is an approver, otherwise an APPROVED from a non-author on the head SHA.
- **compacte-kennisbasis-rails/AC-17** — Refused for every role at `gh pr create` and `gh pr edit`: `-l x`, `--label x`,
  `--label=x`, `--add-label x`, `--add-label=x`, `--remove-label x`, `--remove-label=x`; also `gh pr review` and labels, reviews
  and statuses via the API. Unchanged: `gh issue create` (the lesson form and the question to the owner from ADR 0059,
  `test/hooks/role-gate-lesson.test.ts`) and read filters such as `gh pr list --label x`. Test: `test/hooks/role-gate-label.test.ts`
- **compacte-kennisbasis-rails/AC-18** — A changed or deleted mandate test: the role gate refuses every subagent. Process, not a test: the PR names it with
  owner approval. Test: `test/hooks/task-mandate-gone.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Status without a lane, after 6b | Refused: no records (ADR 0063 point 5) | n/a |
| New gap found in a review | New test at AC-11, via a rails PR | n/a |

## Also affects

- PR 2: `check-document-status.mjs`, `document-state.mjs`, `check-docs.mjs`, `facts.mjs`, `check-roadmap.mjs`,
  `mandate-follow-up-docs.test.ts`, framework §10.
- PR 6a: `rails/hooks/lib/shell.mjs`, `rolhek.mjs`, `werkstraat.mjs`, `test/hooks/`, framework §8.
- PR 6b: `document-decision.mjs`, `pr-gate-label.mjs`, `diff-guard.mjs`, `ratchet.mjs`, `document-status.mjs`, mandate branches in
  `check-document-status.mjs`, `check-roadmap.mjs`, `task-authority.mjs` and `authority-context.mjs` (the modules, the
  non-record part of `canRecordStatus`, the A4 base and the refusal of owner statuses stay), `KRITIEK` in `lane.mjs`,
  `check-docs`, `guard.yml`, `package.json`, `.claude/decisions.json`, `gateMarker` in `.claude/gates.json` (owner);
  mandate tests removed only with owner approval. Docs: `AGENTS.md`, framework §8/§10, `docs/operations/agent-walkthrough.md`, skill
  `opleveren`, `.github/pull_request_template.md`, `CHANGELOG.md`.
- Checks: `check-docs`, `document-status`, `gate:fast`; not `check:migrations`, `check:secdef`, `test:db`/policies,
  `test/security/resources.ts` or permission tests.

## Out of scope

Rulebook, instructions, moving (PR 3–5), `.claude/settings.json`, roadmap, GitHub App.

## Test plan

Per AC a tagged table test in `test/rails/` or `test/hooks/`; red first. Full CI per build PR.

## Open questions

None.
