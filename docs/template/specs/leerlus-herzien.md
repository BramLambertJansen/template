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
| main session | files a removal lesson with a justification; writes the line `bewijs meting:` in a removal PR | merge a removal PR itself |
| reviewer | may report a part that noticeably costs time, rounds or tokens without catching anything as a finding with `Leerpunt: ja (<soort>)` and place "Schrappen of vereenvoudigen"; checks in a removal PR whether the takeover holds | file or close anything (unchanged) |
| workflow `leerpunt-check` | checks the three parts of `Onderbouwing` for this place | close, reopen, edit the body (unchanged) |
| CI job `leerpunt-bewijs` | checks the shape of `bewijs meting:`; then runs no test | write anything (unchanged) |
| routine "Leerpunten voorsorteren" | own bucket, cluster question, the three slowest CI jobs of the week | file, label or comment on anything (unchanged) |
| owner | merges every removal PR after checking measurement and takeover; counts the returners after ten closed removal lessons | — |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no HTTP route.

## Integration

n/a — no external service; the routine reads GitHub Actions via the existing GitHub MCP, read-only.

## Copy the shape of

n/a for `docs/gouden-pad.md` (no resource); rails work follows existing shapes:

- `scripts/kit/leerpunt.mjs` — `toetsBody` and `regelFout` each get one branch; `leesLeerpuntSectie` and the type `Regel`
  get a field `meting` (the same parser, one shape added)
- `scripts/kit/diff-guard.mjs` — the reason `leerpunt zonder test` for agent merge `nee` is reused

## Reuse and UX

- Existing parts: issue form `leerpunt.yml`, `leerpunt-check`, `leerpunt-bewijs`, `pr-merge.mjs`. No new workflow,
  permission or dependency.
- New option in `Voorstel voor de plek`, verbatim and first: `Schrappen of vereenvoudigen`. In code its own constant
  (`PLEK_SCHRAPPEN`), not in `LADDER`; the options of the template are `[PLEK_SCHRAPPEN, ...LADDER]`.
- New field after `Voorstel voor de plek`, not mandatory in the form (GitHub has no conditionally mandatory field),
  label verbatim `Onderbouwing`, description verbatim:
  `Alleen bij Schrappen of vereenvoudigen, dan verplicht. Drie regels - Meting: nu en verwacht, elk een getal of onbekend met reden, en de bron. Overname: welk risico het stuk dekt en wat dat daarna dekt, of waarom het weg is. Terugval: signaal dat het fout was en hoe terug. Geen appcode, appdata of geheimen.`
  In the YAML file between double quotes, without `"` inside (fixed format of `leerpunt-sjabloon.test.ts`).
- Line shape in `## Leerpunt`, verbatim (`<voor>` and `<na>` are numbers, optionally with a unit; `<bron>` not empty):

  ```text
  - #<nr>: trede Schrappen of vereenvoudigen; bewijs meting: <voor> → <na> (<bron>)
  ```

- New error lines in the comment of `leerpunt-onvolledig`: `onderbouwing ontbreekt: Meting`, likewise `Overname` and
  `Terugval`.
- Focus order and keyboard: n/a — no own UI.

## Acceptance criteria

- **leerlus-herzien/AC-1** — `leerpunt.yml` has `Schrappen of vereenvoudigen` as the first option in `Voorstel voor de plek`,
  followed by the six steps unchanged; `LADDER` stays six steps, `PLEK_SCHRAPPEN` is its own constant. After `Voorstel voor de
  plek` comes the field `onderbouwing` (textarea, label `Onderbouwing`, not mandatory) with the description from "Reuse and
  UX". The tests of leerlus/AC-1 and AC-2 (`VELDEN`, "exactly the seven fields") go to eight fields; the safeguard stays: any
  other extra field makes the test fail, and the description of `onderbouwing` excludes app code, app data and secrets.
  Test: `test/rails/leerpunt-sjabloon.test.ts`
- **leerlus-herzien/AC-2** — For place `Schrappen of vereenvoudigen`, `toetsBody` gives an error per missing or empty part
  `onderbouwing ontbreekt: <deel>` for the parts `Meting`, `Overname` and `Terugval` (in that order). A part counts as
  present if a line in the field starts with `<deel>:` (same case, optionally after `- ` or `**`) and is not empty after
  that. The order check of `toetsBody` also applies to this field when it is present. For another place the field may be missing, be empty or contain `_No response_`. Table test: all three present (no
  error), each part removed separately, field empty, another place with an empty field (no error).
  Test: `test/scripts/leerlus-herzien.test.ts`
- **leerlus-herzien/AC-3** — `leesLeerpuntSectie` reads `bewijs meting: <tekst>` as a measurement. For
  `trede Schrappen of vereenvoudigen`, `regelFout` gives null only if the evidence is a measurement of the shape `<voor> → <na> (<bron>)` (also
  `->`), where `<voor>` and `<na>` each start with a digit and `<bron>` is not empty; `onbekend`, a test path or
  `geen test:` for this step is red, and so is a measurement for another step. Besides the labels, the preparatory workflow step of
  the job also fetches the body of each closed lesson; if `Voorstel voor de plek` of the issue does not say
  `Schrappen of vereenvoudigen`, a line with this step is red (`#<nr>: het issue heeft een andere plek`). The job runs
  no test for a measurement. Table test per case. Test: `test/scripts/leerlus-herzien.test.ts`
