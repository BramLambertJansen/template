---
status: approved
namespace: issue-leerpunt
---

# Lessons through one kit script

Decision: [ADR 0120](../adr/0120-one-github-route.md); build PR c of spec [github-route](github-route.md), after a and b.
Risk work: the tester writes the tests of the ACs marked **risk** first; the owner lands the PR.

## Goal

Creating, commenting, updating and closing a lesson runs as `pnpm issue:leerpunt` on `gh api` REST, the same locally and in
the cloud, with the target check as a boundary instead of an agreement (ADR 0101 point 4).

## Roles and who sees what

`issue:leerpunt`: main session only, under the anchor check and branch fallback of spec github-route (Reuse and UX).
Lesson reads: the `gh api` forms below, every role. The `gh issue` forms and GitHub MCP issue tools are refused for every
role (ADR 0120 point 8).

## Data changes (with grants)

n/a — no database; the script writes only to GitHub issues.

## Routes and error codes

n/a — no API route or permission; exit codes are under Reuse and UX and Edge cases.

## Integration

n/a as app integration. Calls through `scripts/kit/github-rest.mjs` of spec github-route (timeout, no retry, encoding, file
rules and error line as there), `{repo}` = `template.repository` from `.claude/gates.json` in the anchor, also for the
evidence of a closing. A 404 in the last column is a refusal (exit 1); every other 4xx, 5xx or timeout is exit 2.

| Method | Path template | Schema | 404 |
|---|---|---|---|
| GET | `repos/{repo}/issues/{n}` | `{state, repository_url, pull_request, labels}` | not a lesson |
| POST | `repos/{repo}/issues` (`title`, `body`, `labels: ["leerpunt"]`) | `{number, html_url}` | — |
| POST | `repos/{repo}/issues/{n}/comments` (`body`) | `.html_url` | — |
| PATCH | `repos/{repo}/issues/{n}` (`title`, `body`; or `state: closed`, `state_reason`) | `{title, state, state_reason}` | — |
| GET | `user` | `.id` | — |
| GET | `repos/{repo}/pulls/{n}` | `.merged_at` | not on main |
| GET | `repos/{repo}/compare/main...{sha}` | `.status` | not on main |
| GET | `repos/{repo}/contents/{path}` (`ref=main`) | `{type, content}` (`Status:` line `accepted`, else refused) | not on main |

## Copy the shape of

n/a — no app code, so no path from `docs/gouden-pad.md` applies; the script takes the shape of `pr-create` (spec
github-route).

## Reuse and UX

- Components: n/a — command line. Reuse the helper `scripts/kit/github-rest.mjs`, the role-gate rows and the anchor check of
  spec github-route; the script imports only `node:` modules and files under `scripts/` and `rails/`.
- Forms (`<file>`, `<nr>` as in spec github-route): `pnpm issue:leerpunt create <title-file> <body-file>` ·
  `… comment <nr> <body-file>` · `… update <nr> <title-file> <body-file>` · `… close-duplicate <nr> <nr>` (posts
  `duplicaat van #<nr>`, closes as duplicate) · `… close-resolved <nr> <reference>` (`'#<nr>'`, in quotes because a bare `#` starts a shell comment, a 40-character SHA or
  `docs/template/adr/<NNNN>-<slug>.md`; posts `opgelost: <reference>`, an ADR path as `ADR <NNNN>`, the only ADR form `leerpunt-check` reads, closes as completed; the Dutch keywords stay,
  `leerpunt-check` parses them). Before every write: the target check (an open issue with label `leerpunt`, not a PR);
  before a closing: `GET user` id in `leerpunt.accounts`. Label setting: only `leerpunt` at creation.
- Lesson reads, on `template.repository` also in an app (where `{owner}/{repo}` is the app); the reviewer's read list
  (rolhek-lezen/AC-21) takes these two endpoints with that literal name, and no other path of it:
  - search: `gh api "search/issues?q=repo:<template.repository>+is:issue+is:open+label:leerpunt+<term>" --jq '[.items[] | {number, title, user: .user.login}]'`
  - view: `gh api "repos/<template.repository>/issues/<n>" --jq '{state, title, user: .user.login, labels: [.labels[].name], pr: (.pull_request != null)}'`
  - both show the author since spec [outside-text](outside-text.md)
