# Recipes for git, gh and CI

The commands that work, per runtime: local (Claude Code on your own machine) and in the cloud (claude.ai/code,
`CLAUDE_CODE_REMOTE=true`). `node scripts/kit/feiten.mjs recepten` shows the column of your own runtime; `--alle` shows both.
Spec: [agent-recepten](../template/specs/agent-recepten.md). `pnpm ratchet` checks every command here against the role gate and
`permissions.deny` (`docs:recept-rolhek`).

Every command is one Bash call: no pipe, `&&` or redirect after it, except the start form of the row "New branch": the
role gate demands it with `&&` in one call. Placeholders are between `<` and `>`. "same" (formerly `idem`)
means: equal to Local.

The code blocks in `docs/**` and `.claude/skills/**` also go through the role gate: `test/rails/docs-codeblok-rolhek.test.ts`
(spec cloud-netwerkvorm/AC-17). A block for the owner's terminal sits directly below the line
`<!-- terminal: eigenaar -->`; that line is only for such a block, not for an agent command. In a skill it does not help:
`docs:recept-rolhek` checks the code blocks of every `SKILL.md` without exception.

| Task | Local | Cloud |
|---|---|---|
| Facts about the repo | `node scripts/kit/feiten.mjs <sectie>` | same |
| New branch | `git fetch origin main && git switch --no-track -c <naam> origin/main` | same, but only with the owner's consent: by default a cloud session works on the branch the platform gave (see agent-doorloop, "Starting new work") |
| Commit | `git commit -F <bestand>` | same |
| Push | `git push origin HEAD` | same |
| Open a PR | `gh pr create --head <branch> --base main --title <titel> --body-file <bestand>` | MCP `mcp__github__create_pull_request` (head the working branch, base `main`) |
| Wait for CI | `pnpm pr:verify <nr> --watch` | same |
| Runs of a commit | `gh api "repos/{owner}/{repo}/actions/runs?head_sha=<volledige-sha>" --jq '.workflow_runs[] \| {id, name, conclusion}'` | same |
| Red jobs of a run | `gh api --paginate "repos/{owner}/{repo}/actions/runs/<run-id>/jobs" --jq '.jobs[] \| select(.conclusion == "failure") \| {id, name}'` | same |
| Inspect cancelled jobs and their steps | `gh api --paginate "repos/{owner}/{repo}/actions/runs/<run-id>/jobs" --jq '.jobs[] \| select(.conclusion == "cancelled") \| {id, name, steps: [.steps[]? \| {name, conclusion}]}'` | same |
| Retry a required job cancelled by a runner problem on the current PR head (main session only) | `gh api -X POST "repos/{owner}/{repo}/actions/jobs/<job-id>/rerun"` | same |
| Summary of the red jobs (main session only) | `pnpm pr:log <nr>` | same |
| Log of a job | `gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"` | same |
| Generated schema files after a migration ([agent-doorloop](agent-doorloop.md#migratie-in-de-cloud)) | `pnpm db:generate` | `pnpm pr:snapshot <nr>` (after a red `gate:slow (check:snapshot)`) |
| State and head of a PR | `gh api "repos/{owner}/{repo}/pulls/<nr>" --jq '{state, closed_at, draft, ref: .head.ref, sha: .head.sha}'` | same |
| Is the PR merged | `gh api --paginate "repos/{owner}/{repo}/issues/<nr>/events" --jq '.[] \| {event, commit_id}'` | same |
| Review comments | `gh api --paginate "repos/{owner}/{repo}/pulls/<nr>/comments" --jq '.[] \| {id, path, line, user: .user.login, body}'` | same |
| PR comments | `gh api --paginate "repos/{owner}/{repo}/issues/<nr>/comments" --jq '.[] \| {id, user: .user.login, body}'` | same |
| Reply to a review comment | `gh api -X POST "repos/{owner}/{repo}/pulls/<nr>/comments/<id>/replies" -F body=@<bestand>` | same |
| Resolve answered bot threads | `pnpm pr:resolve <nr>` | n/a (the script reads and resolves via GraphQL, which the proxy refuses; it stops with that message and the owner resolves the thread on GitHub) |
| Merge (no owner path, no status line of a spec) | `pnpm pr:merge <nr>` | same |
| Open PRs | `gh api --paginate "repos/{owner}/{repo}/pulls?state=open" --jq '.[] \| {number, title, ref: .head.ref}'` | same |
| Search issues | `gh api "search/issues?q=repo:{owner}/{repo}+is:issue+<zoekwoord>" --jq '.items[] \| {number, title, state}'` | same |
| Search lessons (only in the template, where `{owner}/{repo}` equals `template.repository`; in an app cloud session `{owner}/{repo}` points to the app: no cloud form, report that the reconciliation was not possible and leave it to the owner) | `gh issue list --repo <repo> --label leerpunt --state open --search <zoekwoord>` | `gh api "search/issues?q=repo:{owner}/{repo}+is:issue+is:open+label:leerpunt+<zoekwoord>" --jq '.items[] \| {number, title}'` |
| View an issue (target check before a lesson action; only in the template, see "Search lessons"; in an app cloud session no cloud form: no write action without a target check) | `gh issue view <nr> --repo <repo> --json labels,state,url` | `gh api "repos/{owner}/{repo}/issues/<nr>" --jq '{labels: [.labels[].name], state, url: .html_url, pr: (.pull_request != null)}'` |
| File a lesson | `gh issue create --repo <template.repository> --label leerpunt --title <titel> --body-file <bestand>` | MCP `mcp__github__issue_write` (create, label `leerpunt`, to `template.repository`) |
| Does the remote branch still exist | `git ls-remote --heads origin <branch>` | same |
| Delete the remote branch | `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<branch>"` | n/a (the GitHub proxy refuses the DELETE with 403; `delete_branch_on_merge` cleans it up at the merge, report a branch left behind to the owner) |
| Bring `main` into the PR branch | `git fetch origin main`, then `git merge --no-commit origin/main` and then `git commit -F <bestand>` | same |
| Bring in `main` when `main` changes a path the sandbox cannot write (`.claude/skills`, `.claude/agents`, `.claude/hooks`, settings) | `git fetch origin main`, then `node scripts/kit/bijhalen.mjs main`, update the named paths with Edit, then `git diff --quiet -- <paden>` and then `git commit -F <bestand>`; until then no `git add -u`, `-A`, `.` or `commit -a`; untracked leftovers of a failed plain merge that equal their target in origin/main byte for byte are taken over and named, a differing one is refused | same |
| Move the branch forward when the step changes such a sandbox path | `git fetch origin <branch>`, then `node scripts/kit/bijhalen.mjs volg origin/<branch>` and update the named paths with Edit | same |
| Abort a brought-in merge | `node scripts/kit/bijhalen.mjs terug` | same |
| New work after a merge on the same branch | n/a (locally new work starts on a new branch, see `docs/operations/agent-doorloop.md`) | `git fetch origin main`, then `git merge --ff-only origin/main`; if that refuses (squash merge), then follow the row for bringing `main` into the PR branch; if the step touches a sandbox path, then `node scripts/kit/bijhalen.mjs volg origin/main` |
| CI evidence when the worktree cannot move to the PR head | n/a (locally the worktree can always follow) | `pnpm pr:verify <nr> --zonder-werkmap` |

## Why these forms

- `gh` fills in `{owner}` and `{repo}` itself from the remote. Put such an endpoint in quotes: on 21 November 2026, in a
  cloud session, `gh api repos/{owner}/{repo}/issues/891/events --jq '…'` without quotes gave `HTTP 401` three times and
  with quotes the answer.
- A list without `--paginate` gives only the first page (30 items); a `merged` event or a bot comment can come
  later.
- The `gh api` rules in `permissions.deny` name the endpoint, not a loose word: `*/merge*` (`pulls/<nr>/merge`,
  `merges`, `merge-upstream`), `*/auto*merge*`, the GraphQL mutations `mergePullRequest`, `mergeBranch`,
  `…PullRequestAutoMerge` and `enqueuePullRequest`, `*/statuses*`, `*pulls/*/reviews*`, and for `check-runs` only the write
  forms (`-X`, `--method`, `-f`, `-F`, `--field`, `--raw-field`, `--input`). A read filter such as `--jq .merged_at` or
  `select(.event == "merged")`, a read of check runs and a word in a title or body no longer fall under them
  (agent-recepten/AC-9). The role gate stays the first boundary; do not try to evade either of them.
- For a cancelled required job, find the run by the current PR head SHA and check the steps and log for a runner
  problem such as a stalled checkout. Skip intentional cancellations and superseded runs. Retry the affected job
  by its job ID, then watch CI again with `pnpm pr:verify <nr> --watch`. GitHub also reruns dependent jobs.
- A log of a job can be tens of kilobytes; read the saved file with the Read tool and search for `##[error]`.
- On a red e2e test in `pnpm ui:check`, Playwright keeps a `trace.zip` and a screenshot per red test in
  `.runner-output/test-results/` (`playwright.config.ts`, only in the runner); CI uploads that directory as `runner-output-<n>`.
  An agent does not open the zip: the owner downloads the artifact on the page of the run and opens the trace with
  `pnpm exec playwright show-trace <pad>/trace.zip`. That way one red run explains a flaky test.
- `gh pr …` and `gh issue …` do not work in the cloud (GraphQL); `gh run view` does not work inside the sandbox (lesson #679). The
  card therefore uses `gh api`, which runs outside the sandbox, locally and in the cloud (`sandbox.excludedCommands`).
- A subagent does not write to GitHub. Other subagents read with `SUBAGENT_GH` and `gh api` (GET); the reviewer has its
  own read list (`rails/hooks/lib/rolhek.mjs`), in the cloud with the `gh api` read recipes of this card: endpoint in
  quotes, only `--paginate` and `--jq <filter>` (spec rolhek-lezen/AC-21). Not `pulls/<nr>/reviews` (`permissions.deny`
  refuses it) and not `check-runs` (not on the reviewer's read list; the CI result comes from `actions/runs`).
- Put `Invariance:` in the final Git trailer block after a blank line. The invariance check reads that block only,
  so a mention in an earlier paragraph neither supplies a missing trailer nor duplicates a real one.
- Bringing in `main`: a bare `git merge origin/main` makes the commit inside the sandbox, and in the cloud the signing then
  fails ("failed to write commit object"; measured on 22 November 2026). With `--no-commit` the merge stays in the index
  (with `MERGE_HEAD`) and `git commit -F <bestand>` makes the commit outside the sandbox; the message starts with `Merge ` or follows
  conventional commits (for example `Merge origin/main into <branch>`), otherwise the commit-msg hook refuses. No `MERGE_HEAD`
  (a fast-forward or already up to date): then there is nothing to commit. If a `MERGE_HEAD` already exists after a failed merge,
  `git commit -F <bestand>` completes it the same way.
- Bringing in `main` when `main` changed the same lines of a file the branch also changed (a plan line or AC line that a
  parallel part ticked), so the merge conflicts: after one `git fetch origin main`, first `git checkout origin/main --
  <paden>` and `git commit -F <bestand>` with trailer `Invariance: none`, then, without fetching again, `git merge
  --no-commit origin/main` (or `node scripts/kit/bijhalen.mjs main`) and `git commit -F <bestand>`, then put the own
  lines back with Edit and `git commit -F <bestand>`, again `Invariance: none`. A merge commit may not change files
  beyond its parents (`pnpm check:invariance`: `merge commit changes files beyond its parents`): its tree must be the
  tree `git merge-tree --write-tree` computes for its parents, so resolving a conflict by hand is such a change, taking
  one side whole included, while a clean merge of nearby lines from both sides is not (english-conversion-tools AC-31,
  spec english-conversion-strings, Check rule 5; `scripts/kit/invariance.mjs`). A conflict also stops
  `bijhalen.mjs main`, so the same first step comes before it.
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
