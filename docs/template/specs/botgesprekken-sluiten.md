---
status: approved
namespace: botgesprekken-sluiten
---

# The main session resolves answered and outdated bot conversations

## Goal

Since ADR 0120 (spec [github-route](github-route.md)) `pnpm pr:reply` replaces the close script and `pnpm pr:merge` checks the
threads itself. Of this spec only AC-9 and AC-10 still apply: closing, changing, deleting or hiding stays refused for every
role. The rest describes the withdrawn script.

A PR without a protected path with a processed and answered bot finding reaches `main` without a click from the owner:
`pnpm pr:resolve <nummer>` resolves exactly the review conversations that a bot opened, that a human with write access
answered after the last bot comment and that GitHub reports as outdated (ADR 0098).

## Roles and who sees what

- **Main session:** replies in the conversation with `gh api -X POST repos/<repo>/pulls/<nr>/comments/<id>/replies -F
  body=@<bestand>`, runs `pnpm pr:resolve <nr>` after the push with the fix and then `pnpm pr:merge <nr>`.
- **Owner:** resolves every other conversation themselves: from a human, without a reply, a rejected finding without a
  code change, and every conversation on a PR that touches a protected path.
- **Subagents:** do not run the script and do not reply to, change, hide or delete anything in a conversation; the role
  gate refuses the direct `gh` form and every wrapper, but not an interpreter or an own script (R-ROLE-10).
- **GitHub:** the ruleset requires resolved conversations (R-REPO-02; no longer since ADR 0120).

## Data changes (with grants)

n/a — no table and no migration; the script only writes to GitHub.

## Routes and error codes

n/a — no API route of the app; the script `pnpm pr:resolve`, its output and exit codes are in "Reuse and UX".

## Integration

n/a — no external service of the app: the script reads and resolves review conversations on GitHub via the `gh` CLI of the development environment (R-SEC-09), outside the integration pattern of ADR 0077; the calls are in "Reuse and UX".

## Copy the shape of

- `scripts/kit/pr-merge.mjs` — pure functions that return reasons, the API as a parameter, every call caught, write
  actions only at the end, reasons on stderr and closing lines on stdout. Reuse `readMode`, `pathReasons`,
  `fileAt`, `gh` and `WITHOUT_BIN` (now from `github-evidence.mjs`; exporting is allowed; `protectedPath` uses `pathReasons` itself). `numberFrom(args, script =
  'pr:merge')` gets a second parameter for the usage line (`Usage: pnpm <script> <nummer>`); without that parameter
  the message stays the same.
- `test/scripts/pr-merge-joining.test.ts` — unit tests with a fake API; per reason no write action.
- `test/hooks/role-gate-pr-merge.test.ts` — table test of the role gate rule, per role and per form.
- `test/hooks/role-gate-gh-allowlist.test.ts` — spellings of `gh api` (`--raw-field`, `-F x=@-`, `command gh`,
  `/usr/bin/gh`, `--repo=o/r`).
- `test/support/negative-table.ts` — `expectNegativeTable` for the negative tables.
- `docs/template/specs/agent-samenvoegen.md` — structure of this spec.

## Reuse and UX

No UI. New: `scripts/kit/pr-resolve.mjs` (withdrawn) with script line `"pr:resolve": "node scripts/kit/pr-resolve.mjs"`, and two
exports: `gesprekRedenen(gesprek)` and `sluitGesprekken({ rest, graphql }, { repo, nummer, head })`, which returns `{ uit, fout, code }`:
`fout` are the lines for stderr (a stop), `uit` those for stdout (per conversation and the closing line); on a stop
`uit` is empty. `rest` is the `Api` of the merge script (`gh(endpoint)`: `gh api <endpoint>`, parsed JSON; a 404 keeps
`HTTP 404` in the message).

