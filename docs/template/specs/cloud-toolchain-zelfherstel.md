---
status: approved
namespace: cloud-toolchain-zelfherstel
---

# Cloud: the toolchain repairs itself after a pin bump

## Goal

A new cloud session on claude.ai/code starts with the Node, pnpm and `node_modules` that the branch asks for, even when the
environment cache dates from before a pin was raised, without the owner having to change the "Setup script" field.

## Trigger and measured facts

Trigger (framework §1): on 25 November 2026 cloud sessions on the environment "template" reported
`✗ toolchain ontbreekt: Node v26.11.1, verwacht 26.13.0 …; pnpm 11.28.2, verwacht exact 12.21.0`. This revises the decision
on OV-1 of [cloud-zelfinstallatie](cloud-zelfinstallatie.md) (option a, 23 November): on 25 November the owner chose
option (b), a hook that installs only on `startup` in the cloud ([ADR 0112](../adr/0112-cloud-toolchain-herstel-bij-startup.md)).
Facts F1–F14, D1–D9, R1–R8 and M1–M6 are in that spec and apply here too; below only what is new.

**Measured in a cloud session (25 November 2026)**

| # | Fact | Source |
|---|---|---|
| G1 | `~/.local/share/mise/installs/node` holds only 26.11.1; `~/.local/bin/node` and `~/.local/bin/pnpm` point to 26.11.1 and 11.28.2 and are dated 24 November 06:45. | `ls -l` in the session |
| G2 | The pins went up after that: pnpm 12.21.0 in commit `8b049e47` (24 November 20:46 UTC), Node 26.13.0 in `5a7969d0` (25 November). | `git log` |
| G3 | `scripts/cloud-setup.sh` worked correctly; the environment did not run it again. The cache expires only on a change of the field or of the allowed hosts (D2, `docs/ENVIRONMENT.md`, Opzetten), not on a pin bump in the repo. | G1, G2 |
| G4 | Even a new session after adding `api.github.com` to the hosts still got the old container. | report of that session |
| G5 | Agents pointed to the script or the network as the cause; the message of `feiten.mjs` does not name the cache. | reports of those sessions |

Consequence: every Renovate bump of Node or pnpm leaves cloud sessions stuck until the owner changes the field.

**Measured on 25 November 2026 (Test plan, step 1)**, with a temporary SessionStart hook (matcher `startup`, 60 s sleep)
on a measuring branch that was not merged, in a new cloud session on the environment "template":

| Id | Outcome | Source |
|---|---|---|
| M7 | The first turn waits for the hook: the hook ran from 14:49:32.286Z to 14:50:32.291Z, the agent's first command followed at 14:50:37.238Z, and the hook's stdout (`M7-probe klaar om 14:50:32Z`) was in the start context. The stop condition lapses. | `~/m7.log`, `date -u`, start context |
| M4 | The hook gets `CLAUDE_ENV_FILE` (`/root/.claude/session-env/<sessie>/sessionstart-hook-1.sh`). | `~/m7.log` |
| M9 | In the hook `CLAUDE_CODE_REMOTE=true`, `source` is `startup`, the hook runs as root (`~` is `/root`) with `cwd` equal to the clone (`/home/user/template`). | `~/m7.log` |

A cloud session starts on its own `claude/…` branch of the chosen base branch; a measurement therefore needs that base branch at the
start (the first attempt without it gave a session without the hook).

