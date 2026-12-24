---
status: approved
namespace: ci-bewijs
---

# CI and runner evidence: lesson bundle C (#683, #758, #961)

## Goal

Fewer errors that slip through towards production. A review of work that touches `db/`, `test/security/` or `e2e/`
no longer ends on "approved" without runner evidence or a reservation (#683, with exactly those paths). The hook tests the
form of the evidence and the sha, not whether the check really ran green: it is an incentive to give evidence, not enforced
evidence. CI runs `gate:slow` on every PR except a docs-only one (spec `docs-lane`), and that is the real evidence. The secrets job on `main` no longer turns red because of someone else's branch (#758). A red
`gate:slow` also shows the failing test with `pnpm pr:log <nr>` (#961).

Measured on `d25dbf8`:

- `reviewerStop` in `rails/hooks/lib/werkstraat.mjs` only tests the heading `## Bevindingen`. A report
  "Geen blokkerende bevindingen" on a diff in `db/` passes, even without anyone having run `pnpm test:db`.
- The job `secrets` in `.github/workflows/ci.yml` runs `betterleaks git` without `--log-opts` on every event except
  `pull_request`, so over all fetched refs (`fetch-depth: 0`). A leftover branch with a rejected commit
  turned `main` red four times on 15 November (#758).
- `pnpm pr:log 967` fetches the logs of the red jobs in the cloud, also of `gate:slow (ui:check 1/2)`. The core problem
  of #961 is therefore solved by ADR 0102. The excerpt shows 15 lines before every `##[error]`. For vitest the
  failing test is not in there (only `1 failed`), and for `ui:check` only output from compose. `pnpm pr:verify` does not
  mention `pnpm pr:log` on red.

## Roles and who sees what

- **Reviewer subagent:** gets the block from AC-1 when it closes a report on a diff that touches `db/`, `test/security/`
  or `e2e/`, without runner evidence or a reservation. It does not run the runner checks: it only reads.
- **Main session:** gives the reviewer the runner output or the CI evidence on the head, or puts the reservation with the
  terminal block in the PR. On red CI `pnpm pr:verify` points to `pnpm pr:log <nr>` (AC-7).
- **Owner:** runs the terminal block in case of a reservation. They approve this PR and merge it. It is critical work:
  `rails/hooks/**`, `.github/**` and `scripts/kit/pr-log.mjs` have `besluit-pr`.
- **Tester:** writes the tests of AC-1 through AC-8 before the build. It is risk work, because it touches the safeguards themselves.

## Data changes (with grants)

n/a — no table and no migration; the changes are in a hook, the CI workflow and scripts (see "Reuse and UX").

## Routes and error codes

n/a — no API route; the messages of hook and scripts are in "Reuse and UX".

## Integration

n/a — no external service of the app: `pnpm pr:verify` and `pnpm pr:log` read GitHub via the `gh` CLI of the development environment (R-SEC-09), outside the integration pattern of ADR 0077; the calls are in "Reuse and UX".

## Copy the shape of

- `test/hooks/werkstraat.test.ts`: `fakeDeps` and the reviewer test around `subagentStop`.
- `test/rails/ci-scan.test.ts`: `runBlock()` and `scan(event)` for the job `secrets`.
- `test/scripts/ci-loguittreksel.test.ts`: `log()` and `bereik()` for `foutUittreksel`.

## Reuse and UX

No UI. Changes:

1. **`rails/hooks/lib/werkstraat.mjs`:** `reviewerStop(payload, deps)`. `subagentStop` passes `deps` on.
   - Runner paths: every file from `deps.changed()` that starts with `db/` or `test/security/` asks for `pnpm test:db`. Every
     file that starts with `e2e/` asks for `pnpm ui:check`. Order in messages: `pnpm test:db`, then `pnpm ui:check`.
   - Without `## Bevindingen` the existing block stays. With the heading and without a requested check: `{}`, as now.
   - With the heading and a requested check the report passes if one of two forms is in it:
     - **Runner evidence:** per requested check a line that matches
       `^\s*(?:[-*]\s+)?Runnerbewijs: (pnpm (?:test:db|ui:check)) groen op ([0-9a-f]{7,40})\b` (flag `m`). The sha
       starts the output of `git rev-parse HEAD` (via `deps.run`). If `git rev-parse` fails, no evidence line
       counts at all.
     - **Reservation:** the text `goedgekeurd onder voorbehoud van runnerchecks`, and every requested check is literally
       inside a code block (between two lines that start with three backticks) in the report: the terminal block for
       the owner.
   - A report with a valid line `Verdict: blocked <sha>` or `Verdict: spec only` approves nothing and skips this check
     (reviewer-verdict/AC-4). Every report that passes here still needs its verdict line (reviewer-verdict/AC-2).
   - Otherwise a block follows with literally this reason, `<checks>` separated by `, `:
     `Reviewer: the diff touches db/, test/security/ or e2e/ and the report has no runner evidence (lesson #683). Put per check a line "Runner evidence: <check> green on <sha of HEAD>" (output or CI evidence from the main session), or write "approved subject to runner checks" with the checks in a code block: the terminal block for the owner. Asked: <checks>.`
2. **`.github/workflows/ci.yml`**, job `secrets`: the branch for every event except `pull_request` gets
   `--log-opts "HEAD"`. Then that branch only scans the history of the checked-out commit, so on `main` it scans `main`. The
   PR branch stays `origin/main..HEAD`. The comments in the job and at the top of the file follow, and so does the header of
   `test/rails/ci-scan.test.ts`.
3. **`scripts/kit/pr-log.mjs`**, `foutUittreksel`: error markers.
   - An error marker is a line that, without timestamp and without ANSI color codes (`/\x1b\[[0-9;]*m/g`), matches
     `^\s*(?:FAIL\s|×\s|✘\s|not ok \d|\d+\) \[[^\]]+\] › )`. That way it recognizes vitest (`FAIL`, `×`), Playwright (`✘`,
     `1) [chromium] › …`) and TAP (`not ok 3`).
   - The markers that do not fall in a window of a `##[error]` come first, in the order of the log, as
     their line without timestamp; the ANSI codes stay. There are at most 20 of them. "In a window" means in
     a window before the cutoff at 120 lines.
   - After the markers follows a line `…`, and then the existing excerpt: the windows, or without `##[error]` the
     last 30 lines. A marker that falls within those last 30 lines does not come first.
   - The limit of 120 lines and the count line apply to the whole. Without a marker the output stays the same as now.
4. **`scripts/kit/pr-verify.mjs`**: new export `roodMelding(nummer)` returns
   `CI is red; fix the cause and check the new commit (errors per red job: pnpm pr:log <nummer>)`.
   `volgChecks` gets the PR number and throws that message on red.
   `--watch` prints only changes (framework refactor ticket 13), through two pure exports on the result of `checkProgress`:
   - `watchRound(previous, progress)` returns `{ states, lines }`: `states` is a `Map` from check to state for the next round,
     `previous` that of the round before (an empty `Map` before the first). The name of a check is the text before the last
     `: ` of its line, the state the text after it. As long as `progress.state` is `pending`, every state other than `success`
     is `pending` (also `neutral` of CodeQL while its analysis runs); otherwise `missing`, `queued`, `in_progress`,
     `waiting`, `requested` and `pending` are `pending` and every other state keeps its text. `lines` holds `<check>: <state>` for each
     check whose state differs from `previous`, in the order of `progress.lines`; a check that is not in `previous` counts as `pending`.
   - `resultLine(progress)` returns `Result: success (<n> required checks)` with the number of lines, `Result: failure`, or
     `Result: pending (<checks>)` with the checks that are not `success`, separated by `, `.
   - `volgChecks(ronde, deps)` is exported; `deps` (`{ read, wait, now, print }`, by default `checkRuns`, 10 s, `Date.now`,
     `console.log`) makes the loop testable without waiting. With `--watch` it prints the heading once, the lines per round and
     the result line once at the end, also at the deadline. A guard that stops the run prints no result line. The errors,
     exit codes, guards per round, interval and deadline do not change.
   - Without `--watch` the output stays as it is: the heading and the whole block.
5. **Docs:**
   - `docs/operations/agent-doorloop.md`, at the review package: which runner evidence the main session passes along and what the hook
     tests. Not in `docs/operations/review-checklists.md`: that doc is at its limit of 4600 bytes.
   - `docs/template/specs/ci-log.md`, point 7: a reference to ci-bewijs/AC-5 and AC-6.
   - `docs/operations/recepten.md`: no change, because the row `pnpm pr:log <nr>` is already there.
   - A changelog fragment.

## Acceptance criteria

New behavior fails on `main` on an `expect`, not at load time. You load a new export dynamically as `unknown`
and read it with `Reflect.get`, as in `test/hooks/meting.test.ts`; the test starts with
`expect(typeof <export>).toBe('function')`.

- **ci-bewijs/AC-1** — Given a reviewer report with `## Bevindingen` and `Geen blokkerende bevindingen`, and a
  diff with `db/migrations/x.sql` (example), when `subagentStop` runs, then it blocks with the reason from "Reuse and UX"
  point 1 and `Gevraagd: pnpm test:db`. With `e2e/a.spec.ts` (example) added the reason ends in `Gevraagd: pnpm test:db, pnpm ui:check`.
  With only `test/security/resources.ts` it is `Gevraagd: pnpm test:db`. Not with a valid `Verdict: blocked <sha>` or
  `Verdict: spec only` (reviewer-verdict/AC-4). Test: `test/hooks/werkstraat-runnerbewijs.test.ts`
- **ci-bewijs/AC-2** — Given the same diff with `db/` and HEAD `abcdef1234…`, when the report contains
  `Runnerbewijs: pnpm test:db groen op abcdef1`, then `{}`. With a different sha, a sha of 6 characters, or a
  failing `git rev-parse`, it blocks. With `db/` and `e2e/` and only an evidence line for `pnpm test:db` it blocks
  as well. The evidence line as a bullet (`- Runnerbewijs: …`) counts; in the middle of a sentence it does not. Test: `test/hooks/werkstraat-runnerbewijs.test.ts`
- **ci-bewijs/AC-3** — Given a diff with `db/` and `e2e/`, when the report contains `goedgekeurd onder voorbehoud van
  runnerchecks` and a code block with `pnpm test:db` and `pnpm ui:check`, then `{}`. If `pnpm ui:check` is missing from
  the code block (even if it is outside it), it blocks. Given only `src/a.ts` (example), then `{}` with only the heading,
  without `git rev-parse HEAD` via `deps.run`. Test:
  `test/hooks/werkstraat-runnerbewijs.test.ts`
- **ci-bewijs/AC-4** — Given the `run` block of the job `secrets`, when it runs with `EVENT` `push`,
  `merge_group` or `workflow_dispatch`, then betterleaks gets `--log-opts HEAD`. Every line with `betterleaks git` in the job
  has `--log-opts`. Test: `test/rails/ci-scan.test.ts`
- **ci-bewijs/AC-5** — Given a log with `FAIL  test/a.test.ts > x` (with ANSI color codes and timestamp) on line 10
  and a `##[error]` on line 80, when `foutUittreksel` runs, then first the line `FAIL  …` without timestamp, then
  `…`, then the window from line 65 through 80; the ANSI codes in the line at the front stay. A marker inside the
  window does not come first. Without a marker the result stays the same as ci-log/AC-3 and ci-log/AC-4. Test: `test/scripts/ci-loguittreksel.test.ts`
- **ci-bewijs/AC-6** — Given 30 marker lines far before a single `##[error]`, when `foutUittreksel` runs, then the
  first 20, `…` and the window. Given a log without `##[error]` with `  1) [chromium] › e2e/a.spec.ts:3:1 › t` on
  line 5 and `not ok 2 - x` on line 90 of 100, then that first line, `…` and the last 30 lines. Test:
  `test/scripts/ci-loguittreksel.test.ts`
- **ci-bewijs/AC-7** — `roodMelding(12)` returns literally
  `CI is red; fix the cause and check the new commit (errors per red job: pnpm pr:log 12)`. Test:
  `test/scripts/pr-verify-rood.test.ts`
- **ci-bewijs/AC-8** — Given `pr:verify` as a subprocess with a `gh` stub on `PATH`, when the PR is merged
  (`merged: true`, `merge_commit_sha` set), then both the normal path and `--zonder-werkmap` stop with exit 1 and a
  message that says the PR is merged, contains the merge SHA and says to start new work from `origin/main`. The merged
  check comes before the head/branch comparison. A closed PR that is not merged and any head or branch mismatch keep the
  existing message. Test: `test/scripts/pr-verify-merged.test.ts`
- **ci-bewijs/AC-9** — Given three rounds in which `gate:fast` goes from `queued` through `in_progress` to `success` and
  `gate:slow` stays `missing`, when `watchRound` runs on each with the `states` of the round before, then the lines are `[]`,
  `[]` and `['gate:fast: success']`. A check that goes from `success` back to `in_progress` gives `<check>: pending`;
  `CodeQL: neutral` in a pending round gives no line; a check with `failure` in the first round gives its line at once. `resultLine` gives the
  three forms. Test: `test/scripts/pr-verify-watch.test.ts`
- **ci-bewijs/AC-10** — Given `volgChecks` with `watch` and injected `deps`, when the checks go from pending to green in three rounds,
  then the heading once, one line per check and one `Result: success (<n> required checks)`; with a red check that line,
  `Result: failure` and the message of AC-7 as an error; past the deadline `Result: pending (<checks>)` and the existing error. A
  `bewaak` that throws gives no `Result:` line. `bewaak` still runs twice per round. Without `watch` the heading with the whole
  block and no `Result:` line. Test: `test/scripts/pr-verify-watch.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Reviewer in spec review mode on a PR that only touches a spec under `docs/` | No runner path, so only the heading | — |
| Worktree with a deleted file under `db/` | `deps.changed()` leaves out deleted files, so no requirement | — |
| Evidence line with uppercase letters in the sha | Does not count: only lowercase hex characters, as `git rev-parse` gives them | — |
| A secret on a branch without a PR | No longer reported in CI. The pre-commit scan stays, and R-SEC-06 requires secret scanning with push protection | — |
| Uncommitted change under `db/` with an evidence line on the sha of HEAD | Passes: the evidence applies to HEAD, not to the worktree. The review tests the committed state | — |
| Marker in a window that drops out because of the limit of 120 lines | Does not come first; the count line reports the omission | — |

## Also affects

- `test/rails/ci-scan.test.ts`: the test "bij %s alle gefetchte refs, zonder beperking" changes its expectation
  (R-TEST-02, reason: decision of the owner at #758).
- The hooks run from `main` (`.claude/hooks/`, anchor). AC-1 through AC-3 only work after the merge.
- Protected paths: `rails/**` and `scripts/**` (voorReview), `.github/**` (altijdVragen; the main session edits it with
  approval of the owner). Critical work, so the owner approves and merges.
- Renovate PR #967 changes the same job `secrets` on the lines of `mise-action`. Renovate rebuilds that PR itself on
  a conflict.

## Out of scope

- Letting the reviewer run runner checks itself. It only reads (R-ROLE-02).
- A CI check on the PR section Bewijs. The owner decided against it (OV-1): CI already runs `gate:slow` itself.
- Removing ANSI color codes from the whole excerpt.
- Requiring runner evidence for other paths, such as `src/web/`, `src/api/` or `*.int.test.ts`. #683 only names `db/`,
  `test/security/` and `e2e/`; a broader set is a new lesson.
- `.claude/agents/reviewer.md` and `docs/operations/review-checklists.md` (both at their byte limit): the message of the hook
  gives the reviewer the route.

## Test plan

Unit tests without network and without database. AC-4 runs the `run` block in the cage, like the existing test. The
rule "every `betterleaks git` has `--log-opts`" needs no cage. In addition `pnpm gate:fast` green locally, and
the CI result on the head of the PR.

## Open questions

- **OV-1 ✅ decided** — #683: a reviewer stop hook with runner evidence or a reservation. No CI check on the PR section
  Bewijs (owner, 24 November 2026).
- **OV-2 ✅ decided** — #758: outside a PR the job only scans the history of HEAD. There will be no separate scan of
  all branches (owner, 24 November 2026).
- **OV-3 ✅ decided** — #961: small addition. `pnpm pr:verify` points to `pnpm pr:log <nr>` on red, and the
  excerpt includes error markers (owner, 24 November 2026).
