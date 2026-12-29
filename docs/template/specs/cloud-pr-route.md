---
status: approved
namespace: cloud-pr-route
---

# Cloud session: committing, pushing, PR and CI evidence

## Goal

A cloud session on this repo or on an app from the template can make a commit, push, open a PR and read the CI
evidence. For that, four commands run outside the Bash sandbox, locally and in the cloud (revision of ADR 0061).

## Trigger and measured facts

Trigger (framework §1): on 20 November 2026 a cloud session on this repo could not commit and `gh` gave 401 on every
call. Every row names its source; what has not been measured is under "Not measured". Source of F1 up to and including F12:
report of the owner's session, 20 November 2026.

**Session on `main`, environment from `docs/ENVIRONMENT.md`, sandbox active**

| # | Fact |
|---|---|
| F1 | `echo "$GH_TOKEN"` gives `proxy-injected`. `gh api "repos/{owner}/{repo}"`, `gh run list`, `gh pr list`, `gh pr view`, `gh pr checks` and `gh api graphql` all give `HTTP 401: Bad credentials`, in two sessions. |
| F2 | `git commit -F <bestand>`: pre-commit (`format`, `secrets`) and commit-msg (`conventional-commit`) succeed. Then signing fails: `environment-runner code-sign` gets `dial tcp 127.0.0.1:39907: connect: connection refused`, followed by `fatal: failed to write commit object`, exit 128. A second attempt gives the same. |
| F3 | The MCP tools `mcp__github__list_pull_requests`, `pull_request_read` (`get_check_runs`) and `actions_list` deliver the PR, the checks and the latest workflow run. `mcpLezen` in `.claude/gates.json` is `[]`; a call that the owner does not approve ends with `Denied by user`. |

**Session on an empty repo without `.claude/settings.json`, environment Default**

| # | Fact |
|---|---|
| F4 | `gh api "repos/{owner}/{repo}" --jq .full_name` succeeds. |
| F5 | `gh pr list --limit 1` gives `HTTP 403: GitHub GraphQL is not available from Claude Code sessions; use the REST API`, with as route for a PR: `gh api repos/<owner>/<repo>/pulls -f title=… -f head=… -f base=… -f body=…`. |
| F6 | `git commit --allow-empty` and `git push origin HEAD` succeed. |
| F7 | `gh api repos/<owner>/<repo>/issues -f title=…` (writing via REST) succeeds and returns the issue number. |

**Session on branch `test/cloud-sandbox`: `sandbox.excludedCommands` supplemented with `git commit *`, `git push *`, `gh api *` and `pnpm pr:verify *`**

| # | Fact |
|---|---|
| F8 | `gh api "repos/{owner}/{repo}" --jq .full_name`, `git commit --allow-empty` and `git push origin HEAD` succeed, without a prompt. This session had no toolchain (Node v22.23.5, no `node_modules`), so lefthook did not run. |
| F9 | `gh api repos/{owner}/{repo}/pulls -f title=… -f head=… -f base=… -f body=… -F draft=true --jq '…'`, as one separate line, gives `HTTP 401: Bad credentials`. |
| F10 | `mcp__github__create_pull_request` opens draft PR #864, after one prompt to the owner. |
| F11 | In a second session on the same branch, with toolchain (Node v26.11.1, `node_modules` present): `pnpm pr:verify 864` starts, names eleven checks with their result and ends with `CI is rood; herstel de oorzaak en controleer de nieuwe commit`, exit 1. |
| F12 | CI on #864 is red on one test, in `gate:fast` and `check:new-resource`: `test/rails/claude-sandbox-workflow.test.ts:60`, `expected [ 'pnpm pr:merge *', …(10) ] to deeply equal [ 'pnpm pr:merge *', …(6) ]`. |

**From this repo**

