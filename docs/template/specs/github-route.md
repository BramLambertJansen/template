---
status: approved
namespace: github-route
---

# One GitHub route

Decision: [ADR 0120](../adr/0120-one-github-route.md). This spec covers the measurement PR and build PRs a and b; build PR c
is spec [issue-leerpunt](issue-leerpunt.md). Risk work: the tester writes the tests of the ACs marked **risk** first; the
owner lands every PR.

## Goal

Every recurring GitHub action runs as one kit script in a fixed form on `gh api` REST that prints one line, the same locally
and in the cloud, also from a worktree.

## Roles and who sees what

`pr:create`: main session only. Existing scripts keep their roles (`pr:verify` unchanged; `pr:log`, `pr:snapshot`,
`pr:merge` and `pr:reply`, formerly `pr:resolve`, main session). Ad hoc reads: `gh api` REST with `--jq`. The forms of the
replaced-forms table are refused for every role, the main session included (ADR 0120 point 8); `gh alias list` and
`gh version` stay (no API call). The reviewer reads CI with `check-runs` and failed logs with `actions/jobs/<id>/logs`
(rolhek-lezen/AC-21). GitHub MCP: only `create_pull_request`, only for the main session, only in the fallback of Reuse and UX.

## Data changes (with grants)

n/a — no database; the scripts write only to GitHub.

## Routes and error codes

n/a — no API route or permission; exit codes are under Reuse and UX and Edge cases.

## Integration

n/a as app integration (kit tooling, no `koppelingen` entry). Every call: `gh api` with fixed arguments and `--jq`, 30 s
timeout, no retry, `{repo}` = `authority.repository`. Query parameters as `-X GET -f key=value`; path segments
percent-encoded; bodies as JSON on `--input -`. A 404 in the last column is a refusal (exit 1, Edge cases); every other 4xx,
5xx or timeout is exit 2.

| Method | Path template | Used by | Schema | 404 |
|---|---|---|---|---|
| GET | `repos/{repo}/git/ref/heads/{branch}` | pr:create | `.object.sha` | push first |
| GET | `repos/{repo}/pulls` (`head`, `state=open`) | pr:create | `[.[].number]` | — |
| POST | `repos/{repo}/pulls` (`title`, `body`, `head`, `base: main`) | pr:create | `{number, html_url}` | — |
| GET | `repos/{repo}/pulls/comments/{id}` | pr:reply | `{in_reply_to_id, pull_request_url, user.type}` | not a bot thread |
| GET | `repos/{repo}/pulls/{n}` | pr:reply | `{state, base.ref}` | not an open PR |
| POST | `repos/{repo}/pulls/{n}/comments/{id}/replies` | pr:reply | `.html_url` | — |
| GET | `repos/{repo}/pulls/{n}/comments` (`per_page=100`, ≤ 10 pages) | pr:merge | `{id, in_reply_to_id, user.type, user.id, subject_type, line, position, created_at, html_url}` | — |

## Copy the shape of

n/a — no app code, so no path from `docs/gouden-pad.md` applies; new scripts take the shape of `pr-log` and `pr-snapshot`.

## Reuse and UX

- Components: n/a — command line. Reuse `KIT_SCRIPTS`, `decideKitScript`, `werkmapRoots`, `ankerVerouderd`; one new helper
  `scripts/kit/github-rest.mjs` for calls, file rules and the error line. The helper and every new script import only
  `node:` modules and files under `scripts/` and `rails/` (`node_modules` is outside the anchor check).
- Forms (`<file>`: a path without spaces or shell characters; `<nr>`, `<id>`: `[1-9]\d{0,19}`; `<branch>`: passes
  `git check-ref-format --branch`, not `main`): `pnpm pr:create <title-file> <body-file> [<branch>]` (head: `<branch>`, else
  the checked-out branch; base `main`) · `pnpm pr:reply <nr> <id> <body-file>` (answers the thread of root comment `<id>`).