- Replaced forms (row c of the table in spec github-route), each refused for every role with the replacement verbatim:
  `gh issue list`, `ls` or `--search` → the search read; `gh issue view`, `status` → the view read; `gh issue create`,
  `comment`, `edit`, `close` and GitHub MCP issue tools → the matching `pnpm issue:leerpunt` form.
- No-root state (spec github-route, branch fallback: a checked file differs; no separate session root is tried since the 2026-12-18 revision of ADR 0120): the
  refusal reads, verbatim, `issue:leerpunt is refused here: <file> differs from the anchor and no unchanged copy can run.
  Put the lesson text in the PR body under "## Lesson (to file)" and file it with the same pnpm issue:leerpunt create
  <title-file> <body-file> once the PR has landed. All GitHub forms: docs/operations/recepten.md.` No MCP and no owner step;
  the cleanup step of skill `opleveren` files every `## Lesson (to file)` section of a landed PR with that command.
- Owner principles of spec github-route apply: the same form locally and in the cloud, no terminal work for the owner
  (this PR adds no owner action besides landing it), and every form above on the card `docs/operations/recepten.md`.
- Output, verbatim, one line ≤ 512 bytes. Success on stdout, exit 0: `lesson #<n> <url>` · `comment on #<n> <url>` ·
  `lesson #<n> updated` · `lesson #<n> closed as duplicate of #<m>` · `lesson #<n> closed as completed: <reference>`.
  Refusal on stderr, exit 1: the Edge-case line. GitHub error, exit 2: the line of spec github-route.
- Focus order and keyboard: n/a — no UI.

## Acceptance criteria

- **issue-leerpunt/AC-1** (risk) — Given the main session under the anchor check of github-route/AC-2, then the exact
  `issue:leerpunt` forms are allowed and other forms get the messages of github-route/AC-4; `.claude/settings.json` holds
  `pnpm issue:leerpunt *` in `excludedCommands`, not in `allow` or `ask`, and no `gh issue` allow rule;
  `starter/.claude/settings.json` does not name the script, which the starter does not have (2026-12-23, as github-route/AC-14). Test: `test/hooks/rolhek-github-route-leerpunt.test.ts`,
  `test/rails/issue-leerpunt-settings.test.ts`
- **issue-leerpunt/AC-2** (risk) — Given each replaced form of Reuse and UX, from the main session, a subagent or the
  reviewer, also with `CLAUDE_CODE_REMOTE=true`, then it is refused with its replacement verbatim. Test:
  `test/hooks/rolhek-github-route-leerpunt-replaced.test.ts`
- **issue-leerpunt/AC-3** — Given `create`, then it posts one issue to `template.repository` with labels exactly
  `["leerpunt"]` and prints only `lesson #<n> <url>`. Test: `test/scripts/issue-leerpunt.test.ts`
- **issue-leerpunt/AC-4** — Given `comment`, `update`, `close-duplicate` or `close-resolved` on a number that gives 404, is a
  PR, has no label `leerpunt`, is closed or moved to another repository, then no write call happens, the target-check line is printed, exit 1. Test:
  `test/scripts/issue-leerpunt.test.ts`
- **issue-leerpunt/AC-5** — Given `close-duplicate <n> <m>`, then it refuses (exit 1) when `m` equals `n`, `m` gives 404 or
  is not an open lesson, or `GET user` gives an id outside `leerpunt.accounts`; otherwise it posts `duplicaat van #<m>`,
  then closes as duplicate. Test: `test/scripts/issue-leerpunt.test.ts`
- **issue-leerpunt/AC-6** — Given `close-resolved <n> <reference>`, then it refuses (exit 1) an unmerged or missing (404) PR,
  a SHA not in `main` or unknown (404), an ADR path not on `main` (404), an ADR whose `Status:` line is not exactly `accepted`
  (ADR 0109 point 1) or an account outside `leerpunt.accounts`; otherwise
  it posts `opgelost: <reference>` (an ADR path as `ADR <NNNN>`), then closes as completed. Test: `test/scripts/issue-leerpunt.test.ts`
