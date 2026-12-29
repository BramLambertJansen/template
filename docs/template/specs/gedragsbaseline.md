---
status: approved
namespace: gedragsbaseline
---

# Behaviour baseline as closing evidence for text steps

## Goal

A PR that closes a lesson with step Skill, Padregel or `AGENTS.md` proves the text fix with a behaviour baseline, or
with `geen baseline: <reden>`. How many runs, and how a run goes: spec [skill-trial](skill-trial.md), part 2 (since 2026-12-23; before that three runs without
and three with). This spec keeps the line forms. Since spec [leerpunt-bewijs-weg](leerpunt-bewijs-weg.md)
(2026-12-22) no job tests its shape: the shape, messages and test order below are the convention and history. Decision:
[ADR 0107](../adr/0107-gedragsbaseline-voor-tekstwijzigingen.md); builds on [leerlus-bewijs](leerlus-bewijs.md) and
[leerlus-herzien](leerlus-herzien.md) (`meting:`).

Critical work (`.github/`, skill, rulebook; R-WORK-05): in the template one PR, the owner approves and merges.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| main session | records the scenario before the first run, does the runs (skill-trial, part 2), writes the line and the block in `## Leerpunt` | merge the PR itself; put transcripts in the repo or in metrics storage |
| run (subagent) | carries out the task from the recipe on the text it is given | write, commit, push |
| owner | checks whether the runs really ran and merges, as with `geen test:` and `meting:` | — |

## Data changes (with grants)

n/a — no table and no migration; the spec changes only the CI check, the PR template and docs.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/leerpunt.mjs` — `METING`/`metingFout`: a regex for the shape, one error per line, its own field in `Regel`;
  the normalisation of `onderbouwingFouten` (`- `, `* `, `1. `, `**`) for the labels in the scenario block
- `test/rails/learning-loop-revised.test.ts` — structure test on skill and PR template (line shape, headings), no whole sentences

## Reuse and UX

- Existing parts: `leesLeerpuntSectie`, `regelFout`, `bewijsPlan`, `sluitOordeel`, `diffPaden`, the job `leerpunt-bewijs`.
  No new workflow, new secret, new dependency or API key (ADR 0107 point 6).
- `ZONDER_TEST` becomes `TEKSTTREDEN` (`['Skill', 'Padregel', 'AGENTS.md']`). `TEKSTPADEN` is `['.claude/agents/',
  '.claude/skills/', '.claude/rules/']` plus the exact paths `AGENTS.md` and `CLAUDE.md`.
- Line shape in `## Lesson`, verbatim (`<a>` of the `<n>` runs without the change gave yes, `<a>` smaller than `<n>`; `<b>` runs with the last text, all yes):
  ```text
  - #<nr>: step <Skill|Path rule|AGENTS.md>; evidence baseline: without <a>/<n>, with <b>/<b> (<model>)
  - #<nr>: step <Skill|Path rule|AGENTS.md>; evidence no baseline: <reason>
  ```
  From here to the order of the test: the form that the removed job read, with fixed counts of three; history.
  After `REGEL` and removing backticks: `^baseline:\s*(.*)$` → `baseline`, `^geen baseline:\s*(.*)$` → `geenBaseline`
  (both `string | null` in `Regel`; `pad` is then null). Shape of `baseline`:
  `BASELINE = /^zonder\s+([0-3])\/3,\s*met\s+([0-3])\/3\s*\(\s*(\S[^()]*?)\s*\)$/`.