**Measured in a cloud session (23 December 2026, run #1668)**

| Id | Outcome | Source |
|---|---|---|
| M10 | The session restored a saved setup built after #1562 (`checkpoint_built_at` 22 December 19:29 UTC), then fetched the repository again and reported `Setup script cached from previous run`. The new clone was shallow, so the `git fetch --unshallow` of `scripts/cloud-setup.sh` had no effect on it: `pnpm ratchet` and a unit test were red without a cause in the change. | start log of the session |

**Not measured**

- The duration of the fetch of Design point 10 in the hook; by hand in run #1668 it took about 5 s. The limit of 45 s is an estimate.
- **M5** (from cloud-zelfinstallatie) — The cold duration of the whole script, including Node from `nodejs.org` (Test plan, step 3c).

## Roles and who sees what

No app users. The session (agent and owner) sees one toolchain line in the start context, and at most one line on the history (AC-14), only if the hook did something,
did nothing for a reason that calls for repair, or failed; the full output of the script is in a log file outside
the repo.

## Data changes (with grants)

n/a — no table or migration; the change is in a SessionStart hook, the loader and the message text of `feiten.mjs`.

## Routes and error codes

n/a — no API route or error code; the visible messages are verbatim in Reuse and UX.

## Integration

n/a — no external service of the app; the installation of Node and pnpm runs through the existing `scripts/cloud-setup.sh` (Design).

## Copy the shape of

- `rails/hooks/lib/werkstraat.mjs` — `sessionStart(deps)`: a hook with injected `deps` (`run`, `env`) so that the test
  runs without a network and without a real installation
- `test/hooks/werkstraat-cloudregel.test.ts` — a test of the line that only appears with `CLAUDE_CODE_REMOTE=true`
- `test/hooks/laden-commondir.test.ts` — running the loader against a temporary repo with its own anchor and cache
- `test/scripts/cloud-setup.test.ts` — stubs for `mise`, `pnpm` and `node` on `PATH`, without a network
- `test/scripts/toolchain.test.ts` — the message text of `scripts/kit/toolchain.mjs`

## Reuse and UX

No UI. Reuse: `scripts/cloud-setup.sh` (unchanged, the only installation path), the stub
`.claude/hooks/werkstraat.mjs` with a new subcommand, and the loader `.claude/hooks/laden.mjs` (adapted, Design, point 2).
Visible text, verbatim (one line, `<…>` filled in):

- Repaired: `✓ toolchain repaired in <s> s: Node <gevonden> → <pin>, pnpm <gevonden> → <pin> (environment cache from before a pin bump; every new session repeats this until the "Setup script" field changes, docs/ENVIRONMENT.md, Problemen)`.
  A tool that was already right is not in the list; if `node_modules` was missing: `node_modules → installed`.
- Input differs from `main`: `! toolchain not repaired: <paden> differ from main (<anker, 12 tekens>); change the "Setup script" field of the environment`.
  `<paden>` names at most three paths, then `and <n> more`.
- pnpm unknown: `! toolchain not repaired: pnpm --version gave no answer within <s> s; the version is unknown`.
- Pin invalid: `! toolchain not repaired: packageManager must hold an exact pnpm@x.y.z version`.
- Script fails: `✗ toolchain not repaired (scripts/cloud-setup.sh exit <code>, <s> s): environment cache from before a pin bump? Log: <logpad> → see docs/ENVIRONMENT.md, Problemen`.
- Aborted: `✗ toolchain not repaired: aborted after <s> s (process group stopped). Log: <logpad> → see docs/ENVIRONMENT.md, Problemen`.
- Loader cannot start the hook: `! toolchain-herstel not started (ADR 0045): <reden>`.
- Unexpected error in the hook itself: `✗ toolchain-herstel failed: <melding> (report this; the session starts as usual)`.
- History not completed: `! git history incomplete: git fetch --unshallow failed; run: git fetch --unshallow origin main`. A completed history gives no line.
- Everything right, or no cloud, or no `startup`: no output.
- `feiten.mjs` in the cloud on a deviating Node or pnpm version (one repair route; replaces the repair texts per
  segment and the addition ", in the cloud `bash scripts/cloud-setup.sh`"):
  `✗ toolchain missing: <reden>; <reden> → in the cloud probably an environment cache from before a pin bump: start a new session (the startup hook repairs it), or the owner changes the field "Setup script"; if this branch itself brings the higher pin (pin bump), a new session does not help: run `mise exec -- <commando>` (the pre-push does that itself), see docs/ENVIRONMENT.md` (lesson #1087).

## Design

1. **Where.** A new subcommand `toolchain-herstel` of `rails/hooks/werkstraat.mjs`, code in
   `rails/hooks/lib/toolchain-herstel.mjs`. It runs through the existing stub and the loader, so the code of the anchor (`main`,
   R1), not that of the branch. A SessionStart entry of its own in `.claude/settings.json` with matcher `startup` and
   `timeout: 600` (D5), next to the existing `session-start` (30 s, unchanged). The two run in parallel (D5).
2. **The loader.** Four changes in `.claude/hooks/laden.mjs`:
   - `werkstraat toolchain-herstel` refreshes the anchor like `session-start` (without an anchor the hook would not run on a fresh VM,
     R8), but does not clean up the cache (`ruimOp` stays with `session-start`);
   - `uitpakken` never deletes a directory that is intact. Two parallel runs unpack the same tree; now one can delete the just
     renamed, intact directory of the other while that one loads it. A non-intact target directory is first renamed to
     `<tree-oid>.tmp-<pid>-<tijd>`, a name that matches `OPRUIMBAAR`, so that `ruimOp` cleans it up later; then the
     new version takes its place atomically. If the rename fails because another run already put down an intact directory,
     it uses that one;
   - a loader error on `toolchain-herstel` gives exit 0 and the `!` line from Reuse and UX, not "the hook fails
     closed": SessionStart cannot block anything, and the text then misleads;
   - `uitkomstBijGeplant` returns "meldt" for `werkstraat toolchain-herstel`, as for `session-start`: a planted
     `.git/commondir` then gives a line in the context and exit 0, no block.
3. **When.** Only if `CLAUDE_CODE_REMOTE=true` (D6) and `source` in the input is `startup` (the matcher plus a check of
   its own). Locally, and on `resume`, `clear`, `compact` and `fork`, the hook does nothing: there the worktree has been
   written by the agent (0085).
4. **Cheap detection without worktree code.** The hook reads `mise.toml` and `package.json` as text (no import, no
   execution) and applies the same rules as `toolchainProbleemIn` in `scripts/kit/toolchain.mjs`:
   - Node: `process.version` of the hook itself, which like the Bash tool and the git hooks starts `node` via `PATH` (R8, M3),
     against the pin with the rule of `passend`. No Node pin in `mise.toml`: no Node problem;
   - pnpm: `pnpm --version` with `cwd` `$HOME` (no project configuration, no self-switch to the pin) and the timeout
     `PNPM_TIMEOUT_MS` (20 s), exactly against `packageManager`. Timeout: version unknown, do not install, but give a line. Pin
     missing or invalid: do not install (the script does not solve that), but give a line;
   - `node_modules`: the same marker files as `INSTALLATIE`, with `existsSync`.

   The logic exists twice (the loader unpacks only `rails/hooks/`); AC-3 keeps both equal. If everything is right, the
   hook stops without a network and without output (cf. F8: even a second run of the script costs 2.8 s).
5. **Install only if the input is equal to `main`.** After a deviation the hook compares the input of the
   installation in the worktree with the tree of the anchor (`RAILS_ANKER`, which the loader passes on):
   by content, not via git's worktree diff (which follows filters from `.git/config` and `.gitattributes`, and trusts the
   index, also `--assume-unchanged` and `--skip-worktree`). The expected blob oids come from `git ls-tree -r -z <anker> --
   <INVOER>`; the files in the worktree from `git ls-files -z --cached --others -- <INVOER>` (also ignored files,
   such as a `mise.local.toml`), hashed with `git hash-object --no-filters --stdin-paths`. Both sets must be
   equal; a symlink, another file type or a nested git repo under an `INVOER` path counts as a deviation, and
   so does a symlink or non-directory on a fixed prefix of an `INVOER` pattern (`scripts`, `scripts/kit`, `mise`, `.mise`,
   `.config`, `.config/mise`, `.lefthook`, `patches`, …) or on a leading component of a found path. The
   hook runs as root on a worktree that an agent can write, so every git call also gets
   `-c core.fsmonitor= -c diff.external=`: no program from the worktree's git configuration runs along during the
   comparison. `INVOER` is what `scripts/cloud-setup.sh` actually reads or
   executes, as pathspecs with `:(glob)` from the root:
   - `scripts/cloud-setup.sh` and `scripts/kit/` (the script runs `scripts/kit/pnpm-installeer.mjs` and imports
     `scripts/kit/toolchain.mjs`);
   - mise (v2026.9.18, `MISE_VERSION` in the script) and the idiomatic version files: `mise.toml`, `mise.*.toml`,
     `.mise.toml`, `.mise.*.toml`, `mise/`, `.mise/`, `.config/mise*`, `.tool-versions`, `.nvmrc`, `.node-version`, and the
     lockfiles and rc files `mise*.lock`, `.mise*.lock`, `miserc.toml`, `.miserc.toml`;
   - pnpm: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `.pnpmfile.cjs`, `.pnpmfile.mjs`, `patches/`;
   - lefthook (the version from `package.json`): `lefthook*`, `.lefthook*`, `.config/lefthook*`. Those patterns cover every
     extension (`.yml`, `.yaml`, `.json`, `.jsonc`, `.toml`), the `-local` variants and the script directories `.lefthook/` and
     `.lefthook-local/`.

   If anything deviates, the hook does not install and gives the `!` line with the paths. AC-5 guards the list against the
   script. Then it runs `bash scripts/cloud-setup.sh` from the worktree, `cwd` the project root: on equality that is
   in content the script and the configuration of `main`.

   **Why that is necessary and sufficient.** The "Setup script" field ran once, on the state of that moment, not per session
   on the current branch. A hook that on every new session executes the configuration of the chosen branch as root outside the
   sandbox would therefore add something new: a branch that an agent pushed earlier can carry a changed
   `.npmrc`, pnpmfile, lefthook or mise configuration or `scripts/kit/`. Equality with the anchor limits what
   runs to what is on `main`: only work that went through CI, the ruleset and the owner merge gets there, and the loader
   checks the anchor against the remote (ADR 0045). The rest of the branch does not execute the installation. Residual risk:
   `node_modules` and the mise installations come from the environment cache and are not compared; `pnpm install` with the
   lockfile of `main` puts them right.
6. **Timeout and process tree.** The hook starts the script `detached` in a process group of its own, with stdout and stderr to
   `$HOME/.cache/werkstraat/toolchain-herstel.log` (overwritten per run, outside the repo, not in the context). After a deadline of
   its own of 540 s, well within the 600 s of the entry, it sends `SIGTERM` to the whole group and after 5 s `SIGKILL`
   (`rails/hooks/lib/run.mjs` stops only the top process).
7. **Synchronous.** The hook waits for the script: in the background the first `feiten.mjs` ran in the middle of the installation. The
   waiting time falls only in a session that could not work otherwise, plus a few seconds for the history of a shallow clone (point 10).
8. **Node 22.** Every module in the import tree of `rails/hooks/werkstraat.mjs` uses only `node:` modules and modules
   under `rails/hooks/`: on a cold VM without a configured environment the hook runs on `/opt/node22` (F2, D7) and then
   installs everything (zero manual work). CI does not run Node 22; step 3c measures it once.
9. **Failing.** The session always starts (D5). The hook ends with exit 0 and the `✗` or `!` line, also on an unexpected
   error: then `rails/hooks/werkstraat.mjs` writes the `✗` line for `toolchain-herstel` on stdout, so that it ends up in the
   context (AC-13). `feiten.mjs` then gives
   in the cloud the message with the cause "omgevingscache van vóór een pin-bump". `toolchainProbleem` stays pure: a
   new parameter `cloud` (default `false`) chooses that text; only the entry point fills it, `feiten.mjs` from
   `CLAUDE_CODE_REMOTE`, passed on via `toolchainProbleemIn`.
10. **Complete git history.** The clone of a cloud session is made after the cached setup (M10), so the hook completes it, in a
    module of its own, `rails/hooks/lib/git-history.mjs`: `completeHistory(payload, { root, env, limitMs?, elapsedMs? })` returns `''` or the
    `!` line with its newline and never throws. The entry runs it after the toolchain part, also when that part stopped or failed, and
    writes both texts. Only in the cloud and on `startup`, and only if the clone is shallow (the file `shallow` in the git common
    directory, found without a process). It runs the same fetch as `scripts/cloud-setup.sh`: `git fetch --quiet --unshallow origin
    +refs/heads/main:refs/remotes/origin/main`, with the git options of point 5 plus `-c core.hooksPath=/dev/null` and
    `GIT_TERMINAL_PROMPT=0`; past its limit it gets `SIGTERM` (`SIGKILL` could leave `.git/shallow.lock`). One budget for the
    whole entry: the limit is the smaller of `HISTORY_LIMIT_MS` (45 s) and `BUDGET_MS` (575 s) minus the time since the start of the hook process;
    the other 25 s are for the loader. With less than 1 s left it does not fetch and gives the line. State decides, not the exit
    code alone: the line comes only if the fetch failed and the file `shallow` is still there.

## Acceptance criteria

- **cloud-toolchain-zelfherstel/AC-1** — Given `CLAUDE_CODE_REMOTE` not `true`, or `source` other than `startup`, when
  `toolchain-herstel` runs, then it starts no process, gives no output and ends with exit 0, even if the pins
  deviate. Test: `test/hooks/toolchain-herstel.test.ts`
- **cloud-toolchain-zelfherstel/AC-2** — Given cloud and `startup`, a Node that is `passend`, a `pnpm --version` equal to
  `packageManager` and all marker files present, when the hook runs, then the only started command is
  `pnpm --version` with `cwd` `$HOME`, there is no output and no log file, and exit 0; on a shallow clone AC-14 adds its fetch. Test: `test/hooks/toolchain-herstel.test.ts`
- **cloud-toolchain-zelfherstel/AC-3** — For a table of Node versions, `mise.toml` with and without a Node pin,
  `packageManager` values (valid, missing, invalid) and present or absent marker files, with a `pnpm` stub on
  `PATH` that gives a fixed version regardless of its `cwd`, and the Node version injected the same way on both sides,
  the hook's detection gives "klopt" exactly when `toolchainProbleemIn` returns `null`; that the hook starts `pnpm` in `$HOME`
  and `toolchainProbleemIn` in the project root does not change the outcome. A stub that does not answer within the
  timeout gives in the hook the line `! toolchain not repaired: pnpm --version gave no answer within` and no installation.
  Test: `test/hooks/toolchain-herstel.test.ts`
- **cloud-toolchain-zelfherstel/AC-4** — Every module in the import tree of `rails/hooks/werkstraat.mjs` (static and
  dynamic imports, recursively) imports only `node:` modules and modules under `rails/hooks/`, nothing under `scripts/`,
  `src/` or `node_modules`. Test: `test/hooks/toolchain-herstel.test.ts`
- **cloud-toolchain-zelfherstel/AC-5** — The list `INVOER` covers: every path under the repo that `scripts/cloud-setup.sh` names,
  the full import tree of `scripts/kit/pnpm-installeer.mjs` and `scripts/kit/toolchain.mjs`, and every configuration name
  that the documentation of the pinned versions names. The test puts those names verbatim in a table, each with its source, and
  requires for each name that a pathspec from `INVOER` matches it:
  - lefthook, the version from `package.json` (source: lefthook.dev, Configuration, "Config file", and the README of the
    npm package in that version): `lefthook.yml`, `lefthook.yaml`, `lefthook.json`, `lefthook.jsonc`, `lefthook.toml`, the same
    with a dot in front, with `-local` in them, and under `.config/`, plus the script directories `.lefthook/` and `.lefthook-local/`;
  - mise v2026.9.18 (source: mise.jdx.dev, Configuration, "mise.toml" and "Idiomatic version files", in that version):
    `mise.toml`, `mise.local.toml`, `mise.<env>.toml`, `mise.<env>.local.toml`, the same with a dot in front,
    `mise/config.toml`, `.mise/config.toml`, `.config/mise.toml`, `.config/mise/config.toml`, `.config/mise/conf.d/*.toml`,
    `.tool-versions`, `.nvmrc`, `.node-version`, `mise.lock`, `mise.<env>.lock`, `.mise.lock`, `miserc.toml`,
    `.miserc.toml`, `.config/miserc.toml`;
  - pnpm: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `.pnpmfile.cjs`, `.pnpmfile.mjs`, `patches/`. A name that the builder finds in that
    documentation and that is missing here goes into the table and into `INVOER`. Test: `test/hooks/toolchain-herstel.test.ts`
- **cloud-toolchain-zelfherstel/AC-6** — Given a temporary repo with an anchor commit, a deviating pin and each of:
  a changed `pnpm-workspace.yaml`, a changed file under `scripts/kit/`, an untracked `.npmrc`, an ignored
  `mise.local.toml`, when the hook runs, then it does not start the script and gives exactly one line that starts with
  `! toolchain not repaired:` and names that path, and `change the "Setup script" field of the environment` but no
  terminal command. The same holds for an `INVOER` file that is marked with `--assume-unchanged` or `--skip-worktree`
  and changed afterwards, an `INVOER` path that is a symlink, a nested git repo under `.mise/` or `.lefthook/`, a
  symlink in the place of an `INVOER` directory (`.config`, `mise`, `.mise`, `.lefthook`, `scripts/kit`, also to a directory with
  the same content) and a symlink as a leading component of a found path (for example `scripts`). A
  changed file outside `INVOER` (for example under `src/`) does not stop the repair. Every git call of the
  comparison contains `-c core.fsmonitor=` and `-c diff.external=`; a worktree with `core.fsmonitor`, or with a clean filter
  (`filter.<naam>.clean` or `.process`) on all files, pointing to a script that writes a marker file, leaves that
  file absent after the hook. Test: `test/hooks/toolchain-herstel.test.ts`
- **cloud-toolchain-zelfherstel/AC-7** — Given a deviating Node and pnpm pin, input equal to the anchor and a stub for
  `scripts/cloud-setup.sh` that gives exit 0, when the hook runs, then it starts `bash scripts/cloud-setup.sh` with `cwd`
  the project root, writes the output of the script to the log file and not to stdout, and its stdout is exactly
  one line that starts with `✓ toolchain repaired in` and contains `Node <gevonden> → <pin>` and `pnpm <gevonden> → <pin>`.
  With a stub that gives exit 3, the stdout is exactly one line that starts with
  `✗ toolchain not repaired (scripts/cloud-setup.sh exit 3,` and names the log path, and the hook ends with exit 0.
  Test: `test/hooks/toolchain-herstel.test.ts`
- **cloud-toolchain-zelfherstel/AC-8** — Given a stub that starts a child process that keeps running, and a deadline that
  the test sets small, when the deadline passes, then after the hook no process from that process group is alive any more, not even the
  grandchild, and the stdout is one line that starts with `✗ toolchain not repaired: aborted after`. Test: `test/hooks/toolchain-herstel.test.ts`
- **cloud-toolchain-zelfherstel/AC-9** — `.claude/settings.json` has under `SessionStart` an entry with matcher exactly
  `startup`, `timeout` 600 and the command `node "$CLAUDE_PROJECT_DIR/.claude/hooks/werkstraat.mjs" toolchain-herstel`; the
  existing entry for `session-start` is unchanged (matcher and `timeout: 30`). The deadline in the hook code is smaller than
  those 600 s. Test: `test/hooks/toolchain-herstel.test.ts`
- **cloud-toolchain-zelfherstel/AC-10** — The loader: (a) two parallel runs of `werkstraat toolchain-herstel` and
  `werkstraat session-start` on an empty cache, repeated twenty times, each end with the output and exit code of the
  script, and afterwards the directory of the tree is intact; (b) `uitpakken` with an already intact target directory deletes and rewrites nothing,
  and a non-intact target directory is afterwards under a name that matches `OPRUIMBAAR` (`<tree-oid>.tmp-<pid>-<tijd>`), next to
  an intact new version; (c) without an anchor `toolchain-herstel` refreshes the anchor, and `ruimOp` does not run after
  `toolchain-herstel`; (d) a loader error on `toolchain-herstel` gives exit 0 and stdout
  `! toolchain-herstel not started (ADR 0045):`, without "fails closed"; (e) with a planted `.git/commondir`
  `toolchain-herstel` gives exit 0 and the message on stdout, like `session-start`. Test: `test/hooks/laden-parallel.test.ts`
- **cloud-toolchain-zelfherstel/AC-11** — `toolchainProbleem` without the parameter `cloud` gives for every input the same
  text as before this spec. With `cloud: true` and a deviating Node or pnpm version the message ends with
  `→ in the cloud probably an environment cache from before a pin bump: start a new session (the startup hook repairs it), or the owner changes the field "Setup script"; if this branch itself brings the higher pin (pin bump), a new session does not help: run `mise exec -- <commando>` (the pre-push does that itself), see docs/ENVIRONMENT.md`
  (lesson #1087), it contains no other repair route (no `scripts/bootstrap.sh`, no `bash scripts/cloud-setup.sh`), and if only
  `node_modules` is missing, the text is equal to that without `cloud`. `feiten.mjs` passes `cloud` only if
  `CLAUDE_CODE_REMOTE=true`. Test: `test/scripts/toolchain-cloudoorzaak.test.ts`
- **cloud-toolchain-zelfherstel/AC-12** — `docs/ENVIRONMENT.md` says under "Opzetten" that the cache does not expire on a
  pin bump and that the startup hook then repairs if the input is equal to `main`, and "Problemen" has a heading for
  `✗ toolchain missing` in the cloud with the cause (cache from before a pin bump), the lines of the hook and the repair
  (new session; lasting: changing the "Setup script" field). `docs/framework.md` names ADR 0112 at R-TOOL-01.
  Test: `test/docs/cloud-toolchain-zelfherstel.test.ts`
- **cloud-toolchain-zelfherstel/AC-13** — Given an error that the hook does not expect (for example a `deps.run` that throws an
  exception), when `werkstraat toolchain-herstel` runs, then the stdout is exactly one line that starts with
  `✗ toolchain-herstel failed:`, the exit code is 0, and the message is not only on stderr (unlike the current
  `catch` in `rails/hooks/werkstraat.mjs`, which for events other than `stop` and `subagent-stop` writes only to stderr).
  Test: `test/hooks/toolchain-herstel.test.ts`
- **cloud-toolchain-zelfherstel/AC-14** — (risk) Exception to the one line of AC-6, AC-7, AC-8 and AC-13: those count the
  toolchain line, and at most the history line of this AC follows it. Given cloud and `startup`, a matching toolchain and a shallow clone, also in a
  linked worktree, when `werkstraat toolchain-herstel` runs, then the clone is no longer shallow, `origin/main` has its whole
  history and there is no output. Given a clone that is not shallow, then no git process starts for this. Given
  `CLAUDE_CODE_REMOTE` not `true` or another `source`, then the clone stays shallow. Given a remote that cannot be reached, a
  fetch that passes `limitMs`, or an `elapsedMs` that leaves less than 1 s of `BUDGET_MS`, then the result is the `!` line of Reuse and UX, exit code
  0, and in the last case no fetch started; a fetch that fails while the clone is complete gives no line. A toolchain line stays, each on its own line. `BUDGET_MS` plus 20 s is below the
  600 s of the entry. A `reference-transaction` hook that the config of the clone names with `core.hooksPath` does not run.
  Test: `test/hooks/git-history.test.ts` (new)

## Edge cases

| Situation | Behaviour |
|---|---|
| Local (WSL), any source | nothing (AC-1) |
| Cloud, `resume`, `clear`, `compact`, `fork` | nothing (AC-1); `feiten.mjs` reports a deviation with the cloud cause (AC-11) |
| Cloud, cache is right | only `pnpm --version`, no output (AC-2); a shallow clone is completed first (AC-14) |
| Cloud, cache from before a pin bump, input equal to `main` | script runs, `✓` line (AC-7); every new session repeats that until the field changes |
| Branch with a pin bump that is not yet on `main` (Renovate branch) | input deviates: `!` line, no installation (AC-6) |
| Branch from before the bump, cache matches the branch | detection "klopt": nothing |
| No Node pin in `mise.toml` | no Node problem, like `toolchainProbleemIn` (AC-3) |
| `packageManager` missing or invalid | `!` line, no installation (AC-3) |
| `pnpm --version` does not answer within 20 s | version unknown: `!` line, no installation (AC-3) |
| Real pnpm would switch to the pin in the project root, not in `$HOME` | hook sees a deviation that `feiten.mjs` might not see; the script is idempotent, so at most one unnecessary run |
| Cold VM without a configured environment (Node 22) | hook runs on Node 22 and installs everything; cold duration not measured (M5) |
| No anchor and `main` not reachable | the loader does not start the hook: `!` line of the loader, exit 0 (AC-10); then the message of `feiten.mjs` |
| `session-start` and `toolchain-herstel` refresh and unpack in parallel | both write the same anchor; `uitpakken` deletes no intact directory (AC-10) |
| `CLAUDE_ENV_FILE` missing (M4) | the script skips route 2; route 1 reaches the Bash tool and hooks (M3) |
| Script hangs | process group stopped after 540 s (AC-8) |
| A process in the script starts a new session itself (`setsid`) | it escapes the process group and keeps running after the deadline. Residual risk, accepted: the script and what it starts (mise, pnpm, apt-get, lefthook) do not do that; the VM is disposable |
| Session with several repos or a Project thread | no repo hooks (D4); nothing |

## Also affects

- Protected (level per path: `node scripts/kit/feiten.mjs pad <pad>`):
  - `.claude/settings.json` (new SessionStart entry) and `.claude/hooks/laden.mjs` (Design, point 2): the Bash sandbox cannot
    write them, so Edit in the main session with the owner's approval;
  - `rails/hooks/**` (`werkstraat.mjs`, new `lib/toolchain-herstel.mjs`; for AC-14 `lib/git-history.mjs`);
  - `scripts/kit/toolchain.mjs` (parameter `cloud`) and `scripts/kit/feiten.mjs` (passes it on);
  - `docs/framework.md` (R-TOOL-01), ADR 0061 and 0085 (`Herzien:` lines in this PR, R-CI-05), ADR 0112.
  No change to `scripts/cloud-setup.sh` or `scripts/cloud-omgeving.sh`.
- A changed hook and loader work only after the merge (R1): the repair helps from the first new session after it.
- Spec `cloud-werkmap-herstel`, "Also affects" (the rule that `scripts/kit/toolchain.mjs` does not change): revised by this
  spec; the test there that the repair message in the main checkout does not name the worktree script still holds.
- Spec `cloud-zelfinstallatie`: OV-1, the weighing under "What this spec does not build" and "Out of scope" refer to this spec.
- `docs/ENVIRONMENT.md` (Opzetten, What the script does, Problemen), `README.md` (Cloud) if it describes the cache.
- `CHANGELOG.md` and `docs/template-changelog.md`: an app gets the hook with a template update.
- `docs/roadmap.md`: the item "Cloud: toolchain repairs itself after a pin bump" is ticked off with the PR number
  (`pnpm check:roadmap`).
- `pnpm ratchet`, `pnpm test:unit`, `pnpm lint`, `pnpm format:check`, `pnpm typecheck`.

## Out of scope

- Repair on `resume`, `clear`, `compact` or `fork` (0085), and locally.
- Repair on a branch whose installation input deviates from `main`.
- A session that runs `bash scripts/cloud-setup.sh` itself without asking (OV-2 of cloud-zelfinstallatie stays lapsed).
- Letting the environment cache expire from the repo: there is no route for that (D1, D2).
- Changes to `scripts/cloud-setup.sh` or `scripts/cloud-omgeving.sh`.
- A CI job on Node 22 (OV-4).
- Other tools from `mise.toml` as a trigger for repair (dbmate, betterleaks, osv-scanner): `feiten.mjs` does not check them;
  the script does install them along as soon as Node, pnpm or `node_modules` deviates.

## Test plan

**Step 1 — measure, before the build** (done on 25 November 2026; result above, M7 and M4 positive): M7 with a temporary SessionStart hook (matcher `startup`) that writes the
time, `source` and `CLAUDE_ENV_FILE` (M4) to a file and sleeps 60 s, in a new cloud session; note whether the
first turn waits. **Stop condition:** if the turn does not wait, the build does not go on and the owner decides again on
OV-2 (synchronous) and the timeout.

**Step 2 — build**: first stubs with the final signatures of `rails/hooks/lib/toolchain-herstel.mjs` (detection,
comparison with the anchor, repair with `deps` and deadline) and of the parameter `cloud`, so that every test fails on an assertion
and not on an import. Then AC-1 up to and including AC-13 with stubs, without a network; every negative test fails on the current
code (R-PRIN-04).

**AC-14 (2026-12-23)**: the same order, against local remotes without a network; after the merge the first new cloud session checks it:
`git rev-parse --is-shallow-repository` prints `false`.

**Step 3 — after the merge, in the cloud**: (a) an environment with a cache from before a pin bump: a new session on
a branch equal to `main` gives the `✓` line and `feiten.mjs` no `✗ toolchain missing`; (b) a second new session
on a renewed cache: no line; (c) an environment without a setup script (Node 22): the duration (M5) and whether the hook runs on Node 22.

Result on 26 November 2026, after the merge of #1008, on the environment "template":

| Step | Outcome |
|---|---|
| 3a | Measured. The environment had a cache from before the bumps. The start context gave `✓ toolchain hersteld in 44 s: Node v26.11.1 → 26.13.0, pnpm 11.28.2 → 12.21.0 (…)`; `node --version` gave v26.13.0. In the log: `mise install` got a 403 from the GitHub API for pnpm, and the fallback fetched pnpm 12.21.0 via npm. `pnpm install` reported "Lockfile is up to date", then `✓ toolchain compleet`. |
| 3b | Measured. After a change of the "Setup script" field there was no line of the hook in the context in a new session. `~/.cache/werkstraat/` did not exist, `feiten.mjs` gave no `✗ toolchain ontbreekt` and `~/.local/bin/node` pointed to 26.13.0. |
| 3c | Not measured (decision of the owner, 26 November 2026). That the hook loads on Node 22 is tested by AC-4 only statically: the import tree contains only `node:` modules and modules under `rails/hooks/`. The cold duration (M5) stays unknown. |

## Open questions

All decided by the owner on 25 November 2026, after the spec review.

- **OV-1 ✅ decided** — Which `scripts/cloud-setup.sh` does the hook run? Lapsed: the hook installs only if the input
  is equal to the anchor (Design, point 5), so worktree and anchor copy are then equal in content.
- **OV-2 ✅ decided** — Synchronous (Design, point 7); M7 is a stop condition in the Test plan.
- **OV-3 ✅ decided** — Only `startup`, only in the cloud (OV-1 option b of cloud-zelfinstallatie).
- **OV-4 ✅ decided** — No CI job on Node 22; AC-4 tests the whole import tree of `rails/hooks/werkstraat.mjs`.
- **OV-5 ✅ decided** — One roadmap item with the incident of 25 November as its trigger, pointing to this spec.
