---
status: approved # #526
namespace: bewaking-zichtbaar
---

# Safeguards visible when they are not running

## Goal

`node scripts/kit/facts.mjs`, which every role starts with (R-WORK-01), reports in a Claude Code session when the project hooks from
`.claude/settings.json` are not running or the Bash sandbox does not isolate. Then the role gate, the effect test, metrics and
workflow hooks stop nothing, while the rulebook and PR texts rely on them. Trigger: lesson #462 (in two cloud sessions
of 3 November 2026 hooks and sandbox were missing, and nothing reported it; the replay incident could therefore write outside the
worktree). It does not fix that the hooks are missing, it makes visible that they are missing (R-WORK-23: never claim a
setting you cannot read).

## Roles and who sees what

n/a — a message on stderr from `facts.mjs` for every session in Claude Code; no app users.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service; the check reads local files only.

## Copy the shape of

- `scripts/kit/toolchain.mjs` — pure decision function plus an `…In(root)` variant that gathers the facts, without dependencies
- `test/scripts/toolchain.test.ts` — table tests on the pure function and a real temporary folder

## Reuse and UX

n/a — no UI. The message is one line that starts with `⚠ safeguards inactive in this session:`.

## Acceptance criteria

- **bewaking-zichtbaar/AC-1** — `scripts/kit/safeguards.mjs` exports a pure `monitorMessage({ inClaudeCode, recentMeasurement,
  buitenWerkmapSchrijfbaar, map, ouder })`. Without `inClaudeCode` it returns `null` (CI, a terminal, a git hook). Otherwise
  it returns `null` if `recentMeasurement` is true and `outsideWorktreeWritable` false, and in every other case one line that
  starts with `⚠ safeguards inactive in this session:`, names one part per problem found (`project hooks from
  .claude/settings.json do not run (no recent metrics found in <map>)` and/or `the Bash sandbox does not shield
  (<ouder> is writable)`) and ends with the consequences: the role gate, the effect test and the workflow hooks stop nothing, do not claim
  them (R-WORK-23), destructive or copied commands only in the cage (R-TOOL-03), see `docs/ENVIRONMENT.md`. Test: `test/scripts/safeguards.test.ts`
- **bewaking-zichtbaar/AC-2** — `monitorMessageIn(root, env, nu)` gathers the facts: `inClaudeCode` is `env.CLAUDECODE ===
  '1'`; `map` is `opslagmap(root, env)` from `rails/hooks/lib/metrics.mjs` (the same folder the metrics hook writes to on every
  tool call, so with PreToolUse also before the Bash call that starts `facts.mjs`). With
  `env.CLAUDE_CODE_SESSION_ID`, `recentMeasurement` is true if the file of that session (`bestand({ session_id, cwd: root },
  env)` from the same module) has a modification time of at most 120 s before `nu`; another session that fills the same (shared)
  folder then does not count. Without a session id every `*.jsonl` in the folder counts, except the file of events without a session id
  (`onbekend.jsonl`: a test or a call by hand), with a window of at most 10 s. `ouder` is the folder
  above `root` and `outsideWorktreeWritable` is true if `access(ouder, W_OK)` succeeds. Test: `test/scripts/safeguards.test.ts`
