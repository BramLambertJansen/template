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

- D1 **One PR, in the same kit release as phases 7 and 8.** It is built and landed after PR 2 of phase 8, under the three
  conditions of "Order". No double needs a release in between, except the one word of rule 1, point 9, which stays.
- D2 **Fail closed.** An old word never does something else than an unknown word in the same place. Where the word decides a
  right, a status or a write, an unknown word is an error (rule 2). No parser keeps a list of Dutch words to recognise them.
- D3 **Refusals keep their strength.** The role gate refuses every old name of a command, script or flag that it knew, for
  every role, whatever it said before: a branch or session from before this PR can still have the script and its exclusion
  from the sandbox. The names are one frozen list in `rails/hooks/lib/role-gate.mjs`, `RETIRED_NAMES`. Reading a file that
  holds such a name keeps the forms allowed today (R-ROLE-10, R-ROLE-11).
- D4 **The word table becomes a word list.** `rails/hooks/lib/bilingual.mjs` becomes `parsed-words.mjs`: per concept its
  English words and variants, with `canonical`, `readWords` and `alternation`. The canonical word is English in code,
  output and stored values (`feiten`, now `facts`, prints `built`). `dutchFlags`, `refuseBothNames`, `envValue`, `dutchGates`, `dutchRid`,
  `otherRid`, every inlined copy of a pair and all "both names" errors go.
- D5 **`check:language` is strict per change; the whole tree is proven once.** Rule 3. A scan of the whole tree takes minutes,
  so it is a command (`--all`) with its output in the PR, not a gate.
- D6 **The tools go with their tests** (rule 4). What other checks use of them stays under a name that says what it does.
- D7 **Finished specs follow R-CI-06**: a spec with nothing living left is deleted and git is the history; its living
  criteria move here (rule 5).
- D8 **One Dutch word stays readable:** `geschrapt:` in the rows of `docs/normen-vervallen.md`, which never change. The
  reader takes it only from a row that is on the merge-base; a new row says `dropped:`.
- D9 **No criterion loses its English half.** Before a test of rule 4 goes, the tester lists per `describe` the test that turns
  red when the English word is taken out of the reader. Without such a test the English case moves to the test of that
  reader. The list goes in the PR.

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
- `test/hooks/role-gate-both-names.test.ts` — a frozen list of commands with a verdict per role.

## Reuse and UX

No screen. No new dependency. New messages, verbatim:

```text
.claude/gates.json: unknown key "<key>"
.claude/gates.json: unknown value "<value>" for "<key>"
<script>: unknown flag <flag>
<script>: unknown subcommand <word>
role gate: <name> is a name from before the English names; bring main into this branch and use the name in package.json
```

### Rule 1 — the doubles of names, rule 5

| # | Double | Reader left after PR 2 | What must come first | This PR |
|---|---|---|---|---|
| 1 | old entries in `rails/hooks/` | a branch with old stubs | that branch has `main` | goes |
| 2 | old stubs in `.claude/hooks/` | a session that started before PR 2 | that session started again | goes |
| 3 | `RAILS_ANKER` | a hook started by an old loader; that loader asks for an old entry and is refused (AC-6) | as 1 | goes |
| 4 | names in the role gate | a branch or session from before this PR | — | refused (D3) |
| 5 | globs on old paths in `gates.json` | none: the files are gone | PR 2 landed | goes |
| 6 | `pnpm meting *`, `pnpm issue:leerpunt *` with their scripts | a session with the old settings | — | goes; D3 covers that session |
| 7 | label `leerpunt`, its companions and markers | an app on an older release: only trial apps (OV-2) | labels renamed on GitHub (names, "Order", 5) | goes |
| 8 | prefix `rolhek:` in session logs | local logs from before PR 2 | — | goes; the friction count of those sessions drops out |
| 9 | `issue:leerpunt` in the app guard | an app session that runs during its update, with the script name excluded from the sandbox | a release | **stays**, and still asks (names, AC-21); an issue removes it after the next release |
| 10 | flags, subcommands, keys, values, event argument | none in the repository | PR 2 landed, with every key and value of `gates.json` in English | goes |

Also gone: the seven old R-id prefixes as a readable form, and the environment names `KIT_MELDING`, `GATE_WEINIG_GEHEUGEN`
and `METING_*`.

### Rule 2 — what an old word does afterwards

