---
status: approved
namespace: pnpm-sandbox
---

# One installation path for pnpm, tested in a strict cage

## Goal

A new version of pnpm or Node that wants to write outside the worktree shows up in `gate:fast` of the PR that bumps the
version, not only later in a cloud session. To get there, `worktree-install.mjs`, `cloud-setup.sh` and `bootstrap.sh`
install through one module.

## Background

- pnpm 12 (#984) puts its store lock in `$XDG_RUNTIME_DIR`, and without that variable in `/tmp` (ADR 0110).
  `worktree-install.mjs` got its own `XDG_RUNTIME_DIR` for that. `cloud-setup.sh` did not, and failed inside the
  sandbox of a cloud session with `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK` (fixed in #997).
- The major checklist (`.github/pull_request_template.md`, item 3) asked for `cloud-setup.sh` in a fresh cloud session.
  That did not catch this, because at container start the script runs outside the sandbox. A rule in prose is not a check
  (R-DOC-02).
- `cloud-setup.sh` reported the lock error as "waarschijnlijk geen netwerk". That message sent the diagnosis in the wrong
  direction.
- The existing cage (`scripts/kit/kooi.mjs:76`, `:83`) makes `/tmp`, `/run`, `/var/run` and the home directory a writable
  tmpfs and sets `TMPDIR=/tmp` (`:94`). A test in that cage therefore does not see writes to those places (spec review, B1).

## Roles and who sees what

Only the development environment and CI; no app roles. The owner sees the result as a red or green `gate:fast` on a PR.

## Data changes (with grants)

n/a — no database, migration or grant.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service of the app; pnpm fetches packages from the registry as a development tool.

## Copy the shape of

- `scripts/kit/worktree-install.mjs`: the pure core `worktreeInstallCommando` (pnpm arguments and XDG directories under one
  base directory), creating `XDG_RUNTIME_DIR` (0700) before pnpm starts, and the message when pnpm does not start.
- `scripts/kit/kooi.mjs`: `bwrapArgs` and `inKooi`, extended with an option instead of a second cage.
- `test/rails/ci-scan.test.ts`: a cage test with `ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding)`. Locally
  without bubblewrap it is skipped; in CI skipping is red (ADR 0088).
- `test/support/absence.ts`: `expectAbsent` with `AbsenceExamples` (`recognizes`, `allows`) for the text rule of AC-5.

## Reuse and UX

- No UI. Existing scripts: `scripts/kit/worktree-install.mjs`, `scripts/cloud-setup.sh`, `scripts/bootstrap.sh`,
  `scripts/kit/kooi.mjs`.
- **Cage.** `inKooi(commando, { werkmap, env, timeout, streng })`. With `streng: true`, `/tmp`, `/run`, `/var/run`, the
  home directory and `XDG_RUNTIME_DIR` become an empty, read-only directory. Order of the arguments: first all `--tmpfs <map>`,
  then the toolchain binds, then the bind of the worktree, and last all `--remount-ro <map>` (nested directories such as `/run` and
  `/run/user/<uid>` and mount points under the home directory still need the tmpfs writable). That way the home directory and sockets under `/run` stay invisible (kooi/AC-4 keeps applying), and writing in
  those directories fails. Outside the worktree only the volatile `/dev` (with `/dev/shm`) stays writable, as in the cage now;
  `TMPDIR` is `<werkmap>/tmp` (created).
  Without `streng` the behaviour stays exactly as it is now. CLI: `--streng` before `--werkmap`.
- **Installation module.** New: `scripts/kit/pnpm-installeer.mjs`, without dependencies. The pure core
  `pnpmInstallCommando(basis, { modus, cloud })` returns `{ command: 'pnpm', args, env }`:
  - `modus: 'werkmap'`: arguments `install --frozen-lockfile --package-import-method=copy --store-dir=<basis>/store --cache-dir=<basis>/cache`,
    environment `XDG_DATA_HOME=<basis>/data`, `XDG_CACHE_HOME=<basis>/xdg-cache`, `XDG_STATE_HOME=<basis>/xdg-state`,
    `XDG_RUNTIME_DIR=<basis>/xdg-run`. Those are exactly the values of `worktreeInstallCommando` (`worktree-install.mjs:63-79`).
  - `modus: 'setup'` (main checkout and cloud container): arguments `install --frozen-lockfile`, environment only
    `XDG_RUNTIME_DIR=<basis>/xdg-run`. The usual store, cache and state stay (owner decision, OV-1).
  - `cloud: true` adds `--config.confirm-modules-purge=false` as the last argument.
- The module also exports `installeer({ modus, cloud })`, the only place that starts pnpm for an installation. That function
  creates the base directory and the directories (`xdg-run` with 0700), cleans the environment (removes `npm_config_*`,
  `pnpm_config_*` and `NODE_OPTIONS`, as `pnpmOmgeving` does now), starts pnpm in the current directory (`process.cwd()`), passes the output on, classifies an
  error and returns the exit code of pnpm. `veiligeBasismap`, `pnpmOmgeving` and `miseMappen` move from
  `worktree-install.mjs` to the module; `worktree-install.mjs` imports the module, never the other way round. The base directory is
  `veiligeBasismap()` for `werkmap`, and a new `mkdtemp` under `os.tmpdir()` for `setup`, which is cleaned up afterwards.
- CLI `node scripts/kit/pnpm-installeer.mjs --modus werkmap|setup [--cloud]` calls `installeer`.
- `worktree-install.mjs` keeps its refusals and then calls `installeer({ modus: 'werkmap', cloud })`. `cloud-setup.sh`
  calls `mise exec -- node scripts/kit/pnpm-installeer.mjs --modus setup --cloud`, without the `netwerk` wrapper around it;
  `bootstrap.sh` calls `mise exec -- node scripts/kit/pnpm-installeer.mjs --modus setup`. The `export XDG_RUNTIME_DIR` and
  `trap` from #997 are dropped from `cloud-setup.sh`.
- Messages of `installeer`, verbatim:
  - network error (output contains `ERR_PNPM_FETCH_`, `ECONNREFUSED`, `ETIMEDOUT`, `ENOTFOUND` or `EAI_AGAIN`):
    `✗ pnpm install mislukt (exit <n>): waarschijnlijk geen netwerk → docs/ENVIRONMENT.md, Problemen.`; with `cloud` a
    second line follows, indented by two spaces: `→ staat netwerktoegang van de omgeving op Trusted (claude.ai/code)? Is de proxy bereikbaar?`
  - otherwise: `✗ pnpm install mislukt (exit <n>): zie de pnpm-fout hierboven → docs/ENVIRONMENT.md, Problemen.`
  - base directory cannot be created: `✗ pnpm-installeer: <map> niet aan te maken (<reden>); controleer TMPDIR`, exit 1.
  - stopped by a signal: `✗ pnpm install gestopt door <SIGNAAL>`, exit 128 plus the signal number.
- **Terminal.** If stdout of the process is a terminal, pnpm gets stdin, stdout and stderr of that terminal
  (progress bar and colour, as before this module); the module then cannot classify the output and on an error always reports
  "zie de pnpm-fout hierboven". Without a terminal (cloud, CI, tests) the output runs through the module, which passes it on and classifies it.
- **Signals.** SIGINT, SIGTERM and SIGHUP sent to the module are passed on to pnpm. The module waits until pnpm stops, cleans up
  the base directory of `setup` and stops with the message above.

## Acceptance criteria

- **pnpm-sandbox/AC-1** — Given `inKooi` with `streng: true`, then `: > /tmp/x` fails, writing in `/run` and in the
  home directory fails, a file that the test puts beforehand in the real home directory of the caller is not readable, a unix socket is not
  reachable that the test opens beforehand in its own temporary directory under `/var/tmp` (outside `/tmp`, the home directory and the worktree,
  so hidden only via the branch for `XDG_RUNTIME_DIR`) and sets as `XDG_RUNTIME_DIR`, writing in the worktree succeeds, and `$TMPDIR` equals
  `<werkmap>/tmp`. Without `streng`, `: > /tmp/x` succeeds as it does now. Test: `test/scripts/kooi.test.ts`
- **pnpm-sandbox/AC-2** — Given a fixture project in the worktree with the `packageManager` pin of the repo, zero dependencies and
  a `pnpm-lock.yaml`, when `pnpm-installeer.mjs --modus werkmap` installs the project from that project directory in the strict cage (timeout 120 s), then the
  status is 0 and `node_modules/.modules.yaml` exists. Outside the cage the test looks up the real pnpm binary (`mise which pnpm`, otherwise
  `which pnpm` after realpath), puts that directory at the front of `PATH` and is red, not skipped, if `pnpm --version` differs from the pin.
  Test: `test/scripts/pnpm-installeer.test.ts`
- **pnpm-sandbox/AC-3** — Given the same project in the strict cage, when `pnpm install` starts with the environment of
  `modus: 'werkmap'` but without `XDG_RUNTIME_DIR`, then the status is not 0 and the output mentions
  `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK`, `Read-only file system` or `EROFS`. That proves the cage reproduces the behaviour
  from ADR 0110. If a later pnpm restores the fallback to `/tmp`, this AC is withdrawn via the decision route; AC-1 stays the evidence for the cage.
  Test: `test/scripts/pnpm-installeer.test.ts`
- **pnpm-sandbox/AC-4** — `pnpmInstallCommando` returns for `werkmap`, `setup` and each of both with `cloud: true` exactly the
  arguments and environment from "Reuse and UX". Test: `test/scripts/pnpm-installeer.test.ts`
- **pnpm-sandbox/AC-5** — In `scripts/` only `scripts/kit/pnpm-installeer.mjs` starts a pnpm installation, and
  `scripts/kit/worktree-install.mjs` imports `installeer` from that module. What counts as a call:
  - in a `.sh` file: after removing comments (`#` to the end of the line, outside quotes) and text between
    quotes, a command word `pnpm` followed by the word `install`. A command word is the first word at the
    start of the line, after `;`, `&&`, `||`, `|`, `then`, `do` or after `mise exec --`;
  - in a `.mjs` or `.ts` file: the text `'pnpm'` or `"pnpm"` with `'install'` or `"install"` within 200 characters.
  Recognized: `mise exec -- pnpm install --frozen-lockfile`, `cd x && pnpm install` and `command: 'pnpm', args: ['install']`.
  Allowed: `# pnpm install`, `printf '✗ pnpm install mislukt'`, `'pnpm install --frozen-lockfile'` (step name in
  `scripts/bootstrap.sh`) and `fail "draai eerst pnpm install"` (`scripts/check-image.sh`). The test also runs the rule on the
  current `scripts/` and expects `scripts/kit/pnpm-installeer.mjs` as the only hit. Test: `test/scripts/pnpm-installeer.test.ts`
- **pnpm-sandbox/AC-6** — Given a pnpm stub on `PATH` that writes `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK` and exits with 1,
  when the CLI runs, then the exit code is 1 and the message "zie de pnpm-fout hierboven" is on stderr, without "waarschijnlijk geen
  netwerk". With `ERR_PNPM_FETCH_404` it says "waarschijnlijk geen netwerk", and with `--cloud` also the second line about Trusted and the proxy. Test: `test/scripts/pnpm-installeer.test.ts`
- **pnpm-sandbox/AC-7** — Given a `TMPDIR` under a directory that is not writable (for example `/proc/nee`), when the
  CLI starts with `--modus werkmap` and also with `--modus setup`, then the exit code is 1 each time with the base directory message and pnpm has not started. Test: `test/scripts/pnpm-installeer.test.ts`
- **pnpm-sandbox/AC-8** — `stdioVoor(terminal)` returns `['inherit', 'inherit', 'inherit']` if `terminal` is true and
  `['inherit', 'pipe', 'pipe']` otherwise; `installeer` uses `stdioVoor(process.stdout.isTTY === true)`. Given a
  pnpm stub that writes to stdout whether its stdout is a terminal (`test -t 1`), when the CLI runs under `script -qec`
  (a pseudo-terminal), then the stub reports a terminal; without `script` it does not. Test: `test/scripts/pnpm-installeer.test.ts`
- **pnpm-sandbox/AC-9** — Given a pnpm stub that writes its pid and then sleeps 60 s, when the CLI runs with
  `--modus setup` and receives SIGTERM after the stub has started, then the CLI stops within 5 s with exit code 143 and
  `✗ pnpm install gestopt door SIGTERM` on stderr, the stub process no longer exists and there is no
  `pnpm-setup-` directory left under `TMPDIR`. The same with SIGINT gives exit code 130 and with SIGHUP 129. The signal
  handlers are registered before the base directory is created and removed only after its cleanup, so a signal in
  between does not leave it behind. Test: `test/scripts/pnpm-installeer.test.ts`

## Edge cases

| Situation | Behaviour |
|---|---|
| Locally without bubblewrap, or inside the Claude Code sandbox (no nested namespace) | AC-1 to AC-3 are skipped with the message of `vermogen('kooi')`; CI runs them (ADR 0088). |
| The pin in `package.json` changes (Renovate, major) | The cage test uses the pin of the head; a new pnpm that writes outside the worktree makes `gate:fast` red on that PR. |
| pnpm on `PATH` differs from the pin | AC-2 is red with the found and the expected version; in the cage pnpm would want to fetch another version without a network. |
| `cloud-setup.sh` at container start as root, `TMPDIR` empty | `setup` creates `mkdtemp` under `/tmp`, only for the lock; the store stays the usual one, so the session uses the same store. |
| `XDG_RUNTIME_DIR` already exists in the environment | The CLI overrides it with its own directory, as `worktree-install.mjs` does now. |
| An installation via `pnpm i`, `pnpm add` or a command from a variable | AC-5 does not see that (residual risk); the import requirement in AC-5 covers the known second place, `worktree-install.mjs`. |
| pnpm is missing from `PATH` | The same message as now in `worktree-install.mjs` (`pnpm ontbreekt of start niet … zie scripts/bootstrap.sh`), exit 1. |

## Also affects

- Risk work (installation path of dependencies, cage as a boundary; R-WORK-04): the tester writes the tests after the spec review.
- The existing shielding tests of kooi/AC-4 in `test/scripts/kooi.test.ts` also run with `streng: true`.
- Protected, `voorReview`, owner review: `scripts/kit/kooi.mjs`, `scripts/kit/worktree-install.mjs`, `scripts/kit/pnpm-installeer.mjs`,
  `scripts/cloud-setup.sh`, `scripts/bootstrap.sh`.
- Existing tests that change (reason: the installation path and the message move to the module):
  `test/scripts/worktree-install.test.ts` (import of the core), `test/docs/cloud-zelfinstallatie.test.ts` (the ADR 0110 test from #997
  now checks the call of the module), `test/scripts/cloud-setup.test.ts` (the `mise` stub sees `node … pnpm-installeer.mjs`; the
  expectation "melding met Trusted" on every failed install at `:309` and the expectations at `:145`, `:271` and `:295` follow the new
  messages), `test/scripts/cloud-zelfinstallatie.test.ts` (stub `PATH`).
- Docs: `docs/ENVIRONMENT.md` (table "What the script does", Problemen), `docs/operations/agent-doorloop.md` (worktree-install),
  ADR 0110 (consequence: one path, tested in the strict cage), `docs/template/specs/kooi.md` (the option `streng`). Major checklist item 3 in
  `.github/pull_request_template.md` stays unchanged (`.github/` requires a decision PR); `gate:fast` now tests the sandbox behaviour itself.
- No migration, route, permission or `test/security/resources.ts`; no change in `.github/workflows/`.

## Out of scope

- That a local terminal does not follow a new Node pin of `main` (seen at #997: Node 26.11.1 locally, 26.13.0 on main).
  The preflight check already reports that, with the fix (`mise install`, `scripts/bootstrap.sh`).
- Timeouts of `gate:fast` under load: lesson #1000.
- A sandbox exception for `cloud-setup.sh` in `.claude/settings.json`: the owner did not choose that.
- `cloud-setup.sh` run by hand inside the sandbox of a session: there `~/.local` is read-only, and so is the usual store. The repair
  in a session stays `node scripts/kit/worktree-install.mjs` (mode `werkmap`), which AC-2 tests.

## Test plan

- After the spec review the developer puts down the stub `scripts/kit/pnpm-installeer.mjs` and the option `streng` with the final signatures;
  the tester writes the tests (red on an assertion); then the build.
- Locally: `pnpm exec vitest run test/scripts/pnpm-installeer.test.ts test/scripts/kooi.test.ts test/scripts/cloud-setup.test.ts test/scripts/worktree-install.test.ts`;
  the cage tests are skipped inside the sandbox and run outside the sandbox or in CI.
- CI: `gate:fast` green with the cage tests run, not skipped (evidence via `pnpm pr:verify`). Whether `jdx/mise-action` puts pnpm on `PATH` as a
  shim or as a binary shows in AC-2 in CI; for a shim the test resolves it via `mise which pnpm`.
- In the PR: a measurement of AC-1 to AC-3 outside the sandbox on the local machine.

## Open questions

- **OV-1 ✅ decided** — The cloud keeps its usual store; only the lock (`XDG_RUNTIME_DIR`) comes from the module. Reason:
  container start (root, no `TMPDIR`) and session (another `TMPDIR`) would otherwise have a different store (owner, 2026-11-25).
- **OV-2 ✅ decided** — A test in `gate:fast`, no separate CI job. CI already installs bubblewrap there for the cage
  (`.github/workflows/ci.yml`).
- **OV-3 ✅ decided** — The cage gets an option `streng` in `inKooi`, not a second function (owner, 2026-11-25).
- **OV-4 ✅ decided** — `bootstrap.sh` also installs via the module (`modus: 'setup'`), without an exception in AC-5 (owner, 2026-11-25).
- **OV-5 ✅ decided** — In `streng` the shielded directories become empty and read-only (`--tmpfs` plus `--remount-ro`), not
  visible via `--ro-bind /`. Reason: kooi/AC-4 (home directory unreadable, no sockets) thus also keeps applying in `streng`; the
  alternative would drop that requirement (spec review N1).
