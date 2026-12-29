---
status: approved # #545
namespace: leerlus-herzien
---

# Learning loop also for removing and simplifying (step 3)

## Goal

A lesson that code, a check, rule, hook, skill or doc is inefficient, can be faster, should be rewritten or should go,
becomes a full lesson with a mandatory, fixed justification and a measurement as closing evidence. Decision:
[ADR 0081](../adr/0081-leerlus-schrappen-en-vereenvoudigen.md); step 2 is [leerlus-bewijs](leerlus-bewijs.md).

**Check against framework §1.** Trigger: request of the owner of 5 November 2026. Baseline on main `19592eb`: 0 of 40
lessons propose removing or simplifying; the template has no option for it; `leerpunt-bewijs` knows no closing evidence
without a test that fails on the base, except `geen test:` for three text steps.

This is critical work (ADR, `.github/`, skills, agent instructions; R-WORK-05): this decision PR holds the ADR and the
spec; the build follows in its own PR once this one is on main.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| main session | files a removal lesson with a justification; writes the line `evidence metrics:` in a removal PR | merge a removal PR itself |
| reviewer | may report a part that noticeably costs time, rounds or tokens without catching anything as a finding with `Leerpunt: ja (<soort>)` and place "Remove or simplify"; checks in a removal PR whether the takeover holds | file or close anything (unchanged) |
| workflow `leerpunt-check` | checks the three parts of `Rationale` for this place | close, reopen, edit the body (unchanged) |
| routine "Leerpunten voorsorteren" | own bucket, cluster question, the three slowest CI jobs of the week | file, label or comment on anything (unchanged) |
| owner | merges every removal PR after checking measurement and takeover; counts the returners after ten closed removal lessons | — |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no HTTP route.

## Integration

n/a — no external service; the routine reads GitHub Actions with `gh api`, read-only (ADR 0120).

## Copy the shape of

n/a for `docs/gouden-pad.md` (no resource); rails work follows existing shapes:

- `scripts/kit/leerpunt.mjs` — `toetsBody` and `regelFout` each get one branch; `leesLeerpuntSectie` and the type `Regel`
  get a field `meting` (the same parser, one shape added)
- `scripts/kit/diff-guard.mjs` — the reason `leerpunt zonder test` for agent merge `nee` is reused

## Reuse and UX

- Existing parts: issue form `leerpunt.yml`, `leerpunt-check`, `leerpunt-bewijs` (removed since, spec leerpunt-bewijs-weg),
  `pr-merge.mjs`. No new workflow, permission or dependency.
- New option in `Proposed place`, verbatim and first: `Remove or simplify`. In code its own constant
  (`PLEK_SCHRAPPEN`), not in `LADDER`; the options of the template are `[PLEK_SCHRAPPEN, ...LADDER]`.
- New field after `Proposed place`, not mandatory in the form (GitHub has no conditionally mandatory field),
  label verbatim `Rationale`, description verbatim:
  `Only with Remove or simplify, and then mandatory. Three lines - Metrics: now and expected, each a number or unknown with a reason, and the source. Takeover: which risk the piece covers and what covers it afterwards, or why it is gone. Fallback: the signal that it was wrong and how to go back. No app code, app data or secrets.`
  In the YAML file between double quotes, without `"` inside (fixed format of `lesson-template.test.ts`).
- Line shape in `## Lesson`, verbatim (`<before>` and `<after>` are numbers, optionally with a unit; `<source>` not empty):

  ```text
  - #<nr>: step Remove or simplify; evidence metrics: <before> → <after> (<source>)
  ```

- New error lines in the comment of `leerpunt-onvolledig`: `rationale missing: Meting`, likewise `Overname` and
  `Terugval`.
- Focus order and keyboard: n/a — no own UI.

## Acceptance criteria

