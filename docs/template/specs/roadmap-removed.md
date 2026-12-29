---
status: approved
namespace: roadmap-removed
---

# Issues instead of the roadmap

Route: ultra (a gate, the rulebook, agent instructions, `.github/**`). Decision: [ADR 0134](../adr/0134-issues-instead-of-the-roadmap.md).

## Goal

`docs/roadmap.md`, `docs/roadmap-archief.md` and everything that reads or guards them go. Open work stands in GitHub issues, #1873 to #1886 to begin with. What the roadmap still guarded moves first, or the owner sees here that it goes.

### One PR, two steps

| Step | Content |
|---|---|
| 1 | This spec and the ADR, the two files, `check:roadmap` with its modules and tests, the rules, the DoD, the facts, every living link |
| 2 | Leftovers without a change in behaviour: the two rows in the path table, exception lists, samples in tests, comments |

Step 2 touches `test/hooks/**`, which #1887 held; that PR is on main since 28 December 2026, so both steps land together, each in commits of its own.

**With the removal of `app:init`** (spec `old-app-route-removed`, ADR 0133): no fixed order. `app:init` does not read, write or cut the roadmap; it only names it in a comment at the top of `scripts/kit/app-init.mjs` (withdrawn) and of its test, and PR 5 there deletes both files. So this PR does not touch them. Both plans change `.kit/parser-keywords.json`,
`parser-keywords-recall.json`, `docs/framework.md` and `.claude/gates.json`: the later one rebases and generates the first again.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| owner | opens issues, lands the PR, says yes to the tests under "Tests that go or change" | – |
| main session, developer | names a completed issue with `Closes #<n>` and the evidence in the PR | open an issue other than a lesson (R-ROLE-12 stays as it is) |
| reviewer | chooses the phase from the DoD; reports an issue that the PR completes and does not name | – |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no route. `pnpm check:roadmap` no longer exists; no other exit code changes.

## Integration

n/a — no external service. No script reads the issues.

## Copy the shape of

- `docs/template/specs/english-part-tests-retired.md` — the table of where protection goes, and the form of a withdrawal.
- `test/scripts/facts.test.ts` — the cases of the section `fase`.

## Reuse and UX

No new script, check or dependency. No screen.

**`Closes #<n>` without `## Lesson` clashes with nothing.** The lesson workflow runs only on an issue with the label `leerpunt` (`.github/workflows/leerpunt.yml`, `teToetsen` in `scripts/kit/leerpunt-check.mjs`), and `pr-preflight.mjs`, `pr-create.mjs` and `pr-merge.mjs` do not read a closing word.

### Where the protection goes