- Thread rule of `pr:merge` (ADR 0120 point 3): comments are grouped by root (`in_reply_to_id`); a thread passes when its root
  has `user.type` `Bot` and either a later comment, after the last bot comment, comes from a `user.id` in `leerpunt.accounts`
  of `.claude/gates.json` (answered), or the root has `subject_type` `line` with `line` and `position` null (outdated). Any
  other account is no answer; a file-level comment is never outdated. The read is the last one before the merge call. Its
  reason line: `review threads open: <k>, first <url> (root <id>): answer with pnpm pr:reply <nr> <id> <body-file>`.
- Anchor check (root and worktree alike): the gitdir is the admin directory that the root's `git worktree list --porcelain`
  names; its `gitdir` file and `<worktree>/.git` must point to each other. Every git call runs as `git --git-dir=<admin>
  --work-tree=<worktree> -c core.fsmonitor=false -c core.commitGraph=false -c core.hooksPath=/dev/null` with env
  `GIT_NO_REPLACE_OBJECTS=1` and `GIT_GRAFT_FILE=/dev/null` (as `rails/hooks/lib/objecten.mjs:9`), plus `--no-textconv
  --no-ext-diff` where they apply. Every file under `scripts/`, `rails/` and every host file must exist in the merge-base tree
  with equal `git hash-object --no-filters`; no extra file or link. Host files (`runner-authority.mjs:7`) gain every mise
  path: `mise.local.toml`, `mise.*.toml`, `.mise.toml`, `.mise.local.toml`, `.mise.*.toml`, `.tool-versions`,
  `.config/mise.toml`, `.config/mise/config.toml`, `.config/mise/conf.d/*.toml`, `mise/config.toml`, `.mise/config.toml`.
  No program the scripts start (`gh`, `git`, `node`) in `node_modules/.bin`.
- Branch fallback (ADR 0120 point 4), when a checked file differs; the check is never relaxed. Messages, verbatim:
  - A separate session root exists: `<script> is refused in this worktree: <file> differs from the anchor, so this copy does
    not run. Run the same command from the session root <root>, with title and body files under $TMPDIR; pr:create there
    takes the branch: pnpm pr:create <title-file> <body-file> <branch>.` The root copy is released only when the root passes
    its own check; the branch's files never run.
  - No separate root (`CLAUDE_CODE_REMOTE=true`, or the session root is this worktree), `pr:create`: `pr:create is refused
    here: <file> differs from the anchor and no unchanged copy can run. Open the PR with mcp__github__create_pull_request
    (owner <owner>, repo <repo>, head <branch>, base main), title and body the content of <title-file> and <body-file>; the
    owner confirms the prompt.` The role gate releases that tool only for the main session, only in this state, and only
    with `owner`/`repo` from `authority.repository`, `base` `main`, `head` the checked-out branch and no `draft: true`.
  - No separate root, another script, a fixed REST or UI step and never terminal work for the owner: `pr:log` →
    `… Read the failed job with gh api "repos/{owner}/{repo}/actions/jobs/<id>/logs".`; `pr:merge`, `pr:reply` → `… The
    owner lands this PR on GitHub.`; `pr:snapshot` → `… Put the schema change in a PR of its own, without this change
    (one topic per PR).`
  - Every refusal message of this route, the fallback and replaced-forms messages included, ends with
    `All GitHub forms: docs/operations/recepten.md.`
- Owner principles (ADR 0120): stable first, the same form locally and in the cloud, and where a measurement shows it
  cannot be, exactly one named fallback; no terminal work for the owner; one reachable toolbox. The complete list of owner
  actions of this route, each a click:

  | When | Where | What the owner clicks |
  |---|---|---|
  | Every PR of this spec, and a PR whose thread or path check `pr:merge` refuses | the PR on GitHub | Merge pull request |
  | The moment build PR a lands | GitHub, Settings → Rules → Rulesets → the `main` ruleset | clear "Require conversation resolution before merging", Save |
  | Measurement: no bot review on the scratch PR within 15 minutes | the scratch PR on GitHub, Reviewers | request the repository's review bot |
  | Cloud fallback of `pr:create` | the permission prompt in the Claude Code session | Allow |
  | The measurement concludes `stop` | the measurement PR on GitHub | read the conclusion; the decision on ADR 0120 follows in chat |