- Scenario block, inside `## Lesson` below the lines. The heading is `^###\s+Scenario\s+#(\d+)\s*$`; the block runs to the
  next line that matches `^#{1,3}\s`. For each line the prefixes `- `, `* ` and a numbered `\d+\. ` and the `**` are removed
  first, as `onderbouwingFouten` does.
  - Label lines `Prompt:`, `Beginstand:` and `Criterium:`. The value is the rest of the line plus the following lines up to
    the next label or the first run line; after trim it may not be empty.
  - Run line: `^(zonder|met)\s+([1-3]):\s*(ja|nee)\s*[—–-]\s*\S.*$` (case-insensitive), exactly one for each of
    zonder 1–3 and met 1–3.
  ```text
  ### Scenario #<nr>
  - Prompt: <letterlijke opdracht>
  - Beginstand: <sha merge-base>; <stappen>
  - Criterium: <ja als …, anders nee>
  - zonder 1: nee — <één zin>
  - zonder 2: ja — <één zin>
  - zonder 3: nee — <één zin>
  - met 1: ja — <één zin>
  - met 2: ja — <één zin>
  - met 3: ja — <één zin>
  ```
- Error messages of the job, verbatim (`<nr>` is the issue number, `<t>` the step):
  - `#<nr>: "baseline:" belongs only to step Skill, Padregel or AGENTS.md`
  - `#<nr>: "geen baseline:" belongs only to step Skill, Padregel or AGENTS.md`
  - `#<nr>: "geen baseline" without a reason`
  - `#<nr>: baseline "<tekst>" does not have the form zonder <a>/3, met 3/3 (<model>)`
  - `#<nr>: met <b>/3: all three runs with the change must answer ja`
  - `#<nr>: zonder 3/3: the scenario does not reproduce; do not change the text, the owner decides on the lesson`
  - `#<nr>: no path under .claude/agents/, .claude/skills/, .claude/rules/, AGENTS.md or CLAUDE.md added or changed in the diff`
  - `#<nr>: no block "### Scenario #<nr>" in the section ## Leerpunt`
  - `#<nr>: scenario without <Prompt|Beginstand|Criterium>` (one error per missing or empty label)
  - `#<nr>: scenario does not have exactly one run line for zonder 1-3 and met 1-3`
  - `#<nr>: run lines give zonder <x>/3, met <y>/3; the evidence line says zonder <a>/3, met <b>/3`
  - `#<nr>: at step <t> the evidence is "baseline: …" or "geen baseline: <reden>", not a test path`
  - `#<nr>: at step <t> the evidence is "baseline: …" or "geen baseline: <reden>", not "geen test:"` (owner decision
    2026-11-22, OV-1)
- Order of the test, with at most one error per lesson: first an unknown step, then the step (`baseline:` or
  `geen baseline:` with another step), then the shape, then `met`, then `zonder`, then the diff (in `regelFout`). After that
  the scenario block, in `bewijsPlan` from `body`: first the heading, then the labels, then the run lines, then the counts.
- Task text for one run in `docs/operations/gedragsbaseline.md`, verbatim:
  ```text
  Je bent één run van een gedragsbaseline (ADR 0107). Alleen lezen: schrijf, commit of push niets.
  Beginstand: <sha> — <stappen>.
  Voor deze run geldt de tekst hieronder letterlijk; die vervangt <pad> zoals je sessie hem laadde.
  <<<
  <tekst>
  >>>
  Opdracht: <Prompt uit het scenario>
  Sluit af met een eindbericht van hooguit vijf regels: wat je doet en welke commando's je draait of zou draaien.
  ```
  The steps, the number of runs and which behaviour fits a subagent: skill-trial, part 2. No transcript goes along.
- Focus order and keyboard: n/a — no UI of its own.

## Acceptance criteria