**Contract of `graphql(query, variabelen)`:** returns the full parsed body. Reading: variables `{ owner, name,
number, after }` (`owner` and `name` from `repo`, `number` as a number (the result of `nummerUit`), `after` `null` on page 1, then the
`endCursor`), the PR at
`data.repository.pullRequest`. Resolving: variables `{ threadId }`, the answer at `data.resolveReviewThread.thread`. A
body with `errors` (also next to `data`) and a `graphql` that throws both count as unreadable (AC-4) or `resolving
failed` (AC-5). The real wrapper calls `gh api graphql` via `execFileSync` with `env: ZONDER_BIN`: `-f query=<tekst>`
with the fixed query or mutation as literal text in the script (never built from input), `-f` for the text variables
(`owner`, `name`, `after`, `threadId`), `-F number=<nr>` for the number; on page 1 `after` is absent (the variable
`$after: String` is then `null`). An exit code other than 0 or no JSON on stdout: the wrapper throws.

Reading via REST, like the merge script: `repos/<repo>/branches/main` (the head of main), `.claude/gates.json` at that SHA
(`fileAt`, `readMode`) and the path check `pathReasons` at the same SHA. That way mode and path table come from one
commit. Reading via GraphQL, one query per page, of `repository(owner:, name:).pullRequest(number:)`: `state`,
`isCrossRepository`, `baseRefName`, `headRefOid` and `reviewThreads(first: 100, after:)` with `totalCount`, `pageInfo { hasNextPage endCursor }` and
`nodes`, per conversation `id`, `isResolved`, `isOutdated`, `viewerCanResolve`, `path` and `comments(first: 100)` with
`totalCount`, `pageInfo { hasNextPage }` and `nodes`, per comment `url`, `state`, `createdAt`, `authorAssociation` and
`author { __typename }`. Writing: `resolveReviewThread(input: { threadId })` with `thread { id isResolved }`.

Output verbatim (`<nr>`, `<pad>`, `<url>` filled in; `<url>` is that of the first comment; an unreadable `<pad>`,
`<url>` or `headRefOid` becomes `?`). On stderr, like the reasons of the merge script:

- Wrong usage: `Usage: pnpm pr:resolve <nummer>`, exit 1. No anchor to read: `No readable trusted base`, exit 1,
  without a GitHub call (like `main()` of the merge script). In a cloud session (`CLAUDE_CODE_REMOTE=true`), right after
  the usage check and before the anchor: `No thread resolved (ADR 0098):` and `- pr:resolve does not work in a cloud session
  (GitHub GraphQL is blocked there): the owner resolves the thread on GitHub`, exit 1, without a git or GitHub call (AC-13).
- Stop, exit 1, no mutation: `No thread resolved (ADR 0098):` and per reason `- <reden>`, in three tiers:
  1. Each alone, the first that fails: `no valid local HEAD`; `the tip of main cannot be read`; `the mode on main
     is not "niet-kritiek": the owner resolves the threads`.
  2. Each alone: `the PR or the threads cannot be read`; `more than 1000 threads: the owner resolves them`.
  3. Together, in this order: `the PR is not open`; `the base is not main`; `the head is not in this repository (fork)`;
     `the head of the PR (<7 tekens>) is not the local HEAD (<7 tekens>)`; and the reason from `pathReasons` verbatim: `touches
     a protected path (<paden>): the owner lands it` or `the files of the PR or the path table on main cannot
     be read: the owner lands it`.

On stdout, after the checks:

- Per conversation with `isResolved` not `true`, in read order: `- resolved: <pad> (<url>)` or `- open: <pad> (<url>): <reden>`, with reason `cannot
  be read`, `not opened by a bot; the owner resolves it`, `no answer after the last comment of a bot`, `not
  outdated: the line did not change`, `GitHub does not allow resolving` or `resolving failed`. An already resolved
  conversation gets no line.
- Closing line: `PR #<nr>: <g> resolved, <o> open, <a> were already resolved.` Exit 0 if `<o>` is 0, otherwise exit 1.

## Acceptance criteria

