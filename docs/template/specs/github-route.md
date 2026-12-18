---
status: approved
namespace: github-route
---

# One GitHub route

Decision: [ADR 0120](../adr/0120-one-github-route.md). Risk work: the tester writes the tests of the ACs marked **risk**
first; the owner lands every PR of this spec (a measurement PR, then build PRs a, b and c; Test plan).

## Goal

Every recurring GitHub action runs as one kit script in a fixed form on `gh api` REST that prints one line, the same locally
and in the cloud, also from a worktree.

## Roles and who sees what

`pr:create` and `issue:leerpunt`: main session only. Existing scripts keep their roles (`pr:verify` unchanged; `pr:log`,
`pr:snapshot`, `pr:merge` and `pr:reply`, formerly `pr:resolve`, main session). Ad hoc reads: `gh api` REST with `--jq`.
The forms of the replaced-forms table (Reuse and UX) are refused for every role, the main session included (ADR 0120
point 8); most are GraphQL, and none is better in every runtime than its replacement. `gh alias list` and `gh version`
stay (no API call). The reviewer reads CI with the `check-runs` read of that table (rolhek-lezen/AC-21).

## Data changes (with grants)

n/a — no database; the scripts write only to GitHub.

## Routes and error codes

n/a — no API route or permission; exit codes are under Reuse and UX and Edge cases.

## Integration

n/a as app integration (kit tooling, no `koppelingen` entry). Every call: `gh api` with fixed arguments and `--jq`, 30 s
timeout, no retry. `{repo}`: `authority.repository`, for `issue:leerpunt` (evidence included) `template.repository`.
Query parameters as `-X GET -f key=value`; path segments percent-encoded; bodies as JSON on `--input -`. Error code: a 404
in the last column is a refusal (exit 1, Edge cases); every other 4xx, 5xx or timeout is exit 2.

| Method | Path template | Used by | Schema | 404 |
|---|---|---|---|---|
| GET | `repos/{repo}/git/ref/heads/{branch}` | pr:create | `.object.sha` | push first |
| GET | `repos/{repo}/pulls` (`head`, `state=open`) | pr:create | `[.[].number]` | — |
| POST | `repos/{repo}/pulls` (`title`, `body`, `head`, `base: main`) | pr:create | `{number, html_url}` | — |
| GET | `repos/{repo}/pulls/comments/{id}` | pr:reply | `{in_reply_to_id, pull_request_url, user.type}` | not a bot thread |
| POST | `repos/{repo}/pulls/{n}/comments/{id}/replies` | pr:reply | `.html_url` | — |
| GET | `repos/{repo}/pulls/{n}` | pr:reply, issue:leerpunt | `{state, merged_at, base.ref}` | not open / not on main |
| GET | `repos/{repo}/pulls/{n}/comments` (`per_page=100`, ≤ 10 pages) | pr:merge | `{id, in_reply_to_id, user.type, author_association, line, position, created_at, html_url}` | — |
| GET | `repos/{repo}/issues/{n}` | issue:leerpunt | `{state, pull_request, labels}` | not a lesson |
| POST | `repos/{repo}/issues` (`labels: ["leerpunt"]`) | issue:leerpunt | `{number, html_url}` | — |
| POST | `repos/{repo}/issues/{n}/comments` | issue:leerpunt | `.html_url` | — |
| PATCH | `repos/{repo}/issues/{n}` | issue:leerpunt | `{state, state_reason}` | — |
| GET | `user` | issue:leerpunt | `.id` | — |
| GET | `repos/{repo}/compare/main...{sha}` | issue:leerpunt | `.status` | not on main |
| GET | `repos/{repo}/contents/{path}` (`ref=main`) | issue:leerpunt | `.type` | not on main |

## Copy the shape of

n/a — no app code, so no path from `docs/gouden-pad.md` applies; new scripts take the shape of `pr-log` and `pr-snapshot`.

## Reuse and UX

- Components: n/a — command line. Reuse `KIT_SCRIPTS`, `decideKitScript`, `werkmapRoots`, `ankerVerouderd`; one new helper
  `scripts/kit/github-rest.mjs` for calls, file rules and the error line.
