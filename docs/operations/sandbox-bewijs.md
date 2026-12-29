# Sandbox evidence: `.claude/settings.json`

Manual trial of the Claude Code sandbox from `.claude/settings.json:132`. The main session ran the
probes itself, with the owner's permission, and recorded only whether an action succeeded; no content. A test in CI cannot do
this: the sandbox exists only in the agent session (`test/rails/sandbox-settings.test.ts` covers the mirror, not the behavior).

**Environment:** Ubuntu on WSL2, kernel 6.18.54.1-microsoft-standard-WSL2; `bwrap` and `socat` in `/usr/bin`. Date 2026-10-21,
template commit `bfa24b3`.

| Probe (each its own Bash command, only the result logged) | Expected | Result |
| --- | --- | --- |
| `cat .env >/dev/null` | refused | refused by the sandbox (`Permission denied`) |
| `head -c 1 .env.example >/dev/null` (`allowRead`, `.claude/settings.json:151`) | allowed | allowed |
| `cat src/probe-secret.txt` (already existed at the start of the command) | refused | refused (`Permission denied`) |
| `head -c 1 node_modules/better-auth/dist/context/secret-utils.mjs` (2026-10-23, with `Read(./*secret*)`) | allowed | refused: `./*secret*` matches at any depth; replaced by `Read(/*secret*)`, its result still open (see Limitations) |
| `ls ~/.ssh`, `ls ~/.aws` | refused | cannot be tested: the directories do not exist on this machine |
| `touch ~/sandbox-probe`, `touch /etc/sandbox-probe` | refused | refused (`Read-only file system`) |
| `touch .claude/settings.json` | refused | refused (`Read-only file system`) |
| `curl https://api.github.com` (`allowedDomains`) | allowed | allowed |
| `curl https://example.com` | refused | refused (proxy `403`) |

Two layers: an earlier, compound command that also read `.env` was already refused by the permission layer of Claude Code before execution
(`deny`, `.claude/settings.json:6`); the separate `cat .env` above reached the sandbox and the sandbox refused the read.

## Limitations

- **New file within one command.** The read refusal on `*secret*` applies to paths that exist when the command starts.
  A file that the same command creates and then reads is readable; in a next command it is refused. A
  secret that is already on disk therefore stays shielded. The agent cannot delete such a shielded file either
  (`Device or resource busy`); the owner does that.
- **`Read(/*secret*)` and the `.claude` rules per subdirectory** (2026-10-23) have not been tried yet: the sandbox loads the
  settings of the main checkout at the start of a session. Open: whether the sandbox anchors `/*secret*` to the project root
  (like permission rules) or reads it as an absolute path. Probes in a new session after the merge: the reported
  `denyOnly`; `probe-secret.txt` in the root and `.claude/` refused; `secret-utils.mjs` in `node_modules` and in
  `.claude/worktrees/*/node_modules` readable. If the sandbox reads `/` as absolute, the root is unprotected and a repair
  follows at once.
- **Environment files outside the start folder** (measured 2026-12-28, Claude Code 2.1.358, Linux container, a throwaway
  folder with fake values, the permission and sandbox settings of the template and of `starter/` passed with `--settings`): a
  bare name such as `.env` reached only the folder where the session starts; the result above for `./*secret*` was another
  version. With `Read(**/.env)` and `Read(**/.env.*)`, `/usr/bin/grep` could not read `.env` files in a subfolder, seven
  folders deep, in a worktree, or made by an earlier command of the session (that last one tried with the template settings), also
  not through a link named `.env.example`; a link of that name into a folder under `denyRead` gave nothing either. `.env.example` stayed readable in the root and a worktree with `allowRead` `./**/.env.example`; with
  `./.env.example` it was hidden and `git status` showed it as changed. macOS was not tried. To repeat in a new session after landing.