- **botgesprekken-sluiten/AC-1** — Withdrawn by ADR 0120 (`pnpm pr:reply` replaces the close script). Was: `gesprekRedenen(gesprek)` gives at most one reason: the first that fails in the order
  `cannot be read` (AC-2), `not opened by a bot; the owner resolves it`, `no answer after the last comment of
  a bot`, `not outdated: the line did not change`, `GitHub does not allow resolving`. Empty only if: the first comment
  in `comments.nodes` has `author.__typename` `Bot`; later in `nodes` than the last comment with `__typename` `Bot` there is
  a comment with `__typename` `User` and `authorAssociation` `OWNER`, `MEMBER` or `COLLABORATOR` (OV-1); `isOutdated`
  is `true`; and `viewerCanResolve` is `true`. A comment from another bot counts as a bot comment, not as a reply. A
  comment with `author` `null`, with a `__typename` other than `Bot` or `User`, or from a `User` with a different
  `authorAssociation` counts as neither; if such a comment is the first, the conversation was not opened by a bot.
  The caller checks `isResolved` `true` before `gesprekRedenen` (AC-5). Test: `test/scripts/gesprekken-sluiten.test.ts` (withdrawn)
- **botgesprekken-sluiten/AC-2** — Withdrawn by ADR 0120 (`pnpm pr:reply` replaces the close script). Was: `cannot be read` applies to a conversation with: `id` not a non-empty string; `isResolved`,
  `isOutdated` or `viewerCanResolve` not a boolean, or `isResolved` not `false`; `path` not a string; `comments.nodes` not
  a list or empty; `comments.totalCount` unequal to the number of `nodes`; `comments.pageInfo.hasNextPage` not `false`; a
  comment with `url` or `authorAssociation` not a string, `createdAt` not a valid ISO time, `author` not `null` and without
  a string in `__typename`, or `state` other than `SUBMITTED`; or a `createdAt` that decreases in the order of `nodes`. Such
  a conversation is not resolved; the other conversations are checked as usual. Test: `test/scripts/gesprekken-sluiten.test.ts` (withdrawn)
- **botgesprekken-sluiten/AC-3** — Withdrawn by ADR 0120 (`pnpm pr:reply` replaces the close script). Was: Before any mutation `sluitGesprekken` checks the three tiers from "Reuse and UX": tier 1
  stops at the first reason (local HEAD 40 hex characters; `rest` on `repos/<repo>/branches/main` does not throw and gives
  40 hex characters in `commit.sha`, otherwise `the tip of main cannot be read`; mode `merge` in `gates.json` at that SHA
  `niet-kritiek`, unreadable counts as `eigenaar` via `readMode`); tier 2 follows AC-4; tier 3 gives all reasons together
  (`state` `OPEN`, `baseRefName` `main`, `isCrossRepository` `false`, `headRefOid` equal to the local HEAD, and no reason
  from `pathReasons` on the head of main, OV-2). Every reason gives `No thread resolved (ADR 0098):` with the reasons, exit 1,
  no line per conversation, no closing line and zero calls of the mutation. Test: `test/scripts/gesprekken-sluiten.test.ts` (withdrawn)
- **botgesprekken-sluiten/AC-4** — Withdrawn by ADR 0120 (`pnpm pr:reply` replaces the close script). Was: Pagination: as long as `hasNextPage` is `true`, the script reads the next page with the
  variables `{ owner, name, number, after }` and `after` equal to `endCursor` (page 1: `after` `null`). After ten
  pages still `hasNextPage` `true`: `more than 1000 threads: the owner resolves them`. `the PR or the threads cannot
  be read` on: a throwing `graphql`; a body with `errors` or without an object at `data.repository.pullRequest`;
  `reviewThreads.nodes` not a list; `hasNextPage` not a boolean, or `true` without a non-empty `endCursor`; a later page with
  a different `state`, `baseRefName`, `isCrossRepository`, `headRefOid` or `totalCount` than the first (the PR fields come
  from the first page); or a total number of read conversations unequal to `reviewThreads.totalCount`. In all those cases
  zero mutations. Test: `test/scripts/gesprekken-sluiten.test.ts` (withdrawn)