| Place | Old word gives |
|---|---|
| `.claude/gates.json`, `.claude/gates.app.json`: key at the top | an error in every reader; the role gate exits 2. The known keys are a closed list: `$comment`, `paths`, `maintenance`, `approvers`, `worktreeIgnore`, `lesson`, `testPaths`, `generated`, `migrations`, `mcpReadOnly`, `writeAccess`, `selfLoading`, `merge`, `jsonGates`, `template`, `ownSkills`, `autoRunner`. The form with lists and no `paths` is an error too |
| the same files: column or value of a row, value of `merge`, role in `writeAccess` | an error; a reader that must go on takes the strictest level |
| status line of a spec or ADR | `check-docs` red; the role gate treats every word it does not know as an approval, so it refuses a role that may not approve |
| `Test:`, `(new)`, `(withdrawn)` and the other path markers, spec headings, `template:` | red: the field, file or heading is missing |
| `kind:` and its values, `### When updating` in a fragment | red: unknown key, kind or heading |
| `CHANGED`, `AC text holds`, `Withdrawn by ADR` | red: the change or the lost criterion is not declared |
| a refusal word or "without a prompt" claim in an instruction | not recognised, so the command around it is checked: red or no difference |
| section and fields of a lesson, owner comment, issue title | the lesson is incomplete, or the closing has no evidence: a label, no refusal |
| report of the reviewer at stop | the report is incomplete: the stop is refused |
| flag or subcommand | exit 1 or 2 with the message above, before anything is written or started |
| R-id | red in an added line (rule 3, `old-rids`) |
| environment name | **ignored**: a person set it for memory, metrics or notifications; the fragment names the new ones |
| `Revised:`, `n/a` | **ignored** as ordinary text, like any unknown word: a check for a missing revision line or reason stays red |

Merged fragments still say `soort:`. A merged fragment does not change (`docs:fragment-behoud`), so each goes and comes back
under the next free suffix with `kind:` and an equal body, as `docs/template-changelog.d/README.md` prescribes.

### Rule 3 — the checks that stay

- **`check:language`, per change.** A counted Dutch text or name in a changed file is red unless the same text was in that
  file on the merge-base or moved from another changed file. So an edit inside a Dutch text is red now, and one Dutch text
  no longer pays for another. `Dutch-kept:` stays (ADR 0132, point 3). The counting rules stay: a string of at most two
  words, a string in a test and a file name in a text do not count.
- **`--all`** replaces `--count`: it lists every Dutch text, name and path in the tree and exits 1 when there is one.
- **Exceptions**, the closed list: `docs/reviews/`, `docs/glossary.md`, `.kit/language-words.json`, the fixtures of the
  detector (`test/scripts/fixtures/language/`), `db/migrations/` and `docs/template-changelog.d/` as they are on the base,
  the rows of `docs/normen-vervallen.md` that are on the base, `*.nl.ts` and `copy.nl.ts.tmpl` by full path,
  `db/schema.snapshot.sql` with its frozen copy under `test/rails/fixtures/kit-names/` until the database track is done, and
  the frozen logs and files under `test/scripts/fixtures/ci-cause/` and `test/rails/fixtures/path-table/`.
- **What is left in the tree** is translated in this PR: 316 texts at `31cd3ad56`, among others the example answers in
  `docs/new-app.md`, `Revised:` lines of ADRs, comments behind a `status:` line, and samples in tests; plus the names that
  PR 2 leaves. A name such as `Anna de Vries` in an example becomes an English one.
- **`old-rids`** reads its old prefixes from the alias lines of `docs/normen-vervallen.md` (old id → new id with another
  prefix), the permanent table of ADR 0116, point 4, instead of the rename map.
- **Released changelog and `CHANGED` reasons**: the exception for a translation goes. A released section never changes.
- **`glossary`** stays without the row per map entry. `blame-ignore-revs` and `doc-refs` stay as they are.
- **Violation keys** become English (`dood-pad` > `dead-path`, `merkteken` > `marker`, `paragraaf` > `section`, `pad` >
  `path`, `hoe-norm` > `how-norm`, `spiegel` > `mirror`, `kop-ontbreekt` > `heading-missing`, `kop-leeg` > `heading-empty`,
  `fragment-behoud` > `fragment-retention`, `changelog-behoud` > `changelog-retention`, and the rest by its glossary word), with
  the 36 entries of `.kit/baseline.json` in the same commit.

### Rule 4 — what goes, for one yes of the owner (R-TEST-02)