- Toolbox card: `docs/operations/recepten.md` is the single card with every GitHub action an agent needs (open a PR, read
  CI, read threads and their root ids, reply, land, the branch fallback; lessons from spec issue-leerpunt), each row with the
  exact form, what it prints and the roles that may run it. The session-start line and every refusal message point to it;
  agents and skills name the card instead of repeating forms.
- Replaced forms (ADR 0120 point 8): the role gate refuses each form for every role, the main session included, with the
  replacement verbatim; the PR column says which build PR adds the refusal.

  | Replaced form | Replacement in the message | PR |
  |---|---|---|
  | `pnpm pr:resolve …`, GraphQL `resolveReviewThread` | `pnpm pr:reply <nr> <id> <body-file>`; root ids: `gh api "repos/{owner}/{repo}/pulls/<n>/comments" --jq '[.[] \| select(.in_reply_to_id == null and .user.type == "Bot") \| {id, path, line}]'` | a |
  | `gh pr view <n>` | `gh api "repos/{owner}/{repo}/pulls/<n>" --jq '{state, title, body, sha: .head.sha, merged_at, merge_commit_sha}'` | b |
  | `gh pr view <n> --comments` | `gh api "repos/{owner}/{repo}/issues/<n>/comments" --jq '[.[].body]'` | b |
  | `gh pr diff` | `git diff origin/main...HEAD` | b |
  | `gh pr checks`, `gh run view`, `gh run list`, `gh run watch` | main session `pnpm pr:verify <nr>` (`--watch` to wait); reviewer `gh api "repos/{owner}/{repo}/commits/<sha>/check-runs" --jq '[.check_runs[].conclusion]'` | b |
  | `gh run view --log-failed` | main session `pnpm pr:log <nr>`; reviewer `gh api "repos/{owner}/{repo}/actions/jobs/<id>/logs"` | b |
  | `gh pr list`, `gh pr status` | `gh api "repos/{owner}/{repo}/pulls" --jq '[.[].number]'` | b |
  | `gh pr create`, `mcp__github__create_pull_request` outside the fallback | `pnpm pr:create <title-file> <body-file>` | b |
  | `gh repo view` | `gh api "repos/{owner}/{repo}" --jq '{name, default_branch}'` | b |
  | `gh issue view`, `list`, `ls`, `status`, `create`, `comment`, `edit`, `close`; GitHub MCP issue tools | the forms of spec issue-leerpunt (Reuse and UX) | c |

- File rules (helper, before any call): the path is listed by the hardened `git ls-files --cached --others
  --exclude-standard`, or lies in the realpath of a set `TMPDIR` that is not `/`, `/tmp`, `/var/tmp`, `$HOME` or an ancestor
  of `$HOME`; name not `.env*` or `*secret*`; no link in the path; opened once with `O_NOFOLLOW`, `fstat`: regular file,
  `nlink` 1, read from that descriptor. Title: one trailing newline stripped, one non-empty line ≤ 256 characters, no control
  characters. Body: UTF-8, ≤ 65,536 bytes. No word check. If the measurement (AC-1) shows that an excluded command does not
  see the sandbox's `TMPDIR` or cannot read a file there, the `TMPDIR` branch lapses: only listed files pass, and the
  root-copy fallback gives way to the no-root messages above.
- Output, verbatim, one line ≤ 512 bytes. Success on stdout, exit 0: `PR #<n> <url>` · `reply on #<n> <url>`. Refusal on
  stderr, exit 1: the line from Edge cases. GitHub error on stderr, exit 2: `<script>: GitHub <status> on <METHOD> <path
  template>`. Unexpected error, exit 2: `<script>: failed (<error name>)`.