| What the roadmap or its check did | Where it goes |
|---|---|
| A tick needs evidence | `Closes #<n>` with the evidence in the PR; the reviewer checks it (DoD). No script |
| Ticking or reopening a point needs the owner's approval (R-WORK-16, DoD), and the file is an owner path | Goes. The owner still lands ultra work and full work with changed behaviour, and a wrongly closed issue can be reopened. Nobody reviews a change to the conditions in #1886 |
| A spec that is fully built and names a roadmap id changes the roadmap too; `feiten.mjs specs` warns early | Goes. That it is built follows from the coverage (ADR 0104); the issue is closed by the PR |
| At most three points under Now; a trigger per new point; a condition per parked point | R-PRIN-08 keeps the trigger as a rule; the conditions stand in #1886. The maximum goes |
| Closing a phase asks for a recalibration line | Goes (OV-2). `pnpm leespad` and `pnpm meting --trend` keep their notices |
| The phase of the work, read by the reviewer | The first paragraph of the DoD says how to choose; `feiten.mjs fase` names the phases |
| A rule that can be a check is a roadmap task (R-DOC-02) | An issue; #1883 holds the two that are open |
| Requirements of a decided but not built part (R-DOC-10) | The issue or spec that builds it; the issues link to the old text at a fixed commit |
| Two requirements that `docs/normen-vervallen.md` sent to points without an issue | R-DOC-09, how long measured data is kept: ticket 28 gets a line for it. R-CI-06, template documents only in `docs/template/`: lapses beyond what R-CI-06 says now, on ADRs and specs. The two rows stay as history |
| Target per lint rule for the ESLint suppressions (R-CI-02) | #1884 |
| Known gaps of the role gate (R-ROLE-10) | The description of each gap moves to `docs/operations/gate-limits.md`, new section "Known gaps in the role gate" (AC-3), merged with what that page says already. The planning words (triggers, "choose per gap", "in a separate PR") go: ticket 94 weighs the gaps |
| The role gate gives a notice when an agent edits the list of gaps (`schrijven: gate` of the roadmap) | Goes: `docs/operations/gate-limits.md` has no write level. The owner still lands it, and AC-3 keeps the list |
| An unreadable base is red, never "missing" (lesson #1171) | Stays for the other gates: `test/rails/gate-base.test.ts`, `test/rails/git-reads-base.test.ts` |
| `builtReference` reads the old build evidence | Moves to `test/rails/built-reference.test.ts` |
| Four helpers and a pattern of `check-docs.mjs` work as described | Move to `test/rails/check-docs-helpers.test.ts` (AC-4) |

### Texts (binding)

**`docs/framework.md`**, only the named part of each rule changes:

- R-PRIN-08: "No new point of work, rail or ADR without a trigger (…)".
- R-CODE-10: `docs/roadmap-archief.md` leaves the fixed exceptions, also in `.claude/rules/database.md`.
- R-CI-02: "the target per lint rule is in issue #1884".
- §8, "Enforced by": without `check-roadmap`. R-WORK-11: without "or a commit with only a roadmap tick".
- R-WORK-01: "`specs` and `adr` are bounded" (`fase` has no list any more).
- R-WORK-16: "Open work is a GitHub issue: the PR that completes one says `Closes #<n>` in its description and gives the evidence, never without evidence; a PR that does a part says what stays open; an agent gives the owner the text of a new issue and opens none itself, except a lesson (R-ROLE-12); the precise rule is in `docs/dod.md` (0134)".
- R-DOC-02: "A rule that can be a check gets an issue; a path rule ends with …".
- R-DOC-08: the last sentence, on closing a phase, goes.
- R-DOC-10: "are in the issue or the spec that builds it", and at the end "(#1886: a check that the rulebook names nothing that is not built)".
- R-PHASE-01: "with the list in issue #1886".
- R-ROLE-10: "the known gaps that remain (main session, globs, links, `find -exec`) are in `docs/operations/gate-limits.md`, "Known gaps in the role gate"".

**`AGENTS.md`**: "progress `docs/roadmap.md`" becomes "open work: GitHub issues"; "Roadmap item, rail or ADR" becomes "New point of work, rail or ADR"; "is a roadmap task" becomes "gets an issue".

**`docs/dod.md`**

- Opening: "The reviewer first determines the phase from the work itself (R-PHASE-01): evidence for a decision is phase 0, the template itself phase 1, a feature phase 2 ("Features"), a release or the choice of a provider phase 3. `node scripts/kit/feiten.mjs fase` names the phases." The sentences on several phases, a lower phase and doubt stay.
- Always, first point: the exception holds for a check whose issue is open; the last sentence becomes "Opening or reopening an issue to bypass a check does not count."
- Always, fourth point: "If this PR completes an issue, its description says `Closes #<n>` and gives the evidence (test path, check name or result). An issue that this PR completes but does not name is a finding of the reviewer, just like a `Closes` without evidence." The sentences on the AC coverage and on the old form with `; gevalideerd: <sha>` stay; the one on `check:roadmap` goes.
- Phase 0 and 1: "the roadmap" becomes "the issue or spec"; "roadmap items stay open" becomes "the issue stays open".

**`README.md`**: the sentence becomes "A first app must still prove that starting goes smoothly; open work is in the [issues](https://github.com/BramLambertJansen/template/issues)."; the row of the table becomes "[Open work](https://github.com/BramLambertJansen/template/issues) | What is planned and why". `docs/README.md` links to the same page.

**Skill `deliver`**: step 2 of `pull-request.md` says "If the PR resolves a lesson" and ends with "A work issue gets only `Closes #<nr>`, with its evidence (step 10)." `lessons.md`: "Lesson solved in this PR". Step 10: "If the PR completes a work issue, the description says `Closes #<nr>` and gives the evidence."

**`.github/pull_request_template.md`**: `- Phase(s) from `docs/dod.md` and why:`.

**`feiten.mjs fase`** prints exactly two lines under `## fase`; the second lists the `## ` headings of the DoD, joined with ` · `. `faseOverzicht` gets one argument, the text of `docs/dod.md` or `null`; the roadmap, the specs and `--alle` no longer play a part:

```text
regel: choose the phase from the work itself; several phases: go through them all; doubt: the owner (docs/dod.md:3)
dod: <headings, or "unknown → read docs/dod.md">
```

**`pnpm ratchet`**, line on the suppressions: "target per lint rule in docs/roadmap.md" becomes "target per lint rule: R-CI-02".

### Per place

| Place | What | Step |
|---|---|---|
| `scripts/kit/check-roadmap.mjs` (withdrawn), `roadmap-herijking.mjs`, `roadmap-words.mjs`; `check:roadmap` in `package.json`, `scripts/kit/gates.mjs` and `.claude/settings.json`; its row in `.claude/gates.json` and CODEOWNERS | delete | 1 |
| `scripts/kit/feiten-tekst.mjs`, `feiten-secties.mjs` | delete the reader of the items, the column `roadmap` and its hint; `fase` as above | 1 |
| `scripts/kit/onderdrukkingen.mjs`, comment in `basis.mjs` | reword | 1 |
| `.claude/rules/api.md`, `core.md`, `database.md` | "the requirements are in issue #1881"; the line "Build a core part only in the section of the roadmap …" goes | 1 |
| `.claude/rules/web.md`, `.claude/agents/reviewer.md`, skill `deliver` (`landing.md`, `pull-request.md`, `lessons.md`) | #1886; "(unknown: ask the owner)"; without the roadmap tick, and as under "Texts" | 1 |
| `README.md`, `docs/README.md` | as under "Texts"; "Planned work belongs in an issue" | 1 |
| `docs/operations/`: `agent-doorloop.md`, `gate-limits.md`, `measurements.md`, `leerpunten-voorsorteren.md`, `st-09-praktijkproef.md`, `sandbox-bewijs.md` | reword; in `gate-limits.md` the two mentions of the roadmap point to the new section; the example command in `agent-doorloop.md` becomes `pnpm check:floor`; at ST09-09 the chain is lesson issue → template PR; ST-09 links to its text at commit d042c0b70 | 1 |
| `docs/english-conversion.md`, line 4 and the exceptions in D2 | the point is issue #1383; the archive leaves the list | 1 |
| `docs/plans/backlog/`: `framework-refactor.md` §9 candidates 6 and 17; tickets 28, 32, 44, 85 and 94; the row "Update channel, roadmap …" in the README of the tickets | mark done; point to the issue (32 and 44: #1875 and #1876; 85: #1886) or to the moved section (94); ticket 28 gets a line on how long measured data is kept and on tokens per role. The other plan files are history | 1 |
| `docs/operations/incidents.md` | "(roadmap ST-08)" and "(roadmap ST-10a, …)" go. An app gets this page, so it names no issue number of the template | 1 |
| `docs/roadmap*.md` in `.claude/gates.json` and CODEOWNERS | delete the two rows | 2 |
| `docs/roadmap*.md` in the exception lists of `check-language.mjs`, `doc-refs.mjs` and `old-rids.mjs` (two lists) | delete | 2 |
| Comments such as "(roadmap 3f)" in `src/core/**`, `src/web/index.html`, `src/web/public/robots.txt`, `eslint.config.js` with its overlay in `starter/`, `e2e/shell.spec.ts`, `test/ui/`, `check-secdef.mjs`, `ruleset-controle.mjs`, `codeql.yml`, and in tests | drop only the reference | 2 |
| The roadmap words in `rails/hooks/lib/bilingual.mjs`, `scripts/kit/g2-copy.mjs` and `docs/glossary.md` | keep: `bilingual-form.test.ts` tests a rule of the table on one of them, and the whole table goes with the tools of the conversion | – |
| ADRs, specs, `docs/template-changelog.md`, `docs/normen-vervallen.md`, the rest of `docs/english-conversion.md`, `.kit/rename-map.json`, the lists that are frozen on purpose (`OUDE_KRITIEK` in `padtabel.mjs`, `test/rails/fixtures/padtabel/`, `deliver/`, `ci-cause/`) | keep: history | – |

**What an app receives.** Not the roadmap, its check or a rule about it. Only comments, `docs/operations/incidents.md` and old release notes name it (assembled on 28 December 2026). `.claude/rules/**`, the rulebook, the DoD and the three files of `deliver` that change do not ship, so an issue number of the template in them reaches no app. An app has nothing to do.

### Tests that go or change

The owner's yes is needed per row (R-TEST-02); landing the PR is not enough on its own, as the main session asks before the build.

| Step | Test | What it protects | Where that goes |
|---|---|---|---|
| 1, delete | `test/rails/check-roadmap.test.ts` (withdrawn), `check-roadmap-bewijsvorm.test.ts`, `check-roadmap-dekking.test.ts`, `check-roadmap-structuur.test.ts`, `check-roadmap-unreadable-base.test.ts`, with the folder `test/rails/fixtures/roadmap/` (156 files) | the gate itself | goes with it; the last describe of the first file moves (AC-4) |
| 1, delete | `test/rails/roadmap-adr-archief.test.ts` (withdrawn) | a struck point may name an archived ADR | goes with the gate |
| 1, delete | `test/rails/roadmap-archive-protection.test.ts` (withdrawn) | CODEOWNERS names the archive | goes with the file |
| 1, delete | `test/rails/feiten-specs-roadmap.test.ts` (withdrawn) | the hint on a roadmap id | goes with the hint |
| 1, delete | `test/scripts/expand-roadmap.test.ts` (withdrawn), with `roadmap-dutch.md`, `cases.json` and `words.json` in `deel-e/`; `variants.json` stays, `bilingual-form.test.ts` reads it | both languages of the roadmap words | goes with the readers |
| 1, cases out | `test/rails/built-without-number.test.ts` (AC-1, and the roadmap half of AC-8), `test/rails/spec-and-build.test.ts` (AC-13) | criteria that ADR 0104 withdrew already | nothing is left to protect |
| 1, cases out | `test/rails/metrics-steer.test.ts` (AC-7, and `fase` of AC-5) | recalibration; the ceiling on the list of items | goes (OV-2); AC-1 fixes the new output |
| 1, cases out | `test/rails/gate-base.test.ts` (roadmap cases of AC-6 and AC-7) | the gate on main | `ac-toets` and the five other gates keep their cases |
| 1, change | `test/rails/ac-coverage-base.test.ts` (AC-26) | no base gives no finding of its own | same case without `check:roadmap` |
| 1, change | `test/scripts/facts.test.ts` (`fase`) | the phase facts | AC-1 and AC-2 |
| 1, change | `test/rails/metrics-steer-reading-path.test.ts` (AC-6) | the reading path does not grow with the repo | same test and same limits with only specs and ADRs growing; more extra ADRs than 50, because without the roadmap points the growth is 7.4 KB and the test wants 10 |
| 1, change | `test/rails/required-checks.test.ts` (AC-3, and english-conversion-rulebook/AC-12) | the first point of the DoD | same test with the new words of that point |
| 1, change | `test/rails/deliver-skill-text.test.ts` (leerlus/AC-9) | the chain of evidence of a lesson | same test without the roadmap step |
| 1, change | `test/rails/suppressions-ratchet.test.ts` | the line on the suppressions | same test, new text |
| 1, change | `test/rails/gates-key-readers.test.ts`, `parser-keywords-recall.json` (read by `parser-keywords-forms.test.ts`), one title in `test/rails/check-docs-scripts.test.ts` | lists of files that read a word or key | without the rows of the removed files and the words that left `feiten-tekst.mjs` |
| 2, change | `test/scripts/doc-refs.test.ts`, `old-skills.test.ts`, `test/support/build-skill-checks.ts`, `language/exceptions.json` (read by `check-language.test.ts`), `deel-k/cases.json` (read by `expand-rids.test.ts`) | the exception lists | same lists without the two files |
| 2, change | `test/docs/writing-repo-files.test.ts` (AC-2), `test/hooks/role-gate-before-review.test.ts` (3 cases) | a path at level `gate` gives a notice and no question | same cases with `docs/nieuwe-app.md`, also level `gate`; in the list of the second file, which has that path already, with `starter/renovate.json` |
| 2, change | `test/scripts/pr-merge-joining.test.ts` (7 cases, and 4 samples of a path that is free in an app) | an owner path stops a landing by the main session | same cases with `docs/nieuwe-app.md`: without its row `docs/roadmap.md` falls under `docs/**`, which an agent may land |
| 2, change | `test/scripts/route.test.ts` (one row of minimum-route/AC-7) | an owner path by default gives no judge line at lite | same row with `docs/nieuwe-app.md`, for the same reason |
| 2, change | one row of `test/hooks/role-gate-path-corpus.ts`, recorded in `test/hooks/dropped-rows.json` (owner, 28 December 2026) | `sed -i` on a path at level `gate` gives a notice | same row with `docs/nieuwe-app.md` |
| 2, change | `test/rails/path-table-equivalent.test.ts` (padtabel/AC-2; owner, 28 December 2026) | no path becomes looser than the frozen list | skips exactly the two removed files of that list; a file with such a name that comes back is tested again |
| 2, change | `test/hooks/follow-up-kit.ts` | helper of other tests | without the loader of the removed check |
| 2, words only | the title "the skills from the roadmap (without release: phase 3)" in `test/hooks/agents.test.ts` becomes "the skills of the template (without release)"; comments in `refused-word-forms`, `sessionstart-slank`, `check-secdef`, `migratie-volgorde`, `expand-config`, `review-checklists`, `ontwerp-meten`, `expand-rids`, `bundle-budget`, `public`, `e2e/shell.spec.ts` and the seven tests in `src/core/` that name the roadmap | – | no assertion changes |

None of the deleted files is in `.kit/floor.json`. Names that stay on purpose: `docs/roadmap.md` as a sample path in `check-docs-before-review.test.ts`, `role-gate-rail-gaps.test.ts` and `document-integrity.test.ts`; the command text `pnpm check:roadmap` in `hard-core-rows.ts`; "Known gaps in the role gate" in `role-gate-attack-corpus.test.ts`, which is now the name of the moved section. Sample data that stays: `deel-f/cases.json`, `parser-keywords-hand-list.json` (a frozen sample for the language detector) and `labelled-sample.json`.

## Acceptance criteria

That something is gone gets no lasting test (ADR 0100); the Test plan shows it once.

- **roadmap-removed/AC-1** — Given a DoD with the headings `Always`, `Phase 0 — Evidence` and `Phase 3 — Release`, when `faseOverzicht` runs on it, then the result is exactly `regel` with the text under "Texts" and `dod` with `Always · Phase 0 — Evidence · Phase 3 — Release`. Test: `test/scripts/facts.test.ts`
- **roadmap-removed/AC-2** — Given no DoD, or one without a `## ` heading, then `dod` is `unknown → read docs/dod.md`. Test: `test/scripts/facts.test.ts`
- **roadmap-removed/AC-3** — `docs/operations/gate-limits.md` has one section `Known gaps in the role gate`, R-ROLE-10 names that page and that section, and the section names each gap of this list, frozen in the test: `--arg-file F`, `gh pr -b x review 1 --comment`, `sed -n`, `\u000a`, `git restore <map>`, awk with `-f`, `node -e`, `curl -K`, `curl -d @file`, `node_modules/.bin`, `-execdir`, `cp -l`, `git checkout <ref> <pad>` without `--`, `core.pager`, `git -C <map>`, `--dump-variables`, `coreutils --coreutils-prog`, `CLAUDE_CODE_REMOTE=`. Test: `test/docs/known-gate-gaps.test.ts`
- **roadmap-removed/AC-4** — `doelPad`, `looksLikePath`, `pathExists`, `packageScripts` and `SPEC_STATUS` of `scripts/kit/check-docs.mjs` give the results that the last describe of `check-roadmap.test.ts` fixes today, with the same inputs. Test: `test/rails/check-docs-helpers.test.ts`
- **roadmap-removed/AC-5** — In the real repository `node scripts/kit/feiten.mjs fase` ends with exit 0 and prints under `## fase` exactly the two lines, with the headings of `docs/dod.md`. Test: `test/scripts/facts.test.ts`

## Edge cases

| Situation | What happens | Error code |
|---|---|---|
| A branch from before this PR changes `docs/roadmap.md` | git reports a conflict on a deleted file: drop the change, put a real new point in an issue | n/a |
| A PR completes an issue only in part | no `Closes`; the description says what stays open | n/a |
| An issue number in a text that goes to an app | not allowed: there it points to an issue of the app (see `incidents.md`) | n/a |
| No network | the open work cannot be read; no gate needs it | n/a |
| A point of #1886 becomes due | the owner opens an issue for it and ticks it there | n/a |

## Also affects

- **Specs, by the main session.** `docs/template/specs/roadmap-vinkjes.md` is deleted, as every criterion in it goes (R-CI-06), with its six rows in `.kit/baseline.json`. Withdrawn, in the form `Withdrawn by ADR 0134 (<reason>). Was: …`: compacte-kennisbasis-rails/AC-10, english-conversion-docs/AC-19, english-conversion-expand/AC-14, AC-15 and AC-39,
  gebouwd-zonder-nummer/AC-24, meting-stuurt/AC-7. Rewritten: gebouwd-zonder-nummer/AC-26, gate-basis/AC-6 and AC-7, meting-stuurt/AC-5 and AC-6, vereiste-checks/AC-3, english-conversion-rulebook/AC-12, leerlus/AC-9, onderdrukkingen-ratchet/AC-4, rolhek-aanvalscorpus/AC-5 (the gap stands on the page of limits). In step 2: writing-repo-files/AC-2, agent-samenvoegen/AC-1 and AC-2, english-conversion-rulebook/AC-5, english-conversion-expand/AC-29, english-conversion-tools/AC-7, deliver/AC-23, and the lists they and `build-skills.md` quote.
- **Texts in other specs that become untrue:** `github-front.md`, the binding README sentence; `gebouwd-zonder-nummer.md`, the edge case on a template update and the list of red fixtures; `english-conversion-expand.md`, the edge cases on permanent Dutch readers, common words, the double run and both names at once; `leesbudget.md` AC-8 ("a roadmap item" becomes ticket 28); `rolhek-aanvalscorpus.md`, where a new gap goes; `leerlus.md`, "Owner picks up a lesson".
- **Removed paths in other specs** get `(withdrawn)`: `english-part-tests-retired.md`, `floor-gate.md`, `gate-basis.md`, `gebouwd-zonder-nummer.md`, `meting-stuurt.md`, `specarchief-en-bouwvorm.md`, `vervallen-documenten-weg.md`. `pnpm ratchet` names each one.
- **ADRs:** a line `Revised:` in 0046 (point 27), 0065 (point 5), 0070, 0095, 0104 and 0116.
- **Generated:** CODEOWNERS (`node scripts/kit/codeowners.mjs --schrijf`) and `.kit/parser-keywords.json` (`node scripts/kit/parser-keywords.mjs --write`), after both steps.
- **Changelog:** one fragment in `docs/template-changelog.d/`; it says that an app has nothing to do.
- **Checks:** `pnpm ratchet`, `typecheck`, `lint`, `gate:fast`. `deliver` is not on `ownSkills`, so no `Trials:` line; `check:budget` asks for a `Factory-growth:` line if the skill grows. `check:roadmap` is no required check, so the ruleset does not change. No migration, permission, policy or `test/security/app/resources.ts`.

## Out of scope

- A script that reads, opens or checks issues; labels, milestones or a project board.
- Removing the phases from the DoD or the section `fase` from `feiten.mjs`: hooks, agents and tests call it.
- The content of the issues, and the other pieces of the clean-up at the start of stage H.

## Test plan

- Order: the tester writes AC-1 to AC-5 first; the moved cases are green before the old file goes.
- Once, in the description of the PR: `git grep -il roadmap` outside `docs/template/`, `docs/template-changelog.md` and the places that this spec keeps, with every other hit gone.
- `pnpm pr:verify` on the head, as CI runs the whole suite. The reviewer compares the section on gaps with the old text, gap by gap.
- Tried on 28 December 2026 in a scratch clone: with both files, the check, its modules and tests gone, `pnpm ratchet` and 172 test files that touch these parts were red only at the places named under step 1; without the two rows, 54 test files only at those of step 2; the exception lists and the new sample paths in the tests that read them. Not tried: the whole suite, `lint` and `typecheck`.

## Open questions

- **OV-1 ✅ decided** — 22 open points of the roadmap stand in no issue, as the owner agreed on 28 December 2026 with the list that divided all 54. The trial app (ST-09) is ticket 42, the measured data and the tokens per role are ticket 28, the role gate is ticket 94, versions of apps (ST-12) are tickets 55 to 62, ST-14 is stage G and H; the rest lapses, with git as the archive. The three texts on the role gate move to `gate-limits.md`; the other 19 are: `gate:fast` final; a bug in an app becomes a check (R-PHASE-01 says it); follow-up compact knowledge base; retention of measured data; shrinking binding documents; tokens per role; takeover plan wave 2 and wave 3; enforce the fix loop;
  small points from reviews; Context7; docs-only feedback hook; a `nieuw-test` skill; follow-up on the measurement of ST-09; fewer local safeguards; ST-12; ST-09 (the trial app); ST-14; the ST-01 decisions.
- **OV-2 ✅ decided** — Closing a phase no longer asks for a recalibration of the reading path, without a replacement: plan decision D52 already dropped measurement rounds and token targets.
- **OV-3 ✅ decided** — Agents may open no issue except a lesson (R-ROLE-12), so a new point of work goes to the owner as text. That stays. A route for agents changes the role gate and is a piece of its own, once the asking really gets in the way.