- **leerlus-herzien/AC-4** — A line with `bewijs meting:` gives agent merge `nee` with reason `leerpunt zonder test`, in the
  diff guard and in `pr-merge.mjs` when merging (the same parser, as in leerlus-bewijs AC-4); `bewijsPlan` then also sets
  `zonderTest`. Withdrawn for the diff guard and the merge script by ADR 0089 point 5 (ADR 0078 Revised #696): the owner
  merges by agreement. The field `zonderTest` was removed afterwards (lesson #737): nothing outside the tests read it anymore.
  Test: `test/scripts/leerlus-herzien.test.ts`
- **leerlus-herzien/AC-5** — `sluitOordeel` counts a merged PR with a line `bewijs meting:` for that number as evidence
  (already true on the base; regression test). Test: `test/scripts/leerlus-herzien.test.ts`
- **leerlus-herzien/AC-6** — Step 8 of the skill `opleveren` gets the signal from ADR 0081 point 4 as its own sentence after the
  signal moments (step, check, hook or instruction that noticeably cost time, rounds or tokens without catching anything, or code
  that can be much shorter or faster with the same behaviour); in the CLI block `### Voorstel voor de plek` also names
  `Schrappen of vereenvoudigen` and `### Onderbouwing` follows directly after it; the line shape `bewijs meting:` is at the section
  `## Leerpunt`. `.github/pull_request_template.md` keeps the existing line and gets the line shape from "Reuse and UX"
  as an extra line. `.claude/agents/reviewer.md` says that the reviewer may report such a part with place "Schrappen of vereenvoudigen".
  `AGENTS.md` and `CLAUDE.md` do not grow. Test: `test/rails/leerlus-herzien.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Place Schrappen, justification as free text without the three labels | `leerpunt-onvolledig` with three errors | n/a |
| Place changed from Schrappen to Check after filing (`edited`) | Justification no longer mandatory; label removed if the rest holds | n/a |
| Removal PR removes a test | Only with owner approval (R-TEST-02); the owner merge from AC-4 is that moment, the PR names the test and the reason | n/a |
| Removal PR that also adds a new test | Evidence stays `meting:`; the new test runs in the regular CI | n/a |
| Measurement unknown beforehand (e.g. tokens in the cloud) | `Meting: onbekend (<reden>) → <verwachting> (<bron>)` is valid in the issue; the closing evidence demands two numbers and a source (AC-3) | n/a |
| Regular fix for a Check lesson with `trede Schrappen of vereenvoudigen` | Red: the issue has another place (AC-3) | n/a |
| Existing issues without field `Onderbouwing` | No error: the field is not mandatory and only checked for the new place | n/a |

## Also affects

- Changed: `.github/ISSUE_TEMPLATE/leerpunt.yml`, `scripts/kit/leerpunt.mjs`, `.claude/skills/opleveren/SKILL.md`,
  `.claude/agents/reviewer.md`, `.github/pull_request_template.md`, `docs/operations/leerpunten-voorsorteren.md`.
- `scripts/kit/leerpunt-bewijs.mjs` (the preparation fetches the issue body, AC-3).
- Existing tests that read fields, ladder or line shape verbatim change: `VELDEN`, `LADDER` and the tests on "seven
  fields" in `test/rails/leerpunt-sjabloon.test.ts`, the closing step (sentence test, becomes a structure test per R-TEST-02) and the CLI block in `test/rails/opleveren-skill.test.ts`. The
  merge of this decision PR is the owner approval for that (R-TEST-02), with the reason in the build PR.
- Spec `leerlus` AC-1 and AC-2 change through ADR 0081 (eight fields); the text follows after the build of ADR 0080 (see ADR 0081,
  Consequences).

## Out of scope

Measuring tokens and reading path in the routine (only available locally). Agents that remove things themselves with agent merge. Converting existing
lessons to the new place. The simplification round on the learning loop code itself: it changes no behaviour and goes
as its own PR.

## Test plan

Phase 1. The tester writes before the build, red on assertions:

- `test/scripts/leerpunt-check.test.ts` — AC-2 as a table; AC-5 as a regression test (already green on the base).
- `test/scripts/leerpunt-bewijs.test.ts` — AC-3 and AC-4 with PR descriptions as a table.
- `test/rails/leerpunt-sjabloon.test.ts` — AC-1.
- `test/rails/opleveren-skill.test.ts` — AC-6 on structure (R-TEST-02): the place `Schrappen of vereenvoudigen`, the
  headings `### Voorstel voor de plek` and directly after it `### Onderbouwing` in the CLI block, the line shape `bewijs meting:`; verbatim only what a machine reads (headings, labels, line shape). An
  existing sentence test that the build touches (the closing step) is converted to such a structure test, with the reason in the build PR.

Manually after the merge: file one trial lesson with place "Schrappen of vereenvoudigen" without `Terugval:` and see that the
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