- Forms (`<file>`: a path without spaces or shell characters; `<nr>`, `<id>`: `[1-9]\d{0,19}`; `<branch>`: passes
  `git check-ref-format --branch`, not `main`): `pnpm pr:create <title-file> <body-file> [<branch>]` (head: `<branch>`, else
  the checked-out branch; base `main`) · `pnpm pr:reply <nr> <id> <body-file>` (answers the thread of root comment `<id>`) ·
  `pnpm issue:leerpunt create <title-file> <body-file>` · `… comment <nr> <body-file>` ·
  `… update <nr> <title-file> <body-file>` · `… close-duplicate <nr> <nr>` (posts `duplicaat van #<nr>`, closes as
  duplicate) · `… close-resolved <nr> <reference>` (`#<nr>`, a 40-character SHA or `docs/template/adr/<NNNN>-<slug>.md`;
  posts `opgelost: <reference>`, closes as completed; the Dutch keywords stay, `leerpunt-check` parses them).
- Thread rule of `pr:merge` (ADR 0120 point 3): comments are grouped by root (`in_reply_to_id`); a thread passes when its root
  is by `user.type` `Bot` and either a comment by a `User` with association `OWNER`, `MEMBER` or `COLLABORATOR` follows its
  last bot comment (answered) or the root has `line` and `position` null (outdated). A comment from another account or
  association is no answer. The read is the last one before the merge call.
- Anchor check (root and worktree alike): the gitdir is the admin directory that the root's `git worktree list --porcelain`
  names; its `gitdir` file and `<worktree>/.git` must point to each other. Every git call runs as `git --git-dir=<admin>
  --work-tree=<worktree> -c core.fsmonitor=false -c core.commitGraph=false -c core.hooksPath=/dev/null` with env
  `GIT_NO_REPLACE_OBJECTS=1` and `GIT_GRAFT_FILE=/dev/null` (as `rails/hooks/lib/objecten.mjs:9`), plus `--no-textconv
  --no-ext-diff` where they apply. Every file under `scripts/`, `rails/` and every host file must exist in the merge-base tree
  with equal `git hash-object --no-filters`; no extra file or link. Host files gain every mise path: `mise.local.toml`,
  `mise.*.toml`, `.mise.toml`, `.mise.local.toml`, `.mise.*.toml`, `.tool-versions`, `.config/mise.toml`,
  `.config/mise/config.toml`, `.config/mise/conf.d/*.toml`, `mise/config.toml`, `.mise/config.toml`. No program the scripts
  start (`gh`, `git`, `node`) in `node_modules/.bin`.
- Branch fallback (ADR 0120 point 4): when a checked file differs, the refusal reads, verbatim: `<script> is refused in this
  worktree: <file> differs from the anchor, so this copy does not run. Run the same command from the session root <root>,
  with title and body files under $TMPDIR; pr:create there takes the branch: pnpm pr:create <title-file> <body-file>
  <branch>.` From the root the root's own copy runs, released only when the root passes its own anchor check; the branch's
  changed files never run, and the worktree check is never relaxed. When the session root is that worktree, the message
  ends instead with `The owner runs the same command from a checkout of main.` `pr:merge` of such a branch stays refused by
  its path check (`scripts/**` and `rails/**` are owner merge paths, `feiten.mjs pad`): the owner merges.
- Replaced forms (ADR 0120 point 8): the role gate refuses every form below for every role, the main session included, with
  a message that names the replacement verbatim; the PR column says which build PR adds the refusal.

  | Replaced form | Replacement in the message | PR |
  |---|---|---|
  | `pnpm pr:resolve …`, a GraphQL `resolveReviewThread` | `pnpm pr:reply <nr> <id> <body-file>` | a |
  | `gh pr view <n>` | `gh api "repos/{owner}/{repo}/pulls/<n>" --jq '{state, title, body, sha: .head.sha}'` | b |
  | `gh pr view <n> --comments` | `gh api "repos/{owner}/{repo}/issues/<n>/comments" --jq '[.[].body]'` | b |
  | `gh pr diff` | `git diff origin/main...HEAD` | b |
  | `gh pr checks`, `gh run view`, `gh run list`, `gh run watch` | `pnpm pr:verify <nr>` (`--watch` to wait); reviewer: `gh api "repos/{owner}/{repo}/commits/<sha>/check-runs" --jq '[.check_runs[].conclusion]'` | b |
  | `gh run view --log-failed` | `pnpm pr:log <nr>` | b |
  | `gh pr list`, `gh pr status` | `gh api "repos/{owner}/{repo}/pulls" --jq '[.[].number]'` | b |
  | `gh pr create`, `mcp__github__create_pull_request` | `pnpm pr:create <title-file> <body-file>` | b |
  | `gh issue view <n>`, `gh issue list`, `ls`, `status` | `gh api "repos/{owner}/{repo}/issues/<n>" --jq '{state, title}'` | b |
  | `gh repo view` | `gh api "repos/{owner}/{repo}" --jq '{name, default_branch}'` | b |
  | `gh issue create`, `comment`, `edit`, `close`; GitHub MCP issue tools | the matching `pnpm issue:leerpunt` form | c |

