# Starter ecosystem: design

> **Built; reference (18 December 2026).** The starter described here is built and frozen until decision D1 lands
> (D15). Sizes below may be out of date: count with `git grep -c -e '' -- starter/hooks/guard.mjs`. Open proposals in
> `docs/plans/backlog/framework-refactor.md` §3: P2 changes decision 11, P4 reopens decision 10, P3 adds a floor check
> next to decision 2.

**17 December 2026 · Written as a design before the build.** Step 2 of `docs/plans/backlog/split-inventory.md` §4, decision S1:
the starter gets a new lean ecosystem; the role gate, werkstraat and ratchet stay in the kit. Token levers from
`docs/plans/backlog/framework-refactor-review.md` §5 (cheap builders, about 2 KB always-loaded text, detail in skills)
set the budgets below. The `starter/` paths below are planned; the folder is created at step 3.

Principle: the app gets the full agent street (architect, developer, reviewer, tester; docs optional) and all three
routes of framework §8, but the routes are guarded by agent prompts, the reviewer, CI and the merge rule, not by
today's role gate. The hook guards what an app cannot undo (secrets, history, schema, hooks) plus two role checks (the
tester writes only tests, the reviewer only reads). No path table, no Dutch/English word table, no `feiten.mjs`.

**Hard boundary from day one:** CI, the GitHub ruleset and the owner merge. The hook is a first line that stops
mistakes early; it is not what makes the app safe.

## 1. Thin guard hook (`starter/hooks/guard.mjs`, size in section 1b)

One PreToolUse hook for Bash, Edit, Write, MultiEdit, NotebookEdit and `mcp__*` (the MCP matcher is needed for #19).
The KEEP rows of section 1b are the list to build from; they hold for every agent, except the two role checks below
(tester, reviewer). Bash is read with a tokenizer trimmed from `shell.mjs`; anything it cannot parse (`eval`, `$(…)`
as command word, `sh -c`, a carriage return) is refused. The hook is an allow-list (decision 11): a command word that is
not on it asks. Fails closed: an internal error is exit 2, as `rails/hooks/rolhek.mjs:25-32`.
Where today's role gate asks the main session (#4), the starter hook asks the user (`ask`), for every agent.

**Tester check (~50 lines).** Role from the payload's `agent_type` (as `roleOf` `:394-397`, which reads it at `:120`).
For `tester` only: Edit, Write, MultiEdit and NotebookEdit outside the test paths are refused. Bash is an allow-list,
not a block-list (a block-list misses `node -e`, `perl -pi`, `git apply`, `dd of=`, `git diff --output`): the
reviewer's read list plus the test runners (`pnpm exec vitest run`, `pnpm test:unit`, `pnpm test:db`,
`pnpm exec playwright test`), the checks of its own files (`pnpm typecheck`, and `eslint` and `prettier --check` through
`pnpm exec`, with the options the guard knows and without one that rewrites; spec `guard-fewer-questions`) and `mkdir`, `cp`, `mv`, `rm` with every path inside the test paths; output redirects
only to a test path; anything else is refused. Test paths are a
hard-coded list equal to today's `testpaden` (`.claude/gates.json:95`: `**/*.test.*`, `**/*.spec.*`, `e2e/**`,
`db/tests/**`, `test/**`). Based on `decideByRole` `:729-731` (write rights per role), reduced to this one role.

**Reviewer check (~80 lines, owner decision on #20).** Its `tools` list already excludes Edit and Write; the hook makes
its Bash read-only too. For `reviewer` only: Bash passes when every segment is a program on a short read list
(`git log|diff|show|status|grep|ls-files|blame`, `cat`, `head`, `tail`, `wc`, `ls`, `grep`, `rg`) with no output
redirect, no `-o`/`--output`-style write option, no option that starts a program (`rg --pre`/`--pre-glob`,
`git grep -O`/`--open-files-in-pager`, `--ext-diff`, `--textconv`) and no `.env` path; anything else is refused.
A simplified form of today's list (`REVIEWER_COMMANDS` `:1438`, `reviewerBash` `:1881`, the `rg --pre` warning at
`:210`, `-O` at `:2320`). Architect, developer and docs have no hook limits beyond section 1b.

What stays in the kit, and why, is in the refusal table (section 1b).