- Focus order and keyboard: n/a — no UI.

## Acceptance criteria

Measurement PR:

- **github-route/AC-1** — Given `docs/operations/github-rest-meting.md` after the measurement, then it holds the recipe of
  Test plan 1 and a results table with, for local and cloud, one row per call of that recipe with HTTP status and pass or
  fail, the comparison rows made by the agent (`subject_type` `line` with `line`/`position` null on the changed line, `line`
  set on an unchanged one; a file-level bot comment; `user.type` `Bot`; `user.id` of the reply in `leerpunt.accounts`; `leerpunt-check` on the duplicate
  closing; `TMPDIR` seen by an excluded command against the sandbox's, and a file there read by it) and one conclusion line
  `build follows` or `stop`. Test: `test/docs/github-rest-meting.test.ts` (new)

Build PR a:

- **github-route/AC-2** (risk) — Given the main session in the session root or the root of a worktree from the root's
  `git worktree list` that passes the anchor check, when it runs the exact form of `pr:create`, `pr:log`, `pr:snapshot`, or
  with mode `niet-kritiek` `pr:merge` or `pr:reply`, then the role gate allows it. Test:
  `test/hooks/rolhek-github-route.test.ts` (new)
- **github-route/AC-3** (risk) — Given the same command from a subdirectory, an unregistered directory, a link to a worktree,
  a `.git` file or admin `gitdir` that does not point back, an index reporting clean while a file under `scripts/` differs, an
  extra or untracked file under `scripts/` or `rails/`, a changed or added mise path, `node_modules/.bin/gh`, a replace ref on
  the merge-base, a forged commit-graph or an `info/grafts` file, then the role gate refuses with the anchor-check reason,
  and a `core.fsmonitor` in the worktree config does not run. Test: `test/hooks/rolhek-github-route.test.ts` (new)
- **github-route/AC-4** (risk) — Given another form that starts `pr:create` or `pr:reply` (an argument extra or missing, a
  title as argument, a pipe or chain, `node scripts/kit/pr-create.mjs`, `env pnpm …`), then the main session gets the form
  message and every subagent the subagent message; given a form of the replaced-forms table marked a, then every role is
  refused with that row's replacement verbatim, the root-id read included. Test: `test/hooks/rolhek-github-route.test.ts` (new)
- **github-route/AC-5** (risk) — Given a worktree whose committed branch changes a file under `scripts/kit/`, under `rails/`
  or a host file, then the role gate refuses a kit script there with the branch-fallback message for its state, verbatim
  with values filled in: with a separate session root the root-copy message, and the same command from that root (passing
  its check) is allowed; with `CLAUDE_CODE_REMOTE=true` or the session root being that worktree, the MCP message for
  `pr:create` and the fixed message per script for `pr:log`, `pr:merge`, `pr:reply` and `pr:snapshot`; no message asks the
  owner for terminal work, and every refusal of this route ends with the card line. Test:
  `test/hooks/rolhek-github-route.test.ts` (new)
- **github-route/AC-6** — Given valid files and a branch other than `main` (checked out, or `<branch>`) whose remote ref
  equals its local ref and has no open PR, when `pr:create` runs, then it posts one non-draft PR with that head and base
  `main` and prints only `PR #<n> <url>`. Test: `test/scripts/pr-create.test.ts` (new)
- **github-route/AC-7** — Given branch `main`, a detached HEAD without `<branch>`, an invalid `<branch>`, a 404 or another SHA
  on the remote ref, or an open PR from the branch, then `pr:create` makes no write call, prints the Edge-case line and exits
  1. Test: `test/scripts/pr-create.test.ts` (new)
- **github-route/AC-8** — Given a file argument that is or passes through a link, has `nlink` 2, lies under `.git/`, is
  ignored, is named `.env*` or `*secret*`, lies in `/tmp` without `TMPDIR`, or in a `TMPDIR` equal to `$HOME` or an ancestor,
  or is a title with a second line, a control character or over 256 characters, or a body over 65,536 bytes, then no call is
  made and the file-rule line is printed; a title with one trailing newline is accepted. Test:
  `test/scripts/github-rest.test.ts` (new)
- **github-route/AC-9** — Given a 4xx, a 5xx or a timeout on any call, except the 404 refusals of AC-7 and AC-10 (last column
  of Integration), then the script stops, prints only `<script>: GitHub <status> on <METHOD> <path template>` and exits 2.
  Test: `test/scripts/github-rest.test.ts` (new)
- **github-route/AC-10** (risk) — Given `pr:reply <nr> <id> <body-file>` with an open PR on base `main` and a root review
  comment of that PR by a `Bot`, also with `CLAUDE_CODE_REMOTE=true`, then it makes one POST to `…/comments/<id>/replies`
  and prints only `reply on #<nr> <url>`; given a reply comment, another PR's comment, a non-bot root, a 404 or a closed PR,
  then no write and the Edge-case line, exit 1; it never calls `graphql`. Test: `test/scripts/pr-reply.test.ts` (new)
- **github-route/AC-11** (risk) — Given a PR that passes every other check of `pr:merge`, then it calls the merge when every
  thread passes the thread rule: a bot thread answered but not outdated passes, one outdated (`subject_type` `line`) but not
  answered passes. Given a bot thread neither answered nor outdated, a file-level bot thread without answer, a thread with a
  non-bot root, a later comment only from a `Bot` or from an account outside `leerpunt.accounts`, more than 1,000 comments
  or an unreadable page, then no merge call and the reason line of Reuse and UX with the first root id. Test:
  `test/scripts/pr-merge-gesprekken.test.ts` (new)
- **github-route/AC-12** — Given `pr:create` or `pr:reply`, then every outcome writes exactly one line of at most 512 bytes
  in a shape from Reuse and UX, and no output holds a response body, JSON or stack trace, also when the stubbed `gh` returns
  a body with an error message. Test: `test/scripts/github-rest.test.ts` (new)
- **github-route/AC-13** — Given `scripts/kit/github-rest.mjs`, `pr-create.mjs` and `pr-reply.mjs`, then every import is a
  `node:` module or a relative path under `scripts/` or `rails/`. Test: `test/scripts/github-rest.test.ts` (new)
- **github-route/AC-14** (risk) — Given `.claude/settings.json` and `starter/.claude/settings.json`, then `excludedCommands`
  holds `pnpm pr:create *` and `pnpm pr:reply *` and no `pnpm pr:resolve` entry, neither is in `allow` or `ask`;
  `package.json` has `pr:reply` and no `pr:resolve`; `scripts/github-ruleset.sh`, `starter/github/ruleset.json` and
  `scripts/kit/ruleset-controle.mjs` set `required_review_thread_resolution` false; no file of the AC-20 set names
  `pr:resolve` or `pr-resolve`. Test: `test/rails/claude-sandbox-werkstraat.test.ts`,
  `test/scripts/ruleset-controle.test.ts`, `test/docs/github-route-docs.test.ts` (new)
- **github-route/AC-15** — Given `docs/operations/recepten.md` parsed as a table, then it holds one row each for
  `pr:create` (both forms), `pr:reply`, `pr:merge`, the root-id read, the replaced-forms rows marked a and the three
  branch-fallback cases, each with the exact form as in this spec, what it prints and the roles that may run it; the
  session-start line names the card. Test: `test/docs/github-route-docs.test.ts` (new)

Build PR b:

- **github-route/AC-16** (risk) — Given a form of the replaced-forms table marked b, or a GitHub MCP tool other than
  `create_pull_request` in the fallback of AC-17 (issue tools: spec issue-leerpunt), from the main session, a subagent or
  the reviewer, also with `CLAUDE_CODE_REMOTE=true`, then it is refused with that row's replacement verbatim, while
  `gh alias list`, `gh version`, a reading `gh api` REST call and the reader forms of rolhek-lezen/AC-18 pass; `allow` in
  both settings files has no `gh pr` or `gh run` rule. Test: `test/hooks/rolhek-github-route.test.ts` (new)
- **github-route/AC-17** (risk) — Given `mcp__github__create_pull_request` from the main session in the no-root state of
  AC-5 with `owner`/`repo` from `authority.repository`, `base` `main`, `head` the checked-out branch and no `draft: true`,
  then it is released; given a subagent, a passing anchor check, a separate session root that passes, or another value,
  then it is refused with the `pnpm pr:create` replacement. Test: `test/hooks/rolhek-github-route.test.ts` (new)
- **github-route/AC-18** (risk) — Given the reviewer, then `gh api "repos/{owner}/{repo}/commits/<sha>/check-runs"` with
  `--paginate` and `--jq` passes under the rolhek-lezen/AC-21 rules, and a write form on `check-runs` stays refused. Test:
  `test/hooks/rolhek-lezen.test.ts`
- **github-route/AC-19** — Given a session transcript, then `pnpm meting:tokens` reports per run the number of GitHub calls
  (Bash commands starting with `gh` or `pnpm pr:`/`pnpm issue:`, and MCP tools of a GitHub server) and the bytes of their
  results, apart from the totals. Test: `test/rails/meting-tokens.test.ts`
- **github-route/AC-20** — Given `AGENTS.md`, `CLAUDE.md`, `.claude/agents/*.md`, `.claude/skills/*/SKILL.md`,
  `.claude/rules/*.md`, `docs/ENVIRONMENT.md`, `docs/operations/*.md`, `scripts/kit/*.mjs` and `rails/hooks/lib/*.mjs`
  except `rolhek.mjs`, then no line matches `mcp__github__` (outside issue tools and the fallback of AC-17),
  `gh pr (create|ready|view|diff|checks|list|status)`, `gh run (view|list|watch)`, `gh repo view`, `api graphql` or a `gh`
  argument list starting with `'pr'` or `'run'`, except the test's allowlist of lines that name a form as refused or not a
  route (today `.claude/skills/opleveren/SKILL.md:33`, `docs/ENVIRONMENT.md:276`, `docs/operations/agent-doorloop.md:446`,
  `:652`, `rails/hooks/lib/rolhek-lezers.mjs:13`, `scripts/kit/meting-trend.mjs:89`); the cloud start line names
  `pnpm pr:create`; skill `opleveren` names the branch fallback of AC-5 with both messages. Test:
  `test/docs/github-route-docs.test.ts` (new)
- **github-route/AC-21** — Given `docs/operations/recepten.md` parsed as a table, then every replaced-forms row marked b
  has a row with its replacement form verbatim, what it prints and its roles; and `.claude/agents/*.md` and
  `.claude/skills/*/SKILL.md` hold no `gh api "repos/` form and name the card where they mention GitHub. Test:
  `test/docs/github-route-docs.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A file breaks a file rule | `<script>: <file> is not allowed (<rule>)` | exit 1 |
| Branch `main`, detached without `<branch>`, invalid `<branch>` | `pr:create: no PR from main, a detached HEAD or an invalid branch` | exit 1 |
| Remote branch 404 or not the local ref | `pr:create: push the branch first (git push origin <branch>)` | exit 1 |
| Open PR from the branch | `pr:create: PR #<n> is already open for <branch>` | exit 1 |
| PR 404, closed or base not `main` | `pr:reply: #<n> is not an open PR on main` | exit 1 |
| Comment 404, a reply, other PR or not a bot | `pr:reply: <id> is not a bot thread of #<n>` | exit 1 |
| An open thread at `pr:merge` | the reason line of Reuse and UX; the owner merges | exit 1 |
| A checked file differs in a worktree | the branch-fallback message for the state (Reuse and UX) | refusal |
| Other GitHub error or timeout | `<script>: GitHub <status> on <METHOD> <path template>` | exit 2 |

## Also affects

- `docs/framework.md`: PR a: R-ROLE-08 (`:206`, no `pr:resolve` exception), the known gaps of `pr:resolve` (`:276`),
  R-ROLE-10 (kit rows, worktree release), R-WORK-12 (0098); PR b: R-ROLE-10 (refusal table), R-ROLE-11, R-ROLE-12 and
  R-SEC-09 for PRs and CI, R-WORK-13, R-TOOL-02; PR c: R-ROLE-07 and the final R-SEC-09 (spec issue-leerpunt). `AGENTS.md`
  "External services via their CLI …" and `CLAUDE.md` "Sandbox and role gate" in b.
- `rails/hooks/lib/rolhek.mjs`: `KIT_SCRIPTS` (`:185`), the root-only release (`:335`), `NETWERK_EIGEN_REGEL` (`:3057`,
  rows for the new scripts), the `pr:resolve` row renamed, the refusal messages of the table, the MCP fallback release,
  `SUBAGENT_GH` (`:2114`) narrowed to `alias list` and `version`, `REVIEWER_COMMANDS` `:1447`–`:1449`, `REVIEWER_READS`
  `:1461`–`:1465`, `check-runs` in `API_PADEN` (`:1641`); `runner-authority.mjs` (`HOST_FILES` `:7`, comments `:11` and
  `:105`, `unchangedFrom`, `trustedKitScript`), `authority-context.mjs`, `rolhek-context.mjs`; `werkstraat.mjs:482` (status
  line from REST) and `:533` (cloud start line).
- `scripts/kit/pr-resolve.mjs` renamed to `pr-reply.mjs` and rewritten (the cloud stop `:29`–`:35` goes), `pr-merge.mjs`
  (thread rule; comment `:280`), `check-docs.mjs:1482`, `meting-tokens.mjs` (`:112`), `meting.mjs`, `meting-trend.mjs`;
  `required_review_thread_resolution` in `scripts/github-ruleset.sh:89`, `starter/github/ruleset.json:17`,
  `scripts/kit/ruleset-controle.mjs:27` and spec `nieuwe-app-script`; both settings files, `mcpLezen`, `package.json`.
- Texts: skill `opleveren` `:4` (allowed-tools), `:33`–`:40`, `:70`–`:77`, `:91` and the branch fallback;
  `docs/operations/st-09-praktijkproef.md:137`–`:138`; `docs/operations/recepten.md`, `agent-doorloop.md`, `ENVIRONMENT.md`.
- PR a adds a template changelog fragment in `docs/template-changelog.d/` for apps: `required_review_thread_resolution`
  goes false, `pr:resolve` becomes `pr:reply`, and the owner switches the ruleset.
- `Revised:` lines on ADR 0061, 0069, 0078, 0098, 0101, 0102, 0109, 0119. Specs with their tests: `botgesprekken-sluiten`,
  `reviewer-opties` AC-4, `rolhek-lezen` AC-3 and AC-21, `cloud-pr-route`, `agent-recepten`.
- Checks: `docs:recept-rolhek`, `check-docs` (spec `zonder-prompt`), the pinned settings fixture; no migration or resource.

## Out of scope

- `issue:leerpunt` and the lesson forms (spec issue-leerpunt); CI jobs that use GraphQL with the workflow token.
- `pr:cleanup`, `pr:preflight` (own specs); the output of `pr:verify`, `pr:log`, `pr:snapshot` and the existing lines of
  `pr:merge` (plan B6); the `ask` on `pnpm pr:merge` (P11); `pr:log` for the developer (plan B3).

## Test plan

1. **Measurement PR, before any build.** A recipe, not a script: a script would itself need the role-gate row, settings
   entry and anchor check that PR a adds; the recipe adds no script, its only code is the AC-1 doc test. The main session
   writes it in `docs/operations/github-rest-meting.md` and runs it locally and in a cloud session, one `gh api` call per
   step, body files written under the sandbox's `$TMPDIR` and passed with `--input`: push branch `measure/rest-<runtime>`
   with one scratch file; POST `pulls` (title `scratch: REST measurement, do not merge`); wait for the bot's review on that
   PR (none within 15 minutes: the owner click of the owner-actions table; still none: incomplete, which counts as stop);
   POST a reply on that scratch PR's bot thread only; push a change to the commented line and GET `pulls/{n}/comments`. The
   agent compares by construction, without the owner: a bot comment on the line it changed must come back with `line` and
   `position` null, one on an unchanged line with `line` set, a file-level one with `subject_type` `file`. Read `TMPDIR` as
   an excluded command with `gh api "repos/{owner}/{repo}" --jq 'env.TMPDIR'` against `echo $TMPDIR`; POST `issues` (one
   scratch lesson), POST its comment `duplicaat van #<m>` with `m` an open lesson, PATCH it closed as duplicate and read the
   `leerpunt-check` run with `gh api "repos/{owner}/{repo}/actions/runs?event=issues" --jq '.workflow_runs[0].conclusion'`; PATCH the scratch PR closed and delete its branch. All pass: PR a follows; any refused or off: stop, ADR
   0120 returns to the owner. `pr:merge` (`PUT …/pulls/{n}/merge`, `pr-merge.mjs:297`–`:310`) is not measured, because a test merge would
   land on `main`: the first real cloud `pr:merge` is that measurement; if refused, landing from the cloud stays with the
   owner, recorded in `docs/operations/token-baseline.md` and `docs/ENVIRONMENT.md`; nothing else depends on it.
2. **Build PRs in order**, each with stubs of its new modules (final signatures) before its tests, the risk ACs written
   first by the tester and red against `main`; script tests use a stubbed `gh` on `PATH`, no network; AC-3 and AC-5 use real
   worktrees with forged git data. PR a is opened with today's route; b and c with `pr:create` via the branch fallback.

   | PR | ACs | Owner action (owner-actions table) |
   |---|---|---|
   | Measurement | AC-1 | land it; on `stop`: decide on ADR 0120 |
   | a | AC-2 to AC-15 | land it and, the same moment, the ruleset click; otherwise GitHub refuses every `pr:merge` |
   | b | AC-16 to AC-21 | land it |
   | c | spec issue-leerpunt | land it; then baseline run 4 |

3. After c: baseline run 4 with `pnpm meting:tokens` against run 3 (`docs/operations/token-baseline.md`), GitHub calls and
   their result bytes apart (AC-19); run 3 is recounted if its transcripts still exist.

## Open questions

- **OV-1 ✅ decided** — No GraphQL: `pr:reply` answers via REST, `pr:merge` guards the threads (answered or outdated), the
  ruleset drops conversation resolution; the residual risks are accepted.
- **OV-2 to OV-10 ✅ decided** — Normal PR; cloud REST measured first; no label setting; no new refusals (bounded by OV-13);
  later scripts only a spec; `pr:log` main session; no word check; porcelain reads go.
- **OV-11 ✅ decided** — The output budget of the existing scripts goes to plan item B6.
- **OV-12 ✅ decided** — `pr:resolve` is renamed to `pr:reply`; the old name keeps no release.
- **OV-13 ✅ decided** — The replaced-forms table is refused for every role, naming the replacement (ADR 0120 point 8).
- **OV-14 ✅ decided** — One REST route; a measurement PR first, then build PRs a, b, c; `issue:leerpunt` in its own spec.
- **OV-15 ✅ decided** — Without a separate session root, `pr:create` falls back to `mcp__github__create_pull_request`,
  the one MCP exception.
- **OV-16 ✅ decided** — Owner principles: stable first, no terminal work for the owner (only the clicks of the
  owner-actions table), one toolbox card `docs/operations/recepten.md`.
