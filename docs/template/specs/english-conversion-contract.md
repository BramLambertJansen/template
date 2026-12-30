---
status: approved
namespace: english-conversion-contract
---

# English conversion, phase 9: contract

Route: **ultra** (role gate, hook loading, `.claude/**`, a standing check, removal of tests).

## Goal

The repository reads and writes one language: every parser knows only the English word, Dutch input is an error where the
word decides something, the doubles and the conversion tools are gone, and `check:language` keeps it that way.

File names are those after PR 2 of phase 8 ([english-conversion-names](english-conversion-names.md), "names" below).

Decisions, confirmed by the owner with the merge:

- D1 **One PR, in the same kit release as phases 7 and 8.** It lands after PR 2 of phase 8, under the conditions of
  "Order". No double needs a release in between, except the word of rule 1, point 9, which stays.
- D2 **Fail closed.** An old word never does something else than an unknown word in the same place. Where the word decides a
  right, a status or a write, an unknown word is an error (rule 2). No parser keeps a list of Dutch words to recognise them.
- D3 **Refusals keep their strength.** The role gate refuses every old name of a command, script or flag that it knew, for
  every role: a branch or session from before this PR can still have the script and its exclusion from the sandbox. They are
  one frozen list in `rails/hooks/lib/role-gate.mjs`, `RETIRED_NAMES`. Reading a file with such a name keeps the forms
  allowed today (R-ROLE-10, R-ROLE-11).
- D4 **The word table becomes a word list.** `rails/hooks/lib/bilingual.mjs` (withdrawn) becomes `parsed-words.mjs`: per concept its
  English words and variants, with `canonical`, `readWords` and `alternation`. The canonical word is English in code, output
  and stored values. `dutchFlags`, `refuseBothNames`, `envValue`, `dutchGates`, `dutchRid`, `otherRid`, every inlined copy of
  a pair and all "both names" errors go. The lazy loader `scripts/kit/word-table.mjs` (withdrawn) goes too: as built,
  `facts.mjs` and `pnpm-install.mjs` hold their English words themselves, so they need no `rails/`.
- D5 **`check:language` is strict per change** (rule 3). A scan of the whole tree takes minutes, so it is a command
  (`--all`) with its output in the PR, not a gate.
- D6 **The tools go with their tests** (rule 4). What other checks use of them stays under a new name.
- D7 **Finished specs are deleted** (R-CI-06); their living criteria move here (rule 5).
- D8 **History is read in Dutch in one place only:** `geschrapt:` in the rows of `docs/normen-vervallen.md` that are on the
  merge-base; a new row says `dropped:`. This replaces the longer list in D4 of `english-conversion-expand` (rule 6).
- D9 **No criterion loses its English half.** AC-4 also proves per word that its reader reads the English one.
- D10 **Two old forms go too**, because nothing writes them any more. `gates.json` with lists instead of `paths`: its keys are
  unknown now, so it is an error in every reader. A status line `built` that reads as `approved`: no document has one, and
  `built` becomes a word outside the list.
- D11 **Dropped from the plan:** the update step that translates an app's own documents (no real app, and the starter has no
  check that reads those words); trial sessions in two languages (the last line of the Test plan replaces them); a strict
  count of short strings and strings in tests (`open` reads as Dutch, so it would mostly find English).

## Roles and who sees what

No app role or permission changes. Rights of the agent roles: equal or stricter (AC-3, AC-5).

## Data changes (with grants)

n/a — no table, migration or grant. The Dutch names and messages in the database are a track of their own
([english-conversion-database](english-conversion-database.md)).

## Routes and error codes

n/a — no route or error code.

## Integration

n/a — no external service. The label on GitHub: rule 1, point 7.

## Copy the shape of

- `rails/hooks/lib/document-words.mjs` — words of a reader from one list.
- `scripts/kit/floor.mjs` — a closed list of keys; `unknown key …` is an error.
- `test/hooks/role-gate-retired-names.test.ts` (before: `role-gate-both-names`) — a frozen list of commands with a verdict per role.

## Reuse and UX

No screen. No new dependency. New messages, verbatim:

```text
.claude/gates.json: unknown key "<key>"
.claude/gates.json: unknown value "<value>" for "<key>"
.claude/gates.json: "paths" is missing
<file>: unknown status "<word>"
<script>: unknown flag <flag>
<script>: unknown subcommand <word>
role gate: <name> is a name from before the English names; bring main into this branch and use the name in package.json
```

### Rule 1 — the doubles of names, rule 5