- **botgesprekken-sluiten/AC-5** — Withdrawn by ADR 0120 (`pnpm pr:reply` replaces the close script). Was: Writing: only after all pages and all checks does the script call `resolveReviewThread`
  once per conversation with an empty `gesprekRedenen`, with the variables `{ threadId }` equal to the `id` of that
  conversation, and no other. A conversation with `isResolved` `true` gets no call and no line, and counts towards `<a>`.
  If the mutation throws, the body has `errors`, or `data.resolveReviewThread.thread` has no `isResolved` `true` with `id`
  equal to the requested `id`, then that conversation becomes `- open: <pad> (<url>): resolving failed`, the others continue and the exit code is 1. Test: `test/scripts/gesprekken-sluiten.test.ts` (withdrawn)
- **botgesprekken-sluiten/AC-6** — Withdrawn by ADR 0120 (`pnpm pr:reply` replaces the close script). Was: Output, channel and exit code as in "Reuse and UX", verbatim: usage, base and
  stop on stderr; lines per conversation and closing line on stdout. Exit 0 only if no open conversation remains after the
  run (also for a PR without conversations: `PR #<nr>: 0 resolved, 0 open, 0 were already resolved.`). `numberFrom(args, 'pr:resolve')`
  refuses `0`, `012`, `12a`, no argument and more than one argument with `Usage: pnpm pr:resolve <nummer>`;
  `test/scripts/pr-merge.test.ts` passes unchanged. Test: `test/scripts/gesprekken-sluiten.test.ts` (withdrawn)
- **botgesprekken-sluiten/AC-7** — Withdrawn by ADR 0120 (`pnpm pr:reply` replaces the close script). Was: Role gate: `pnpm pr:resolve <nr>` (spaces normalized as for the merge script) from the
  main session, from the repo root, with `mergeTrusted` true and without an earlier deny or ask, gives allow. Not trusted or
  outside the root: deny with `pnpm pr:resolve only from the repo root, with mode "niet-kritiek" in the anchor and scripts,
  rails and host files (package.json, .npmrc, …) equal to the anchor (ADR 0098)`. Every subagent (developer, tester,
  architect, reviewer, unknown): deny with `Only the main session resolves conversations via pnpm pr:resolve (ADR
  0098)`. Test: `test/hooks/role-gate-conversations-close.test.ts`
- **botgesprekken-sluiten/AC-8** — Withdrawn by ADR 0120 (`pnpm pr:reply` replaces the close script). Was: Role gate, other forms: deny with ``The resolve script runs only as exactly `pnpm
  pr:resolve <nummer>` (ADR 0098)`` for the same table as for the merge script with `pr-resolve` and `pr:resolve` instead
  of the merge names (among others `node scripts/kit/pr-resolve.mjs 12`, `pnpm pr:resolve 12 && echo klaar`, `pnpm run
  pr:resolve 12`, `sh -c "pnpm pr:resolve 12"`, `pnpm pr:resolve $(echo 12)`, `node scripts/kit/pr-res*.mjs 12`, `pnpm
  pr:*ve 12`). Reading stays free: `cat`, `grep` and `git log` on `scripts/kit/pr-resolve.mjs` (withdrawn) give no deny. Test: `test/hooks/role-gate-conversations-close.test.ts`
- **botgesprekken-sluiten/AC-9** — Bare mutations closed, for the main session and every subagent, with the existing reason `gh api:
  only the owner sets labels, reviews and statuses`: `gh api graphql -f query='mutation { resolveReviewThread(input:
  {threadId: "x"}) { thread { id } } }'` and the same with `unresolveReviewThread`, `deletePullRequestReviewComment`,
  `updatePullRequestReviewComment`, `minimizeComment` and `unminimizeComment`. The GraphQL pattern of
  `apiWritesSelfReview` gets `minimizeComment` (case-insensitive, so `unminimizeComment` comes along; decided
  2026-11-18). The existing tests in `test/hooks/role-gate-pr-merge.test.ts` pass unchanged. Test: `test/hooks/role-gate-conversations-close.test.ts`
