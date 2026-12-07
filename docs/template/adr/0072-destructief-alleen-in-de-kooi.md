# 0072 — Destructive and adopted commands only in the cage

Status: accepted
Revised: 2026-11-03 (#466): punt 2 (de proef schrijft in een alleen-lezen systeemmap; uitwerking en `/proc/sys` alleen-lezen in de
spec)
Revised: 2026-11-10 (#672): gewijzigd door [0088](0088-tests-naar-vermogen.md) punt 2 (een kooitest slaat over waar de kooi
niet kan starten, nooit in CI) en het gevolg dat `gate:fast` zonder bubblewrap rood is
Revised: 2026-11-16 (#745): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Supplements [0045](0045-railwerk.md). Threshold: A4 (new safeguards). Worked out in:
[spec](../specs/kooi.md). Trigger: the incident of 3 November 2026, lessons #461 and #462.

## Context

On 3 November 2026 a cloud session built a prototype that ran the recorded role gate test cases as real commands,
each in its own temporary repository. Among them are deliberately destructive commands (`rm -rf`, `find … -delete`). The
only shielding was the worktree: `cwd` was set to the temporary directory. At least one command ran outside it, and the
container ran as root. As a result `/etc`, the session's working files and the project's local memory directory, among
others, disappeared. The repository on GitHub stayed intact, because nothing had been committed yet.

Three things made that possible:

- **A worktree is no boundary.** An absolute path, `..`, `cd /`, `$HOME`, a glob or a link gets out of it without effort.
- **In a cloud session the local boundary is missing.** Locally every Bash command runs in the Claude Code sandbox
  (bubblewrap): writing outside the project directory fails in the kernel, whatever the command is. In the cloud session of
  this incident, and in that of this decision, there was no bubblewrap and the project hooks did not run: no
  `.git/agent-meting`, no `.claude/hooks/.cache`, and writing in `/root` succeeded. So the role gate and the sandbox were
  both absent there.
- **Nothing in the repository enforces how a test or script runs a shell command from data.** Today four
  tests start a shell with a command text: three on a text that is not literally in the test
  (`test/hooks/rolhek-effect.test.ts`, `test/scripts/runner-trusted-base.test.ts` with a fragment from `compose.yaml`,
  `test/rails/ci-scan.test.ts` with a fragment from `ci.yml`) and one literally (`test/hooks/statusregel.test.ts`). The
  corpus of 0071 would add hundreds.

## Decision

1. **One cage.** A command that can delete or overwrite something outside its worktree and that was not written literally
   for this moment (a row from a corpus, a piece of a config file, generated), or a destructive experiment, runs only via
   `scripts/kit/kooi.mjs`. The cage starts the command with bubblewrap: the whole file system read-only,
   one writable worktree under the system's temporary directory, an empty `/tmp`, empty `/run` and `/var/run` (no
   socket files of docker, Postgres or an ssh agent, because connecting to a socket also works on a read-only mount),
   an empty home directory with only the toolchain read-only in it (no credentials of `gh`, Claude or the proxy), no
   network, no capabilities (not even as root), its own process and session namespace, and the command stops when the
   caller stops or the time is up. The boundary lies in the kernel, not in an analysis of the command text: whatever is in
   the row, outside the worktree it can change nothing and reach nothing.
2. **The cage fails closed.** If bubblewrap is missing, or the trial does not succeed, the command does not run and the cage
   gives an error with the fix. The trial runs once per process before the first command: writing inside the worktree must
   succeed, writing in a system directory must fail because it is read-only. A worktree that is not a real subdirectory of
   the temporary directory (the root of the repository, the home directory, `/`, a link), the cage refuses. A cage test skips
   only where the cage cannot start, never in CI ([0088](0088-tests-naar-vermogen.md)).
3. **A lint rule keeps shell-from-data in the cage.** Outside `scripts/kit/kooi.mjs` ESLint refuses in code and tests:
   starting a shell with a command text (`bash`, `sh`, `zsh`, `dash` with `-c`, also via a path such as `/bin/sh`),
   `shell: true` (any value except a literal `false`) in a `child_process` call, and `exec`/`execSync` from
   `child_process`. There will be no exception list.
4. **A rule for the session itself.** What a session runs ad hoc outside the repository (a prototype in the scratchpad), no
   lint rule sees. For that a rule goes into the rulebook (§11) and one sentence into `AGENTS.md`, the only file that every
   runtime loads, also a cloud session without hooks: such a command goes via the cage (`node scripts/kit/kooi.mjs`); a
   worktree as shielding does not count.
5. **The same cage everywhere.** Locally bubblewrap is already there (`scripts/bootstrap.sh`, the Claude Code sandbox). The
   cloud gets it via `scripts/cloud-setup.sh`, which already installs it. CI installs it in the job of `gate:fast`, with an
   AppArmor profile that gives only `/usr/bin/bwrap` a user namespace (Ubuntu 24.04 restricts that by default); there the
   trial of point 2 runs along, so that a cage that does not shield turns CI red. `scripts/doctor.sh` runs the same trial.
6. *(withdrawn: carried out, lesson #462)*

## Alternatives

- **Test every corpus row in advance for paths outside the temporary repository.** That is the same text analysis that 0071
  is phasing out precisely because it keeps gaps (globs, links, `node -e`, `find -exec`). A missed form here is not a false
  negative in a report, but a wiped machine.
- **`unshare` with a read-only remount.** Works as root, but without root it needs a user namespace that Ubuntu 24.04
  restricts via AppArmor, and you then have to get a recursive read-only mount right yourself. Bubblewrap does exactly
  that, is already present everywhere and is what the Claude Code sandbox itself uses.
- **A container (`docker run --read-only`).** `docker` is excluded for agents (R-TOOL-02) and is not present in the
  cloud.
- **Only a rule in the rulebook.** The incident happened while the session knew that the commands were destructive.
  A rule without a boundary in the kernel and without a lint rule would not have stopped it.

## Consequences

- A cage call costs an extra process (a few milliseconds on this repository), the trial once per test process. It
  grows with the number of commands run, not with the repository.
- A machine without bubblewrap cannot run cage tests. Locally the Claude Code sandbox already requires bubblewrap.
- A deliberate detour (a shell under another name, `spawn` with a computed program name) the lint rule does not see. The
  rule catches the accident, not the adversary; the adversary is stopped by the sandbox, CI and the owner merge.
- A socket file outside `/run`, `/var/run` and the home directory (for example in the repository) stays reachable; the
  template and the local stack put no sockets there.