| # | Double | Reader left after PR 2 | What must come first | This PR |
|---|---|---|---|---|
| 1 | old entries in `rails/hooks/` | a branch with old stubs | that branch has `main` | goes |
| 2 | old stubs in `.claude/hooks/` | a session that started before PR 2 | that session started again | goes |
| 3 | `RAILS_ANKER` | a hook started by an old loader, which is refused (AC-6) | as 1 | goes |
| 4 | names in the role gate | a branch or session from before this PR | — | refused (D3) |
| 5 | globs on old paths in `gates.json` | none: the files are gone | PR 2 landed | goes |
| 6 | `pnpm meting *`, `pnpm issue:leerpunt *` with their scripts | a session with the old settings | — | goes; D3 covers that session |
| 7 | label `leerpunt`, its companions and markers | an app on an older release: only trial apps (OV-2) | labels renamed on GitHub (names, "Order", 5) | goes |
| 8 | prefix `rolhek:` in session logs | local logs from before PR 2 | — | goes; their friction count drops out |
| 9 | `issue:leerpunt` in the app guard | an app session that runs during its update | a release | **stays**, and still asks (names, AC-21); an issue removes it after the next release |
| 10 | flags, subcommands, keys, values, event argument | none in the repository | PR 2 landed, with every key and value of `gates.json` in English | goes |

Also gone: the seven old R-id prefixes as a readable form, and the environment names `KIT_MELDING`, `GATE_WEINIG_GEHEUGEN`
and `METING_*`.

### Rule 2 — what an old word does afterwards

| Place | Old word gives |
|---|---|
| `.claude/gates.json`, `.claude/gates.app.json`: key at the top | an error in every reader; the role gate exits 2. The known keys are a closed list: `$comment`, `paths`, `maintenance`, `approvers`, `worktreeIgnore`, `lesson`, `testPaths`, `generated`, `migrations`, `mcpReadOnly`, `writeAccess`, `selfLoading`, `merge`, `jsonGates`, `template`, `ownSkills`, `autoRunner`. A reader that needs the path table also throws without `paths` |
| the same files: column or value of a row, value of `merge`, role in `writeAccess` | an error; a reader that must go on takes the strictest level |
| status line of a spec or ADR | `check-docs` red. **New behaviour in the role gate**, which today reads such a line as no status: it refuses to write a word outside the list, `built` among them, for every role; on the base such a word counts as decided (AC-3) |
| `Test:`, `(new)`, `(withdrawn)` and the other path markers, spec headings, `template:` | red: the field, file or heading is missing |
| `kind:` and its values, `### When updating` in a fragment | red: unknown key, kind or heading |
| `CHANGED`, `AC text holds`, `Withdrawn by ADR` | red: the change or the lost criterion is not declared |
| a refusal word or "without a prompt" claim in an instruction | not recognised, so the command around it is checked: red or no difference |
| section and fields of a lesson, owner comment, issue title | the lesson is incomplete, or the closing has no evidence: a label, no refusal |
| report of the reviewer at stop | the report is incomplete: the stop is refused |
| flag or subcommand | the script exits 1 or 2 with the message above, before anything is written or started. The role gate refuses the flags it knew (D3); an old subcommand it judges as an unknown word, never milder than before |
| R-id | red in an added line (rule 3, `old-rids`) |
| environment name | **ignored**: it decides no right; the fragment names the new ones |
| `Revised:`, `n/a` | **ignored** as ordinary text; the check for a missing revision line or reason stays red |

**One loader.** `gatesFrom` in `path-table.mjs` takes the place of `dutchGates` and checks the closed list. A file that reads
`gates.json` without it is red, except a frozen list: `runner-authority.mjs` (`autoRunner`; missing means no automatic
runner), `templateFromGates`, `new-app.mjs`, `kit-card.mjs` (`template`), `check-docs-drift.mjs` (advice only) and
`read-gates.mjs` (`template`, `maintenance`; it ships to the starter without the path table). To the last one a missing
`maintenance` means "an app"; a file with the old key is already red in `check-docs` and stops the role gate.

Merged fragments still say `soort:` and may not change, so each goes and comes back under the next free suffix with `kind:`
and an equal body, as `docs/template-changelog.d/README.md` prescribes.

### Rule 3 — the checks that stay

- **`check:language`, per change.** A counted Dutch text or name in a changed file is red unless that file had it at least as
  often on the merge-base, or it moved from another changed file. So an edit inside a Dutch text is red now, and one
  Dutch text no longer pays for another. `Dutch-kept:` (ADR 0132, point 3) and the counting rules (AC-22) stay.
- **`--all`** replaces `--count`: it lists every Dutch text, name and path in the tree and exits 1 when there is one.
- **Exceptions**, the closed list: `docs/reviews/`, `docs/glossary.md`, `.kit/language-words.json`, the fixtures of the
  detector (`test/scripts/fixtures/language/`), `db/migrations/` and `docs/template-changelog.d/` as they are on the base,
  the rows of `docs/normen-vervallen.md` that are on the base, `*.nl.ts` and `copy.nl.ts.tmpl` by full path,
  `db/schema.snapshot.sql` with its frozen copy under `test/rails/fixtures/kit-names/` until the database track is done, and
  the frozen logs and files under `test/scripts/fixtures/ci-cause/` and `test/rails/fixtures/path-table/`. For names also
  a generated `*.gen.ts` file, and the five names of `keptNames` in `.kit/language-words.json`, each for its own file.