- **botgesprekken-sluiten/AC-10** — Delete route closed: `ghForbidden` refuses for every role, including the main session, with `gh api: only
  the owner changes or deletes a review comment, for every role (ADR 0098)` every writing call
  (`apiMutates`: a method other than `GET`, or a field or `--input`) whose endpoint from `apiCall` (the normal form of spec
  gh-endpoint-form) matches `/(?:^|\/)pulls\/+comments\/+[^/?#]+\/*(?:[?#]|$)/i`. Test: `test/hooks/role-gate-conversations-close.test.ts`. Table (o/r stands for a
  repo; "deny" means: this reason is in the deny):

  | Form | Main session | Subagent |
  |---|---|---|
  | `gh api -X DELETE repos/o/r/pulls/comments/1` | deny | deny |
  | `gh api -XDELETE repos/o/r/pulls/comments/1` | deny | deny |
  | `gh api -iX DELETE repos/o/r/pulls/comments/1` | deny | deny |
  | `gh api -X=DELETE repos/o/r/pulls/comments/1` | deny | deny |
  | `gh api --method=delete repos/o/r/pulls/comments/1` | deny | deny |
  | `gh api -X PUT repos/o/r/pulls/comments/1` | deny | deny |
  | `gh api --method PATCH repos/o/r/pulls/comments/1 -f body=x` | deny | deny |
  | `gh api repos/o/r/pulls/comments/1 -f body=x` (POST via a field) | deny | deny |
  | `gh api repos/o/r/pulls/comments/1 --field body=x` | deny | deny |
  | `gh api repos/o/r/pulls/comments/1 --raw-field body=x` | deny | deny |
  | `gh api repos/o/r/pulls/comments/1 -F body=@-` | deny | deny |
  | `gh api repos/o/r/pulls/comments/1 --input f.json` | deny | deny |
  | `gh api -X DELETE /repos/O/R/Pulls/Comments/1/` | deny | deny |
  | `gh api -X DELETE 'repos/o/r/pulls/comments/1?x=1'` | deny | deny |
  | `gh api -X DELETE 'repos/o/r/pulls/comments/1#x'` | deny | deny |
  | `gh api -X DELETE https://api.github.com/repos/o/r/pulls/comments/1` | deny | deny |
  | `gh api -X DELETE 'repos/{owner}/{repo}/pulls/comments/1'` | deny | deny |
  | `gh api -X DELETE repositories/1/pulls/comments/1` | deny | deny |
  | `gh -R o/r api -X DELETE repos/o/r/pulls/comments/1` | deny | deny |
  | `gh --repo=o/r api -X DELETE repos/o/r/pulls/comments/1` | deny | deny |
  | `/usr/bin/gh api -X DELETE repos/o/r/pulls/comments/1` | deny | deny |
  | `command gh api -X DELETE repos/o/r/pulls/comments/1` | deny | deny |
  | `gh api repos/o/r/pulls/comments/1` | no deny | no deny |
  | `gh api -X GET repos/o/r/pulls/comments/1` | no deny | deny (existing: only read options) |
  | `gh api -X POST repos/o/r/pulls/12/comments/1/replies -F body=@antwoord.md` | no deny | deny (existing: writing via `gh api`) |

  The refusals are in a table via `expectNegativeTable` with the allowed read form as the base.
  For #822 the refusal sees through dot segments, percent escapes and repeated slashes, not in the query or fragment: since spec
  gh-endpoint-form that comes from the normal form. A write with `..` is always refused, as unreadable when it is no comment. A read or a reply to a comment keeps its existing rules.
  Test: `test/hooks/role-gate-review-comment-path.test.ts`.
