---
status: approved # #667
namespace: claude-sandbox-werkstraat
model: sonnet
---

# Daily work in the Claude Code sandbox

## Goal

On Ubuntu/WSL, Claude Code runs fast pnpm checks, ordinary commits, feature branch pushes and PR creation without
recurring owner tasks, within the existing sandbox and quality boundaries.

[ADR 0061](../adr/0061-claude-sandbox-werkstraat.md) decides on the limited change of permissions. This is a docs-only
decision proposal: the intended status above activates nothing before the owner merge on `main`; implementation follows after that.
The trigger and the trade-off are in the ADR, not in a new roadmap item.

## Roles and who sees what

- Owner: reviews and merges decision and implementation. The existing setup stays the installation of the toolchain.
- Main session: coordinates tester, builder and independent reviewer; pushes the feature branch, opens the PR and collects CI evidence.
- Architect: only this decision and this spec. Tester: tests before implementation. Builder: exclusively permitted paths.
- Existing role restrictions keep applying; a subagent gets no push, PR creation, own approval or wider task mandate.

## Data changes (with grants)

n/a — no database change, grants or migration.

## Routes and error codes

n/a — no API contract, route, app permission or error code.

## Integration

n/a — no external service of the app; push, PR creation and CI evidence via Git and `gh` are workflow tooling (see Reuse and UX).

## Copy the shape of

No functional account management path from `docs/golden-path.md` fits: this concerns the existing workflow, without product UI.

- `test/rails/sandbox-settings.test.ts` — preservation of sandbox boundaries and targeted settings regressions.
- `test/scripts/cloud-setup.test.ts` — setup order, idempotence and stopping explicitly on errors.
- `scripts/kit/toolchain.mjs` — existing toolchain diagnosis, without a new dependency or parallel check pipeline.

## Reuse and UX

- Existing components: n/a — no UI; reuse mise, bootstrap, cloud-setup, Lefthook, role gate and `pr:verify`.
- States per screen, focus and keyboard: n/a — terminal work.
- All visible text: existing output stays; for a wrong pin or actual version the diagnosis names the expected
  and the found version and refers to the existing setup. Native pnpm and Git errors are not reported as success.
- Daily push: `git push origin HEAD`, without upstream registration. PR creation always uses an explicit
  `--head` with the working branch and `--body-file`; no implicit push choice by gh.

### How it works

`packageManager` stays the only pnpm version source. The shell-free mise derivation must select the same exact pin.
The prototype below demonstrably selected 11.28.2 with mise 2026.10.4, at that time not yet installed in mise;
compatibility with the existing cloud pin 2026.9.18 is still to be proven during implementation:

```toml
tools.pnpm = '''{{ read_file(path='package.json') | split(pat='"packageManager"') | last | split(pat='"') | nth(n=1) | split(pat='@') | last }}'''
```

The existing setup installs the selected exact version beforehand. The actual version must match a
valid exact `pnpm@x.y.z` pin; an automatic download or silent fallback may not hide a missing or wrong installation.
No new dependency, opening of the global cache or project store migration. If the prototype does not suffice,
first prove a fitting shell-free derivation; no untested template function or automatic mise upgrade.

`autoAllowBashIfSandboxed` becomes explicitly `true`. Targeted rules support ordinary `git add` and `git commit`,
feature pushes and gh creation/reading. Examples of existing or targeted permissions are `feat/`, `fix/`, `docs/`,
`chore/`, `test/`, `refactor/`, `claude/`, `codex/` and `feature/`; this introduces no mandatory branch name format.
The existing HEAD main check keeps applying; no new prefix refusal or role gate logic. Existing prohibitions and
role restrictions stay leading.

Git metadata stays with Claude's built-in support. Only if the real gh log trial proves a cache blockage,
exactly `~/.cache/gh` goes into `allowWrite`. No wider caches, Git config/hook permissions or credential writes.

### Runner message for an unreadable remote (lesson #658)