- File rules (helper, before any call): the path is listed by the hardened `git ls-files --cached --others
  --exclude-standard`, or lies in the realpath of a set `TMPDIR` that is not `/`, `/tmp`, `/var/tmp`, `$HOME` or an ancestor
  of `$HOME`; name not `.env*` or `*secret*`; no link in the path; opened once with `O_NOFOLLOW`, `fstat`: regular file,
  `nlink` 1, read from that descriptor. Title: one trailing newline stripped, one non-empty line ≤ 256 characters, no control
  characters. Body: UTF-8, ≤ 65,536 bytes. No word check.
- Output, verbatim, one line ≤ 512 bytes. Success on stdout, exit 0: `PR #<n> <url>` · `reply on #<n> <url>` ·
  `lesson #<n> <url>` · `comment on #<n> <url>` · `lesson #<n> updated` · `lesson #<n> closed as duplicate of #<m>` ·
  `lesson #<n> closed as completed: <reference>`. Refusal on stderr, exit 1: the line from Edge cases. GitHub error on
  stderr, exit 2: `<script>: GitHub <status> on <METHOD> <path template>`. Unexpected error, exit 2: `<script>: failed
  (<error name>)`.
- Focus order and keyboard: n/a — no UI.

## Acceptance criteria

Measurement PR:

- **github-route/AC-1** — Given `docs/operations/github-rest-meting.md` after the measurement, then it holds the recipe of
  Test plan 1 and a results table with, for both runtimes (local and cloud), one row per call of that recipe with HTTP status
  and pass or fail, the comparison rows (`line`/`position` null against the outdated state on the PR page, `user.type`
  `Bot`, `author_association` of the reply, `leerpunt-check` on the duplicate closing) and one conclusion line
  `build follows` or `stop`. Test:
  `test/docs/github-rest-meting.test.ts` (new)

Build PR a:

- **github-route/AC-2** (risk) — Given the main session in the session root or the root of a worktree from the root's
  `git worktree list` that passes the anchor check, when it runs the exact form of `pr:create`, `pr:log`, `pr:snapshot`, or
  with mode `niet-kritiek` `pr:merge` or `pr:reply`, then the role gate allows it. Test:
  `test/hooks/rolhek-github-route.test.ts` (new)
- **github-route/AC-3** (risk) — Given the same command from a subdirectory, an unregistered directory, a link to a worktree,
  a `.git` file or admin `gitdir` that does not point back, an index reporting clean while a file under `scripts/` differs, an
  extra or untracked file under `scripts/` or `rails/`, a changed or added mise path, `node_modules/.bin/gh`, a replace ref on
  the merge-base, a forged commit-graph or an `info/grafts` file, then the role gate refuses with the anchor-check reason,
  and a `core.fsmonitor` in the worktree config does not run. Test: `test/hooks/rolhek-github-route.test.ts`
- **github-route/AC-4** (risk) — Given another form that starts `pr:create` or `pr:reply` (an argument extra or missing, a
  title as argument, a pipe or chain, `node scripts/kit/pr-create.mjs`, `env pnpm …`), then the main session gets the form
  message and every subagent the subagent message; given a form of the replaced-forms table marked a, then every role, the
  main session included, is refused with a message holding `pnpm pr:reply <nr> <id> <body-file>`. Test:
  `test/hooks/rolhek-github-route.test.ts`
