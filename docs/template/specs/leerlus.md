---
status: approved # #538
namespace: leerlus
---

# Learning loop: lessons from apps back to the template (step 1)

## Goal

A lesson from building an app ends up as an issue with label `leerpunt` in the template repo, with a reproduction and
without app data, so that the owner can pick it up and the next app benefits from it, without always-loaded prose growing.

**Check against framework §1 (P1, points 5 and 9).** Trigger: ST09-08, ST09-09 and ST09-11 in
[the ST-09 protocol](../../operations/st-09-praktijkproef.md) ask that template findings come back, but there is no fixed
channel; the closing question of `opleveren` has no follow-up. Baseline: zero template improvements brought back from apps.
Decision: [ADR 0059](../adr/0059-leerlus-van-app-naar-template.md) (owner, 2026-10-27). No new roadmap item: carried out within ST-09.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| main session (app or template) | collects the signal moments of the session in the closing step, decides per lesson whether it is generic or app-specific, files a generic lesson with `gh issue create` and shows the text in the final report | create an issue without asking in another repo or without label `leerpunt` (that stays the regular permission prompt); triage (an agreement: only the permission prompt stops it, the role gate does not enforce it) |
| reviewer | states for every blocking finding whether it is a lesson, and of which kind | write or file anything (unchanged) |
| other subagents | nothing new | `gh issue create` and every other writing `gh issue` command (deny); writing `gh api` stays deny (existing rule) |
| owner | creates the label `leerpunt`, triages, closes, creates a roadmap item with the issue as trigger | — |

**Signal moments and their source** (ADR 0059 point 1); the closing step walks through all five:

| Moment | Source in the session |
|---|---|
| Closing question after the merge | the existing closing line of `opleveren` |
| Third CI round on the same cause | stop reason (b) of `opleveren`; CI rounds from `pnpm meting` |
| Owner correction | corrections from `pnpm meting` and the owner's messages in the session |
| Blocking review finding | the lines `Leerpunt: ja (<soort>)` in the reviewer report |
| Second failed correction attempt | the stop-and-ask from `CLAUDE.md` ("After two failed correction attempts") in the session |

