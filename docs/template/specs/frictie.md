---
status: approved
namespace: frictie
template: mini
---

# Friction record: refusals per rule, retries and the stop rule

## Goal

One local command, `node scripts/kit/friction.mjs`, prints in at most 15 lines the role-gate refusals of a branch per rule
and role, the retries that went through after a refusal (labelled "candidate") and every refusal that occurred three
times or more (the stop rule of `opleveren`), so the numbers can go into the `## Retro` heading of the PR
(framework-refactor D28, §4 step 2, B10; ticket 04, built on spec `refusal-rule-id`). Its first name, the one
D28 and the tickets use, was `frictie.mjs`.

## Roles and who sees what

n/a — a local kit script for the main session and the owner; no app users. It reads only the metrics files under
`<git common dir>/agent-meting` (or `METRICS_DIR`) and writes nothing; no network, no `gh`.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — no routes.

## Copy the shape of

- `scripts/kit/meting-schaduw.mjs` (withdrawn) — a pure overview over the metrics directory for one record kind, filtered by branch, with
  a separate text function
- `rails/hooks/lib/metrics.mjs` — `storageDir` for the directory and `branch` for the current branch
- `test/hooks/metrics.test.ts` — a temporary metrics directory with fixture lines

## Acceptance criteria

Definitions used below. "Later" and "next" mean a higher line number in the same session file (`<s>.jsonl`), never `t`:
the role gate and the metrics hook run as separate hook groups, so the refused call's own `PreToolUse` line can land
before or after its `Refusal` lines.

- A **refusal** is a `Refusal` line (spec `refusal-rule-id`) with `r`, `a`, `k` and `b` as strings, counted when `b` is
  the branch. One refused call with several deny reasons gives one refusal per reason; the header says so.
- A **candidate** is a refusal with a non-empty key other than `buiten-repo` for which one of the next three `PreToolUse`
  lines of the same role `a` (skipping the first following one with the same key and no Post line: the refused call
  itself) has the same key `k`, a tool other than `Read`, `Grep` or `Glob` (reading cannot redo a
  refused action), and a `PostToolUse` or `PostToolUseFailure` line with its `id` (the retry went through). One passed
  retry closes every earlier refusal of the same session, role and key that it qualifies for, and each refusal counts at
  most once. The refused call itself never counts: it has no `PostToolUse`. Known limit: a Bash key is only a prefix
  (`git push`), so a nearby passed call with the same prefix counts; that is why it is only a candidate.
- A **stop row** is a combination of rule `r`, role `a` and key `k` with three or more refusals on the branch, across
  sessions and regardless of passed calls in between: a signal for the stop rule of `opleveren`, not proof of "three
  times in a row".

- **frictie/AC-1** — `frictionOf(dir, branch)` in `scripts/kit/friction.mjs` returns the number of refusals, the refusals per
  rule and role sorted by count (high first), then rule, then role; the candidates (rule, role, key) in the order of `t`,
  ties broken by session file name and line number; and the stop rows (rule, role, key, count) sorted by count, then
  rule, role, key. It reads per line type: `Refusal` needs `r`, `a`, `k`, `b` as strings; `PreToolUse` needs `a`, `k`,
  `tool` and `id`; `PostToolUse` and `PostToolUseFailure` need `id`; a line that is not valid JSON, misses a needed field
  or has another `e` is ignored. The branch filter applies only to `Refusal` lines; retries are matched within the same
  session file. A missing directory (or `storageDir` null) gives zero everywhere;
  events without a session id do not count (retro/AC-7). Test: `test/scripts/friction.test.ts`
- **frictie/AC-2** — A fixture event log gives the expected result for each case: refusals of two rules by two roles; a
  refusal followed by a passed retry with the same role and key (one candidate), with the refused call's own
  `PreToolUse` written after its `Refusal` line; one refused call with two reasons followed by one passed retry (two
  refusals, two candidates); a refused retry, a passed retry by another role, with another key, or beyond the next three
  `PreToolUse` lines of that role (no candidate); a refusal with key `''` followed by a passed call with key `''` and a
  refused Edit followed by a passed `Read` of the same path (no candidate); one rule, role and key refused three times (one
  stop row) and one twice (no stop row); `Refusal` lines of another branch do not count. Test:
  `test/scripts/friction.test.ts`
- **frictie/AC-3** — `frictionText(result, branch)` prints at most 15 lines, in this form (a section without rows is left
  out; each section shows at most the number of rows given and then one line `  … <n> more`, where `<n>` is the number of
  rows not shown). Test: `test/scripts/friction.test.ts`

  ```text
  frictie <branch>: <n> gate refusals (one per reason), <c> candidates, <s> stop rows
  per rule and role:
    <rule> <role>: <n>                      (at most 4 rows)
  candidates (a retry that went through after a refusal):
    <rule> <role> <key>                     (at most 2 rows)
  stop rule signal (same refusal 3 times or more):
    <rule> <role> <key>: <n>                (at most 2 rows)
  ```

  An empty key prints as `(no key)`. A test with many rules, candidates and stop rows proves the 15-line limit and the
  `… <n> more` lines; without refusals the output is the single header line.
- **frictie/AC-4** — The command reads only the local metrics directory: `storageDir(cwd, env)` (so `METRICS_DIR` works;
  null gives the zero header and exit 0); `--branch <name>` picks the branch, otherwise the current branch (`branch` of
  `rails/hooks/lib/metrics.mjs`); `--help` prints a short explanation: the numbers are for the `## Retro` heading,
  candidates are only candidates, a stop row is a signal, and these are role-gate refusals, not the upper bound of
  `pnpm metrics`. An unknown option or `--branch` without a value exits 1 with one line on stderr. A static test on the
  source finds no import of `node:child_process`, `node:net`, `node:http`, `node:https` or `node:dns` and no `fetch(`.
  Test: `test/scripts/friction.test.ts`
- **frictie/AC-5** — `docs/operations/agent-walkthrough.md` ("Reading measurements") names the command, what it counts, that the
  output goes into the `## Retro` heading, and how its gate refusals differ from the refusals (upper bound) of
  `pnpm metrics --pr-tabel`. Test: `test/scripts/friction.test.ts`

Out of scope: filling the `## Retro` heading (ticket 06), the `Signals` block (ticket 22), a `pnpm` script (that would
change `package.json`), splitting rule groups, and a `tool` or `tool_use_id` field on the `Refusal` line (that changes a
gate path; the window, the excluded keys and the excluded read tools keep false candidates low without it).

## Reuse and UX

n/a — no UI; the output form is fixed in AC-3.

## Data changes (with grants)

n/a — no database; reads the local metrics log only.

## Open questions

- **OV-1** — Name: keep `frictie.mjs` (D28 and tickets 04 and 06 use it) or an English `friction.mjs` (R-CODE-10).
  Recommendation: keep `frictie.mjs`, so the plan, the tickets and the script agree; the English conversion renames it
  with the rest.
- **OV-2** — Branch scope: one branch at a time, because the numbers go into one PR. Recommendation: as written; a whole
  directory overview stays with `pnpm metrics`.