- **github-route/AC-5** (risk) — Given a worktree whose committed branch changes a file under `scripts/kit/`, under `rails/`
  or a host file, then the role gate refuses the kit script there with the branch-fallback message of Reuse and UX,
  verbatim with root and file filled in; the same command from a session root that passes its anchor check is allowed and
  runs the root's copy; when the session root is that worktree, the message names the owner. Test:
  `test/hooks/rolhek-github-route.test.ts`
- **github-route/AC-6** — Given valid files and a branch other than `main` (checked out, or `<branch>`) whose remote ref
  equals its local ref and has no open PR, when `pr:create` runs, then it posts one non-draft PR with that head and base
  `main` and prints only `PR #<n> <url>`. Test: `test/scripts/pr-create.test.ts` (new)
- **github-route/AC-7** — Given branch `main`, a detached HEAD without `<branch>`, an invalid `<branch>`, a 404 or another SHA
  on the remote ref, or an open PR from the branch, then `pr:create` makes no write call, prints the Edge-case line and exits
  1. Test: `test/scripts/pr-create.test.ts`
- **github-route/AC-8** — Given a file argument that is or passes through a link, has `nlink` 2, lies under `.git/`, is
  ignored, is named `.env*` or `*secret*`, lies in `/tmp` without `TMPDIR`, or in a `TMPDIR` equal to `$HOME` or an ancestor,
  or is a title with a second line, a control character or over 256 characters, or a body over 65,536 bytes, then no call is
  made and the file-rule line is printed; a title with one trailing newline is accepted. Test:
  `test/scripts/github-rest.test.ts` (new)
- **github-route/AC-9** — Given a 4xx, a 5xx or a timeout on any call, except the 404 refusals of AC-7, AC-10, AC-20 and
  AC-22 (last column of Integration), then the script stops, prints only
  `<script>: GitHub <status> on <METHOD> <path template>` and exits 2. Test: `test/scripts/github-rest.test.ts`
- **github-route/AC-10** (risk) — Given `pr:reply <nr> <id> <body-file>` with an open PR on base `main` and a root review
  comment of that PR by a `Bot`, also with `CLAUDE_CODE_REMOTE=true`, then it makes one POST to `…/comments/<id>/replies`
  and prints only `reply on #<nr> <url>`; given a reply comment, another PR's comment, a non-bot root, a 404 or a closed PR,
  then no write and the Edge-case line, exit 1; it never calls `graphql`. Test: `test/scripts/pr-reply.test.ts` (new)
- **github-route/AC-11** (risk) — Given a PR that passes every other check of `pr:merge`, then it calls the merge when every
  thread passes the thread rule: a bot thread answered but not outdated passes, and one outdated but not answered passes.
  Given a bot thread neither answered nor outdated, a thread with a non-bot root, a bot thread whose only later comment is
  from a `Bot` or from a `User` with association `CONTRIBUTOR` or `NONE` (no answer) and is not outdated, more than 1,000
  comments or an unreadable page, then no merge call and one reason line `review threads open: <k>, first <url>`. Test:
  `test/scripts/pr-merge-gesprekken.test.ts` (new)
- **github-route/AC-12** — Given `pr:create` or `pr:reply`, then every outcome writes exactly one line of at most 512 bytes
  in a shape from Reuse and UX, and no output holds a response body, JSON or stack trace, also when the stubbed `gh` returns
  a body with an error message. Test: `test/scripts/github-rest.test.ts`
- **github-route/AC-13** (risk) — Given `.claude/settings.json` and `starter/.claude/settings.json`, then `excludedCommands`
  holds `pnpm pr:create *` and `pnpm pr:reply *` and no `pnpm pr:resolve` entry, neither is in `allow` or `ask`;
  `package.json` has `pr:reply` and no `pr:resolve`; `scripts/github-ruleset.sh`, `starter/github/ruleset.json` and
  `scripts/kit/ruleset-controle.mjs` set `required_review_thread_resolution` false; no file of the AC-17 set names
  `pr:resolve` or `pr-resolve`. Test: `test/rails/claude-sandbox-werkstraat.test.ts`,
  `test/scripts/ruleset-controle.test.ts`, `test/docs/github-route-docs.test.ts` (new)

Build PR b:

