---
status: approved
namespace: ci-log
---

# The log of a red CI job in one call: `pnpm pr:log <nummer>`

## Goal

With one command, locally and in the cloud, the main session sees for each red CI job of a PR the cause with its
`file:line`, or the lines around each error when the script does not recognise the cause, without the full log in the
context (ADR 0102, lesson #679; causes: framework refactor ticket 13).

## Roles and who sees what

- **Main session:** runs `pnpm pr:log <nummer>` after a red `pnpm pr:verify`, only once the anchor has this change (after
  the merge); the skill `opleveren` and the recipe card name it.
- **Subagents:** get a refusal from the role gate; the main session provides the result.
- **Tester:** writes the table test of the role gate before the build (risk work, R-WORK-04: a trust boundary, threshold A3).
- **Owner:** decides through ADR 0102 and the merge; approves in the PR the prompt for the single trial (see Test plan, OV-3).

## Data changes (with grants)

n/a — no table and no migration; a script and a rule in the role gate (see "Reuse and UX").

## Routes and error codes

n/a — no API route; the output and exit codes of the script are in "Reuse and UX", "The script".

## Integration

n/a — no external service of the app: the script reads the jobs and logs of GitHub Actions through the `gh` CLI of the development environment (R-SEC-09), outside the integration pattern of ADR 0077; the calls are in "Reuse and UX".

## Copy the shape of

- `scripts/kit/pr-verify.mjs` — the trusted base (origin/main), `readAuthority` for the repository, the argument format and
  the error handling in `main()`.
- `scripts/kit/github-evidence.mjs` — `ZONDER_BIN`: `gh` runs with only the absolute PATH entries, without
  the `.bin` folder of `node_modules` (an empty or relative entry is the working directory); if none is left, PATH is left out, since
  an empty PATH also searches the working directory;
  `parsePullRequest` for the head of the PR (also the refusal of a fork).
- `scripts/kit/pr-resolve.mjs` (withdrawn) — a kit script under the anchor check, with the rule in `KIT_SCRIPTS` of
  `rails/hooks/lib/role-gate.mjs`.
- `test/hooks/role-gate-conversations-close.test.ts` — the table test of the role gate for a kit script.

## Reuse and UX

No UI. New file `scripts/kit/pr-log.mjs`; script line `"pr:log": "node scripts/kit/pr-log.mjs"` in `package.json`. The
script imports only `node:` modules and files from `scripts/` and `rails/` (which the anchor check covers).

### The script

1. **Arguments** (`argumenten(args)`): exactly one, a positive integer (`^[1-9]\d*$`). Otherwise stderr
   `Usage: pnpm pr:log <nummer>` and exit code 1.
2. **GitHub:** the initial call is `gh api <endpoint>` (`ghArgs(endpoint)` returns exactly `['api', endpoint]`: no `-X`, `-f`,
   `-F`, `--method` or `--input`), with `env: ZONDER_BIN`. JSON responses and the log (text) go through an `Api` object
   (`{ json, tekst }`), so that the flow can be tested without a network. `maakApi(exec)` builds that object on an `exec`
   (by default `gh` through `execFileSync`): every final error after AC-10 and unreadable JSON becomes `GitHub cannot be read: <endpoint>`.
3. **Source:** base `origin/main`, repository from `readAuthority`, the head from `parsePullRequest(api.json('repos/<repo>/pulls/<nr>'))`.
   Without a readable base: `No readable trusted base` and exit code 1. A PR from a fork gives the message of
   `parsePullRequest`. A head that is not a sha of 40 hex characters does not go into an endpoint: then
   `GitHub cannot be read: <endpoint van de PR>`.
4. **Runs** (`rodeRuns(antwoord)`, pure): from `repos/<repo>/actions/runs?head_sha=<sha>&per_page=100` the runs with `conclusion`
   `failure` or `timed_out`, plus every run with a `status` other than `completed` (it may already have a red job); and the
   number of runs still in progress.
5. **Red jobs** (`rodeJobs(antwoord)`, pure): from `repos/<repo>/actions/runs/<id>/jobs?per_page=100` the jobs with `conclusion`
   `failure` or `timed_out`.
6. **Log:** per red job `repos/<repo>/actions/jobs/<id>/logs` as text (GitHub redirects to blob storage; measured in a cloud
   session on 21 November 2026 with `gh api`: works). Both this reader and the shadow report in `pnpm pr:verify`
   use the same read-only job log transport (AC-10, #1287, `scripts/kit/pr-log.mjs:140` and
   `scripts/kit/github-evidence.mjs:97`). Capture stdout and stderr separately in memory. Retry once with
   `--allow-escape-sequences` on the same job log only for exit 1 and this exact stderr line from gh 2.102:
   `the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway`.
   On either successful read, keep numeric ANSI colors (ci-bewijs/AC-5), tabs and LF or CRLF line endings.
   Neutralize all other C0 controls (including lone CR), DEL and C1 before display. Never retry a JSON request
   or turn a failed read into an empty log.
7. **Excerpt** (`foutUittreksel(log)`, pure, per job): `logLines` (`scripts/kit/github-evidence.mjs`) drops a leading BOM,
   a trailing `\r` and the GitHub timestamp at the start of each line. For each line with `##[error]` a window from
   the 15 lines before it up to and including that line; windows that overlap or directly adjoin become one block; blocks separated by a line `…`. At most 120 lines per job, the `…` lines
   included; above that the first 120 and then `… (<n> lines left out)`. Without `##[error]` the last 30 lines.
   Error markers of failing tests outside those lines come first, followed by `…` (ci-bewijs/AC-5 and AC-6).
8. **Output** (`verslag(uitslag)`, pure), verbatim:
   - first line `PR #<nummer> · <sha>`;
   - per red job an empty line, `## <runnaam> / <jobnaam> (<conclusion>)` and the excerpt;
   - without a red job `No red jobs on <sha>.`;
   - if runs are in progress: as the last line `Still running: <n> run(s)`.
   Exit code 0, also with red jobs (`pnpm pr:verify` gives the verdict).
   The lines of a job come from `jobLines(log, foutUittreksel)` (point 10); the excerpt of point 7 is its fallback.
9. **Errors:** an unreadable response, or a response with the wrong shape, gives
   `GitHub cannot be read: <endpoint>` and exit code 1. The script writes nothing
   to GitHub or the disk.
10. **Cause** (`jobLines(log, excerpt)` in `scripts/kit/ci-cause.mjs`, pure, per job; `excerpt` is `foutUittreksel`, passed in
   so that the two modules do not import each other). Causes only replace the excerpt when they are complete: every tool
   that reports red is recognised, and the number found equals the number the tool itself reports. A tool without its own summary is not
   complete. When in doubt the excerpt stays, so a real error never disappears. ANSI codes are stripped for recognition and
   in causes; an excerpt gets the original lines and keeps them.
   - **Segments.** The log (`logLines`) is cut after each run of adjacent `##[error]` lines. The lines after the last
     `##[error]` do not count. A segment is complete only if its `##[error]` lines are all
     `Process completed with exit code <n>.` and its causes are complete, or if it is an aggregator. A complete segment
     gives its causes, any other segment what is below, otherwise `excerpt` of its lines; segments are separated by `…`. If no segment
     gives causes or `gate:fast` script lines, the result is exactly `excerpt(log)`.
   - **Aggregator:** `##[error]a part of <x> is <state>` gives the one line `a part of <x> is <state>`.
   - **`gate:fast`:** the last line `✗ gate:fast… red: <scripts>` names the red scripts (separated by `, `). The result list is the
     block of lines `✓ <script> (<n> s)` and `✗ <script> (<n> s)` directly before it. The output of a script runs from the
     first line `── <script> ──` (after the header of the red script before it) to the header of the next red script or to the
     result list. The segment starts with the line `red: <scripts>`, so the line limit
     never hides a red script. Every red script gives the line `<script>:` and then its causes: `typecheck` through tsc, `lint` through
     eslint, `test:unit` through vitest. Any other script, and one of these three without complete causes, gives its last 15
     non-empty lines without the `[ELIFECYCLE]` lines, with `… (<n> lines left out)` in front when there are more. If one of the red
     scripts has no complete causes, the segment is not complete: after the scripts follow `…` and `excerpt` of the segment. A red
     script without its header, or a result list whose red scripts differ from that line, gives only `excerpt` of the segment.
   - **Outside `gate:fast`:** a tool is red by its own summary: vitest by `Test Files … <n> failed`, Playwright by a line
     `<n> failed`, eslint by `✖ <n> problem(s)`, tsc by `: typecheck fails after`, and `check:snapshot` by
     `✗ check:snapshot: generated files differ` (that line is the cause; its other messages point to earlier lines and are not
     recognised). `early-tests` is red by a line `✗ early-tests: `; its closing list is one cause and comes before those of the
     other tools: every such line with the indented lines after it, and of the waiting tests only the line `… early-tests: `.
     Only the lines after the last `Test Files` line count. It is complete when vitest is red too (otherwise the list points to
     an error above it, such as a failed teardown) and the lines under each heading, without the closing hint, equal its
     number. The `db` part always keeps the excerpt, through `✗ red: early-runner`.
     No red tool: not complete. A line `not ok <n>`, or `✗ red: <services>` with a service other than
     `runner`, is not complete: pgTAP and the integration tests run in one job and both can be red.
     The same holds for any other `✗ check:snapshot:` line and for the `Unhandled`, `error during close` and
     `✗ skipped in CI:` lines of vitest below, also when only another tool reports red by its summary.
   - **Shapes.** A cause of tsc, eslint, vitest or Playwright starts with `<path>:<line>:<column>`; the prefixes
     `/home/runner/work/<x>/<x>/`, `/repo/` and `/tmp/new-resource-<id>/` are dropped. Its further lines are indented by two spaces.
     - tsc: `<path>:<line>:<column> <code>: <message>` from `<path>(<line>,<column>): error <code>: <message>`, then the first two indented
       lines after it (the reason). Complete with at least one, and no `error TS` line of another shape.
     - eslint: `<path>:<line>:<column> <message> (<rule>)`, for errors and warnings (`--max-warnings 0`), with the path from the
       file line above it. Complete when the number equals `<n>` of `✖ <n> problem(s)` and no line says `There are suppressions left`.
       `Parsing error…` has no rule and stands without `(<rule>)`; any other finding without a rule is not complete.
     - vitest: one cause per block: adjacent `FAIL` lines (the same error) with what follows. First line: the first frame
       `❯ … <path>:<line>:<column>`; then the test names, at most 5 and then `… (<n> more tests)`; then the first line of the
       message. Read from the first heading `Failed Suites <n>` or `Failed Tests <n>` to the last `Test Files` line. Complete when every
       block has a message and a frame, the number of different names after `FAIL` equals the sum of `<n>` in those headings, and
       the output has no line with `Unhandled` and then `Error`, `Errors` or `Rejection`, and none that starts with `✗ skipped in CI:`
       or `error during close` (a failed teardown).
     - Playwright: one cause per `<k>) [<project>] › <path>:<line>:<column> › <title>`. First line: the first frame
       `at <path>:<line>:<column>` in that block (without one: the position of the title); then the title; then the first line with
       `Test timeout` and the first with `Error:`. Complete when every block has a message, the number of blocks equals `<n>` of
       `<n> failed` plus that of `<n> flaky`, and no line says `not a part of any test` or `<n> interrupted`.
     - vitest and Playwright also show at most 6 difference lines: the lines `- …` and `+ …` after `+ Received` up to the first
       frame or `Call log:`, and the lines `Expected…:` and `Received…:`. `expected [ Array(1) ]` alone names no cause.
   - **Limits.** A line of a cause is at most 300 characters, then `…`. At most 10 causes per tool, then `… (<n> more)`; the list of
     `early-tests` is one cause, so only the 120 lines limit it: a very long one leaves no room for the causes after it.
     `jobLines` returns at most 120 lines, then `… (<n> lines left out)`; the result `excerpt(log)` keeps its own limit.

### The role gate

- `KIT_SCRIPTS` gets `log`. `kitScript` gets two more fields:
  - `vertrouwd`: `'merge'` (`pr:merge`, `pr:resolve`: `ctx.mergeTrusted`) or `'kit'` (`pr:log`: `ctx.kitTrusted`);
    `decideKitScript` chooses on that.
  - the base message follows `vertrouwd`: for `'kit'` without a mode,
    `pnpm pr:log only from the repo root, with scripts, rails and host files (package.json, .npmrc, …) equal to the anchor (ADR 0102)`.
  The subagent message is `Only the main session reads the CI log via pnpm pr:log (ADR 0102)`, the shape message
  ``The log script runs only as exactly `pnpm pr:log <nummer>` (ADR 0102)``. The file name only counts as a whole name:
  `pr-log(?![\w-])`, so that `pr-login` does not match; for `pr:merge` and `pr:resolve` the pattern does not change.
- `NETWERK_EIGEN_REGEL` gets `pnpm pr:log`: the network shape and `decideKitScript` do not refuse twice.
- `runner-authority.mjs`: `trustedKitScript(root, basis)` returns no without a base, and otherwise: no program from `MERGE_BIN` in
  `node_modules/.bin` and `MERGE_FILES` equal to the anchor. `trustedMerge` becomes `basis !== null && mergeMode(…) &&
  trustedKitScript(root, basis)`; the behaviour of `pr:merge` and `pr:resolve` does not change.
- `rolhekContext` fills `kitTrusted` lazily, like `mergeTrusted`; the `Ctx` typedef gets `kitTrusted`.
- Tests that know the list of kit scripts: the attack corpus (`test/hooks/role-gate-attack-corpus.ts`: `REGELS`, `FRAGMENT` with
  `'(ADR 0102)'`, a base row `node scripts/kit/pr-log.mjs 5`) and the AC-17 table in `test/hooks/role-gate-pr-merge.test.ts`
  (`SCRIPTS_17`, `KIT_REDENEN`) get `log` added (R-TEST-02: the list of kit scripts grows through ADR 0102).

### Configuration and documents

- `.claude/settings.json`: `Bash(pnpm pr:log *)` neither in `permissions.ask` nor in `allow` (owner decision
  2026-12-18: an `ask` rule prompts even where the role gate allows the command; the role gate allows it if the anchor
  check holds, every other form prompts because it runs outside the sandbox), `pnpm pr:log *` in
  `sandbox.excludedCommands`;
  `test/rails/fixtures/claude-sandbox-workflow/boundaries.json` and `RUNNER` in `test/rails/claude-sandbox-workflow.test.ts`
  follow.
- `.claude/gates.json`: `scripts/kit/pr-log.mjs` with decision `besluit-pr` (like `pr-merge.mjs` and `pr-resolve.mjs`);
  `.github/CODEOWNERS` regenerated (`node scripts/kit/codeowners.mjs --schrijf`).
- The recipe card gets the row "Samenvatting van de rode jobs" with `pnpm pr:log <nr>`; the skill `opleveren` names it in
  CI loop until green step 3 before the `gh api` forms.
- ADR 0061 and 0069 get a revision line; R-TOOL-02 in `docs/framework.md`, `docs/ENVIRONMENT.md` and the comments
  in `runner-authority.mjs` and `check-docs.mjs` name the script; a changelog fragment.

## Acceptance criteria

- **ci-log/AC-1** — Given the arguments `[]`, `['0']`, `['12', 'x']`, `['abc']` or `['-1']`, when `argumenten` runs,
  it throws `Usage: pnpm pr:log <nummer>`; `['12']` gives `12`. Test: `test/scripts/ci-log-excerpt.test.ts`
- **ci-log/AC-2** — Given a jobs response with the conclusions `success`, `failure`, `timed_out`, `cancelled` and `null`, when
  `rodeJobs` runs, only `failure` and `timed_out` remain; given runs with `failure`, `success`, `cancelled` and
  one with `status` `in_progress`, when `rodeRuns` runs, then the red and the running run, and `bezig` 1. Test:
  `test/scripts/ci-log-excerpt.test.ts`
- **ci-log/AC-3** — Given a log with timestamps, a BOM and two `##[error]` lines 5 lines apart, when
  `foutUittreksel` runs, then one block without timestamps and BOM from 15 lines before the first error up to and including
  the second; two errors 40 lines apart give two blocks with `…` between them. Test: `test/scripts/ci-log-excerpt.test.ts`
 
- **ci-log/AC-4** — Given a log with 30 errors far apart, when `foutUittreksel` runs, then exactly 120 lines and
  after that `… (<n> lines left out)`, with `<n>` the number of omitted lines of the excerpt, `…` lines included; without `##[error]` the last 30 lines. Test:
  `test/scripts/ci-log-excerpt.test.ts`
- **ci-log/AC-5** — Given two red jobs and a running run, and given no red jobs, when `verslag` runs, then the
  verbatim output from "The script" point 8. Test: `test/scripts/ci-log-excerpt.test.ts`
- **ci-log/AC-6** — Given a fake `Api` with a PR, a red and a running run each with a red job, when `leesPr` runs,
  then the report with both jobs and `Still running: 1 run(s)`, and every requested endpoint starts with `repos/<repo>/`; `ghArgs(x)` is
  exactly `['api', x]`; `maakApi` with an `exec` that throws or returns no JSON, runs with the wrong shape and a head that
  is not a sha give `GitHub cannot be read: <endpoint>` (the head: without a further endpoint). Test:
  `test/scripts/ci-log-excerpt.test.ts`
- **ci-log/AC-7** — Role gate: `pnpm pr:log 12` as main session from the repo root with `kitTrusted` true gives allow, also with
  `mergeTrusted` false; with `kitTrusted` false or outside the repo root deny with the base message; every subagent deny with the
  subagent message; `pnpm pr:log`, `pnpm pr:log 12 --x`, `pnpm pr:log 12 && ls`, `pnpm pr:log 12; ls`,
  `node scripts/kit/pr-log.mjs 12` and `pnpm run pr:log 12` deny with the shape message (main session); `cat scripts/kit/pr-log.mjs`
  and `git add test/scripts/pr-login.ts` not; `pnpm pr:merge 12` with `mergeTrusted` false and `kitTrusted` true stays deny;
  with `netwerkvormen` `['pnpm pr:log *']` `pnpm pr:log 12 --x` gives exactly one deny, the shape message (`NETWERK_EIGEN_REGEL`).
  Test: `test/hooks/role-gate-log-script.test.ts`
- **ci-log/AC-8** — `trustedKitScript` is no without a base; `trustedMerge` is no with another mode, even if
  `trustedKitScript` is yes. Test: `test/hooks/role-gate-log-script.test.ts`
- **ci-log/AC-9** — `.claude/settings.json` has `Bash(pnpm pr:log *)` neither in `ask` nor in `allow`, and `pnpm pr:log *` in
  `excludedCommands`;
  `package.json` has the script; `.claude/gates.json` gives `scripts/kit/pr-log.mjs` decision `besluit-pr`. Test:
  `test/hooks/role-gate-log-script.test.ts`

- **ci-log/AC-10** — Changed by spec schaduwmodus-weg (the shadow report is gone): given a job log refused for terminal
  escapes, the red job reader retries that log once with `--allow-escape-sequences`, preserve ANSI colors and prevent other terminal commands
  from reaching the terminal. Plain logs need one read with the same filtering. JSON calls and
  unrelated failures (even those naming the flag) never use the flag.
  A failed retry keeps the existing unreadable-log outcome. Test: `test/scripts/ci-job-log.test.ts`

- **ci-log/AC-11** — Given real job logs with a red typecheck and with red unit tests in `gate:fast`, when `jobLines` runs, then
  `red: <scripts>`, `<script>:` and the causes in the shape of "The script" point 10, and no result list, no ANSI codes and no `##[error]` line. Given red lint next to
  a red `check:budget`, then the lint causes, the last lines of `check:budget` with `over budget: …`, `…` and the excerpt. Test:
  `test/scripts/ci-cause.test.ts`
- **ci-log/AC-12** — Given real job logs of a red integration test, a red e2e test, a red `check:snapshot`, a red typecheck in
  `check:new-resource` and an aggregator, when `jobLines` runs, then exactly the causes of point 10 (message, difference
  lines and frame per failing test), the one line of `check:snapshot`, and `a part of <x> is <state>`; no log line of a test
  service. Given a red `early-tests` with 12 real failures, then its closing list with all 12 and then the vitest causes;
  the same for real output of `early-tests`.
  Test: `test/scripts/ci-cause.test.ts`
- **ci-log/AC-13** — Given a log with causes that are not complete, when `jobLines` runs, then exactly `excerpt(log)`:
  fewer `FAIL` names than the headings report, a `FAIL` without a message, an unhandled error, `✗ skipped in CI:`, fewer
  eslint findings than reported, `There are suppressions left`, a Playwright error that is `not a part of any test`, a
  `not ok` line, `✗ red: test-pgtap runner`, `✗ red: early-runner`, `✗ check:snapshot: the build in order of arrival fails`,
  a failed teardown, an `early-tests` that stopped on its own error, its closing list without a red vitest, next to an
  incomplete vitest or with fewer lines than it reports, and another `##[error]` text such as a timeout. In
  `gate:fast` the script then gives its last 15 non-empty lines with the count line, and `…` and the excerpt follow, so every
  `FAIL` marker of today stays; the same holds when only a script without its own recogniser is red, such as `ratchet`. `✖ 1 problem` with one finding is complete. Given a complete segment and one that is not, then the
  causes, `…` and the excerpt of the other segment. Test: `test/scripts/ci-cause.test.ts`
- **ci-log/AC-14** — Given 12 failing tests with different errors, a message of 400 characters and 9 difference lines, when
  `jobLines` runs, then 10 causes and `… (2 more)`, the line cut at 300 characters with `…`, and 6 difference lines. Given 7
  tests with one shared error, then one cause with 5 names and `… (2 more tests)`. Given more than 120 lines, then 120 and
  `… (<n> lines left out)`, with every red script in the first line `red: <scripts>`. Test: `test/scripts/ci-cause.test.ts`
- **ci-log/AC-15** — Given a red job with a complete cause, when `leesPr` runs, then it prints that cause under the job. Guard
  (existing behaviour, lesson #1120): given a failed or cancelled run on an older commit and no red run on the head, then it asks
  only for the runs of the head and reports `No red jobs on <sha>.`. Test: `test/scripts/ci-cause.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| PR without runs on the head | `No red jobs on <sha>.` | — |
| Log not (or no longer) available (GitHub keeps logs for a limited time) | `GitHub cannot be read: <endpoint>`, exit code 1 | — |
| A test prints text that looks like the summary of another tool | In `gate:fast` only the tool of that script is read; elsewhere that tool counts as red and without complete causes the excerpt stays | — |
| Red `check:roadmap` in `gate:fast` (gone since ADR 0134) | It wrote its own `##[error]` line, so the segment is not complete and the excerpt stays | — |
| Red pgTAP | No own shape yet (no real log at hand): the excerpt, with the `not ok` markers in front (ci-bewijs/AC-6) | — |
| PR from a fork | Message of `parsePullRequest`, exit code 1 | — |
| More than 100 runs or jobs | Only the first 100 per list (one page); deliberately no pagination | — |

## Also affects

- The role gate (`rails/hooks/lib/role-gate.mjs`, `runner-authority.mjs`, `role-gate-context.mjs`), the attack corpus, the AC-17 table
  and the new table test (R-DOC-09).
- `test/rails/claude-sandbox-workflow.test.ts` and its fixture, `test/hooks/role-gate-attack-corpus.ts` and
  `test/hooks/role-gate-pr-merge.test.ts`: one more kit script (R-TEST-02, reason: ADR 0102).
- Protected paths: `.claude/settings.json`, `.claude/gates.json`, `.github/CODEOWNERS`, `rails/**`, `scripts/**`,
  `.claude/skills/opleveren/SKILL.md` (withdrawn), `docs/framework.md`, ADRs 0061, 0069 and 0102. Critical work (R-WORK-05) and risk work
  (R-WORK-04): tester before the build, spec, ADR, code and tests in one PR; the owner approves and merges.

## Out of scope

- `pnpm pr:bijwerken` (#789): that script pushes; its own spec and decision.
- Letting the reviewer read in the cloud (#898).
- The false `failure` of the aggregator `gate:slow` on a cancelled run (#1120): that is in `.github/workflows/ci.yml` and stays, because
  a skipped required check counts as passed; the skill `deliver` says what to do with it (deliver/AC-28).
- Merging equal causes of `gate:fast` and `check:new-resource` into one.
- The file name boundary for `pr-merge` and `pr-resolve` (known false positive, #736).

## Test plan

The namespace is called `ci-log` and not `pr-log`: the role gate recognizes `pr-log` as the file name of the script (false
positive on a test filter or branch name, like #736). Unit tests without a network in `test/scripts/ci-log-excerpt.test.ts` and `test/scripts/ci-cause.test.ts`
(the latter on shortened real job logs in `test/scripts/fixtures/ci-cause/`); the table test of the role gate in
`test/hooks/role-gate-log-script.test.ts`, by the tester before the build; `pnpm gate:fast` green. In the PR the role gate
from the anchor does not know the script yet, and the worktree `settings.json` already puts it outside the sandbox (ADR 0102 "Window"); the
rule in `ask` then gives a prompt. After the owner's approval the agent runs `pnpm pr:log <nr>` once on a PR with
a red job and puts the output in the PR (OV-3).

## Open questions

- **OV-1 ✅ decided** — Anchor check like `pr:merge` and `pr:resolve` (owner, 2026-11-21).
- **OV-2 ✅ decided** — The anchor check does not demand the mode `niet-kritiek`: reading does not depend on who merges
  (owner, 2026-11-21; ADR 0102 Alternatives).
- **OV-3 ✅ decided** — The agent runs one trial in the PR, after a prompt that the owner approves; accepted risk: that one
  time the branch code runs outside the sandbox without an anchor check (owner, 2026-11-21; ADR 0102 "Window").