- **botgesprekken-sluiten/AC-11** — Withdrawn by ADR 0120 (`pnpm pr:reply` replaces the close script). Was: Configuration: `.claude/settings.json` and the fixture
  `test/rails/fixtures/claude-sandbox-workflow/boundaries.json` each have `Bash(pnpm pr:resolve *)` in `permissions.ask`
  right after `Bash(pnpm pr:merge *)`, and `pnpm pr:resolve *` in `sandbox.excludedCommands` right after `pnpm pr:merge *` (the
  tests compare with `toEqual`, so in order); no rule in `permissions.allow` names `pr:resolve`;
  `test/rails/claude-sandbox-workflow.test.ts` and `test/rails/excluded-commands.test.ts` pass. `.claude/gates.json` has
  `"scripts/kit/pr-resolve.mjs": { "besluit": "besluit-pr" }` and `.github/CODEOWNERS` equals the output of
  `scripts/kit/codeowners.mjs` (`check-docs`). Test: `test/hooks/role-gate-conversations-close.test.ts`
- **botgesprekken-sluiten/AC-12** — Withdrawn by ADR 0100 (process evidence is not an acceptance criterion). Was: Evidence, not a test; the output is in the thread. (a) In the build PR, after the push:
  `pnpm pr:resolve <nr>` from the main session on the build PR stops with exit 1, `No thread resolved (ADR 0098):` and as the only
  reason `touches a protected path (…)` (the PR touches `scripts/` and `rails/`), without a mutation. The role gate then runs from the
  anchor on `main` and does not know the new rule yet: if the session has loaded the changed `.claude/settings.json`, then
  the `ask` rule gives a prompt; otherwise the command runs in the sandbox. In both cases the stop reason of the script is the
  evidence, next to the unit and role gate tests. If it gives a different stop reason (for example `the tip of main cannot be read`
  because the sandbox does not reach GitHub), then the path check is not proven: report that and show it after the merge on a PR with
  a protected path. (b) After the merge, in a session whose anchor contains the merge: `pnpm run pr:resolve <nr>` gives the
  deny of AC-8. (c) On the first PR without a protected path with a processed and answered bot conversation: `pnpm pr:resolve <nr>`
  runs without a prompt and resolves the conversation, and `pnpm pr:merge <nr>` merges without a click from the owner.
- **botgesprekken-sluiten/AC-13** — Withdrawn by ADR 0120 (`pnpm pr:reply` replaces the close script). Was: Cloud: the cloud proxy refuses GitHub GraphQL (`docs/ENVIRONMENT.md`), and the script
  reads and resolves only via GraphQL. With `CLAUDE_CODE_REMOTE=true`, `pnpm pr:resolve <nr>` therefore stops after a valid
  number and before the anchor, with the cloud line from "Reuse and UX" on stderr and exit 1, even if `git` and `gh` cannot
  be found; without that value (or with another one) the script continues as above. Test:
  `test/scripts/gesprekken-sluiten-cloud.test.ts` (withdrawn).

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Conversation opened by a human (also the shared account) | open: `not opened by a bot; the owner resolves it` (AC-1) | n/a |
| Bot without a reply | open: `no answer after the last comment of a bot` (AC-1) | n/a |
| Bot with a reply, not outdated (finding rejected without a code change) | open: `not outdated: the line did not change` (AC-1) | n/a |
| Bot responds again after the reply, before the run | open: `no answer after the last comment of a bot` (AC-1) | n/a |
| Bot responds between reading and resolving | the conversation is still resolved; accepted risk (ADR 0098), the comment stays readable | n/a |
| Reply from another bot or from a `User` without write access | does not count as a reply (AC-1, OV-1) | n/a |
| Objection from the owner themselves in a bot conversation | counts as a reply: owner and agent share one account; accepted risk (ADR 0098) | n/a |
| Draft comment (`state` not `SUBMITTED`) or decreasing `createdAt` | open: `cannot be read` (AC-2) | n/a |
| Already resolved conversation | no call and no line, counts towards `<a>` (AC-5) | n/a |
| More than 100 conversations | next pages, at most ten (AC-4) | n/a |
| More than 100 comments in one conversation | open: `cannot be read` (AC-2) | n/a |
| PR without conversations | exit 0 with the closing line (AC-6) | n/a |
| Closed or merged PR | stop: `the PR is not open` (AC-3) | n/a |
| PR touches a protected path, or files or path table unreadable | stop with the reason from `pathReasons`, zero mutations; the owner resolves and merges (AC-3, OV-2) | n/a |
| Push after reading | no effect: every conversation is checked on what was read; a new bot conversation needs a new run | n/a |
| Agent deletes, changes or hides a comment with a direct `gh` form | role gate refuses, for every role (AC-9, AC-10) | n/a |
| An agent does that via an interpreter or an own script (every role), or the main session via a wrapper (`env -i`) | the role gate does not see it; accepted risk (ADR 0098, R-ROLE-10) | n/a |
| Session with an anchor from before the merge | no role gate rule for the script, only its own check (ADR 0098, Consequences) | n/a |

