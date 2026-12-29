# Read boundary of the test runner

For each run `scripts/runner.sh` makes a temporary copy of the needed source paths (`RUNNER_INPUTS`).
Tracked files and new, non-ignored source files go along, with their current content; files deleted locally
stay out. Git metadata, personal configuration, loose worktree files, ignored files and `.env*` do not go along.
The fixed test values come from `db/test.env`. The fixed project config `.prettierrc.json` goes along so that the
schema generator uses the same formatting; personal formatter config does not go along. `node_modules` is mounted separately, read-only.

The list `RUNNER_INPUTS` (`scripts/runner.sh`, under `# Alleen benodigde bronpaden`) is the extension point: if a
test needs an extra source path or project config, add it there (host code, so owner review and throwaway CI). An
untracked input file with more than one hard link is refused, also with an owner override: git does not see that the
content of a file can come from outside the repo.

The input mounts of the profile `test` in `compose.yaml` are long bind mounts with `create_host_path: false`. Without
`scripts/runner.sh` the source points to `./.runner-output/geen-invoer-start-via-runner`, a path that creates nothing;
Docker then refuses to start the container because the source directory does not exist and is not created. The dev stack (postgres, mailpit) does not use those mounts and starts
unchanged. `test-pgtap` fails if `db/tests` contains no tests.

The target `gen-volgorde` (`pnpm check:snapshot`, spec `template-update` AC-7) is `gen` without `gen-schema` (the check
compares only the SQL dump after that build; lesson #812) and with one extra step after copying:
the runner asks `scripts/kit/migratie-volgorde.mjs` (host code under `scripts`, started with an empty environment) for the new
names: if an added migration is older than an existing one, all added migrations in the copy, never in the
worktree, get a version after the existing ones, in their version order (that is how production applies them). Each line must be exactly
two bare file names `<14 cijfers>_<naam>.sql`, the source a regular file in the copy and the target free; if the
helper script fails, or gives nothing or another line, the runner stops (`rename_arrival_order` in `scripts/runner.sh`).

## Self-defence of the runner

`scripts/runner.sh` does not trust the caller, not even with an owner override. Before the first git call it:

- removes every `GIT_*` variable from the environment (`GIT_DIR`, `GIT_CONFIG_COUNT/KEY/VALUE`, `GIT_CONFIG_GLOBAL`, ...)
  and sets `GIT_NO_REPLACE_OBJECTS=1` (no `git replace`), `GIT_CONFIG_NOSYSTEM=1` and `GIT_TERMINAL_PROMPT=0`;
- clears `XDG_CONFIG_HOME` and sets `HOME` to the home from the user database (`getent passwd`, on macOS `dscl`), so that
  the global git config (e.g. `core.sshCommand`, `http.proxy`) does not come from a directory the caller chose; if that
  home cannot be read, it stops with exit 1. In the containers `HOME` stays `/tmp` (`compose.yaml`);
- when determining the base, before `ls-remote`, checks the provenance of origin: `git config --show-origin --get-all
  remote.origin.url` gives exactly one value from the repo's own config (`<git-common-dir>/config`, not
  `~/.gitconfig`, XDG or an include file), and `git ls-remote --get-url origin` equals it. Otherwise it stops
  with exit 1. An `insteadOf` or `include` that does not touch origin may stay. Under `CI=true` and with the
  owner override the base determination, and so this check, does not run.

The base is the sha at exactly `refs/heads/main` in `git ls-remote origin refs/heads/main` (with `timeout` if that is
available); a similar ref such as `refs/heads/fix/refs/heads/main` does not count. If ls-remote is unreadable, the sha is
not a valid object id or that commit is missing locally, the runner stops with the message `git fetch origin main`.
Only with an unreadable ls-remote (also after the timeout) a second line follows right after it for an agent in Claude
Code: run the runner command bare, otherwise it stays in the sandbox (`scripts/runner.sh:120`, spec
`claude-sandbox-werkstraat` AC-13). The stderr of git stays discarded.
The hard link check uses `find -links +1`; if `find` fails, the file counts as a hard link and the runner stops.

## Container

The input is read-only in the container. Only `.runner-output` is writable. Symlinks in the selected source paths
and to the dependencies or output directory are refused, also with an owner override. The project name contains a hash
of the worktree path, so that two worktrees with the same directory name do not clean up each other's test stack. Runs in the same worktree
stay sequential.

A synthetic host file exists during each run outside the selected input. `test/isolation/runner-read.int.test.ts`
proves from inside the container that this file is unreadable. The file and the temporary copy disappear on exit,
also on a failed test. The existing host code check and network isolation still apply.

Changes to this host code are tested after review in the throwaway CI (ADR 0044), without a local agent override.

The production smoke in `scripts/check-image.sh` follows the same read boundary: only `package.json`,
`playwright.smoke.config.ts` and tracked or new, non-ignored `e2e/*.smoke.spec.ts` go to a temporary,
read-only projection; `node_modules` gets a separate read-only mount. Private files, `.env*` and Git metadata
do not go along. Symlinks in source paths, their parents or the dependency mount source are refused. The existing cleanup trap
also cleans up the projection on errors. This smoke proves the production SPA without a database; the real-stack e2e stays separate.
