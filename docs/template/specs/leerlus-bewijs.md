---
status: approved # #538
namespace: leerlus-bewijs
---

# Learning loop with evidence (step 2)

## Goal

A lesson only closes with evidence that the lesson sticks, and every lesson issue matches the template, whoever or whatever
created it. Decision: [ADR 0078](../adr/0078-leerlus-met-bewijs.md); step 1 is [leerlus](leerlus.md).

**Test against framework §1.** Trigger: reassessment of 4 November 2026. Baseline on main `30cc352`: 34 closed
lessons, 0 with tested closing evidence; 4 of 40 issues without the template; 16 of 40 created outside the role gate (MCP and Codex);
fixes that themselves produced a new lesson: #424 → #432, #411 → #444, #317 → #334.

Changed by spec [leerpunt-bewijs-weg](leerpunt-bewijs-weg.md) (2026-12-22): the CI job `leerpunt-bewijs` is removed. The section
`## Lesson`, the issue check and the write routes stay; what is below about the job is history.

This is critical work (every ADR, `.github/`, skills; R-WORK-05): this decision PR contains the ADR and the spec; the build follows in its own PR
once this one is on main.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| main session | writes the section `## Lesson` in a PR that closes a lesson; files lessons via `gh` or, in the cloud, via the MCP tool for issues | write anything via MCP other than a lesson issue in the template repo |
| reviewer | checks for `geen test: <reden>` whether the reason holds, and reports that as a finding | file or close anything (unchanged) |
| workflow `leerpunt-check` | sets or removes the labels `leerpunt-onvolledig` and `leerpunt-zonder-bewijs`, with one comment | close, reopen, edit the body |
| owner | creates the two labels, merges a change to the workflow file (`.github/**` is a protected path; there is no GitHub App any more, ADR 0093), merges PRs with `geen test` | — |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no HTTP route.

## Integration

n/a — no external service.

## Copy the shape of

n/a for `docs/gouden-pad.md` (no resource); rail work follows existing shapes:

- `.github/workflows/ci.yml` — shape of a workflow under `pull_request` with `permissions: read-all`. The evidence job gets its own
  workflow leerpunt-bewijs (types opened, synchronize, reopened, edited; own concurrency group), so that an edited
  description does not abort the whole CI or set mandatory checks to `skipped`. The script comes via a separate checkout of main.
  A PR that changes that workflow file runs its own version under `pull_request`; only the diff guard (which then sets
  the verdict `agent-merge` to no) and the owner review catch that
- `test/rails/leerpunt-sjabloon.test.ts` — reads the template rule-based without a YAML dependency; the new body parser reuses that reader
- `scripts/kit/kooi.mjs` — if the script runs outside CI (an agent or pre-push), both evidence runs go through `inKooi`
  (R-TOOL-03: a worktree is no boundary). In CI the throwaway runner is the boundary, as for every test from a PR; the
  base copy lives in its own temporary folder

## Reuse and UX

- Existing parts: issue form `leerpunt.yml` as the only source of headings and choices; `gh` in CI with `GITHUB_TOKEN`; vitest.
  No new dependency.
- Section in the PR description, verbatim, one block per closed lesson:

  ```text
  ## Lesson

  - #<nr>: step <Type|Check|Golden path or generator>; evidence <test path>
  - #<nr>: step <Type|Check|Golden path or generator>; evidence no test: <reason with an integration or e2e test>
  - #<nr>: step <Skill|Path rule|AGENTS.md>; evidence baseline: without <a>/<n>, with <b>/<b> (<model>)
  - #<nr>: step <Skill|Path rule|AGENTS.md>; evidence no baseline: <reason>
  ```

  The last two forms and the block `### Scenario #<nr>` are in spec [gedragsbaseline](gedragsbaseline.md) (ADR 0107).