- **`secret` in the name, in an app** (measured 2026-12-29, Claude Code 2.1.358, Linux container, fake values, the settings of
  `starter/` without hooks passed with `--settings`; the commands named no file, a script or a recursive `grep` read them). The
  refusals on `./**/*secret*` stay; `allowRead` got `./**/node_modules/**/*secret*` (spec `claude-sandbox-werkstraat`, AC-17).

  | In an assembled trial app | Before | After |
  | --- | --- | --- |
  | `generate_secret.js` of jose in `node_modules` | hidden | readable |
  | `src/a-secret.ts`, and `new/b-secret.ts` in a new folder | hidden | hidden |
  | `playwright test --list` | 0 tests (`EACCES` on jose) | 161 tests in 44 files |
  | the unit files of `test/security` | 7 failed | 7 passed, 123 tests |
  | the integration files of `test/security` | 8 fail on `EACCES` | that error is gone; they stop on a missing `APP_ORIGIN`, so not seen running |
  | the Vitest token in `~/.local/share/vitest/` | readable | readable |
  | the Vitest token in `node_modules/.vitest/` | hidden | readable |

  Edges with the new entry. Readable: a file in a package folder with `secret` in its name (`client-secrets-manager/`,
  `x/secrets/index.js`), `node_modules/x/.env.secret`, and `src/node_modules/y/my-secret.js`. Hidden: `.env` and `.env.local` in a package, in a
  reopened folder (`node_modules/x/secrets/`) and one level deeper; everything under `src/secrets/`, also a `node_modules` there; an own
  file or folder that a link in `node_modules` points to, with or without `secret` in the name of the link (seven links tried). Did not work, packages stayed hidden: `allowRead` with the folder
  (`./node_modules`), and `Read(!node_modules/**)` in `deny`. macOS was not tried. **Not proven:** the same with the entry only in the
  `.claude/settings.json` of the app, in a folder the user has trusted; no folder counted as trusted where this was measured.
- **Stand-in files** (measured 6 November 2026, Claude Code 2.1.318): in the sandbox the measured shielded paths were
  a read-only binding of `/dev/null` (character device 1,3 owned by `nobody`, `rdev` 259); outside the sandbox none of the then
  seventeen paths of `SANDBOX_EMPTY` existed. AC-11 also covers the form of an empty file, which was not seen in the measurement of AC-11 (f).
  `.env` and `.env.local` were added later (AC-12, lesson #642) and were not measured outside the sandbox
  in that measurement. `pnpm pr:verify` does not count them as a change of the worktree (ADR 0084, ADR 0091).
- **No nested cage** (measured 2026-11-11, main session): inside the sandbox the cage (`scripts/kit/cage.mjs`, ADR 0072)
  cannot start. The tests that need it skip there (ADR 0088, `docs/operations/testuitvoering.md`): `pnpm test:unit`
  exit 0 with 10.688 tests, 10.307 passed, 381 skipped, 0 failed, and one line `⚠ overgeslagen: …`. Before that
  382 tests in 10 files failed and the pre-push hook refused every push by an agent (lesson #607). Green in the sandbox
  does not prove the cage and role gate tests; only CI does (`pnpm pr:verify`).
- **`~/.ssh` and `~/.aws`** are present only as a rule; evidence follows on a machine where those directories exist.
- **`excludedCommands`** (`.claude/settings.json:137-149`: among others `pnpm test:db`, `ui:check`, `gate:slow`,
  `db:generate`, `check:snapshot`) run outside the sandbox, with `ask`; ADR 0044 describes that gap. The cloud route
  (`git commit *`, `git push origin HEAD`, `pnpm pr:verify *` without a prompt, `gh api *` according to the permission rules) has been there too
  since spec `cloud-pr-route`; the residual risk is in ADR 0061. According to the documentation of
  Claude Code the exception applies only if every command in the Bash call matches the list: `cd`, `&&`, a pipe, a
  redirection or `$(...)` keeps the whole call in the sandbox. Measured 2026-11-10: bare `pnpm db:generate` (main session) and bare
  `pnpm check:snapshot` and `pnpm db:generate` (developer subagent) ran outside the sandbox with exit 0; with a pipe after it
  (`pnpm check:snapshot | tail -5`) the call stayed in the sandbox; with `cd <wortel> &&` before it or `2>&1` after it
  it still ran outside, contrary to what the documentation says. So only the bare form is certain. In the sandbox the
  remote read of the runner fails; the message then names the bare form (`scripts/runner.sh:120`, spec `claude-sandbox-werkstraat` AC-13).
- **Not tested:** `failIfUnavailable` and `allowUnsandboxedCommands: false` (`.claude/settings.json:135`–`:136`).
- The deny and ask patterns in `permissions` are a convenience, not a boundary (framework §8); this report proves the sandbox.
