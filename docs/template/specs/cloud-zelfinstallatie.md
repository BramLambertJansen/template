---
status: approved
namespace: cloud-zelfinstallatie
---

# Cloud environment: one setup for every repo

## Goal

Whoever picks this repo or an app from the template on claude.ai/code gets a session with the toolchain from `mise.toml`, after
setting it up once per account instead of per repo, and without one refused step stopping the whole setup.

## Trigger and measured facts

Trigger (framework §1): on 19 November 2026 a cloud session on this repo started without a toolchain, twice in a row
for a different reason. Every line below names its source; what has not been measured is under "Not measured".

**Measured in the owner's session (screenshot and report of that session, 19 November 2026)**

| # | Fact | Source |
|---|---|---|
| F1 | The environment's setup script, `bash scripts/cloud-setup.sh`, ends with `bash: scripts/cloud-setup.sh: No such file or directory`, exit 127: it runs in the directory above the clone. | start screen; the session confirmed it after `get environment` |
| F2 | After the failed setup script Claude Code starts anyway ("Started Claude Code"); the session then has Node v22.23.5 and no pnpm 11.28.2. | start screen, report of the session |
| F3 | Run by hand from the Bash tool, the script stops at `scripts/cloud-setup.sh:123` (`touch "$HOME/.bashrc"`): `Read-only file system`. mise is then already in `/root/.local/bin`; `mise trust`, `mise install` and `pnpm install` have not run. | report of the session |
| F4 | `git status` shows in that session the untracked paths `.bash_profile`, `.bashrc`, `.claude/commands` and `.claude/launch.json` (example): the placeholders of the Bash sandbox (ADR 0084). | report of the session, `rails/hooks/lib/sandbox-plaatshouders.mjs` |
| F5 | The start message says at the same time: `sandbox.failIfUnavailable is set, but this session runs in Anthropic's cloud container, which has no command sandbox […] Commands run without a sandbox`. | start screen |
| F13 | In another cloud session of the same day, with the toolchain installed, the pre-commit hook and the Stop hook run on the Node 22 and pnpm from `/opt/node22`: the mise shims are not on the `PATH` of hooks. The Stop hook reports `toolchain ontbreekt: Node v22.23.5`; via `mise exec --` the hooks succeed. | report of that session |
| F14 | In that session the Bash tool cannot write in `/root/.local/share/pnpm` (read-only). | report of that session |

F4 and F14 contradict F5; see M2. F13 shows that `~/.bashrc` does not reach hooks: only a directory that is already on `PATH` does.

**Measured in a second cloud session (same day, fresh clone of `main` at `bcc2541`, other network setting)**

| # | Fact | Measurement |
|---|---|---|
| F6 | Without Node 26 the script aborts at the fallback for node (`nodejs.org` gave 403 there; that host is on the Trusted list, see D7). One refused download stops everything. | `bash scripts/cloud-setup.sh`, exit 22 after 1 min 8 s (including `apt-get update`) |
| F7 | With Node 26.11.1 present the whole script succeeds: `mise install` fails on the GitHub API (403), the fallback provides pnpm, dbmate, betterleaks and osv-scanner, then `pnpm install` (18.1 s), lefthook and the final check. | exit 0 after 1 min 37 s |
| F8 | A second run changes nothing and does not ask the network. | exit 0 after 2.8 s, no 403 in the output |
| F9 | The pre-check from `scripts/kit/toolchain.mjs` alone takes 0.64 s. | `mise exec -- node -e …toolchainProbleemIn` |
| F10 | `bubblewrap` and `socat` are not in the VM; `apt-get` installs them. | output of the first run |
| F11 | The default `PATH` is `…:/root/.local/bin:/root/.cargo/bin:/usr/local/go/bin:/opt/node22/bin:…`: `~/.local/bin` comes before the preinstalled Node 22. | `echo $PATH` before the script |
| F12 | `node scripts/kit/feiten.mjs` reports in that session `⚠ bewaking niet actief`: no metrics, directory above the repo writable. That session attached the repo only after the start; so it says nothing about a session that begins with the repo. | `feiten.mjs` |