According to the documentation of Claude Code, `excludedCommands` takes a runner command out of the sandbox only if every command
in the Bash call fits the list. Measurement 2026-11-10: bare `pnpm db:generate` and `pnpm check:snapshot` ran outside the
sandbox; with a pipe after it (`pnpm check:snapshot | tail -5`) the runner started in the sandbox; with `cd <wortel> &&`
before it or `2>&1` after it, it ran outside it after all. The bare form is the only one that works for certain. Measured in the sandbox: the
environment contains `GIT_CONFIG_PARAMETERS='http.proxyAuthMethod=basic' 'credential.http://127.0.0.1:3128.helper='`;
`env -u GIT_CONFIG_PARAMETERS git ls-remote origin refs/heads/main` gave `fatal: unable to access ...: Proxy CONNECT aborted`,
`env -u GIT_CONFIG_COUNT git ls-remote ...` succeeded. The proxy comes from `HTTPS_PROXY`, which the runner leaves alone; what drops out
is the auth method from `GIT_CONFIG_PARAMETERS`, which the runner clears. The advice `git fetch origin main` does not help then. ADR 0044
(runner outside the sandbox) stays. The runner supplements the message of ADR 0044 point 3 with the bare form; it replaces nothing
(no A4), changes no permission or check (no A3) and discards the stderr of the read as it does now.

### Environment files in every folder

Route ultra (settings that guard the work). Owner decision 2026-12-28: template and app both get the two `deny` lines, in one
PR. The `allowRead` change was found while measuring; it opens a read, so the owner decides on it by landing the PR. In both `.claude/settings.json` and `starter/.claude/settings.json`:

- `permissions.deny` gets `Read(**/.env)` and `Read(**/.env.*)`, directly after `Read(.env)` and `Read(.env.*)`, which stay.
- `sandbox.filesystem.allowRead` becomes `["./**/.env.example"]` instead of `["./.env.example"]` (the starter gets a second entry: see the next section).