- **issue-leerpunt/AC-7** — Given any outcome, then the script writes exactly one line of at most 512 bytes in a shape from
  Reuse and UX, without response body, JSON or stack trace; a 4xx other than the 404 refusals of AC-4 to AC-6, a 5xx or a
  timeout gives the GitHub error line and exit 2; every import is a `node:` module or a relative path under `scripts/` or
  `rails/`. Test: `test/scripts/issue-leerpunt.test.ts`, `test/scripts/github-rest.test.ts` (the timeout)
- **issue-leerpunt/AC-8** — Given the file set of github-route/AC-20, then no line matches `mcp__github__` (outside the
  fallback of github-route/AC-17), `gh issue (create|comment|edit|close|view|list|status)` or a `gh` argument list starting
  with `'issue'`, except the allowlist of that AC. Test: `test/docs/github-route-docs.test.ts`
- **issue-leerpunt/AC-9** — Given `docs/operations/recepten.md` parsed as a table, then it holds one row each for the five
  `issue:leerpunt` forms, the search read, the view read and the no-root lesson route, each with the exact form of Reuse and
  UX, what it prints and the roles that may run it; every refusal of AC-1, AC-2 and AC-10 ends with
  `All GitHub forms: docs/operations/recepten.md.` Test: `test/docs/github-route-docs.test.ts`
- **issue-leerpunt/AC-10** (risk) — Given `issue:leerpunt` in the no-root state of github-route/AC-5, then the role gate
  refuses it with the no-root message of Reuse and UX verbatim, which names no MCP tool and no owner step; and skill
  `opleveren` names, in its cleanup step, filing each `## Lesson (to file)` section of a landed PR with
  `pnpm issue:leerpunt create <title-file> <body-file>`. Test: `test/hooks/rolhek-github-route-leerpunt.test.ts`,
  `test/docs/issue-leerpunt-opleveren-docs.test.ts`
- **issue-leerpunt/AC-11** (risk) — Given `create` or `update` with a title or body that does not follow the lesson form, then no GitHub call happens and one line
  names everything that is wrong, exit 1 (Edge cases). The body is read by `leesSjabloon` and `toetsBody` of `scripts/kit/leerpunt.mjs`, as the workflow `leerpunt` does on
  `opened` and `edited`, against `.github/ISSUE_TEMPLATE/leerpunt.yml` of the trusted base; Dutch headings and values count as their English form, and the optional `Rationale` and `Earlier`
  may be left out. `create` refuses on every problem of `toetsBody` (a required heading missing or empty, an unknown kind or place, a wrong order, a missing rationale part with `Remove or simplify`): exactly what
  that workflow would label `leerpunt-onvolledig`. `update` refuses only on a missing required heading. The title is `Lesson: ` with text after it; `update` also accepts `Leerpunt: `.
  Cases: a full English body; a full Dutch body on `update`; a body shortened under its headings on `update`; `Check: <explanation>` as place, refused on `create` and accepted on
  `update`; per required heading one body without it; title and body both wrong (one line names both); all six required headings missing with a wrong title, and a place with a long explanation: the whole line fits in 512 bytes and ends uncut; a changed `leerpunt.yml` in the worktree changes nothing; `comment` and the closings are not checked.
  Test: `test/scripts/issue-leerpunt.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A file breaks a file rule | `issue:leerpunt: <file> is not allowed (<rule>)` | exit 1 |
| Title or body does not follow the form (AC-11) | `issue:leerpunt: not the lesson form: <problem>; <problem>`; problems are `title must start with "Lesson: "` and those of `toetsBody`, each as a word and the English heading, never the value: `missing: Kind`, `empty: Cost`, `unknown value: Proposed place`, `order: Source`, `twice: Kind`, `rationale missing: Metrics` | exit 1 |
| No `leerpunt.yml` on the trusted base | `issue:leerpunt: .github/ISSUE_TEMPLATE/leerpunt.yml is not on main` | exit 1 |
| Issue 404, moved to another repository, a PR, no label or closed | `issue:leerpunt: #<n> is not an open lesson` | exit 1 |
| Duplicate target equal, 404 or not a lesson | `issue:leerpunt: #<m> is not an open lesson` | exit 1 |
| Account not in the list | `issue:leerpunt: account <id> is not in leerpunt.accounts; a closing would not count` | exit 1 |
| Evidence 404, unmerged or not in `main` | `issue:leerpunt: <reference> is not on main` | exit 1 |
| ADR on `main` whose `Status:` line is not exactly `accepted` | `issue:leerpunt: <reference> is not an accepted ADR` | exit 1 |
| The answer of a PATCH does not show the change (title, state and reason; the body is not compared) | `issue:leerpunt: failed (Error)` | exit 2 |
| A checked file differs | the no-root message of Reuse and UX (lesson in the PR body) | refusal |
| Other GitHub error or timeout | `issue:leerpunt: GitHub <status> on <METHOD> <path template>` | exit 2 |

