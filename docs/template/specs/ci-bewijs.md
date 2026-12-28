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

The secret scanner moves from Betterleaks 1.10.1 to 2.0.3 with the same coverage or better, in the template and the starter
(framework refactor ticket 45). Route: ultra, because it changes a safeguard, the workflows, the git hooks and the floor file.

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

Measured on 27 December 2026 with the real binaries of 1.10.1 and 2.0.3:

- Version 2 refuses `--log-opts`, `--pre-commit`, `--staged`, `--ignore-gitleaks-allow` and a config with `[[allowlists]]`. With only
  the new pin every commit and the job `secrets` are red.
- On eight staged samples (a GitHub token bare, behind `betterleaks:allow` and behind `gitleaks:allow`; the demo database URL and
  demo `POSTGRES_PASSWORD`; another password; a real looking database URL; clean text) both versions give the same exit code.
- A token that only a merge commit adds: 1.10.1 misses it, 2.0.3 misses it too, and 2.0.3 with `--include=merges` finds it. That flag gives no
  finding on the whole history of the template (1.6 s) and of `app-starter`.
- The default rules: 466 in 1.10.1, 506 in 2.0.3. Of the eight ids that are gone, five are public identifiers (`devcycle-client-sdk-key`,
  `devcycle-mobile-sdk-key`, `flutterwave-public-key`, `lob-pub-api-key`, `posthog-project-api-key`), `adobe-client-id` is only an optional part of the rule for its
  secret, and `bittrex-secret-key` and `cloudflare-api-key` are found by a rule with another id (tried). The list of skipped paths only got shorter.
  Of the 458 rules that kept their id, 451 have the same filter and most patterns only got wider.
- The 7,983 sample secrets with which 1.10.1 tests its own rules, each in its own file, through both versions with our two configs: 1.10.1 finds 7,721, 2.0.3 finds 7,744. Only
  1.10.1 finds 84. Of those, 82 are the public identifiers above, one is the id (not the secret) of an Alibaba STS key, and one is a generated IBM Cloud
  key that the new filter takes for readable text. That last one is the only secret that got lost.

## Roles and who sees what

- **Reviewer subagent:** gets the block from AC-1 when it closes a report on a diff that touches `db/`, `test/security/`
  or `e2e/`, without runner evidence or a reservation. It does not run the runner checks: it only reads.
- **Main session:** gives the reviewer the runner output or the CI evidence on the head, or puts the reservation with the
  terminal block in the PR. On red CI `pnpm pr:verify` points to `pnpm pr:log <nr>` (AC-7).
- **Owner:** runs the terminal block in case of a reservation. They approve this PR and merge it. It is critical work:
  `rails/hooks/**`, `.github/**` and `scripts/kit/pr-log.mjs` have `besluit-pr`.
- **Tester:** writes the tests of AC-1 through AC-8 before the build, and those of AC-4 (new content) and AC-11 through AC-18. It is risk
  work, because it touches the safeguards themselves.
- **Everyone who commits:** after the update the pre-commit hook needs 2.0.3 (`mise install`, in the cloud `scripts/cloud-setup.sh`).
  Without it the hook is red, never silently green.

## Data changes (with grants)

n/a — no table and no migration; the changes are in a hook, the CI workflow and scripts (see "Reuse and UX").

## Routes and error codes

n/a — no API route; the messages of hook and scripts are in "Reuse and UX".

## Integration

n/a — no external service of the app: `pnpm pr:verify` and `pnpm pr:log` read GitHub via the `gh` CLI of the development environment (R-SEC-09), outside the integration pattern of ADR 0077; the calls are in "Reuse and UX".

## Copy the shape of

