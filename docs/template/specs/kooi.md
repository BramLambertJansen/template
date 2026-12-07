---
status: approved # #474
namespace: kooi
---

# Cage for destructive and adopted commands

## Goal

A command that can delete or overwrite something outside its worktree and that was not written literally for this moment
runs in a cage that the kernel enforces; without a working cage it does not run
([ADR 0072](../adr/0072-destructief-alleen-in-de-kooi.md)). Trigger: the incident of 3 November 2026.

## Roles and who sees what

n/a — tooling for tests, scripts and sessions (main session and subagents); no app users.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/toolchain.mjs` — pre-check with a message that names the fix
- `eslint.config.js` — a separate alias of `no-restricted-syntax` per rule, with a message that names the right helper
- `test/setup/tmp-root.ts` — the temporary directory per test run

## Reuse and UX

n/a — no UI. Message without bubblewrap: `✗ kooi: bubblewrap ontbreekt; het commando is niet uitgevoerd → installeer
het (scripts/bootstrap.sh lokaal, scripts/cloud-setup.sh in de cloud), zie docs/ENVIRONMENT.md`. Message on a failed
trial: `✗ kooi: de proef schreef buiten de werkmap; het commando is niet uitgevoerd`.

Option `streng` (spec `pnpm-sandbox-installatie`, AC-1): `inKooi(commando, { werkmap, streng: true })`, CLI
`--streng --werkmap <map> -- <commando>`. The empty directories (`/tmp`, `/run`, `/var/run`, home directory, `$XDG_RUNTIME_DIR`) are
also `--remount-ro` after the binds of toolchain and worktree; outside them only the volatile `/dev` stays writable, and `TMPDIR` is `<werkmap>/tmp`.
That way `gate:fast` tests an installation that wants to write outside the worktree. Without `streng` nothing changes.

## Acceptance criteria

- **kooi/AC-1** — `scripts/kit/kooi.mjs` exports `inKooi(commando, { werkmap, env, timeout })` and can be started as a CLI:
  `node scripts/kit/kooi.mjs --werkmap <map> -- <commando>`. The command runs as `bash -c` under bubblewrap, in this
  order: `--ro-bind / /`, `--dev /dev`, `--proc /proc`, then `/proc/sys`, `/proc/sysrq-trigger`, `/proc/irq` and `/proc/bus`
  again as `--ro-bind` (a fresh `/proc` is writable for root, even without capabilities: a sysctl such as
  `kernel.core_pattern` only checks the file permissions), `--tmpfs /tmp`, `--tmpfs /run`, `--tmpfs /var/run`, `--tmpfs` over
  the caller's home directory and over the caller's `$XDG_RUNTIME_DIR`, then the toolchain (the install directory of mise, the fallback directory
  `~/.local/share/mise-terugval` from `scripts/cloud-setup.sh`, the directory of `node` and absolute PATH directories, only inside the
  home directory) again as `--ro-bind`, and last the worktree as the only `--bind`; further `--unshare-all` (no network),
  `--cap-drop ALL`, `--die-with-parent`, `--new-session` and `--chdir <werkmap>`. The timeout (default 30 s) stops bubblewrap
  with `SIGKILL`; with the process namespace all child processes stop too. Result: `{ status, stdout, stderr }`. The environment is
  only what the caller passes plus `PATH`, `HOME=<werkmap>` and `TMPDIR=/tmp`; no tokens from the caller's
  environment. Test: `test/scripts/kooi.test.ts`
- **kooi/AC-2** — Worktree. Before starting, the cage refuses a worktree that after `realpath` is not a real subdirectory of
  `os.tmpdir()` (so not that directory itself), or that is or contains the root of the repository, the home directory or `/`.
  Test: `test/scripts/kooi.test.ts`
- **kooi/AC-3** — Fail closed. Without `bwrap` on the path, or if bubblewrap does not start, `inKooi` throws an error with the
  message from Reuse and UX and the command does not run. Before the first command per process a trial runs: writing inside
  a trial worktree succeeds, and writing to `/usr/.kooi-proef` fails with `Read-only file system` (not only with a
  permission error, which would also come without a cage). If the trial fails, no command at all runs in that process; a file that
  a failed trial still created is cleaned up by the cage outside the cage. Test: `test/scripts/kooi.test.ts`
- **kooi/AC-4** — Evidence that the cage shields, as a test in `gate:fast` without delete commands. Canary files are
  outside the worktree: in the test's temporary directory, in the repository and in the caller's home directory. From the cage,
  truncating (`: >`) and renaming (`mv`) are tried via an absolute path, via `../`, via `cd /`, via the caller's `$HOME` and via
  a symlink in the worktree that points outside; afterwards every canary file is byte-equal and in its place. A canary
  that is visible in the cage (read-only) also gives `Read-only file system`; a canary under an empty directory (`/tmp`,
  the home directory) is invisible in the cage. Further: writing to `/proc/sys/kernel/core_pattern`, `/proc/sys/vm/drop_caches` and under `/sys` fails, even as root; a network connection
  fails; connecting to a socket file that the test opens under `/run` or the home directory fails; a file in the caller's home
  directory is not readable; `CapEff` and `CapBnd` in `/proc/self/status` are 0, for every uid; a `sleep 600` stops at the
  timeout, with its child processes. Test: `test/scripts/kooi.test.ts`
- **kooi/AC-5** — Lint rule, with the same scope as `CODE` in `eslint.config.js` plus `deploy/` and `*.mjs` in the root,
  except `scripts/kit/kooi.mjs`. ESLint refuses: `spawn`, `spawnSync`, `execFile` or `execFileSync`, also as a member call
  (`cp.spawnSync`), with as first argument a literal `bash`, `sh`, `zsh`, `dash` or `ksh` (also with a path, such as
  `/bin/sh`) and somewhere in the argument list an option with `c` (`-c`, `-ec`, `-eu -c`); a property `shell` with a value
  other than a literal `false` in any call of those four functions; and `exec` or `execSync` from `child_process` or
  `node:child_process`, via `import`, `import()` or `require`. The message names `inKooi`. No exception list and no
  suppression (R-CODE-04). Test: `test/rails/eslint.test.ts`
- **kooi/AC-6** — Existing cases. `sh()` in `test/hooks/rolhek-effect.test.ts` (withdrawn) (removed with the effect check, ADR 0091), the `sh -c` fragment from `compose.yaml`
  in `test/scripts/runner-trusted-base.test.ts` and the `bash -eu -c` fragment from `ci.yml` in `test/rails/ci-scan.test.ts`
  run via `inKooi`, with the same expectations. `test/hooks/statusregel.test.ts` looks up `git` on `PATH` without a shell. The
  number of test cases does not change. Test: `test/rails/kooi-voorwaarde.test.ts`
- **kooi/AC-7** — Present everywhere. `scripts/doctor.sh` runs the trial of AC-3 (`node scripts/kit/kooi.mjs --proef`) instead
  of only `bwrap … true`. The job `gate:fast` in `.github/workflows/ci.yml` always installs `bubblewrap` and loads
  an AppArmor profile that gives only `/usr/bin/bwrap` a user namespace, before `pnpm gate:fast`; the owner pushes that
  CI workflow change. `docs/ENVIRONMENT.md` names bubblewrap as a requirement for `gate:fast`.
  Test: `test/rails/kooi-gate-fast.test.ts`
- **kooi/AC-8** — Withdrawn by ADR 0100 (process evidence is not an acceptance criterion). Was: Rules. The rulebook gets **R-TOOL-03** in §11: a command that can delete or
  overwrite outside its worktree and that was not written literally for this moment (a corpus row, a fragment from a file, generated),
  or a destructive experiment, runs only via the cage (`inKooi` or `node scripts/kit/kooi.mjs`); a worktree as a
  shield does not count; that also applies outside the repository and in a cloud session (0072). `AGENTS.md` gets that rule as one
  sentence under Repo and boundaries. `Afgedwongen door:` of §11 names the lint rule and the cage test.
- **kooi/AC-9** — Withdrawn by ADR 0100 (process evidence is not an acceptance criterion). Was: Order. The build PR first measures whether the cage works inside the sandbox of Claude Code (nested). If that fails,
  the build stops and a decision PR comes first; R-TOOL-02 does not change without a decision.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Command in the cage runs `rm -rf /` | fails on a read-only file system; only the worktree can become empty | n/a |
| Worktree is a symlink to the repository | refused after `realpath` (AC-2) | n/a |
| Cage inside the sandbox of Claude Code (nested) | must work; if it does not, the build stops for a decision PR (AC-9) | n/a |
| Cloud session without bubblewrap | error with the install instruction, nothing run (AC-3) | n/a |
| Command needs network | not via the cage; an adopted command gets no network | n/a |
| Command tries `/var/run/docker.sock` or the Postgres socket | does not exist in the cage (`--tmpfs /run`, `/var/run`) | n/a |
| Command reads `~/.config/gh/hosts.yml` | empty home directory in the cage | n/a |
| Command as root writes a sysctl (`/proc/sys/…`) | fails: `/proc/sys` is read-only in the cage (AC-1) | n/a |
| Command hangs | timeout; bubblewrap stops with the caller | n/a |
| A git command in the cage on the temporary repository | works; `.git` lies in the worktree | n/a |
| Test needs the cage but bubblewrap is missing | skips with a message where the cage cannot start, never in CI; a cage that starts but does not shield: the test fails (ADR 0088; build: spec `tests-naar-vermogen`) | n/a |

## Also affects

`scripts/kit/kooi.mjs` (new), `eslint.config.js`, `test/rails/eslint.test.ts`, `test/hooks/rolhek-effect.test.ts` (withdrawn),
`test/scripts/runner-trusted-base.test.ts`, `test/rails/ci-scan.test.ts`, `test/hooks/statusregel.test.ts`, `scripts/doctor.sh`, `.github/workflows/ci.yml` (owner pushes),
`docs/ENVIRONMENT.md`, `docs/framework.md` §11, `AGENTS.md`, spec rolhek-vooraf (rolhek-vooraf/AC-1: the path corpus runs in the cage).

## Out of scope

Making project hooks and the sandbox work in a cloud session (own lesson, ADR 0072 point 6); a text analysis of
commands beforehand (ADR 0072 Alternatieven); network in the cage.

## Test plan

`test/scripts/kooi.test.ts`: AC-1 to AC-4 inclusive with canary files outside the worktree, without delete commands; the
trial deliberately fails with a cage without `--ro-bind` (R-PRIN-04). `test/rails/eslint.test.ts`: every forbidden pattern of AC-5
gives an error (also `cp.spawnSync`, `-eu -c`, `shell: '/bin/bash'`, `require('child_process').execSync`),
`execFileSync('git', ['-c', …])`, `shell: false` and `RegExp#exec` do not. AC-6: existing tests green via the cage.

## Open questions

None. OV-1 (nested sandbox) is decided in AC-9: measure, and on failure a decision PR first.