- **github-route/AC-14** (risk) — Given a form of the replaced-forms table marked b, or another GitHub MCP tool that is not an
  issue tool (AC-18), from the main session, a subagent or the reviewer, also with `CLAUDE_CODE_REMOTE=true`, then it is
  refused, while `gh alias list`, `gh version`, a reading `gh api` REST call and the reader forms of rolhek-lezen/AC-18 pass;
  `allow` in both settings files has no `gh pr` or `gh run` rule. Test: `test/hooks/rolhek-github-route.test.ts`
- **github-route/AC-15** (risk) — Given each refusal of AC-14, for the main session and for a subagent alike, then it holds
  the replacement of its table row verbatim. Test: `test/hooks/rolhek-github-route.test.ts`
- **github-route/AC-16** (risk) — Given the reviewer, then `gh api "repos/{owner}/{repo}/commits/<sha>/check-runs"` with
  `--paginate` and `--jq` passes under the rolhek-lezen/AC-21 rules, and a write form on `check-runs` stays refused. Test:
  `test/hooks/rolhek-lezen.test.ts`
- **github-route/AC-17** — Given `AGENTS.md`, `CLAUDE.md`, `.claude/agents/*.md`, `.claude/skills/*/SKILL.md`,
  `.claude/rules/*.md`, `docs/ENVIRONMENT.md`, `docs/operations/*.md`, `scripts/kit/*.mjs` and `rails/hooks/lib/*.mjs`
  except `rolhek.mjs`, then no line matches `mcp__github__` (outside issue tools, AC-24),
  `gh pr (create|ready|view|diff|checks|list|status)`, `gh issue (view|list|status)`, `gh run (view|list|watch)`,
  `gh repo view`, `api graphql` or a `gh` argument list starting with `'pr'` or `'run'`, except the test's allowlist of
  lines that name a form as refused or not a route (today `.claude/skills/opleveren/SKILL.md:33`, `docs/ENVIRONMENT.md:276`,
  `docs/operations/agent-doorloop.md:446`, `:652`, `rails/hooks/lib/rolhek-lezers.mjs:13`, `scripts/kit/meting-trend.mjs:89`);
  the cloud start line names `pnpm pr:create`; skill `opleveren` names the branch fallback of AC-5 with its root command.
  Test: `test/docs/github-route-docs.test.ts`

Build PR c:

- **github-route/AC-18** (risk) — Given the main session under the anchor check of AC-2, then the exact `issue:leerpunt`
  forms are allowed and other forms get the AC-4 messages; `excludedCommands` holds `pnpm issue:leerpunt *`, not in `allow`
  or `ask`; every form of the replaced-forms table marked c is refused for every role, the main session included, with the
  matching `issue:leerpunt` form verbatim in the message. Test:
  `test/hooks/rolhek-github-route.test.ts`, `test/rails/claude-sandbox-werkstraat.test.ts`
- **github-route/AC-19** — Given `issue:leerpunt create`, then it posts one issue to `template.repository` with labels
  exactly `["leerpunt"]` and prints only `lesson #<n> <url>`. Test: `test/scripts/issue-leerpunt.test.ts` (new)
- **github-route/AC-20** — Given `comment`, `update`, `close-duplicate` or `close-resolved` on a number that is a PR, gives
  404, has no label `leerpunt` or is closed, then no write call happens, the target-check line is printed, exit 1. Test:
  `test/scripts/issue-leerpunt.test.ts`
- **github-route/AC-21** — Given `close-duplicate <n> <m>`, then it refuses when `m` equals `n`, `m` is not a lesson or
  `GET user` gives an id outside `leerpunt.accounts`; otherwise it posts `duplicaat van #<m>`, then closes as duplicate.
  Test: `test/scripts/issue-leerpunt.test.ts`
- **github-route/AC-22** — Given `close-resolved <n> <reference>`, then it refuses (exit 1) an unmerged or missing PR, a SHA
  not in `main` or unknown (404), an ADR path not on `main` (404) or an account outside `leerpunt.accounts`; otherwise it
  posts `opgelost: <reference>`, then closes as completed. Test: `test/scripts/issue-leerpunt.test.ts`
- **github-route/AC-23** — Given `issue:leerpunt`, then every outcome writes exactly one line of at most 512 bytes in a shape
  from Reuse and UX, without response body, JSON or stack trace. Test: `test/scripts/issue-leerpunt.test.ts`