- `test/hooks/werkstraat.test.ts`: `fakeDeps` and the reviewer test around `subagentStop`.
- `test/rails/ci-scan.test.ts`: `runBlock()` and `scan(event)` for the job `secrets`; the hook test takes over the stub on `PATH` and the cage.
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
2. **Secret scan with Betterleaks 2.0.3.** The pin is in `mise.toml`; the starter gets the same file.
   - **Job `secrets`**, in `.github/workflows/ci.yml` and `starter/github/workflows/ci.yml` with the same `run` block. On `pull_request`:
     `betterleaks git -c scripts/kit/betterleaks.toml --revision "origin/main..HEAD" --include=merges --redact --no-banner --no-allow-signatures --validate=false --analyze=false --ignore-file=`.
     On every other event the same line with `--revision "HEAD"`: only the history of the checked-out commit, so on `main` it scans `main`.
   - **Pre-commit job `secrets`**, the same line in `lefthook.yml` and `starter/lefthook.yml`:
     `mise exec -- bash -o pipefail -c 'git diff --cached --no-ext-diff --no-textconv --no-color --src-prefix=a/ --dst-prefix=b/ --unified=0 --inter-hunk-context=0 | betterleaks stdin -c scripts/kit/betterleaks.toml --git-diff --redact --no-banner --no-allow-signatures --validate=false --analyze=false --ignore-file='`.
     Explicit `bash`, because lefthook runs `sh`, and a `sh` such as dash can refuse `pipefail`. The flags of `git diff` keep the git settings of
     a developer (an external diff, a textconv, colors, other prefixes, more context) from changing or emptying what the scanner reads.
   - **`scripts/kit/betterleaks.toml`:** `[[allowlists]]` becomes a global `filter` with `matchesAny(finding.match, [...])` and the same two
     patterns. In TOML the key `filter` stands before `[extend]`. The reason for the two exceptions stays as a comment, the comment
     about inline markers names `--no-allow-signatures`, and the one about `-c` says that version 2 loads no other config by itself.
   - No validation: that sends found secrets to a provider. It is off by default, but `BETTERLEAKS_VALIDATE` or `BETTERLEAKS_ANALYZE` in the environment turns it on, so
     every line says `--validate=false --analyze=false`. `-v` now means validate, no longer verbose.
   - `--ignore-file=` (empty) switches off a list of ignored findings that `BETTERLEAKS_IGNORE_FILE` in the environment, also from `[env]` in `mise.toml`, would bring in.
   - The comments in both workflows and the header of `test/rails/ci-scan.test.ts` follow.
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
   - `docs/ENVIRONMENT.md`, "Invisible to mise": the hook is no longer `mise exec -- betterleaks`.
   - `docs/plans/backlog/framework-refactor-tickets/45-housekeeping.md`: the Betterleaks part is done.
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
- **ci-bewijs/AC-4** — Given the `run` block of the job `secrets` of the template and of the starter, when it runs with `EVENT` `push`,
  `merge_group` or `workflow_dispatch`, then betterleaks runs once, with `git` and `--revision HEAD`, and `origin/main` is not in its arguments. Every line
  with `betterleaks git` in both jobs has `--revision`. Test: `test/rails/ci-scan.test.ts`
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
- **ci-bewijs/AC-11** — Given the same two `run` blocks, when they run with `EVENT` `pull_request`, then betterleaks runs once, with `git` and
  `--revision origin/main..HEAD`. Test: `test/rails/ci-scan.test.ts`
- **ci-bewijs/AC-12** — Given the same two `run` blocks and each of the four events, then the arguments are exactly those of "Reuse and UX" point 2, so
  with merges, redacted, without inline allows, validation or an ignore file, and with no other flag, because one too many (`--exit-code=0`) can switch the scan off.
  Test: `test/rails/ci-scan.test.ts`
- **ci-bewijs/AC-13** — Given a repository with a staged line, another text for that line in the worktree, and the git settings `diff.external`,
  `diff.noprefix`, `diff.context=20`, `diff.interHunkContext=20`, `color.ui=always` and a textconv for that file, when the pre-commit job `secrets` of `lefthook.yml` runs under `sh`, then
  betterleaks gets on stdin an uncolored diff with `+++ b/<file>` and the staged line, without the worktree text and without a line of context, and the arguments are
  exactly those of "Reuse and UX" point 2 and no other. Test: `test/rails/scan-hook.test.ts`
- **ci-bewijs/AC-14** — Given a staged file, when betterleaks ends with exit 1, then the hook job does not end with exit 0; when betterleaks
  ends with exit 0, it does. Test: `test/rails/scan-hook.test.ts`
- **ci-bewijs/AC-15** — Given a `git diff` that fails and a betterleaks that ends with exit 0, when the hook job runs, then it does not end with
  exit 0. Test: `test/rails/scan-hook.test.ts`
