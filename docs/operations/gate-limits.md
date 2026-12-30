# Limits of the role gate and the hooks

What the role gate refuses and lets through, and what the hooks do not see. The steps of the work itself, also what to do on a refusal:
[agent workflow](agent-walkthrough.md).

## What the role gate refuses and lets through

The explicit sandbox auto-allow and targeted command permissions replace no substantive permission,
source code restrictions, checks or owner merge. A local or managed Claude setting can be stricter than the
shared project setting; report the actual refusal and its source, without assuming that a repo edit lifts it.
Other runtimes use their own policy; these settings apply only to Claude Code.

The role gate reserves PR creation and every writing gh command for the main session; subagents get only a
read list (REST GET via `gh api`) and no GraphQL, not even a read query. For every role the `gh` reads, the PR creation and `gh issue`
that the [recipe card](recipes.md) replaces are refused with the row to use instead (ADR 0120 point 8, `rails/hooks/lib/replaced-forms.mjs`)
(R-ROLE-12 in `docs/framework.md`; the binding list is `test/hooks/role-gate-gh-allowlist.test.ts`). Searching for that text a subagent may do, if every segment is a
reader with arguments inside the repo (`git grep -n -F -e 'gh pr list' -- docs`; `certainRead` in
`rails/hooks/lib/role-gate.mjs`, spec rolhek-lezen/AC-18), and the name of a kit script the role gate does not refuse for any role
if every segment of the command is a reader or `git add|commit|…` without output redirect, without group, compound, substitution,
heredoc or expanded word at the name (`startKitScript`, AC-17). A coarse rule on the raw text, without `\`, `'` and `"`,
refuses for every role merging and approving in text that names gh, `/pulls/`, `api.github.com` or GraphQL, also disguised
(`g\h`, `mer""ge`), also inside `$(…)` and backticks; a command word that is not literal (`$CMD …`, `$(…)`, a glob or
`~` in front, after `!`, `if`, `while` or a wrapper such as `env`/`nice`/`sudo` every word of the segment must be
literal; and after xargs or find
`-exec`). A glob in any position that can point to `gh` (`/usr/bin/g[h]`, `g?`), brace expansion (`g{h..h}`, `{g,x}h`) and POSIX classes (`[[:alpha:]]`) are closed apart from that (deliberate false positive: unquoted `echo {a,b}`, `echo {1..3}`; between quotes, such as a `--jq` filter or `python3 -c "…{…}…"`, such a character does not count, except in a command with `#`, `${`, `$'`, `$(`, `((`, backtick, `\` or a newline (`rails/hooks/lib/shell.mjs`, `UNCERTAIN_TEXT`), and an invalid class such as `[z-a]` is literal; if the command contains a `\`, `'` or `"`, a class in a word or redirect matches any character, also for the self-loading paths (`/usr/bin/[\!g]h`, `.gi[a\]t]`; `globTextRegex` in `rails/hooks/lib/shell.mjs`, review B3, #622); the reader reads `\`+newline as continuation, like bash), a variable word (`${G}h`, `$G`) next to a gh subcommand word such as `pr`, `api` or `run` in the same segment
(deliberate false positive: `echo $HOME run`; `$TMPDIR/…` in front and a bare `$TMPDIR` count as literal if the command does not otherwise name `TMPDIR`; after `cd $TMPDIR` the working directory stays unknown); per segment, see `rails/hooks/lib/role-gate.mjs` (`vangnetten`, `safetyNetSegments`; spec rolhek-vooraf AC-2). A `for` loop of which every segment starts a program from that fixed list or git with a reading subcommand (`GIT_LOOP_READ` in `rails/hooks/lib/role-gate.mjs`; not `commit`, `add`, `fetch`, `push`) only passes with a loop name in lower case, head values as a simple path (no space, quote, `$`, `?`, `[` or `{`, not starting with `-` or `*`), the loop variable only between double quotes and no word with the loop variable that starts with `-`, and a body that sets no variable (`safeLoops`); with an expanded argument only a program from a fixed list may run
(`echo`, `cat`, `ls`, `cp`, `rm`, `grep`, …; not `sed`/`awk`, which can execute a command themselves), otherwise deny for subagents and ask for the main session; and `eval`/`bash -c` with expansion are closed for every role; subagents
use no xargs with a command and no find `-exec`. `gh` counts only as a separate word (not in `gh-notes` or a test path). Deliberate false notices: a PR title or
body with the word `merge ` as an argument (use `--body-file` and a title without that word), and a commit message
with `merge` next to `gh`, `graphql` or `/pulls/` (use `git commit -F <file>`), and every argument with `pr merge` or
`pr review … --approve`, also `grep 'pr merge'` (use `-F <file>`/`--body-file`). Also `git commit -m "$(cat <<EOF…)"`
and `gh pr create --body "$(…)"` give an ask or deny (substitution and heredoc); write the message to a file and
use `git commit -F <file>` or `pnpm pr:create <title-file> <body-file>`. Further closed for every role: `pr review`
next to a separate `gh`, also without `--approve` and behind a program that runs a command (`unbuffer gh pr review …`;
deliberate false positive: `grep 'pr review' gh`), `pr merge`
and `pr review … --approve` (also `-a` at the front of a cluster: `-ab`, `-aF`) and a GraphQL merge or a place in the merge queue also without a recognisable `gh`, `env -S`/`--split-string` (also as `-vS`, after
`-u NAAM`/`-C MAP`/`--unset`/`--chdir` and with escapes such as `-S'\_gh'`; failing closed, so also `-uS`), a git alias with `!` (`-c alias.x=!…`,
`git config alias.x '!…'`) or via `--config-env`, and xargs or find `-exec` with `gh`, `git`, a shell, `eval` or a wrapper such as `env`, `command`, `nice` or `timeout`
as command word (also without a visible `gh` after it; deliberate false positive: `xargs nice prettier` and
`git ls-files -z | xargs -0 git add`). PR labels, `@file`/`--input` and `gh alias` are refused by `ghForbidden` only where
`splitCommand` (`rails/hooks/lib/shell.mjs`) sees `gh` as the command word, also behind a launcher of its table; an
option outside the table is refused for every role.
`splitCommand` also peels off shell keywords and function heads (`{`, `!`, `if`/`then`/`elif`/`else`, `while`/`until`/`do`,
`function NAAM`), so that the rules per segment test `{ b; }`, `if b; then …` and a function body as if they run. A `cd`
is only certain with `cd x && …` without `(` or `)` in the whole command, without a keyword, assignment or launcher before the
`cd` and not after `||` or a pipe; otherwise the self-loading test and the reviewer's read test check every segment after it in every
possible directory, above 32 directories as an unknown directory (`afterCd`, `uniqueDirs` and `perMap` in `rails/hooks/lib/role-gate.mjs`, spec
`rolhek-aanvalscorpus`). Write and delete targets (`bashTarget`) still count from the cwd of the payload (see "Known gaps in
the role gate" below).
A command that a package launcher starts (`pnpm`, `pnpx`, `npx`, `npm exec`, `yarn`, `bunx`, `mise exec`, `coproc`) the
role gate also judges as that command itself, also behind `xargs` and `find -exec`; a launcher adds nothing else and moves
no working directory of what follows (`launchedCommands` in `rails/hooks/lib/shell.mjs`, `judgeLaunched` in
`rails/hooks/lib/role-gate.mjs`, spec `guard-package-launchers`). An option outside the table of a launcher gives both
readings, with and without a value (route when that refuses harmless work: `--x=y`). Known limits: the directory is not
known behind `--filter`, `-r`, `-w` or `--prefix`, or when it holds `$`, a backtick, a glob sign, a brace or a `~` in
front; `--cwd` counts for `yarn exec` too, while yarn 1 runs that in the current directory; a program outside the table is judged as itself. More than 32
launched commands in one segment are refused for every role, so that the hook stays within its time limit (route: split the
command).
A command that stands in the line as text for a shell the role gate judges as that command itself, also when such texts are
nested: `eval`, a shell with `-c` or one that reads a here-string or here-document, `trap`, `alias`, `-c` or `--call` of
`npx` and `npm exec`, `-c` or `--command` of `mise exec`, and `-c` of `pnpm` (`handedTexts` in `rails/hooks/lib/shell.mjs`,
`decideCommand` in `rails/hooks/lib/role-gate.mjs`, spec `guard-text-commands`). A text that the shell around it still fills in
is refused for every role (route: write the text to a file and run that file), as is a text behind `xargs` or `find -exec`
and more than 32 different texts in one command. `builtin` starts the command behind it. A `cd` in a text for `eval`, `trap`
or `alias` adds an unknown directory for what follows. A form outside the table in the spec is judged
as itself.
Empty words before or between group and action (`gh "" api …`, `gh '' pr review 1`) the role gate skips as gh/cobra
does, so the same rules apply (`withoutRepo` in `rails/hooks/lib/role-gate.mjs`).
The role gate also reads each command with a reader that follows quotes, substitutions, here-documents and comments nested in each other as
bash does (`readExactly` in `rails/hooks/lib/shell-exact.mjs`, spec gate-launchers/AC-29 to AC-35). It adds to the other readings and
replaces none. A text it cannot follow for sure is refused for every role, with the reason in the refusal: the closed list is in that spec, "The
exact reader". Three forms that daily work can meet: a brace in a default (`"${BODY:-{}}"`; first set the variable on a line of its own,
`BODY='{}'`), a quote in a default inside a here-document without quotes around its delimiter (`${X:-"none"}`; write `${X:-none}`), and
a quoted variable or a name with a space behind `>&` (`make >&"$LOG"`; write `make >out.txt 2>&1`). For
any other form: write the text to a file and pass that, or split the command. The guard of an app finds its words, redirects and
here-documents with a copy of the same reader (spec `guard-one-reader`); when that copy is missing or broken it refuses every command.
`pnpm format` and `pnpm run format`
ask the main session for explicit approval because they also write protected files; subagents use targeted
formatting. The same rule covers `node scripts/kit/format-check.mjs --write` (also `./`, an absolute path or node options before it) and
`pnpm format:check --write` (also `run … -- --write`; `wholeRepoFormat` in `rails/hooks/lib/role-gate.mjs`). `pnpm format` runs `scripts/kit/format-check.mjs --write`: the same selection as `pnpm format:check`, so an
unreadable untracked overlay is skipped and named on stderr while an unreadable tracked file still fails. For cp/mv/ln/install the path check also follows `-t` and `--target-directory`.
`git update-ref --stdin` (also abbreviated) is refused because the refs to change are not in the command.
This closes known detours; what stays open stands under "Known gaps in the role gate" below.

With deviating results, compare the Bash version in the output of `test/hooks/shell-glob-class-bash.test.ts`. If this
test fails in CI, look in the log of the test shard concerned (`gate:fast (test-1)` or `gate:fast (test-2)`) on Ubuntu 24.04.
The same pattern can match other names per Bash version (#626).

## Known gaps in the role gate

The role gate is a safety net, not a boundary (R-ROLE-10 in `docs/framework.md`). What it does not see or reads wrongly
(`rails/hooks/lib/role-gate.mjs`, `rails/hooks/lib/shell.mjs`):

For every role:

- Scripts in the repo, `node -e` and other interpreters.
- `find -exec`/`-execdir`/`-ok`.
- `sed -n` with the `w` or `e` command, for every role except the reviewer (spec rolhek-lezen, OV-5).
- Globs in paths (`rm src/api/routes/*.test.ts`, `sed -i … docs/adr/archief/0*.md`).
- Symlinks and hardlinks (`ln -s test t && rm -rf t/`, `cp -l`).
- `git checkout <ref> <path>` without `--`.
- `git -c core.pager=<cmd>` and other `-c` settings that start a program.
- `git -C <directory>` and `cd x && …` within one command: paths count from the cwd of the payload, as do write and delete
  targets (`bashTarget`).
- `awk` with `-f`, a variable target, `system()` or `| "cmd"`, abbreviated long gawk options (`--sour=`, `--fi=`,
  `--incl=`) and awk output via options
  (`-o`/`--pretty-print=f`, `-d`/`--dump-variables=f`).
- `git restore <directory>` and `git checkout -- <directory>` for a locally missing folder: the folder rule looks at `isDir`, not at
  the tracked files below it.
- An assignment `CLAUDE_CODE_REMOTE=` is not refused: `worktree-install` and `pr:verify --without-worktree` recognise the
  cloud by this variable and behave differently there, and an agent can set it locally itself.

The write side of these gaps (interpreters, scripts, globs, links, `git checkout <ref> <path>`, `git -C`, awk output) is an
accepted risk for subagents too (ADR 0091); on a protected path there is the path test of the merge script (ADR 0093).

For the main session:

- `curl -K <file>`, a request body from a file (`curl -d @file`), and a GraphQL mutation right behind or with a JSON
  escape in a `curl` body (`\n`, `\t`, `\u000a`, `\u006d` for a letter; `test/hooks/refused-word-forms.test.ts`) or split
  by a line continuation (`\` and a newline, in double quotes or between two quoted parts).
- A copy or link of `gh` under another name, a self-written executable (for example `cp /usr/bin/gh ./x; ./x …`) and
  `node_modules/.bin`.
- A program outside the launcher table that starts another command hides that command from the `gh` rules (label,
  `@file`/`--input`, `gh alias`).
- `xargs` with a long option or a cluster with a value (`--arg-file F`, `-0a F`, `-rn 1`): the option value is read as the
  command word (`xargsCall`).
- `coreutils --coreutils-prog=env`, the same class.
- A `gh` flag between group and action (`gh pr -b x review 1 --comment`): `ghForbidden` reads group and action by position
  instead of via `ghCommandWords`.

A refusal of a harmless command: `SHELL_TRICKS` reads no quotes and refuses, for every subagent, a quoted jq filter with
` . ` (`select(. != null)` with `gh api`, spec rolhek-lezen/AC-21).

A boundary that stops these detours does not exist: the agent has the owner's login, so GitHub only stops a mistake
(ruleset: a PR with green checks; ADR 0093). Sandbox and CI stay necessary for unclassified programs.

## Known limitations

- The automatic runner also runs tests written by the agent outside the sandbox, without a prompt (the gap from ADR 0044).
  The host files in `rails/hooks/lib/runner-authority.mjs` and `scripts/runner.sh` are the only check beforehand: scripts,
  package files, compose and the configs of vite, vitest and playwright. The test files themselves are not among them; those the
  agent asks precisely to be allowed to add and run.
- The hooks read the trusted base from the anchor of the stub loader (R-ROLE-09, `.claude/hooks/loader.mjs`) and do no
  network work; only outside the loader (without `RAILS_ANCHOR`) does a script fall back to the local ref `origin/main`
  (`trustedBase` in `rails/hooks/lib/authority-context.mjs`). The role gate refuses every other
  way to change that ref or the remote `origin` than `git fetch origin` (`movesTrustedBase` in `rails/hooks/lib/role-gate.mjs`),
also a fetch from `origin` with `refs/remotes/origin/main` as destination, `git replace` (except `--list`), config on
`include.*`/`includeIf.*` and, for every role and every program, `GIT_CONFIG_*`, `GIT_DIR`, `GIT_WORK_TREE` or
`GIT_COMMON_DIR` as an assignment, `export` or `declare -x` (route: `git -C <worktree>`). It also refuses, for every role,
every way to change the local `main` with `fetch`, `pull`, `update-ref` or a rename or copy of `branch` (route:
`git fetch origin main`, then work from origin/main on a branch of your own) and `--git-dir`, `--work-tree`, `--bare`,
`core.worktree` and `core.bare` as a global option or `-c` setting (route: `git -C <worktree>`). A push of the current
branch is refused on `main` and while the branch is unknown, as on a detached `HEAD` (route: switch to a branch, or
`git push origin HEAD:<branch>`); so are `git -c push.…`, `git symbolic-ref` that writes, and every command behind a
global option that the gate does not know (route: leave that option out). `scripts/runner.sh` does not compare with that local ref but with `git ls-remote origin refs/heads/main`.
  A command outside the hooks, or another runtime, does not fall under this; there only the ruleset on `main` (a PR with green required
  checks) stops a mistake; against circumvention that is no boundary either, because the agent has the owner's login (ADR 0093).

## Rollout and runtime

The rollout has happened (#130, #144): the guard is on main and
helpers become active from main; working-branch config activates no automatic runner.
A change to that guard itself needs, as long as it is not yet on main, owner review before the merge.

Claude Code uses the tested hooks. Other runtimes do not run them automatically: follow the same procedure
and report missing local role boundaries. A subagent with the same rights as the main session is no enforced
independent reviewer; what suffices per route then is in framework §8. Another runtime never merges (R-WORK-23).

## Gate PR in the transition

The diff guard, the result `overgang` and the job `document-status` no longer exist (ADR 0089 point 5). A PR with an
owner path the owner merges on GitHub, without approval and without a bypass: the ruleset demands only the required
checks (R-REPO-02, ADR 0093).