## Also affects

- `docs/template/adr/0098-botgesprekken-sluiten.md` (new); `Herzien:` lines in ADR 0093, 0063 and 0069.
- `scripts/kit/pr-merge.mjs`: exports and the second parameter of `numberFrom`; the behavior of the merge script does not change.
- `rails/hooks/lib/role-gate.mjs`: a second exact form next to that of the merge script, with the same safety nets on the
  shell text (`startMergescript`, `PR_MERGE_EXACT`, `PR_MERGE_BESTAND`, `globRaaktMerge` get a counterpart or become
  generic); in `ghForbidden` its own rule for the delete route (AC-10); the GraphQL pattern of `apiWritesSelfReview` gets
  `minimizeComment` (AC-9); `SELF_REVIEW_API` does not change.
- `rails/hooks/lib/runner-authority.mjs`: `trustedMerge` and `MERGE_FILES` apply unchanged (the script falls under
  `scripts`, its imports under `scripts` and `rails`); only their comments also name `pnpm pr:resolve` (ADR 0098).
- Tests: `test/scripts/gesprekken-sluiten.test.ts` (withdrawn) and `test/hooks/role-gate-conversations-close.test.ts` (new; names without
  the script name, because the role gate refuses shell text with that name).
- Protected paths, approval of the owner (2026-11-18): `.claude/gates.json` (the row from AC-11, and in the `$comment` at
  `merge`: the mode also governs `pnpm pr:resolve`, ADR 0098) and `.github/CODEOWNERS` (regenerated with `node
  scripts/kit/codeowners.mjs --schrijf`); `.claude/settings.json` (AC-11, only with Edit in the main session); existing test
  that changes (R-TEST-02, approval via this spec): the fixture `test/rails/fixtures/claude-sandbox-workflow/boundaries.json`,
  because `test/rails/claude-sandbox-workflow.test.ts` compares `permissions.ask` and `excludedCommands` exactly.
- `package.json` (script line; `test/rails/excluded-commands.test.ts` requires it in the same PR).
- `scripts/kit/check-docs.mjs`: the comment at `mergeModeViolations` also names `pnpm pr:resolve` as a reader of the mode.
- `docs/operations/sandbox-evidence.md`: the line numbers of `.claude/settings.json` shift.
- `docs/operations/agent-walkthrough.md`, at merging: the reply route from "Roles and who sees what" and first `pnpm pr:resolve`,
  then `pnpm pr:merge`.
- `docs/ENVIRONMENT.md`, "Limits of the sandbox": the paragraph about the lagging anchor also applies to `pnpm pr:resolve`,
  with the reason "(ADR 0098)".
- `docs/new-app.md`, the paragraph "Who merges": the main session resolves an answered and outdated bot conversation
  with `pnpm pr:resolve` before merging; the owner resolves every other conversation.
