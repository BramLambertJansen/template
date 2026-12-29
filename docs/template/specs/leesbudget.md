---
status: approved # #452
namespace: leesbudget
---

# Reading budget per layer

## Goal

Agents read per task only what is needed, and the template can keep growing without limits freezing, documents swelling unnoticed or norms dropping out unnoticed ([ADR 0064](../adr/0064-leesbudget-per-laag.md) points 2, 4 and 7; [ADR 0065](../adr/0065-grenzen-als-meting.md)).

## Roles and who sees what

n/a — rails and instructions for agents and the owner; no app users.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/check-docs.mjs` — `budgetViolations` (key with value, ratchet on overruns)
- `scripts/kit/reading-path.mjs` — `SCENARIOS` and `leespad()`

## Reuse and UX

n/a — no UI. Output is text from `check-docs`, `facts.mjs`, `pnpm reading-path` and `pnpm metrics`.

## Acceptance criteria

Rails PR:

- **leesbudget/AC-1** — `check-docs` gives a violation only for `AGENTS.md` (9 KB, 100 lines) and `CLAUDE.md` (50 lines); an existing overrun is in the baseline (ratchet). For a chapter of `docs/framework.md` (heading `## <n>.` with `<n>` a number, also §13 and beyond, with an optional letter such as `11a` or `8a`), the total of `framework.md`, a spec and an ADR, `check-docs` no longer gives a violation; their budget entries disappear from `.kit/baseline.json`. The anchor check (rule 8) allows chapters above §12; the anchors §1–§12 stay mandatory.
  Test: `test/rails/reading-budget.test.ts`
- **leesbudget/AC-2** — From 85 % of a limit from AC-1 (threshold `ceil(0,85 × grens)`; the limit itself is not a violation) `check-docs` reports "let op: <eenheid> at <n> % of the limit; move to a lower layer" without a violation and without another exit code; the notice is in the output of `pnpm ratchet` and `pnpm reading-path`. `scripts/kit/ratchet.mjs` gets a channel for notices for this.
  Test: `test/rails/reading-budget.test.ts`
- **leesbudget/AC-3** — `pnpm reading-path` counts chapter 8 of `docs/framework.md` and its letter subchapters plus the text before the first `## ` heading, shows per scenario the target (nieuwe-feature ≤ 50 KB) and the warning threshold (88, 34 and 22 KB; recalibrated in meting-stuurt, ADR 0070 point 4), and shows as a measurement against their target value: each chapter (12 KB), the total of `framework.md` (40 KB), specs (10 KB), ADRs (6 KB), rules (60 lines) and skills (200 lines); per kind the number above the target value and the five largest, so that the output stays bounded. Operations docs are listed without a target value. When "let op" appears, [meting-stuurt/AC-1](meting-stuurt.md) follows (difference with the base); never a violation or another exit code.
  Test: `test/rails/reading-budget.test.ts`
- **leesbudget/AC-4** — `node scripts/kit/facts.mjs hoofdstuk <n>` prints the text before the first `## ` heading and that chapter, from its heading to the next `## ` heading, for `hoofdstuk 8` also 8a, 8b and so on (equal to what `pnpm reading-path` counts); an unknown chapter gives an error message and exit 1.
  Test: `test/rails/reading-budget.test.ts`
- **leesbudget/AC-5** — Growth test: a chapter of 20 KB, a framework of 60 KB, a new §13, a spec of 50 KB and an ADR of 9 KB give no violation, but do give "let op" in `leespad`; `AGENTS.md` above 9 KB or 100 lines and `CLAUDE.md` above 50 lines are red.
  Test: `test/rails/reading-budget.test.ts`