- **ci-bewijs/AC-16** — The `run` line of the pre-commit job `secrets` is the same in `lefthook.yml` and `starter/lefthook.yml`, and the job has no
  other key than `name` and `run`, so no `glob` or `skip` can leave it out. `pre-commit` itself has only `piped` and `jobs`. This guards what is already so.
  Test: `test/rails/scan-hook.test.ts`
- **ci-bewijs/AC-17** — `scripts/kit/betterleaks.toml` holds, apart from comments, only `filter`, then `[extend]` with `useDefault = true`. The
  filter is one `matchesAny(finding.match, [...])` with exactly the two patterns of the local demo values that stand there now, both with `^` at the start. So
  `[[allowlists]]`, `regexTarget` or a third exception makes the test red. Test: `test/rails/scan-hook.test.ts`
- **ci-bewijs/AC-18** — Given the same two `run` blocks and each of the four events, when betterleaks ends with exit 1, then the block ends with
  exit 1. Neither job `secrets` has `continue-on-error`, an `if:` or a `needs:`, because GitHub counts a skipped required check as passed. Test: `test/rails/ci-scan.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Reviewer in spec review mode on a PR that only touches a spec under `docs/` | No runner path, so only the heading | — |
| Worktree with a deleted file under `db/` | `deps.changed()` leaves out deleted files, so no requirement | — |
| Evidence line with uppercase letters in the sha | Does not count: only lowercase hex characters, as `git rev-parse` gives them | — |
| A secret on a branch without a PR | No longer reported in CI. The pre-commit scan stays, and R-SEC-06 requires secret scanning with push protection | — |
| A secret that only a merge commit adds, for example in a conflict resolution | Red in CI through `--include=merges` (AC-12); the patch against the first parent is scanned | — |
| A branch that merged `main` in, while `main` holds a finding | The PR is red too. `main` itself is then red already, because its job scans the same history | — |
| A range that does not exist, for example without `origin/main` | Betterleaks ends with exit 1, so the job is red | — |
| Nothing staged, a removed line with a secret, or a secret in an unchanged line next to a change | The hook passes: only added lines count. A secret already in the history is for the job `secrets` | — |
| A secret in a file that git treats as binary | Not seen by the hook, because `git diff` gives no content; the same as with 1.10.1 | — |
| A machine, worktree or cached cloud session that still has 1.10.1 | `mise exec` installs 2.0.3. When that fails it ends with exit 1 before the scan starts (measured), so the commit is refused until `mise install` or, in the cloud, `scripts/cloud-setup.sh` | — |
| A file over 64 MiB, or a commit with over 100,000 changed paths | The job skips it with a warning and stays green: a limit of version 2, accepted | — |
| An app whose own history holds something that only the new rules find | The update PR is green and `main` red after landing, and the app may not change the config. So the changelog fragment has a step: run the line for `push` with 2.0.3 on the app's history before landing the update; a real secret is revoked, a false report is a stop and a kit lesson | — |
| `.betterleaksignore` or `.gitleaksignore` in the root | Version 2 no longer loads them by itself. `scripts/kit/kit-compare.mjs` keeps refusing them in an app (OV-5) | — |
| Uncommitted change under `db/` with an evidence line on the sha of HEAD | Passes: the evidence applies to HEAD, not to the worktree. The review tests the committed state | — |
| Marker in a window that drops out because of the limit of 120 lines | Does not come first; the count line reports the omission | — |

## Also affects

- `test/rails/ci-scan.test.ts`: the test "bij %s alle gefetchte refs, zonder beperking" changes its expectation
  (R-TEST-02, reason: decision of the owner at #758).
- The same file for Betterleaks 2: its expectations on `--log-opts` and `--ignore-gitleaks-allow` change to the new flags (R-TEST-02, reason:
  version 2 removed both). `test/rails/kooi-voorwaarde.test.ts` stays unchanged: it asks for one `inKooi` call in this file with
  `set -eu` and then the call of `runBlock`, so the extension to the starter goes through parameters.
- `.kit/floor.json` holds two titles of that file. `on a PR only the commits of that PR, with its own config and without inline allows` stays literally. The
  AC-4 title that names `--log-opts` becomes `ci-bewijs/AC-4: every line with betterleaks git in the job has --revision`, also in
  `test/scripts/fixtures/english-conversion/strings/o.json` (withdrawn); the PR body gets a line `Floor-drop:` for the old title.
- `scripts/cloud-setup.sh`, `scripts/doctor.sh` and `renovate.json` need no change: the names of the release files and the output of
  `betterleaks version` still fit.
- `docs/template/specs/check-kit-shared.md`, the row of the ignore files and OV-2, and the comment above `OWN_CONFIGS` in `scripts/kit/kit-compare.mjs`: their
  proof was made with 1.10.1. The refusal stays, the reason follows (OV-5).
- `check:floor` on the finished diff says whether the changed hook line needs a `Floor-drop:` line too.
- `test/scripts/kit-card-real.test.ts` (app-knows-its-kit/AC-16) stays unchanged (OV-6).
- An app gets the pin, the hook, the workflow and the config in one update, because all four are kit files in `.kit/starter.json`.
- No database, permission or resource check is touched: `check:migrations`, `check:secdef`, `test:db` and `test/security/app/resources.ts` do not apply.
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

- Scanning commit messages, notes or unreachable objects, which version 2 can do: 1.10.1 did not do that either, and nobody asked for it.
- Protection against someone who sets `LEFTHOOK=0` on their own machine: the hook stops mistakes, CI is the control.

## Test plan

Unit tests without network and without database. AC-4 runs the `run` block in the cage, like the existing test. The
rule "every `betterleaks git` has `--revision`" needs no cage. In addition `pnpm gate:fast` green locally, and
the CI result on the head of the PR.

The unit jobs in CI have no betterleaks. AC-4, AC-11 through AC-15 and AC-18 therefore use a stub that records its arguments and stdin and ends with a chosen
exit code. The hook tests also have a stub `mise` that runs what follows `exec --`, and run in the cage: the hook text goes in a file and runs with `sh`, as
lefthook does. They set the condition `vermogen('kooi')`. The stub for AC-13 uses the real `git`; AC-15 has a stub `git`.

What only the real 2.0.3 can prove goes in the PR as output:

1. The eight staged samples of "Goal", through the real hook with lefthook, next to 1.10.1 with the old line: the same exit code for each. The three tokens and the
   other password are red, the demo values and the clean text green. A database URL depends on its host: `example.com` passes in both versions.
   Also: nothing staged, a removed line with a token, and a token in an unchanged line beside a change: all green.
2. A token that only a merge commit adds: red with the line of the job.
3. The whole history of the template with the line of the job for `push`: no finding.
4. The assembled starter as a fresh repository, with its own workflow line and its own hook: no finding, also not in the card `.kit/`.
5. The job `secrets` on the head of the PR: green, and its log shows 2.0.3 installed. That also proves that the config loads.

## Open questions

- **OV-1 ✅ decided** — #683: a reviewer stop hook with runner evidence or a reservation. No CI check on the PR section
  Bewijs (owner, 24 November 2026).
- **OV-2 ✅ decided** — #758: outside a PR the job only scans the history of HEAD. There will be no separate scan of
  all branches (owner, 24 November 2026).
- **OV-3 ✅ decided** — #961: small addition. `pnpm pr:verify` points to `pnpm pr:log <nr>` on red, and the
  excerpt includes error markers (owner, 24 November 2026).
- **OV-4 ✅ decided** — Does the job also scan merge commits? Recommendation: yes, `--include=merges` on both branches. It closes a gap that 1.10.1 had,
  costs under two seconds and gives no false report today. Chosen by the main session; the owner decides by landing.
- **OV-5 ✅ decided** — Does an app still have to do without `.betterleaksignore` and `.gitleaksignore`, now that version 2 does not load them by
  itself? Recommendation: yes, leave the refusal. It is stricter, an app has done without them until now, and lifting it would loosen a check without a reason. Chosen by the main
  session; the owner decides by landing.
- **OV-6 ✅ decided** — Does the frozen pattern of 1.10.1 in `test/scripts/kit-card-real.test.ts` follow version 2? Recommendation: no. The test
  guards the form of the card, and the real scan of the assembled starter (Test plan, 4) proves version 2. Chosen by the main session; the owner decides by
  landing.
