---
status: approved
namespace: github-route
---

# One GitHub route

Decision: [ADR 0120](../adr/0120-one-github-route.md). This spec covers the measurement PR and build PRs a and b; build PR c
is spec [issue-leerpunt](issue-leerpunt.md). Revised 2026-12-22 (cloud measurement, tickets 15 and 16): build PR a lands in two
parts, a1 (`pr:create` and the anchor check) and a2 (`pr:reply` and the thread rule); see the Test plan. Revised 2026-12-27 (#1785):
the cloud fallback of `pr:create` names a second form for a session without the MCP tool (AC-26 to AC-29, OV-19). Risk work: the tester writes the tests of the ACs marked **risk** first; the
owner lands every PR.

## Goal

Every recurring GitHub action runs as one kit script in a fixed form on `gh api` REST that prints one line, the same locally
and in the cloud, also from a worktree.

## Roles and who sees what

`pr:create`, `pr:reply` (formerly `pr:resolve`), `pr:log`, `pr:snapshot`, `pr:merge`: main session; `pr:verify`
unchanged. Ad hoc reads: the main session reads freely through `gh api` REST on its own repository (free reads, Reuse
and UX); subagents keep their read lists, the reviewer rolhek-lezen/AC-21. Writes only through the kit scripts or a write row of
the card; a PR is opened only by `pr:create`, with its fallback as the one exception (Reuse and UX), main session. Replaced
forms: refused for every role. GitHub MCP: only `create_pull_request`, main session, in the fallback of Reuse and UX.

## Data changes (with grants)

n/a — no database; the scripts write only to GitHub.

## Routes and error codes

n/a — no API route or permission; exit codes are under Reuse and UX and Edge cases.

## Integration

n/a as app integration (kit tooling, no `koppelingen` entry). Every call: `gh api` with fixed arguments and `--jq` (`pr:merge`
reads whole answers through its own `gh`), 30 s timeout, no retry, `{repo}` = `authority.repository`. Query parameters as `-X GET -f key=value`; path segments
percent-encoded; bodies as JSON on `--input -`. A 404 in the last column is a refusal (exit 1, Edge cases); every other 4xx,
5xx or timeout is exit 2.

| Method | Path template | Used by | Schema | 404 |
|---|---|---|---|---|
| GET | `repos/{repo}/git/ref/heads/{branch}` | pr:create | `.object.sha` | push first |
| GET | `repos/{repo}/pulls` (`head`, `state=open`) | pr:create | `[.[].number]` | — |
| POST | `repos/{repo}/pulls` (`title`, `body`, `head`, `base: main`, with `--draft` also `draft: true`) | pr:create; the second form of its cloud fallback (`.html_url`; errors: Edge cases) | `{number, html_url}` | — |
| GET | `repos/{repo}/pulls/comments/{id}` | pr:reply | `{in_reply_to_id, pull_request_url, user.type}` | not a bot thread |
| GET | `repos/{repo}/pulls/{n}` | pr:reply | `{state, base.ref}` | not an open PR |
| POST | `repos/{repo}/pulls/{n}/comments/{id}/replies` | pr:reply | `.html_url` | — |
| GET | `repos/{repo}/pulls/{n}/comments` (`per_page=100`, ≤ 10 pages) | pr:merge | `{id, in_reply_to_id, user.type, user.id, subject_type, line, created_at, html_url}` | — |

## Copy the shape of

n/a — no app code, so no path from `docs/golden-path.md` applies; new scripts take the shape of `pr-log` and `pr-snapshot`.

## Reuse and UX

- Components: n/a — command line. Reuse `KIT_SCRIPTS`, `decideKitScript`, `worktreeRoots`, `anchorStale`; one new helper
  `scripts/kit/github-rest.mjs` for calls, file rules and the error line. The helper and every new script import only
  `node:` modules and files under `scripts/` and `rails/` (`node_modules` is outside the anchor check).
- Forms (`<file>`: a path without spaces or shell characters; `<nr>`, `<id>`: `[1-9]\d{0,19}`; `<branch>`: passes
  `git check-ref-format --branch`, not `main`): `pnpm pr:create <title-file> <body-file> [<branch>] [--draft]` (head: `<branch>`,
  else the checked-out branch; base `main`; `--draft`, only as the last word, opens a draft) · `pnpm pr:reply <nr> <id> <body-file>` (answers the thread of root comment `<id>`).
- Thread rule of `pr:merge` (ADR 0120 point 3): comments are grouped by root (`in_reply_to_id`); a thread passes when its root
  has `user.type` `Bot` and either a later comment, after the last bot comment, comes from a `user.id` in `leerpunt.accounts`
  of `.claude/gates.json` (answered), or the root has `subject_type` `line` with `line` null (outdated; `position` is
  not read: the measurement found it 1 on an outdated comment, `docs/operations/github-rest-metrics.md`). Any other account is
  no answer; a file-level comment is never outdated (it reports `line` 1). The read is the last one before the merge call. Its
  reason line: `review threads open: <k>, first <url> (root <id>): answer with pnpm pr:reply <nr> <id> <body-file>`; when the read
  fails or reaches the page limit: `the review threads cannot be read: the owner lands it`.
- Session root: `CLAUDE_PROJECT_DIR`; when it is not set, the role gate refuses every kit script. The role gate takes its
  root from the current directory (`rails/hooks/lib/root.mjs`), so inside a worktree that is the worktree itself; the
  worktree list is therefore read from the session root, never from the worktree that asks.
- Trusted tree: the merge-base of the anchor with `HEAD`, reached from the anchor only through commits whose content matches
  their hash; its trees are read with the same check (as `rails/hooks/lib/objects.mjs`, batched: the hook has 10 s). A
  merge-base that is not reached that way: the anchor-check reason.
- Anchor check (root and worktree alike): the root must be the session root or a registered worktree of its
  repository, proven through the common directory instead of `git worktree list`. In the main worktree `<root>/.git` is a real directory and is the gitdir. In a linked worktree the gitdir is
  the one directory under `<common dir>/worktrees/` whose `gitdir` file names `<worktree>/.git`, and that `.git` file must
  name it back. Every git call runs as `git --git-dir=<admin>
  --work-tree=<worktree> -c core.fsmonitor=false -c core.commitGraph=false -c core.hooksPath=/dev/null` with env
  `GIT_NO_REPLACE_OBJECTS=1` and `GIT_GRAFT_FILE=/dev/null` (as `rails/hooks/lib/objects.mjs:9`), plus `--no-textconv
  --no-ext-diff` where they apply. Every file under `scripts/`, `rails/` and every host file must exist in the merge-base tree
  with an equal blob hash, computed in the hook without filters; no extra file or link. To the host files
  (`runner-authority.mjs:7`, shared with `scripts/runner.sh`) the kit check adds what pnpm loads by itself (`.pnpmfile.mjs`,
  `.pnp.cjs`; measured 2026-12-22: `pnpm run` runs an untracked `.pnp.cjs`) and every mise path: `mise*.toml`,
  `.mise*.toml`, `.tool-versions`, `.config/mise*.toml`, and `*.toml` and `conf.d/` under `mise/`, `.mise/` and `.config/mise/`. For a worktree inside
  the session root these mise paths are also checked in every directory between them, the session root included (mise reads
  parent directories). For a worktree outside it no mise path may exist in the directories up to the first one that
  is also above the session root.
  No program the scripts start (`gh`, `git`, `node`) in `node_modules/.bin`.
- Branch fallback (ADR 0120 point 4), when a checked file differs in the committed branch (`HEAD` against the merge-base),
  in the session root and in a worktree alike; a difference on disk, also next to a committed one, gets the anchor-check
  reason. The hint that the anchor is behind (`anchorStale`) goes first. `<file>` is the
  first differing path in sorted order; the check is never relaxed. Messages, verbatim, each
  ending with `All GitHub forms: docs/operations/recipes.md.` (as every refusal of this route):
  - No root-copy message exists: an excluded command sees `TMPDIR=/tmp`, not the sandbox's directory, so a copy from another
    root cannot take its files from there (measurement, `docs/operations/github-rest-metrics.md`). Each script has a fixed
    REST, MCP, UI or terminal step (the local `pr:create` step is the one terminal command of the owner, by owner decision):
    - `pr:create`, in the cloud (`CLAUDE_CODE_REMOTE=true`): `pr:create is refused here: <file> differs from the anchor and
      no unchanged copy can run. Open the PR with mcp__github__create_pull_request (owner <owner>, repo <repo>, head
      <branch>, base main), title and body the content of <title-file> and <body-file>; the owner confirms the permission
      prompt. Only when that tool is not in this session, also not after a tool search, run as a command of its own: gh api -X POST
      "repos/<owner>/<repo>/pulls" -f head=<branch> -f base=main -F title=@<title-file> -F body=@<body-file> --jq .html_url; it
      prints the PR URL. Whether the owner gets a prompt depends on the permission mode of the session. This command skips the file rules and the push check: push first. Write the title file without a closing newline, because GitHub keeps it. A declined prompt is a stop.` With `--draft` the message
      has `base main, draft true` instead of `base main`, and the command ` -F draft=true` before ` --jq`. The second form gets
      no rule of its own in the role gate: no allow, no question and no new refusal (R-ROLE-10). A prompt is no control here:
      `pnpm pr:create` opens a PR without one too, and the owner decides at the merge. A prompt the owner declines, for either form, is
      a stop, never a reason to try the other. The role gate does not refuse the MCP tool, under any GitHub MCP server name (as `rails/hooks/lib/role-gate.mjs:3361`
      for `push_files`), for the main session in the cloud with `owner`/`repo` from `authority.repository`, `base` `main`,
      `head` the checked-out branch, `draft` true or left out; the permission prompt of that tool stays.
    - `pr:create`, locally (no GitHub MCP server is configured): `pr:create is refused here: <file> differs from the anchor and
      no unchanged copy can run. The owner runs in <worktree>, in a terminal: gh pr create --repo <owner>/<repo>
      --head <branch> --base main --title "$(cat '<title-file>')" --body-file '<body-file>'; it prints the PR URL. The owner command
      skips the file rules.` With `--draft` the command has ` --draft` after `'<body-file>'`.
    - `pr:log`: `… Read the failed job as on the card: job ids from check-runs, then its log (a long log is in the file the Bash
      tool names; no redirect), read around ##[error].`
    - `pr:merge`, `pr:reply`: `… The owner lands this PR on GitHub.`
    - `pr:snapshot`: `… Put the schema change in a PR of its own, without this change (one topic per PR).`
    - `issue:lesson`: spec issue-leerpunt (lesson text in the PR body, filed after landing).
- Owner principles (ADR 0120): stable first (one named fallback where a measurement shows a form cannot work everywhere; that
  of `pr:create` in the cloud has a second form, for a session without the MCP tool); no
  terminal work for the owner, except the local fallback of `pr:create` (owner decision, 2026-12-18); one toolbox. Every other owner action of this route is a click:

  | When | Where | What the owner clicks |
  |---|---|---|
  | Every PR of this spec, and a PR whose thread or path check `pr:merge` refuses | the PR on GitHub | Merge pull request |
  | The moment build PR a2 lands | GitHub, Settings → Rules → Rulesets → the `main` ruleset | clear "Require conversation resolution before merging", Save |
  | Measurement: no bot review on the scratch PR within 15 minutes | the scratch PR, Reviewers | request the repository's review bot |
  | Cloud fallback of `pr:create`: the MCP tool, or the second form when the permission mode of the session asks | the permission prompt in the Claude Code session | Allow |
  | Cloud fallback of `pr:create` without the MCP tool, and the second form is refused for a name (Edge cases) | the branch on GitHub | Create pull request |
  | The measurement concludes `stop` | the measurement PR | read the conclusion; the decision follows in chat |

- Toolbox card: `docs/operations/recipes.md` is the single card with every GitHub action an agent needs (open a PR, read
  CI and failed logs, read threads and their root ids, reply, land, the branch fallback; lessons from spec issue-leerpunt),
  each row with the exact form, what it prints and the roles that may run it. The session-start line and every refusal
  point to it; agents and skills name the card instead of repeating forms. Failed logs: job ids from
  `gh api "repos/{owner}/{repo}/commits/<sha>/check-runs" --jq '[.check_runs[] | select(.conclusion=="failure") | {id, name}]'`
  (an Actions check-run id is its job id); `gh api "repos/{owner}/{repo}/actions/jobs/<id>/logs"`, and only when `gh` refuses
  that log for its terminal escape sequences the same call with `--allow-escape-sequences` (owner decision, 2026-12-22: `gh`
  2.89 in the cloud does not know the flag and prints the log without it, a newer local `gh` asks for it; `jobLog` in
  `scripts/kit/github-evidence.mjs` works the same way). A long log is saved by the Bash tool itself, which names the file; read
  that only around `##[error]`. No redirect to a file: the role gate refuses it (`gh api` runs only as a command of its own), and `gh api` has no output option.
- Unknown-task row on the card, verbatim: `Task not on this card: find the REST endpoint and read with gh api "<endpoint>"
  --jq <fields>. A write that is not on this card: stop and report; never improvise a write. A form you needed that worked:
  add it as a row (exact form, output, roles) in the PR you are working on when it fits the topic, otherwise write a signal
  line (name: missing recipe) under ## Retro.` (Until ticket 69: file a lesson; a one-off stays in its PR now, ADR 0127.) The card grows from use; `docs:recept-rolhek` checks every card form against the role gate, so a
  wrong row fails.
- Free reads (main session, ADR 0120 point 2): the role gate allows, without a prompt, a `gh api` call that the existing
  parser judges a read (`apiMutates` false, `rolhek.mjs:2979`: method GET, no `-f`, `-F`, `--field`, `--raw-field`,
  `--input`), whose only options are `--paginate`, `--allow-escape-sequences`, `--jq` and `-q` with a filter under the rolhek-lezen/AC-21 filter rules
  (no `env`, `$ENV`, `input`, …), and whose endpoint is `repos/{owner}/{repo}`, `repos/<authority.repository>` or
  `repos/<template.repository>`, alone or followed by `/…`, or `search/issues?q=repo:<one of these>+…` (the rest under the search
  rule of rolhek-lezen/AC-21), with no host, `..` or `%`. No allow for a path under `secret-scanning` (its response can hold the
  secret itself), for a gh placeholder other than `{owner}` and `{repo}` (`{branch}`, the old `:owner`, `:repo` and `:branch`), or when `GH_REPO` or `GH_HOST` is set in the session (security review, 2026-12-23). Anything else gets
  the existing default. Settings: `gh api *` stays in `excludedCommands` (outside the sandbox), the allow rule
  `Bash(gh api repos/BramLambertJansen/template/pulls*)` (`.claude/settings.json:165`, it also matches writes) goes, no
  `gh api` allow rule is added, and the denies on `merge`, `statuses`, `check-runs` writes and `pulls/*/reviews` stay.
- Replaced forms (ADR 0120 point 8): the role gate refuses each form for every role, the main session included; the message
  holds the replacement's card row verbatim (the full form with `--jq` is on the card). PR: the build PR that adds it.
  A built-in alias (`gh pr new`, `gh pr ls`, `gh run ls`) counts as its form. A GitHub MCP tool without a row gets the unknown-task
  row; the file-writing tools keep their own refusal (spec cloud-netwerkvorm).

  | Replaced form | Replacement (card row) | PR |
  |---|---|---|
  | `pnpm pr:resolve …`, GraphQL `resolveReviewThread` | `pnpm pr:reply <nr> <id> <body-file>`; root-id read on `pulls/<n>/comments` | a |
  | `gh pr view <n>` | read on `pulls/<n>` incl. `merged_at`, `merge_commit_sha` | b |
  | `gh pr view <n> --comments` | read on `issues/<n>/comments` | b |
  | `gh pr diff` | `git diff origin/main...HEAD` | b |
  | `gh pr checks`, `gh run view`, `gh run list`, `gh run watch` | main session `pnpm pr:verify <nr>` (`--watch`); reviewer read on `commits/<sha>/check-runs` | b |
  | `gh run view --log-failed` | main session `pnpm pr:log <nr>`; reviewer the failed-log read | b |
  | `gh pr list`, `gh pr status` | read on `pulls` | b |
  | `gh pr create`, `create_pull_request` outside the fallback | `pnpm pr:create <title-file> <body-file>` | b |
  | `gh repo view` | read on `repos/{owner}/{repo}` | b |
  | `gh issue …`, GitHub MCP issue tools | spec issue-leerpunt | c |

- File rules (helper, before any call): the path is listed by the hardened `git ls-files --cached --others
  --exclude-standard` (a file of the worktree) or lies directly in `.pr-text/` (next point); name not `.env*` or `*secret*`; no link in the path; opened once with `O_NOFOLLOW`, `fstat`: regular file,
  `nlink` 1, read from that descriptor. Title: one trailing newline stripped, one non-empty line ≤ 256 characters, no control
  characters. Body: UTF-8, ≤ 65,536 bytes. No word check. A path under `TMPDIR` is never accepted: the measurement showed that an excluded command sees
  `TMPDIR=/tmp`, not the sandbox's directory (`docs/operations/github-rest-metrics.md`). One exception: when `TMPDIR` holds the
  whole worktree, the other rules alone decide. A call with too few or too many arguments: `pr:create: usage: pnpm pr:create
  <title-file> <body-file> [<branch>] [--draft]`, exit 1.
- Place of the text files: `.pr-text/` in the worktree root, ignored by `.gitignore`. A file directly in it is accepted although it is
  ignored; every other file rule holds for it, and an ignored file anywhere else stays refused. Reason (run of 2026-12-23, #1668): `pr:create`
  demanded a file that `git status` shows, and `pr:verify` refuses exactly such a file, so every PR cost a copy, a retry and a
  removal. In `.pr-text/` the files are out of `git status`, so also out of a commit. An untracked file that is not ignored
  keeps working. The refusal of every path that is neither names the place: `not a file of the worktree; put it in .pr-text/`.
- Output, verbatim, one line ≤ 512 bytes. Success on stdout, exit 0: `PR #<n> <url>` · `reply on #<n> <url>`. Refusal on
  stderr, exit 1: the line from Edge cases. GitHub error on stderr, exit 2: `<script>: GitHub <status> on <METHOD> <path
  template>`. Unexpected error, exit 2: `<script>: failed (<error name>)`.
- Focus order and keyboard: n/a — no UI.

## Acceptance criteria

Measurement PR:

- **github-route/AC-1** — Given `docs/operations/github-rest-metrics.md` after the measurement, then it holds its recipe (one
  `gh api` call per step, bodies from files under the sandbox's `$TMPDIR` via `--input`, all on a scratch PR and a scratch
  lesson, never a real PR) and, for local and cloud, a row with HTTP status and pass or fail for: POST `pulls`; three POST
  `pulls/{n}/comments` by the agent (a line it then changes, an unchanged line, `subject_type: "file"`); after the push,
  GET `pulls/{n}/comments` with `line` null (`position` is recorded, not judged) only on the changed line and `subject_type` `file` on the third; POST
  a reply on its own comment with its `user.id` in `leerpunt.accounts`; `user.type` `Bot` on a bot review comment of the
  scratch PR, or of an earlier PR when the bot, asked, posts none there; `TMPDIR` from `gh api … --jq 'env.TMPDIR'` against `echo $TMPDIR` (recorded, a difference is a finding, not a failure) and a
  file there read through `--input`; `actions/jobs/<id>/logs` following its redirect, with `--allow-escape-sequences` only when `gh` asks for it; POST `issues`, its POST comment and PATCH closed as duplicate with the
  `leerpunt-check` run conclusion; PATCH `pulls/{n}` closed; and one conclusion line `build follows` or `stop`. Test:
  `test/docs/github-rest-metrics.test.ts`

Build PR a:

- **github-route/AC-2** (risk) — Given the main session in the session root or the root of a worktree from the root's
  `git worktree list` that passes the anchor check, when it runs the exact form of `pr:create`, `pr:log`, `pr:snapshot`, or
  with mode `niet-kritiek` `pr:merge` or `pr:reply`, then the role gate allows it. Test:
  `test/hooks/role-gate-github-route.test.ts`
- **github-route/AC-3** (risk) — Given the same command from a subdirectory, an unregistered directory, a link to a worktree,
  a `.git` file or admin `gitdir` that does not point back, an index reporting clean while a file under `scripts/` differs, an
  extra or untracked file under `scripts/` or `rails/`, no `CLAUDE_PROJECT_DIR`, a forged ancestor commit object that
  names another parent, a changed or added mise path, `node_modules/.bin/gh`, a replace ref on
  the merge-base, a forged commit-graph or an `info/grafts` file, then the role gate refuses with the anchor-check reason,
  and a `core.fsmonitor` in the worktree config does not run. A replace ref,
  commit-graph or graft that would hide a committed difference may get the fallback message of AC-5 instead. Test: `test/hooks/role-gate-github-route.test.ts`
- **github-route/AC-4** (risk) — Given another form that starts `pr:create` or `pr:reply` (an argument extra or missing,
  `--draft` twice or not as the last word, another option, a title as argument, a pipe or chain, `node scripts/kit/pr-create.mjs`, `env pnpm …`), then the main session gets the form
  message and every subagent the subagent message; given a form of the replaced-forms table marked a, then every role is
  refused with that row's card rows verbatim. Test: `test/hooks/role-gate-github-route.test.ts`
- **github-route/AC-5** (risk) — Given a worktree whose committed branch changes a file under `scripts/kit/`, under `rails/`
  or a host file, then the role gate refuses a kit script there with the branch-fallback message, verbatim
  with values filled in: the message of that script in the branch-fallback list (for `pr:create`: the cloud or the local message by
  `CLAUDE_CODE_REMOTE`; no root-copy message exists); the cloud message holds both forms, the MCP tool first; no message but the local `pr:create` one asks the owner for terminal work; every refusal ends with the card line. Test:
  `test/hooks/role-gate-github-route.test.ts`
- **github-route/AC-6** — Given valid files and a branch other than `main` (checked out, or `<branch>`) whose remote ref
  equals its local ref and has no open PR, when `pr:create` runs without `--draft`, then it posts one non-draft PR with that head and base
  `main` and prints only `PR #<n> <url>`. Test: `test/scripts/pr-create.test.ts`
- **github-route/AC-7** — Given branch `main`, a detached HEAD without `<branch>`, an invalid `<branch>`, a 404 or another SHA
  on the remote ref, or an open PR from the branch, then `pr:create` makes no write call, prints the Edge-case line and exits
  1; the same when `.claude/gates.json` in the anchor names another repository as its own (only the template has that key). Test:
  `test/scripts/pr-create.test.ts`
- **github-route/AC-8** — Given a file argument that is or passes through a link, has `nlink` 2, lies under `.git/`, is
  ignored and not directly in `.pr-text/`, is named `.env*` or `*secret*`, lies under `/tmp` or any `TMPDIR`, or elsewhere outside the files of the worktree,
  is reached through a directory swapped for a link after the check, or is a title with a second line, a control character or over 256 characters, or a body over 65,536 bytes, then no call is
  made and the file-rule line is printed; a title with one trailing newline is accepted. Test:
  `test/scripts/github-rest.test.ts`
- **github-route/AC-9** — Given a 4xx, a 5xx or a timeout on any call, except the 404 refusals of AC-7 and AC-10 (last column
  of Integration), then the script stops, prints only `<script>: GitHub <status> on <METHOD> <path template>` and exits 2.
  Test: `test/scripts/github-rest.test.ts`
- **github-route/AC-10** (risk) — Given `pr:reply <nr> <id> <body-file>` with an open PR on base `main` and a root review
  comment of that PR by a `Bot`, also with `CLAUDE_CODE_REMOTE=true`, then it makes one POST to `…/comments/<id>/replies`
  and prints only `reply on #<nr> <url>`; given a reply comment, another PR's comment, a non-bot root, a 404 or a closed PR,
  then no write and the Edge-case line, exit 1; it never calls `graphql`. Test: `test/scripts/pr-reply.test.ts`
- **github-route/AC-11** (risk) — Given a PR that passes every other check of `pr:merge`, then it calls the merge when every
  thread passes the thread rule: a bot thread answered but not outdated passes, one outdated (`subject_type` `line`) but not
  answered passes. Given a bot thread neither answered nor outdated, a file-level bot thread without answer, a thread with a
  non-bot root, a later comment only from a `Bot` or from an account outside `leerpunt.accounts`, 1,000 comments or more
  (the page limit) or an unreadable page, then no merge call and the matching reason line of Reuse and UX (with the first root id where
  the threads were read). Test:
  `test/scripts/pr-merge-conversations.test.ts`
- **github-route/AC-12** — Given `pr:create` or `pr:reply`, then every outcome writes exactly one line of at most 512 bytes
  in a shape from Reuse and UX, and no output holds a response body, JSON or stack trace, also when the stubbed `gh` returns
  a body with an error message. Test: `test/scripts/github-rest.test.ts`
- **github-route/AC-13** — Given `scripts/kit/github-rest.mjs`, `pr-create.mjs` and `pr-reply.mjs`, then every import is a
  `node:` module or a relative path under `scripts/` or `rails/`. Test: `test/scripts/github-rest.test.ts`
- **github-route/AC-14** (risk) — Given `.claude/settings.json`, then `excludedCommands`
  holds `pnpm pr:create *` and `pnpm pr:reply *`, neither is in `allow` or `ask`, and no list names `pnpm pr:resolve`;
  `package.json` has `pr:reply` and no `pr:resolve`; `scripts/github-ruleset.sh` and `scripts/kit/ruleset-check.mjs`
  set `required_review_thread_resolution` false; `starter/github/ruleset.json` keeps it true until the starter's own merge
  script checks the threads (owner decision, 2026-12-22); no file of the AC-20 set names
  `pr:resolve` or `pr-resolve`. `starter/.claude/settings.json` names neither script: the starter has no anchor check and
  no such script, so an exclusion there would run an unchecked command outside the sandbox. Test: `test/rails/claude-sandbox-workflow.test.ts`,
  `test/scripts/ruleset-check.test.ts`, `test/docs/github-route-docs.test.ts` (new)
- **github-route/AC-15** — Given `docs/operations/recipes.md` parsed as a table, then it holds one row each for
  `pr:create` (with and without `<branch>`, and `--draft`), `pr:reply`, `pr:merge`, the root-id read, the failed-log read, the replaced-forms rows marked a
  and the branch-fallback cases (for `pr:create` in the cloud both forms, the second only without the MCP tool), each with the exact form as in this spec, what it prints and the roles that may run it; the
  session-start line names the card. Test: `test/docs/github-route-docs.test.ts`

Build PR b:

- **github-route/AC-16** (risk) — Given a form of the replaced-forms table marked b, or a GitHub MCP tool other than
  `create_pull_request` in the fallback of AC-17 (issue tools: spec issue-leerpunt), from the main session, a subagent or
  the reviewer, also with `CLAUDE_CODE_REMOTE=true`, then it is refused with that row's card rows verbatim, while
  `gh alias list`, `gh version`, a reading `gh api` REST call and the reader forms of rolhek-lezen/AC-18 pass; `allow` in
  `.claude/settings.json` has no `gh pr` or `gh run` rule. `starter/.claude/settings.json` keeps its rules: the starter has none of the
  replacing scripts and no such refusal (2026-12-23, as AC-14). Test: `test/hooks/role-gate-github-route-replaced.test.ts`,
  `test/rails/claude-sandbox-workflow.test.ts`
- **github-route/AC-17** (risk) — Given `create_pull_request` under any GitHub MCP server name from the main session in the
  cloud (`CLAUDE_CODE_REMOTE=true`) in the branch-fallback state of AC-5 (a checked file differs) with `owner`/`repo` from `authority.repository`, `base` `main`, `head` the checked-out branch and
  `draft` true, false or left out, then the role gate does not refuse it and the permission prompt stays; given a subagent, a passing anchor
  check, a local session, or another value, then it is refused with the `pnpm pr:create` card row.
  Test: `test/hooks/role-gate-github-route-mcp.test.ts`
- **github-route/AC-18** (risk) — Given the reviewer, then `gh api "repos/{owner}/{repo}/commits/<sha>/check-runs"` with
  `--paginate` and `--jq` passes under the rolhek-lezen/AC-21 rules, and a write form on `check-runs` stays refused. Test:
  `test/hooks/role-gate-github-route-check-runs.test.ts`
- **github-route/AC-19** — Given a session transcript, then `pnpm metrics:tokens` reports per run the number of GitHub calls
  (Bash commands starting with `gh` or `pnpm pr:`/`pnpm issue:`, and MCP tools of a GitHub server) and the bytes of their
  results, the number of role-gate refusals of a GitHub form and of repeated GitHub attempts (the same command again after a
  failure), apart from the totals, and prints `GitHub safety net: <k> refusals or retries (threshold 3)` when `k` > 3. For
  git forms (Bash commands starting with `git`) it counts only role-gate refusals and repeated attempts, apart from the
  GitHub counts, lists per run each refused or repeated form with the run date (the earliest transcript timestamp of the
  run), and prints `Git forms: <k> refusals or retries (threshold 3)` when `k` > 3; the line changes nothing by itself, the
  follow-up is OV-18. From run 4 on, like the GitHub count; the list is copied into the run's record in
  `docs/operations/token-baseline.md`. Test: `test/rails/metrics-tokens-github.test.ts`
- **github-route/AC-20** — Given `AGENTS.md`, `CLAUDE.md`, `.claude/agents/*.md`, `.claude/skills/*/SKILL.md`,
  `.claude/rules/*.md`, `docs/ENVIRONMENT.md`, `docs/operations/*.md`, `scripts/kit/*.mjs` and `rails/hooks/lib/*.mjs`
  except `rolhek.mjs`, then no line matches `mcp__github__` (outside issue tools and the fallback of AC-17),
  `gh pr (create|ready|view|diff|checks|list|status)`, `gh run (view|list|watch)`, `gh repo view`, `api graphql` or a `gh`
  argument list starting with `'pr'` or `'run'`, except the test's allowlist of lines that name a form as refused or not a
  route, and the lines that give the owner's local `pr:create` fallback command of Reuse and UX (the card row, skill `opleveren`) (today `.claude/skills/opleveren/SKILL.md:33` (withdrawn), `docs/ENVIRONMENT.md:276`, `docs/operations/agent-walkthrough.md:446`,
  `:652`, `rails/hooks/lib/role-gate-readers.mjs:13`, `scripts/kit/metrics-trend.mjs:89`); the cloud start line names
  `pnpm pr:create`; skill `opleveren` names the branch fallback of AC-5. Test: `test/docs/github-route-replaced-docs.test.ts`
- **github-route/AC-21** — Given `docs/operations/recipes.md` parsed as a table, then every replaced-forms row marked b
  has its card rows with the exact form, what it prints and its roles; the card holds the unknown-task row verbatim; skill
  `opleveren` names adding a needed form to the card or filing a missing-recipe lesson; and `.claude/agents/*.md` and
  `.claude/skills/*/SKILL.md` hold no `gh api "repos/` form and name the card where they use the `gh` command. Test:
  `test/docs/github-route-replaced-docs.test.ts`
- **github-route/AC-22** (risk) — Given the main session, then a `gh api` read under the free-reads rule (also with
  `--paginate`, `--allow-escape-sequences`, `--jq`, a `search/issues` query and `CLAUDE_CODE_REMOTE=true`) gets an allow from the role gate; given the
  same call with `-X POST`, `--method PATCH`, `-f`, `-F`, `--field`, `--raw-field`, `--input`, `-H`, `--hostname`, a filter
  with `env` or `$ENV` (also glued to a keyword), a `secret-scanning` path, a placeholder such as `:branch`, `GH_REPO` or `GH_HOST` in the session, another repository, an absolute URL, `..` or `%`, then it gets no allow (refused where a rule
  refuses it, otherwise the existing default); a subagent gets no new release; `allow` in both settings files holds no
  `gh api` rule and `excludedCommands` still holds `gh api *`. Test: `test/hooks/role-gate-github-route-reads.test.ts`,
  `test/rails/claude-sandbox-workflow.test.ts`

Drafts and text files (2026-12-23, after the measured run #1668; one PR of its own, tester first):

- **github-route/AC-23** (risk) — Given the case of AC-6 with `--draft` as the last word, with and without `<branch>`, then
  `pr:create` posts the same PR with `draft: true` and prints the same line; the role gate releases both forms to the main session as in
  AC-2, and in the branch fallback of AC-5 `<branch>` is never `--draft` and the message is the one for `--draft` (Reuse and UX), in the cloud with draft in both forms. Test:
  `test/scripts/pr-create-draft.test.ts`, `test/hooks/role-gate-github-route-draft.test.ts`
- **github-route/AC-24** (risk) — Given title and body files directly in an ignored `.pr-text/`, then `pr:create` and `pr:reply`
  accept them; given a file there that is a link, has `nlink` 2, is named `.env*` or `*secret*`, a file in a subdirectory of
  `.pr-text/`, a `.pr-text` that is itself a link, or an ignored file elsewhere, then no call is made and the file-rule line is printed; `.gitignore` of this
  repository ignores `.pr-text/`, so `verifyWorktree` of `pr:verify` passes with the files in place. Test:
  `test/scripts/pr-text-files.test.ts`

A job log is read from the file the Bash tool saves (2026-12-25, found by ticket 72; one PR of its own, tester first):

- **github-route/AC-25** (risk) — Given the `excludedCommands` of the real `.claude/settings.json`, when the main session runs the job-log call as the card row "Log of a job"
  has it, then the role gate does not refuse it; the same call with a redirect to a file under `$TMPDIR` is refused with the network-form reason. The card row and the `pr:log`
  message of the branch-fallback list name the file the Bash tool saves, and neither `$TMPDIR` nor a redirect as the way to save the log. Test: `test/hooks/job-log-advice.test.ts`

A cloud session without the MCP tool (2026-12-27, #1785; one PR of its own, tester first):

- **github-route/AC-26** (risk) — Given the second form, taken by the test from the cloud message of AC-5 and of AC-23 itself (with and
  without `<branch>` and `--draft`), with names outside AC-28, and the `excludedCommands` of the real `.claude/settings.json`, when the main session runs it,
  then the role gate gives no refusal, no question and no allow; when a developer, tester, architect, reviewer or unknown subagent
  runs it, then it is refused. Test: `test/hooks/role-gate-github-route-second-form.test.ts`
- **github-route/AC-27** (risk) — Given the cloud fallback without a repository from the anchor, or with a checked-out branch that is no plain
  word (detached `HEAD`, a name with a shell character), then `pr:create` is refused with the anchor-check reason and the card line, and the
  message names neither form of AC-5; a name with a shell character as `<branch>` argument gets the form message of AC-4 instead. Test: `test/hooks/role-gate-github-route-second-form.test.ts`
- **github-route/AC-28** (risk) — Given the second form with a branch whose last word is `merge` (`claude/merge`), or with a branch
  that names a kit script (`fix/pr-log`), when the main session runs it, then the role gate refuses it with the reason it already has
  for that word, as the exception to AC-26. Test: `test/hooks/role-gate-github-route-second-form.test.ts`
- **github-route/AC-29** — Given the paragraph "In a cloud session" of `docs/operations/agent-walkthrough.md` and the row "Open PR" of
  `docs/ENVIRONMENT.md`, then each names `mcp__github__create_pull_request` first and then the second form
  (`gh api -X POST "repos/{owner}/{repo}/pulls"`, the rest on the card), the second only when the session has no such tool. Test:
  `test/docs/github-route-docs.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A file breaks a file rule | `<script>: <file> is not allowed (<rule>)` | exit 1 |
| A file that is not listed and not directly in `.pr-text/` (ignored, under `.git/`, in a subdirectory of `.pr-text/`) | the line above with the rule `not a file of the worktree; put it in .pr-text/` | exit 1 |
| Branch `main`, detached without `<branch>`, invalid `<branch>` | `pr:create: no PR from main, a detached HEAD or an invalid branch` | exit 1 |
| Remote branch 404 or not the local ref | `pr:create: push the branch first (git push origin <branch>)` | exit 1 |
| `origin` is not the repository the anchor names | `pr:create: origin is not the repository that .claude/gates.json on main names`; the role gate refuses with the same line first | exit 1 |
| Open PR from the branch | `pr:create: PR #<n> is already open for <branch>` | exit 1 |
| PR 404, closed or base not `main` | `pr:reply: #<n> is not an open PR on main` | exit 1 |
| Comment 404, a reply, other PR or not a bot | `pr:reply: <id> is not a bot thread of #<n>` | exit 1 |
| An open thread at `pr:merge` | the reason line of Reuse and UX; the owner merges | exit 1 |
| A checked file differs in a worktree | the branch-fallback message (Reuse and UX) | refusal |
| Cloud fallback of `pr:create`: no repository from the anchor, or a checked-out branch that is no plain word | the anchor-check reason and the card line, no form (AC-27); the main session reports it | refusal |
| The MCP tool is in the session but its call fails | report it; the second form is only for a session without the tool | — |
| Second form: a branch or file name holds the reserved landing word or a kit script name, or makes the command match a `permissions.deny` rule (such as `/merge*`, `/statuses`, `/check-runs`) | the existing refusal of the role gate (AC-28) or of the permission rules; not reworded, the owner opens the PR on GitHub | refusal |
| Second form: the branch is not pushed, or already has an open PR | GitHub answers 422 and `gh` prints its error; push first, or go on with the open PR. A branch on GitHub that is behind the local one gives no error, so the message says to push first | exit code of `gh` |
| Second form: the text files | the file rules of `pr:create` are not applied; the main session writes them itself in `.pr-text/`, the title as one line. `gh` sends the file as it is, a newline at the end included, and GitHub keeps it in the title (measured on #1837), so the message says to leave it out | — |
| Other GitHub error or timeout | `<script>: GitHub <status> on <METHOD> <path template>` | exit 2 |

## Also affects

- `docs/framework.md`: a1: R-ROLE-10, R-TOOL-02 (`pr:create`); a2: R-ROLE-08 (`:206`), `:276`, R-WORK-12; b: R-ROLE-10, R-ROLE-11, R-ROLE-12, R-SEC-09,
  R-WORK-13, R-TOOL-02, `AGENTS.md`, `CLAUDE.md`; c: spec issue-leerpunt.
- `rails/hooks/lib/role-gate.mjs` (`:185`, `:335`, `:2114`, `:1447`–`:1449`, `:1461`–`:1465`, `:1641`, `:3057`), `runner-authority.mjs`
  (`:7`, `:11`, `:105`), `authority-context.mjs`, `role-gate-context.mjs`, `werkstraat.mjs:482` and `:533`.
- `scripts/kit/pr-resolve.mjs` (withdrawn) → `pr-reply.mjs` (cloud stop `:29`–`:35` goes), `pr-merge.mjs` (`:280`), `check-docs.mjs:1482`,
  `metrics-tokens.mjs:112`, `meting.mjs`, `metrics-trend.mjs`; `scripts/github-ruleset.sh:89`, `starter/github/ruleset.json:17`,
  `ruleset-check.mjs:27`, spec `nieuwe-app-script`; `.claude/settings.json`, `mcpLezen`, `package.json`.
- Texts: skill `opleveren` `:4`, `:33`–`:40`, `:70`–`:77`, `:91`, fallback, cleanup step and the learning rule (a needed
  form onto the card, else a missing-recipe lesson); `recipes.md` (the card, unknown-task row),
  `agent-walkthrough.md`, `ENVIRONMENT.md` (the `gh issue` form in the practice-run protocol: spec issue-leerpunt); a fragment in `docs/template-changelog.d/`
  for apps (PR a1, a2).
- `Revised:` lines on ADR 0061, 0069, 0078, 0098, 0101, 0102, 0109, 0119; specs `botgesprekken-sluiten`, `reviewer-opties`
  AC-4, `rolhek-lezen` AC-3 and AC-21, `cloud-pr-route`, `agent-recepten` with their tests.
- Drafts and text files (AC-23, AC-24): `.gitignore`, the card, skill `opleveren`, `ENVIRONMENT.md`, `agent-walkthrough.md`, a changelog fragment.
- Second form (AC-26 to AC-29): `createWayOut` in `rails/hooks/lib/role-gate.mjs` (text only); the expected cloud message in
  `test/hooks/role-gate-github-route.test.ts` (AC-5) and `test/hooks/role-gate-github-route-draft.test.ts` (AC-23), and the card test
  `test/docs/github-route-docs.test.ts` (AC-15, AC-29); `test/docs/english-docs-operations-o.test.ts` (withdrawn) compares the code spans of the
  card with `test/scripts/fixtures/english-conversion/docs/deel-o/fixture.json` (withdrawn), so the `cloud` list of the fallback row there gains
  the new command; `test/hooks/gh-endpoint-form.test.ts` fills in the placeholders of every card row; the cloud cell of the fallback row in `recipes.md`, the cloud paragraph of
  `agent-walkthrough.md`, the row "Open PR" in `ENVIRONMENT.md`, a changelog fragment. Unchanged: `replaced-forms.mjs`, the settings,
  `docs/framework.md` (R-SEC-09 already allows `gh api` REST on the card) and `.claude/skills/deliver/pull-request.md` (it follows
  the step the refusal names).
- Checks: `docs:recept-rolhek`, `check-docs`, the pinned settings fixture; no migration or resource.

## Out of scope

- `issue:lesson` (spec issue-leerpunt); CI jobs that use GraphQL with the workflow token; `pr:cleanup`, `pr:preflight`;
  the output of the existing scripts (plan B6); the `ask` on `pnpm pr:merge` (P11); `pr:log` for the developer (plan B3).

## Test plan

1. **Measurement PR first**: a recipe, not a script (that would need what PR a1 adds), written and recorded in
   `docs/operations/github-rest-metrics.md` (AC-1), run locally and in the cloud. Outdatedness is measured on the agent's own
   comments, independent of the bot. The `Bot` row needs a bot review (owner click if none comes); still none: the row
   names bot comments of earlier PRs instead (AC-1), next to GitHub's documented `user.type` (`Bot` for app and bot accounts, login ending in
   `[bot]`). First run (2026-12-18, PR #1513): `stop`, local only. The ADR 0120 revisions that answer its findings are
   applied here; before PR a1 the recipe is run again in a cloud session with a second outdated comment and the bot step
   (15 minutes, owner click), and `build follows` needs every row of that run to pass. Outcome: every other row passes → PR a1; any refused or off → stop, ADR 0120 returns to the owner. `pr:merge`
   (`PUT`, `pr-merge.mjs:297`–`:310`) is not measured (a test merge lands on `main`): the first real cloud `pr:merge` is
   the measurement; if refused, landing from the cloud stays with the owner, recorded in `token-baseline.md` and
   `ENVIRONMENT.md`.
2. **Build PRs in order**, stubs before tests, risk ACs first and red against `main`; a stubbed `gh` on `PATH`, no network;
   AC-3 and AC-5 on real worktrees with forged git data. PR a1 opens with today's route, a2, b and c via the branch fallback.
   a1 covers `pr:create` only: in AC-2 to AC-5 the existing scripts and `pr:create`, in AC-12 to AC-15 the `pr:create` part;
   the `pr:reply` and `pr:resolve` parts, the replaced forms marked a, AC-10, AC-11 and the ruleset setting come with a2,
   which extends the tests of the same ids. In a1 `pr:resolve` keeps its script and shares the anchor check and the message
   of `pr:merge`, with its own name in front. Every fallback message and every refusal of `pr:create` ends with the card line; the other messages of the existing
   scripts keep their text.

   | PR | ACs | Owner action (owner-actions table) |
   |---|---|---|
   | Measurement | AC-1 | land it; on `stop`: decide on ADR 0120 |
   | a1 (ticket 15) | AC-2 to AC-9, AC-12 to AC-15, the `pr:create` part | land it |
   | a2 (ticket 16) | AC-10, AC-11 and the rest of AC-2 to AC-15 | land it and, the same moment, the ruleset click; otherwise GitHub refuses every `pr:merge` |
   | b | AC-16 to AC-22 (free reads in b: they replace the porcelain reads b removes, so read power never drops) | land it |
   | c | spec issue-leerpunt | land it; then baseline run 4 |

3. After c: baseline run 4 with `pnpm metrics:tokens` against run 3 (`docs/operations/token-baseline.md`), GitHub calls and
   their result bytes apart (AC-19); run 3 is recounted if its transcripts still exist. Safety net from run 4 on: more than
   3 GitHub refusals or retries in a run → the main session asks the owner whether to bring back the GitHub MCP read tools
   as a second route.

4. **Second form** (AC-26 to AC-29): the tester writes the tests first, red against `main` for AC-5, AC-15, AC-23, AC-26 and AC-29;
   AC-27 and AC-28 pin what holds already. Evidence in the PR, not in a test: its session has no GitHub MCP tool, so that PR is
   opened with the second form (the measurement used `--input`, not fields from files), from a title file that ends in a newline, and
   the title is read back. Measured on #1837: the newline stays, so the message and the card row say to write the title file without one.

## Open questions

- **OV-1 to OV-17 ✅ decided** (owner, 2026-12-18) — as recorded in ADR 0120 and above; OV-17: free REST reads for the main
  session, the unknown-task row with learning, and the safety net.
- **OV-18 ✅ decided** (owner, 2026-12-18) — Git forms: no git route and no git rows now; they are counted (AC-19). The
  card gets git rows only when a PR touches the card anyway. Trigger: the `Git forms` line shows more than 3 refusals or
  retries in a run, then the main session asks the owner whether to add git rows to the card (`docs/operations/recipes.md`)
  or give git a route of its own. Recommendation: card rows first, a route of its own only if the counts stay above 3 with
  the rows in place. Origin: measurement PR #1513, about three git refusals in one run (counted from memory).
- **OV-19 ✅ decided** (recommendation taken in an unattended run, 2026-12-27; the owner confirms it by landing the PR) — A cloud
  session without the MCP tool opens the PR with one fixed `gh api` command that the refusal prints. The MCP tool stays first, the
  role gate stays as it is, so a prompt for the command depends on the permission mode of the session, and the local step stays the
  owner's terminal command. Not chosen: a question in the role gate (R-ROLE-10; `pnpm pr:create` opens a PR without one too), a JSON file for `--input` (a third
  file to write), a title on the command line (ADR 0120 point 5), and an allow in the role gate.
