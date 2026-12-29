# Agent workflow with evidence

The owner decides on content with their merge ([ADR 0046](../template/adr/0046-werkstraat-en-beslisroute.md)). The agent writes the intended status in
the proposal, builds and collects evidence; `gebouwd` follows from the AC coverage on `main` ([ADR 0104](../template/adr/0104-gebouwd-uit-ac-dekking.md)).

## Steps per route

Start with the task-relevant sections of `node scripts/kit/feiten.mjs`, for example `gates specs fase`.
The main session chooses the route: lite, full or ultra, in doubt the higher — framework §8.
A spec (architect, on ultra) or ADR gets the intended status right away; the owner merges
(decision) or closes the PR (rejection). Nobody writes `gebouwd`: it follows from the AC coverage (ADR 0104).

The table starts after the plan card of the skill `intake`: lite goes on after the card, full and ultra wait for a yes
(on full, in a project thread, the request for a ready ticket with nothing left to choose is that yes). Every row holds
for all three routes unless a column says otherwise. The table only points the way: framework §8 decides, exceptions included.

| Step | lite | full | ultra | Section |
| --- | --- | --- | --- | --- |
| 1. Make a branch | From a fresh `main` | The same | The same | [Starting new work](#starting-new-work) |
| 2. Write down what gets built | No document: the task says it | A brief (skill `spec`); the `reviewer` reads it before the build | A spec by the `architect`; the `reviewer` reads it before the build | [Routes and mini spec](#routes-and-mini-spec-adr-0046) |
| 3. Test and build | The main session; first a failing test when behavior changes | The `developer`, failing tests first | The `tester` writes the tests (not on `words only`), then the `developer` builds | [Targeted feedback](#targeted-feedback-the-full-gate-in-pre-push-and-ci) |
| 4. Run what fits and commit | Database, screen and snapshot checks where the change touches them | The same | The same | [Development and runner checks](#development-and-runner-checks) |
| 5. Review | A fresh `reviewer` | A fresh `reviewer`, with the brief as reviewed and as it is now | Two extra readers and the skill `security-review`, then a fresh `reviewer` | [Review](#review) |
| 6. Write the PR text | Result, scope and evidence, with the measurements, the retro and the answers of the reviewer under `## Signals` | The same, with the brief under `## Spec` | The same, with the spec under `## Spec` | [Metingen lezen](#metingen-lezen) |
| 7. Push, open the PR and wait for CI | The main session | The same | The same | [Finishing the PR and statuses](#finishing-the-pr-and-statuses) |
| 8. Land | The main session, or the owner on an owner path, a changed status line or a PR that only moves pins | The same, but the owner when behavior is added or changed | Always the owner | [Finishing the PR and statuses](#finishing-the-pr-and-statuses) |

Elsewhere: [what the measurements mean](measurements.md), [limits of the role gate and the hooks](gate-limits.md) and
[upkeep of shared skills, agents and ADRs](maintaining-skills.md).

## Starting new work

Use one branch per topic. **In the cloud** (`CLAUDE_CODE_REMOTE=true`), keep the platform branch
(`claude/<naam>`, `docs/ENVIRONMENT.md`) unless the owner permits a new one. After a merge use
"New work after a merge on the same branch" on the [recipe card](recepten.md).

Before relying on the cloud base (#1225), run these separately. Compare the full SHAs even if the fetch succeeded.
On mismatch repeat once. Stop and report unreadable results or a second mismatch.

```sh
git fetch origin main
git rev-parse origin/main
gh api "repos/{owner}/{repo}/commits/main" --jq .sha
```

Before creating a branch, follow [Branch switches in a sandbox](#branch-switches-in-a-sandbox) against
`origin/main` (#1503). Record the checked SHA. If protected paths differ, use a permitted clean worktree
or stop for the owner. For a new branch run the required pair below, including the second fetch.

```sh
git fetch origin main && git switch --no-track -c <naam> origin/main
```

Check `git rev-parse HEAD` and `git status --porcelain` before editing. If the target moved or the switch failed,
stop and inspect the branch, index and worktree as described below. The fetch and switch are not atomic.
For cloud cleanup see skill `deliver`.

**Claude Code (#553).** ADR 0083 removed `./.git/commondir` from `sandbox.filesystem.denyWrite` in
`.claude/settings.json`. Use `--no-track` everywhere. The read-only `.git/config` can otherwise prevent writing
the upstream after files change but before HEAD moves (observed in a worktree). Never use `reset --hard`.
Only after confirming the failed switch owns the changes, restore its paths with `git checkout HEAD -- <paden>`
and remove the incomplete branch with `git branch -D <naam>`. See `test/hooks/rolhek-verse-main.test.ts`
and `sessionStart` in `rails/hooks/lib/werkstraat.mjs`.

A planted `.git/commondir` (a main checkout never has that file; git would follow config and hooks from elsewhere through it)
is moved away by the stub loader as `.git/commondir.geplant-<tijd>` and blocks where the event knows that, without a git call
(`geplantCommondir` in `.claude/hooks/laden.mjs`; `test/hooks/laden-commondir.test.ts`). If the rename fails, the
notice says how the owner removes the file outside Claude Code. The residual risk is in ADR 0083 point 1.

**Worktree, for those who work in parallel (a choice, not a requirement).** The Claude Code tool `EnterWorktree` (name `<map>` = the
branch name with `-` instead of `/`) creates a worktree outside the sandbox under `.claude/worktrees/<map>` (ignored by
git) and puts the session in it. It does not fetch by itself (measured: `origin/main` lagged behind) and creates a branch
`worktree-<map>`; after that, in the worktree, the start form above and `node scripts/kit/worktree-install.mjs` (a new
worktree has no `node_modules`; without the toolchain `feiten.mjs`, lint and the git hooks fail; installing took 12
seconds). That script installs via `scripts/kit/pnpm-installeer.mjs` (mode `werkmap`, the one installation path, spec
`pnpm-sandbox-installatie`) frozen with `--package-import-method=copy` and store, cache, state and
`XDG_RUNTIME_DIR` (store locking of pnpm 12) under `os.tmpdir()` (an existing, also empty or half `node_modules` directory is completed), runs from the worktree root and refuses in the
main checkout, with a symlink as `node_modules` and when one of `package.json`, `pnpm-lock.yaml`,
`pnpm-workspace.yaml`, `.npmrc`, `.pnpmfile.cjs` or `.pnpmfile.mjs` differs from HEAD (changed, deleted or
untracked; compared on content with HEAD, also with `--assume-unchanged` or `--skip-worktree`; commit first or ask the
owner; ADR 0085, spec `claude-sandbox-werkstraat` AC-10). That refusal is no security boundary: CI and the
owner merge are the boundary. Open point of attention outside the cloud (not measured): if an existing `node_modules` belongs to
another store (another `TMPDIR` in an earlier run, or an earlier manual `pnpm install`), pnpm without a TTY can
break off with an error about removing the modules directory (`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`); then ask the
owner, do not wipe `node_modules` yourself and add no pnpm flag. The notice of `feiten.mjs` names it itself (AC-12). In
a cloud session the script also works in the main checkout and passes `--config.confirm-modules-purge=false` itself:
if `node_modules` lags behind the lockfile there, run the script yourself instead of asking the owner, because the owner has
no terminal in the cloud (spec cloud-werkmap-herstel). During a running merge (`MERGE_HEAD`) the version
from `MERGE_HEAD` also counts there: that way the agent can, after bringing in a new lockfile, first install and then commit the merge
(AC-9). Updating after a merge on the fixed cloud branch: see the
recipe card (`git merge --ff-only origin/main`). For the same reason as with `--no-track`,
`git branch -D` gives the notice `could not lock config file` there; the branch is deleted all the same. `git branch -m` ends there with exit code 128
(`could not lock config file .git/config`, `branch is renamed, but update of config-file failed`; measured in two cloud
sessions): the branch is renamed.

Before the first commit in a new worktree the owner trusts the `mise.toml` of that worktree (lesson #682). Without
that step the pre-commit job `secrets` fails on `mise exec` (`mise.toml` not trusted); the agent cannot do it itself, because
mise writes its trust symlink under `~/.local/state`, and that is read-only in the sandbox. A bare `mise trust` does not help
(measured in an ordinary terminal in the worktree: `No untrusted config files found`, no symlink); name the path. The
owner runs, in their own terminal, in the root of the main checkout (expected outcome: a line saying the file is
trusted):

```sh
~/.local/bin/mise trust "$PWD/.claude/worktrees/<map>/mise.toml"
```

In the worktree, `.claude/settings.json`, `.claude/hooks` and `.claude/skills` are read-only by Claude Code itself, but the
shared `.git` of the main checkout is writable there (ADR 0083, Context; own lesson to follow). The overlays in the root
of the worktree (`.bashrc`, `.mcp.json`, `.claude/commands` …) count as untracked. Do not remove, restore or hide them,
and stage paths explicitly, never `git add -A` or `git commit -a`. A tracked file must not fall under a read refusal of
the sandbox (`*secret*`, `.env*` except `.env.example`): the sandbox then hides it, `git status` shows it as changed and
`git merge origin/main` fails on `fatal: stash failed`. That is why the test of `secret()` is called
`src/core/api/env-credentials.test.ts` (lesson #567); whether the merge in a worktree now succeeds has not been measured yet.
`pnpm ratchet` refuses such a name, in upper or lower case (channel `hidden-names`, `scripts/kit/hidden-names.mjs:10`, lesson #1786).

After the merge the owner asks the session to call `ExitWorktree`, or cleans up the worktree themselves in their own terminal
in the main checkout (not measured: whether `remove` without `--force` succeeds):

```sh
git worktree remove .claude/worktrees/<map>
git branch -D <naam> worktree-<map>
```

For all roles, `rails/hooks/lib/verse-main.mjs` requires the pair above. This is the only allowed `&&` here.
Neither `;` nor `||` qualifies. The gate runs offline. Failed fetches stop the switch. Only the owner creates
branches from other bases. SessionStart still reports lag.
The gate reads past the launchers in the table of
`rails/hooks/lib/shell.mjs` (`env -i`, `nice -n 1`, `timeout 9`, `setsid`, `flock`, …; spec gate-launchers) and refuses an
option outside that table; a fetch behind a launcher that changes the directory (`env -C ../x`) or behind `setsid` does not count. Known limits
include mismatched `git -C <map>` directories, `git stash branch`, `git checkout -t origin/<x>`
and `git update-ref refs/heads/<x>`. The gate treats `git worktree add <pad>` without `--detach` as branching
from HEAD. Name an existing branch explicitly with `git worktree add <pad> <branch>`.

Pre-push warns (does not block) when the branch lags behind `origin/main` (`scripts/kit/main-achterstand.mjs`). The lag alone
is no reason to bring main in: CI tests the merge with `main`, and each merge costs a review and a CI round. Bring it in for a
conflict, a red check or a refusal that names `main`, or a migration on `main` before `pr:snapshot`, with `git merge origin/main`; in an agent worktree that merge fails, see above. It stops on a conflict: skill `merge-conflicts`. In the cloud
with `--no-commit` and then `git commit -F <bestand>`, see the [recipe card](recepten.md). A commit subject follows conventional commits
(`fix(hooks): …`); the commit-msg hook refuses any other form (`scripts/kit/commit-msg.mjs`). At the start of a session on a
feature branch the open PR with checks and review status is in the context, so that a resumed session sees red checks and
review comments right away. Locally Claude Code gives a notification when it waits for the owner (WSL2: Windows notification;
off with `KIT_MELDING=uit`) and the status line shows branch, lag, changed files, the stack and the share of the
context in use (`42% context`). In a local session 100 % is the point where Claude Code compacts by itself, not the size of the model's window
([docs](https://code.claude.com/docs/en/statusline), read on 24 December 2026).

## Branch switches in a sandbox

A clean worktree does not prove that a branch switch can be carried out. The Claude Code sandbox, for example, cannot write
`.claude/skills/` ([sandbox boundary](../ENVIRONMENT.md#grens-van-de-sandbox)). A `git switch` or
fast-forward can break off on that halfway, after other files or the index have already changed (lesson #338). Or
git reports `unable to unlink old '.claude/agents/…': Read-only file system`, switches anyway and leaves the file at the old
version; the pre-push then refuses the push before the checks and names the file (`scripts/kit/push-old-files.mjs`, lesson #895).
After that refusal: with owner approval restore or delete each named file (in a sandbox the owner deletes), or commit your own change; without the owner stop and report.
This also applies when starting a new branch; check the runtime in use and claim no sandbox setting you have not read.

First fetch the intended refs with `git fetch origin`. Before every separate branch switch or fast-forward, record
the current commit, branch and worktree. Compare HEAD with the **exact target ref** of that step:

```sh
git rev-parse HEAD
git branch --show-current
git status --porcelain
git diff --name-only HEAD <doelref> -- .claude/skills .claude/agents .claude/hooks .claude/settings.json .claude/settings.local.json
```

Also include any other paths the runtime protects. A switch to local `main` compares with `main`;
a subsequent fast-forward compares again with `origin/main`. Only the comparison with `origin/main` beforehand
is not enough: local `main` can still contain old skill files. The existing conditions for a clean worktree
and the cleanup after a merge keep applying.

If the step must change a file the sandbox protects, do not try the switch with git itself. If it is about bringing in `main`
or moving your own branch forward, use `node scripts/kit/bijhalen.mjs main` or `volg <ref>` (spec bijhalen).
The script writes only the writable files and names the protected ones. Update those with Edit (owner approval) before
`git commit -F`: otherwise the pre-commit hook fails on `Read-only file system`. No `git add -u`, `-A`, `.` or `commit -a` as long as
`git diff --quiet -- <paden>` fails or a deleted protected path still exists. Abort before the commit: `bijhalen.mjs
terug`, not `git merge --abort`. A plain `git merge` that broke off on a protected path leaves main's new files
untracked; `bijhalen.mjs main` accepts an untracked file that is byte for byte equal to its target in `origin/main`,
takes it over and names it under `Taken over`. A file that differs stays a refusal (spec bijhalen, AC-8 and AC-15).
For another switch: start further work in a
separate clean worktree from the intended target ref if the runtime allows it, or let the owner carry out the switch.
A new worktree does not restore the old one; report which branch or worktree has not been cleaned up yet. Do not widen the sandbox.

If a switch has already broken off, stop writing. First read again `git rev-parse HEAD`, `git branch --show-current`
and `git status --porcelain`, plus `git diff --name-status` and `git diff --cached --name-status`. Compare with the
commit and target ref recorded beforehand: staged files can come from the failed switch and by themselves prove no
change by the owner. Keep the error message and this diagnosis; commit, restore or delete nothing on the basis of only
`git status`. Put the partial switch to the owner; no forced checkout, `reset --hard` or relaxed permissions.

## Preparing the decision and task scope

CODEOWNERS is generated from the decision column of the path table in
`.claude/gates.json` (`node scripts/kit/codeowners.mjs --schrijf`): every path with a decision other than `agent` has the owner.
It is a readable list, not a boundary: the ruleset no longer demands a review by a code owner (ADR 0093 points 2 and 7).

ADR numbers are unique per directory (`docs/adr/` of the app, `docs/template/adr/` of the template; ADR 0089 point 6). Deleted numbers stay reserved via
the Git history of the trusted base (convention: no check reads that history anymore, ADR 0089 point 5). If main has meanwhile used a number, update the branch first.
A duplicate number within a directory is refused.
A link to an ADR or spec points to the literal path; an archive a link can fall back on no longer exists.
A supersession reference ends at an existing ADR, without self-reference or cycle. A decision PR contains
no `.claude/decisions.json` (ADR 0063).

The ADR section of `feiten.mjs` uses the same number recognition and reserves per directory the numbers from the known
Git history of HEAD and origin/main, the tip of every `refs/remotes/origin/*` (an open PR) and the ADR directories of every
worktree from `git worktree list`, archive and uncommitted files included (`gereserveerdeAdrNummers` in
`scripts/kit/feiten-secties.mjs`). That number reservation adds no fictitious documents to the list. It works locally,
without network: first run `git fetch --prune origin` (all branches; `--prune` frees the number of a closed PR);
an unpushed session on another machine stays invisible. Unreadable history is an error; with a fresh or incomplete checkout, fetch the history first.

`pnpm check:new-resource` (mandatory CI check) runs in one temporary copy, the assembled starter, first `new:resource` and then the fast checks of the starter, so that a test that only passes in the template turns the template CI red (lesson #334, ADR 0073, ADR 0133). In CI that check, like `gate:fast` and `ui:check`, runs in shards side by side; the summarising job keeps the mandatory name and is red when one shard does not pass. On red, read the shard with the error (`gate:fast (test-1)` etc.) and replay it with `--deel` (ADR 0076).

### Routes and mini spec (ADR 0046)

A decision costs one PR: the merge is the decision. Architect or main session puts the status line in the proposal; commit order,
content after the status and committer do not matter (ADR 0046 point 7). The three PR forms below are a convention, checked by the
reviewer; no check tests them anymore (ADR 0089 points 5 and 8). The main session opens the PR under the owner's account; there is no GitHub App and no token (ADR 0093 point 1). On an owner path and with a spec status, the decision is the merge by the owner (framework R-REPO-03: a gate path is about writing, an owner path about merging). A PR with an owner path the owner merges with the button on GitHub: `pnpm pr:merge` refuses with `touches a protected path (…): the owner lands it` (the script text still calls it that). A PR that touches the status line of a spec (`docs/specs/**`, `docs/template/specs/**`; also in an app) the script refuses with `changes the status line of a spec (…): the owner lands it`. A PR on route ultra the owner merges too: the script reads the one `Route:` line of the PR description and `## Route` of the review package, and refuses ultra, a missing or malformed line, a line below the reviewed route, an ultra minimum and a package without a route (spec minimum-route). A PR on full with added or changed behavior the owner merges as well, except one with only the text of `ownSkills` (ADR 0129); that the script does not see (ADR 0128). Any other PR without an owner path and without a status line the main session merges itself via `pnpm pr:merge` as soon as the required checks are green and `.reviewpakket/` holds a package of the head; a floor file, a deleted test file or a path under `.claude/`, `.github/` or `rails/hooks/` or a lefthook file the script always refuses, except the text of a skill on `ownSkills` ("Landing a skill yourself" in `docs/operations/gedragsbaseline.md`) (ADR 0069, ADR 0093 point 3, spec agent-samenvoegen AC-14 to AC-16, skill `deliver`). A bot finding it processes, it answers in the thread with `pnpm pr:reply <nr> <id> <body-file>` (the root ids: `docs/operations/recepten.md`); nothing resolves a thread. `pnpm pr:merge` refuses while a review thread was not opened by a bot, or is neither answered (by an account in `leerpunt.accounts`, after the last bot comment) nor outdated; the owner lands such a PR (ADR 0120 point 3). When the PR that added this rule lands, the owner clears "Require conversation resolution before merging" in the `main` ruleset (Settings, Rules, Rulesets); otherwise GitHub refuses every `pr:merge` with an open thread. In the template an owner path is every path whose decision in the path table is not `agent`; in an app a path with `besluit-pr` or write `voorReview` or higher, a migration, `src/core/**` and `docs/template/**` (`beschermdPad` in `scripts/kit/merge-door.mjs`; ADR 0093 point 4); per path `node scripts/kit/feiten.mjs pad <pad>` shows it as `merge eigenaar` or `merge hoofdsessie`. That is a safety net, not a boundary: GitHub does not stop a merge under the owner's account.

**Functional UI in the template (ADR 0056/0058):** a lite fix follows framework §8, without a document.
Other functional UI starts from a brief (ADR 0128); a spec or mandate merged beforehand is not
needed for this. The scope covers existing components in `src/core/web/ui`, fixed texts in
`src/core/web/copy`, connected app UI, UI tests and user docs. Changed existing UI tests get per file a
reason and replacement evidence in the PR. Auth, API/contracts, queries, other core, dependencies, agent instructions, shared
fixtures and test setup stay outside; a mixed PR follows the strictest route. An owner path
(path table) the owner merges. An app repository does not get this core exception.
Existing mini specs with `scope: functionele-ui` stay living (R-WORK-07); there are no new ones.

- **Brief with build (full, ADR 0128):** the brief under `## Spec` in the PR, with code, tests, docs and the changed criteria of living specs. Nothing
  from the ultra list of R-WORK-04: no path of R-WORK-05 with code, no new or changed table, column, policy, grant, view or database function.
  A deleted existing test is out here too. The owner merges it when it adds or changes behavior, also after a yes on the plan card.
- **Spec with build (ultra, ADR 0062):** one or more specs with an owner status (new, full or mini, or new
  content of an approved spec) together with code, tests and docs. Everything may change along (also `CHANGELOG.md`, `scripts/`,
  `rails/`, other `src/core`, agent instructions and generated files such as the schema snapshot), in the template also an ADR or path of R-WORK-05 (ADR 0090 point 4;
  `besluit-pr` or `altijdVragen` in the path table, among others `src/core/api/auth`, `src/core/api/db`, `db/init`, `rails/hooks/**`, every ADR and the decision, status and merge scripts);
  in any case not: a deleted existing test, a changed or deleted migration. A changed existing JS/TS test is in the PR with a reason and may not remove or skip cases; a changed pgTAP test falls outside this.
  The first commit that touches a decision spec comes before the first commit with a file outside `docs/` (spec review before building).
  A PR contains at most one new migration. It creates exactly one owner table in `public` following `pnpm new:resource`:
  fixed id, owner_id and created_at columns, ENABLE and FORCE RLS, four separate owner policies with
  `(select app.current_user_id())` and explicit SELECT/DELETE grants to `app_authenticated`. INSERT/UPDATE grants
  are only allowed per app column. Simple extra fields may be text, integer/int, bigint, boolean, uuid or
  timestamptz, optionally with NOT NULL and a literal default. Indexes contain only column names;
  quoted object names, expressions and other SQL forms are ultra and a path of R-WORK-05 (ADR 0062 point 2): in an app first a decision PR. The fixed
  reference to `better_auth."user" (id)` stays allowed. A retention registration has exactly the order
  NO FORCE → one row for the new table → FORCE; separate or repeated toggles are refused. The mini spec has the heading
  "Data changes (with grants)". A nested `CLAUDE.md` or `AGENTS.md` falls outside. An unknown path outside `gates` and outside `src/`, `docs/` and `db/` (such as `.vscode/` or `.mcp.json`) falls outside. The path check of the merge script
  keeps applying to every owner path in the PR. The scope follows ADR 0062.
- **Decision PR:** one or more ADRs and specs that get an owner status (also `vervangen door NNNN` or `vervallen`, or new content of an approved spec), without `.claude/decisions.json`, code or other files: only documents in `docs/adr/` and `docs/specs/` that themselves get a decision, also no index or other document. Building follows in a next PR. In an app this is the form for a path of R-WORK-05 (ADR 0062 point 2); in the template only for those who want to submit a decision separately (ADR 0090 point 4).
- If the PR fits none, that is a finding of the reviewer; a decision record no longer exists (ADR 0063).

## Building

A handover has the fixed headings of R-WORK-14, in the message. Before a review the main session compares the changed files with its `may change`. Who reviews and when the owner takes that over: framework §8 (requirements for the roles).

After pushing a commit with new or changed tests, read the last block of the jobs `early-tests (unit)` and
`early-tests (db)` first and fix every real failure in the tests before the build starts
(`docs/operations/testuitvoering.md`, "In CI: the new and changed tests first").

A `voorReview` path the developer does not write (in maintenance mode outside `altijdVragen` it does, with a notice); another
gate path it does, with the notice "name it in the PR" (R-WORK-10).
Core can be developed exclusively in the template itself. App extensions keep going through registration and app
code. Tests and safeguards keep their existing protection.

On a refusal the developer reports command/file and the actual role gate reason as unfinished. The main session
handles the boundary or asks for a concrete scope extension. A blocking text does not switch off the green requirement.

If the role gate blocks because of a malfunction (ADR 0045 point 3), Claude Code reports a hook error or timeout of
`.claude/hooks/rolhek.mjs` that stops the call because `onFailure` is set to `"block"`; there is then no
`rolhek:` reason with it. Reading (Read, Grep, Glob), starting a subagent and asking the owner still work; every Bash command
(also `git status`), every MCP tool (also from `mcpLezen`) and every write action does not, also in subagents. The session reports the
error line as a lesson (`pnpm issue:leerpunt create`, as soon as Bash works again; otherwise to the owner), asks the
owner and never switches the hook off and does not circumvent it (R-PRIN-09). At the third lesson about this the owner decides.

### Targeted feedback; the full gate in pre-push and CI

Developer stop uses the same typecheck, lint on changed code and related unit/DOM tests as Stop.
The full unit suite and the other `gate:fast` parts are not repeated at every handover, and nobody starts the whole unit
suite or the whole `gate:fast` by hand before the push: the pre-push and CI run them. By hand only to reproduce a red CI job.
Single checks that fit the change (`typecheck`, `lint`, `ratchet`, `check:*`, `test:db`, `ui:check`) stay required.
The targeted feedback looks at files that are still changed; before review, also run the applicable checks on the
committed branch diff. No code change means no feedback, never a full green final result.
Once, before the commit for review, `node scripts/kit/touched-tests.mjs` runs the unit tests that the change touches, also
uncommitted. It also picks tests that list a folder containing a changed, added or deleted file through `readdir`,
`glob`, their synchronous forms or `git ls-files`. It reads literal paths and top-level constants, up to the first
`*` in a glob. Folders known only at run time can be missed. It prints matching integration and e2e tests as
`not run here` (`scripts/kit/touched-tests.mjs:1`).

If only pnpm does not start and the required Node version and project dependencies are demonstrably available, run
in Bash, from the repository root, the local TypeScript compiler with the same build mode as `typecheck` in `package.json`.

```sh
node node_modules/typescript/bin/tsc -b
```

The build mode follows the project references and so also checks `rails/`. On a type error the compiler gives a diagnostic
and a non-zero exit code. Restore pnpm for the pre-push check.

Pre-push starts `pnpm gate:push` via `mise exec --` (`lefthook.yml`, lesson #1087): the fast gates scoped to the
branch's changes, the whole `gate:fast` when a change steers every check (ADR 0118). It also runs the few by-path tests that
often turned CI red: a new file without a class in `.kit/starter.json` and a kit component without an example
(`scripts/kit/push-by-path.mjs`). CI runs the whole `gate:fast`, and
only CI is evidence. Before the gates it refuses skill, agent or hook files that differ from the commit and warns about
`.claude/settings.json` (`scripts/kit/push-old-files.mjs`). It goes through `mise exec --` so that a pin bump on the branch also gets the pinned Node in the cloud. In the Claude Code sandbox the cage cannot start:
the tests that need it are skipped there, the pre-push hook is green and shows one line `⚠ skipped: …`
(ADR 0088, `docs/operations/testuitvoering.md`; before that change the hook refused every push of an agent there, lesson #607).
Locally green with that line is no evidence for the cage and role gate tests; only CI is, where skipping is red
(`pnpm pr:verify`). All CI workflows and required checks stay
unchanged on every PR; a docs-only PR runs the short lane (`docs/operations/testuitvoering.md`). Applicable runner checks stay mandatory. A code change or invalid check input
needs new evidence; no reuse of an old green result or generic cache.

The targeted feedback follows ADR 0057. The trusted
hook loader uses main; a branch activates no new rights. The live ruleset and strict build proof from that
ADR are separate follow-up work and are not declared built or active by this hook change; the GitHub App from
that ADR will not come: the agent works under the owner's account (ADR 0093 point 1).

`test/hooks/lean-workflow.test.ts` guards the targeted feedback and the blocking on type, lint and test errors,
and runs the real pre-push config in a temporary repository with green and red gate output.
The pre-push also refuses a push whose checkout or outgoing ref moved during the gates (#1517, `scripts/kit/push-drift.mjs`).
The existing tests in `werkstraat.test.ts` and `werkstraat-script.test.ts` were adjusted because developer stop
now runs targeted checks; the check on the git root from the payload is kept.

## Development and runner checks

The existing runner starts its own fresh test stack; for this the owner does not need to start a dev stack.
This is how it runs (ADR 0044): `scripts/runner.sh` calls compose with fixed arguments: only `compose.yaml`, its own
project name, `--env-file db/test.env` and `--profile test` (the array `COMPOSE` in `scripts/runner.sh`), never `.env`, `.env.local` or an
override. The anchor `x-runner` (`compose.yaml`) sets the container to `read_only`, `cap_drop: [ALL]` and
`no-new-privileges`, mounts the repo read-only with one output directory `.runner-output`, keeps `/tmp` (also the caches,
`RUNNER_CACHE_DIR`) in tmpfs and attaches it only to the internal network `test-net` (`networks` in `compose.yaml`). Beforehand
`check_host_files` refuses on deviating host files (`HOST_FILES` in `scripts/runner.sh`). `test/isolatie/runner.int.test.ts`
proves the isolation: no internet, no route to the host, `postgres` refused and a read-only repo.
`pnpm test:db`, `pnpm ui:check` and `pnpm gate:slow` may run automatically with `autoRunner` on main and unchanged
host files. Start them from the repository root; a package in a subdirectory gets no automatic host permission.
Only the exact commands get explicit permission, without extra arguments, environment
overrides or compound shell command. According to the Claude Code documentation the same form determines the sandbox: only if every command in the Bash call matches
`excludedCommands` (`sandbox.excludedCommands` in `.claude/settings.json`) does the runner run outside it; measured, a call with a pipe stayed
in the sandbox: then the remote read fails and the runner names the bare form, the only one that certainly works
(`trusted_base` in `scripts/runner.sh`; measurement in `docs/operations/sandbox-bewijs.md`).

With changed scripts, compose, package or other host configuration the main session uses the existing GitHub CI
on a throwaway runner. No `--sta-wijzigingen-toe`, local `CI=true`, Docker call or weakened host check.
`gate:slow` runs database, UI and snapshot checks on every PR except a docs-only one: there its green is no evidence for them. Report infrastructure failures with output; do not
by default ask the owner to run safely executable tests themselves after all.

`check-core` refuses a core-changing merge that reverts a previously imported template version, also when the
older parent is itself trusted or the merge parents are swapped (`scripts/kit/check-core.mjs`). The check uses
the shared Git history of both parents and `template/main`, without an extra version registry. A template update
without a core change and a newer core that keeps app code stay possible; missing history needs
a full fetch. This guards core; it does not replace the substantive review of app code.

### Ordinary commits, pushes and PR creation in Claude Code

The existing setup selects and installs the exact pnpm pin from `package.json` via mise (ADR 0061).
Check the actual version with the pre-check from `docs/ENVIRONMENT.md`; an exit code 0 with another version
is no evidence. Daily work uses the installed version inside the sandbox, without placing pnpm, Git or gh generically
outside the sandbox.

The main session stages and commits only the task files, with the existing hooks on. Push the current feature branch
with `git push origin HEAD`, without upstream registration. Check beforehand that HEAD is on the intended branch;
the existing role gate keeps refusing a HEAD push from main. Open the PR with an explicit `--head` and
`--body-file`. Create the temporary body file with a file tool, so that shell expansion cannot execute any text.
Git config and hooks do not need wider write access for this. Subagents keep doing only their own role;
push and PR creation belong to the main session. The existing safe branch cleanup after a merge stays unchanged.

**In a cloud session** (spec `cloud-pr-route`, ADR 0061 and 0078 revised): `git commit`, `git push origin HEAD`, `gh api` and
`pnpm pr:verify` run outside the sandbox, locally and in the cloud. Open the PR with `pnpm pr:create <title-file> <body-file>` (files in `.pr-text/`),
the same locally and in the cloud (REST). Only when that is
refused because the branch changes `scripts/`, `rails/` or a host file: in the cloud, open the PR there with `mcp__github__create_pull_request`, with the working branch as `head` and `main` as `base`.
Only when that tool is not in this session, also not after a tool search: `gh api -X POST "repos/{owner}/{repo}/pulls"` (full form on the
[card](recepten.md)). For the tool Claude Code asks the owner once per PR (measured, F10 of the spec); a prompt for the command depends on the
permission mode of the session. If the owner declines a prompt, for either form, report that and try no other route. Read the evidence with
`pnpm pr:verify <nummer>` or `gh api` (REST). Another form (a pipe, redirect or `&&` after it, `git push -u`,
`pnpm run test:db`) the role gate refuses with the correct form in the reason (spec `cloud-netwerkvorm`,
`rails/hooks/lib/rolhek.mjs:2601`). The MCP write tools (`push_files`, `create_or_update_file`, `delete_file`) skip
lefthook and put a question to the owner; push with `git push origin HEAD`. The full route and the error messages
are in [ENVIRONMENT](../ENVIRONMENT.md#cloud-commit-push-pr-en-bewijs); the commands per action and runtime in the
[recipe card](recepten.md) (`node scripts/kit/feiten.mjs recepten`).

### Migratie in de cloud

Without docker a cloud session cannot generate `db/schema.snapshot.sql`, `src/core/api/db/schema.ts` and `src/api/db/schema.ts`, and editing them by hand
the role gate refuses. `pnpm db:generate` then reports this route (`scripts/db-generate.sh:8-18`, lessons #1079 and #1047):

1. Commit the migration (with its pgTAP tests) and push with `git push origin HEAD`.
2. Wait with `pnpm pr:verify <nr> --watch` until `gate:slow (check:snapshot)` is red. On a difference,
   `scripts/check-snapshot.sh` in CI prints the three files in full between `>>> snapshot-van-ci begin <pad> sha256=…` and
   `<<< snapshot-van-ci eind <pad>`, as numbered base64 lines (`snapshot-van-ci b64 <pad> <n> <base64>`): the Actions log
   interleaves stdout and stderr per line (PR #1482: pnpm's `[ELIFECYCLE]` landed inside the file), and the reader keeps only
   the prefixed lines. The mismatch message follows the blocks on stdout in CI so GitHub cannot
   interleave it with the file contents. Locally it stays on stderr (`scripts/check-snapshot.sh:52`).
3. Run `pnpm pr:snapshot <nr>` as a separate command (outside the sandbox; the role gate releases it
   under the anchor check (ADR 0119, as for `pr:log` in ADR 0102); `pnpm db:generate --van-pr <nr>` does the same but asks, because `db:generate` starts docker).
   The script (`scripts/kit/pr-snapshot.mjs`, logic in `scripts/kit/snapshot-van-ci.mjs`) demands that the PR head is your `HEAD` and that `db/migrations` is clean. It reads the job log
   via `gh api`, strips the timestamps, decodes the base64 lines and checks the sha256. Then it writes only those three paths.
4. Commit and push them. The green `check:snapshot` in the next round is the evidence.

For a PR, CI builds the merge of your branch with `main`, so the printed files belong to that merge. If `main` has
received a migration since you branched off, first bring in `main` (`docs/operations/recepten.md`) and push before step 2; otherwise
the tables of `main` end up in your snapshot.

The script refuses, and then writes nothing, if the job is green or still running. It also refuses if the log has no blocks:
then the check failed for another reason, such as the second build in order of arrival. Then read the job log.

### E2E in the cloud

Without docker a cloud session cannot start the `ui-runner` image (`compose.yaml`, the Playwright version of
`@playwright/test`), so `pnpm ui:check` does not run there. The browser that comes with the cloud container belongs to a
different Playwright version: a run with it is no evidence and can hide a failure (baseline run 2: the container's 1.63
against 1.65.1 in the image hid a dialog focus bug until CI, `docs/operations/token-baseline.md`). The evidence for `e2e/`
and screen work in the cloud is CI on the head: `gate:slow (ui:check 1/2)` and `gate:slow (ui:check 2/2)`. Push, wait with
`pnpm pr:verify <nr> --watch`, and on red read the log with `pnpm pr:log <nr>` (`gh api` only as the fallback) and the
traces and screenshots in the artifact `runner-output-<n>` before you fix.

## Review

On ultra two extra readers go first, and their reports go whole to the reviewer (`.claude/review/README.md`); that file also says how a question of the reviewer is answered.

Before every review the main session runs `node scripts/kit/reviewpakket.mjs` with `--route "<route>: <reason>"` and passes the path from stdout to the
reviewer; its `## Route` heading puts the chosen route next to the minimum of the whole branch (spec minimum-route); the reviewer reads the package with Read instead of separate `git log`/`git diff` calls and does not run
the script (the role gate refuses it for the reviewer, R-WORK-11). For a re-review:
`--sinds <laatst gereviewde sha>`, then it contains only the fix commits. Further `--basis <ref>` (default `origin/main`) and
`--spec <pad>`. The package is in `.reviewpakket/` (ignored); generated files appear only in Stat; an
uncommitted change is not in it and gives a warning; only an uncommitted path table or floor list counts for `## Route`, which then says so (`scripts/kit/reviewpakket.mjs:1`, spec `agents-leveren` point 1d).
The `## Signals` heading after `## Spec` has fixed lines that are counts, not findings: suppressions, `.kit` baselines,
skip/only/todo and removed `expect` calls, deleted and changed tests, lost test titles, changed config files, tests after code and a
readable lockfile diff, over the same range as Log (`scripts/kit/signals.mjs`, spec `signals`). The reviewer answers
every non-zero line with `Omzeiling: geen` or `signal file:line` (R-WORK-11). "refused then retried" comes from
`frictie.mjs` and covers the whole branch, also in a fix package. "guard files touched" (`scripts/kit/guard-shrink.mjs`, spec `guard-shrink`) also covers the whole branch, from the merge-base with `origin/main`: per touched floor file the assertions and table rows before and after, with DROP at a drop. A drop does not block. Equal numbers prove nothing: the reviewer still judges whether an assertion got weaker. The SubagentStop gate checks the answers: a report
that leaves a non-zero line of the package of the head unanswered is blocked, and each reviewer stop is recorded as
counts (`Signals` line, shown in `## Retro`, skipped by `pnpm meting`); without a package of the head it only gives a
notice.
The main session copies them under `## Signals` in the PR description, which `pnpm pr:merge` checks: every non-zero
line answered, and a circumvention only with the owner's approving review on the head (spec `signal-answers`).
Where the project hooks do not run, as in a cloud thread of a Project, "refused then retried" is `unknown (no measurement data)` and the answer is `refused then retried: not measured`: `pnpm pr:merge` accepts it only on a docs-only PR, otherwise the owner lands it (ADR 0123). `Circumvention: none` counts the same there.
A commit after the approval that is not a fix, such as bringing in `main`, also gets a
fix-diff review (`--sinds <goedgekeurde sha>`) before `pnpm pr:merge`, with the exceptions from
`docs/operations/review-checklists.md`, "Way of working": there a full review of the touched part follows (R-WORK-11).

The report ends with one verdict line, `Verdict: approved <sha>`, `Verdict: approved subject to runner checks <sha>` or
`Verdict: blocked <sha>` (a spec or brief review before the build: `Verdict: spec only`); an approval cannot stand next to
a list item that starts with "blocking". The SubagentStop hook records head and verdict in
`<git common dir>/werkstraat/verdicts/` (spec reviewer-verdict, `rails/hooks/lib/review-verdict.mjs`), and `pnpm pr:merge`
reads it. An approval is recorded only with a clean worktree and a package of the head, so the session that starts the
reviewer must be in the worktree of the branch; a `blocked` is recorded from any worktree of the clone. Per reviewer the
latest verdict on a head counts; a `blocked` or a reservation of any reviewer wins over an approval, until a new commit or
the same reviewer judges the answer to its question (R-WORK-11). A package made again after the approval needs a new
review. Where the hooks never run there is no record and a PR with code stays with the owner; only a docs-only PR with
"refused then retried: not measured" lands, with a printed `NOT PROVEN` notice, in a clone without a verdicts folder. The
record stops mistakes and shortcuts through the ordinary tools, not a script that forges it, and says nothing about the
quality of the review or the independence of the reviewer.
When the hook could not record a verdict, only the person sees the notice. So on "no reviewer verdict recorded" after an approval,
check: the session runs in the worktree of the branch, the worktree is clean, the package is of this head, and the named sha is HEAD.

If the diff touches `db/`, `test/security/` or `e2e/`, the main session gives the reviewer the runner output or the CI evidence
on the head (`pnpm test:db` for `db/` and `test/security/`, `pnpm ui:check` for `e2e/`; CI evidence via `pnpm pr:verify`).
The reviewer puts per check `Runnerbewijs: <check> groen op <sha van HEAD>` in their report, or otherwise "approved subject to
runner checks" with the checks in a code block: the terminal block for the owner. The SubagentStop hook
(Claude Code only, `rails/hooks/lib/werkstraat.mjs`) checks the form and the sha, not the result (#683, spec ci-bewijs).
An approval with a reservation is no approval of exactly the head: then the owner merges, after the terminal block,
never the main session with `pnpm pr:merge` (spec ci-bewijs).

## Metingen lezen

Use `pnpm meting --help` for the count definitions and `--sessie <id>` or `--branch <naam>` for a fixed selection.
The metrics hook is for Claude Code; in other runtimes no metrics data arise from it by themselves. The metrics files
are outside git tracking in `<git common dir>/agent-meting/`, also with worktrees; `METING_DIR` (or `METRICS_DIR`) picks another directory.
Events without a session id (`onbekend.jsonl`: a test or a call by hand) count in none of the numbers of `pnpm meting`, and a test run writes
to its own directory: it fails when a test writes into the real one (spec `retro` AC-7, AC-8).

What each number means, what to do at a "let op", and the commands `pnpm meting --pr-tabel` (the table for the PR) and `pnpm leespad`:
[Measuring](measurements.md).

The role gate (`rails/hooks/rolhek.mjs`, not the metrics hook) appends one `Refusal` line per refusal reason to the same
file: `{t,e,s,b,a,k,r}` with `r` a rule id from `rails/hooks/lib/refusal-rules.mjs`, never text or content; an internal
error records `internal-error`. It writes nothing for ask, allow or context, nor without a storage directory, and a failed
write changes no verdict. `pnpm meting` skips these lines: they count nowhere in the overview. It skips the `Signals`
lines of the reviewer stop the same way (spec `signal-answers`).

`node scripts/kit/frictie.mjs [--branch <naam>]` reads those `Refusal` lines of one branch (default: the current branch)
and prints at most 15 lines: refusals per rule and role (one per reason), candidates (a retry of the same role and key that
went through within the next three `PreToolUse` lines of the same role, not counting the refused call itself; a Bash key
is only a prefix, so it stays a candidate) and stop rows (the
same rule, role and key three times or more, a signal for the stop rule of `deliver`). The output goes into the `## Retro`
heading of the PR. These are gate refusals of the role gate; the refusals in `pnpm meting --pr-tabel` are an upper bound
over all refusals of a session and count differently, so do not compare the two numbers (spec `frictie`).

`node scripts/kit/retro.mjs [--branch <naam>] [--transcripts <map>]` prints the whole `## Retro` block of a PR: tokens
per role and model with their cost at list price, CI rounds and the friction part above. It reads the metrics files in `<git common dir>/agent-meting`
(or `METING_DIR`) and the Claude Code transcripts (default `~/.claude/projects/<repo root>`), and reads the CI runs of the branch once with `gh api` (`scripts/kit/ci-runs.mjs:9`).
It counts whole branch sessions: every session with at least one event on the branch is counted with its subagents, so also
the work it did before the branch existed (a cloud session explores on `detached` first) and, locally, on other branches.
A session started in another checkout has its transcripts under another project directory and adds no tokens. CI rounds
are the gh runs of the branch in the session windows (first event to last event + 60 minutes), one round per head SHA as in
`pnpm meting --branch`, also when windows overlap; `unknown` when gh fails or there is no branch session. `node scripts/kit/retro.mjs --help` explains the
numbers (spec `retro`). Under the numbers it prints the form of the short retro, with two lines filled in: green on the
first CI run, and `Skills loaded:` (the skills of this repository that the branch sessions loaded, `scripts/kit/retro-skills.mjs:1`).
A `Not measured:` line replaces tokens, cost, CI rounds or the reviewer answers when the local metrics do not hold them.

## Finishing the PR and statuses

After the required review the main session opens the PR and waits for real CI:

```sh
pnpm pr:verify 123 --watch
```

Checks the current commit, PR branch, repository and required checks from main. Only Actions results on the correct
SHA count; a failed rerun invalidates an earlier green. Without `--watch` the current state follows right away.
With CodeQL the separate `CodeQL` result check of GitHub Advanced Security also counts: a passing analysis job can
have findings. A red, running or still missing result check gives no green delivery or build evidence.
With `--watch` wait at most 30 minutes; a deadline is unfinished, after which the agent checks again.
`--watch` prints the heading, then a line only when a check changes state, then one `Result:` line
(spec ci-bewijs/AC-9 and AC-10, `scripts/kit/pr-verify.mjs:199`).
On red, `pnpm pr:log 123` shows per red job the cause with its `file:line`; when the causes are not complete it keeps the
lines around each `##[error]` (spec ci-log point 10, `scripts/kit/ci-cause.mjs:307`).
A merged PR stops `pr:verify` with exit 1 and a message with the merge SHA: start new work from `origin/main`
(spec ci-bewijs/AC-8, `scripts/kit/pr-verify.mjs:162`).
A changing PR or worktree needs new verification. Only the output of `pr:verify` that the main session
ran itself counts as evidence, not that of a subagent (ADR 0084 point 5); that is a process rule that no check
enforces (R-ROLE-05).

`pnpm check:budget` (`scripts/kit/budget.mjs`, spec budget-per-pr) compares the factory with the merge-base: every
tracked file except product files, lockfile, schema snapshot, floor files, `test/`, `e2e/`, `db/tests/` and `docs/`
(`docs/framework.md` does count). On a pull request, net growth in bytes or files, a raised agent model or effort,
or a skill that gains words or longer skill descriptions together (spec skill-size-credit), fails in the template unless the PR body has a line `Factory-growth: <reason>`; CI hands the body over as `PR_BODY`, and
a line added after CI ran needs a new push. Elsewhere it is a notice; an app only reports. The line makes growth visible,
it is no consent. `pnpm pr:preflight` prints the growth of the committed head and, given the body file, refuses an
undeclared one (`scripts/kit/pr-preflight.mjs:groei`). Reading budgets are not part of it:
`pnpm leespad` ratchets them (`scripts/kit/leespad.mjs`). It is a fast gate (`gate:fast`).

`pnpm check:floor` (`scripts/kit/floor-gate.mjs`, spec floor-gate) checks the shape of `.kit/floor.json`, that every listed
test file and title exists, and, on a pull request, that no entry or title is gone against the merge-base. An intended drop
is named in the PR body on a line `Floor-drop: <outcome> <file> -- <reason>` (add `"<title>"` after the file for one title;
a whole-entry drop needs a line without a title). CI hands the body over as `PR_BODY`; outside a pull request a drop is a
notice. The line makes a drop visible, it is no consent: the landing script still refuses every floor change.

`pnpm check:language` (`scripts/kit/check-language.mjs`, spec english-part-tests-retired) compares per changed file the
Dutch texts of the merge-base and of `HEAD`, and apart from those the Dutch names a code file chooses
(`scripts/kit/check-language-names.mjs:dutchNames`); it reads commits, so commit first. A file that gained more texts or
names than it lost, moves not counted, is red on a pull request unless the PR body has a line `Dutch-kept:` with the
reason; elsewhere it is a notice. `--count` gives both counts per directory, `--units <file>` the text units of one file
and, on standard error, the names it chooses (`scripts/kit/check-language-cli.mjs`).

A commit that only renames identifiers carries `Invariance: rename`; `pnpm check:invariance <base>..<head> --names`
proves it from the diff and lists each pair and each changed file outside the typecheck, which has only the rules per
file (`scripts/kit/invariance-rename.mjs:judgeRename`). Across files it reads a temporary copy of the code before and
after the run with TypeScript (`scripts/kit/invariance-program.mjs:proveAcross`).
`node scripts/kit/rename-identifiers.mjs <list.json> [--dry-run]` does the renaming and lists what reads an old name as
text (`scripts/kit/rename-identifiers.mjs:planRename`, spec english-conversion-identifiers).

`pnpm check:brief` (`scripts/kit/brief-gate.mjs`, spec brief-gate) reads the brief under `## Spec` in the PR body and refuses
a line under "Done when" whose test file is missing or has no live test with that title. CI hands the body over as `PR_BODY`;
before the PR exists, give the body file: `pnpm check:brief <body-file>`, or `pnpm pr:preflight <route> <body-file>`, which
reads the test and spec files from the last commit (`scripts/kit/pr-preflight.mjs:opdracht`). On `Route: full` a body without a brief
needs a spec under `## Spec`; on another route there is nothing to check without a brief.

An agent sets no PR label (R-ROLE-08). The ruleset demands the required checks on the final head SHA, no approval;
a label does not count (R-CI-07).

**`gebouwd` follows from the AC coverage** (ADR 0104). An AC is built when the test file directly after its own
`Test:` label (one path per label; without such a field any test file) names its full id (`<namespace>/AC-n`) as a
whole word; an `approved` spec is built when every living own AC is, otherwise
`deels <n>/<m>` (`node scripts/kit/feiten.mjs specs`, `rails/hooks/lib/ac-dekking.mjs`). Nobody writes a status line
`gebouwd` or the marker `(nog niet gebouwd)` after an AC: the role gate refuses a new built line for every role, and
`pnpm ratchet` refuses a new built line, a new marker, a spec that the PR builds while it is still `proposed` (in an app not for `docs/template/specs/`),
and an AC that was built on the merge base with `origin/main` and no longer is in the worktree: a test that moves takes
its `Test:` path along (strict channel, never in the baseline).
For an approved spec with an AC that any test file names, `check-docs` refuses a repo path that does not exist
without `(vervallen)`, `(nieuw)` or `(voorbeeld)` after it (the marker may be on the next line), except inside the
list item of an AC that no test file names. Without a base (no `origin/main`, no merge base or a shallow clone on main)
`pnpm ratchet` is red locally and in CI with `no base: …`; fetch it with `git fetch origin main` (spec gate-basis). On main
itself, with a clean worktree, the gates compare the last commit with its first parent (`scripts/kit/basis.mjs`).

**Existing `gebouwd` lines** (also `gebouwd # #<n>`) are read by all checks as `approved`; leaving them unchanged is allowed,
setting them to `approved` is allowed (main session or architect). The old form with SHA (`gebouwd # #<n>; gevalideerd: <sha>`) is refused by
`check-docs`. ADRs have no built status: implementation evidence belongs to their linked spec.

**Living spec** (ADR 0080 points 3 and 4): a change to an existing mechanism updates the spec of that mechanism. A
new AC in a built spec gets only a new id, without a marker; until its test exists, the spec is `deels`
(ADR 0104).
An AC id never disappears: an AC that is withdrawn becomes `- **<ns>/AC-n** — Vervallen door ADR <nummer> … Was: …`, and the
AC coverage skips it only when that ADR is in the ADR directory next to the spec directory and is `geaccepteerd`; the reviewer puts
it next to that ADR. A withdrawn spec gets `status: vervallen` or is deleted; there is no archive anymore (ADR 0089
point 1).

`vervallen` or `vervangen door NNNN` the architect or main session writes in an app in a decision PR, in the template in any PR; the merge by the owner decides.

### When pr:verify does not start or the worktree refuses

In the cloud the worktree sometimes cannot move to the PR head, for example after "Update branch" by the owner when that step
touches `.claude/skills`. If the ordinary `pr:verify` refuses for that reason, `pnpm pr:verify <nr> --zonder-werkmap` counts as
delivery evidence, only if the main session ran it itself and the PR states that. It checks the checks on the head SHA of the
PR, which is fixed at the start, and not the local worktree; locally the flag refuses (spec cloud-werkmap-herstel).

`pnpm pr:verify` refuses a dirty worktree, except untracked files under `werkmapNegeer` in `.claude/gates.json`
(from `origin/main`, never from the worktree; `scripts/kit/pr-verify.mjs`, ADR 0045 point 23). A tracked change under such a
path is refused. `check-docs` demands that the paths fall under `.claude/` and are not tracked. Known limitation: `.mcp.json` and
`.claude/commands/` are not in it; an app commits them, puts them in `.gitignore` or (only `.claude/commands/`, because it lies under
`.claude/`) in `werkmapNegeer`. `.mcp.json` can only be committed or ignored.

Does the pnpm version check give a SQLite warning and then a version other than `packageManager` in `package.json`?

1. **Bash terminal in the same sandbox, from the repository root.** Check the project selection. Expect the exact
   version from `packageManager`. If it is missing, follow the
   [toolchain setup](../ENVIRONMENT.md#daily-work-inside-the-claude-code-sandbox).

   ```sh
   mise exec -- pnpm --version
   ```

2. **The same terminal and worktree, once the version is right.** Repeat the original pnpm command with mise as
   prefix and keep all arguments. The command is expected to start. Below is the floor check as an example.
   Expect it to pass: no listed test file or title is missing.

   ```sh
   mise exec -- pnpm check:floor
   ```

`pnpm` checks before `run` and `exec` whether the installation fits the workspace. `verifyDepsBeforeRun: error` in
`pnpm-workspace.yaml` makes a deviation stop with `ERR_PNPM_VERIFY_DEPS_BEFORE_RUN`, before the work command
starts. The check does not update any dependencies. Carry out the explicit installation repair following the setup; the fast
Node check in `feiten.mjs` only proves the version and the presence of installation files.

`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY` comes from pnpm before the verification: pnpm wants to install `node_modules`
or set it up again, but cannot ask for the confirmation interactively. That notice can still occur with an older
configuration or an explicit installation that has to set up existing modules again. The mere existence of that directory proves no
fitting installation, for example after copying from another worktree. Check the toolchain with
`node scripts/kit/feiten.mjs gates` and if needed repair the installation with `pnpm install --frozen-lockfile` in an
interactive environment allowed for that, following [the setup](../ENVIRONMENT.md). Do not suppress the question with a local
`CI=true` and do not switch off the synchronisation check just to let the verification start.

If the required Node version and dependencies demonstrably work already and only pnpm blocks the start, the same
verification can run directly from the repository root:

```sh
node scripts/kit/pr-verify.mjs <nr> --watch
```

This runs the same SHA, branch, repository, worktree and check origin checks. A bare
`gh pr checks --watch` does not replace that evidence. If Node, dependencies, Git or GitHub access are missing, first repair
the environment; another call does not turn missing evidence green.

With a dirty worktree `pr:verify` names the blocking paths, without file contents. An unreadable Git status gets
a separate error and never counts as clean. Equal local and PR head SHAs do not rule out changes in worktree or index.
Read `git status --porcelain`, `git diff --name-status` and `git diff --cached --name-status`; determine the
origin before committing or restoring. Only the existing exceptions from `werkmapNegeer` on the trusted base
apply. After a broken-off branch switch you follow "Branch switches in a sandbox" above (lesson #338); add no
unknown paths to the exceptions to lift the refusal (lesson #329).

A placeholder of the sandbox does not block the worktree (ADR 0084 point 2, ADR 0091 point 2): an untracked path on
`SANDBOX_LEEG` (`rails/hooks/lib/sandbox-plaatshouders.mjs`) that is empty without an executable bit, or a character device 1,3
(`isPlaatshouderRegel` in `scripts/kit/pr-verify.mjs`); with content, an executable bit or staged, it does block. `.env` and `.env.local` are on the list only as a
full path from the root; the list grows only with owner approval. The effect test and its open list are
withdrawn (ADR 0091): `pr:verify` no longer reads `<git-dir>/rolhek-effect`; the owner deletes that directory.

### Temporary exception: the main session lands owner-path PRs

Owner decision of 17 Dec 2026 (in chat): until repo split step 3 is done, and in any case only before 2027-01-01 00:00 UTC,
the main session may land a PR with `pnpm pr:merge`, including a PR that touches an owner path or the status line of a
spec. This lifts only those two refusals (`TIJDELIJK_TOT` and `tijdelijkActief` in `scripts/kit/pr-merge.mjs`, tested in
`test/scripts/pr-merge-tijdelijk.test.ts`); the mode, the PR state (open, not draft, base main, no fork, head is the local
HEAD), the required checks on the head, a green main and an unreadable file list or path table still refuse. The hard
refusals (a floor file, a deleted test file, anything under `.claude/` except the text of `ownSkills` (ADR 0129), `.github/` or `rails/hooks/`, a lefthook file) and
the head check (a review package in `.reviewpakket/` for exactly this head) are never lifted (spec agent-samenvoegen,
AC-14 to AC-16, ticket 09). A verdict reason (spec reviewer-verdict: no recorded approval of the head, a `blocked`, a
reservation, a changed package) is never lifted either. It never covers a PR on route ultra, without a valid
`Route:` line, with a line below the reviewed route, with an ultra minimum or no route in the review package, or on full with added or changed behavior other than the text of `ownSkills` (R-WORK-04, ADR 0126, ADR 0128, spec minimum-route; the script does not see the last). The script
prints a `TEMPORARY EXCEPTION` line per lifted reason. An approval "subject to runner checks" (above) still means the owner
lands it, exception or not. From 2027-01-01 00:00 UTC the normal rules (R-REPO-01) apply again without a code change;
remove the exception code and this section once repo split step 3 is done.