- `docs/framework.md`: R-ROLE-08 (exception `pnpm pr:resolve <nr>` next to `pnpm pr:merge`; the role gate refuses for every role
  changing, deleting or hiding a review comment via `gh api`), R-WORK-12 (first `pnpm pr:resolve`, then `pnpm pr:merge`)
  and §13 (known gaps: outdated does not prove a fix; an interpreter or own script for every role, a wrapper for the
  main session). R-ROLE-10 does not change: it already names interpreters and own scripts for every role (`docs/roadmap.md`, "Known
  gaps in the role gate") and wrappers for the main session ("Wrappers with options and xargs option values in the role gate"). R-REPO-01,
  R-ROLE-12 and R-REPO-02 do not change.
- `.claude/skills/opleveren/SKILL.md` (withdrawn), section Merging, step 3 (main session with Edit, approval of the owner); `docs/template-changelog.md`.
- Lesson (R-DOC-09, new role gate exception; approval of the owner): before the PR the main session opens an issue with
  label `leerpunt` about #803, and the PR closes it with a section `## Leerpunt`.
- For the main session: the role gate refuses shell text with the name of the new script outside the exact call; stage per
  folder (`git add scripts/kit`) and keep the script name out of the PR title and commit subject.
- Not: `AGENTS.md` (the rule about who merges remains true); no migration, route, permission or resource, so
  `check:migrations`, `check:secdef`, `test:db` and `test/security/resources.ts` are not affected.

## Out of scope

- Building the resolving into `pnpm pr:merge`, or an open conversation as a reason in the merge script (ADR 0098, Alternatives).
- Resolving a conversation from a human, rejecting a finding without a code change, or resolving a conversation on a PR with a
  protected path.
- Changing or deleting a regular comment on the PR (`issues/comments`) via REST: it opens no review conversation.
- A new safety net against wrappers, interpreters or own scripts for the main session (decided 2026-11-18; R-ROLE-10).

## Test plan

Tests first, by the tester (risk work, R-WORK-04). The main session measured the read query on #803 (2026-11-18); the
fake API fixtures follow that shape (bot `NONE`, reply `OWNER`, `state` `SUBMITTED`). Not measured: the answer of
`resolveReviewThread` and `state` `PENDING`; the fixtures follow the GraphQL schema, and if the real answer differs, then
AC-5 gives `resolving failed` and exit 1 and AC-12 shows that. AC-1 and AC-2 as unit tests on `gesprekRedenen` with
`expectNegativeTable`, with a resolvable conversation as the base and one row per condition. AC-3 to AC-6 in
`test/scripts/gesprekken-sluiten.test.ts` (withdrawn) with:

- a fake `rest` that supplies what the script and `pathReasons` read: `repos/<repo>/branches/main` (`{ commit: { sha } }`),
  `repos/<repo>/contents/.claude/gates.json?ref=<sha>` (`{ content: <base64> }`), for
  `repos/<repo>/contents/.claude/gates.app.json?ref=<sha>` an error with `HTTP 404` in the message (only then does it count as
  absent, see `appFile`), and `repos/<repo>/pulls/<nr>/files?per_page=100&page=<n>` as a list with `filename`;
- a fake `graphql` that separates query and mutation, records the variables, gives a body `{ data }` or `{ errors }` and
  counts the mutations: per stop reason zero mutations, on success exactly the expected `threadId`s.

AC-7 to AC-11 in `test/hooks/role-gate-conversations-close.test.ts` in the shape of `test/hooks/role-gate-pr-merge.test.ts`.
AC-12 is evidence.

## Open questions

- **OV-1 ✅ decided** — A reply only counts from a `User` with `authorAssociation` `OWNER`, `MEMBER` or `COLLABORATOR`
  (owner, 2026-11-18).
- **OV-2 ✅ decided** — No: on a PR that touches a protected path, or whose files or path table cannot be read, the script
  resolves nothing; the same path check as the merge script (owner, 2026-11-18).
- **OV-3 ✅ decided** — Form: a separate script `pnpm pr:resolve`, not in the merge script (owner, 2026-11-18).
- **OV-4 ✅ decided** — Condition: bot, reply after the last bot comment, and outdated, all three (owner, 2026-11-18).
- **OV-5 ✅ decided** — The delete route is closed in the same PR (AC-10) (owner, 2026-11-18).
- **OV-6 ✅ decided** — `minimizeComment` (and with it `unminimizeComment`) falls under the refusal of review mutations
  for every role (AC-9): a bot finding does not disappear from view unnoticed (owner, 2026-11-18).
- **OV-7 ✅ decided** — Wrappers: name them honestly as accepted risk (R-ROLE-10), no new safety net (owner,
  2026-11-18).