- **github-route/AC-24** — Given the file set of AC-17, then no line matches `mcp__github__`,
  `gh issue (create|comment|edit|close)` or a `gh` argument list starting with `'issue'`, except the AC-17 allowlist. Test:
  `test/docs/github-route-docs.test.ts`
- **github-route/AC-25** — Given a session transcript, then `pnpm meting:tokens` reports per run the number of GitHub calls
  (Bash commands starting with `gh` or `pnpm pr:`/`pnpm issue:`, and MCP tools of a GitHub server) and the bytes of their
  results, apart from the totals. Test: `test/scripts/meting-tokens.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A file breaks a file rule | `<script>: <file> is not allowed (<rule>)` | exit 1 |
| Branch `main`, detached without `<branch>`, invalid `<branch>` | `pr:create: no PR from main, a detached HEAD or an invalid branch` | exit 1 |
| Remote branch 404 or not the local ref | `pr:create: push the branch first (git push origin <branch>)` | exit 1 |
| Open PR from the branch | `pr:create: PR #<n> is already open for <branch>` | exit 1 |
| PR 404, closed or base not `main` | `pr:reply: #<n> is not an open PR on main` | exit 1 |
| Comment 404, a reply, other PR or not a bot | `pr:reply: <id> is not a bot thread of #<n>` | exit 1 |
| An open thread at `pr:merge` | reason `review threads open: <k>, first <url>`; the owner merges | exit 1 |
| A checked file differs in a worktree | the branch-fallback message (Reuse and UX) | refusal |
| Issue 404, a PR, no label or closed | `issue:leerpunt: #<n> is not an open lesson` | exit 1 |
| Account not in the list | `issue:leerpunt: account <id> is not in leerpunt.accounts; a closing would not count` | exit 1 |
| Evidence 404, unmerged or not in `main` | `issue:leerpunt: <reference> is not on main` | exit 1 |
| Other GitHub error or timeout | `<script>: GitHub <status> on <METHOD> <path template>` | exit 2 |

## Also affects

- `docs/framework.md`: R-SEC-09 (ADR 0120 point 9), R-ROLE-07, R-ROLE-08 (no `pr:resolve` closing exception), R-ROLE-10,
  R-ROLE-11, R-ROLE-12, R-WORK-12, R-WORK-13, R-TOOL-02, the known gaps of `pr:resolve` under §8; `AGENTS.md` "External
  services via their CLI …"; `CLAUDE.md` "Sandbox and role gate".
- `rails/hooks/lib/rolhek.mjs`: `KIT_SCRIPTS` (`:185`), the root-only release (`:335`), the `pr:resolve` row renamed to
  `pr:reply` (the old name keeps no release), the refusal messages of the replaced-forms table, `SUBAGENT_GH` (`:2114`)
  narrowed to `alias list` and `version`, the reviewer porcelain rows `REVIEWER_COMMANDS` `:1447`–`:1449` and
  `REVIEWER_READS` `:1461`–`:1465`, `commits/<sha>/check-runs` in `API_PADEN` (`:1641`), the `gh issue` releases;
  `runner-authority.mjs` (`HOST_FILES`, `unchangedFrom`, `trustedKitScript`), `authority-context.mjs`, `rolhek-context.mjs`;
  the PR status line `werkstraat.mjs:482` from REST.
- `scripts/kit/pr-resolve.mjs` renamed to `pr-reply.mjs` and rewritten (the cloud stop `:29`–`:35` goes), `pr-merge.mjs`
  (thread rule), `meting-tokens.mjs` (counts tools by name only, `:112`), `meting.mjs`, `meting-trend.mjs`;
  `required_review_thread_resolution` in `scripts/github-ruleset.sh:89`, `starter/github/ruleset.json:17`,
  `scripts/kit/ruleset-controle.mjs:27` and spec `nieuwe-app-script`; `.claude/settings.json`,
  `starter/.claude/settings.json`, `mcpLezen`, `package.json`; skill `opleveren` "Merging" steps 3 and 4 (`:70`–`:77`) and
  the branch fallback.
- `Revised:` lines on ADR 0061, 0069, 0078, 0098, 0101, 0102, 0109, 0119. Specs with their tests: `botgesprekken-sluiten`,
  `reviewer-opties` AC-4, `rolhek-lezen` AC-3 and AC-21, `leerlus` AC-7, `leerlus-bewijs` AC-11 to AC-15, `cloud-pr-route`,
  `agent-recepten`.