There is no retry: a PATCH that fails after the comment was posted leaves the comment, and a second run posts it again, so check
the lesson before retrying a closing.

## Also affects

- `docs/template/specs/rolhek-lezen.md` AC-21 (the two lesson reads); `docs/framework.md`: R-ROLE-07 (the `gh issue` releases go) and the final R-SEC-09 wording (ADR 0120 point 9).
- `rails/hooks/lib/rolhek.mjs` (the `gh issue` releases, the refusal messages of row c, `KIT_SCRIPTS`,
  `NETWERK_EIGEN_REGEL`); `.claude/settings.json`; `mcpLezen` (issue tools); `package.json`.
- Texts: skill `opleveren` `:121`–`:139` and its cleanup step (filing `## Lesson (to file)` after landing), `docs/operations/recepten.md:39`–`:41`, `docs/ENVIRONMENT.md`,
  `docs/operations/agent-doorloop.md:502`, `docs/operations/st-09-praktijkproef.md:137`–`:138`.
- Specs with their tests: `leerlus` AC-7, `leerlus-bewijs` AC-11 to AC-15 (`test/rails/leerpunt-settings.test.ts`,
  `test/hooks/rolhek-leerpunt-bijwerken.test.ts`); `Revised:` lines on ADR 0078, 0101, 0109.

Ticket 69 (AC-11): `scripts/kit/issue-leerpunt.mjs`; the title and body in the fixture of `test/scripts/issue-leerpunt.test.ts`; the rows create and update of the card. The skill `opleveren` no longer holds the list of
headings (retro/AC-14).

## Out of scope

- The CI job `leerpunt-check`, which uses GraphQL with the workflow token; setting other labels.

## Test plan

1. Depends on the measurement PR of spec github-route (POST `issues`, comments, PATCH with `state_reason: duplicate`).
2. Stub `scripts/kit/issue-leerpunt.mjs` with its final signature before the tests; the tester writes AC-1 and AC-2 first;
   script tests use a stubbed `gh` on `PATH`, no network.
3. The PR is opened with `pr:create` through the branch fallback of spec github-route (it changes `scripts/kit/`).

## Open questions

- **OV-1 ✅ decided** — Own spec for build PR c (owner, 2026-12-18); no label setting besides `leerpunt` at creation.
- **OV-2 ✅ decided** — In the no-root state the lesson goes into the PR body and is filed after landing; no MCP, no owner
  step (owner, 2026-12-18).
- **OV-3 ✅ decided** — How strict AC-11 is (main session, 24 December 2026; the owner accepts by landing). Measured on 24 December 2026 on the 33 open lessons (21 with a Dutch title): none lacks a required heading, all titles fit, 8 have an explanation behind the place (`Check: …`)
  and 1 an empty template SHA. `create` gives the full verdict of the workflow check, because step 8 no longer lists the kinds and places; `update` looks only at missing headings, so those 9 can still be updated.