| # | Fact | Source |
|---|---|---|
| R1 | "Running pnpm/Git outside the sandbox" is a rejected alternative; the existing runner exceptions are preserved. | ADR 0061, Alternatives and point 5 |
| R2 | The test compares `sandbox.excludedCommands` with a recorded list. | `test/rails/claude-sandbox-workflow.test.ts:60`, `test/rails/fixtures/claude-sandbox-workflow/boundaries.json` |
| R3 | Of the `mcp__` tools the role gate lets through only the names from `mcpLezen`; every other one is a question (main session) or a refusal (subagent), except following a PR and its own check-in (main session, ADR 0125). | `rails/hooks/lib/role-gate.mjs:517` |
| R4 | The run-through and the allow rules use `gh pr create`, `gh pr view`, `gh pr list`, `gh pr diff` and `gh pr checks`. | `.claude/settings.json`, `docs/operations/agent-walkthrough.md` |
| R5 | `pnpm pr:verify` reads GitHub with `gh api <endpoint>` and runs code from the worktree (`scripts/`). | `scripts/kit/github-evidence.mjs:29` |
| R6 | `Bash(gh api *merge*)` is in `deny`; the role gate also refuses the word `merge` next to `gh` or `/pulls/` (deliberate false report). A command with the word "mergen" in the PR text was refused with `Permission to use Bash with command … has been denied`, without a rule or reason. Which of the two it was has not been reported. | `.claude/settings.json`; `docs/operations/agent-walkthrough.md`, "Ordinary commits, pushes and PR creation in Claude Code"; report of the session |
| R7 | The seven existing runner exceptions are all in `ask`; R-TOOL-02 and ADR 0044 point 5 let only those run outside the sandbox, "each after approval". `git commit *`, `git push origin HEAD` and `pnpm pr:verify *` are in `allow`. | `docs/framework.md` (R-TOOL-02), ADR 0044 point 5, `.claude/settings.json` |
| R8 | ADR 0084 rejects "`pr:verify` in `sandbox.excludedCommands`": then code from the worktree runs outside the sandbox. An excludedCommand protects only the role gate beforehand (ADR 0082 point 4). | ADR 0084, Alternatives; ADR 0082 point 4 |
| R9 | MCP write actions are forbidden, with one exception: the lesson issue in the cloud. | ADR 0078 point 4; R-SEC-09, R-ROLE-12 |
| R10 | A subagent may use `gh api` only as a GET on a readable REST endpoint, with `--jq`, `--paginate`, `--include`, `--silent` or an Accept header; no `--hostname`, no GraphQL. | `rails/hooks/lib/role-gate.mjs` (`apiReads`) |

**From the documentation of Claude Code (read on 20 November 2026)**