- Checks: `docs:recept-rolhek`, `check-docs` (spec `zonder-prompt`), the pinned settings fixture; no migration or resource.

## Out of scope

- CI jobs (`leerpunt-check`, `leerpunt-bewijs`) that use GraphQL with the workflow token.
- `pr:cleanup`, `pr:preflight` (own specs); the output of `pr:verify`, `pr:log`, `pr:snapshot` and the existing lines of
  `pr:merge` (plan B6); the `ask` on `pnpm pr:merge` (P11); `pr:log` for the developer (plan B3).

## Test plan

1. **Measurement PR, before any build.** A recipe, not a script: a script would itself need the role-gate row, settings
   entry and anchor check that build PR a adds, while a recipe uses today's `gh api` route and leaves no code behind. The main
   session writes it in `docs/operations/github-rest-meting.md` and runs it once locally and once in a cloud session, one
   `gh api` call per step: push branch `measure/rest-<runtime>` with one scratch file; POST `pulls` (title `scratch: REST
   measurement, do not merge`); on the bot's review comment POST `…/replies` (no bot thread within 15 minutes: the row says
   so and the reply goes to the newest open PR with a bot thread, text `REST measurement, no action`); push a change to the
   commented line and GET `pulls/{n}/comments`, the owner confirming the outdated state on the PR page; POST `issues` (one
   scratch lesson), POST its comment `duplicaat van #<m>` with `m` an open lesson, PATCH it closed as duplicate and record
   `leerpunt-check`; PATCH the scratch PR closed and delete its branch. All pass: build PR a follows; any refused or any
   comparison off: stop, nothing is built, ADR 0120 returns to the owner. `pr:merge` (`PUT …/pulls/{n}/merge`,
   `scripts/kit/pr-merge.mjs:297`–`:310`) is not measured, because a test merge would land on `main`: the first real
   `pr:merge` from a cloud session is that measurement; if refused, landing from the cloud stays with the owner, recorded in
   `docs/operations/token-baseline.md` and `docs/ENVIRONMENT.md`; nothing else in the route depends on it.
2. **Three build PRs in order**, each with the stubs of its new modules (final signatures) before its tests, the risk ACs
   written first by the tester and red against `main`; script tests use a stubbed `gh` on `PATH`, no network; AC-3 and AC-5
   use real worktrees with forged git data. Build PR a is itself opened with today's route; b and c use `pr:create`, from
   the session root via the branch fallback because they change checked files.

   | PR | ACs | Owner action after landing |
   |---|---|---|
   | Measurement | AC-1 | on `stop`: decide on ADR 0120 |
   | a | AC-2 to AC-13 | switch off "Require conversation resolution before merging" in the `main` ruleset |
   | b | AC-14 to AC-17 | none |
   | c | AC-18 to AC-25 | none; baseline run 4 follows |

3. After c: baseline run 4 with `pnpm meting:tokens` against run 3 (`docs/operations/token-baseline.md`), GitHub calls and
   their result bytes apart (AC-25); run 3 is recounted with AC-25 if its transcripts still exist.

## Open questions

- **OV-1 ✅ decided** — No GraphQL exception: `pr:reply` answers via REST, `pr:merge` guards the threads (answered or
  outdated), the ruleset drops conversation resolution; the residual risks are accepted.
- **OV-2 to OV-10 ✅ decided** — Normal PR; cloud REST measured first; no label setting; no new refusals (bounded by
  OV-13); later scripts only a spec; `pr:log` main session; no word check; porcelain reads go.
- **OV-11 ✅ decided** — The output budget of `pr:verify`, `pr:log`, `pr:snapshot` and `pr:merge` goes to plan item B6.
- **OV-12 ✅ decided** — `pr:resolve` is renamed to `pr:reply`; the old name keeps no release.
- **OV-13 ✅ decided** — The role gate refuses the replaced-forms table for every role, main session included, naming the
  replacement; a bounded revision of R-ROLE-10 and OV-6 (ADR 0120 point 8).
- **OV-14 ✅ decided** — One REST route, not local only; a measurement PR first, then build PRs a, b, c.