- **leerlus-herzien/AC-1** — `leerpunt.yml` has `Remove or simplify` as the first option in `Proposed place`,
  followed by the six steps unchanged; `LADDER` stays six steps, `PLEK_SCHRAPPEN` is its own constant. After `Proposed
  place` comes the field `onderbouwing` (textarea, label `Rationale`, not mandatory) with the description from "Reuse and
  UX". The tests of leerlus/AC-1 and AC-2 (`VELDEN`, "exactly the seven fields") go to eight fields; the safeguard stays: any
  other extra field makes the test fail, and the description of `onderbouwing` excludes app code, app data and secrets.
  Test: `test/rails/lesson-template.test.ts`
- **leerlus-herzien/AC-2** — For place `Remove or simplify`, `toetsBody` gives an error per missing or empty part
  `rationale missing: <deel>` for the parts `Meting`, `Overname` and `Terugval` (in that order). A part counts as
  present if a line in the field starts with `<deel>:` (same case, optionally after `- ` or `**`) and is not empty after
  that. The order check of `toetsBody` also applies to this field when it is present. For another place the field may be missing, be empty or contain `_No response_`. Table test: all three present (no
  error), each part removed separately, field empty, another place with an empty field (no error).
  Test: `test/scripts/learning-loop-revised.test.ts`
- **leerlus-herzien/AC-3** — Withdrawn by ADR 0078 (revision of 2026-12-22: the job `leerpunt-bewijs` is removed, spec leerpunt-bewijs-weg). Was: `leesLeerpuntSectie` reads `bewijs meting: <tekst>` as a measurement. For
  `step Remove or simplify`, `regelFout` gives null only if the evidence is a measurement of the shape `<before> → <after> (<source>)` (also
  `->`), where `<before>` and `<after>` each start with a digit and `<source>` is not empty; `onbekend`, a test path or
  `geen test:` for this step is red, and so is a measurement for another step. Besides the labels, the preparatory workflow step of
  the job also fetches the body of each closed lesson; if `Proposed place` of the issue does not say
  `Remove or simplify`, a line with this step is red (`#<nr>: het issue heeft een andere plek`). The job runs
  no test for a measurement. Table test per case. Test: `test/scripts/learning-loop-revised.test.ts`
