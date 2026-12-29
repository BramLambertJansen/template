---
status: approved
namespace: agent-recepten
---

# Recipe card for git, gh and CI, and prescribed commands checked against the role gate

## Goal

An agent finds, in one call, the command for a git, gh or CI action that works in its runtime (local or cloud),
and `check-docs` fails if an agent instruction or the card prescribes a command that the role gate or `permissions.deny`
refuses (lessons #893, #679 and #807).

## Roles and who sees what

- **Main session:** `node scripts/kit/facts.mjs recepten` shows the card for its own runtime; `pnpm ratchet` (and thus
  `gate:fast` and CI) reports a prescribed command that is refused.
- **Subagents:** read the same card; the card says which read forms a subagent has. Their permissions do not change.
- **Reviewer:** no longer has to check a prescribed command in a skill or agent file against the role gate by hand.
- **Owner:** nothing new to do.

## Data changes (with grants)

n/a — no database and no migration; only documentation, checks and `.claude/settings.json`.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external service; `gh api` is an existing tool of the agent.

## Copy the shape of

- `scripts/kit/without-prompt.mjs` — a sub-check of `check-docs` in its own file, with `covers` for a
  permission pattern, code blocks and code spans from `scripts/kit/markdown.mjs`, and the sentence boundary `SENTENCE_BOUNDARY`.
- `test/rails/check-docs-without-prompt.test.ts` — a temporary git repo per fixture, filtered on the key.
- `test/hooks/role-gate-network-form.test.ts` — a ctx for `decide` without disk, with `netwerkvormen` from `.claude/settings.json`.
- `scripts/kit/facts.mjs` — a section in the section list that reads `--alle` (like `specs` and `fase`), with a place in
  `ORDER` from `scripts/kit/facts-sections.mjs`.

## Reuse and UX

No UI. Three parts.

### 1. The card: `docs/operations/recipes.md`

One table with the header `| Task | Local | Cloud |` (formerly `| Taak | Lokaal | Cloud |`). A cell holds code spans and plain
text; `same` (formerly `idem`) in the column Cloud means "equal to Local". A code span that starts with `git `, `gh `, `pnpm ` or `node ` is a command; other code spans (an
MCP tool name, a placeholder) are text. Placeholders are between `<` and `>`. As in GFM, `\|` in a cell is a
literal `|`, also inside a code span; only a `|` without a `\` before it separates cells. Each command is one Bash call;
if a cell holds more than one, they run in that order.

Rows (every reading `gh api` form was run in a cloud session on 21 November 2026, with `--paginate` where it is a list;
the writing ones were not), in the card's Dutch form of that date:

| Taak | Lokaal | Cloud |
|---|---|---|
| Feiten over de repo | `node scripts/kit/facts.mjs <sectie>` | idem |
| Commit | `git commit -F <bestand>` | idem |
| Push | `git push origin HEAD` | idem |
| PR openen | `gh pr create --head <branch> --base main --title <titel> --body-file <bestand>` | MCP `mcp__github__create_pull_request` (head de werkbranch, base `main`) |
| Op CI wachten | `pnpm pr:verify <nr> --watch` | idem |
| Runs van een commit | `gh api "repos/{owner}/{repo}/actions/runs?head_sha=<volledige-sha>" --jq '.workflow_runs[] \| {id, name, conclusion}'` | idem |
| Rode jobs van een run | `gh api --paginate "repos/{owner}/{repo}/actions/runs/<run-id>/jobs" --jq '.jobs[] \| select(.conclusion == "failure") \| {id, name}'` | idem |
| Log van een job | `gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"` | idem |
| Status en head van een PR | `gh api "repos/{owner}/{repo}/pulls/<nr>" --jq '{state, closed_at, draft, ref: .head.ref, sha: .head.sha}'` | idem |
| Is de PR gemerged | `gh api --paginate "repos/{owner}/{repo}/issues/<nr>/events" --jq '.[] \| {event, commit_id}'` | idem |
| Reviewopmerkingen | `gh api --paginate "repos/{owner}/{repo}/pulls/<nr>/comments" --jq '.[] \| {id, path, line, user: .user.login, body}'` | idem |
| PR-reacties | `gh api --paginate "repos/{owner}/{repo}/issues/<nr>/comments" --jq '.[] \| {id, user: .user.login, body}'` | idem |
| Antwoord op een reviewopmerking | `gh api -X POST "repos/{owner}/{repo}/pulls/<nr>/comments/<id>/replies" -F body=@<bestand>` | idem |
| Beantwoorde botgesprekken sluiten | `pnpm pr:resolve <nr>` | idem |
| Mergen (geen beschermd pad) | `pnpm pr:merge <nr>` | idem |
| Open PR's | `gh api --paginate "repos/{owner}/{repo}/pulls?state=open" --jq '.[] \| {number, title, ref: .head.ref}'` | idem |
| Issues zoeken | `gh api "search/issues?q=repo:{owner}/{repo}+is:issue+<zoekwoord>" --jq '.items[] \| {number, title, state}'` | idem |
| Leerpunt indienen | `gh issue create --repo <template.repository> --label leerpunt --title <titel> --body-file <bestand>` | MCP `mcp__github__issue_write` (aanmaken, label `leerpunt`, naar `template.repository`) |
| Remote branch verwijderen | `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<branch>"` | idem |
| `main` bijhalen in de PR-branch | `git fetch origin main` en dan `git merge origin/main` | idem |

Below the table:

- Since ADR 0120 the card has one row for both the reply and the closing of a bot thread: `pnpm pr:reply <nr> <id> <body-file>`.
- `gh` fills in `{owner}` and `{repo}` itself from the remote. Put such an endpoint in quotes: on 21 November 2026, in a
  cloud session, `gh api repos/{owner}/{repo}/issues/891/events --jq '…'` without quotes gave `HTTP 401` three times, and
  with quotes the answer.
- A list without `--paginate` gives only the first page (30 items); a `merged` event or a bot comment can come
  later.
- The `gh api` rules in `permissions.deny` name the endpoint, not a single word: `*/merge*` (`pulls/<nr>/merge`,
  `merges`, `merge-upstream`), `*/auto*merge*`, the GraphQL mutations `mergePullRequest`, `mergeBranch`,
  `…PullRequestAutoMerge` and `enqueuePullRequest`, `*/statuses*`, `*pulls/*/reviews*`, and for `check-runs` only the write
  forms (`-X`, `--method`, `-f`, `-F`, `--field`, `--raw-field` or `--input` before, between or after the endpoint; owner
  decision 2026-12-18). A read filter such as `--jq .merged_at` or `select(.event == "merged")`, a read of check runs and a
  word in a title or body no longer fall under them (agent-recepten/AC-9). The role gate stays the first boundary; do not
  try to get around either.
- A job log can be tens of kilobytes; read the saved file with the Read tool and search for `##[error]`.
- `gh issue …` does not work in the cloud (GraphQL). The card uses `gh api`, which runs outside the sandbox locally and in the
  cloud; the `gh pr`, `gh run` and `gh repo view` forms it replaces are refused for every role (github-route/AC-16, 2026-12-23).
- A subagent does not write to GitHub. Other subagents read with `SUBAGENT_GH` and `gh api` (GET), the reviewer with its
  own read list (`rails/hooks/lib/role-gate.mjs`). Since rolhek-lezen/AC-21 the reviewer reads there with the `gh api` read recipes.
- Syncing `main` fails in the sandbox if `main` changes something under `.claude/skills` or `.claude/agents` (#789); then follow
  "Branch switches in a sandbox" in `docs/operations/agent-walkthrough.md`.

### 2. `node scripts/kit/facts.mjs recepten`

New file `scripts/kit/recipes.mjs` with two exports: `recipeRows(tekst)` reads the table (a row is
`{ taak, lokaal, cloud }`, with `idem` already replaced by the value of Lokaal) and `recipesSection(tekst, { cloud, alle })` gives
the result of a facts section. The section `recepten` is in the section list of `scripts/kit/facts.mjs` (it reads
`--alle`) and last in `ORDER`; it reads
`docs/operations/recipes.md` from the worktree, and `cloud` is `process.env.CLAUDE_CODE_REMOTE === 'true'`.

- Header: `runtime <local|cloud> (CLAUDE_CODE_REMOTE); source docs/operations/recipes.md; --alle shows both columns`.
- Content without `--alle`: per row `{ taak, commando }`, with the cell of its own runtime. With `--alle`: `{ taak, lokaal, cloud }`.
- `--json` gives the same list. If the card is missing, the content is
  `["docs/operations/recipes.md is missing"]`; a card without the header `| Taak | Lokaal | Cloud |` gives
  `["docs/operations/recipes.md: no table with | Taak | Lokaal | Cloud |"]`.

### 3. The check: `docs:recept-rolhek`

New file `scripts/kit/recipe-role-gate.mjs` with one export `recipeRoleGateViolations(files, read)`, called from
`docsViolations` in `scripts/kit/check-docs.mjs`.

1. **Files:** tracked `docs/operations/recipes.md` (the card), `.claude/skills/**/*.md` (until deliver/AC-19 only `SKILL.md`), `.claude/agents/*.md`,
   `.claude/rules/*.md`, `.claude/repo.md`, `AGENTS.md` and `CLAUDE.md` (the agent instructions).
2. **Candidates:** every code span (whitespace, also a line break, becomes one space, as in CommonMark) and every line in a
   fenced code block, trimmed, with `\|` replaced by `|`, that starts
   with `git `, `gh `, `pnpm ` or `node `. Not: a candidate with `*`, `…` or `...` (a pattern or abbreviation), and a
   code block line that ends in `\` (a broken-off command). In the card only the code spans in the table cells. The key and
   the message use the candidate after this replacement.
3. **Exceptions, only outside the card:** a code span in a sentence with the whole word `nooit`, `weigert`, `weigeren`,
   `verboden` or `dicht` (case-insensitive). A sentence runs up to `;`, a sentence end (`.`, `!` or `?` followed by
   whitespace), a blank line, a `|` without a `\` before it, or a line break followed by `|` or a list marker (`-`, `*` or
   `<cijfers>.`, followed by a space), always outside code spans. `niet` and `geen` deliberately do not count: they occur too often in a plain instruction
   ("als de branch nog geen upstream heeft"). Also no message for a bare `pnpm <script>` if `pnpm <script> 1` is not
   refused (a reference to a kit script). A line in a code block has no exception.
4. **Fill in:** every placeholder `<…>` becomes `1`.
5. **Test:** `decide` from `rails/hooks/lib/role-gate.mjs` with payload `{ tool_name: 'Bash', tool_input: { command } }` (the
   main session) and a ctx without disk: `root` and `cwd` `/repo`, `config` from the tracked `.claude/gates.json`, `read`
   returns `null`, `committed` and `isDir` return `false`, `branch` `feat/x`, `netwerkvormen` from `sandbox.excludedCommands`,
   `mergeTrusted`, `kitTrusted` (since spec `ci-log`) and `runnerTrusted` `true`; in an app also `.claude/gates.app.json` if it is tracked (second argument of
   `loadConfig`). A `deny` is a message; an `ask` is not. Only without a deny from the role gate: a rule `Bash(<patroon>)` from
   `permissions.deny` that covers the filled-in command (`covers` from `without-prompt.mjs`) is a message. So each
   candidate has at most one message.
6. **Endpoint:** a `gh api` command whose endpoint contains `{owner}` or `{repo}` and is not in quotes
   is a message, in the card and in the agent instructions (the same exceptions as step 3).

Messages verbatim, key `docs:recept-rolhek:<bestand>:<commando>` (the command after the replacement of `\|`, before filling in placeholders):

- `<bestand>:<regel>: \`<commando>\` the role gate refuses it: <eerste deny-reden>`
- `<bestand>:<regel>: \`<commando>\` is in permissions.deny of .claude/settings.json`
- `<bestand>:<regel>: \`<commando>\`: put an endpoint with {owner} or {repo} in quotes, otherwise gh api runs in the sandbox and returns 401`

Without a tracked `.claude/gates.json` or `.claude/settings.json` the check gives nothing. Unreadable JSON in either gives
one message with key `docs:recept-rolhek:config` and text `<bestand>: no valid JSON`. If `loadConfig` throws on valid
JSON (a missing or wrong key), this check gives nothing and does not crash: other sub-checks (`docs:paden`) guard the shape
of `.claude/gates.json`, and the role gate then fails closed itself. This keeps the existing fixtures of
`check-docs` with a minimal `gates.json` unchanged.

### 4. The skill `opleveren` and the references

- CI loop until green step 3: on red, the red jobs and their log according to the card (`gh api --paginate "repos/{owner}/{repo}/actions/runs/<run-id>/jobs" …`
  and `gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"`), locally and in the cloud; `gh run view --log-failed` stays
  mentioned as the local form outside the sandbox.
- Cleanup step 1: in the cloud the trigger is a `merged` event from
  `gh api --paginate "repos/{owner}/{repo}/issues/<nr>/events" --jq '.[] | {event, commit_id}'`, with `ref` and `sha` from the row "Status en
  head van een PR"; locally `gh pr view` stays.
- Cleanup step 6 and Merging step 3: the endpoint in quotes.
- The final step names `template.repository` instead of `onderhoud.repository` (#807), also in the cloud sentence; the sentence about
  `app:init` and the fixed upstream is dropped.
- `AGENTS.md` (Working agreements, the rule about task-relevant facts), `docs/operations/agent-walkthrough.md` ("Ordinary commits,
  pushes and PR creation in Claude Code") and `docs/ENVIRONMENT.md` ("Cloud: commit, push, PR en bewijs") refer to
  `node scripts/kit/facts.mjs recepten`; `docs/ENVIRONMENT.md` puts the endpoint in quotes.

## Acceptance criteria

- **agent-recepten/AC-1** — Given the tracked files of the template itself, when `recipeRoleGateViolations` runs,
  then no message, and `recipeRows` on `docs/operations/recipes.md` gives at least the tasks "Commit", "Push", "Open a PR",
  "Log of a job", "Is the PR merged" and "File a lesson"; the rows "Is the PR merged", "Review comments" and
  "Open PRs" contain `--paginate`. Test: `test/rails/check-docs-recipe-role-gate.test.ts`
- **agent-recepten/AC-2** — Given `.claude/skills/x/SKILL.md` (example) with the sentence "Push met `git push -u origin HEAD`." and
  `.claude/agents/y.md` (example) with a code block with the line `git push -u origin HEAD`, when `check-docs` runs, then two messages
  with key `docs:recept-rolhek:<bestand>:git push -u origin HEAD` and "the role gate refuses it: Network form"; with
  `git push origin HEAD` none. Test: `test/rails/check-docs-recipe-role-gate.test.ts`
- **agent-recepten/AC-3** — Given each of these texts in a SKILL.md, when `check-docs` runs, then no message:
  "Nooit `gh pr merge 1`."; "`git push -u origin HEAD` weigert het rolhek."; "Regel `gh api *`."; "Zie `gh pr …`."; "Mergen
  via `pnpm pr:merge`."; and the same forbidden form in `docs/operations/andere.md`. A message for: a code block with the line
  `gh pr merge 1`; the sentence "Push met `git push -u origin HEAD` als de branch nog geen upstream heeft."; a table with the rows
  `| Push | \`git push -u origin HEAD\` |` and `| Force | nooit |` (the `|` is a sentence boundary). Test: `test/rails/check-docs-recipe-role-gate.test.ts`
- **agent-recepten/AC-4** — Given a card with a row whose cell Cloud contains "nooit `git push -u origin HEAD`", when
  `check-docs` runs, then a message (the card has no exception); a cell with
  `gh api "repos/{owner}/{repo}/commits/<sha>/statuses" --jq length` and `Bash(gh api */statuses*)` in
  `permissions.deny` gives "is in permissions.deny of .claude/settings.json". Test: `test/rails/check-docs-recipe-role-gate.test.ts`
- **agent-recepten/AC-5** — Given a card with `gh api repos/{owner}/{repo}/pulls/<nr>/comments --jq '.[].id'`, when
  `check-docs` runs, then the message "put an endpoint with {owner} or {repo} in quotes"; with the endpoint in
  double or single quotes none; the same form without quotes in a SKILL.md gives the same message.
  Test: `test/rails/check-docs-recipe-role-gate.test.ts`
- **agent-recepten/AC-6** — Given `pnpm pr:merge <nr>` in a SKILL.md, when `check-docs` runs, then no message
  (placeholder `1`, trusted ctx); without a tracked `.claude/gates.json` no message from this check; with invalid JSON in
  `.claude/settings.json` exactly one message with key `docs:recept-rolhek:config`; with a `.claude/gates.json` without
  `testpaden` no message from this check and no crash. Test:
  `test/rails/check-docs-recipe-role-gate.test.ts`
- **agent-recepten/AC-7** — Given a card with `\|` inside a code span and `idem` in the column Cloud, when
  `recipeRows` runs, then the code span stays one cell with a literal `|` and `cloud` equals `lokaal`; `recipesSection` with `cloud: true`
  gives per row `{ taak, commando }` with the cell Cloud, with `cloud: false` the cell Lokaal, with `alle: true` `{ taak, lokaal, cloud }`;
  without a table the single line from "Reuse and UX". Test: `test/scripts/facts-recipes.test.ts`
- **agent-recepten/AC-8** — Changed by deliver/AC-9: the skill `deliver` names `actions/jobs/<job-id>/logs` in the CI loop until green,
  `issues/<nr>/events` in Cleanup, `template.repository` and no longer `onderhoud.repository` in the final step, and every `gh api` endpoint with
  `{owner}` is in quotes. Test: `test/rails/deliver-skill-text.test.ts`
- **agent-recepten/AC-9** — Given `permissions.deny` from `.claude/settings.json`, when each command below is checked against the
  `Bash(…)` rules with `covers` from `scripts/kit/without-prompt.mjs`, then each of these falls under a rule:
  `gh api -X PUT "repos/{owner}/{repo}/pulls/1/merge"`, `gh api -X POST "repos/{owner}/{repo}/merges" -f base=main`,
  `gh api -X POST "repos/{owner}/{repo}/merge-upstream" -f branch=main`, `gh api -X PUT "repos/{owner}/{repo}/pulls/1/ccr/auto_merge"`,
  `gh api graphql -f query='mutation{mergePullRequest(input:{})}'` and the same with `graphql` as the last word,
  `enablePullRequestAutoMerge`, `mergeBranch` and `enqueuePullRequest` in the same way,
  `gh api -X POST "repos/{owner}/{repo}/statuses/abc1234" -f state=success`, `gh api -X POST "repos/{owner}/{repo}/check-runs" -f name=x`
  and `gh api -X POST "repos/{owner}/{repo}/pulls/1/reviews" -f event=APPROVE`; and none of these:
  `gh api "repos/{owner}/{repo}/pulls" -f title="read statuses and reviews" -f head=x -f base=main`,
  `gh api "repos/{owner}/{repo}/pulls/1" --jq .merge_commit_sha`, `gh api "repos/{owner}/{repo}/pulls/1" --jq .merged_at`,
  `gh api --paginate "repos/{owner}/{repo}/issues/1/events" --jq '.[] | select(.event == "merged")'`,
  `gh api "repos/{owner}/{repo}/pulls/1" --jq .auto_merge` and `gh api "repos/{owner}/{repo}/commits/abc1234/status"`.
  Test: `test/rails/gh-api-deny.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Forbidden form in a sentence that rejects it, broken over two lines | The sentence counts as a whole: no message | — |
| `ask` from the role gate (e.g. `pnpm format`) | No message | — |
| Role-bound refusal (a subagent may not push) | Not checked: the check tests as the main session | — |
| The same message twice in one file | One message per key | — |
| Role gate deny and a deny pattern (e.g. `gh pr merge 1`) | Only the message of the role gate | — |
| `gh api` with `/merge` in a branch name, title or body (e.g. `-f head=fix/merge-x`) | Falls under `*/merge*`: refused; choose another name (AC-9; with `-f head=fix/merge-x` the role gate does not refuse, but it does with `merge` followed by a space, `/`, `,`, `}` or the end, WS-04) | — |
| `pulls/<nr>/ccr/auto_merge` | Not a GitHub REST endpoint but the route of the cloud proxy; `*/auto*merge*` covers it and every similar path (AC-9) | — |
| GraphQL `createCheckRun`, `addPullRequestReview`, `submitPullRequestReview` or `-F query=@bestand` | No deny rule, not before AC-9 either; the role gate is the boundary | — |

## Also affects

- `pnpm ratchet` (check-docs) and the description of the ratchet in `scripts/kit/gates.mjs` ("voorgeschreven commando's tegen
  het rolhek").
- `docs/template/specs/leerlus.md` AC-3: `onderhoud.repository` becomes `template.repository` (#807); the spec stays built and
  the owner merge is the decision (ADR 0080 point 4). `test/rails/deliver-skill-text.test.ts` (the verbatim final step and
  leerlus-bewijs/AC-8) therefore changes too (R-TEST-02).
- `docs/template/specs/leerlus.md`: also the sentences that name `onderhoud.repository` as the lesson target of the skill, insofar as
  they are not about the allow rule (AC-8).
- Protected paths: `.claude/skills/opleveren/SKILL.md` (withdrawn), `AGENTS.md`, `scripts/**` (voorReview), `scripts/kit/gates.mjs`
  (decision PR), `docs/operations/recipes.md` and `docs/framework.md` (the line "Afgedwongen door" at R-TOOL). The work is
  critical (R-WORK-05): in the template: spec, code and tests in one PR; the owner approves and merges.
- AC-9: `.claude/settings.json` (`permissions.deny`, only with Edit in the main session, owner path); existing tests that
  change (R-TEST-02, approval via this spec): the fixture `test/rails/fixtures/claude-sandbox-workflow/boundaries.json`,
  because `test/rails/claude-sandbox-workflow.test.ts` compares `permissions.deny` exactly and in order, and
  `test/hooks/role-gate-pr-merge.test.ts` (the expected deny rules of agent-samenvoegen/AC-9).

## Out of scope

- Commands in `docs/framework.md`, `docs/ENVIRONMENT.md`, `docs/new-app.md` and the other operational documents
  (OV-1).
- New kit scripts, such as a summary of a CI log or `pr:bijwerken` for #789: follow-up PR with its own spec, because they
  touch `sandbox.excludedCommands`.
- The read permissions of the reviewer in the cloud (OV-4) and the role gate message that suggests `gh api -X DELETE repos/{owner}/…` without
  quotes (OV-5).
- `leerlus/AC-8`: the allow rule for `gh issue create` stays tied to `onderhoud.repository`.

## Test plan

Unit tests with temporary git repos in `test/rails/check-docs-recipe-role-gate.test.ts`, pure functions in
`test/scripts/facts-recipes.test.ts`, the existing skill test adjusted; `pnpm ratchet` and `pnpm gate:fast` green on the
template. In the PR: `node scripts/kit/facts.mjs recepten` with and without `CLAUDE_CODE_REMOTE=true`. Evidence for #893 in the
section `## Leerpunt`: `test/rails/check-docs-recipe-role-gate.test.ts` (red on the base, because the sub-check is missing there).

## Open questions

- **OV-1** — Should the check also test the other documents? A trial on `docs/framework.md`, `docs/ENVIRONMENT.md`,
  `docs/new-app.md` and `docs/operations/**` gave 14 messages with the same exceptions, nearly all false:
  commands for the owner's terminal (`gh repo edit "$R" …`), measurement reports and rejections in a sentence that crosses the
  line boundary. Recommendation: no; agent commands belong in the card and those documents refer to it.
- **OV-2** — (Followed up: since AC-9 the deny rules name the endpoint, so `--jq .merged_at` no longer falls under them; the
  events stay the form of the card.) How does an agent read whether a PR is merged? `Bash(gh api *merge*)` in `permissions.deny` refused every `gh api` command
  with `merge` in the text, so also `--jq .merged_at`. Recommendation: read the events of the issue (`event: merged`); that
  is a plain read endpoint; at the time the deny stayed unchanged.
- **OV-3** — #807 changes AC-3 of the built spec `leerlus`. Recommendation: in this PR, with the owner merge as the decision
  (ADR 0080 point 4), because the skill must follow the role gate (`template.repository`, spec `template-repo`).
- **OV-4** — The reviewer cannot read PR data in the cloud: its `gh pr` forms go via GraphQL and `gh api` is not on
  its read list. Recommendation: outside this PR; new lesson with the measurement. Followed up: lesson #898, rolhek-lezen/AC-21.
- **OV-5** — The role gate's refusal for `git push origin --delete` names `gh api -X DELETE repos/{owner}/{repo}/…` without
  quotes (`GH_DELETE_FORM` in `rails/hooks/lib/role-gate.mjs`). Recommendation: outside this PR (rails); include it in the
  lesson of OV-4. Followed up: cloud-netwerkvorm/AC-3 (#898).