- **bewaking-zichtbaar/AC-3** — Missing or unreadable input fails closed, so with a message: no storage folder (`storageDir` returns
  `null`), a folder that does not exist, an empty folder, a folder that cannot be read, a `*.jsonl` whose `stat` fails, or only
  older files: `recentMeasurement` is false. An `access` that fails counts as not writable. Every branch has its own test
  (lesson #504). Test: `test/scripts/safeguards.test.ts`
- **bewaking-zichtbaar/AC-4** — `scripts/kit/facts.mjs` writes the message, if there is one, on stderr before the
  toolchain check (a fresh cloud session without setup fails precisely there, #462) and before every section, also with `hoofdstuk` and
  `--json`. `safeguards.mjs` and what it loads use only built-in Node modules. Stdout and exit code do not change: the message
  blocks no work, `--json` stays valid JSON. An error in `safeguards.mjs` itself does not make `facts.mjs` fail; it then reports
  `⚠ monitoring cannot be checked: <fout>` on stderr. Test: `test/scripts/safeguards.test.ts`
- **bewaking-zichtbaar/AC-5** — `docs/ENVIRONMENT.md` states, at the cloud paragraph about #462 and in the table "Check first in a
  session", that `facts.mjs` gives this message and what the session then does; `CHANGELOG.md` names the check.
  Test: `test/scripts/safeguards.test.ts`
- **bewaking-zichtbaar/AC-6** — The shared Git detection (`rails/hooks/lib/metrics.mjs:31`) searches upward from the worktree.
  A `.git` counts as the Git folder itself, or as a valid `gitdir:` reference to a Git folder, when that folder has a readable
  `HEAD` with a symbolic ref or commit ID. An empty `.git` folder as in the Codex sandbox, an invalid reference file
  or a reference without a usable `HEAD` makes the detection skip it. It then picks the next valid parent repo,
  or without such a repo returns `null` for the storage folder. A real checkout and a linked worktree still use
  their Git common dir. An explicit `METRICS_DIR` keeps taking precedence. Test: `test/scripts/safeguards-git-root.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Cloud session without project hooks and sandbox (#462, this session on 4 November 2026) | message with both parts | n/a |
| Local session with hooks and sandbox | no message | n/a |
| Local session with hooks, sandbox turned off | message with only the sandbox part | n/a |
| `facts.mjs` in a terminal or CI (`CLAUDECODE` not `1`) | no message | n/a |
| Git hook or test process started from a Claude Code session (inherits `CLAUDECODE=1`) | message by the same rules; stderr only | n/a |
| Session id of the environment differs from the one in the hook payload | message about hooks (fails closed); then the assumption of AC-2 does not hold and an adjustment is needed | n/a |
| Parallel session with hooks in the same repository, without a session id | within 10 s its metrics can mask the message (false negative, small window) | n/a |
| Folder above the repository not writable for the user, without a sandbox | no sandbox part (false negative): `access` sees only permissions, not the cause | n/a |
| macOS (seatbelt sandbox) | not measured whether `access` sees the sandbox; a non-isolating result gives at most a false warning | n/a |
| `METRICS_DIR` set | that folder counts (same as the metrics hook) | n/a |
| Metrics hook fails silently (fail-open) while the role gate does run | message about hooks: rather a false warning than false reassurance | n/a |
| Session started in the folder above the repository | sandbox part is correct: that folder is then writable | n/a |

## Also affects

For AC-1 to AC-5: new `scripts/kit/safeguards.mjs`, `test/scripts/safeguards.test.ts`. Changed: `scripts/kit/facts.mjs` (call),
`docs/ENVIRONMENT.md`, `CHANGELOG.md`. Only read: `rails/hooks/lib/metrics.mjs` (`storageDir`, `bestand`). No
`altijdVragen` path and no hook changes; `scripts/**` and `test/**` are gate paths (owner merge, no agent merge).

For AC-6 only the repo detection in the shared metrics helper `rails/hooks/lib/metrics.mjs` changes. This touches a critical path
(R-WORK-05). The existing overview test in `test/rails/metrics-overview.test.ts` uses a `.git` fixture without `HEAD`.
That fixture gets a valid `HEAD`, so that the existing assertions still test reading from a repo.

## Out of scope

Making the hooks run in a cloud session after all: that depends on how the cloud environment starts Claude Code, not on the repository.
Making `facts.mjs` fail on the message: then a cloud session could no longer do anything, not even read safely. The same check in
`scripts/doctor.sh` or the SessionStart hook (which precisely does not run when the hooks are missing).

## Test plan

Table tests in `test/scripts/safeguards.test.ts` for `monitorMessage` (AC-1, every combination) and for `monitorMessageIn` with a
real temporary folder and `METRICS_DIR` (AC-2, AC-3: every branch with missing input separately, also a `*.jsonl` that is a broken
symlink), and a test that runs `facts.mjs` as a child process with `CLAUDECODE=1` and an empty `METRICS_DIR`: message on
stderr, `--json` valid, exit code 0 (AC-4); and without `CLAUDECODE` no message. Every test sets `CLAUDECODE`,
`CLAUDE_CODE_SESSION_ID` and `METRICS_DIR` explicitly, so that the result does not depend on the session that runs the tests. A
docs test on `docs/ENVIRONMENT.md` and `CHANGELOG.md` in the same test file (AC-5). Every negative test fails on the
current code (R-PRIN-04).

`test/scripts/safeguards-git-root.test.ts` tests AC-6 with temporary Git markers. An unusable `HEAD` makes the
detection keep searching to the parent checkout. Valid symbolic refs and detached worktrees yield their storage folder.

## Open questions

None.