- Comment from the workflow with `leerpunt-onvolledig`, verbatim the first line: `Dit leerpunt volgt het sjabloon niet:`,
  then one line per error (`missing: <kop>`, `empty: <kop>`, `unknown value for <kop>`, `order: <kop>`; never the submitted value, spec [outside-text](outside-text.md)),
  and per choice field with an unknown value one line `For <kop> choose exactly one of: <opties>; put an explanation under
  Bron or Onderbouwing, not after the value.` (lesson #759).
- Comment with `leerpunt-zonder-bewijs`, verbatim: `Closed without closing evidence (ADR 0078): no merged PR with a section Leerpunt for this issue and no comment "achterhaald: <reden>".`
- The workflow writes at most one comment per kind per issue; on a later error it updates that comment.
- Focus order and keyboard: n/a — no own UI.

## Acceptance criteria

- **leerlus-bewijs/AC-1** — Withdrawn by ADR 0078 (revision of 2026-12-22: the job `leerpunt-bewijs` is removed, spec leerpunt-bewijs-weg). Was: Which issues a PR closes comes from GitHub itself (GraphQL `closingIssuesReferences`), so every
  closing keyword GitHub knows (close, closes, closed, fix, fixes, fixed, resolve, resolves, resolved, with or without a
  colon) and a manual link count. A PR that closes an issue with label `leerpunt` this way, without a line `- #n:` in the section `## Leerpunt`, turns the job `leerpunt-bewijs` red with a message naming the missing
  number. A PR without such a reference and without a line in `## Leerpunt` lets the job pass without running anything; a
  line for an issue the PR does not close turns the job red with the way out `Closes #<nr>` (lesson #717). Test:
  `test/scripts/leerpunt-bewijs.test.ts` (withdrawn)
- **leerlus-bewijs/AC-2** — Withdrawn by ADR 0078 (revision of 2026-12-22: the job `leerpunt-bewijs` is removed, spec leerpunt-bewijs-weg). Was: With `bewijs <testpad>`: the path must be in the PR's diff as an added or changed
  `*.test.ts(x)` file outside `*.int.test.ts` and `e2e/`, or for step Type as `*.test-d.ts`. Otherwise red.
  Test: `test/scripts/leerpunt-bewijs.test.ts` (withdrawn)
- **leerlus-bewijs/AC-3** — Withdrawn by ADR 0078 (revision of 2026-12-22: the job `leerpunt-bewijs` is removed, spec leerpunt-bewijs-weg). Was: The evidence file runs in a temporary copy of the base (merge base) with only that file
  from the head and must fail there on at least one assertion (vitest result `failed` with an assertion error, not a load or
  import error); it runs on the head and must pass. For step Type: `vitest --typecheck` on the `*.test-d.ts` file fails
  on the base and passes on the head. If it passes on the base, fails there only on loading, or fails on the head: red
  with both results. The PR code runs without a token: a preparatory step with a read-only token fetches the closed
  issues with their labels and puts them, with the description from the event payload, in a file; after that no `GH_TOKEN`,
  `GITHUB_TOKEN` or secret in the env of workflow, job or evidence step, and no `with: token` on checkout
  (`persist-credentials: false`). The token is only in the env of that preparatory step. The base run installs from the base's lockfile, the head run from the head's, both with
  `--ignore-scripts`. A test reads the workflow file and fails on a token in the env of workflow, job or an evidence step, or in `with: token`. Fixtures: a test that also passes on the base, and a test that fails on the base
  only on an import, both turn the job red. Test: `test/scripts/leerpunt-bewijs.test.ts` (withdrawn)
- **leerlus-bewijs/AC-4** — Withdrawn by ADR 0078 (revision of 2026-12-22: the job `leerpunt-bewijs` is removed, spec leerpunt-bewijs-weg). Was: Changed by ADR 0107 (spec gedragsbaseline AC-5): `geen test: <reden>` is only valid with an
  integration or e2e test from the diff, with a non-empty reason; for step Skill, Padregel or AGENTS.md the evidence is
  `baseline:` or `geen baseline: <reden>` and `geen test:` is red. Was: "`geen test: <reden>` is only valid for step
  Skill, Padregel or AGENTS.md, or with an integration or e2e test, with a non-empty reason". Otherwise unchanged: with a non-empty reason; then the job passes and the agent-merge verdict (`diff-guard.mjs`,
  read by `pr-merge.mjs`) gives `nee` with reason `leerpunt zonder test`. With another step or an empty reason: red. The job also
  runs on `pull_request` type `edited`. Because the diff guard does not run on `edited`, `pr-merge.mjs` reads the description itself at
  the moment of merging with the same parser of `## Leerpunt` as `leerpunt-bewijs.mjs`, and refuses on `geen test:`, even if
  the verdict was `ja` before. The reverse (later `bewijs <pad>`) keeps the verdict at `nee` until the next push: safe. Test: description changed after the verdict
  from `bewijs <pad>` to `geen test: …` gives a refusal.
  Withdrawn for the diff guard and the merge script by ADR 0089 point 5 (ADR 0078 Revised #696): the owner merges as
  agreed; the job stays as above. Test: `test/scripts/leerpunt-bewijs.test.ts` (withdrawn)
- **leerlus-bewijs/AC-5** — The workflow `leerpunt-check` on `issues` (opened, edited, labeled, reopened) checks an issue with label
  `leerpunt` against `leerpunt.yml`: every heading present and in order, mandatory fields not empty (`_No response_` counts as empty),
  `Kind` and `Proposed place` exactly one option. On errors: label `leerpunt-onvolledig` and the comment from "Reuse and UX";
  without errors: label removed. Table test per error with real bodies, also #424, #487, #500 and #504 as shape.
  Test: `test/scripts/leerpunt-check.test.ts`
- **leerlus-bewijs/AC-6** — On `closed` of a lesson: without a merged PR that closes the issue (GraphQL
  `closedByPullRequestsReferences`) and has a section `## Leerpunt` with that number, and without a comment starting with
  `achterhaald:` from an owner account (AC-22), the workflow sets
  `leerpunt-zonder-bewijs` with the comment. On `reopened`, or on a valid `achterhaald:` comment after closing
  (`issue_comment`), it removes the label. An `achterhaald:` from another author does not count. Changed by ADR 0101
  (Revised 2026-11-24): was "from an author with `author_association` OWNER, MEMBER or COLLABORATOR". Test:
  `test/scripts/leerpunt-check.test.ts`, `test/scripts/leerpunt-eigenaar.test.ts`
- **leerlus-bewijs/AC-7** — Changed by spec leerpunt-bewijs-weg: only `leerpunt.yml`; the part about the job `leerpunt-bewijs`
  is gone. The workflow has `issues: write` and `pull-requests: read` and nothing else, no `env` at workflow or job level, and
  a checkout without `token:` and with `persist-credentials: false`. A test reads the file and fails on any other permission, on
  any call that closes, reopens or edits the body, and on any `${{ github.event.* }}` in a `run:` line (issue body only via
  `env` or a file). Test: `test/rails/leerpunt-workflow.test.ts`
- **leerlus-bewijs/AC-8** — Changed by retro/AC-14: the write path and the line form are on the recipe card and in the PR template, step 8 names `## Lesson`. Was: The skill `opleveren` step 8 names the MCP write path for the cloud (creating with label
  `leerpunt` and the same body, template repo only; since ADR 0101 also updating, closing as duplicate and labels according to
  AC-14; was "creating only") and the section `## Lesson`; `.github/pull_request_template.md` has the
  section `## Lesson` with the line form. `docs/framework.md` R-SEC-09, R-ROLE-12 and R-WORK-13, `AGENTS.md` (rule on external
  services) and `CLAUDE.md` ("MCP alleen read-only") name the exception with ADR 0078. The role gate keeps asking on the MCP issue tool
  (ask); `mcpLezen` in `.claude/gates.json` does not change. Test: `test/rails/opleveren-skill.test.ts`
- **leerlus-bewijs/AC-9** — The pre-sorting is a prompt in `docs/operations/leerpunten-voorsorteren.md`, without
  a reference to an expansion stop, and names the labels `leerpunt-onvolledig` and `leerpunt-zonder-bewijs` as their own bin.
  Test: `test/rails/leerpunt-sjabloon.test.ts`
- **leerlus-bewijs/AC-10** — Spec `leerlus.md` gets `status: gebouwd # #312`; the ST-09 protocol counts "opgepakt" as
  closed with closing evidence or obsolete (ADR 0078 point 6). Test: `test/rails/leerpunt-sjabloon.test.ts`
Revised 2026-12-23 ([issue-leerpunt](issue-leerpunt.md), ADR 0120 point 8): the `gh issue` forms and the MCP issue tools of
AC-11, AC-12 and AC-14 to AC-19 are refused for every role; the same actions run as `pnpm issue:leerpunt`, and the allow rules
of AC-12 are gone.

- **leerlus-bewijs/AC-11** — Changed by ADR 0109 (AC-16): `gh issue close <nr>` may also have exactly one `--reason
  completed` instead of `--duplicate-of`; every other value of `--reason`/`-r` stays ask. Otherwise unchanged:
  Updating and closing in the role gate (ADR 0101 point 5). Valid forms for the main session, on which
  the role gate gives no ask and no deny: `gh issue comment <nr>` with only `--body-file`/`-F <pad>`; `gh issue edit <nr>`
  with only `--title`/`-t` and `--body-file`/`-F` (at least one); `gh issue close <nr>` with only `--duplicate-of <getal>`.
  In all three `--repo`/`-R` appears exactly once, equal to `template.repository` (case-insensitive), and exactly
  one positional number as the number. The check runs over all raw words after `gh`, also before `issue`; `--opt=waarde` and
  clustered short forms (`-Ff.md`, `-tTitel`) count too. Ask on: another or missing repo, `GH_REPO`/`GH_HOST` in the
  command, command substitution, `--body`/`-b`, `--editor`/`-e`, `--web`/`-w`, `--reason`/`-r`, `--comment`/`-c`,
  `--edit-last`, `--delete-last`, `--create-if-none`, `--body-file -` (stdin), a URL as the number or as the value of
  `--duplicate-of` (gh then follows the repo from the URL), `--`, a missing or second number, or any other option; if
  `template.repository` is missing, ask. `reopen`, `delete`, `transfer`, `lock`, `unlock`, `pin`, `unpin` and `develop` are ask for the
  main session. A label option on `edit` stays deny for every role (R-ROLE-08, unchanged). A subagent stays deny on
  every writing `gh issue` (R-ROLE-07, unchanged). The role gate itself gives no allow: only the form
  from AC-12 goes through without a prompt. Changes leerlus/AC-7 for the main session (see Also affects). Table test per form. Test:
  `test/hooks/rolhek-leerpunt-bijwerken.test.ts`
- **leerlus-bewijs/AC-12** — `.claude/settings.json` has under `permissions.allow` exactly these three rules next to the
  existing one for `gh issue create`: `Bash(gh issue comment --repo <template.repository> *)`,
  `Bash(gh issue edit --repo <template.repository> *)` and `Bash(gh issue close --repo <template.repository> *)`, with the repo
  from `.claude/gates.json`. The form to use is therefore `gh issue <actie> --repo <repo> <nr> …`; with `-R`, another repo or
  without a repo no allow rule covers the command. A test reads both files and fails on another repo, a missing
  rule, or a rule that covers `-R`, another repo or a command without a repo. Test:
  `test/rails/leerpunt-bijwerken-settings.test.ts`
- **leerlus-bewijs/AC-13** — Closing as duplicate counts as evidence (ADR 0101 point 2). The close reason comes from the payload
  (`issue.state_reason`, also on `issue_comment`). With reason `duplicate` and a comment starting with `duplicaat van #<nr>`,
  from an owner account (AC-22; was: `author_association` OWNER, MEMBER or COLLABORATOR), where `#<nr>` is another issue (not a PR) with label
  `leerpunt`, the closing counts as evidence, just like a valid `achterhaald:`: the workflow does not set
  `leerpunt-zonder-bewijs` and removes it if it was already there (also on `issue_comment` after closing). The target comes from
  REST `repos/<repo>/issues/<nr>` (labels and the field `pull_request`); an error 404, or 410 for a deleted issue, counts as "does not exist". Does not count: another
  close reason, a comment from another author, a reference to itself, a target without label `leerpunt`, a
  target that is a PR or does not exist; then the label stays as in AC-6, without the job crashing. Table test. Test:
  `test/scripts/leerpunt-duplicaat.test.ts`, `test/scripts/leerpunt-doel-ontbreekt.test.ts`
- **leerlus-bewijs/AC-14** — Changed by retro/AC-14: step 8 keeps the search and the outcomes; the target check and the forms are on the recipe card and in the script. Was: The skill `opleveren` step 8 names, before filing, the search for affected open lessons
  (`gh issue list … --label leerpunt --state open --search`) and per affected lesson the three outcomes `opgelost` (via
  `Closes #<nr>` and `## Lesson`, already in the PR), `deels` and `zelfde les opnieuw`, with the closing line "no open lesson touched"; the
  target check before every write action (`gh issue view <nr> … --json labels`); the three gh forms in the form from AC-12; for a
  duplicate first `gh issue comment` with `duplicaat van #<nr>` and then `gh issue close --duplicate-of`; and in the cloud the
  MCP issue tool for the same actions plus labels, never `leerpunt`, `leerpunt-onvolledig` or `leerpunt-zonder-bewijs`. Because
  step 8 runs after the merge, CI loop until green step 1 also names the search before opening the PR, with `Closes #<nr>` and
  `## Lesson` for a resolved lesson, only in the template: in an app never a closing keyword (`#<nr>` points there
  to an app issue), the outcome is `deels` or a comment (ADR 0101 point 6, Revised). Test: `test/rails/leerpunt-bijwerken-docs.test.ts`
- **leerlus-bewijs/AC-15** — Changed by ADR 0109 (AC-21): `AGENTS.md` says "sluiten" instead of "sluiten als
  duplicaat"; the reference to 0101 stays. Otherwise unchanged: `docs/framework.md` R-WORK-13, R-ROLE-07, R-ROLE-12 and R-SEC-09 and `AGENTS.md` (rule on external
  services) name updating and closing as duplicate with ADR 0101; `docs/app-naslag.md` names 0101 at the
  fork (it held allow rules until issue-leerpunt/AC-1; the text was on the page of the old route until ADR 0133). A test looks for the reference to 0101 in each file. Test: `test/rails/leerpunt-bijwerken-docs.test.ts`
- **leerlus-bewijs/AC-16** — Closing as resolved in the role gate (ADR 0109 point 3). `gh issue close <nr>` with exactly one
  `--reason completed` (also `--reason=completed`, `-r completed`, `-rcompleted`, `-r=completed`) and otherwise only
  `--repo`/`-R` is a valid form for the main session (no ask, no deny), with the same requirements as AC-11: `--repo`/`-R`
  exactly once equal to `template.repository` (case-insensitive), exactly one positional number, check over all
  raw words after `gh`, no `GH_REPO`/`GH_HOST`, no command substitution, no `--`. Ask on: `--reason` with another
  value (`"not planned"`, `not_planned`, `Completed`, empty), `--reason` twice, `--reason` together with `--duplicate-of`,
  `--comment`/`-c` (also next to `--reason completed`), a URL or second number, another or missing repo, and any other
  option. `reopen` stays ask; a subagent stays deny (R-ROLE-07). The existing rows of AC-11 keep applying, except the
  row `close: -r` (`-r completed`), which goes from ask to valid; the rows `close: zonder --duplicate-of` and `close:
  --reason` (`"not planned"`) stay ask. For the builder: `-r` must be in `GH_KORT` as `--reason`. Test:
  `test/hooks/rolhek-leerpunt-bijwerken.test.ts`
- **leerlus-bewijs/AC-17** — Changed by retro/AC-14: step 8 only says that not planned and reopening are for the owner; `completed` is on the recipe card. Was: Cloud (ADR 0109 point 3). The role gate keeps asking (ask) on `mcp__github__issue_write` and
  `mcp__github__add_issue_comment` for the main session and refusing for a subagent; `mcpLezen` in
  `.claude/gates.json` does not change. The skill `opleveren` step 8 says that the main session, with the MCP issue tool, sets the state `closed` on a
  lesson only with `state_reason` `completed` (after the comment from AC-18) or `duplicate`, and never
  `not_planned` or reopening (`state` `open`), and that in the cloud every MCP write action (comment, closing) is a
  permission prompt for the owner: without someone watching, this route stands still (like OV-4). Test: `test/hooks/rolhek-leerpunt-bijwerken.test.ts` (ask and deny),
  `test/rails/leerpunt-bijwerken-docs.test.ts` (skill text)
- **leerlus-bewijs/AC-18** — Changed by retro/AC-14: step 8 names the outcome and `deels` without a valid reference; the form, the posted comment and the references are on the recipe card. Was: Order and text (ADR 0109 points 1 and 2). The skill `opleveren` step 8 names the outcome
  "opgelost op main" with, in this order: the target check `gh issue view <nr> --repo <repo> --json labels,state,url` (label
  `leerpunt`, otherwise stop), then `gh issue comment --repo <repo> <nr> --body-file <pad>` with a text starting with
  `opgelost: ` followed by a comma-separated list of one or more references in the forms from AC-20 (`#<nr>` of
  a merged PR to `main`, a commit SHA on `main`, `ADR <nnnn>` of an accepted ADR on `main`), then `gh issue
  close --repo <repo> <nr> --reason completed`. Every reference in the list must be valid; if one is invalid or one is
  not yet on `main`, no closing but `deels`. It also says that not planned, obsolete and reopening stay with the owner.
  `docs/framework.md` R-ROLE-12, R-SEC-09 and R-WORK-13 name closing as resolved with a reference and ADR 0109. A test looks
  in the skill for the three commands in that order and `opgelost: `, and in each rule for the reference to 0109. Test:
  `test/rails/leerpunt-bijwerken-docs.test.ts`
- **leerlus-bewijs/AC-19** — Settings (ADR 0109 point 3). The existing allow rule `Bash(gh issue close --repo
  <template.repository> *)` from AC-12 covers the form `gh issue close --repo <repo> <nr> --reason completed`; `.claude/settings.json`
  does not change and keeps exactly four `gh issue` rules. The test gets a row that records this for this form, next to the
  row for `--duplicate-of`. Test: `test/rails/leerpunt-bijwerken-settings.test.ts`
- **leerlus-bewijs/AC-20** — Issue check (ADR 0109 Consequences, OV-5). An own branch in `scripts/kit/leerpunt-check.mjs`, which
  only runs with `issue.state_reason` `completed` and after `sluitOordeel`; AC-6 and AC-13 stay unchanged, except for the author filter (AC-22). The branch reads
  the current comments and looks for a comment matching `opgelost:` case-insensitively with leading whitespace allowed
  (like `DUPLICAAT`), from an owner account (AC-22; was: `author_association` OWNER, MEMBER or COLLABORATOR). After `opgelost:` follows a
  comma-separated list of one or more references, each exactly one of: `#<cijfers>` (PR), 7 to 40 lowercase
  hexadecimal characters (commit), `ADR <4 cijfers>` (ADR); any other form is invalid. Whitespace around a comma and at the
  end is allowed; other text after the list (`opgelost: #834 (fix rolhek)`) makes the comment invalid. One exception: the closing line that a
  cloud session gets added to every comment, `---` and on the next line `_Generated by [Claude Code](https://claude.ai/code)_`, after an
  empty line and at the very end, does not count as text. Any other form of that line still makes the comment invalid. The closing counts as evidence, just like
  a valid `achterhaald:` (AC-6), only if **all** references are valid: a `#<nr>` merged via REST
  `repos/<repo>/pulls/<nr>` (`merged` true) with the repo's default branch as base; commit and ADR the
  check tests on form only. Then the workflow does not set `leerpunt-zonder-bewijs` and removes it if it was already there (also on
  `issue_comment` after closing). Does not count: another close reason, another author (also a bot with NONE), an empty
  list, one invalid reference in the list, a `#<nr>` that is not merged, has another base, is an issue or does not
  exist (404/410); then the label stays as in AC-6, without the job crashing. Table test. Test: `test/scripts/leerpunt-opgelost.test.ts`,
  `test/scripts/leerpunt-opgelost-footer.test.ts`
- **leerlus-bewijs/AC-21** — `AGENTS.md` (ADR 0109, OV-6). In the rule on external services the exception for
  lessons reads verbatim "een leerpunt-issue (aanmaken, bijwerken, sluiten)"; "sluiten als duplicaat" no longer appears in `AGENTS.md`,
  and the reference to ADR 0101 stays. A test reads `AGENTS.md` and fails on the old text or if the new one
  is missing. Test: `test/rails/leerpunt-bijwerken-docs.test.ts`
- **leerlus-bewijs/AC-22** — Owner accounts only (ADR 0101, Revised 2026-11-24; owner, 24 November 2026).
  `.claude/gates.json` has its own top-level key, `leerpunt.accounts`: a list of
  `{ "id": <getal>, "login": "<naam>" }`, in the template `[{ "id": 282014853, "login": "BramLambertJansen" },
  { "id": 194213038, "login": "Jan-Bramsen" }]`. The fixed GitHub id decides; the login is only a reading aid (a login can be
  renamed and claimed again). `onderhoud` keeps exactly one key. A comment `achterhaald:` (AC-6),
  `duplicaat van #<nr>` (AC-13) or `opgelost:` (AC-20) only counts if the comment's `user.id` is in that list;
  `author_association` no longer decides (a COLLABORATOR, MEMBER or OWNER outside the list does not count, not even with a
  login from the list but another id). `sluitBron` carries `user.id`; only `main()` reads the list from
  `.claude/gates.json`, next to `onderhoudRepo`, and passes it as a field of the source to the pure functions. If the list is missing,
  empty, or an element is not an object with a positive integer as `id`, no comment counts (fail
  closed): the label stays as in AC-6, without the job crashing. `check-docs` checks the form of `leerpunt.accounts` if
  it exists; `pnpm app:init` leaves the key in place (in an app the check does not run). Table test per kind of comment with an id
  in the list, another id with COLLABORATOR, a login from the list with another id, a missing `user.id`, and a
  missing, empty or invalid list, plus rows for the form rule of `check-docs` (valid list green; no list,
  element without an integer as `id` or with another key red). Test: `test/scripts/leerpunt-eigenaar.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| PR closes two lessons | Two lines in `## Leerpunt` | n/a |
| Line in `## Leerpunt` for an issue the PR does not close (no closing keyword or link) | No check reports it (spec leerpunt-bewijs-weg): the issue stays open after the merge and the main session closes it with `opgelost: #<nr>` (AC-20) | n/a |
| One test proves two lessons | The same path on two lines is allowed | n/a |
| Lesson closed via a commit on main without a PR | No closing evidence: label `leerpunt-zonder-bewijs` | n/a |
| Issue without label `leerpunt` | The workflow does nothing | n/a |
| Issue in an app repo (via template merge) | Workflow only runs if `github.repository` equals `onderhoud.repository` | n/a |
| Body filled in by the GitHub form | Same headings; `_No response_` for `eerder` is fine | n/a |
| Lesson closed before the build | Not reassessed (ADR 0078, Consequences) | n/a |
| `gh issue edit <nr>` with a number that is a PR | The role gate does not see the difference; the target check (ADR 0101 point 4) is the brake; labels stay deny | n/a |
| Duplicate refers to a closed lesson | Counts; the target must be a lesson, open or closed | n/a |
| Duplicate comment placed before closing | Counts; the check reads all comments on `closed` | n/a |
| Duplicate comment refers to a PR or a non-existent number | Does not count; label as in AC-6, the job stays green | n/a |
| Duplicate closed via MCP in the cloud | Counts only if the comment author is OWNER, MEMBER or COLLABORATOR; after the merge one trial (ADR 0101) | n/a |
| Lesson resolved by an ADR or PR on main without `Closes #<nr>` (#830: ADR 0100 and #834) | Comment `opgelost: ADR 0100, #834`, then `--reason completed` (ADR 0109); counts only if both references are valid (AC-20) | n/a |
| `opgelost:` comment without a reference, with one invalid reference in the list, or a reference not yet on main | Do not close; comment `deels` (ADR 0101 point 6); if it happens anyway, it does not count as evidence (AC-20); the role gate does not see the content | n/a |
| Closed as completed without an `opgelost:` comment | Label `leerpunt-zonder-bewijs` (AC-6) | n/a |
| `opgelost:` comment edited or deleted afterwards | The check reads the current comments on the next run (`closed`, `issue_comment`); if no valid one remains, the label stays or comes as in AC-6 | n/a |
| `opgelost: #<nr>` where `#<nr>` is an issue, not a PR | REST `pulls/<nr>` gives 404: does not count | n/a |
| `opgelost:` comment from a bot (`author_association` NONE) | Does not count | n/a |
| `gh issue close <nr> --reason completed` on a number that is a PR | The role gate does not see the difference; the target check is the brake (ADR 0101 point 4) | n/a |
| Closed with `opgelost:` but the reason is `not planned` | Does not count as evidence; label as in AC-6 | n/a |

## Also affects

- AC-22 (owner accounts): `.claude/gates.json` (key `leerpunt.accounts`), `scripts/kit/leerpunt-check.mjs`,
  `scripts/kit/leerpunt.mjs` (`sluitOordeel`), `scripts/kit/check-docs.mjs` (form of the key). Existing tests that change
  along because the author now counts by id instead of by `author_association` (R-TEST-02, reason in the PR):
  `test/scripts/leerpunt-check.test.ts`, `test/scripts/leerpunt-duplicaat.test.ts`, `test/scripts/leerpunt-opgelost.test.ts`;
  a row in which a COLLABORATOR counted flips or gets an id from the list.
- New: `scripts/kit/leerpunt-bewijs.mjs` (withdrawn), `scripts/kit/leerpunt-check.mjs` (shared template reader), job in
  own workflow `leerpunt-bewijs.yml`, workflow `.github/workflows/leerpunt.yml`, `docs/operations/leerpunten-voorsorteren.md`.
- Changed: `.claude/skills/opleveren/SKILL.md` (withdrawn), `.github/pull_request_template.md`, `docs/framework.md` (R-SEC-09, R-ROLE-12,
  R-WORK-13), `AGENTS.md`, `CLAUDE.md`, `docs/operations/st-09-praktijkproef.md`, `scripts/kit/diff-guard.mjs` and
  `scripts/kit/pr-merge.mjs` (AC-4), `docs/template/specs/leerlus.md`, `docs/nieuwe-app.md` (ruleset list) and
  `test/scripts/github-ruleset.test.ts`: `leerpunt-bewijs` added, and the job of `leerpunt.yml` (on `issues`, not a PR check) as
  an exception to "every workflow job is in requiredChecks"; that changes an existing test, with the reason in the build PR.
- AC-11 to AC-15 (ADR 0101): `rails/hooks/lib/rolhek.mjs`, `.claude/settings.json`, `scripts/kit/leerpunt-check.mjs`,
  `.claude/skills/opleveren/SKILL.md` (withdrawn), `docs/framework.md`, `AGENTS.md`, `docs/nieuwe-app.md`. AC-11 changes the behaviour
  that `docs/template/specs/leerlus.md` AC-7 and `test/hooks/rolhek-leerpunt.test.ts` (the row "voor de hoofdsessie verandert
  niets" for comment, edit, close and the other write actions) record: that existing test changes along, with the reason in the PR
  (R-TEST-02), and leerlus/AC-7 refers to AC-11. For the same reason `test/hooks/rolhek-label.test.ts` (an edit
  without a label now tests with `--repo`) and `test/rails/opleveren-skill.test.ts` change (leerlus-bewijs/AC-8: the MCP tool does more than
  creating only).
- AC-16 to AC-21 (ADR 0109): `rails/hooks/lib/rolhek.mjs`, `scripts/kit/leerpunt-check.mjs`,
  `.claude/skills/opleveren/SKILL.md` (withdrawn), `docs/framework.md`, `AGENTS.md`; not `.claude/settings.json` (AC-19). AC-21
  changes the AGENTS.md check of AC-15 in `test/rails/leerpunt-bijwerken-docs.test.ts` (the expectation `/duplicaat/i` on the
  AGENTS line): it changes along, with the reason in the PR (R-TEST-02). AC-16 changes the row `close: -r` (`-r completed`) in
  `test/hooks/rolhek-leerpunt-bijwerken.test.ts` from ask to valid, with the reason in the PR (R-TEST-02). AC-6 and AC-13 stay
  unchanged.
- Mandatory check: `leerpunt-bewijs` in the ruleset (`scripts/github-ruleset.sh`) and `requiredChecks` in `.claude/decisions.json`.
- After the merge: the routine "Leerpunten voorsorteren" refers to the file from AC-9.

## Out of scope

Repetitions and clusters in the pre-sorting (proposal V3) and measurement from GitHub for costs (V4): later, separately. Reassessing existing
closed lessons. Letting the workflow close or reopen. A private channel for rail gaps (ADR 0078 point 7).

## Test plan

Phase 1. The tester writes before the build, red on assertions:

- `test/scripts/leerpunt-bewijs.test.ts` (withdrawn) — AC-1 to AC-4 with PR descriptions and diffs as a table; AC-3 with a fixture repo
  in a temporary folder: one test that fails on the base (valid), one that passes on both (red).
- `test/scripts/leerpunt-check.test.ts` — AC-5 and AC-6 with real issue bodies as a table.
- `test/rails/leerpunt-workflow.test.ts` — AC-7.
- Extend (add to) `test/rails/opleveren-skill.test.ts` and `test/rails/leerpunt-sjabloon.test.ts` — AC-8 to AC-10.

ADR 0101, risk work (role gate): the tester writes before the build, red on assertions, in new files:

- `test/hooks/rolhek-leerpunt-bijwerken.test.ts` (new) — AC-11, table per form, role and reason.
- `test/rails/leerpunt-bijwerken-settings.test.ts` (new) — AC-12, with negative rows.
- `test/scripts/leerpunt-duplicaat.test.ts` (new) — AC-13, table with issues, comments, close reasons and targets.
- `test/rails/leerpunt-bijwerken-docs.test.ts` — AC-14 and AC-15.

ADR 0109, risk work (role gate): the tester writes before the build, red on assertions:

- Extend `test/hooks/rolhek-leerpunt-bijwerken.test.ts` — AC-16 and AC-17, table per form, role and reason.
- Extend `test/rails/leerpunt-bijwerken-settings.test.ts` — AC-19.
- Extend `test/rails/leerpunt-bijwerken-docs.test.ts` — AC-17 (skill text), AC-18 and AC-21.
- `test/scripts/leerpunt-opgelost.test.ts` (new) — AC-20, table with close reasons, authors, references and PR targets.

Manually after the merge: file one trial lesson with an empty heading and see that the label and the comment come; then close it
as obsolete.

## Open questions

- **OV-1 ✅ decided** — V1, V2 and V5 together; public lessons are fine (owner, 4 November 2026).
- **OV-2** — Where does the evidence run? Options: a job in `guard.yml` (`pull_request_target`), a job in `ci.yml`
  (`pull_request`), an own workflow. Recommendation: an own workflow under `pull_request` with `edited` and an own
  concurrency group, the script from main and no token for the PR code. Under `pull_request_target` code from the PR would run with the
  permissions of the base; in `ci.yml` `edited` would restart the whole CI (spec reviews, 4 November 2026).
- **OV-3** — Who may write `achterhaald:`? Recommendation: only authors with write access (OWNER, MEMBER, COLLABORATOR),
  so the owner and the main session via its token, with a reference to the file or the PR that made the lesson redundant;
  the pre-sorting shows these closings.
- **OV-4** — May the role gate let the MCP issue tool through? Recommendation: no, stay ask until a separate decision with a table test.
- **OV-5 ✅ decided** — The issue check accepts a closing with `opgelost: <verwijzing>` as evidence, as in AC-20: a merged
  PR tested via REST, SHA and ADR on form (owner, 24 November 2026).
- **OV-6 ✅ decided** — `AGENTS.md` (rule on external services): "sluiten als duplicaat" becomes "sluiten" (AC-21; owner,
  24 November 2026).