- **What is left in the tree** is translated in this PR, or earlier in a PR of its own: 316 texts at `31cd3ad56` (example
  answers in `docs/new-app.md`, `Revised:` lines of ADRs, samples in tests) and the names that PR 2 leaves. A name such as
  `Anna de Vries` in an example becomes an English one.
- **`old-rids`** reads its old prefixes from the alias lines of `docs/normen-vervallen.md` (old id → new id with another
  prefix), the permanent table of ADR 0116, point 4, instead of the rename map. In the template only, as now.
- **Released changelog and `CHANGED` reasons**: the exception for a translation goes (AC-14, AC-15).
- **`glossary`** stays without the row per map entry. `blame-ignore-revs` and `doc-refs` stay as they are.
- **Violation keys** become English, each by its glossary word (`dood-pad` > `dead-path`, `kop-ontbreekt` >
  `heading-missing`, `fragment-behoud` > `fragment-retention`), with the 36 entries of `.kit/baseline.json` in the same commit.

### Rule 4 — what goes, for one yes of the owner (R-TEST-02)

| Tests that go | Tool that goes | Why nothing is lost |
|---|---|---|
| every `test/*/expand-*` (10); `test/scripts/`: `bilingual`, `bilingual-form`, `bilingual-table-document`, `g2-copy`, `env-pairs-table`, `memory-pair`, `new-resource-table`; `test/support/`: `env-pairs.test.ts`, `rule-ids.ts` | `bilingual-table.mjs`, `g2-copy.mjs`, the Dutch half of the word table | They prove that two languages give one result. The English half: AC-4; the refusals of `expand-security`: AC-3 |
| `test/rails/built-reference` | `builtReference` | Nothing calls it, and it reads a line that no document has (D10) |
| every `test/scripts/invariance-*` (15 tests and their kit) | `invariance*.mjs`, `check:invariance` | They test a proof of a translation; nothing is left to translate. The parts `check:language` uses: AC-21, AC-22 |
| every `test/scripts/rename-*`; `test/rails/`: `rename-map-files`, `renamed-path-levels`, `renamed-path-classes`, `no-old-names` | `rename-*.mjs`, `.kit/rename-map.json` | The renames are done. A new file gets its level and class from the globs, tested apart |
| `test/scripts/`: `parser-keywords`, `-forms`, `-regenerate`, `-shared` | `parser-keywords.mjs`, `.kit/parser-keywords.json`, `.kit/parser-dutch-words.json` | They list Dutch in parsers; the last run finds none (Test plan) |
| `test/hooks/`: `hook-doors`, `anchor-names`; `test/scripts/`: `refusal-prefix`, `old-skills` | the doors, `RAILS_ANKER`, the old prefix, the check `old-skills` | The second name is gone. An old stub: AC-6. Old skill names: OV-3 |
| `test/scripts/fixtures/english-conversion/` without `language/`, which moves to `test/scripts/fixtures/language/` | — | Fixtures of the tests above |

Cases that go inside tests that stay: the translation cases of `changelog-retention` and `ac-text`; `--count`, the edit
allowance and the masked keywords in `check-language` and `language-detector`; the map row in `glossary`; both names in
`read-gates`, `path-table` and `lesson-labels`; `check:invariance` for the reviewer in `role-gate-read` (that permission
goes); the former names in `dropped-rows`, `guard-shrink` and `shell-reader-differential`; the loader cases that start an old
name in `loader-names`. `role-gate-both-names` becomes `role-gate-retired-names` (AC-5). In code go with them:
`FORMER_CORPORA`, `FORMER_FIELDS` and any map of former paths in `dropped-rows.ts`, `withFormerNames`, `withEnglishEnd`,
`heredocsBeide`, and `VLOER_EIGEN` in `guard-shrink.mjs`.

Cases of the two old forms (D10). Found by a run of the tests with a reader that refuses them:

| Form | The case goes | The case stays, the fixture or word changes |
|---|---|---|
| lists in `gates.json`; in code `oldForm`, `OLD_CRITICAL` and the fallback on `gates` | `test/rails/`: `path-table` (`path-table/AC-6`, AC-12), `check-docs-path-table` (AC-11), `app-path-table` ("old shape stays unchanged"), `check-docs-maintenance` (without `alwaysAsk`; `alwaysAsk` outside `beforeReview`), `check-docs-before-review` (`beforeReview` outside the gates); `test/scripts/pr-merge-path-table` (AC-5 (b)); `test/hooks/`: `role-gate-before-review` (`beforeReview` missing or no list), `role-gate-maintenance` (`alwaysAsk` missing or no list) | rows in `paths`, same verdict: the rest of `check-docs-maintenance`, `check-docs-before-review` and `role-gate-maintenance`; `test/hooks/`: `trusted-base-anchor`, `role-gate-script`, `role-gate`; `test/rails/`: `check-docs`, `check-docs-gates`, `check-docs-write-right`, `check-docs-write-right-template`, `check-core`, `template-repo`; `test/scripts/lesson-owner`. Same refusal, new message or row name: `codeowners-template-regime`, `facts-route`, `pr-merge-joining`, `app-path-table` (with an app file). `path-table-kit.ts`, `pr-merge` and `pr-merge-size-sample` drop the dead key `agentMerge`. `gates-30cc352.json` stays as data of `path-table/AC-2` |
| status line `built` read as `approved` | `test/rails/`: `ac-coverage` (AC-17; the rows with an old line in AC-23 and AC-25), `ac-coverage-base` (those in AC-18, AC-19 and AC-34), `built-without-number` (AC-9; the framework half of AC-28), `spec-archive-document-state` (AC-12), `spec-archive-check-docs` (AC-11), `check-docs-dead-path`, `check-docs-spec-discipline`; `test/scripts/facts-per-folder`; `test/hooks/`: `role-gate-built-derived` (an unchanged old line), `authority` (one row) | the refusals of a new `built` line and of the marker, with the English words: `ac-coverage-base`, `role-gate-built-derived`, `role-gate-decision-route`, `refusal-rule-id`. Status `approved` in the fixture: `build-form-review`, `spec-archive-document-state` (AC-7), `check-docs-helpers`, `authority`, `merge-spec-status` |

Tests that stay and change, because a helper or a double goes; what they prove does not change:

| Tests | What replaces it |
|---|---|
| 10 that import `rule-ids.ts`: `test/docs/cloud-pr-route`; `test/hooks/role-gate-` `merge-word`, `template-specs`; `test/rails/` `eslint-route`, `built-without-number`, `behavior-baseline`, `lesson-update-docs`, `reading-budget-instructions`, `coherence-checks-roles`; `test/scripts/safeguards` | `ruleId('R-…')` becomes the English id as text: the rulebook has no other |
| 22 that import `env-pairs`: `test/hooks/` `notification`, `metrics`, `refusal-rule-id`; `test/rails/` `ci-in-parts`, `gate-fast-memory`, `reading-budget`, `metrics-` `labels`, `overview`, `per-role`, `sandbox-workflow`, `semantics-kit.ts`, `volume`, `without-external-review`; `test/scripts/` `safeguards`, `browser-worker-budget`, `friction`, `guard-shrink`, `metrics-signals`, `retro-skills`, `retro`, `signals`, `vitest-workers` | the helper becomes `test/support/env.ts`: `envWithout(process.env, 'GATE_LOW_MEMORY')` and `envWith(process.env, { METRICS_DIR: dir })` give a copy with only that name cleared or set. `test/setup/tmp-root.ts` and `metrics-watch*` name `METRICS_DIR` |
| `test/rails/repo-kit.ts`, `test/scripts/ratchet-modules-loose`, `test/support/build-skill-checks.ts` | the rename map, the keyword file, the rows of the four channels and two history paths go |
| `test/scripts/` `word-table-module`, `starter-overlays`; `test/rails/build-design-skill` | the loader of `parsed-words.mjs`; the cuts for `dutchFlags`, `toDutchFlags` and `refuseBothNames` go with that code in `starter-overlays.mjs`; the shipped file is still free of `rails/` |
| `signal-answers`, `ac-coverage`, `spec-headings`, `app-lesson`, `issue-lesson`, `lesson-lint`; `workflow-shared-steps` | the word list; the new module names below |

What stays of the tools, renamed: `invariance-scan.mjs` > `comment-ranges.mjs`, `invariance-literals.mjs` >
`literal-spans.mjs`, and `commentFileType` and `fileComments` of `invariance-files.mjs` > `file-comments.mjs`; `identifiers.mjs`
and `markdown-units.mjs` keep their names. Only exports with a reader stay.

### Rule 5 — specs and plan