| Tests that go | Tool that goes | Why nothing is lost |
|---|---|---|
| `test/scripts/`: `bilingual`, `bilingual-form`, `bilingual-table-document`, `g2-copy`, `expand-cli`, `expand-github`, `expand-kit`, `expand-rids`, `env-pairs-table`, `memory-pair`, `new-resource-table`; `test/rails/`: `expand-config`, `expand-document-words`, `expand-statuses`; `test/hooks/`: `expand-cli-gate`, `expand-reports`, `expand-security`; `test/support/`: `env-pairs` with its helper, `rule-ids.ts` | `bilingual-table.mjs`, `g2-copy.mjs`, the Dutch half of the word table | They prove that two languages give one result. The English half: D9. The refusals of `expand-security` move to AC-3 |
| `test/scripts/`: `invariance-` `cli`, `comments-files`, `comments-refs`, `docs`, `measurements`, `merge`, `paths`, `rename`, `rename-program`, `restore`, `runs`, `strings`, `strings-review`, `test-inventory`, `tokens`, with `invariance-kit.ts` | `invariance*.mjs`, `check:invariance` | They test a tool that proves a translation; nothing is left to translate. The parts `check:language` uses keep their tests (AC-21, AC-22) |
| `test/scripts/`: `rename-identifiers`, `rename-identifiers-places` with their kit, `rename-paths`, `rename-map`; `test/rails/`: `rename-map-files`, `renamed-path-levels`, `renamed-path-classes`, `no-old-names` | `rename-*.mjs`, `.kit/rename-map.json` | They test the renames of phases 7 and 8, which are done. A new file gets its level and class from the globs, tested apart |
| `test/scripts/`: `parser-keywords`, `-forms`, `-regenerate`, `-shared` | `parser-keywords.mjs`, `.kit/parser-keywords.json`, `.kit/parser-dutch-words.json` | They list Dutch in parsers; the last run finds none (Test plan) |
| `test/hooks/`: `hook-doors`, `anchor-names`; `test/scripts/`: `refusal-prefix`, `old-skills` | the doors, `RAILS_ANKER`, the old prefix, the check `old-skills` | The second name is gone. An old stub: AC-6. Old skill names: OV-3 |
| `test/scripts/fixtures/english-conversion/` without `language/`, which moves to `test/scripts/fixtures/language/` | — | Fixtures of the tests above |

Cases that go inside tests that stay: the translation cases of `changelog-retention` and `ac-text`; `--count`, the edit
allowance and the masked keywords in `check-language` and `language-detector`; the map row in `glossary`; both names in
`read-gates`, `path-table` and `lesson-labels`; `check:invariance` for the reviewer in `role-gate-read` (that permission goes); the former names in `dropped-rows`, `guard-shrink` and
`shell-reader-differential`; the loader cases that start an old name in `loader-names`. `role-gate-both-names` becomes the test of AC-5. In code go with them: `FORMER_CORPORA`,
`FORMER_FIELDS` and any map of former paths in `dropped-rows.ts`, `withFormerNames`, `withEnglishEnd`, `heredocsBeide`,
and `VLOER_EIGEN` in `guard-shrink.mjs`.

What stays of the tools, renamed: `invariance-scan.mjs` > `comment-ranges.mjs`, `invariance-literals.mjs` >
`literal-spans.mjs`, and `commentFileType` and `fileComments` of `invariance-files.mjs` > `file-comments.mjs`; `identifiers.mjs`
and `markdown-units.mjs` keep their names. Only exports with a reader stay.

### Rule 5 — specs and plan

| Document | What happens |
|---|---|
| `english-conversion-tools`, `-expand`, `-comments`, `-strings`, `-identifiers` | deleted; living criteria are AC-19 to AC-26 here |
| `english-conversion-docs`, `-rulebook`, `-names` | stay as built. A criterion whose test goes becomes `Withdrawn by ADR 0116 — … Was: …` |
| `english-part-tests-retired` | stays; AC-2, AC-4 and AC-16 follow rule 3 |
| `deliver` | AC-22 to AC-26 withdrawn in the same form (OV-3) |
| `docs/english-conversion.md` | deleted; its open lines (database track, `app.export_me()`, the names in `beheeroverzichten`) go to issue #1383 first |
| ADR 0116, 0132, 0135 | one `Revised:` line each: 0116 the phase is done and the plan gone, 0132 rule 3, 0135 the tool is gone. No new ADR: 0116 decided this phase |

A reference to a deleted document names what applies now (this spec, or the ADR), or goes. Only history keeps the old name, as
text without a link: ADRs, `docs/plans/`, the changelog and its fragments.

### Order and owner actions

