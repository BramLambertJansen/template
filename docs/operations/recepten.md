# Recipes for git, gh and CI

Local means Claude Code on your machine, cloud means claude.ai/code (`CLAUDE_CODE_REMOTE=true`).
`node scripts/kit/feiten.mjs recepten` shows your runtime. Add `--alle` for both. In Cloud, "same" (formerly
`idem`) repeats Local. Replace placeholders in angle brackets.

Run each command alone. No trailing pipe, redirect or `&&`, except the required `&&` in "New branch".
`pnpm ratchet` checks the card and every `SKILL.md` code block against the role gate and `permissions.deny`
(`docs:recept-rolhek`, [agent-recepten](../template/specs/agent-recepten.md)).
`test/rails/docs-code-block-role-gate.test.ts` checks blocks in `docs/**` and `.claude/skills/**` (cloud-netwerkvorm/AC-17).
Place `<!-- terminal: eigenaar -->` immediately above owner-only terminal blocks in docs. This exception never
applies to agent commands or skills.

| Task | Local | Cloud |
|---|---|---|
| Facts about the repo | `node scripts/kit/feiten.mjs <sectie>` | same |
| New branch | Check protected paths first ([Starting new work](agent-doorloop.md#starting-new-work)). Then `git fetch origin main && git switch --no-track -c <naam> origin/main`. Verify HEAD and status. | Verify the cloud base first (same section). Keep the platform branch unless the owner approves a new one. With approval, follow the local steps. |
| Commit | Check staging first (see #1104 below). Run `git commit -F <bestand>` alone. | same |
| Push | `git push origin HEAD` | same |
| Open a PR | Main session only, after the push: `pnpm pr:create <title-file> <body-file>`, or `pnpm pr:create <title-file> <body-file> <branch>` for a branch that is not checked out; `--draft` as the last word opens a draft, only when the task asks for one; prints `PR #<n> <url>`. Write the two files in `.pr-text/` in the worktree root (ignored); elsewhere they block `pr:verify` | same |
| Open a PR when the branch changes `scripts/`, `rails/` or a host file (`pnpm pr:create` is then refused; main session only) | The owner runs the command of the refusal, see [below](#open-a-pr-when-prcreate-is-refused); prints the PR URL | MCP `mcp__github__create_pull_request` (head the working branch, base `main`); the owner confirms the prompt. Only when that tool is not in this session, also not after a tool search: `gh api -X POST "repos/{owner}/{repo}/pulls" -f head=<branch> -f base=main -F title=@<title-file> -F body=@<body-file> --jq .html_url` (for a draft add `-F draft=true`); push first, it does not check that; write the title file without a closing newline, GitHub keeps it; prints the PR URL. A prompt for it depends on the permission mode; a declined prompt is a stop |
| Wait for CI (main session; the reviewer reads "Checks of a commit") | `pnpm pr:verify <nr> --watch`; prints the conclusion per check | same |
| Runs of a commit | `gh api "repos/{owner}/{repo}/actions/runs?head_sha=<volledige-sha>" --jq '.workflow_runs[] \| {id, name, conclusion}'` | same |
| Red jobs of a run | `gh api --paginate "repos/{owner}/{repo}/actions/runs/<run-id>/jobs" --jq '.jobs[] \| select(.conclusion == "failure") \| {id, name}'` | same |
| Summary of the red jobs (main session only) | `pnpm pr:log <nr>`; prints the cause per red job | same |
| Log of a job | Main session, developer and reviewer: `gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"` prints the job log; a long log is saved by the Bash tool itself, which names the file; read that around `##[error]`; no redirect (refused) and no output option (gh api has none); only when `gh` refuses its terminal escape sequences, add `--allow-escape-sequences` | same, always without that flag (`gh` 2.89 does not know it) |
| Generated schema files after a migration ([agent-doorloop](agent-doorloop.md#migratie-in-de-cloud)) | `pnpm db:generate` | `pnpm pr:snapshot <nr>` (after a red `gate:slow (check:snapshot)`) |
| State and head of a PR, also whether it landed (every role); prints one object, `merged_at` is null while it has not | `gh api "repos/{owner}/{repo}/pulls/<nr>" --jq '{state, merged_at, merge_commit_sha, closed_at, draft, ref: .head.ref, sha: .head.sha}'` | same |
| Events of a PR (every role); prints one object per event | `gh api --paginate "repos/{owner}/{repo}/issues/<nr>/events" --jq '.[] \| {event, commit_id}'` | same |
| The diff of the branch (every role); prints the diff | `git diff origin/main...HEAD` | same |
| Checks of a commit (every role; the main session waits with "Wait for CI"); prints one object per check | `gh api --paginate "repos/{owner}/{repo}/commits/<sha>/check-runs" --jq '.check_runs[] \| {id, name, status, conclusion}'` | same |
| Facts of the repository (every role except the reviewer); prints one object | `gh api "repos/{owner}/{repo}" --jq '{name, default_branch, private}'` | same |
| Review comments | `gh api --paginate "repos/{owner}/{repo}/pulls/<nr>/comments" --jq '.[] \| {id, path, line, user: .user.login, body}'` | same |
| PR comments (every role); prints one object per comment | `gh api --paginate "repos/{owner}/{repo}/issues/<nr>/comments" --jq '.[] \| {id, user: .user.login, body}'` | same |
| Answer a bot thread (the root id from the next row) | Main session only: `pnpm pr:reply <nr> <id> <body-file>`; prints `reply on #<nr> <url>`. Write the body file in `.pr-text/` in the worktree root | same |
| Root ids of the review threads (main session and developer); prints one object per thread root | `gh api --paginate "repos/{owner}/{repo}/pulls/<nr>/comments" --jq '.[] \| select(.in_reply_to_id == null) \| {id, path, line, user: .user.login, body}'` | same |
| Merge (no owner path, no status line of a spec, a `Route:` line that is not ultra, not full with changed behavior, every review thread opened by a bot and answered or outdated) | Main session only: `pnpm pr:merge <nr>`; prints `PR #<nr> merged at <sha>.` with the sample line, or one line per missing condition | same |
| `pr:reply` or `pr:merge` is refused because the branch changes `scripts/`, `rails/` or a host file (main session) | The owner lands this PR on GitHub | same |
| `pr:snapshot` is refused for that reason (main session) | Put the schema change in a PR of its own, without this change | same |
| `pr:log` is refused for that reason (main session) | Read the failed job: job ids from check-runs or the rows "Runs of a commit" and "Red jobs of a run", then the row "Log of a job" | same |
| Release a tagged kit version to the starter repository (main session only; steps in [kit-release](kit-release.md)) | `pnpm starter:release template-v0.5.0` with the tag to release; prints `PR #<n> <url>`, after landing the link for the owner's tag, after that tag that it is released | same |
| Compare a kit commit with the starter without writing there (main session only) | `pnpm starter:release --trial 0000000000000000000000000000000000000000` with the SHA to try; prints the counts and the paths of the tree and the diff | same |
| `starter:release` is refused because the branch changes `scripts/`, `rails/` or a host file (main session) | Run it in a worktree on `main`, [kit-release](kit-release.md#when-the-command-is-refused) | same |
| Open PRs (every role); prints one object per PR | `gh api --paginate "repos/{owner}/{repo}/pulls?state=open" --jq '.[] \| {number, title, ref: .head.ref}'` | same |
| Search issues | `gh api "search/issues?q=repo:{owner}/{repo}+is:issue+<zoekwoord>" --jq '.items[] \| {number, title, state, user: .user.login}'` | same |
| Create a lesson (main session only); the lesson rows below are the same from a worktree and in an app, where they reach `template.repository` | `pnpm issue:leerpunt create <title-file> <body-file>`; prints `lesson #<n> <url>`. Write the files in `.pr-text/` in the worktree root; the label `leerpunt` is set. Title `Lesson: <kind>: <one sentence>`, body as in `.github/ISSUE_TEMPLATE/leerpunt.yml`; refuses a title or body that does not follow the lesson form and names what is missing | same |
| Comment on a lesson (main session only) | `pnpm issue:leerpunt comment <nr> <body-file>`; prints `comment on #<n> <url>` | same |
| Update the title and body of a lesson (main session only) | `pnpm issue:leerpunt update <nr> <title-file> <body-file>`; prints `lesson #<n> updated`; refuses a title or body that does not follow the lesson form and names what is missing | same |
| Close a lesson as a duplicate (main session only) | `pnpm issue:leerpunt close-duplicate <nr> <nr>` (the second number is the lesson that stays); posts `duplicaat van #<nr>`; prints `lesson #<n> closed as duplicate of #<m>` | same |
| Close a lesson as resolved (main session only) | `pnpm issue:leerpunt close-resolved <nr> '#<nr>'`, the second argument a merged PR (in quotes: a bare `#` starts a shell comment); instead also a 40-character SHA on `main` or `docs/template/adr/<NNNN>-<slug>.md` of an accepted ADR; posts `opgelost: <reference>` (an ADR path as ADR and its number); prints `lesson #<n> closed as completed: <reference>` | same |
| Search lessons (every role); a word such as `merge` or a script name: see [Search for a reserved word](#search-for-a-reserved-word) | `gh api "search/issues?q=repo:<template.repository>+is:issue+is:open+label:lesson,leerpunt+<term>" --jq '[.items[] \| {number, title, user: .user.login}]'`; prints one array of `{number, title, user}` | same |
| View a lesson (every role) | `gh api "repos/<template.repository>/issues/<n>" --jq '{state, title, user: .user.login, labels: [.labels[].name], pr: (.pull_request != null)}'`; prints one object; its text: `gh api "repos/<template.repository>/issues/<n>" --jq '{user: .user.login, title, body}'` | same |
| Search a signal name in merged PRs and open lessons (main session, developer) | `node scripts/kit/signal-search.mjs <name>`; prints a line per hit, then the count line; exit 1 or 2: not a full search | same |
| File a lesson when `issue:leerpunt` is refused (the branch changes `scripts/`, `rails/` or a host file; main session only) | Put the text in the PR body under `## Lesson (to file)`; once the PR has landed, `pnpm issue:leerpunt create <title-file> <body-file>`; prints `lesson #<n> <url>` | same |
| Does the remote branch still exist | `git ls-remote --heads origin <branch>` | same |
| Delete the remote branch | `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<branch>"` | n/a (the GitHub proxy refuses the DELETE with 403; `delete_branch_on_merge` cleans it up at the merge, report a branch left behind to the owner) |
| Bring `main` into the PR branch | `git fetch origin main`, then `git merge --no-commit origin/main` and then `git commit -F <bestand>` | same |
| Bring in `main` when `main` changes a path the sandbox cannot write (`.claude/skills`, `.claude/agents`, `.claude/hooks`, settings) | `git fetch origin main`, then `node scripts/kit/bijhalen.mjs main`, update the named paths with Edit, then `git diff --quiet -- <paden>` and then `git commit -F <bestand>`; until then no `git add -u`, `-A`, `.` or `commit -a`; untracked leftovers of a failed plain merge that equal their target in origin/main byte for byte are taken over and named, a differing one is refused | same |
| Move the branch forward when the step changes such a sandbox path | `git fetch origin <branch>`, then `node scripts/kit/bijhalen.mjs volg origin/<branch>` and update the named paths with Edit | same |
| Abort a brought-in merge | `node scripts/kit/bijhalen.mjs terug` | same |
| New work after a merge on the same branch | n/a (locally new work starts on a new branch, see `docs/operations/agent-doorloop.md`) | `git fetch origin main`, then `git merge --ff-only origin/main`; if that refuses (squash merge), then follow the row for bringing `main` into the PR branch; if the step touches a sandbox path, then `node scripts/kit/bijhalen.mjs volg origin/main` |
| CI evidence when the worktree cannot move to the PR head | n/a (locally the worktree can always follow) | `pnpm pr:verify <nr> --zonder-werkmap` |

Task not on this card: find the REST endpoint and read with gh api "<endpoint>" --jq <fields>. A write that is not on this card: stop and report; never improvise a write. A form you needed that worked: add it as a row (exact form, output, roles) in the PR you are working on when it fits the topic, otherwise write a signal line (name: missing recipe) under ## Retro.

The role gate lets the main session read without a prompt: `gh api` on this repository or the template, GET only, with at most
`--paginate`, `--jq` and `--allow-escape-sequences`, except `secret-scanning`. For every role it refuses the `gh` commands this card replaces
(`gh pr`, `gh run` and `gh repo view` reads, opening a PR, `gh issue` and the GitHub MCP issue tools) and names the row to
use instead (ADR 0120 point 8).

## Open a PR when pr:create is refused

Locally, when the branch changes `scripts/`, `rails/` or a host file. The refusal prints this command with its values; the
owner runs it in the worktree. It skips the file rules and prints the PR URL.
For a draft the refusal ends the command with `--draft`.

<!-- terminal: eigenaar -->
```sh
gh pr create --repo <owner>/<repo> --head <branch> --base main --title "$(cat '<title-file>')" --body-file '<body-file>'
```

## What the owner must land

Before the PR exists, the same in both runtimes. The first line says who lands it; `pnpm pr:merge` stays leading. It reads
committed changes only. With the body file it also refuses text that is missing from the body (spec pr-body-preflight,
`scripts/kit/pr-preflight.mjs:groei`, `:opdracht`); without it, it blocks nothing.

```sh
git fetch origin main
pnpm pr:preflight <route> <body-file>
```

`<route>` is `lite`, `full` or `ultra`; without it the script reads paths only and adds that the owner lands ultra.

## Retry a cancelled required job

Find the run for the current PR head SHA. Check cancelled steps and logs.

```sh
gh api --paginate "repos/{owner}/{repo}/actions/runs/<run-id>/jobs" --jq '.jobs[] | select(.conclusion == "cancelled") | {id, name, steps: [.steps[]? | {name, conclusion}]}'
```

Main session only, for runner faults. Skip deliberate cancellations and superseded runs.
GitHub also reruns dependent jobs.

```sh
gh api -X POST "repos/{owner}/{repo}/actions/jobs/<job-id>/rerun"
```

Then run `pnpm pr:verify <nr> --watch`.

## Failed CodeQL result (main session only)

Analysis jobs can pass while the CodeQL result fails. Find its check ID on the current PR head, then read the annotations.

```sh
gh api --paginate "repos/{owner}/{repo}/commits/<volledige-sha>/check-runs" --jq '.check_runs[] | select(.name == "CodeQL" and .conclusion == "failure") | .id'
```

```sh
gh api --paginate "repos/{owner}/{repo}/check-runs/<check-id>/annotations" --jq '.[] | {path, start_line, title}'
```

## Search for a reserved word

The role gate reads `merge` at the end of a `gh` command as merging, and a script name with a colon as running that script
(#1118). Put the word before the qualifiers and write a script name as separate words (`pr+log`). These two replace the
search rows of the card for such a word, locally and in the cloud:

```sh
gh api "search/issues?q=repo:{owner}/{repo}+<zoekwoord>+is:issue" --jq '.items[] | {number, title, state, user: .user.login}'
```

```sh
gh api "search/issues?q=repo:<template.repository>+<term>+is:issue+is:open+label:lesson,leerpunt" --jq '[.items[] | {number, title, user: .user.login}]'
```

Always quote a URL with `&`. The merge state of a PR is readable with `--jq .mergeable_state` on "State and head of a PR".

## What a helper changed (main session)

The role gate sees Edit, Write and known commands, not what a script writes (#1389, #1106). Before starting a helper that
writes, and again after its report, run both. Keep the first output and use the same start SHA twice.

```sh
git status --porcelain --untracked-files=all
git diff --name-status <start-sha>
```

The diff covers committed, staged and unstaged changes, the status also untracked files. Compare each path with
`may change` and with what R-WORK-14 allows besides it:

- New in the second output and allowed: go on. An existing test in the list follows R-TEST-02, whoever wrote it.
- New and not allowed: do not commit, restore or discard it. Name the path and ask the helper, then the owner.
- Already in the first output: these lists cannot show whether the helper changed it again, so the author is unclear.
  Keep it out of the commit and leave it as it is, until the helper or the owner says whose it is.

A refused write comes back with the path and the reason. First decide who may write it, then hand it on. A write that
went through another tool after a refusal is reported to the reviewer as "refused then retried".

## Conflicts with `main`

For the skill `merge-conflicts`. `git fetch origin main`, `git merge --no-commit origin/main`, solve, `git add <file>…`, then
`git commit -F <file>`, each alone.

- Before the merge: does `main` change a path the sandbox cannot write (`.claude/`, last point of the next section) and is there
  a conflict too, then do not start and report it to the owner.
- A branch whose commits carry an `Invariance:` trailer takes whole files: the point on the same lines in the next section.
- Lockfile: `pnpm install`. `src/web/routeTree.gen.ts`: `pnpm exec vite build` (`pnpm build` checks the types first and stops on the markers).
- Schema files: `pnpm db:generate`. No database here and one of them is in conflict: stop and report it to the owner. None in
  conflict: after the push `pnpm pr:snapshot <nr>`.

## Why these forms

- The pre-push stops a push when the branch, HEAD or an outgoing ref moved while the gates ran, or when the pushed branch
  is not the checked-out commit (#1517, `scripts/kit/push-drift.mjs`). Push again from a worktree nobody else uses.
- It also stops a push before the gates when a skill, agent or hook file differs from the commit (#1741, #1747,
  `scripts/kit/push-old-files.mjs`): those showed only as red tests after minutes.
- Before staging (#1104), inspect `git diff --cached --name-status`. Adding a path keeps earlier work staged.
  Before signing, review all of `git diff --cached`. Stop on unrelated changes and leave them intact.
  `git diff` shows unstaged edits, even in a staged file.
- Quote endpoints with `{owner}` and `{repo}` (inferred from the remote) to avoid cloud `HTTP 401`. Paginate beyond 30 results.
- The `gh api` rules in `permissions.deny` name the endpoint, not a loose word: `*/merge*` (`pulls/<nr>/merge`,
  `merges`, `merge-upstream`), `*/auto*merge*`, the GraphQL mutations `mergePullRequest`, `mergeBranch`,
  `…PullRequestAutoMerge` and `enqueuePullRequest`, `*/statuses*`, `*pulls/*/reviews*`, and for `check-runs` only the write
  forms (`-X`, `--method`, `-f`, `-F`, `--field`, `--raw-field`, `--input`). A read filter such as `--jq .merged_at` or
  `select(.event == "merged")`, a read of check runs and a word in a title or body no longer fall under them
  (agent-recepten/AC-9). The role gate stays the first boundary; do not try to evade either of them.
- `permissions.deny` also refuses `gh` with a secret file, and `permissions.ask` asks before git throws away uncommitted
  work (spec `guard-gaps-followup`).
- Search saved job logs for `##[error]` with Read.
- For each failed `pnpm ui:check` test, Playwright saves a screenshot and `trace.zip` in the runner's
  `.runner-output/test-results/` (`playwright.config.ts`). Only the owner downloads the CI artifact `runner-output-<n>`
  and opens the trace with `pnpm exec playwright show-trace <pad>/trace.zip`.
- Use `gh api` outside the sandbox (`sandbox.excludedCommands`). Lessons run through REST too: Cloud GraphQL blocks `gh issue …`.
- Subagents only read GitHub, via GET. Reviewers follow `rails/hooks/lib/rolhek.mjs`: in the cloud
  quote endpoints and use only `--paginate` and `--jq <filter>` (rolhek-lezen/AC-21). They read `check-runs` of a commit,
  not `pulls/<nr>/reviews`.
- Only the final Git trailer block after a blank line counts for `Invariance:`.
- Cloud signing (#1250, main session) can fail inside the sandbox. Use `git merge --no-commit origin/main`.
  With `MERGE_HEAD`, finish outside the sandbox even after signing fails. Start with `Merge ` or use conventional
  commits. No commit for fast-forwards or up-to-date branches.
- For one ordinary commit on a clean tree use `git cherry-pick --no-commit <sha>` or `git revert --no-commit <sha>`.
  Stop on conflicts. After signing failure check `git status` and staged changes (#1104) before committing, never
  replay them. Run `git commit -F <bestand>` alone. Change directory separately instead of signing with `git -C`.
- If both branches changed the same lines, use the skill `merge-conflicts` and solve them by hand. Only on a branch whose commits
  carry an `Invariance:` trailer (English conversion), fetch once with `git fetch origin main`. Take the conflicting files with
  `git checkout origin/main -- <paden>` and `git commit -F <bestand>` (trailer `Invariance: none`). Without fetching
  again, run `git merge --no-commit origin/main` (or `node scripts/kit/bijhalen.mjs main`) and `git commit -F <bestand>`.
  Restore your edits with Edit and `git commit -F <bestand>` (again `Invariance: none`).
  On such a branch both merge routes require a clean merge. The tree must match `git merge-tree --write-tree` for the parents.
  Manual resolution, even taking one side, triggers `merge commit changes files beyond its parents`
  (english-conversion-tools AC-31, english-conversion-strings rule 5, `scripts/kit/invariance.mjs`).
  After restoring the lines, run `pnpm check:invariance origin/main..HEAD`. For files taken whole in the commit
  immediately before the merge, inspect each `review merge recovery` note against the old commit and hunk it names
  (lesson #1406). Restore missing edits and rerun. The check compares added and removed text lines per file, including
  repeated lines. A rewrite can trigger a note and an identical line elsewhere can mask a loss, so review the diff
  even on exit 0.
  `git checkout --theirs` is no substitute: it does nothing for a file that git merged without a conflict.
- The sandbox cannot write `.claude/skills`, `.claude/agents`, `.claude/hooks`, `.claude/settings.json` and `.claude/settings.local.json`
  (`docs/ENVIRONMENT.md`, "Grens van de sandbox"; `.claude/agents` in the cloud, lessons #789 and #895). If `main` changes something there,
  the merge breaks off halfway. Check that before the merge with
  `git diff --name-only HEAD...origin/main -- .claude/skills .claude/agents .claude/hooks .claude/settings.json .claude/settings.local.json`; if anything shows, do not merge but report it to the owner, and after an
  aborted merge follow "Branch switches in a sandbox" in [agent-doorloop](agent-doorloop.md).