| # | Fact | Source |
|---|---|---|
| D1 | The GitHub proxy refuses GraphQL, so also `gh pr` and `gh issue`; `gh api` on REST works for the linked repo with the placeholder `proxy-injected`. | [cloud-environments](https://code.claude.com/docs/en/cloud-environments), GitHub proxy |
| D2 | The documentation calls the access levels None, Trusted, Full and Custom. The owner's app shows None, Limited and Full. | same, Access levels; report of the owner |

**Conclusion.** F1 and F2 against F4, F6 and F8: in the cloud the Bash sandbox from `.claude/settings.json` shields off the
facilities of the platform (the proxy that fills in the token, the signing service on the loopback). Outside the sandbox
reading, committing and pushing work. The difference between the sessions has not been traced back to one setting: the empty repo
also had another environment and no hooks.

**Not measured; measure first (Test plan)**

- **M1** — Does `gh api` give a prompt locally now that it runs outside the sandbox and is not in `allow`? In the cloud the
  GET gave no prompt (F8); why not has not been established.
- **M2** — Why does the POST from F9 give 401 while the GET from F8 succeeds and writing via REST without a sandbox works (F7)?
- **M3** — Does a commit outside the sandbox also succeed with lefthook (toolchain present)? F8 measured it without hooks, F2 with
  hooks but inside the sandbox.
- **M4** — Does a session on another branch or another repo get the toolchain and `node_modules` from the cache of the
  environment (measuring point M6 of `docs/template/specs/cloud-zelfinstallatie.md`)? F11 says yes for another branch; whether the
  setup script ran again there has not been measured.
- **M5** — Which environment did the session from F8 use? Presumption: Default, through the choice of the session before it.

## Roles and who sees what

No app users. The main session commits, pushes, opens the PR and reads the evidence; subagents get no push or
PR right (R-ROLE-12, unchanged). The owner sees one prompt per opened PR (OV-2).

`excludedCommands` knows no roles: a subagent that calls `gh api` also runs it outside the sandbox and outside the
network allowlist. There the role gate is the only boundary: only GET, only reading options, no `--hostname` and no GraphQL
(R10). The role gate already refuses committing and pushing to a subagent (R-ROLE-12).

## Data changes (with grants)

n/a — no table or migration; the change is in `.claude/settings.json`, the ADRs and the documentation.

## Routes and error codes

n/a — no API route or error code; the spec only changes which workflow commands run outside the sandbox.

## Integration

n/a — no external service of the app; GitHub via `gh api`, `pnpm pr:verify` and the MCP tool is workflow tooling (Design point 3 and 4).

## Copy the shape of

- `test/scripts/cloud-setup.test.ts` — the setup script with stubs on `PATH`, without network
- `test/rails/claude-sandbox-workflow.test.ts` — a configuration test against a recorded boundary
- `docs/template/specs/cloud-zelfinstallatie.md` — measured facts with source, then design and measuring points

## Reuse and UX

No UI and no new visible text.

## Design

1. **Four commands run outside the sandbox** (OV-1, decided). `sandbox.excludedCommands` in `.claude/settings.json`
   gets `git commit *`, `git push origin HEAD`, `gh api *` and `pnpm pr:verify *`, and `boundaries.json` the same four.
   Measured in the cloud with the wider form `git push *` (F8, F11); the narrow push form is the one from ADR 0061 point 3 and
   is measured in step 0. `deny`, `ask`, the role gate, the hooks from `main` and the ruleset keep applying: an excluded
   command still passes the permission rules.
   **Without a prompt** (owner, 20 November 2026, spec review B1): `git commit *`, `git push origin HEAD` and
   `pnpm pr:verify *` stay in `allow`; `gh api *` is not in `allow` and follows the ordinary permission rules (M1, Test plan).
   Residual risk, accepted: lefthook (at `git commit`) and `pr:verify` run code from the worktree outside the sandbox, without
   a question beforehand, also on the owner's machine. What a subagent changes under `scripts/` or `rails/`, the
   main session runs unprotected at the next commit. Only the role gate beforehand stands in between (R8); CI, the ruleset on `main`
   and the owner merge stay the boundary.
2. **The ADRs and the rulebook are revised** (threshold A3), each with a line `Herzien: 2026-11-20: …`:
   - ADR 0061: the alternative "running pnpm/Git outside the sandbox or skipping hooks" becomes "skipping hooks"; point 5
     names the four new exceptions with the reason: in a cloud session the sandbox does not reach the signing service and the
     token proxy of the platform (F1, F2). Consequences: the residual risk from point 1 of this design.
   - ADR 0044 point 5: "Other commands outside the sandbox keep their prompt" gets the exception for
     `git commit`, `git push origin HEAD` and `pnpm pr:verify` from ADR 0061.
   - ADR 0084, Alternatives: the rejected alternative "`pr:verify` in `sandbox.excludedCommands`" is revised by
     ADR 0061 (cloud); the residual risk is there.
   - ADR 0078 point 4 (spec review B2): next to the issue tool the main session may do one more MCP write action in the cloud:
     `mcp__github__create_pull_request`, only for a PR from the own working branch; in Claude Code the role gate keeps asking.
   - R-TOOL-02: the list outside the sandbox also names `git commit`, `git push origin HEAD` and `pnpm pr:verify` "without a
     prompt (0061)", and `gh api` "according to the permission rules" (M1, Test plan). R-SEC-09 and R-ROLE-12: "except a lesson issue or creating a PR in the cloud".
     `AGENTS.md` (Repo and boundaries, MCP) follows the same text.
3. **Opening a PR in the cloud goes via `mcp__github__create_pull_request`** (F10), in the shape of the existing
   exception for the lesson issue: the session asks the owner (in Claude Code via the role gate), the owner approves (OV-2). `gh pr create` does not work
   there (F5, D1). Revised 2026-12-22 (spec github-route, ADR 0120): `pnpm pr:create` is the first route; the MCP tool is its
   fallback when the branch changes a checked file.
4. **Reading goes via `gh api` and `pnpm pr:verify`** (F8, F11). `mcpLezen` stays empty: the MCP read tools are then not needed.
5. **The documentation says what has been measured.** `docs/ENVIRONMENT.md`: `gh` on GraphQL does not work in the cloud, the route
   for commit, push, PR and evidence, the level "Limited" next to "Trusted", and the choice of the environment at startup
   (M5); the sentence "Geen nieuwe runneruitzondering" disappears. `docs/operations/agent-walkthrough.md`: the cloud variant of
   PR creation. `docs/template/specs/claude-sandbox-werkstraat.md` stays built and unchanged; this spec supplements it.
6. **The existing test changes along** (R-TEST-02): the test "only existing runner exceptions" in
   `test/rails/claude-sandbox-workflow.test.ts` gets a name that mentions the cloud route, and
   `test/rails/excluded-commands.test.ts` permits exactly `git commit *`, `git push origin HEAD` and `gh api *` as an
   exception without a pnpm script; reason: this spec changes the boundary deliberately.

## Acceptance criteria

- **cloud-pr-route/AC-1** — `sandbox.excludedCommands` in `.claude/settings.json` equals the list in
  `boundaries.json`, and that contains the seven existing runner exceptions (`pnpm pr:merge *`, `pnpm pr:resolve *` (since ADR 0120 `pnpm pr:reply *`),
  `pnpm test:db *`, `pnpm ui:check *`, `pnpm gate:slow *`, `pnpm db:generate *`, `pnpm check:snapshot *`) plus exactly
  `git commit *`, `git push origin HEAD`, `gh api *` and `pnpm pr:verify *`. Fails on the current code.
  Test: `test/rails/claude-sandbox-workflow.test.ts`
- **cloud-pr-route/AC-2** — Regression guard, new assertion: the list contains no generic exclusion (`git *`,
  `git push *`, `gh *`, `pnpm *` or `pnpm run *`). Test: `test/rails/claude-sandbox-workflow.test.ts`
- **cloud-pr-route/AC-3** — `docs/ENVIRONMENT.md` names under "Problemen" the 401 of `gh` inside the sandbox and the 403 on
  GraphQL with their literal text, describes the route for commit, push, PR and evidence in the cloud, and no longer contains the
  sentence "Geen nieuwe runneruitzondering". Test: `test/docs/cloud-pr-route.test.ts`
- **cloud-pr-route/AC-4** — `docs/operations/agent-walkthrough.md` names `mcp__github__create_pull_request` as the cloud
  fallback for a PR (first route: `pnpm pr:create`, spec github-route), and R-SEC-09 and R-ROLE-12 in `docs/framework.md` name creating a PR in the cloud next to the
  lesson issue. Test: `test/docs/cloud-pr-route.test.ts`

That `deny`, `ask` and the sandbox flags stay unchanged is already tested by `test/rails/claude-sandbox-workflow.test.ts`
(claude-sandbox-werkstraat/AC-7). The revisions of ADR 0044, 0061, 0078 and 0084 are process evidence (ADR 0100): the
reviewer checks them against Design point 2.

## Edge cases

| Situation | Behaviour |
|---|---|
| A session on the environment Default | no toolchain; `facts.mjs` reports `✗ toolchain missing` (F8) |
| PR text or title contains "merge", "reviews", "statuses" or "check-runs" | a `gh api` call is refused by `deny` or the role gate (R6); does not apply to the MCP tool |
| A subagent calls `gh api` with `-f`, `-X POST` or `--hostname` | the role gate refuses (R10); outside the sandbox that is the only boundary |
| The owner does not approve the prompt for the PR | no PR; the session reports it and tries no other route |

## Also affects

- ADR 0044, 0061, 0078 and 0084 (revised, threshold A3, Design point 2); ADR 0082 point 4 keeps applying and describes the
  residual risk. `docs/template/specs/claude-sandbox-werkstraat.md` stays unchanged.
- Protected paths: `.claude/settings.json` (always ask, decision PR; outside the write boundary of the sandbox, only via
  Edit in the main session with approval), `boundaries.json`, `docs/framework.md` (voorReview), `AGENTS.md` and
  `docs/template/adr/**`. The owner approves the change and merges.
- `docs/ENVIRONMENT.md`, "Daily work inside the Claude Code sandbox": the sentence "Geen nieuwe runneruitzondering" is no longer
  correct.
- R-TOOL-02, R-ROLE-12 and R-SEC-09 in `docs/framework.md`, and the MCP sentence in `AGENTS.md`.
- `git commit` outside the sandbox runs the lefthook hooks of the branch, outside the sandbox, also on the owner's
  machine. The ruleset on `main` and the owner merge stay the boundary.

## Out of scope

- Turning off the sandbox in the cloud.
- Committing or pushing via MCP tools: they write around the git hooks and the signing.
- A hook that installs itself in the cloud (`cloud-zelfinstallatie`, OV-1).

## Test plan

Step 0 after the push of the build PR and before the merge, by the owner, on the branch of the PR, in a cloud session
with the environment from `docs/ENVIRONMENT.md` and with toolchain:

1. M3: a commit; the output shows the lefthook steps and no error from `environment-runner code-sign`.
2. `git push origin HEAD` (the narrow form) succeeds.
3. M2: `gh api repos/{owner}/{repo}/pulls` as a separate line, with and without `--jq`; note the result.
4. M4 and M5: `node --version` and `ls node_modules/.modules.yaml`; note the chosen environment.
5. M1, locally: `gh api "repos/{owner}/{repo}" --jq .full_name` in a session on the laptop; note whether a prompt comes.
6. Role gate in the cloud: `node scripts/kit/facts.mjs fase`; note whether `⚠ safeguards inactive` (before part H of spec english-conversion-strings: `⚠ bewaking niet actief`) appears. ADR 0078
   point 4 says that no role gate runs in the cloud; design point 1 assumes that it does apply there.

The result is in the PR before the merge. If step 1 (commit with lefthook) or step 2 (narrow push) fails, the
PR goes back to spec review and the owner decides again on OV-3 or the design. If M1 locally gives a prompt per
call, the owner decides after step 0 on an allow rule for `gh api` read calls; until then none comes.

After the trials of 20 November clean up: close PR #864, delete branch `test/cloud-sandbox`.

**Result of step 0** (cloud session of the owner, 20 November 2026, branch `feat/cloud-pr-route` at `cb59444a`, the four
lines in `excludedCommands`, Node v26.11.1, `node_modules` present). Other than the test plan asks, the result came
after the merge: #868 was merged on the measurement commit before this result had been pushed; it is in a follow-up PR.

| # | Result |
|---|---|
| 1, M3 | `git commit --allow-empty` succeeds (commit `5b10344`); lefthook runs pre-commit (steps skipped: no files) and commit-msg (`conventional-commit` passed); no error from `code-sign`. A commit with staged files has not been measured separately in the cloud. |
| 2 | `git push origin HEAD` succeeds (`cb59444..5b10344`); pre-push runs, `gate-fast` skips (no push files). |
| 3, M2 | GET `…/pulls --jq length` gives `1`. POST `…/pulls` with and without `--jq` gives `HTTP 422` "A pull request already exists": a POST gets through the authentication (no 401). A successful write action via `gh api` has not been measured. Why F9 gave 401 has not been explained. |
| 4, M4 | `node --version` `v26.11.1`, `node_modules/.modules.yaml` exists. M5: the session reports no environment name; the toolchain is there, from the setup script or from the cache of the environment (which of the two has not been measured). |
| 5, M1 | Not measured. Derived from the project settings: `gh api` is not in `allow` and runs outside the sandbox, so locally the ordinary permission question follows (settings at user or managed level not counted). |
| 6 | `facts.mjs fase` reports no `⚠ bewaking niet actief`: the project hook `meting.mjs` ran and the sandbox shielded off (assuming that `CLAUDECODE=1` applied; `scripts/kit/safeguards.mjs`). The role gate is in the same `PreToolUse` configuration and so presumably ran too; a refusal by the role gate has not been measured. That indicates that "no role gate runs in the cloud" from ADR 0078 point 4 is not correct for this environment. |

Commit, push and the three `gh api` calls gave no prompt. `gh api` is not in `allow`; that no prompt came is therefore
not due to `excludedCommands` but presumably to the permission settings of the cloud session (not
established).

## Open questions

- **OV-1 ✅ decided** — The exception goes into `.claude/settings.json`, with a revision of ADR 0061 (owner,
  20 November 2026: the ADR is too strict). Rejected: a layer outside the repo only for the cloud (not measured whether Claude
  Code merges it) and everything via MCP (bypasses hooks and signing).
- **OV-2 ✅ decided** — `create_pull_request` stays a question to the owner (one tap per PR, no change to the
  role gate); revised if it causes friction (owner, 20 November 2026, per recommendation).
- **OV-3 ✅ decided** — `git push origin HEAD`, not the wider `git push *` (owner, 20 November 2026, per
  recommendation).
- **OV-4 ✅ decided** — Yes, a roadmap item; the trigger is the measurement of 20 November (owner, 20 November 2026,
  per recommendation).
- **B1 ✅ decided** (spec review) — The new exceptions stay in `allow`, with the residual risk recorded in ADR 0061
  (owner, 20 November 2026). Rejected: `ask` for commit and `pr:verify` (a prompt per commit, locally and in the cloud).
- **B2 ✅ decided** (spec review) — The PR tool goes into a revision of ADR 0078 point 4, next to that of ADR 0061
  (owner, 20 November 2026).
- **M1 ✅ decided** — No allow rule for `gh api` read calls; `gh api` keeps following the ordinary permission question, without
  a measurement on the laptop (owner, 23 November 2026, per recommendation). Revised if the question causes friction.