Conditions before the branch of this PR is made, and again before landing; the PR body shows how each was read:

1. PR 2 of phase 8 is on `main`, and no key or value of `.claude/gates.json` is Dutch.
2. Every open branch, also of an open PR, contains PR 2.
3. **Owner:** every session, also in another checkout or worktree, was started again after PR 2.

Commits: (1) tests of the tester; (2) documents and fragments: every parsed word English; (3) word list, readers, keys;
(4) doubles and `RETIRED_NAMES`; (5) `check:language`, leftovers, exceptions; (6) the last run of the tools, output in the
PR, then tools, tests, specs and plan out. Commit 5 does not depend on the others: it may land earlier as a PR of its own.

Then:

4. **Owner, in the checkout of this PR:** `git rm` of the five old stubs in `.claude/hooks/` (`meting.mjs`, `melding.mjs`,
   `rolhek.mjs`, `statusregel.mjs`, `werkstraat.mjs`); an agent cannot delete there and gives the commands in full.
5. **Owner:** lands the PR, brings the main checkout to `main` and starts every session again. Without condition 3 a session
   with old settings would lose its workflow gates: Claude Code lets a hook pass that does not exist, except the role gate
   (`onFailure: "block"`).

### What an app does

`pnpm kit:update` brings everything; an app goes from the old names to the new ones in one update. The fragment names, under
`### When updating`: `pnpm new:resource --roles` instead of `--rollen`; `GATE_LOW_MEMORY` instead of
`GATE_WEINIG_GEHEUGEN` in a shell profile; start sessions again after the update; an app that stays on an older release writes
lessons that the template no longer finds.

## Acceptance criteria

- **english-conversion-contract/AC-1** — Given `.claude/gates.json` or `.claude/gates.app.json` with a key at the top, a value of `merge` or a role in `writeAccess` that is not in the closed list (`paden`, `onderhoud`, `eigenaar`, `hoofdsessie`, `xyzzy`, and `paden` beside `paths`), or in the form with lists and no `paths`, when a reader loads it, then it throws the message of "Reuse and UX", the role gate exits 2 and `check-docs` is red. Test: `test/hooks/gates-closed-keys.test.ts` (new)
- **english-conversion-contract/AC-2** — Given a row with an unknown column or value (`schrijven`, `altijdVragen`, `besluit-pr`, `xyzzy`), then `rowErrors` names it and `pathLevel` gives `alwaysAsk` and `decision-pr`. Test: `test/hooks/gates-closed-keys.test.ts` (new)
- **english-conversion-contract/AC-3** — Given a developer or tester who writes a status line with `approved`, `accepted`, `built` or any word outside the list (`goedgekeurd`, `gebouwd`, `xyzzy`), by Edit or Write, then the role gate refuses it; `built` it refuses for every role. Test: `test/hooks/status-words.test.ts` (new)
- **english-conversion-contract/AC-4** — Given a frozen list of every Dutch word that the table held before this PR, each in the place where its reader reads it, then the reader gives the same result as for `xyzzy` in that place, and is red in each row of rule 2 that says red; a word of the frozen list without a case fails. Test: `test/rails/retired-words.test.ts` (new)
- **english-conversion-contract/AC-5** — Given the frozen commands with an old name and the verdicts the role gate gave them before this PR, per role, when the new role gate judges them, then every row that starts a program under an old name is refused with the way out, and no other row gets a milder verdict. Test: `test/hooks/role-gate-retired-names.test.ts` (new)
- **english-conversion-contract/AC-6** — Given an anchor with this PR and a branch whose stubs ask for an old hook name, then the role gate and the workflow gates are refused with the existing line, and metrics and status line exit 0. Test: `test/hooks/loader-retired-names.test.ts` (new)
- **english-conversion-contract/AC-7** — Given each old flag and subcommand of the frozen list, also as `--flag=value`, when the script runs, then it exits with an error that names the word, before it writes, starts or fetches something. Test: `test/scripts/retired-flags.test.ts` (new)
- **english-conversion-contract/AC-8** — Given an issue with only the label `leerpunt`, then the lesson workflow and the search for signals treat it as no lesson; with `lesson` nothing changes. Test: `test/scripts/lesson-labels.test.ts`
- **english-conversion-contract/AC-9** — Given a pull request that edits a Dutch text into another Dutch text, or swaps one Dutch text or name for another in the same file, then `check:language` is red and prints the new one; an unchanged or moved text is no finding. Test: `test/scripts/check-language.test.ts`
- **english-conversion-contract/AC-10** — Given a tree with one Dutch text, name or path outside the exceptions, when `check:language --all` runs, then it lists it and exits 1; with none it exits 0, and an unreadable file exits 1. Test: `test/scripts/check-language.test.ts`
- **english-conversion-contract/AC-11** — Given `docs/normen-vervallen.md`, then a row that is on the merge-base is no finding, and a new Dutch row and Dutch prose above the rows are. Test: `test/scripts/check-language.test.ts`
- **english-conversion-contract/AC-12** — The exception list equals the frozen list, and for each entry a Dutch file just outside it is a finding. Test: `test/scripts/check-language.test.ts`
- **english-conversion-contract/AC-13** — The labels and options of the lesson form are exactly the words that the lesson reader knows, so one Dutch label or option of a single word is red too. Test: `test/rails/lesson-template.test.ts` (new)
- **english-conversion-contract/AC-14** — Given a released changelog section that changes in any way, also by a translation, then `check-docs` is red. Test: `test/rails/changelog-retention.test.ts` (new)
- **english-conversion-contract/AC-15** — Given a `CHANGED` comment whose Dutch reason becomes English, then `ac-text` judges it as a changed comment. Test: `test/rails/ac-text.test.ts` (new)
- **english-conversion-contract/AC-16** — Given an added line with an id whose prefix is on the left of an alias line in `docs/normen-vervallen.md`, then `old-rids` is red and names the new id; a missing file or one without alias lines is red too. Test: `test/scripts/old-rids.test.ts` (new)
- **english-conversion-contract/AC-17** — Given a new row `→ geschrapt: <reason>` in `docs/normen-vervallen.md`, then the check is red; the same row on the merge-base and a new row `→ dropped: <reason>` are read. Test: `test/scripts/norms-dropped-word.test.ts` (new)
- **english-conversion-contract/AC-18** — Given a fragment with `soort:`, a Dutch kind or `### Bij een update`, then `check-docs` is red and `template:release` writes nothing. Test: `test/scripts/template-release.test.ts`