- **leerlus-herzien/AC-4** — Withdrawn by ADR 0078 (revision of 2026-12-22: the job `leerpunt-bewijs` is removed, spec leerpunt-bewijs-weg). Was: A line with `bewijs meting:` gives agent merge `nee` with reason `leerpunt zonder test`, in the
  diff guard and in `pr-merge.mjs` when merging (the same parser, as in leerlus-bewijs AC-4); `bewijsPlan` then also sets
  `zonderTest`. Withdrawn for the diff guard and the merge script by ADR 0089 point 5 (ADR 0078 Revised #696): the owner
  merges by agreement. The field `zonderTest` was removed afterwards (lesson #737): nothing outside the tests read it anymore.
  Test: `test/scripts/learning-loop-revised.test.ts`
- **leerlus-herzien/AC-5** — `sluitOordeel` counts a merged PR with a line `bewijs meting:` for that number as evidence
  (already true on the base; regression test). Test: `test/scripts/learning-loop-revised.test.ts`
- **leerlus-herzien/AC-6** — Step 8 of the skill `opleveren` names the signal from ADR 0081 point 4 with the signal moments, with the place `Remove or simplify`: a step, check, hook or
  instruction that cost much without catching anything, or code that could be much shorter or faster with equal behaviour. In `.github/ISSUE_TEMPLATE/leerpunt.yml` `Proposed place` has the option
  `Remove or simplify`, `Rationale` follows directly after it and its description names `Metrics:`, `Takeover:` and `Fallback:`; the line shape `evidence metrics:` is in the PR template (changed by
  retro/AC-14: until then in a CLI block and at `## Lesson` in step 8). `.github/pull_request_template.md` keeps the existing line and gets the line shape from "Reuse and UX"
  as an extra line. `.claude/agents/reviewer.md` says that the reviewer may report such a part with place "Remove or simplify".
  `AGENTS.md` and `CLAUDE.md` do not grow. Test: `test/rails/learning-loop-revised.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Place Schrappen, justification as free text without the three labels | `leerpunt-onvolledig` with three errors | n/a |
| Place changed from Schrappen to Check after filing (`edited`) | Justification no longer mandatory; label removed if the rest holds | n/a |
| Removal PR removes a test | Only with owner approval (R-TEST-02); the owner merge from AC-4 is that moment, the PR names the test and the reason | n/a |
| Removal PR that also adds a new test | Evidence stays `meting:`; the new test runs in the regular CI | n/a |
| Measurement unknown beforehand (e.g. tokens in the cloud) | `Meting: onbekend (<reden>) → <verwachting> (<bron>)` is valid in the issue; the closing evidence demands two numbers and a source (AC-3) | n/a |
| Regular fix for a Check lesson with `step Remove or simplify` | Red: the issue has another place (AC-3) | n/a |
| Existing issues without field `Rationale` | No error: the field is not mandatory and only checked for the new place | n/a |

## Also affects

- Changed: `.github/ISSUE_TEMPLATE/leerpunt.yml`, `scripts/kit/leerpunt.mjs`, `.claude/skills/opleveren/SKILL.md` (withdrawn),
  `.claude/agents/reviewer.md`, `.github/pull_request_template.md`, `docs/operations/leerpunten-voorsorteren.md`.
- `scripts/kit/leerpunt-bewijs.mjs` (withdrawn) (the preparation fetches the issue body, AC-3).
- Existing tests that read fields, ladder or line shape verbatim change: `VELDEN`, `LADDER` and the tests on "seven
  fields" in `test/rails/lesson-template.test.ts`, the closing step (sentence test, becomes a structure test per R-TEST-02) and the CLI block in `test/rails/deliver-skill-text.test.ts`. The
  merge of this decision PR is the owner approval for that (R-TEST-02), with the reason in the build PR.
- Spec `leerlus` AC-1 and AC-2 change through ADR 0081 (eight fields); the text follows after the build of ADR 0080 (see ADR 0081,
  Consequences).

## Out of scope

Measuring tokens and reading path in the routine (only available locally). Agents that remove things themselves with agent merge. Converting existing
lessons to the new place. The simplification round on the learning loop code itself: it changes no behaviour and goes
as its own PR.

## Test plan

Phase 1. The tester writes before the build, red on assertions:

- `test/scripts/lesson-check.test.ts` — AC-2 as a table; AC-5 as a regression test (already green on the base).
- `test/scripts/leerpunt-bewijs.test.ts` (withdrawn) — AC-3 and AC-4 with PR descriptions as a table.
- `test/rails/lesson-template.test.ts` — AC-1.
- `test/rails/deliver-skill-text.test.ts` — AC-6 on structure (R-TEST-02): the place `Remove or simplify`, the
  headings `### Proposed place` and directly after it `### Rationale` in the CLI block, the line shape `evidence metrics:`; verbatim only what a machine reads (headings, labels, line shape). An
  existing sentence test that the build touches (the closing step) is converted to such a structure test, with the reason in the build PR.

Manually after the merge: file one trial lesson with place "Remove or simplify" without `Fallback:` and see that the
label and the error appear; then complete it and see that the label goes away.

## Open questions

- **OV-1 ✅ decided** — A signal for inefficient, faster, rewrite or remove, with a very strong justification, plus a
  simplification round on the learning loop code (owner, 5 November 2026).
- **OV-2 ✅ decided** — Own spec or extension of `leerlus-bewijs`? Own spec now, because a built spec cannot yet be extended in a
  decision PR (ADR 0080 point 4 is not yet built); after that build, merge into `leerlus-bewijs`.
- **OV-3 ✅ decided** — Threshold for the CI signal: more than 20 percent growth of the median job duration, week over week; lower
  gives noise from varying runners.
- **OV-4 ✅ decided** — In the issue `onbekend` with a reason is allowed; the closing evidence demands two numbers and a source. The job
  checks that the place of the issue matches the step (spec review, 5 November 2026).