Reason, measured with Claude Code 2.1.358 on Linux, with fake values and both settings files, without hooks: the
[documentation](https://code.claude.com/docs/en/permissions) says a bare name matches at any depth. That holds for the
built-in file tools; the sandbox applied it only to the folder in which the session starts. With the two added lines the
sandbox also refuses these files in subfolders, `node_modules` and worktrees. The wider `allowRead` belongs to it: without it a
tracked `.env.example` in a worktree under `.claude/worktrees/` is hidden too and git reports it as changed. It also keeps the
one in the root readable, which `./.env.example` did not do in this trial. A link named `.env.example` that points to a `.env`
or into a shielded folder stays unreadable, whether it was made before the session or in it.

What it does not reach: the rules count from the folder where the session starts, and commands in `excludedCommands` run outside
the sandbox. A `.env.example` is readable in every folder, also in `node_modules` (as before) and, in an app, in a folder with
`secret` in its name (new); such a file is meant to hold example values only. The Read tool still refuses it. macOS was not tried.

### Files with `secret` in the name, in an app

Route ultra (settings that guard the work). `starter/.claude/settings.json` hides every file with `secret` in its name, also files of packages (`generate_secret.js` of jose), so in the
sandbox of an app the tests that load them do not start.

**Owner.** 2026-12-29: packages become readable again by reopening only `node_modules` (OV-1), instead of one rule per own folder.

One line changes in `starter/.claude/settings.json`: `sandbox.filesystem.allowRead` becomes `["./**/.env.example", "./**/node_modules/**/*secret*"]`. The refusal `Read(./**/*secret*)` and the entry
`./**/*secret*` in `denyRead` stay. So a file with such a name in an own folder, also a new one, stays hidden without a list or a check on new folders. The template keeps its list per folder.

The limits, measured on 2026-12-29 with Claude Code 2.1.358 on Linux; macOS was not tried:

- In any folder named `node_modules`, also one below an own folder (`src/node_modules/`), a file with `secret` in its name and everything in a folder with such a name is readable for a sandboxed command. That
  includes a file named `.env.secret`. An `.env` or `.env.<x>` without `secret` in its own name stays hidden there, also inside a reopened folder (`node_modules/x/secrets/.env`).
- An own file that a link in `node_modules` points to stays hidden, and so does a `node_modules` inside a hidden own folder, such as `src/secrets/`.
- That a pattern in `allowRead` wins from a refusal is measured, not promised by the documentation; `./**/.env.example` already relies on it. If it stops, packages are hidden again and the tests do not start: it fails closed.
- `allowRead` from the settings of the project does not count in a folder the user has not trusted, nor, because it has a wildcard, when managed settings switch the sandbox on and
  `allowUnsandboxedCommands: false` (there or through `--settings`) or `allowManagedDomainsOnly` is set ([documentation](https://code.claude.com/docs/en/sandbox-admin-config)). Packages then stay hidden: also closed.
- It concerns commands in the sandbox. The Read tool still refuses these files, also in `node_modules`. `starter/hooks/guard.mjs` normally refuses a command that names a file with `secret` in its own name; it does not refuse one that names
  a file with another name in such a folder, and it does not see what a program opens itself.

A list of file types instead (`*secret*.js`, `*secret*.mjs` and so on) would also keep `.env.secret` hidden, but it hides every package folder with `secret` in its name, such as `client-secrets-manager/`, so the same
fault comes back with the next package. Not chosen.

Vitest keeps a random key for its own local API in `.vitest-secret-token`: in `~/.local/share/vitest/`, outside the project, where no rule of this section ever counted, or else in `node_modules/.vitest/`, which this change
makes readable, so that a next run can read it back. It never writes it to the root.

## Acceptance criteria

- **claude-sandbox-werkstraat/AC-1** — The valid exact `packageManager` pin determines the mise selection; both the local
  mise version and the existing cloud pin select the same version, without a second version literal or mise upgrade.
  Test: `test/scripts/mise-pnpm-selection.test.ts`
- **claude-sandbox-werkstraat/AC-2** — After the existing setup, a new shell and the real Git hooks use the exact
  pin. An invalid, missing or wrong installation stops with a diagnosis; exit code 0 with another version fails.
  Test: `test/scripts/toolchain-pnpm-runtime.test.ts`
- **claude-sandbox-werkstraat/AC-3** — In native Claude Code an existing fast pnpm check and a normal
  commit succeed, with format, lint, Betterleaks and commit-msg checks actually run, without a new owner task.
  Test: `test/rails/claude-sandbox-workflow.test.ts`
- **claude-sandbox-werkstraat/AC-4** — From a feature branch `git push origin HEAD` succeeds, with the real
  pre-push and `gate:fast`; after that PR creation with explicit head/body file and fetching the actual CI succeed.
  Test: `test/rails/claude-sandbox-workflow.test.ts`
- **claude-sandbox-werkstraat/AC-5** — The native trial of AC-3/4 works in the main checkout and a linked worktree without
  `.git` allowWrite; upstream variants get no new automatic permission.
  Test: `test/rails/claude-sandbox-workflow.test.ts`
- **claude-sandbox-werkstraat/AC-6** — Negative tests keep refusing a `main` push, also via HEAD, main deletion, force,
  `--all`, `--mirror`, skipping hooks, PR merge via gh/API, self-review and direct Docker. Local
  `git merge origin/main`, fast-forward and the existing safe task branch cleanup stay permitted, without new
  restrictions. Subagents keep refusing push and PR creation. Test: `test/hooks/role-gate-sandbox-workflow.test.ts`
- **claude-sandbox-werkstraat/AC-7** — Sandbox mandatory, fail-closed and without an escape route; existing
  `ask`/`deny`, runner exceptions, network domains and `allowRead` are preserved, except for
  the change of AC-15, AC-16 and, in the starter, AC-17. Only write access to `~/.cache/gh`,
  when proven necessary, is permitted; the pnpm store, mise installations and credentials stay unwritable.
  Test: `test/rails/claude-sandbox-workflow.test.ts`
- **claude-sandbox-werkstraat/AC-8** — Supply chain settings and `verifyDepsBeforeRun: error` stay intact; a
  deviating dependency installation still stops before run/exec. No installation repair via a local `CI=true`.
  Test: `test/rails/claude-sandbox-workflow.test.ts`
- **claude-sandbox-werkstraat/AC-9** — Comparable native Claude measurements before/after name runtime/toolchain versions,
  checkout shape, command, exit code, number of prompts and hook/CI evidence. Steps not run stay explicitly unproven.
  Test: `test/rails/metrics-sandbox-workflow.test.ts`
- **claude-sandbox-werkstraat/AC-10** — `node scripts/kit/worktree-install.mjs` ([ADR 0085](../adr/0085-worktree-installatie-in-de-sandbox.md))
  runs in a linked worktree without `node_modules`, inside the sandbox, `pnpm install --frozen-lockfile` with store,
  cache and state under `os.tmpdir()`; after that `node scripts/kit/facts.mjs` and `pnpm typecheck` succeed with
  `verifyDepsBeforeRun: error`. An existing `node_modules` directory, also an empty or half one, does not make it refuse: the frozen install completes it. It refuses with a
  message and without an install in the main checkout, from a subdirectory, if `node_modules` is a symlink, and if
  `pnpm-lock.yaml`, `package.json`, `pnpm-workspace.yaml`, `.npmrc`, `.pnpmfile.cjs` or `.pnpmfile.mjs` deviates from HEAD
  (content, deleted or untracked); the lockfile does not change. Test: `test/scripts/worktree-install.test.ts`
- **claude-sandbox-werkstraat/AC-11** — `.claude/settings.json` permits `node scripts/kit/worktree-install.mjs`
  literally; `pnpm install *`, `pnpm i *` and the other installation forms stay on `ask`, and no global pnpm directory goes
  into `allowWrite`. Test: `test/rails/claude-sandbox-workflow.test.ts`
- **claude-sandbox-werkstraat/AC-12** — The message of `scripts/kit/toolchain.mjs` names the repair separately
  per problem. If `node_modules` is missing in a linked worktree, that repair is literally
  `node scripts/kit/worktree-install.mjs` and not `scripts/bootstrap.sh`; a deviating Node or pnpm version keeps pointing to
  `scripts/bootstrap.sh` in a worktree too, also if `node_modules` is missing at the same time (then both are listed). In the
  main checkout every repair stays `scripts/bootstrap.sh`. Test: `test/scripts/toolchain.test.ts`
- **claude-sandbox-werkstraat/AC-13** — If in `scripts/runner.sh` the read
  `git ls-remote origin refs/heads/main` fails (exit ≠ 0, also on a timeout of that read), the runner stops with exit 1 and
  writes to stderr the existing line unchanged
  (`✗ main at the remote cannot be read, so the host files cannot be compared: run git fetch origin main.`)
  and directly after it, indented by two spaces, the line
  `→ Agent in Claude Code: run the runner command bare, as the only command in the call, from the root, without cd, &&, pipe, redirection or wrapper; otherwise it stays in the sandbox.`
  The stderr of git stays discarded. Test 1: origin `https://127.0.0.1:<poort>/repo.git` in `.git/config`, where the test
  takes the port by binding and closing it again. Test 2 (timeout): a `timeout` stub at the front of `PATH` (the runner looks up
  `timeout` with `command -v`) that stops at once with exit 124; the same two lines, without waiting 30 s. Without the
  supplement both fail. Test: `test/scripts/runner-remote-notice.test.ts`
- **claude-sandbox-werkstraat/AC-14** — Regression pin, already green on the current code (no red test
  required): a caller with `GIT_CONFIG_PARAMETERS="'remote.origin.url=<andere bare>'"` gets the same exit code and base
  as without, as in `test/scripts/runner-trusted-base-bypass.test.ts`; and a fixed test establishes that `scripts/runner.sh`
  contains no assignment to `GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_*` or `GIT_CONFIG_VALUE_*` (also
  not as a temporary assignment before a command), no `git -c` and no `--config-env`; `GIT_CONFIG_NOSYSTEM=1` stays. The existing runner tests stay green unchanged.
  Test: `test/scripts/runner-remote-notice.test.ts`
- **claude-sandbox-werkstraat/AC-15** — Given `.claude/settings.json` and `starter/.claude/settings.json`, then
  `permissions.deny` of each holds `Read(.env)`, `Read(.env.*)`, `Read(**/.env)` and `Read(**/.env.*)`; one missing line in one of
  the two files fails. Test: `test/rails/sandbox-settings.test.ts`
- **claude-sandbox-werkstraat/AC-16** — Given `.claude/settings.json`, then `sandbox.filesystem.allowRead` is exactly
  `["./**/.env.example"]`: no other name and no whole folder. The starter: AC-17. Test: `test/rails/sandbox-settings.test.ts`
- **claude-sandbox-werkstraat/AC-17** — Given `starter/.claude/settings.json`, then `sandbox.filesystem.allowRead` is exactly
  `["./**/.env.example", "./**/node_modules/**/*secret*"]`: nothing else is reopened. Test: `test/rails/sandbox-settings.test.ts`
- **claude-sandbox-werkstraat/AC-18** — Given the same file, then the only entry of `permissions.deny` with `secret` in it is `Read(./**/*secret*)`, and
  `sandbox.filesystem.denyRead` is exactly `["~/.ssh", "~/.aws", "./**/*secret*"]`; a narrower rule in one of the two fails. Regression pin, already green on the current
  file (no red test required). Test: `test/rails/sandbox-settings.test.ts`
- **claude-sandbox-werkstraat/AC-19** — Given the same file, then `sandbox.enabled` and `sandbox.failIfUnavailable` are `true` and `sandbox.allowUnsandboxedCommands` is `false`: without these the rules above
  shield nothing. Regression pin, already green on the current file (no red test required). Test: `test/rails/sandbox-settings.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Pin invalid, exact version missing or runtime deviates | stop; existing setup as repair | n/a |
| Cloud mise cannot evaluate the derivation | do not deliver the implementation; no silent upgrade | n/a |
| Current branch is main or HEAD is detached | existing main refusal or no branch push possible | n/a |
| gh log cache is already writable | add no extra allowWrite | n/a |
| Native Git refuses protected metadata | report the blockage; no wide Git permissions | n/a |
| Native Claude trial is missing | no claim that the daily flow works | n/a |
| Runner command with a pipe or another non-bare form | may stay in the sandbox; the message of AC-13 names the bare form | n/a |
| Remote read hangs | stopped after 30 s; the same message as AC-13 | n/a |
| Sha missing locally after a successful read | existing message with `git fetch origin main` | n/a |
| Tracked `.env.<x>` in a subfolder, other than `.env.example` | hidden in the sandbox, git reports it as changed; in the template `hidden-names` refuses the name | n/a |
| New folder in an app with a file named `*secret*` | hidden, without a change of the settings | n/a |
| App folder that the user has not trusted, or managed settings as named under the limits | `allowRead` does not count: packages stay hidden and tests that load them do not start | n/a |

## Also affects

Implementation limited to `mise.toml`, `.claude/settings.json`, the necessary existing toolchain/setup check and their
tests, with user documentation in `docs/ENVIRONMENT.md` and `docs/operations/agent-walkthrough.md`. Change setup scripts
only when the version check requires it. Existing sandbox tests change exclusively for the decided behaviour,
with the reason in the PR. Protected paths, role gate from main, CI and owner merge keep applying; no new source code mandate,
except for AC-10 up to and including AC-12: the new script `scripts/kit/worktree-install.mjs` with its test
`test/scripts/worktree-install.test.ts`, plus `scripts/kit/toolchain.mjs` and `.claude/settings.json` with their tests.

AC-13 and AC-14 (route full, R-WORK-04: trust boundary of the runner): `scripts/runner.sh` and a new test file
under `test/scripts/`; existing runner tests unchanged. Docs in the same PR: `docs/operations/sandbox-evidence.md` (point
`excludedCommands`: only if every command in the call fits the list, measurement 2026-11-10; update the outdated references
to `.claude/settings.json` on line 3, 13, 43 and 45), `docs/operations/agent-walkthrough.md` (supplement the existing passage "without … compound
shell command" in "Development and runner checks", no new paragraph; update the references to `scripts/runner.sh`)
and `docs/operations/runner-input.md` (paragraph about the base: the supplementary line). R-RUNNER-02 and ADR 0044
stay true. `.claude/hooks/loader.mjs` and `rails/hooks/lib/runner-authority.mjs`: no change. The PR closes #658 (section
`## Leerpunt` in the PR body). `check:migrations`, `check:secdef`, `test:db`/policies, `test/security/resources.ts` and
permission tests: n/a — no database, route or permission.

AC-15 and AC-16: the two settings files. Existing tests that change, reason this section (R-TEST-02):
`test/rails/sandbox-settings.test.ts` (exact `allowRead`, the four refusals, both settings files, and its comment on how a bare
name matches), `test/rails/hidden-names.test.ts` (`SAMPLES`: `a/b/.env` and `a/.env.local` for the new refusals) and
`test/rails/fixtures/claude-sandbox-workflow/boundaries.json` (`deny` in the same order, and `allowRead`). `scripts/kit/hidden-names.mjs` changes only in its comment: the check stays stricter than the sandbox for a `.env.example`
below the root. `docs/operations/behavior-baseline.md` keeps its dated observation of 24 December. Docs:
`docs/operations/sandbox-evidence.md` and a fragment in `docs/template-changelog.d/`. Database checks, routes and permission tests: n/a.

AC-16 to AC-19: `starter/.claude/settings.json` (main session, with the owner's yes). Existing test that changes, reason this section (R-TEST-02): `test/rails/sandbox-settings.test.ts`; its test of AC-16 reads both files and now reads
the template only, and its opening comment says that `allowRead` with a folder does not reopen a package and with a pattern does, instead of that it cannot. `test/rails/hidden-names.test.ts`, `boundaries.json`, `.kit/floor.json`
and `.claude/settings.json` stay. Docs: `docs/operations/sandbox-evidence.md` gets the measurement of 2026-12-29, with version, system, and each case with its result: the trial app before and after
(`generate_secret.js`, a stand-in in `src/` and in a new folder, `playwright test --list`, the unit and the integration files of `test/security`, the token in both places); the edges (a package folder with
`secret` in its name, `.env`, `.env.local` and `.env.secret` in a package, `.env` and `.env.local` in a reopened folder and one level deeper, `src/node_modules/`, `src/secrets/`, links from `node_modules`); and the forms that did not work
(`allowRead` with the folder, `!node_modules/**` in `deny`). Also the line on `*secret*` in `docs/plans/backlog/framework-refactor-tickets/42-canary.md`, and a fragment
`docs/template-changelog.d/claude-project-thread-i7foq6-4.md` (`opgelost`). Database checks, routes and permission tests: n/a.

## Out of scope

Codex settings, model choice, provider/dependency changes, widening of the runner or network, a new pipeline,
re-arranging the project store/cache/state (except the worktree installation of AC-10), global pnpm writes, Git upstream registration, new role gate logic and merging PRs.
AC-13 and AC-14 widen nothing. Deliberately out of scope, each with its own decision: (a) the role gate refusing the compound
form of a runner command beforehand with the same hint (`rails/hooks/**` is `besluit-pr`; now
`rails/hooks/lib/role-gate.mjs` looks at `ctx.cwd === ctx.root && automaticRunner(command)`); (b) the bare form in `.claude/agents/`
and skills (protected path). Also out of scope: lesson #607 and the pre-commit job `secrets`/mise trust.

## Test plan

A separate tester first writes failing regressions for the version derivation, settings, negative Git/role cases and
the preservation of the dependency check. Setup fixtures prove the order, but do not replace the real installation trial.
The builder checks in a targeted way; an independent reviewer then checks diff, criteria and test content. The main session
lets pre-push and full CI run and waits with `pr:verify` for real results.

Baseline: in a targeted bwrap trial with only its own temporary storage writable, native pnpm 11.28.5 gave a
SQLite warning on switching and then 11.28.5 with exit 0; native 11.28.2 directly gave 11.28.2 with
exit 0; that exact pnpm gave 3.9.9 with exit 0 with `exec prettier --version` in the same trial.
`mise exec -- betterleaks version` gave 1.9.0 with exit 0. This proves exclusively those probes. Before and after
implementation, also record AC-9 in real Claude Code sessions; real commits/pushes/PR creation and hooks belong to
that trial, no mocked replacement or skipping of checks.

AC-13 and AC-14: a separate tester first writes the unit tests under `test/scripts/`, with real git and the real runner
(red for AC-13; AC-14 is a regression pin). Because the PR changes host code, `test:db` and `ui:check` get their evidence via
the throwaway CI and `pnpm pr:verify` (R-RUNNER-03).

AC-15 and AC-16: the tester first extends the settings tests (red on the current files), then the two settings files change.
These tests cover the settings, not the behaviour of the sandbox: that is the measurement above, recorded in
`docs/operations/sandbox-evidence.md`. The main session repeats it in a new session after landing, because a session reads its
settings at the start, and reports a different result to the owner.

AC-17 to AC-19: the tester first changes the settings test (red on AC-17), then the settings file changes. The tests cover the settings, not the sandbox: that is the measurement in `docs/operations/sandbox-evidence.md`, on an assembled trial
app before and after the change. There the new `allowRead` came in through `--settings`, because in the environment of the measurement no folder counts as trusted. Still to prove, before the owner lands it: the same with
`allowRead` only in the `.claude/settings.json` of an assembled trial app, in a session in a folder the user has trusted. Expected: the unit files of `test/security` load and pass, a stand-in in `src/` stays hidden. The
PR gives the result, or says that it is missing. After landing the main session repeats it in the first app that takes the release.

## Open questions

No undecided product choices. Compatibility and native output are explicit obligations of proof from AC-1/9,
not results assumed to be achieved. The owner decides with his merge; this proposal contains no implementation.

For AC-16 to AC-19:

- **OV-1 ✅ decided** — The broad rule with only `node_modules` reopened, not one rule per own folder (owner, 2026-12-29).
  Per folder is stricter on two points: a file such as `.env.secret` in `node_modules` stays hidden, and so does a file with `secret` in its name in a `node_modules` below an own folder, such as `src/node_modules/`.
  The broad rule is stricter on three: a file with such a name stays hidden in a new folder, in a folder git does not track and in a worktree. Per folder also needs a list of 18 rules and a check on new folders, and an app cannot
  add a rule in the settings it shares, because they are the kit's.
  What the chosen form opens more normally belongs to packages, which anyone can download; what it keeps closed are the app's own files.