| Document | What happens |
|---|---|
| `english-conversion-tools`, `-expand`, `-comments`, `-strings`, `-identifiers` | deleted; the table "Where the old criteria are" below |
| `english-conversion-docs`, `-rulebook` | stay as built. A criterion whose test goes becomes `Withdrawn by ADR 0116 — … Was: …` |
| `english-conversion-names` | stays. In the same form: AC-5 (AC-5 here), AC-9 (AC-8), AC-17 (AC-7), the second half of AC-13 and of AC-26 (AC-6), `toolchain-herstel` in AC-24 (AC-6), and each criterion whose test goes. "Nothing is needed for `.claude/gates.app.json`" and "after apps have had this release" change to what this spec says |
| `padtabel` | AC-6, AC-11, AC-12 and (b) of AC-5 withdrawn by ADR 0116 in that form (D10); ADR 0079 gets a `Revised:` line |
| `gebouwd-zonder-nummer`, `specarchief-en-bouwvorm` | AC-17 of the first, AC-11 and AC-12 of the second withdrawn in that form (D10; ADR 0104 gets a `Revised:` line). In the first: AC-18, AC-19, AC-20, AC-23 and AC-25 lose the part about an old line, with the three edge cases on it; AC-19, AC-20 and AC-21 name `status: built` and `(not yet built)`; AC-28 finds no built line in `docs/framework.md` either. A `built` line on the base may still become `approved` (AC-3) |
| `english-part-tests-retired` | stays; AC-2, AC-4 and AC-16 follow rule 3 |
| `deliver` | AC-22 to AC-26 withdrawn in the same form (OV-3) |
| `ui-language`, `english-conversion-database`, ADR 0117 | their status word is still Dutch; in commit 2 `approved`, `proposed`, `proposed` |
| `docs/english-conversion.md` | deleted; its open lines (database track, `app.export_me()`, the names in `beheeroverzichten`) go to issue #1383 first |
| ADR 0116, 0132, 0135 | one `Revised:` line each: 0116 the phase is done, the plan and the rename map are gone (it calls the map a permanent bridge; git holds it), 0132 rule 3, 0135 the tool is gone. No new ADR: 0116 decided this phase |

A finished spec that says a script reads both languages, or an old environment name, says what is read now. Another Dutch
word in code font there stands for the English form in `docs/glossary.md`; that list says so at the top.

A reference to a deleted document names what applies now, or goes. Only history (ADRs, `docs/plans/`, the changelog and its
fragments) keeps the old name, as text without a link.

### Rule 6 — readers of history

| Reader and Dutch word | After this PR | Why nothing is missed |
|---|---|---|
| the update text of `pnpm kit:update`, the release sections in `template:release` and `check-docs`: `### Bij een update` | English only; `kit:update` already is (`kit-pr-text.mjs`) | every released section in `docs/template-changelog.md` has the English heading, and the notes of a release are made from that file. `eerst in een eigen PR` has no reader |
| lesson check: `## Leerpunt` in a merged PR, `achterhaald:`, `duplicaat van`, `opgelost:`, old issue forms | English only | it reads them when an issue closes or gets a comment, and every open lesson has English headings. A closed Dutch one: Edge cases |
| `docs/normen-vervallen.md`: `geschrapt:` | **stays**, rows on the base only (D8) | the rows never change |
| `Herzien:`, `(nog niet gebouwd)`, `status: gebouwd` | English only | no line, criterion or status in `docs/` has one; in prose it is text |
| `metrics`: `hoofdsessie` in local records | an actor of its own | new records say `main-session` |

### Order and owner actions

Conditions before the branch of this PR is made, and again before landing; the PR body shows how each was read:

1. PR 2 of phase 8 is on `main`, and no key or value of `.claude/gates.json` is Dutch.
2. Every open branch, also of an open PR, contains PR 2.
3. **Owner:** every running session, also in another checkout or worktree, was started after its own checkout held PR 2.
4. The labels `lesson`, `lesson-incomplete` and `lesson-without-evidence` exist on GitHub, and no open issue has an old one;
   the output of both searches goes in the PR.

Commits: (1) tests of the tester; (2) documents and fragments: every parsed word English, with the status words of rule 5;
(3) word list, readers, keys; (4) doubles and `RETIRED_NAMES`; (5) `check:language`, leftovers, exceptions, which may land
earlier as a PR of its own; (6) the last run of the tools, output in the PR, then tools, tests, specs and plan out.

Then:

5. **Owner, in the checkout of this PR:** `git rm` of the five old stubs in `.claude/hooks/` (`meting.mjs`, `melding.mjs`,
   `rolhek.mjs`, `statusregel.mjs`, `werkstraat.mjs`) and of the two that PR 2 of phase 8 left: the old loader `laden.mjs`
   and the dead stub `effect.mjs`; an agent cannot delete there and gives the commands in full. No test may need these
   files any more by then (`hook-doors` goes, rule 4).
6. **Owner:** lands the PR and brings the main checkout to `main`. A session on a branch that lacks PR 2 stops before that
   branch brings in `main` and starts again after it (Edge cases).

### What an app does