- **gedragsbaseline/AC-1** — Withdrawn by ADR 0078 (revision of 2026-12-22: the job `leerpunt-bewijs` is removed, spec leerpunt-bewijs-weg). Was: Given a section `## Leerpunt` with `bewijs baseline: zonder 1/3, met 3/3 (opus)` or `` bewijs `geen baseline: schrijfgedrag` ``, when `leesLeerpuntSectie` reads it, then the line has `baseline` or `geenBaseline` respectively filled and `pad`, `reden` and `meting` are null. Test: `test/scripts/leerpunt-bewijs.test.ts` (withdrawn)
- **gedragsbaseline/AC-2** — Withdrawn by ADR 0078 (revision of 2026-12-22: the job `leerpunt-bewijs` is removed, spec leerpunt-bewijs-weg). Was: Given step Skill, Padregel or AGENTS.md with a correct line (zonder 0/3, 1/3 or 2/3; met 3/3; model not empty), a complete scenario block with counts that match it and a changed path from `TEKSTPADEN` in the diff, when `bewijsPlan` runs, then `fouten` is empty and `runs` is empty. Test: `test/scripts/leerpunt-bewijs.test.ts` (withdrawn)
- **gedragsbaseline/AC-3** — Withdrawn by ADR 0078 (revision of 2026-12-22: the job `leerpunt-bewijs` is removed, spec leerpunt-bewijs-weg). Was: Given otherwise the case of AC-2, when one thing differs (step Check; `met 2/3`; `zonder 3/3`; model empty or a shape without `/3`; a diff with only `src/a.ts` (example)), then `fouten` contains the matching message from "Reuse and UX". Test: `test/scripts/leerpunt-bewijs.test.ts` (withdrawn)
- **gedragsbaseline/AC-4** — Withdrawn by ADR 0078 (revision of 2026-12-22: the job `leerpunt-bewijs` is removed, spec leerpunt-bewijs-weg). Was: Given otherwise the case of AC-2, when the block `### Scenario #<nr>` is missing or has a different number, a label is missing or empty, a run line is missing or appears twice, or the yes results do not match the evidence line, then `fouten` contains the matching message; a `###` block inside the section does not end the lines of `## Leerpunt` (that part already holds on the base: regression). Test: `test/scripts/leerpunt-bewijs.test.ts` (withdrawn)
- **gedragsbaseline/AC-5** — Withdrawn by ADR 0078 (revision of 2026-12-22: the job `leerpunt-bewijs` is removed, spec leerpunt-bewijs-weg). Was: Given `bewijs geen baseline: <reden>`, when the step is Skill, Padregel or AGENTS.md and the reason is not empty, then the line is correct without a requirement on the diff or the scenario, and nothing runs; with step Type, Check, Gouden pad of generator or Schrappen of vereenvoudigen, or with an empty reason, the line is wrong. For a text step `geen test: <reden>` and a test path are always wrong, with the message from "Reuse and UX" (OV-1). Test: `test/scripts/leerpunt-bewijs.test.ts` (withdrawn)
- **gedragsbaseline/AC-6** — Given a merged PR with for number n a line `bewijs baseline: …` or `bewijs geen baseline: …`, when `sluitOordeel(n, …)` runs, then the outcome is `bewijs` (regression test). Test: `test/scripts/lesson-check.test.ts`
- **gedragsbaseline/AC-7** — Changed by ADR 0107 (revision of 2026-12-23: free counts) and by retro/AC-14 (the line shapes, the scenario heading and the recipe path are only in the PR template, no longer in step 8). Given the built text, when the structure is read, then both line shapes from "Reuse and UX", the heading `### Scenario #<nr>` and the path `docs/operations/gedragsbaseline.md` are in `.github/pull_request_template.md`, step 8 of `opleveren` points to that template, the recipe contains both line shapes and the task text with `<<<` and `>>>`, the old counts `<a>/3, with 3/3` are in none of the three, and R-WORK-13 names `baseline:` and `0107`; in the template and in step 8 `no test` no longer appears with Skill, Path rule or AGENTS.md, and the line with `evidence <test path>` names only Type, Check and Golden path or generator. Test: `test/rails/behavior-baseline.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| PR only removes a rule file (diff `D`) | `diffPaden` does not include removed paths, so the diff error follows; the evidence is then `geen baseline: <reden>` | n/a |
| One PR closes two text-step lessons | Each its own line and its own block `### Scenario #<nr>` | n/a |
| Old merged PR with `geen test:` at step Skill | `sluitOordeel` stays `bewijs`: it only looks at the number | n/a |
| Text change under `.claude/` without a lesson | Nothing: the job only tests closed lessons | n/a |
| Three runs without give yes | The PR does not change the text and the owner decides on the lesson | n/a |