The template repo is the value of `template.repository` in `.claude/gates.json` (spec `template-repo`), in the template
equal to `onderhoud.repository`. In an app `pnpm app:init` has removed the onderhoud line and left the `template` line
in place; it is the same target as the allow rule in `.claude/settings.json` (#317). The issue is visible to everyone with read access to the template repo;
hence no app data.

## Data changes (with grants)

n/a — no database. New files and rules are under "Also affects".

## Routes and error codes

n/a — no HTTP route, permission or error code. The role gate outcomes are in the edge cases.

## Integration

n/a — no external service.

## Copy the shape of

n/a for `docs/gouden-pad.md` (no resource); rails work follows the existing shapes:

- `.claude/skills/opleveren/SKILL.md` (withdrawn) — the fixed closing line after the cleanup; the lesson step comes directly after it, in the same skill
- `.github/pull_request_template.md` — headings as a fixed structure that an agent fills in
- `rails/hooks/lib/rolhek.mjs` — `ghForbidden` and the subagent rule for `gh pr create` in `forbidden`; extend, no second gate
- `test/hooks/rolhek.test.ts` — table test with real stdin payloads per role
- `test/rails/opleveren-skill.test.ts` — text assertions on skill and framework

## Reuse and UX

- Existing components: n/a — no app UI. Reused: GitHub issue forms, `gh issue create`, `pnpm meting`
  (counts), the closing question of `opleveren`, `template.repository` (since spec `agent-recepten`). No new dependency.
- States per screen: n/a — GitHub shows the form; the CLI outcome is created (issue URL), asked or refused.
- All visible text verbatim, for `.github/ISSUE_TEMPLATE/leerpunt.yml` (issue form, `labels: [leerpunt]`, title `Lesson: `):
  - Name: `Lesson`. Description: `A lesson from building an app that can improve the template. Only in the template repo; no app code, app data or secrets.`
  - `soort` (dropdown, mandatory), label `Kind`, options in this order: `Missed error`, `Repeated manual work`,
    `Unclear instruction`, `Missing component`, `Friction in the workflow`, `Pitfall without a check`,
    `Code efficiency`, `Coding agent strength`, `Token efficiency`.
  - `bron` (text, mandatory), label `Source`, explanation: `App PR number, check name or signal moment (closing question, third CI round, owner correction, review finding, second correction attempt). No app data, logs or screenshots.`
  - `kosten` (text, mandatory), label `Cost`, explanation: `Only counts from pnpm meting or the PR: CI rounds, turns, prompts, minutes. Unknown is unknown.`
  - `reproductie` (text, mandatory), label `Generic reproduction`, explanation: `Steps on a fresh copy of the template, without app code or app data. No reproduction, no lesson.`
  - `ladder` (dropdown, mandatory), label `Proposed place`, options: `Type`, `Check`, `Golden path or generator`, `Skill`, `Path rule`, `AGENTS.md`.
  - `template_sha` (line, mandatory), label `Template SHA of the app`, explanation: `Output of git merge-base HEAD template/main (40 characters); in the template itself: HEAD.`
  - `eerder` (line, optional), label `Earlier`, explanation: `For a recurring error: earlier: #nnn. Otherwise empty.`
- Via the CLI the agent uses the same layout in which GitHub renders a filled-in form: per field `### <label>` with the
  value below it, in the order above. Title: `Lesson: <kind>: <one sentence>`.
- Closing step in `opleveren` (after the existing closing line), the original text, replaced by step 8 of spec `retro` (AC-14): `Walk through the signal moments of this session: closing question, third CI round, owner correction (pnpm meting), blocking review finding (Leerpunt: ja), second failed correction attempt. For each lesson learned: Lesson? Generic: file it following the issue template leerpunt (gh issue create to template.repository with --label leerpunt) and report only the issue number (#<nr>), not the text. Only for this app: a path rule, spec or ADR (`docs/specs/`, `docs/adr/`) in the app, no issue. Nothing: say "no lesson".`
- Last line of `opleveren` (end of step 8), verbatim: `Workflow clean; start a new session for new work.` (owner decision 26-11-2026, lesson #560).
- Reviewer, per blocking finding the line: `Leerpunt: ja (<soort>)` or `Leerpunt: nee`.
- Focus order and keyboard: n/a — no own UI.

## Acceptance criteria

- **leerlus/AC-1** — `.github/ISSUE_TEMPLATE/leerpunt.yml` has exactly the fields `soort`, `bron`, `kosten`, `reproductie`,
  `ladder`, `template_sha` and `eerder` with the labels from "Reuse and UX"; all except `eerder` are mandatory; `soort` has
  exactly the nine options and `ladder` the six, in that order; `labels` is `[leerpunt]`. A missing, extra or renamed field,
  a missing option or a mandatory field that is not mandatory makes the test fail.
  Test: `test/rails/leerpunt-sjabloon.test.ts`
- **leerlus/AC-2** — The template asks for no app data: outside the seven field ids there is no input field, no field has the
  type for attachments or logs, and the description and the explanations of `bron` and `reproductie` explicitly exclude app code,
  app data or secrets. An extra field (for example `appnaam` or `logs`) makes the test fail.
  Test: `test/rails/leerpunt-sjabloon.test.ts`
- **leerlus/AC-3** — Changed by deliver/AC-9 (names and places) and by retro/AC-14 (ADR 0127): the skill no longer holds the headings; `issue:leerpunt` checks them against the template (issue-leerpunt/AC-11), and
  a one-off stays in its PR. What stays: the skill `deliver` keeps the existing closing question (`cleanup.md`) and has the lesson step of spec `retro` (`lessons.md`), with
  `pnpm issue:leerpunt create`, `template.repository` and the exception for an app-specific lesson
  (path rule, spec or ADR in `docs/specs/` or `docs/adr/`, no issue). The stop reason on repeated errors also refers to this step.
  The closing step reports a filed lesson only by its issue number, not by its text, and `cleanup.md` ends with the fixed
  session line from "Reuse and UX" (owner decision 26-11-2026, lesson #560); a closing step that shows the text of the lesson
  or a missing session line makes the test fail.
  Test: `test/rails/opleveren-skill.test.ts`, `test/rails/opleveren-leerpunt-melding.test.ts`
- **leerlus/AC-4** — `.claude/agents/reviewer.md` asks per blocking finding for the line `Leerpunt: ja (<soort>)` or
  `Leerpunt: nee`, with the same list of kinds as the template (the test compares).
  Test: `test/rails/leerpunt-sjabloon.test.ts`
- **leerlus/AC-5** — Role gate, main session: `gh issue create` with `--repo`/`-R` equal to `template.repository`
  (since spec `template-repo`, also in an app; case-insensitive, shape `<owner>/<repo>`) and exactly one label
  `leerpunt` gives no deny and no ask. If `--repo` is missing, it points at another repo or another shape (URL, host), the label is missing, another label stands next to it,
  or the command sets `GH_REPO`/`GH_HOST`, the outcome is ask with a reason.
  Test: `test/hooks/rolhek-leerpunt.test.ts`
- **leerlus/AC-6** — Role gate, every subagent (also an unknown one): `gh issue create` gives deny, also with the right repo and the
  right label. Test: `test/hooks/rolhek-leerpunt.test.ts`
- **leerlus/AC-7** — Role gate, every subagent: `gh issue edit|close|reopen|delete|transfer|lock|unlock|pin|unpin|comment|develop`
  gives deny, and `gh api` with a writing method to `…/issues…` stays deny (existing rule, now also in the table test);
  `gh issue view|list|status` stay allowed. Changed by ADR 0101 (spec leerlus-bewijs AC-11): for the
  main session `comment`, `edit` and `close` outside the lesson shape and the other write actions are now ask. Was: "For the
  main session the outcome of these commands does not change." Test: `test/hooks/rolhek-leerpunt.test.ts`
  Revised 2026-12-23 ([issue-leerpunt](issue-leerpunt.md)): the `gh issue` reads and lesson actions of AC-5 to AC-8 are refused
  for every role with the replacing form; a lesson runs as `pnpm issue:leerpunt`, and no allow rule names `gh issue`.
- **leerlus/AC-8** — `.claude/settings.json` allows the exact shape `gh issue create --repo <onderhoud.repository> --label leerpunt …`
  (no permission prompt); no other `gh issue create` falls under an allow rule. A test reads the rule and
  compares the repo with `onderhoud.repository`. Test: `test/rails/leerpunt-settings.test.ts`
- **leerlus/AC-9** — `docs/framework.md` §10 (Template updates to an app) and `docs/operations/st-09-praktijkproef.md`
  (at ST09-08, ST09-09 and ST09-11 and in the final report) name the label `leerpunt` as the channel with a link to ADR 0059;
  framework §8 (role gate table) names the new `gh issue` rules. The protocol explicitly says at ST09-09 that the evidence is the
  chain lesson issue → roadmap item with that issue as trigger → template PR with merge commit. If one of the
  mentions or that chain is missing, the test fails. Test: `test/rails/opleveren-skill.test.ts`
- **leerlus/AC-11** — Changed by deliver/AC-9: the lesson step of `deliver` names all five signal moments (closing question, third CI round,
  owner correction, blocking review finding, second failed correction attempt) with their source from the table under "Roles and
  who sees what" (`pnpm meting` for CI rounds and corrections, `Leerpunt: ja` from the reviewer report). If a moment or
  its source is missing, the test fails. Test: `test/rails/opleveren-skill.test.ts`
- **leerlus/AC-10** — `docs/operations/st-09-praktijkproef.md` asks in the final report for the three counts from the
  measurement agreement under "Test plan" (total, picked up, repeats), with the command `gh issue list --label leerpunt --state all`
  and the baseline 0. If a count, the command or the baseline is missing, the test fails.
  Test: `test/rails/opleveren-skill.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Lesson applies only to this app | No issue; proposal for a path rule, spec or ADR (`docs/specs/`, `docs/adr/`) in the app | n/a |
| No reproduction possible without app data | No issue; in the final report "geen leerpunt: niet generiek te reproduceren" | n/a |
| Label `leerpunt` does not exist yet | `gh issue create` fails; the agent reports it, does not create the label itself | n/a |
| Error returns after a picked-up lesson | New issue with `eerder: #nnn`; the old issue stays closed | n/a |
| Session in the template itself | Same step; `template_sha` is `HEAD`, the source is the template PR | n/a |
| Form also appears in the app repo (via the template merge) | The description says "Alleen in de template-repo"; the owner redirects an app issue | n/a |
| PR is never merged | If the loop stops on stop reason (b), `opleveren` runs the closing step right away, with the moments so far; otherwise the closing step only follows at the cleanup after the merge | n/a |
| Other `gh issue create` by the main session (no lesson) | Regular permission prompt to the owner; no deny | n/a |
| Body contains app data anyway | Cannot be enforced technically; the agent shows the text, the owner edits or closes at triage | n/a |
| Runtime without Claude hooks (Codex, cloud) | Role gate and permission rules do not apply; the restriction to repo and label is an agreement there | n/a |
| Owner picks up a lesson | Roadmap item with `aanleiding: #nnn` (issue in the same repo; `check:roadmap` already accepts `#nnn`) | n/a |

## Also affects

- New: `.github/ISSUE_TEMPLATE/leerpunt.yml` (protected path `.github/`, owner approval).
- `.claude/skills/opleveren/SKILL.md` (withdrawn), `.claude/agents/reviewer.md`, `.claude/settings.json` (`altijdVragen`),
  `rails/hooks/lib/rolhek.mjs`: protected paths, diff guard with label `gate-wijziging` and owner review. A role gate change
  only works after the merge (anchor on main).
- `docs/framework.md` §8 and §10, `docs/operations/st-09-praktijkproef.md`; `check:docs-drift` (no `src/`).
- `check-docs` rule 1: in `.claude/**` no repo name `<owner>/<repo>` between backticks (reads as a path); refer to `onderhoud.repository`.
- No `check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts` or permission test: no database or route.
- `specplicht`: not touched (no migration, route, permission or page).

## Out of scope

`CLAUDE.md` and `AGENTS.md` (no growth of always-loaded prose); a `pnpm leerpunt` script; a periodic harvest of open
lessons; a recurrence measurement; a check that an issue URL counts as trigger; creation of the label by the agent;
telemetry to the outside; a registry in the app or a second registry in the template; automatic change of the template.
For the main session: other `gh issue` commands and writing `gh api` calls to issues (which also touch PR comments)
stay as they are; this spec only governs `gh issue create` with label `leerpunt`.

## Test plan

Phase 1, ST-09. The tester writes before the build, red on assertions:

- `test/rails/leerpunt-sjabloon.test.ts` — AC-1, AC-2, AC-3 (headings equal), AC-4: reads the template line by line
  (no YAML dependency; the template uses one fixed format) and compares with skill and reviewer.
- `test/rails/opleveren-skill.test.ts` extend (add, change nothing) — AC-3 closing step and stop reason (b); AC-9; AC-11.
- `test/hooks/rolhek-leerpunt.test.ts` — AC-5 to AC-7 with real stdin payloads: right shape, `-R`, upper case, URL shape,
  other repo, no label, `--label leerpunt,x`, two `--label`, `GH_REPO=`, `GH_HOST=`, `bash -c` (refused, spec `guard-text-commands`), subagent and unknown role;
  for the main session also that `gh issue close` and `gh api -X POST …/issues/1/comments` get no new deny.
- `test/rails/sandbox-settings.test.ts` or a new file — AC-8.
- `test/rails/opleveren-skill.test.ts` (the same extension) — AC-10: the protocol text for the counts.

**Measurement agreement** (ADR 0059 point 7, P6; not an acceptance criterion): after ST-09 the final report counts with
`gh issue list --label leerpunt --state all` on the template repo the total, the number picked up (with a roadmap item that
has the issue as trigger) and the number of repeats (with `eerder:`), against the baseline 0. The reviewer of the
ST-09 report checks those counts.

Then `pnpm gate:fast` via pre-push, CI green on the right SHA, owner review and merge. Once manually in the template:
file a trial lesson and see that form and CLI text are rendered the same (the owner closes it afterwards).

## Open questions

- **OV-1 ✅ decided** — Channel, kinds, fields, who files (main session) and who triages (only the owner): ADR 0059.
- **OV-2** — Issue form (`.yml`) or markdown template (`.md`)? `gh issue create --template` only fills markdown templates;
  a form enforces mandatory fields in the web interface. Recommendation: `.yml` as decided, with the CLI text in the
  skill and a test that keeps the headings equal (AC-3).
- **OV-3** — `aanleiding: <issue-url>` or `aanleiding: #nnn` in the roadmap? The issue is in the same repo, and
  `check:roadmap` already accepts `#nnn`. Recommendation: `#nnn`; a check for the URL shape then drops out as step 2.
- **OV-4** — May a subagent (reviewer) file the lesson itself? Recommendation: no; the reviewer writes nothing, the
  main session collects it at the closing question (AC-4, AC-6).