`pnpm kit:update` brings everything; an app goes from the old names to the new ones in one update. The fragment names, under
`### When updating`: `pnpm new:resource --roles` instead of `--rollen`; `GATE_LOW_MEMORY` instead of
`GATE_WEINIG_GEHEUGEN` in a shell profile; English keys and values in `.claude/gates.app.json`, if the app has one, in the
same update, or its checks stop; start sessions again; an app on an older release writes lessons that the template no longer
finds. A phase 8 fragment that says nothing is needed for that file comes back under the next free suffix with this text.

## Acceptance criteria

- **english-conversion-contract/AC-1** — Given `.claude/gates.json` or `.claude/gates.app.json` with a key at the top, a value of `merge` or a role in `writeAccess` that is not in the closed list (`paden`, `onderhoud`, `eigenaar`, `hoofdsessie`, `xyzzy`, `paden` beside `paths`, and the old lists of the frozen file of `30cc352`), or without `paths` for a reader of the path table, when a reader loads it, then it throws the message of "Reuse and UX", the role gate exits 2 and `check-docs` is red; a file outside the frozen list of readers that reads `gates.json` without the loader is red. Test: `test/hooks/gates-closed-keys.test.ts` and `test/rails/gates-key-readers.test.ts`
- **english-conversion-contract/AC-2** — Given a row with an unknown column or value (`schrijven`, `altijdVragen`, `besluit-pr`, `xyzzy`), then `rowErrors` names it and `pathLevel` gives `alwaysAsk` and `decision-pr`. Test: `test/hooks/gates-closed-keys.test.ts`
- **english-conversion-contract/AC-3** — Given a status line that is written by Edit or Write, then the role gate refuses `approved` and `accepted` for the developer and the tester, and for every role `built` and any word outside the list: `goedgekeurd`, `gebouwd`, `gebouwd # #12` and `xyzzy` in a spec, `Status: geaccepteerd` and `Status: vervangen door 0001` in an ADR. Given a spec or ADR on the base with such a word, then deleting, rewriting and changing its status get the verdict of the same document with `approved` or `accepted`. Test: `test/hooks/status-words.test.ts`
- **english-conversion-contract/AC-4** — Given a frozen list of every word pair that the table held before this PR, each in the place where its reader reads it, then the English word gives the result written in the list, and the Dutch word the same result as `xyzzy` in that place, red in each row of rule 2 that says red; a pair or a word of the new list without a case fails. Test: `test/rails/retired-words.test.ts`
- **english-conversion-contract/AC-5** — Given the frozen commands with an old name and the verdicts the role gate gave them before this PR, per role, when the new role gate judges them, then every row that starts a program under an old name, or gives it an old flag that the gate knew, is refused with the way out, and no other row gets a milder verdict. The rows have each name bare, with `pnpm run`, with options before the name, behind `env` or a variable, inside a shell, as second command, and each script by relative and absolute path. Test: `test/hooks/role-gate-retired-names.test.ts`
- **english-conversion-contract/AC-6** — Given an anchor with this PR and a branch whose stubs ask for an old hook name, then each prints the line of today for a hook that is not found; the role gate, the workflow gates and session start exit 2 (a session start stops nothing), and metrics, notification, status line and toolchain repair exit 0. Test: `test/hooks/loader-retired-names.test.ts`
- **english-conversion-contract/AC-7** — Given each old flag and subcommand of the frozen list, also as `--flag=value`, when the script runs, then it exits with an error that names the word, before it writes, starts or fetches something. Test: `test/scripts/retired-flags.test.ts`
- **english-conversion-contract/AC-8** — Given an issue with only the label `leerpunt`, then the lesson workflow and the search for signals treat it as no lesson; with `lesson` nothing changes. Test: `test/scripts/lesson-labels.test.ts`
- **english-conversion-contract/AC-9** — Given a pull request that edits a Dutch text into another Dutch text, swaps one Dutch text or name for another in the same file, or adds a second copy of a Dutch text that the file has once, then `check:language` is red and prints the new one; an unchanged or moved text is no finding. Test: `test/scripts/check-language.test.ts`
- **english-conversion-contract/AC-10** — Given a tree with one Dutch text, name or path outside the exceptions, when `check:language --all` runs, then it lists it and exits 1; with none it exits 0, and an unreadable file exits 1. Test: `test/scripts/check-language.test.ts`
- **english-conversion-contract/AC-11** — Given `docs/normen-vervallen.md`, then a row that is on the merge-base is no finding, and a new Dutch row and Dutch prose above the rows are. Test: `test/scripts/check-language.test.ts`
- **english-conversion-contract/AC-12** — The exception list equals the frozen list, and for each entry a Dutch file just outside it is a finding. Test: `test/scripts/check-language.test.ts`
- **english-conversion-contract/AC-13** — The labels and options of the lesson form are exactly the words that the lesson reader knows, so one Dutch label or option of a single word is red too. Test: `test/rails/lesson-template.test.ts`
- **english-conversion-contract/AC-14** — Given a released changelog section that changes in any way, also by a translation, then `check-docs` is red. Test: `test/rails/changelog-retention.test.ts`
- **english-conversion-contract/AC-15** — Given a `CHANGED` comment whose Dutch reason becomes English, then `ac-text` judges it as a changed comment. Test: `test/rails/ac-text.test.ts`
- **english-conversion-contract/AC-16** — Given an added line with an id whose prefix is on the left of an alias line in `docs/normen-vervallen.md`, then `old-rids` is red and names the new id; in the template a missing file or one without alias lines is red too, and outside it the check is silent. Test: `test/scripts/old-rids.test.ts`
- **english-conversion-contract/AC-17** — Given a new row `→ geschrapt: <reason>` in `docs/normen-vervallen.md`, then the check is red; the same row on the merge-base and a new row `→ dropped: <reason>` are read. Without a merge-base the check is red. Test: `test/scripts/norms-dropped-word.test.ts`
- **english-conversion-contract/AC-18** — Given a fragment with `soort:`, a Dutch kind or `### Bij een update`, then `check-docs` is red and `template:release` writes nothing. Test: `test/scripts/template-release.test.ts`