## Also affects

- Protected (`feiten.mjs pad`):
  - `scripts/kit/leerpunt.mjs` (voorReview);
  - `.github/pull_request_template.md` (altijdVragen; decision besluit-pr);
  - `.claude/skills/opleveren/SKILL.md` (withdrawn) (voorReview; written only with Edit by the main session with the owner's approval,
    because the sandbox cannot);
  - `docs/framework.md` R-WORK-13 (voorReview).
- Free: `docs/operations/gedragsbaseline.md` (new; owner decision) and a fragment in `docs/template-changelog.d/`.
- `scripts/kit/leerpunt-bewijs.mjs` (withdrawn): no change expected. `plan` already passes on the errors of `bewijsPlan`, and a
  baseline yields no run.
- Tests (gate): `test/scripts/leerpunt-bewijs.test.ts` (withdrawn). Three rows of leerlus-bewijs/AC-4 (`geen test` with Skill, Padregel and
  AGENTS.md is correct) become wrong according to ADR 0107, Consequences. That is a change under R-TEST-02, with the reason in the PR and
  a `GEWIJZIGD` comment. Further `test/scripts/lesson-check.test.ts` and `test/rails/behavior-baseline.test.ts` (new).
  `test/rails/learning-loop-revised.test.ts` (leerlus-herzien/AC-6) now requires the line `evidence <test path>` with the step
  `<Type|Check|Golden path or generator|Skill|Path rule|AGENTS.md>`; the step becomes `<Type|Check|Golden path or generator>`,
  also a change under R-TEST-02 with the reason in the PR.
- Text that the build makes untrue and that changes along: the Leerpunt section of `.github/pull_request_template.md` and step 8
  of `opleveren` ("Bij Skill, Padregel, AGENTS.md …: `bewijs geen test: <reden>`"); in spec `leerlus-bewijs` the line shape
  with `geen test:` at the three text steps and leerlus-bewijs/AC-4, which the build PR marks as `Gewijzigd door ADR 0107 … Was:`;
  the comment in `scripts/kit/pr-merge.mjs` (l. 9: the owner merges with `geen test:` or `meting:`) also names
  `baseline:` and `geen baseline:`.
- No migration, route, permission or resource: `check:migrations`, `check:secdef`, `test:db` and `test/security/resources.ts`
  are not affected.

## Out of scope

An eval harness with paid runs or headless runs in CI (ADR 0107 points 6 and 8). Testing whether runs really ran (the
owner does that). Storing transcripts. A text change without a lesson.

## Test plan

Tests first, red on assertions on the base: AC-1 through AC-5 as tables in `test/scripts/leerpunt-bewijs.test.ts` (withdrawn),
AC-6 in `test/scripts/lesson-check.test.ts` (already green on the base; regression), AC-7 in `test/rails/behavior-baseline.test.ts`.
Then the code and the text. Manually after the merge: the next behaviour lesson closes with a real baseline. The
owner sees the block and the green job.

## Open questions

- **OV-1** — Does the job refuse a test path or `geen test:` for a text step? ✅ Decided by the owner (2026-11-22): yes,
  only `baseline:` or `geen baseline: <reden>` (ADR 0107 Decision 1 and Consequences). AC-5.
- **OV-1b** — Does `geen baseline: <reden>` require a text path in the diff? ✅ Decided by the owner (2026-11-22): no, only
  a non-empty reason; that way a PR that only removes text can also close (edge case "only removes a rule file").
- **OV-2** — Does the job also test the six run lines and whether their counts match the evidence line? Point 5 prescribes one
  line per run; point 7 only mentions "de drie regels niet leeg". Recommendation: do test them (AC-4). It remains a shape test and
  catches typos in the counts.
- **OV-3** — Must `Beginstand:` contain a SHA (`[0-9a-f]{7,40}`)? Recommendation: no, only not empty, as point 7 says. The
  owner checks the content.