**From the Claude Code documentation (read 19 November 2026)**

| # | Fact | Source |
|---|---|---|
| D1 | The setup script is in the environment on claude.ai/code, not in the repo; it runs before Claude Code starts, as root, only in the cloud. The field also takes over the text of a file of up to 64 KB ("Choose file"). | [cloud-environments, Setup scripts](https://code.claude.com/docs/en/cloud-environments#setup-scripts) |
| D2 | Done within about five minutes: the disk is reused as a snapshot and the script does not run again, until the script or the allowed hosts change or the cache expires after about seven days. | same, Environment caching |
| D3 | The documentation says that a setup script with an exit code other than 0 holds the session back. F2 shows the opposite. | same, Script requirements |
| D4 | SessionStart hooks from the repo's `.claude/settings.json` run in a cloud session with one repository, after Claude Code starts, on every session (also resumed). Not in a session with several repositories and not in a cloud thread of a Project; the latter loads only `CLAUDE.md`, `.claude/CLAUDE.md` (example) and `.claude/rules/`. | same, Setup scripts vs. SessionStart hooks; What carries over |
| D5 | A SessionStart hook never holds the session back; stdout on exit 0 goes into the context. The hooks of one event run in parallel. `timeout` is in seconds, default 600 for a `command` hook. | [hooks, SessionStart](https://code.claude.com/docs/en/hooks) |
| D6 | A SessionStart hook gets `CLAUDE_ENV_FILE`; `export` lines in it go before every later Bash command. `CLAUDE_CODE_REMOTE` is `true` in the cloud and never locally. `CLAUDE_PROJECT_DIR` is the root of the project. | same; cloud-environments |
| D7 | Preinstalled: Node 20, 21 and 22 (22 on `PATH`). Network Trusted allows among others `nodejs.org`, the npm registry and GitHub; Full allows everything. | cloud-environments, Installed tools, Access levels |
| D8 | Since a recent version cloud sessions start despite `sandbox.failIfUnavailable`. | [changelog](https://code.claude.com/docs/en/changelog) |
| D9 | Environments belong to the account, not to a repo; the picker at start decides which one applies. `remote.defaultEnvironmentId` sets the default for sessions from the CLI, also from the project settings of a repo. | cloud-environments, Select an environment from the CLI |

**From this repo**

| # | Fact | Source |
|---|---|---|
| R1 | The hooks in `.claude/hooks/` are stubs that run `rails/hooks/` as it is on `main` of the remote. A changed hook therefore works only after the merge. | ADR 0045 point 3, `.claude/hooks/laden.mjs` |
| R2 | Hooks run outside the Bash sandbox (measured on 4 November 2026, locally). | ADR 0082, Context |
| R3 | On 3 November 2026 the project hooks and the sandbox did not run in two cloud sessions without a setup script. | lesson #462, spec bewaking-zichtbaar |
| R4 | `werkstraat session-start` has a timeout of 30 s and runs `scripts/doctor.sh --quick`. | `.claude/settings.json:177`, `rails/hooks/lib/werkstraat.mjs` |
| R5 | `docs/ENVIRONMENT.md` prescribes "exactly" `bash scripts/cloud-setup.sh` as the setup script and says that a session without bubblewrap fails with `Sandbox required but unavailable`. Neither holds any more (F1, F5, D8). | `docs/ENVIRONMENT.md:10`, `docs/ENVIRONMENT.md:27`, `docs/ENVIRONMENT.md:211` |
| R6 | ADR 0085 rejected "installing from a SessionStart hook outside the sandbox": lifecycle scripts and pnpm configuration come from a worktree that the agent writes, the hook also runs on resume, and it clashes with 0061 ("ordinary sessions ask for no new toolchain installation"). R-TOOL-01 places the toolchain with the owner. | `docs/template/adr/0085-worktree-installatie-in-de-sandbox.md:37`, `docs/template/adr/0061-claude-sandbox-werkstraat.md:60`, `docs/framework.md:255` |
| R7 | `scripts/cloud-setup.sh` itself executes configuration from the worktree: `mise trust` and `mise install` on `mise.toml`, `pnpm install`, lefthook from `node_modules` and an import of `scripts/kit/toolchain.mjs`. | `scripts/cloud-setup.sh:98`, `:126`, `:130`, `:144`, `:146` (before the build PR) |
| R8 | Without a valid anchor `rails/hooks/werkstraat.mjs` does not start: the loader refuses with exit 2. The hooks start `node` via `PATH`. | `.claude/hooks/laden.mjs:284`, `.claude/settings.json:165` |

**Not measured; measure first (Test plan, step 1; M4 belongs to the follow-up spec)**

- **M1** — Do the project hooks run in a fresh cloud session that starts with this one repo? D4 says yes, R3 measured no. The
  start message of 19 November ("Sessie gestart op branch …") looks like the output of `werkstraat session-start`, but that is
  an indication, not a measurement.
- **M2** — Is the Bash sandbox active in such a session (F4) or not (F5)? And may a command from the Bash tool write in
  `~/.local`, `~/.cache` and `/usr/local/bin`?
- **M3** — Does `~/.local/bin` also come before `/opt/node22/bin` on `PATH` in a session of the owner (F11 comes from another
  kind of session)? And do hooks and git hooks get that same `PATH`? F13 only says that the shims are not on it.
- **M4** — Does a SessionStart hook in the cloud get a `CLAUDE_ENV_FILE`, and may it write `~/.bashrc`?
- **M5** — How long does the whole script take cold in an environment with Trusted, including Node from `nodejs.org`? F6 and F7
  together give a lower bound of a little over two minutes.
- **M6** — Does a session that starts from the environment's cache (D2) contain the repo's `node_modules`, or only what is
  outside the clone? And does one environment share its cache across several repos?

**Result of the measurements (19 November 2026, fresh session of the owner on the environment with `scripts/cloud-omgeving.sh`)**

| # | Result | Measurement |
|---|---|---|
| M1 | The project hooks run. | `.git/agent-meting/` contains a measurement and `.claude/hooks/.cache/` contains `main` and an unpacked commit; `feiten.mjs` gives no `⚠ safeguards inactive` (Dutch before part H of spec english-conversion-strings: `⚠ bewaking niet actief`) |
| M2 | The Bash sandbox is active: `~/.local` and the directory above the repo are read-only for the Bash tool. So F5 does not describe these sessions. | `command -v bwrap` gives `/usr/bin/bwrap`; `touch "$HOME/.local/proef"` and `touch ../proef` give `Read-only file system` |
| M3 | For the Bash tool `/root/.local/bin` comes before `/opt/node22/bin`; `node` is v26.11.1 and `pnpm` 11.28.2 via the links, which point to `…/mise/installs/node/26.11.1/bin/node` and `…/mise/installs/pnpm/11.28.2/pnpm`. The shims directory is not on `PATH`. | `echo "$PATH"`, `type -a node`, `ls -l ~/.local/bin/node ~/.local/bin/pnpm` |
| M6 | In the first session after the setup `node_modules` is there and `feiten.mjs` gives no `✗ toolchain ontbreekt`. | `ls node_modules/.modules.yaml`, `node scripts/kit/feiten.mjs fase` |

Not yet measured: which Node hooks and git hooks run on (M3, second half), the cold duration (M5), and whether a session from the
cache contains `node_modules` and whether the cache is shared across repos (M6). M4 belongs to a follow-up spec.

## Roles and who sees what

No app users. The owner sees on the start screen whether the setup script succeeded; the session sees the result via
`node scripts/kit/feiten.mjs`.

## Data changes (with grants)

n/a — no table and no migration; the change is a setup script and docs.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service of the app; the setup fetches tools from fixed hosts (see Design).

## Copy the shape of

- `test/scripts/cloud-setup.test.ts` — the script with stubs for `mise`, `curl` and `apt-get` on `PATH`, without a network
- `scripts/bootstrap.sh` — a setup script that gives a readable line with a repair per step
- `test/docs/start-nieuwe-app.test.ts` — a docs test on verbatim text in the setup documentation

## Reuse and UX

No UI. Visible text, verbatim:

- Route skipped: `! ~/.bashrc not writable; PATH goes through <route>` (with `~/.local/bin` or `CLAUDE_ENV_FILE`).
- No route: `✗ node on PATH is <versie>, expected <pin>: ~/.local/bin is not before the system node and CLAUDE_ENV_FILE
  and ~/.bashrc are not writable → see docs/ENVIRONMENT.md, Problemen`.
- Only route 2 or 3: `! ~/.local/bin is not before the system node: hooks and git hooks stay on <versie>`.
- System packages: `! bubblewrap and socat not installed (apt-get exit <code>); the cage cannot start`.
- Environment file, nothing found: `✗ scripts/cloud-setup.sh not found under <map>`.
- Environment file, per repo: `→ <map>/scripts/cloud-setup.sh`, then the output of that script.

## Design

**What this spec builds.** Four things, all without a change to hooks, permissions or the rulebook.

1. **One environment for every repo from the template.** `scripts/cloud-omgeving.sh` is the text for the "Setup script" field
   of an environment (D1). It searches for `scripts/cloud-setup.sh` under the directory in which it starts (F1) and runs every found
   script. It contains no repo name. The owner loads it once into one environment and picks that environment from then on
   (D9); every repo from the template then installs itself before the start. Whether that also holds if the environment already has a
   cache of another repo has not been measured (M6): if the environment shares its cache across repos, it becomes one
   environment per repo with the same file, and only the file stays shared.
2. **The script no longer stops on one route to `PATH`.** Three routes, in this order:
   - links `~/.local/bin/node` and `~/.local/bin/pnpm` to the path that `mise which` gives, so to the binary
     itself and not to a mise shim: a shim refuses in a directory with an untrusted `mise.toml`, and the hooks start
     `node` via `PATH` (R8);
   - an `export PATH=` line in `CLAUDE_ENV_FILE`, if that variable is set (D6);
   - the same line in `~/.bashrc`.

   In that line `$HOME/.local/bin` comes before the shims directory, so that the link wins there too. Only the first route
   reaches hooks and git hooks (F13); the other two apply to the Bash tool.

   A route that cannot be written gives a `!` line and no error (F3). The script fails only if the first route
   with the `PATH` from before its own change does not give the pinned Node and none of the other two has been written.
3. **`bubblewrap` and `socat` stay a step, but are no longer fatal.** The session starts without them (F5, D8); the cage reports
   itself that bubblewrap is missing (`scripts/kit/kooi.mjs:15`).
4. **The documentation says what has been measured.** `docs/ENVIRONMENT.md` gets the new setup, F1 and F5.

**What this spec does not build: zero manual work via the repo.** That a fresh session installs itself without an environment
ever having been set up is only possible via a SessionStart hook (D4) or by the session doing it itself. Both clash with current
decisions (R6) and depend on measurements that do not exist (M1, M2). They are therefore a decision of the owner (OV-1, OV-2) and
a spec of their own with an ADR. What that spec must solve is already known from the spec review:

| Point | Why | Source |
|---|---|---|
| The hook runs as root, outside the sandbox, and executes configuration from the worktree, even if it takes the script itself from the anchor | the script reads `mise.toml`, the pnpm configuration and `node_modules` of the branch | R2, R7, R6 |
| After `/clear`, compaction or resume the worktree has been written by the agent | the SessionStart matcher covers all of those | `.claude/settings.json:177` |
| The hook cannot see whether the toolchain is missing without loading code from the worktree | the pre-check is in `scripts/kit/`, the loader unpacks only `rails/hooks/`; the hook itself runs on the Node of `PATH` | `.claude/hooks/laden.mjs:104`, `scripts/kit/toolchain.mjs:120` |
| Without an anchor the hook does not run and no line reaches the context | the loader refuses | R8 |
| Hook code must run on Node 22, CI tests only 26 | a cold VM has Node 22 | F2, D7 |
| An aborted run leaves `mise`, `pnpm` and `apt-get` running | a timeout stops only the top process | `rails/hooks/lib/run.mjs:27` |
| The SessionStart timeout is 30 s and the script takes minutes cold | | R4, F6, F7, M5 |

In the cloud the first point weighs differently than locally, but it does not disappear: entry point 1 above runs the script once as
root, on the state of that moment, not per session on the chosen branch. A hook that installs on every `startup` therefore
does execute new configuration: that of every branch, also one that an agent pushed. Revised on 25 November 2026: the
[spec cloud-toolchain-zelfherstel](cloud-toolchain-zelfherstel.md) therefore installs only if the input of the
installation is equal to `main` ([ADR 0112](../adr/0112-cloud-toolchain-herstel-bij-startup.md)).

## Acceptance criteria

- **cloud-zelfinstallatie/AC-1** — Given a `$HOME` in which `.bashrc` is a link to a path in a directory that does not
  exist, and a start `PATH` on which `$HOME/.local/bin` comes before every other `node`, when `scripts/cloud-setup.sh`
  runs, then it ends with exit 0 and the output contains `! ~/.bashrc not writable; PATH goes through ~/.local/bin`. The line
  names the first route, in the order of the design, that does work.
  Fails on the current code (F3). Test: `test/scripts/cloud-zelfinstallatie.test.ts`
- **cloud-zelfinstallatie/AC-2** — After a successful run `$HOME/.local/bin/node` and `$HOME/.local/bin/pnpm` are symbolic
  links to exactly the path that `mise which node` and `mise which pnpm` give, and not to a path under the
  shims directory of mise. A second run leaves them alone; if `mise which` gives another path afterwards, they point after the run
  to that path. An existing regular file in that place is not overwritten, and an empty or failed `mise which`
  creates no link: the script then gives a `!` line and counts the route as not written. The test extends the mise stub
  with `which`, pointing to a node stub that gives the version of `mise current node`. Test: `test/scripts/cloud-zelfinstallatie.test.ts`
- **cloud-zelfinstallatie/AC-3** — Given `CLAUDE_ENV_FILE` points to a file, when the script succeeds, then that
  file contains exactly one `export PATH=` line with `$HOME/.local/bin` before the shims directory, also after a second run, and other
  lines in that file remain; without the variable the script creates no file. The line that the script adds to `~/.bashrc` has the same
  order. Test: `test/scripts/cloud-zelfinstallatie.test.ts`
- **cloud-zelfinstallatie/AC-4** — Given a start `PATH` without `$HOME/.local/bin`, no `CLAUDE_ENV_FILE` and a
  `.bashrc` as in AC-1, when the script has finished installing, then it ends with exit 1 and the text
  `✗ node on PATH is` with the version found and the version of `mise current node`. With the same setup and a writable `.bashrc` it
  ends with exit 0 and the line `! ~/.local/bin is not before the system node: hooks and git hooks stay on <versie>`
  (F13). Test: `test/scripts/cloud-zelfinstallatie.test.ts`
- **cloud-zelfinstallatie/AC-5** — Given `apt-get update` or `apt-get install` ends with an error, when the script runs, then the
  output contains `! bubblewrap and socat not installed (apt-get exit`, the later steps run and they determine the exit code.
  Fails on the current code. Test: `test/scripts/cloud-zelfinstallatie.test.ts`
- **cloud-zelfinstallatie/AC-6** — Given a directory with `<a>/scripts/cloud-setup.sh` and `<b>/scripts/cloud-setup.sh`, when
  `scripts/cloud-omgeving.sh` starts in that directory, then it runs both, sorted with `LC_ALL=C`, each with a line
  `→ <pad>` before it, and the exit code is that of the first script that fails, otherwise 0; a script in `node_modules` or deeper
  than `<naam>/scripts/` does not count. If it starts in the root of a repo, it runs `./scripts/cloud-setup.sh` of that
  repo (in the template also the overlay `starter/scripts/cloud-setup.sh`; the field starts one level higher and does not reach it). If it finds nothing, it ends with exit 1 and
  `✗ scripts/cloud-setup.sh not found under <map>`. The file names no repo name and is smaller than 64 KB.
  Fails on the current setup (F1). Test: `test/scripts/cloud-omgeving.test.ts`
- **cloud-zelfinstallatie/AC-7** — `docs/ENVIRONMENT.md` names under "Opzetten" the file `scripts/cloud-omgeving.sh` as
  the content of the field, one environment for all repos from the template, and nowhere any more `bash scripts/cloud-setup.sh` as
  the text for that field. The table "What the script does" names the three routes to `PATH`. The line and the problem about
  `Sandbox required but unavailable` have been replaced by the start message from F5, and "Problemen" names exit 127 with the
  cause from F1. `README.md` (Cloud) and the header comment of `scripts/cloud-setup.sh` say the same.
  Test: `test/docs/cloud-zelfinstallatie.test.ts`

## Edge cases

| Situation | Behaviour |
|---|---|
| Environment with one repo | the environment file finds one script |
| Session with several repos from the template | every script runs (AC-6); the links in `~/.local/bin` point to the last one; `mise exec` stays right per repo and `feiten.mjs` reports a difference in pin |
| Repo without `scripts/cloud-setup.sh` in the same environment | exit 1 with the text "nothing found"; on 19 November the session started anyway (F2), the documentation says it does not (D3) |
| Script by hand in the session, `.bashrc` read-only | AC-1 |
| `~/.local/bin` not on `PATH` (M3 turns out otherwise) | route 2 or 3; fails only if those are not there either (AC-4) |
| Pin in `mise.toml` or `package.json` changes | the next run switches the links (AC-2); until then `feiten.mjs` reports `✗ toolchain missing` |
| Session starts from the cache without `node_modules` (M6) | `feiten.mjs` reports it; the repair is `bash scripts/cloud-setup.sh`, 18 s for `pnpm install` (F7) |
| Environment with a cache of another repo (M6) | not measured; see Design, point 1 |
| Local (WSL) | no change: `scripts/bootstrap.sh` stays the way and does not call this script |

## Also affects

- `scripts/**` is on `voorReview`, `test/**` on `gate` (`.claude/gates.json`): no critical work, the owner merges.
  No change to `.claude/settings.json`, `rails/hooks/**`, `docs/framework.md` or an ADR.
- `test/scripts/cloud-setup.test.ts`: the existing tests stay green; the setup now does not put `$HOME/.local/bin` on
  the start `PATH` (`test/scripts/cloud-setup.test.ts:102`), so the new tests get a setup of their own.
- The hooks and git hooks start `node` via `PATH` (`.claude/settings.json:165`). With the link they run in the cloud
  on Node 26 instead of 22, like CI; that repairs F13. During a repeated run with the fallback the link is briefly
  broken (`scripts/cloud-setup.sh:81` deletes the target directory first).
- `pnpm ratchet` (check-docs: paths and links), `pnpm test:unit`, `pnpm lint`, `pnpm format:check`.
- `CHANGELOG.md` and `docs/template-changelog.md`: an app takes this over with a template update and then sets up its
  environment again.
- `docs/roadmap.md`: see OV-4.

## Out of scope

- Installing via a SessionStart hook: built in the [spec cloud-toolchain-zelfherstel](cloud-toolchain-zelfherstel.md)
  (OV-1 revised). A session that runs the setup without asking: see OV-2.
- Whether the sandbox and the role gate shield in the cloud (#462, spec bewaking-zichtbaar). This spec makes the toolchain
  present; it claims no safeguards.
- A Project thread: no hook from the repo runs there (D4); the environment file does work there.
- Another source for Node. In the second session `node-linux-x64@26.11.1` from the npm registry was the only reachable
  source (sha512 from the registry); under Trusted `nodejs.org` is reachable (D7).
- Creating or filling the environment itself from the repo: there is no route for that (D1).
- A base image of our own, a self-hosted environment, or the local stack in the cloud.

## Test plan

**Step 0 — now, without code.** The owner puts the text from the PR description (the environment file in its first form)
into the "Setup script" field of their environment and starts a new session. Expected: "Setup script" green and
`node scripts/kit/feiten.mjs` without `✗ toolchain ontbreekt`. This repairs F1; F3 then does not occur, because the
script runs before the session.

**Step 1 — measure in that session**, result in the PR description:

1. M3: `echo "$PATH"` and `type -a node`; and after a commit and the end of a turn: do the pre-commit hook and
   the Stop hook still run on Node 22 (F13)?
2. M2: `command -v bwrap`, `touch "$HOME/.local/proef"`, `touch ../proef`, `grep -c ' ro,' /proc/self/mountinfo`.
3. M1: `ls .git/agent-meting .claude/hooks/.cache` after a few tool calls.
4. M5: the duration of "Setup script" on the start screen.
5. M6: a second new session on the same environment; `ls node_modules/.modules.yaml` and whether "Setup script" was skipped.

**Step 2 — build** (AC-1 up to and including AC-7): unit tests with stubs like the existing ones, then the same trial as step 0 with
the file from the repo, and once `bash scripts/cloud-setup.sh` by hand in a session without a configured environment
(F3 must not recur).

**Step 3 — an app.** A new app from the template (`START-NIEUWE-APP.md`) in the same environment: same result without
configuring anything.

The result of steps 0 and 1 is in the PR before the merge: M3 and M6 can change points 1 and 2 of the design.

Every negative test fails on the current code (R-PRIN-04).

## Open questions

OV-1 to OV-4 decided according to the recommendation (owner, 23 November 2026): no hook that installs by itself in the cloud, the question
of OV-2 lapses, `bubblewrap` and `socat` stay non-fatal, and the roadmap item under Decisions is thereby settled.
OV-1 revised (owner, 25 November 2026): option (b), after the incident with an environment cache from before a pin bump; see
[spec cloud-toolchain-zelfherstel](cloud-toolchain-zelfherstel.md) and [ADR 0112](../adr/0112-cloud-toolchain-herstel-bij-startup.md).

- **OV-1** — Will there afterwards be a hook that installs by itself in the cloud (zero manual work)? Options: (a) no, one environment per
  account is enough; (b) yes, only on `startup` in the cloud, with an ADR that revises 0085 (rejected alternative) and 0061;
  (c) yes, on every session start. Recommendation after the measurements: (a). The hooks run (M1), so (b) is possible, but the environment
  already provides the toolchain and (b) requires a revision of two ADRs; (c) not, for the reason why 0085 rejected it.
- **OV-2** — May a cloud session run `bash scripts/cloud-setup.sh` without asking when `feiten.mjs`
  reports `✗ toolchain ontbreekt`? That changes R-TOOL-01 and claude-sandbox-werkstraat/AC-12 (threshold A3). Recommendation: yes,
  only with `CLAUDE_CODE_REMOTE=true`, in the same follow-up spec as OV-1: the VM is disposable and the script is the same
  as what the environment file runs. Recommendation after the measurements: the question lapses. In the measured session the sandbox is
  active and `~/.local` read-only for the Bash tool (M2); a session cannot install the toolchain there, with or
  without approval. On 19 November mise did get into `/root/.local/bin` earlier that day (F3); that difference has not been explained.
- **OV-3** — Do `bubblewrap` and `socat` stay in the script now that the session starts without them? Recommendation: yes, non-fatal (point 3):
  the cage (ADR 0072) needs bubblewrap and in the cache the step costs nothing.
- **OV-4** — Is there a roadmap item for this (R-PRIN-08)? Recommendation: yes, one item that points to this spec; the
  trigger is the incident of 19 November. The owner chooses the place.