Moved from the deleted specs, same behaviour and test; the build gives the tests the new id:

- **english-conversion-contract/AC-19** — The detector finds every Dutch unit of its corpus and pairs, and no English one; Dutch inside a code span, path, identifier, R-id or URL does not count. Test: `test/scripts/language-detector.test.ts`
- **english-conversion-contract/AC-20** — On the labelled sample of 200 units precision is at least 0.98 and recall at least 0.95. Test: `test/scripts/language-detector.test.ts`
- **english-conversion-contract/AC-21** — The extractor reports prose, comments, strings and test names with their line for Markdown, code, SQL, `#` files, templates, CSS and HTML; `--units <file>` prints them. Test: `test/scripts/check-language.test.ts`
- **english-conversion-contract/AC-22** — A string of at most two words, a string in a test and a path in a text do not count; names a file chooses are judged apart from texts. Test: `test/scripts/check-language.test.ts`
- **english-conversion-contract/AC-23** — `blame-ignore-revs` is red for a short, double, unexplained, unreachable or merge SHA, and silent outside the template. Test: `test/scripts/blame-ignore-revs.test.ts`
- **english-conversion-contract/AC-24** — `glossary` is red for one term with two translations and for an avoided word in an added line, and silent outside the template. Test: `test/scripts/glossary.test.ts`
- **english-conversion-contract/AC-25** — The docs test of the role gate finds the comment block it reads by its English text. Test: `test/docs/role-gate-closed-docs.test.ts`
- **english-conversion-contract/AC-26** — Given `pnpm new:resource`, then the row and routes it prints for `test/security/app/resources.ts` use the English fields and values and no Dutch one. Test: `test/rails/new-resource-security.test.ts`
- **english-conversion-contract/AC-27** — `canonical` gives the word itself for a word of its concept and the main word for a variant, and nothing for a word of another concept, another case or an empty text; an unknown concept throws. Test: `test/scripts/parsed-words.test.ts`

**Where the old criteria are.** Every criterion of the five deleted specs that is not withdrawn there. A test that stays gets
the new id from this table; an id of a criterion that is gone goes.

| Deleted spec | Criteria | Now |
|---|---|---|
| expand | 4, 5, 6, 8 | AC-3 and AC-4 |
| expand | 10, 11, 13, 21, 22, 24, 25, 26, 31, 33, 37, 43, 44, 45 | AC-4: the English word in its place |
| expand | 1, 41 / 16 / 20 / 19, 36 / 29 | AC-27 / AC-1, AC-2 / AC-5 / AC-7 / AC-16 |
| expand | 2, 3, 9, 12, 17, 18, 23, 27, 28, 30, 32, 34, 35, 42 | gone: two languages or two sets of ids in one run, or the copy tool |
| tools | 3, 4, 5 / 20 / 6, 39 / 7 | AC-19 / AC-20 / AC-21, AC-22 / AC-12 |
| tools | 15, 26, 38 / 16, 17, 27 | AC-23 / AC-24 |
| comments; strings | 5, 29 / 17 / 6; 6 | AC-21 / AC-25 / gone, AC-15 is the opposite; AC-21 |
| identifiers | 8, 34 / 39 / 36 | AC-22 / AC-10 / AC-26 |
| tools; comments; strings; identifiers | 1, 2, 9 to 14, 18, 19, 21 to 23, 28 to 34, 36; 1 to 4, 28; 1 to 5; 2, 3, 6, 7, 32, 33, 35, 37, 38, 40 to 43 | gone with the rename map and tool, the keyword file and `check:invariance` |

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A branch from before PR 2 opens a session after landing | Every call is refused (AC-6); bring `main` in from a terminal or from a session in another checkout | n/a |
| A session that started on a checkout without PR 2, while its branch brings in `main` | Its settings name stubs that are gone. The role gate blocks every call (`onFailure: "block"`), but Claude Code skips the other gates. So stop it first (condition 3, step 6) | n/a |
| A branch from between PR 2 and this PR | Works; old command names are refused (AC-5) | n/a |
| This PR's own branch | The anchor is PR 2: it knows both names, and `gates.json` is English on both sides | n/a |
| Someone comments on a closed lesson from the Dutch time | The check finds no evidence in the Dutch text and adds `lesson-without-evidence`; remove the label by hand | n/a |

