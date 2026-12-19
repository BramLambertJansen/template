---
status: proposed
namespace: frictie
template: mini
---

# Friction record: refusals per rule, retries and the stop rule

## Goal

One local command, `node scripts/kit/frictie.mjs`, prints in at most 15 lines the role-gate refusals of a branch per rule
and role, the retries that went through after a refusal (labelled "candidate") and every refusal that occurred three
times or more (the stop rule of `opleveren`), so the numbers can go into the `## Retro` heading of the PR
(framework-refactor D28, §4 step 2, B10; ticket 04, built on spec `refusal-rule-id`). The name `frictie.mjs` is the one
D28 and the tickets use.

## Roles and who sees what

n/a — a local kit script for the main session and the owner; no app users. It reads only the metrics files under
`<git common dir>/agent-meting` (or `METING_DIR`) and writes nothing; no network, no `gh`.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — no routes.

## Copy the shape of

- `scripts/kit/meting-schaduw.mjs` — a pure overview over the metrics directory for one record kind, filtered by branch, with
  a separate text function
- `rails/hooks/lib/meting.mjs` — `opslagmap` for the directory and `branch` for the current branch
- `test/hooks/meting.test.ts` — a temporary metrics directory with fixture lines

## Acceptance criteria

Definitions used below. A **refusal** is a `Refusal` line (spec `refusal-rule-id`) with fields `s`, `b`, `a`, `k`, `r`. A
**candidate** is a refusal for which a later `PreToolUse` line in the same session file, with the same role `a` and key
`k`, has a `PostToolUse` or `PostToolUseFailure` line with the same `id` (the retry went through); each refusal counts at
most once. A **stop row** is a combination of rule `r`, role `a` and key `k` with three or more refusals on the branch.

- **frictie/AC-1** — `frictie(dir, branch)` in `scripts/kit/frictie.mjs` returns, for the lines whose `b` equals `branch`:
  the number of refusals, the refusals per rule and role sorted by count (high first), then rule, then role; the
  candidates (rule, role, key) in time order; and the stop rows (rule, role, key, count) sorted by count. A line that is
  not valid JSON, has another `e`, or misses `r`, `a` or `k` is ignored. A missing directory gives zero everywhere. Test:
  `test/scripts/frictie.test.ts` (new)
- **frictie/AC-2** — A fixture event log with all three cases gives the expected result: refusals of two rules by two
  roles; a refusal followed by a passed retry with the same role and key (one candidate); a refused retry and a retry by
  another role or with another key (no candidate); one rule, role and key refused three times (one stop row) and one
  twice (no stop row); lines of another branch do not count. Test: `test/scripts/frictie.test.ts` (new)
- **frictie/AC-3** — `frictieTekst(result, branch)` prints at most 15 lines, in this form (a section without rows is left
  out; each section shows at most the number of rows given and then one line `  … <n> more`):

  ```text
  frictie <branch>: <n> refusals, <c> candidates, <s> stop
  per rule and role:
    <rule> <role>: <n>                      (at most 4 rows)
  candidates (a retry that went through after a refusal):
    <rule> <role> <key>                     (at most 2 rows)
  stop rule (same refusal 3 times or more):
    <rule> <role> <key>: <n>                (at most 2 rows)
  ```

  A test with many rules, candidates and stop rows proves the 15-line limit and the `… <n> more` lines; without refusals
  the output is the single header line. Test: `test/scripts/frictie.test.ts` (new)
- **frictie/AC-4** — The command reads only the local metrics directory: `opslagmap(cwd, env)` (so `METING_DIR` works);
  `--branch <name>` picks the branch, otherwise the current branch (`branch` of `rails/hooks/lib/meting.mjs`); `--help`
  prints a short explanation that the numbers are for the `## Retro` heading and that candidates are only candidates;
  an unknown option or `--branch` without a value exits 1 with one line on stderr. It starts no other process and makes
  no network call. Test: `test/scripts/frictie.test.ts` (new)
- **frictie/AC-5** — `docs/operations/agent-doorloop.md` ("Metingen lezen") names the command, what it counts and that
  the output goes into the `## Retro` heading. Test: `test/scripts/frictie.test.ts` (new)

Out of scope: filling the `## Retro` heading (ticket 06), the `Signals` block (ticket 22), a `pnpm` script (that would
change `package.json`), splitting rule groups, and a `tool_use_id` on the `Refusal` line (the candidate rule does not need
it: it matches the later `PreToolUse` by role and key and its outcome by `id`).

## Reuse and UX

n/a — no UI; the output form is fixed in AC-3.

## Data changes (with grants)

n/a — no database; reads the local metrics log only.

## Open questions

- **OV-1** — Name: keep `frictie.mjs` (D28 and tickets 04 and 06 use it) or an English `friction.mjs` (R-CODE-10).
  Recommendation: keep `frictie.mjs`, so the plan, the tickets and the script agree; the English conversion renames it
  with the rest.
- **OV-2** — Branch scope: one branch at a time, because the numbers go into one PR. Recommendation: as written; a whole
  directory overview stays with `pnpm meting`.