- **leesbudget/AC-6** — Shrinkage: superseded by [krimp-op-normen](krimp-op-normen.md) (ADR 0067). The byte threshold (more than 20 % and at least 1 KB relative to `git merge-base origin/main HEAD`, per binding document `docs/framework.md`, `AGENTS.md`, `CLAUDE.md`, `.claude/rules/*`, `docs/dod.md`; deleting counts as 100 %, a rename against the old file, a new document not) stays; the inventory is in `docs/normen-vervallen.md` per krimp-op-normen/AC-3, and a heading `Normeninventaris` in another file no longer counts. This violation never goes into the baseline.
  Test: `test/rails/reading-budget.test.ts`
- **leesbudget/AC-7** — `pnpm metrics --trend` reads the last twenty merged PRs (via REST: one `gh api …/pulls?state=closed`, the twenty newest by `merged_at`) and reports "let op: <maat> rose" if the average over the last ten is a real step higher than over the ten before (threshold: meting-stuurt/AC-2), per measure: CI red runs (via REST: the runs of the head branch from the opening of the PR to its merge) and review rounds (local metrics data; without data "onbekend", never 0). Fewer than twenty PRs gives "too little data". No exit code; never measures more than twenty PRs.
  Test: `test/rails/reading-budget.test.ts`

Instructions PR:

- **leesbudget/AC-8** — Framework §9 holds the rules from ADR 0065 and ADR 0064 points 2, 4 and 7 as R-ids (without the retention period of metrics: ticket 28 of the refactor plan), R-DOC-01 names target values instead of limits, and R-TEST-02 the rule about text tests; `.claude/rules/*` follow verbatim. The skill `opleveren` names a "let op" from AC-7 in the delivery. The shrinkage rule (R-DOC-07) follows [krimp-op-normen](krimp-op-normen.md) since ADR 0067.
  Test: `test/rails/reading-budget-instructions.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Text before the first `## ` heading | goes along with `hoofdstuk` and `leespad` | n/a |
| Chapter `11a` or `8a` | own unit in the measurement; `leespad` counts `8a` with §8 | n/a |
| Existing overrun `AGENTS.md`/`CLAUDE.md` | in the baseline; growth red, shrinkage asks for `ratchet:update` | n/a |
| Exactly the threshold or exactly the limit | threshold: notice; equal to the limit: no violation | n/a |
| New binding document or move to another binding document | shrinkage counts per file; moved norms are listed as `oud → R-id` in `docs/normen-vervallen.md` (krimp-op-normen/AC-3) | n/a |
| Fewer than twenty merged PRs | `meting --trend`: "too little data" | n/a |
| Binding document deleted or renamed | deleting counts as 100 % shrinkage; a rename counts as a move; shrinkage counts against the old file | n/a |
| Shrinkage in steps below 20 % | not caught; known gap, roadmap item in the rails PR (R-DOC-02) | n/a |

## Also affects

`test/rails/knowledge-base-budget.test.ts` (cases for framework, spec and ADR become notice cases; no cases removed), `test/rails/metrics-key-figures-reading-path.test.ts`, `scripts/kit/ratchet.mjs`, `scripts/kit/metrics.mjs`, `.github/workflows/ci.yml` (full history for AC-6), the fixed option list of the role gate for `pnpm metrics` (`--trend`, ADR 0064 point 5), `.kit/baseline.json`, spec compacte-kennisbasis-rails AC-9. The byte limits in `test/rails/review-checklists.test.ts` stay (ADR 0064 point 6).

## Out of scope

Splitting `docs/operations/agent-walkthrough.md` (remaining item), the rulebook in separate files, red checks on chapter, rulebook, specs, ADRs, rules, skills, operations docs or reading-path scenarios (ADR 0065).

## Test plan

Table tests in `test/rails/reading-budget.test.ts` for AC-1 through AC-7 with fixtures (AC-7 with a fixed PR table); docs tests (structure) for AC-8. The rails PR names the current size per chapter and the baseline entries that disappear.

## Open questions

- **OV-1 ✅ decided** — Hard limits only on `AGENTS.md` and `CLAUDE.md`, the rest target values (ADR 0065); recalibration when closing a roadmap phase.
- **OV-2 ✅ decided** — Quality threshold over ten PRs against the ten before (owner, 2026-11-02).