## Also affects

- Text that names an old word or a tool: `docs/framework.md` (R-CODE-10, R-WORK-08, R-CI-05, R-CI-06, R-DOC-07; R-DOC-10
  prescribes the marker in Dutch), `AGENTS.md` ("parsed keywords: own phase"), in `docs/operations/` `agent-walkthrough.md`
  (the invariance steps; "Built follows from the AC coverage", the path markers, "Existing built lines", the withdrawn
  form), `recipes.md`, `maintaining-skills.md` and `presorting-lessons.md`; `docs/template-changelog.d/README.md`,
  `docs/glossary.md`.
- `ratchet.mjs` loses the channels `rename-map`, `parser-keywords`, `bilingual-table` and `old-skills`; `package.json` loses
  `check:invariance`, `meting` and `issue:leerpunt`.
- `.kit/floor.json` and `floor-list`: two titles of `expand-security` move to `status-words`, one `Floor-drop:` line each.
  `shell-reader-differential` drops no corpus row: a row with an old name stays, with the verdict of AC-5.
- The deny rule on the label `gate-wijziging` in `.claude/settings.json` stays, a named exception: no refusal goes.
- The starter: `new-resource.mjs`, `memory.mjs`, `check-migrations.mjs`, `read-gates.mjs`; `env.ts` for `env-pairs.ts` in
  `.kit/starter.json`. `starter/hooks/guard.mjs` does not change.
- `check:new-resource`, `check-core`, `pnpm test:db` and `pnpm ui:check` run; no migration or permission changes.
- **Protected files, the owner's yes before the edit** (OV-1): `.claude/settings.json` (two exclusions out), `.claude/gates.json`
  (globs on old paths, comment), the loader (`toolchain-herstel` out) and the five old stubs in `.claude/hooks/`, the agents
  architect and reviewer and the skills deliver and skill-sharpen (parsed Dutch words), `.claude/rules/database.md`
  (R-CODE-10); `.github/CODEOWNERS` (generated); `AGENTS.md`, `package.json`, `docs/framework.md`.

## Out of scope

- The database track and `app.export_me()`; the names that stay for good (names, D3); a wider vocabulary for the detector.
- What D11 drops.

## Test plan

- The tester writes AC-1 to AC-18 red before the build, with the wrong input named in each. The frozen lists of AC-4, AC-5 and
  AC-7 are made from `main` before the build, by reading the word table and running the old role gate, not from the new code.
- Before the tools go, in the PR: `parser-keywords` finds no Dutch literal in a parser, except `geschrapt:`, `RETIRED_NAMES`
  and the app guard; `check:language --all` exits 0; the 36 baseline entries are the same 36 under English keys.
- The attack corpus gives the same or a stricter verdict on every row, against `origin/main`.
- `role-gate-maintenance` and `trusted-base-anchor` are green with rows in `paths` before the old form goes, same verdicts.
- The two extra readers get commits 3 and 4.
- By hand before landing: a new session on the branch starts, the role gate refuses `git push origin main` and
  `pnpm issue:leerpunt create a b`, and the stop hook runs. A Dutch key in `gates.json` counts only from the anchor: AC-1.
- After landing: a session asked in Dutch answers in Dutch and commits in English.

## Open questions

- **OV-1** — May the agents edit the protected files under "Also affects", and may the tests in the first table of rule 4 and
  the cases below it go? They test the translation tools, two languages side by side and two old forms that nothing writes.
  Recommendation: yes, one approval for both lists; the owner still reads and lands the PR.
- **OV-2** — Stop reading the label `leerpunt`? A trial app that is not updated then writes lessons that nobody finds.
  Recommendation: yes; update or close the trial apps. There is no other app.
- **OV-3** — Drop the check that refuses seven old skill names? Recommendation: yes. The skills and every mention are gone, a
  dead path is still red, and keeping it means keeping a Dutch list.

With the merge the owner also drops three things the plan promised (D11): the step that translates an app's own documents, the
trial sessions in two languages, and the strict count of short strings.