Moved from the deleted specs, same behaviour and test; the build gives the tests the new id:

- **english-conversion-contract/AC-19** — The detector finds every Dutch unit of its corpus and pairs, and no English one; Dutch inside a code span, path, identifier, R-id or URL does not count (was tools/AC-3 to AC-5). Test: `test/scripts/language-detector.test.ts`
- **english-conversion-contract/AC-20** — On the labelled sample of 200 units precision is at least 0.98 and recall at least 0.95 (was tools/AC-20). Test: `test/scripts/language-detector.test.ts`
- **english-conversion-contract/AC-21** — The extractor reports prose, comments, strings and test names with their line for Markdown, code, SQL, `#` files, templates, CSS and HTML; `--units <file>` prints them (was tools/AC-6, comments/AC-5 and AC-29, strings/AC-6). Test: `test/scripts/check-language.test.ts`
- **english-conversion-contract/AC-22** — A string of at most two words, a string in a test and a path in a text do not count; names a file chooses are judged apart from texts (was tools/AC-39, identifiers/AC-8 and AC-34). Test: `test/scripts/check-language.test.ts`
- **english-conversion-contract/AC-23** — `blame-ignore-revs` is red for a short, double, unexplained, unreachable or merge SHA, and silent outside the template (was tools/AC-15, AC-26, AC-38). Test: `test/scripts/blame-ignore-revs.test.ts`
- **english-conversion-contract/AC-24** — `glossary` is red for one term with two translations and for an avoided word in an added line, and silent outside the template (was tools/AC-16, AC-17, AC-27). Test: `test/scripts/glossary.test.ts`
- **english-conversion-contract/AC-25** — The docs test of the role gate finds the comment block it reads by its English text (was comments/AC-17). Test: `test/docs/role-gate-closed-docs.test.ts` (new)
- **english-conversion-contract/AC-26** — Given `pnpm new:resource`, then the row and routes it prints for `test/security/app/resources.ts` use the English fields and values and no Dutch one (was identifiers/AC-36). Test: `test/rails/new-resource-security.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A branch from before PR 2 opens a session after landing | Every call is refused (AC-6); bring `main` in from a terminal or from a session in another checkout | n/a |
| A branch from between PR 2 and this PR | Works; old command names are refused (AC-5) | n/a |
| This PR's own branch | The anchor is PR 2: it knows both names, and `gates.json` is English on both sides | n/a |
| Someone comments on a closed lesson from the Dutch time | The check finds no evidence in the Dutch text and adds `lesson-without-evidence`; remove the label by hand | n/a |
| An app reports a lesson with `leerpunt` from an older release | The issue exists but is not found as a lesson (OV-2) | n/a |
| Dutch must stay in a new text | `Dutch-kept: <reason>` in the PR body, as now | n/a |

## Also affects

- Text that names an old word or a tool: `docs/framework.md` (R-CODE-10 loses its transition and the plan, R-WORK-08, R-CI-05, R-CI-06, R-DOC-07),
  `AGENTS.md` ("parsed keywords: own phase"), `docs/operations/agent-walkthrough.md` and `recipes.md` (the invariance steps),
  `docs/template-changelog.d/README.md`, `docs/glossary.md`.
- `ratchet.mjs` loses the channels `rename-map`, `parser-keywords`, `bilingual-table` and `old-skills`; `package.json` loses
  `check:invariance`, `meting` and `issue:leerpunt`.
- `.kit/floor.json`: two titles of `expand-security` move to `status-words`, one `Floor-drop:` line each. The rewritten floor
  test `shell-reader-differential` drops no corpus row: a row with an old name stays, with the verdict of AC-5.
- The starter: `new-resource.mjs`, `memory.mjs`, `check-migrations.mjs`, `read-gates.mjs`, `test/support/env-pairs.ts` out of
  `.kit/starter.json`. `starter/hooks/guard.mjs` does not change.
- `check:new-resource`, `check-core`, `pnpm test:db` and `pnpm ui:check` run. `check:migrations`, `check:secdef`, permission
  tests: n/a — no migration or permission.
- **Protected files, the owner's yes before the edit** (OV-1): `.claude/settings.json` (two exclusions out), `.claude/gates.json`
  (globs on old paths, comment), the five old stubs, `.claude/repo.md`, agents architect and reviewer, skills deliver and spec,
  every other text there that holds a parsed Dutch word; `.github/CODEOWNERS` (generated); `AGENTS.md`, `package.json`,
  `docs/framework.md`.

## Out of scope

- The database track and `app.export_me()`; the names that stay for good (names, D3); a wider vocabulary for the detector.
- The update step that runs `g2Copy` in an app: dropped (OV-4).
- Formal trial sessions in two languages: dropped (OV-5).
- A strict count of short strings and strings in tests, planned in tools/AC-39: dropped (OV-6).

## Test plan

- The tester writes AC-1 to AC-18 red before the build, with the wrong input named in each. The frozen lists of AC-4, AC-5 and
  AC-7 are made from `main` before the build, by reading the word table and running the old role gate, not from the new code.
- Before the tools go, in the PR: `parser-keywords` finds no Dutch literal in a parser, except `geschrapt:`, `RETIRED_NAMES`
  and the app guard; `check:language --all` exits 0; the 36 baseline entries are the same 36 under English keys.
- The attack corpus and the refusal tests give the same or a stricter verdict on every row, against `origin/main`.
- The list of D9, read by the reviewer; the two extra readers get commits 3 and 4.
- By hand before landing: a new session on the branch starts, the role gate refuses `git push origin main` and
  `pnpm issue:leerpunt create a b`, the stop hook runs, and `gates.json` with one Dutch key blocks the next call.
- After landing: a session asked in Dutch answers in Dutch and writes an English commit.

## Open questions

- **OV-1** — May the agents edit the protected files under "Also affects", and may the tests of rule 4 go? Recommendation: yes, one
  approval for both lists; the owner still reads and lands the PR.
- **OV-2** — Stop reading the label `leerpunt`? A trial app that is not updated then writes lessons that nobody finds.
  Recommendation: yes; update or close the trial apps. There is no other app.
- **OV-3** — Drop the check that refuses seven old skill names? Recommendation: yes. The skills and every mention are gone, a
  dead path is still red, and keeping it means keeping a Dutch list.
- **OV-4** — Drop the step that translates the parsed words in an app's own specs and ADRs? Recommendation: yes. No real app
  exists, and the starter ships no check that reads those words.
- **OV-5** — Replace the two trial sessions by the last line of the Test plan? Recommendation: yes. The owner already works
  in Dutch in this repository.
- **OV-6** — Leave short strings and strings in tests uncounted for good? Recommendation: yes. A word like `open` reads as Dutch,
  so a strict count would mostly find English; the reviewer reads these.
- **OV-7** — Translate the last 316 Dutch texts in this PR? Recommendation: yes, and land them earlier as a separate PR when a
  session is free, because they block nothing.