Built: `starter/hooks/guard.mjs`, tests in `test/starter/guard.test.ts` (one refusal test and one allowed-case test per
KEEP row, plus one table per review round). Choices beyond the table: `Read`, `Grep` and `Glob` are checked for secrets
too (#1); Edit, Write, MultiEdit and NotebookEdit outside the worktree are refused like #18, and a write under
`.claude/hooks/` or to `.claude/settings*.json` asks, and so does a shell write to a file Edit asks about (`.github`, `package.json`,
`pnpm-lock.yaml`; spec `docs/template/specs/guard-asks-like-edit.md`); the tester allow-list also admits `git add <test paths>` and
`git commit` without `-a` (the risk route needs the tester to commit first); `gh api graphql` mutations are refused as
a whole; `gh` groups outside `pr issue run repo release search workflow api auth browse status` are refused (#11). A
file that `gh` sends from outside the worktree and the temp directory (also `/tmp`) asks (#33, spec
`docs/template/specs/guard-gaps-followup.md`): `--body-file`, `--notes-file`, `--input`, `-F`, a `=@` field and the
assets of `gh release upload` and `create` (also as `new`). A commit or push asks when a file that decides what the git
hooks start is not that of `origin/main` or of the merge-base with it, in the worktree or in the index, and is refused
behind, or at the same time as, a command on the same line that is not on its free list (#35, spec
`docs/template/specs/starter-guard-commands.md`).

What the hook is, honestly (decision 11). It is a best-effort first line, not a complete filter: bash can express the
same action in more ways than any parser here reads, and three review rounds each found new ones. So the hook is an
allow-list with an ask fallback. It refuses the KEEP rows and the clearly dangerous forms. It also refuses a known wrong
form that has a right one, and names the right form, so that an unattended agent goes on by itself (#36, spec
`docs/template/specs/guard-fewer-questions.md`). Anything else it does not recognise as safe asks the user, and a false
positive there asks rather than refuses.

- A command word must be on a fixed list (read tools, `pnpm`/`node` scripts by name, `git`, `gh`, the file writers
  `cp mv mkdir rm rmdir touch tee sed ln chmod`, `cut sort uniq tr` (`sort` and `uniq` only in a form that writes
  nothing) and a few more). Any other program asks. A `for`, `while` or `until` loop is refused (#36). Shell keywords (`!`,
  `{`, `case`, `((`, `[[`) and builtins that assign or run text later (`trap`, `alias`, `let`, `mapfile`, `read`,
  `set`) ask; next to `git`, `gh`, a writer or a launcher they are refused.
- `git` has its own subcommand list (read commands, `add commit switch checkout stash reset restore rm mv rebase clean
  fetch pull push`, `merge-base`, `tag`); another subcommand asks. `git bisect run`, `submodule foreach`,
  `filter-branch`, `difftool -x`, `grep -O`, `--upload-pack`, `--receive-pack`, `--exec`, `clone -u`, `--output`,
  `--ext-diff`, `--textconv` and `rg --pre`/`-z` are refused in every role. `git` and `gh` are refused under `xargs`,
  `parallel` and as a `find -exec` body. Work that was never committed asks before git throws it away (#32): `clean`
  outside a dry run, `reset --hard`/`--merge`, `stash` with `-u`/`-a`, `stash drop`/`clear`, `checkout` and `switch`
  with force, `rm -f` (spec `docs/template/specs/starter-guard-gaps.md`).
- Launchers that run their arguments (`pnpm exec`, `npx`, `mise exec`, `env`, `nice`, `timeout`, `xargs`, `sudo`) are
  unwrapped with an exact option table and the inner command is checked as if typed alone; an option the table does
  not know refuses (wrappers) or asks (`pnpm`, `npx`, `mise`). A `pnpm` script by name with extra arguments asks, except
  `test:unit` with what `vitest run` may have and `new:resource` in its own form. Dev
  tools (`vitest playwright tsc eslint prettier vite`) pass with the options of a small table; any other option asks,
  and `--outDir`, `--emptyOutDir`, `-o`, `--output*`, `--outFile`, `--config` and `-c` always ask.
  `prettier --write` passes on files named one by one that Edit may change without a question.
  `xargs` with a program passes only directly behind a list of files (`git ls-files`, `git diff --name-only`, `git grep`,
  `grep` or `rg` with `-l`, `rg --files`, `ls`, `find`), with `grep`, `rg`, `head` or `tail` as filter, or behind an `echo`
  of plain names; each has a table of options that pass, and anything else is refused. A launcher under `xargs` counts as
  a wrapper: the program behind it is judged (spec `starter-guard-commands`). A launcher that can fetch a package asks, next
  to what the command behind it gives: `npx` with a name that is no dev tool, `pnpx`, and `mise exec` with a tool other
  than `node` or `pnpm`. A write under `find -execdir` or `-okdir` asks too.
- `git`, `gh` and redirect targets refuse a word with `$`, a glob, a brace (as `{a,b}` or `{1..3}`; `@{u}` and
  `HEAD@{1}` are plain) or a line continuation. A writer refuses `$` and asks for a glob in a path that matches nothing
  protected and stays in the worktree (`rm *.log`, `rm -rf dist/*`); the one variable a writer may name is a leading
  `$TMPDIR`. A `$` in the value of `-m`/`--message` asks (use single quotes or `-F`). A bracket in a pattern is read
  at least as broadly as the shell reads it, and one that the guard does not read exactly counts as anything (spec
  `starter-guard-brackets`, `starter/hooks/guard.mjs` `bracketClass`).
- Environment assignments: `NODE_ENV`, `FORCE_COLOR`, `NO_COLOR`, `DEBUG`, `TZ`, `LANG`, `LC_*`, `GIT_PAGER=cat` and
  `PAGER=cat` pass, any other name asks, and the names that change what git, the shell, a path or a loaded library
  means (`TMPDIR`, `HOME`, `XDG_*`, `CDPATH`, `GIT_*`, `LEFTHOOK*`, `PATH`, `IFS`, `GH_*`, `LD_*`, `DYLD_*`,
  `npm_config_*`, `PNPM_*`, `BASH_FUNC_*`, `BASH_ENV`, `NODE_OPTIONS`) are refused in every form.
- Paths are resolved with symlinks followed (the part that exists) before the protected and outside checks. `cp`,
  `mv`, `ln`, `install` and `rsync` into a directory are judged by `<dir>/<basename(source)>`; the directory itself
  counts as everything under it only with `-r`/`-a`. `sed` scripts are read command by command: an `e` command or flag
  is refused, the file of `w`/`W` is a write target, a script the reader cannot follow asks. `tar` and `rsync` options
  that run a program ask. In a working directory inside `.git` (or outside a repository) writes are refused.
- A commit message with `$(cat <<'EOF' ...)` is a command substitution and is refused; use `git commit -F <file>`.
- MCP: file-write tools and GitHub review, label and status tools are refused; creating a PR and commenting pass; a
  tool with a read verb (`get list search read view fetch find describe show`) passes unless its name also says `run`, `execute`,
  `trigger` or `dispatch` (`query` is no read verb: it can run SQL); every other tool asks (`execute_command`,
  `run_workflow`, `rerun_*`, `cancel_*`, `dispatch_*`). String inputs of every MCP tool are
  checked for secret paths.

Known gaps, accepted (nothing here is a completeness claim):

- Scripts the agent wrote: `node scripts/x.mjs` and `bash scripts/x.sh` run whatever the script does; the hook only
  checks that the path is a repo script under `scripts/`, resolved from the repo root, and asks when `package.json` has a
  script that starts that file under a name that asks (spec `starter-guard-commands`).
- Unmodelled exec forms: programs on the list can still start others the table does not know (`find -exec` bodies are
  read, `awk`, `perl`, `ruby` and `dd` only by their `-i`/`of=` forms, `tsc` and `vite build` write what their config
  says). Options are matched by spelling; a program started through a git alias or config key the guard did not see
  set is not seen.
- Work that was never committed (#32), because the guard does not know what is committed: `rm` and `rm -r`,
  `git checkout` and `git restore` on files or directories without protected files, `git mv -f`,
  `git rebase --abort` and `--skip`.
- KIT row #26: `git diff --output` is refused in the spelled forms (also abbreviated); a file written through any other
  git mechanism is not seen.
- Recursive reads that reach `.env` (`grep -r x .`, `rg x`, `find . -exec cat {} +`) are not caught by name.
- `git apply` and `patch` read their target paths from a patch (stdin or a file); `git apply` asks, the paths are not
  judged.
- MCP issue creation is refused: the issue tool of the GitHub server (`issue_write`) also sets labels, so a lesson
  issue cannot be created through MCP until the owner decides on a narrower rule.
- Archive members on extraction: `tar -x`, `unzip` and the like are judged by their `-C`/`-d` directory, not by the
  paths inside the archive.
- Scripts that pass by name (`pnpm test`, `lint`, `typecheck`, `build`, `check`, `dev` and their `:suffix` forms, also
  `lint:fix`) run whatever `package.json` says; the hook does not read it. So does exactly `pnpm schema:from-ci`, which
  also runs outside the sandbox (ADR 0131).
- Test runners (`vitest`, `playwright`, `pnpm test:unit`) run code the agent wrote.
- The `gh` label check matches any single-dash word that contains an `l` (`-lbug`, `-dl bug`, but also `-lorem` as a
  value), so it can refuse a harmless `gh pr create` or `gh pr edit`; refusing is the safe side.
- A command the user approves at an `ask` is no longer checked.

Because the hook refuses or asks about what it cannot read, some harmless commands are refused or asked too. The hard
boundary is the sandbox, CI (`check:migrations`, `check:snapshot`) and the GitHub ruleset (no push to `main`,
required checks, decision 6), not this file. For the owner boundary: GitHub does not enforce it. The hook and the merge
script stop mistakes. The owner reviewing and landing owner-path PRs in the GitHub UI is the real control (decision 10).

The starter ships `.claude/settings.json` with the hook registration, the `.env`/secret deny list and the sandbox
block (permissions deny `settings.json:5-29`, sandbox `denyRead`/`allowRead` from `:162`), and keeps `kooi.mjs` (on the manifest) for destructive experiments; the app
`CLAUDE.md` keeps one line on that.

Tests: one table-driven `test/starter/guard.test.ts` (the unit project only picks up `.test.ts`), filled from the
evidence tests named in section 1b, no corpus.

## 1b. Role-gate refusal table (owner approves before building)

Every refusal category of today's role gate (`rails/hooks/lib/rolhek.mjs`, `rails/hooks/rolhek.mjs`, the hook libraries)
with a verdict: **KEEP** in the starter v1 hook, or **KIT** (comes back per kit release when an app needs it, S3). Rule:
what protects the app or the repo goes along; in doubt, KEEP. Evidence: the `test/hooks/` files (or other test path)
whose cases the starter test copies.

| # | Category | Source | Verdict | Evidence tests |
|---|---|---|---|---|
| 1 | Secrets and `.env`: read, edit, Bash naming them; token release (`git credential`, `gh auth token`) | `settings.json:6-29`, `subagentTokens` `:2146` | KEEP (all agents; deliberately wider than today, where token release is refused for subagents only) | `test/rails/sandbox-settings.test.ts`, `rolhek-lezen` |
| 2 | Hook skipping: `--no-verify`, `commit -n`, `LEFTHOOK=`, `core.hooksPath` | `:1931`, `:2270-2273` | KEEP | `rolhek.test.ts:218-219`, `rolhek-onderhoud` |
| 3 | Git config or directory via env (`GIT_CONFIG_*`, `GIT_DIR`, also `export`) | `:1938-1940` | KEEP | `rolhek-vertrouwde-basis-env` |
| 4 | Config that persists a program (`core.pager`, `core.fsmonitor`, …) | `gitPersistsProgram` `:2476` | KEEP (ask) | `rolhek-git-config` |
| 5 | Writes into `.git/` (hooks, config), also the file of `git bundle create` and `git archive -o` and the folder of `git format-patch -o` | `inGitMap` `:797` | KEEP | `rolhek-git-map`, `guard-hard-core` |
| 6 | Moving the trusted base (`update-ref`, `remote.origin.*`, `replace`, `symbolic-ref`, a branch or tag named `origin/main`) and resetting, deleting or renaming `main` (`branch`, `checkout -B`, `switch -C`, `worktree add -B`) | `movesTrustedBase` `:2429` | KEEP | `rolhek-vertrouwde-basis`, `vertrouwde-basis-anker`, `guard-hard-core` |
| 7 | Push to `main`, force-push, delete `main` (also via `gh api`), also `--all`, `--mirror`, `--branches` and the refspec `:` | `:2276-2278`, `apiVerzetMain` `:2962` | KEEP | `rolhek-onderhoud`, `rolhek-aanvalscorpus`, `rolhek-netwerkvorm`, `guard-hard-core` |
| 8 | Merge and auto-merge via `gh`, `gh api`, GraphQL, raw-text safety net | `ghForbidden` `:2862`, `rawForbidden` `:1216` | KEEP | `rolhek-pr-merge`, `rolhek-merge-woord`, `rolhek-gh-allowlist` |
| 9 | Approve, review comments, statuses by the agent | `:2852`, `apiWritesSelfReview` `:2894`, `:2905` | KEEP | `rolhek-gh-allowlist`, `rolhek.test.ts` |
| 10 | Labels on PRs | `zetLabel` `:2875` | KEEP | `rolhek-label` |
| 11 | Hidden `gh`: alias, unknown group, glob or variable that can be `gh` | `:2850-2851`, `globForGh` `:2004` | KEEP | `rolhek-gh-allowlist`, `shell-glob-klasse-bash` |
| 12 | Unparsable command: `eval`, `sh -c`, `env -S`, non-literal command word | `vangnetten` `:856`, `:880` | KEEP (fail closed) | `rolhek-beslisroute`, `rolhek-aanvalscorpus` |
| 13 | Git alias with `!` or `--config-env` | `shellAlias` `:2363` | KEEP | `rolhek-gh-allowlist` |
| 14 | Setting `CI=` locally | `:1933` | KEEP | none yet: new case |
| 15 | Generated files (also via heredoc) | `decideFile` `:509` | KEEP | `rolhek.test.ts:88,191` |
| 16 | Committed migrations, fail closed without `origin/main` | `:513-517` | KEEP | `rolhek-migratie`, `rolhek-migratie-basis`, `rolhek-anker-migratie` |
| 17 | Tester writes only in test paths (Edit and Bash) | `decideByRole` `:729-731` | KEEP (one role) | `rolhek-railgaten`, `werkstraat-tester-rol` |
| 18 | Destructive writes outside the worktree (`rm -rf ..`, `find / -delete`, archives) | `treeRoot` `:1422`, `archiefViaBash` `:1360` | KEEP | `rolhek-schrijfgaten`, `rolhek-archief-bash`, `rolhek-indirect-writes` |
| 19 | MCP file-write tools (skip lefthook) | `decide` `:127` | KEEP | `rolhek-netwerkvorm-vervolg` |
| 20 | Reviewer Bash read list (simplified) | `:1438-1900` | KEEP (owner decision) | `rolhek-lezen`, `rolhek-reviewer-opties` |
| 21 | Write rights of other roles, unknown agent = strictest | `:729`, `roleOf` `:394` | KIT | `rolhek-beslisroute`, `rolhek-onbekende-rol` |
| 22 | Subagent-only refusals (push, rebase, `reset --hard`, `gh issue`, formatting) | `:2283-2286`, `subagentGitHub` `:2126` | KIT | `rolhek-developer`, `rolhek.test.ts` |
| 23 | Gate paths and owner paths, `package.json` scripts | `padtabel.mjs`, `:734-760` | KIT (ruleset + review) | `rolhek-voorreview`, `rolhek-onderhoud` |
| 24 | Spec status transitions, "built" status | `:536-660` | KIT (S2) | `rolhek-gebouwd-afgeleid`, `rolhek-template-specs` |
| 25 | Existing-test protection | `:697-720` | KIT (decision 2) | `rolhek-nieuwe-test`, `rolhek-testakkoord-melding` |
| 26 | `git` write options (`--output`, pager) | `gitWriteOptions` `:2314` | KIT for other roles; tester and reviewer are covered by their allow-lists (17, 20) | `rolhek-schrijfgaten` |
| 27 | Whole-repo `pnpm format`, `new:resource` role check | `wholeRepoFormat` `:1942-1947`, `:1956-1957` | KIT | `rolhek-format-write` |
| 28 | Kit scripts and runner trust (`pr:merge`, `pr:resolve`, anchors, fresh main) | `kitScript` `:196`, `verse-main.mjs` | KIT; the starter merge script gets one allow rule (decision 5) | `rolhek-pr-merge`, `rolhek-script`, `rolhek-verse-main` |
| 29 | Lesson-issue route | `ghIssue` `:2645` | KIT (S3) | `rolhek-leerpunt` |
| 30 | Network-form drift, sandbox placeholders | `decideNetwerkvorm` `:3082`, `sandbox-plaatshouders.mjs` | KIT (cloud tooling) | `rolhek-netwerkvorm-context`, `sandbox-plaatshouders` |
| 31 | Hooks loaded from `main`, werkstraat, SubagentStop feedback | `zelfladend.mjs`, `werkstraat.mjs` | KIT (decision 1: copy in app) | `rolhek-zelfladend`, `werkstraat` |
| 32 | Throwing away work that was never committed (`clean`, `reset --hard`, forced `checkout`, `stash drop` and the like) | spec `starter-guard-gaps` | KEEP (ask) | `test/starter/guard.test.ts` |
| 33 | A file that `gh` sends from outside the worktree and the temp directory | spec `guard-gaps-followup` | KEEP (ask) | `test/starter/guard.test.ts` |
| 34 | A lesson or comment for the kit goes only through `pnpm issue:leerpunt`, in its exact forms, from the main session | spec `app-lessons` | KEEP (refuse and ask) | `test/starter/guard-lesson.test.ts` |
| 35 | A commit or push while a file that decides what the git hooks start is not that of `origin/main`, or behind a command on the same line that is not on the free list | spec `starter-guard-commands` | KEEP (ask and refuse) | `test/starter/guard-hook-files.test.ts` |
| 36 | A known wrong form that has a right one: `pnpm --dir` with its own folder, `sed` and `perl` in place, `python` with its script in the command, a loop | spec `guard-fewer-questions` | KEEP (refuse) | `test/starter/guard-fewer-questions.test.ts` |

Totals: 31 categories, 20 KEEP, 11 KIT (approved by the owner on 17 December 2026, with #20 moved to KEEP).
#32 was added later (the owner said yes on 24 December 2026): 32 categories, 21 KEEP, 11 KIT.
#33 was added later (the owner said yes on 24 December 2026): 33 categories, 22 KEEP, 11 KIT.
#34 was added later (the owner said yes on 26 December 2026): 34 categories, 23 KEEP, 11 KIT.
#35 was added later (27 December 2026, on our recommendation; the owner decides by landing): 35 categories, 24 KEEP, 11 KIT.
#36 was added later (the owner said yes on 29 December 2026): 36 categories, 25 KEEP, 11 KIT.
#5, #6 and #7 follow the app table of spec `guard-hard-core` (the owner said yes on 27 December 2026); no category was added.

**Honest size (full variant, approved).** The KEEP set needs a real shell tokenizer: categories 11, 12, 18 and 20 are
only safe on top of one (today `shell.mjs`, 1052 lines). Estimate for v1: tokenizer trimmed from `shell.mjs` ~300
lines, git rules (2-4, 6-7, 13, 14) ~120, `gh` rules (8-11) ~120, file rules (1, 5, 15, 16, 19) ~80, tester check
(17) ~50, destructive writes (18) ~60, reviewer check (20) ~80, unparsable forms (12), glue and fail-closed ~40: about
**850 lines** (range 700-950), plus a test of ~170
cases copied from the evidence files. That is far below today's ~9,500 lines of hook code, but not 150. The cheaper
variant (drop 18, refuse instead of parse for 11-12) was declined.

Real size after the allow-list rebuild and two review rounds: 2,346 lines in `starter/hooks/guard.mjs` and 1,543 lines
and 222 tests in `test/starter/guard.test.ts`. It grew because an allow-list needs an option table per launcher, dev
tool and git subcommand, a sed reader, glob matching and per-program write targets, none of which a deny-list of the
KEEP rows needed.

## 2. App skills

All five keep their golden-path steps and lose: `allowed-tools: Bash(node scripts/kit/feiten.mjs *)` and the
`!feiten.mjs` injections (replace with "read `src/shared/permissions.ts`, `src/shared/errors.ts`, `db/schema.snapshot.sql`"),
R-ids and ADR numbers (inline the one-line rule instead), `pnpm ratchet` mentions, template-vs-app branches,
`docs/template/**` links. Role names stay (architect, developer, reviewer, tester), with the app route only.

| Skill | Keeps | Loses additionally |
|---|---|---|
| `migratie` | RLS forced, grants, policies with `(select app.current_user_id())`, pgTAP per policy, `app.retention`, `security definer` rules, `pnpm db:generate`, proof (`check:secdef`, `check:migrations`, `test:db`) | `--van-pr` cloud route (kit tooling); decision-PR wording |
| `nieuw-route` | contract, `defineRoute`, permission with test per forbidden role, error code, int tests first (tester for a new or widened permission) | owner-path lookup via `feiten.mjs pad` |
| `nieuw-scherm` | kit components only, queries in `queries.ts`, `can()` guard, ErrorBoundary, e2e with axe | `check:catalogus` stays only if the catalogue ships (S4 manifest says yes) |
| `nieuwe-koppeling` | classification, stop conditions, six fields per call, app ADR, safety | about half its 101 lines: factory cross-references, ADR 0077 history |
| `spec` | `docs/specs/_template.md`, written by the architect, AC must be able to fail, `Test:` per AC, reuse check, spec review by reviewer, risk marking | ac-toets/ratchet enforcement text (S2: no "built" status), template branch (main session writes) |

Budget: each skill ≤ 40 lines except `nieuwe-koppeling` ≤ 60.

## 3. Agents and routes

Routes (framework §8, app variant), chosen by the main session and stated in the PR:

- **Light** (limited fix within existing behaviour): developer writes a failing test, fixes, reviewer reviews.
- **Full** (new feature, page, route, permission, migration): architect writes the spec, reviewer reviews the spec,
  developer builds with tests first, reviewer reviews the code.
- **Risk** (auth, permissions, RLS, money, integrations): as full, but the tester writes the tests before the developer
  builds, and the owner reviews and lands the PR in the GitHub UI. `CODEOWNERS` marks the risk paths (decision 6,
  extended by decision 9) and the merge script refuses them (decision 5); GitHub does not enforce this (decision 10).

Guarding: each agent prompt states its step and hand-off; the reviewer checks the route was followed (spec present, tests
before code, tester commits first for risk work); CI and the merge rule do the rest. Only the tester and reviewer boundaries are in
the hook (section 1).

| Agent | Model, tools | Prompt keeps | Prompt drops |
|---|---|---|---|
| architect | opus, high; Read, Grep, Glob, Bash, Write, Edit | writes specs (skill `spec`) and app ADRs; reuse first; marks risk work | template branch, `feiten.mjs`, ADR 0090 history |
| developer | sonnet, medium; no `Agent`, no MCP | tests first per AC (outside risk work), build against spec and tester's tests, targeted checks (`vitest run <path>`, `typecheck`, `test:db`), report scope growth | `feiten.mjs`, SubagentStop wording, existing-test refusal text |
| reviewer | opus, high; Read, Grep, Glob, read-only Bash | spec review and code review, route check, layers, RLS and policy tests, permission tests, error output, DoD list, flags changed or deleted tests (decision 2); budget 25 calls; blocking / non-blocking | reviewer read-list enforcement prose, R-ROLE ids |
| tester | sonnet, medium; no `Agent`, no MCP | risk work only: failing tests per AC before the build, only in test paths | template lesson references, `feiten.mjs` |
| docs (optional) | sonnet, low | larger docs restructuring on request | template doc paths |

Budget: each prompt ≤ 30 lines (architect ≤ 40); `omitClaudeMd` where the prompt carries the rules it needs (lever 1).

## 4. Short `CLAUDE.md` for apps (≤ 80 lines, about 3 KB)

Outline: what the app is (pointer to `docs/app.md`) · stack in 4 lines · hard rules in one list (layers, `defineRoute`,
RLS, no `as`/`any`, cents, no raw HTML controls, tests next to code) · the three routes in 6 lines with the agent per
step (detail in the agent prompts) · merge rule (decision 5) · stop-and-ask triggers · destructive commands in the
cage · where detail lives (skills, `docs/gouden-pad.md`, `.claude/rules/`). Split (decision 3): these neutral rules
go in `AGENTS.md` (the budget above); `CLAUDE.md` imports it and adds only Claude Code specifics (hooks, agents,
skills, sandbox) in ≤ 30 lines, as today.

## 5. Lean gate

- **pre-commit**: prettier, eslint on staged files, betterleaks (as `lefthook.yml:3-13`).
- **commit-msg**: conventional commit via `scripts/kit/commit-msg.mjs` (already on the starter manifest).
- **pre-push**: `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`; no scoping logic (`gate-push.mjs` stays in the kit).
- **CI**: the pre-push set plus a new small `check:house` script (replaces ratchet for the app: runs
  `dependencyViolations` from `depcruise.mjs` for layers and `pgTapVormViolations` from `check-policies.mjs`),
  `check:migrations`, `check:secdef`, `check:catalogus`, `test:db` (with `check-policies`), `ui:check` (e2e + axe),
  `check:snapshot`, and the security suite `test/security`.
- **Manifest (S4)**: `scripts/kit/betterleaks.toml`, `commit-msg.mjs` and `main-achterstand.mjs` are already on
  `.kit/starter.json`; `scripts/runner.sh`, `scripts/db-generate.sh`, `scripts/db-introspect.mjs` and `scripts/db/schema-source.mjs` have joined it; `check-snapshot.sh`, `check-migrations.mjs` and `migratie-volgorde.mjs` have joined too (via the import-free `gates-lezen.mjs`). `scripts/kit/depcruise.mjs` must still join before step 3. `starter/docs/gouden-pad.md` is the app version of the golden path (overlays `docs/gouden-pad.md`).
- **Out**: `ratchet.mjs` and everything else it imports (check-docs, language, glossary, bilingual table, schaduw,
  ac-toets, old R-ids, rename map, suppression ledger). Suppressions are already blocked by the shipped ESLint product
  rules; their messages lose R-ids in the starter.

## 6. Owner decisions (17 December 2026)

1. Guard hook location: a copy in the app (`.claude/hooks/guard.mjs`), versioned there; no runtime fetch from the kit.
   Updates arrive through a kit release and a PR in the app.
2. Existing tests: agents may edit them; the hook does not refuse. The reviewer flags every changed or deleted test.
3. Agent instructions: apps get both `AGENTS.md` (neutral rules) and `CLAUDE.md` (Claude Code additions), as today.
4. Skill names: English in the starter: `migration`, `new-route`, `new-screen`, `new-integration`, `spec` (section 2
   still names today's Dutch sources).
5. Merging in an app: the main session merges a PR without a migration or permission change, through a small starter
   merge script that the hook allows (it still refuses `gh pr merge` and merges via `gh api`); every other PR goes to
   the owner. The script checks the whole PR diff (every changed file, including the old name of a rename) and merges
   with the head `sha` it checked (match-head-commit), so a later push cannot slip in.
6. GitHub ruleset: part of the starter setup, as a script or doc shipped with the starter: no push to `main`, required
   checks, and (originally) "require review from code owners"; decision 10 (17 December 2026) removed that requirement.
   `CODEOWNERS` stays and names the owner for `db/migrations/**`,
   `src/shared/permissions.ts`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `mise.toml`, the merge
   script, `scripts/github-ruleset.mjs`, `.claude/**` (guard hook, settings, agents) and `.github/**`. The
   owner paths are protected by the merge script and the guard hook (decisions 5 and 10), not by a GitHub rule.
7. Agent street: the app gets architect, developer, reviewer and tester (docs optional) and all three routes (light,
   full, risk), guarded by prompts, reviewer, CI and the merge rule; the hook adds the tester check (extended by
   decision 8 with the reviewer check).
8. Refusal table (section 1b): approved with #20 (reviewer Bash read-only) moved to KEEP: 20 KEEP, 11 KIT; full
   variant. Building waits for the owner's go-ahead.
9. Risk paths in `CODEOWNERS` (extends decision 6): the owner's review is also required on auth, money and
   integration paths: `src/core/api/auth/**`, `src/core/api/integrations/**`, `src/core/api/http/partner-route.ts`,
   `src/api/integrations/**`, and the money paths the app ADR names (code that handles `Cents`, payments, invoices;
   `app:init` asks for them), plus `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc` and `mise.toml`
   (what gets installed), and `scripts/github-ruleset.mjs`. The merge script refuses the same path list as `CODEOWNERS`.
10. Agent identity (owner decision, 17 December 2026; replaces the machine-user decision): apps do not use a separate
    machine user. The agent works under the builder's (owner's) own GitHub account. Reason: GitHub does not count a PR
    author's own approval, so with the agent acting as the owner a ruleset with `require_code_owner_review` would block
    every owner-path PR forever (`bypass_actors` is empty). So the starter ruleset no longer requires code owner review
    (`require_code_owner_review` false; `starter/scripts/github-ruleset.mjs` refuses a ruleset that sets it to true).
    GitHub does not enforce the owner boundary. The hook and the merge script stop mistakes. The owner reviewing and landing owner-path PRs in the GitHub UI is the real control. The merge script
    (`pr-merge.mjs` refuses PRs touching CODEOWNERS paths or its fixed floor) and the guard hook (refuses merges through
    `gh`) stop mistakes; the owner lands owner-path PRs in the GitHub UI. `CODEOWNERS` stays: it marks the owner paths
    for the merge script. Remaining risk: (a) the agent can edit its local copy of `pr-merge.mjs` (the guard does not
    protect it) and land an owner-path PR; (b) the agent has the owner's admin rights, so it can change or delete the
    ruleset and "`bypass_actors` stays empty" holds only until someone edits it, with only a guard hook rule in the way;
    (c) the fine-grained token without Workflows permission is gone, so the agent can push workflow changes; (d) deploy
    secrets in environments limited to `main` with the owner as required reviewer no longer work as a control, because
    the reviewer is the agent's own account. Setup detail: `starter/docs/landing-boundary.md`.
11. Guard hook model (17 December 2026, after three review rounds with new bypasses each): the hook is an allow-list
    with an ask fallback, not a deny-list (section 1). It refuses the KEEP rows, clearly dangerous forms and, since
    29 December 2026, a known wrong form that has a right one, with the right form in the text (#36); it asks about
    anything else it does not recognise as safe, and prefers ask to refuse for a false positive there. Its known gaps are named in
    section 1; it makes no claim to be complete. Harness tools that cannot write files or run commands
    (`ReadNotifications`, `AskUserQuestion`, `Task*`, `Skill`, `Agent`, ...: `HARNESS_TOOLS` in `starter/hooks/guard.mjs`)
    and the `mcp__claude-code-remote__` session tools (`send_message`, `send_later`, `subscribe_pr_activity`) pass; a
    non-mcp tool name the guard does not know asks (it was refused, which bricked app sessions). The settings matcher
    (`Bash|Edit|...|mcp__.*`) does not include the harness tools; the guard handles them anyway, as a broader matcher
    (for example a user-level hook) can send them to it.

12. CodeQL off by default (17 December 2026): apps are private repos, and CodeQL uploads on a private repo need GitHub
    Advanced Security (paid); without it the `codeql` jobs fail. `starter/github/workflows/codeql.yml` therefore has only
    a `workflow_dispatch` trigger (no `push`, `pull_request` or `schedule`), and `starter/github/ruleset.json` requires
    no codeql check. An app switches it on by enabling GHAS or making the repo public, then restoring the triggers and
    the two required checks (steps in the workflow header) and recording it in an app ADR. The template's own
    `.github/workflows/codeql.yml` is unchanged.

No open questions remain about the starter as shipped. One design item is open:

## 7. Open design: app extension layer and kit updates (owner request, 17 December 2026)

The starter is exported from the template (`scripts/kit/starter-assemble.mjs`); app-starter is never edited by hand.
An app starts as a copy and then grows. Today an app cannot take a later kit release without losing its own work:
nothing separates what the kit owns from what the app adds. The owner asked for modular growth: the kit's skills,
agents and `CLAUDE.md` are the base, an app builds on top, and an update leaves the app's work intact.

Direction to work out (not decided):

- Two layers, like `src/core`. Kit-owned: `AGENTS.md`, a `CLAUDE.kit.md`, the base skills and agents. App-owned:
  `CLAUDE.app.md`, `docs/app.md`, `.claude/skills/app-<name>/`, and `docs/app-skills/<skill>.md` as an extension
  that each base skill reads if present. `CLAUDE.md` only imports both.
- `.kit/owned.json` in each app: the kit-owned paths with a hash. An app check fails when a kit-owned file is edited,
  so an app extends instead of editing.
- `pnpm kit:update`: overwrites only kit-owned files, refuses on a locally edited one, and never touches app files.

Timing: design it together with the factory skills (refactor plan step 5), because the base skills must read their
extension. It must be done before the first real app is created from app-starter.
