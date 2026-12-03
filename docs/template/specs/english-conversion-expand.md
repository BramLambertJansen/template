---
status: voorstel
namespace: english-conversion-expand
---

# English conversion, phase 2: expand

## Doel

Make every parser, config reader and command-line reader of the template accept both the Dutch and the English form of
what it reads, so that phases 3 to 8 of the English conversion (ADR 0116, plan `docs/english-conversion.md`) can
translate a document, a config file or a command line without a gate going silently blind (P1: expand → migrate →
contract). Phase 2 renames nothing and removes no Dutch; phase 9 removes the Dutch forms.

Owner decisions (2026-12-03, approval of every recommendation of the phase 2 inventory, numbered D1–D12 there):

- D1: one spec with parts. Each part is one PR, owner-merged, merged serially in the order of the table below.
- D2: the canonical internal form during expand is the Dutch word. A reader maps an English word to its Dutch
  counterpart before any comparison. Downstream comparisons, ratchet keys (`.kit/baseline.json`), JSON output keys and
  result file names stay byte-equal, so no baseline migrates in phase 2 and phase 9 flips the canonical side in one
  place.
- D3: the double run of G2 uses a deterministic substitution of the parsed words from the shared table (deel A), not a
  machine translation of prose. Plan line "G2 double run" is reworded accordingly in the deel A PR.
- D4: readers whose input is immutable history keep their Dutch form after phase 9, on a closed list (Randgevallen,
  "Permanent Dutch readers"). Phase 9 makes Dutch input red everywhere else.
- D5: phase 2 bullet 3 of the plan is reworded. `feiten.mjs` has no R-id lookup; the R-id readers are `check-docs`
  rule 10, `ALTIJD_HARD` in `scripts/kit/schaduw.mjs`, invariance B1 and the tests that read the rulebook (deel K).
- D6: double CI names (C2) move to phase 8, which already says "the code accepts both names before GitHub changes".
  Only `leerpunt-bewijs` of the required checks is Dutch, and nothing is renamed in phase 2.
- D7: the legacy forms `status: gebouwd # #<n>; gevalideerd` and the `agentMerge` values stay Dutch-only. `gebouwd` and
  `built` are no pair of the table: `built` is never an owner status. A `status: built` line counts as a built line
  (`GEBOUWD_REGEL` in `rails/hooks/lib/ac-dekking.mjs`), so everything that refuses a new `status: gebouwd` refuses it
  too: `check-docs` (gebouwd-zonder-nummer/AC-19), the role gate for every role (`nieuweGebouwdRegel`,
  gebouwd-zonder-nummer/AC-20) and `canRecordStatus` in `rails/hooks/lib/task-authority.mjs`.
- D8: a config file or row that holds both the Dutch and the English name of one key is an error, as `paden` beside its
  old name is today (`rails/hooks/lib/padtabel.mjs`, `PADEN_NAAST_OUD`).
- D9: an English keyword that is a common English word gets a tighter anchor than its Dutch form (Randgevallen,
  "Common English words"). Such extra forms are accepted variants of one glossary term, not second translations.
- D10: the only protected file phase 2 edits is `.claude/agents/reviewer.md` (deel I), with a main-session Edit;
  `docs/operations/review-checklists.md` (write `vrij`) changes in the same PR. `.claude/settings.json`, the hook stubs,
  `.claude/hooks/laden.mjs` and skill permission patterns wait for phase 8.
- D11: dead items are removed rather than made bilingual, each in its own owner PR outside this spec: the
  `gateMarker` key of `.claude/gates.json`, the stub `.claude/hooks/effect.mjs` and `isFunctionalUiSpec` in
  `rails/hooks/lib/functional-ui.mjs`.
- D12: the glossary conflicts found by the inventory are settled as listed under Datawijzigingen; the new terms go into
  "Proposed terms" of `docs/glossary.md` in the deel A PR and the owner confirms them with its merge (P4).

| Part | Area | Plan items | Depends on |
|---|---|---|---|
| deel A | spec, glossary rows, shared word table, its strict channel, G2 copy | P4, G2, T | — |
| deel B | security pairs: status readers of the role gate, `ALTIJD_HARD` aliases | risk map 1, 2, A6, G1 | A |
| deel C | spec and ADR statuses in every other reader | risk map 1, G1, G2 | B |
| deel D | spec and ADR document words: headings, markers, `Toets:`, `Herzien:`, norm words | risk map 1, G1, G2 | C |
| deel E | roadmap and facts | risk map 1, 8, G1, G2 | A |
| deel F | config keys and values | risk map 5, G1, G2 | A |
| deel G | CLI flags and subcommands | risk map 6, A6, G1 | A, F |
| deel H | GitHub text: lesson section, issue form, owner comments, labels | risk map 1, 4, G1, G2 | A |
| deel I | hook reports and agent-read words | risk map 1, G1 | A |
| deel J | generators and the rest of the kit | risk map 1, 8, G1 | A |
| deel K | R-ids | phase 2 bullet 3, G1 | A, B |

Merging is serial in the order A to K. After each merge the next open PR brings in `origin/main` with a merge commit,
never a rebase (R-WERK-12), and gets a fixdiff review of the merge result (R-WERK-11). Deel F merges before any part
whose fixtures use an English config key, because the hooks read their code from `main`. Every part is on `main`
before phase 3 starts. Files that several parts edit: `rails/hooks/lib/bilingual.mjs` (each part adds its concepts),
`docs/glossary.md`, `.kit/rename-map.json` (state flips), `rails/hooks/lib/rolhek.mjs` (B, F, G),
`scripts/kit/check-docs.mjs` (C, D, F, K) and `docs/english-conversion.md`.

Route and classification (R-WERK-02; the main session names it in each PR, the reviewer checks it):

- Every part is full route and risk work (R-WERK-04): it changes what a gate or the role gate accepts. A separate
  tester writes the red tests first (T), against the current code or a stub with the final signature.
- Parts that touch `rails/hooks/**` (A, B, C, D, F, G, I, K) are on a `besluit-pr` path: the owner reviews them in
  substance (R-ROL-05) and merges. The other parts are on `eigenaar` paths and are owner-merged (R-REPO-01).
- Who writes what (R-WERK-10, R-ROL-01, R-ROL-02): the tester writes `test/**` and every fixture under
  `test/scripts/fixtures/english-conversion/expand/`. The main session writes `rails/hooks/**`, `scripts/**` and
  `.kit/` (write `voorReview`, which the role gate refuses the developer), the protected Edit of deel I, and the docs of
  each part. No developer subagent is used for this spec.

Rules for every part:

- Canonicalise at the reader, before any comparison (D2). A downstream literal comparison stays untouched; the test
  shows it is reached with an English input.
- Every word pair comes from `rails/hooks/lib/bilingual.mjs` (deel A), never from a second local list, with two
  exceptions: `rails/hooks/lib/padtabel.mjs` stays import-free because `app:init` and `check-core` copy it, and a test
  pins its inlined pairs equal to the table (deel F); R-id prefixes come from the `rid-prefix` entries of
  `.kit/rename-map.json` (deel B and K), which the table does not hold.
- G1: each changed reader gets a red fixture in Dutch and one in English, and a negative English fixture where the
  English word is common (D9). Existing tests of the Dutch form stay unchanged (R-TEST-02).
- G2: a reader that compares a base with a head gets the three runs of Randgevallen "Double run" on its corpus.
- Dutch test data lives in fixture files under `test/scripts/fixtures/english-conversion/expand/`, never inline in a
  `*.test.ts`; test names and assertion messages are English.
- A test file names only the AC ids of its own part (`scripts/kit/ac-toets.mjs`). Each part's PR removes the `(nieuw)`
  marker from the Toets of its own ACs when it adds the test file.
- No new dependency (R-SEC-06). New files get English names (ADR 0116 decision 2); prose and output are English;
  parsed Dutch keywords stay Dutch until phase 9.
- A config key, value, flag, subcommand or label pair that a part makes readable gets a `.kit/rename-map.json` entry
  with state `both` in the same PR (C1, C2); the deel A channel ties the two.

Path facts (`node scripts/kit/feiten.mjs pad <pad>`, at the deel A commit):

| Path | Write | Decision |
|---|---|---|
| `docs/template/specs/english-conversion-expand.md` | `gate` | `eigenaar` |
| `rails/hooks/lib/*.mjs` (new and existing) | `voorReview` | `besluit-pr` |
| `scripts/kit/*.mjs` (new and existing) | `voorReview` | `eigenaar` |
| `test/**` | `gate` | `eigenaar` |
| `.kit/rename-map.json`, `.kit/parser-keywords.json` | `voorReview` | `eigenaar` |
| `docs/glossary.md`, `docs/operations/review-checklists.md` | `vrij` | `agent` / `eigenaar` (the owner confirms proposed glossary terms with the merge, P4) |
| `.claude/agents/reviewer.md` | protected (main-session Edit) | `eigenaar` |
| `.github/**`, `.claude/gates.json` | `altijdVragen` | `besluit-pr` (not changed in phase 2) |

Whoever writes a new path runs `feiten.mjs pad` for it first; a different result goes to the owner.

## Rollen en wie wat ziet

n.v.t. — developer tooling; no app role and no data visible to users. The role gate keeps every refusal it has; an
English form of a refused command or path stays refused (A6, deel B and G).

## Datawijzigingen (met grants)

n.v.t. — no database and no migration. Repository files:

- `rails/hooks/lib/bilingual.mjs` (deel A, new): import-free, builtins only, loadable by the role gate. It exports
  `WORDS`, a frozen object of concepts; each concept is `{ pairs: [[dutch, english], ...], kind?: <rename-map kind> }`.
  It exports `canonical(concept, word)`, which returns the Dutch word for a Dutch or English word of that concept and
  `undefined` otherwise, and `alternation(concept)`, a regex source of every Dutch and English word of the concept,
  escaped, longest first. Deel A ships two concepts: `specStatus` with exactly the pairs `voorstel`/`proposed`,
  `goedgekeurd`/`approved` and `vervallen`/`withdrawn` (not `gebouwd`/`built`, D7), and `adrStatus` with
  `voorgesteld`/`proposed`, `geaccepteerd`/`accepted`, `vervangen door`/`superseded by` and `vervallen`/`withdrawn`.
  Each later part adds the concepts it reads, with their glossary rows, in its own PR. "Tied kinds" are the rename-map
  kinds a concept may name: `config-key`, `config-value`, `cli-flag`, `subcommand` and `label`; `rid-prefix` is not a
  tied kind.
- `.kit/rename-map.json`: each part adds the entries of kind `config-key`, `config-value`, `cli-flag`, `subcommand` or
  `label` that it makes readable, with state `both`. No entry is renamed in phase 2.
- `.kit/parser-keywords.json` (deel A): class corrections the inventory found: `werkmapNegeer` is `config`, `soort:` in
  `scripts/kit/template-release.mjs` is `document`, `leerpunt` in `scripts/kit/check-docs.mjs` is `config`;
  `./recepten.mjs` in `scripts/kit/recept-rolhek.mjs` is a module path and leaves the list if the `parser-keywords`
  channel stays green without it.
- `docs/glossary.md` (deel A): new rows under "Proposed terms". Settled conflicts (D12): `geschrapt:` → `dropped:`;
  `### Bij een update` → `### When updating`; gates key `mcpLezen` → `mcpReadOnly`; `nieuwe-app.mjs koppel` → `connect`;
  spec heading `Raakt ook` → `Also affects`; owner comment `opgelost:` → `resolved:` and fragment kind `opgelost` →
  `fixed`, as two rows; `melding` → `notify`; `statusregel` → `statusline`; `hoofdsessie` as a config value →
  `main-session`; `--deel` → `--shard`; evidence kind `integratie` → `integration-test`; spec front-matter key
  `sjabloon` → `template`. Ruleset result codes keep one spelling in both modules (deel J). The deel A PR adds the rows
  that deel A to D read; each later part adds its own rows in its PR, so the owner confirms a term with the part that
  uses it.
- `test/scripts/fixtures/english-conversion/expand/` (each part): fixtures per part, Dutch and English.

## Routes en foutcodes

n.v.t. — no API route, permission or error code.

## Koppeling

n.v.t. — no external service. Deel H freezes GitHub texts it reads as fixtures, read once with `gh api` by the main
session; the tests never call GitHub.

## Kopieer de vorm van

- `scripts/kit/glossary.mjs` — `glossaryRows` and the whole-word test of `tokenViolations`; the shape of the deel A
  channel that ties every pair to a glossary row.
- `scripts/kit/rename-map.mjs` — `readRenameMap` and the `inTemplate` guard; deel A reads the `both` entries the same
  way.
- `rails/hooks/lib/ac-dekking.mjs` — `eigenaarStatus` as the one spec-status normaliser that several readers share
  (line 76); deel B and C route every status reader through one such function.
- `rails/hooks/lib/padtabel.mjs` — `PADEN_NAAST_OUD`: an old and a new key side by side is an error (D8, deel F).
- `test/rails/schaduw-kit.ts` — temporary git repos with a merge-base for the base/head runs of G2.
- `test/scripts/ratchet-modules-los.test.ts` — the run-on-its-own contract of the new ratchet module of deel A.

## Hergebruik en UX

- Bestaande componenten: n.v.t. — no UI. Reused modules: `scripts/kit/glossary.mjs`, `scripts/kit/rename-map.mjs`,
  `scripts/kit/ratchet.mjs`, `scripts/kit/basis.mjs`, `rails/hooks/lib/ac-dekking.mjs`,
  `rails/hooks/lib/document-state.mjs`.
- Staten per scherm: n.v.t. — no screen. Exit codes of existing CLIs do not change.
- Alle zichtbare tekst letterlijk (English, R-CODE-10):
  - deel A channel `bilingual-table`: `bilingual table: <concept> pair "<dutch>" / "<english>" has no row in
    docs/glossary.md`; `bilingual table: <concept> has "<word>" twice`; `bilingual table: <concept> pair "<word>" has
    the same Dutch and English`; `bilingual table: <concept> pair "<dutch>" / "<english>" has no rename map entry of kind
    <kind> in state both`; `bilingual table: rename map entry <kind> <old> in state both is in no concept`.
  - deel F: `<file>: key "<dutch>" and "<english>" both present` for D8.
  - existing messages of each changed reader stay as they are; an English input that a reader refuses gets the same
    message as its Dutch form.
  - each ratchet module run on its own: `<name>: run through pnpm ratchet`.
- Focusvolgorde en toetsenbord: n.v.t. — no UI.

## Acceptatiecriteria

Deel A — shared word table, glossary tie, G2 copy

- **english-conversion-expand/AC-1** — Given `WORDS` with the concepts `specStatus` and `adrStatus`, when
  `canonical(concept, word)` runs on each Dutch and each English word of a concept, then it returns the Dutch word; on a
  word of another concept, a case variant that the concept does not list, or an empty string it returns `undefined`; and
  `alternation(concept)` matches exactly those words as a whole and none of `approvedx`, `pro posed` or `voorstel2`.
  Toets: `test/scripts/bilingual.test.ts` (nieuw)
- **english-conversion-expand/AC-2** — Given a table with a pair whose words have no glossary row (Dutch cell and
  English cell each holding the word as a whole word), a word twice in one concept, a pair with the same Dutch and
  English, a pair of a concept with `kind` that has no rename-map entry of that kind in state `both`, or a `both` entry
  of a tied kind that is in no concept, when the strict channel `bilingual-table` runs, then each case is red with its
  own message, the committed table is green, and outside the template the channel returns nothing. Toets:
  `test/scripts/bilingual.test.ts` (nieuw)
- **english-conversion-expand/AC-3** — Given a Markdown text and a list of concepts, when `g2Copy(text, concepts)` runs,
  then every whole-word Dutch word of those concepts outside fenced code is replaced by its English word, longest first,
  a word inside a longer word (`voorstellen`) is left, the result of a second run equals the first, and an unknown
  concept throws. Toets: `test/scripts/g2-copy.test.ts` (nieuw)

Deel B — security pairs

- **english-conversion-expand/AC-4** — Given a spec whose status goes from `voorstel` or `proposed` to `goedgekeurd`
  or `approved`, when a developer or tester writes it, then the role gate refuses all four combinations as it refuses
  the Dutch one today; deel B replaces the regex in `approvesSpec` (`rails/hooks/lib/rolhek.mjs`) by the status that
  `documentInfo` reads. A change that only swaps `goedgekeurd` for `approved` with an equal digest is no approval.
  Toets: `test/hooks/expand-security.test.ts` (nieuw)
- **english-conversion-expand/AC-5** — Given a spec or ADR whose status line holds an English status of the table,
  when `documentInfo` in `rails/hooks/lib/document-state.mjs` reads it, then its status is the canonical Dutch status,
  so a status swap with an equal digest is `vrij` and not `besluit`, and a decision record (`readRegistry` in
  `rails/hooks/lib/task-authority.mjs`) with status `built` is refused as one with `gebouwd` is. Toets:
  `test/hooks/expand-security.test.ts` (nieuw)
- **english-conversion-expand/AC-6** — Given a new spec status line `status: built` or `status: built # #12`, when
  `check-docs` runs, when any role writes it through the role gate, and when `canRecordStatus` checks it, then each
  refuses it as it refuses a new `status: gebouwd` (gebouwd-zonder-nummer/AC-19 and AC-20); `documentInfo` gives no
  valid status for it, and `eigenaarStatus` reads it as no owner status. Toets: `test/hooks/expand-security.test.ts`
  (nieuw)
- **english-conversion-expand/AC-7** — Given a shadow row in `.kit/schaduw.json` whose `rids` holds `R-ROLE-08`,
  `R-WORK-09`, `R-LAYER-08` or `R-PRIN-04`, when the schaduw register is checked, then it is refused like
  `R-ROL-08`, `R-WERK-09`, `R-LAAG-08` and `R-PRINC-04`, because `altijdHard` maps each prefix through the `rid-prefix`
  entries of `.kit/rename-map.json` whatever their state. Toets: `test/hooks/expand-security.test.ts` (nieuw)

Deel C — statuses everywhere else

- **english-conversion-expand/AC-8** — Given specs and ADRs with English statuses (`approved`, `withdrawn`,
  `accepted`, `superseded by 0012`), when `ac-dekking`, `check-docs`, `ac-toets`, `spec-koppen`, `feiten-secties`,
  `feiten-tekst`, `new-resource`, `check-new-resource`, `foutcode-status` and `zonder-prompt` read them, then each gives
  the same result as for the Dutch statuses; an unknown English status (`accept`) is refused as an unknown Dutch one is.
  Toets: `test/rails/expand-statuses.test.ts` (nieuw)
- **english-conversion-expand/AC-9** — Given a copy of `docs/template/specs` and `docs/template/adr` made with
  `g2Copy` for the status concepts, when `check-docs` and `feiten.mjs specs` run on the Dutch base and English head,
  on the English base and head, and on the Dutch base and head, then their results are equal after canonicalising the
  violation keys. Toets: `test/rails/expand-statuses.test.ts` (nieuw)

Deel D — spec and ADR document words

- **english-conversion-expand/AC-10** — Given a spec with the English headings of its template (full and mini), the
  front-matter key `template: mini`, `n/a — reason`, `Test:` with a backticked path and the markers `(new)`,
  `(example)` and `(withdrawn)`, when `spec-koppen`, `ac-toets` and `check-docs` run, then each gives the same result
  as for the Dutch form, also when the spec mixes Dutch and English headings and keywords; `N/A — reason` is read as
  `n/a — reason`; `Test:` without a backticked path and a bare `n/a` are refused as their Dutch defects are. Toets:
  `test/rails/expand-document-words.test.ts` (nieuw)
- **english-conversion-expand/AC-11** — Given an ADR with `Revised:` lines and an AC withdrawn as `Withdrawn by ADR
  <n> … Was: …`, when `document-state` and `ac-dekking` read them, then they count as `Herzien:` and `Vervallen door
  ADR`; an old `Herzien:` line that a translation PR relabels to `Revised:` with an equal remainder is not a changed
  revision line, in the three runs of Randgevallen "Double run". Toets: `test/rails/expand-document-words.test.ts`
  (nieuw)
- **english-conversion-expand/AC-12** — Given a spec translated with `g2Copy` for the concepts of deel D, when
  `ac-toets` and `spec-koppen` compare the Dutch base with the English head, then no AC is reported as new or changed
  and no heading as missing. Toets: `test/rails/expand-document-words.test.ts` (nieuw)
- **english-conversion-expand/AC-13** — Given a `.claude/rules/*.md` file with a section headed `How (not a norm)`
  (bare, as a Markdown heading or bold, with or without a colon) that holds a norm word, including the English
  counterparts `may not` and `exclusively` of `mag niet` and `uitsluitend`, when `check-docs` rule 12 runs, then it
  reports the norm word as it does under `Hoe (geen norm)`; `required` and other descriptive words stay outside the list
  (`scripts/kit/check-docs.mjs`, the note above `NORMWOORD`). Toets: `test/rails/expand-document-words.test.ts` (nieuw)
- **english-conversion-expand/AC-31** — Given a test file with a new comment line `CHANGED (… <ns>/AC-n …)` and one
  with `AC text holds`, when `ac-tekst` (rule 20) compares it with the merge-base, then it gives the same result as for
  `GEWIJZIGD` and `AC-tekst klopt`; `CHANGED` without an AC id in the comment is no marker. Toets:
  `test/rails/expand-document-words.test.ts` (nieuw)

Deel E — roadmap and facts

- **english-conversion-expand/AC-14** — Given a roadmap with the English headings `Now`, `Next`, `Parked` and
  `Decisions`, items with `back when:`, `trigger:` at the start of an item, `phase <n>, part <n>`, `Done when:`,
  `Done:` and `State:`, when `check-roadmap`, `feiten-tekst`, `roadmap-herijking` and `leespad-feiten` run, then each
  gives the same result as for the Dutch roadmap, also when Dutch and English items are mixed; `metric` in a trigger is
  read as `metrics`, and `as of <YYYY-MM-DD>` beside `State:` as the dated state Dutch `Stand:` marks; `trigger:` in the
  middle of a sentence and `part <n>` without `phase <n>,` before it are not keywords. Toets:
  `test/scripts/expand-roadmap.test.ts` (nieuw)
- **english-conversion-expand/AC-15** — Given `docs/roadmap.md` copied with `g2Copy`, when `check-roadmap` (R1, R4 and
  the `[x]` rule) and `roadmap-herijking` (`openPerFase`) run in the three runs of Randgevallen "Double run", then each
  gives the same verdict as Dutch against Dutch. Toets: `test/scripts/expand-roadmap.test.ts` (nieuw)

Deel F — config keys and values

- **english-conversion-expand/AC-16** — Given `.claude/gates.json` with the English names of its keys and values,
  including `paths`, `maintenance`, `write`, `decision`, `alwaysAsk`, `beforeReview`, `approvers`, `worktreeIgnore`,
  `lesson`, `testPaths`, `generated`, `migrations`, `mcpReadOnly`, `writeAccess`, `selfLoading` and the value `free`,
  when each reader that loads it runs, then it reaches the same decision as for the Dutch file. The readers are
  `rails/hooks/lib/rolhek.mjs` (config load), `rails/hooks/lib/rolhek-context.mjs`, `rails/hooks/lib/padtabel.mjs`,
  `rails/hooks/lib/runner-authority.mjs`, `isTemplate` and `inTemplate` in `scripts/kit/template-release.mjs` (the guard
  of every template-only channel), and in `scripts/kit/`: `check-docs`, `check-docs-drift`, `check-core`,
  `check-migrations`, `check-roadmap`, `draai-proef`, `leerpunt-check`, `mapindeling`, `merge-door`, `pr-merge`,
  `pr-verify`, `reviewpakket`, `schaduw`, `template-status`, `codeowners` and `app-init`. An English-only `selfLoading`,
  `maintenance` or `generated` still protects, and an English-only `maintenance` keeps every template-only channel
  active. The tester greps for further readers of the keys; the PR body lists the result, and a missing reader becomes
  a new AC by the main session with an owner decision. Toets:
  `test/rails/expand-config.test.ts` (nieuw)
- **english-conversion-expand/AC-17** — Given a config file or a path-table row with both the Dutch and the English name
  of one key, when it is loaded, then it is an error naming both keys, for `.claude/gates.json` and `.kit/schaduw.json`.
  Toets: `test/rails/expand-config.test.ts` (nieuw)
- **english-conversion-expand/AC-18** — Given `.kit/schaduw.json` with the English keys `name`, `kind`, `end`,
  `threshold`, `adjusted` and the values `adjust` and `remove`, when the register is validated in the three runs of
  Randgevallen "Double run" (working tree against merge-base), then it gives the same result as the Dutch row; the
  inlined pairs of `padtabel.mjs` equal the table. Toets: `test/rails/expand-config.test.ts` (nieuw)

Deel G — CLI flags and subcommands

- **english-conversion-expand/AC-19** — Given each `cli-flag` and `subcommand` entry of `.kit/rename-map.json` in
  state `both` (deel G adds one per Dutch flag and subcommand of `scripts/kit/`, `rails/hooks/` and the `.sh` scripts
  that read one), when the script parses its arguments, then both give the same result, an unknown flag stays a usage error, and a
  duplicate check sees `--alle` and `--all` together as one flag given twice. Toets: `test/scripts/expand-cli.test.ts`
  (nieuw)
- **english-conversion-expand/AC-20** — Given a command the role gate refuses or limits for a role (including
  `--sta-wijzigingen-toe` and the reviewer read lists), when the same command is given with the English flag or
  subcommand, then the role gate gives the same answer: it refuses `--allow-changes` as it refuses
  `--sta-wijzigingen-toe` (`rails/hooks/lib/rolhek.mjs`), and `scripts/runner.sh` accepts both flags. The issue-label
  allow-list (`LEERPUNT` in `rolhek.mjs`) stays Dutch-only until phase 8, because GitHub has no `lesson` label yet.
  Toets: `test/scripts/expand-cli.test.ts` (nieuw)

Deel H — GitHub text

- **english-conversion-expand/AC-21** — Given PR bodies with `## Lesson`, `step`, `evidence`, `no test:`, `metrics:`,
  `no baseline:`, `### Scenario #<n>` with `Prompt:`, `Start state:` and `Criterion:`, and `without <a>/3, with <b>/3`,
  when `leerpunt.mjs` and `leerpunt-bewijs.mjs` read them, then each gives the same result as the Dutch body; a block
  that mixes languages counts each run once. Toets: `test/scripts/expand-github.test.ts` (nieuw)
- **english-conversion-expand/AC-22** — Given owner comments `outdated:`, `duplicate of #<n>` and `resolved:`, issue
  bodies with the English issue-form labels and kind options, the labels `lesson`, `lesson-incomplete` and
  `lesson-without-evidence` beside the Dutch ones, and the English toolchain issue title, when `leerpunt-check.mjs`,
  `leerpunt.mjs` (owner comment `outdated:` and the `lesson` label), `pr-merge.mjs` and `check-toolchain.mjs` read
  them, then each gives the same result as the Dutch form; the scripts keep writing the Dutch label and title.
  Toets: `test/scripts/expand-github.test.ts` (nieuw)
- **english-conversion-expand/AC-23** — Given frozen fixtures of merged PR bodies with `## Leerpunt` and owner comments
  read from GitHub, when they are copied with `g2Copy` and read again, then the results equal those of the frozen
  originals. Toets: `test/scripts/expand-github.test.ts` (nieuw)

Deel I — hook reports and agent-read words

- **english-conversion-expand/AC-24** — Given a reviewer report with `## Findings`, `Runner evidence: … green on …` or
  `approved subject to runner checks`, when the stop hook of `rails/hooks/lib/werkstraat.mjs` reads it, then it gives
  the same result as for `## Bevindingen`, `Runnerbewijs: … groen op …` and `goedgekeurd onder voorbehoud van
  runnerchecks`; these three are the only report forms parsed at stop. Toets: `test/hooks/expand-reports.test.ts`
  (nieuw)
- **english-conversion-expand/AC-25** — Given metrics records with `Schaduw` or `hoofdsessie` and the English
  `Shadow` or `main-session`, when `rails/hooks/lib/meting.mjs`, `scripts/kit/meting.mjs` and
  `scripts/kit/meting-schaduw.mjs` read them, then they give the same result for both; given `KIT_NOTIFY=off` beside
  `KIT_MELDING=uit`, `rails/hooks/lib/melding.mjs` sends no notification for either; given `RAILS_ANCHOR` beside
  `RAILS_ANKER`, `rails/hooks/lib/objecten.mjs` and `rails/hooks/lib/toolchain-herstel.mjs` read either name, a value
  under both names is an error (D8), and `rails/hooks/lib/check-env.mjs` removes both names from the environment of the
  checks the hook starts. Toets: `test/hooks/expand-reports.test.ts` (nieuw)

Deel J — generators and the rest of the kit

- **english-conversion-expand/AC-26** — Given the English forms of the headings and keywords that `recepten`,
  `recept-rolhek`, `foutcode-status`, `zonder-prompt`, `normen` (`dropped:`), `template-release` (`kind:`, `### When
  updating`, the fragment kinds), `check-schillen`, `app-init`, `snapshot-van-ci` and `nieuwe-app` read, when each
  script runs, then it gives the same result as for the Dutch form, and a reader that today stays silent on an unknown
  heading is red on a fixture whose English heading it does not know. The shrink check of `normen` (`geschrapt:` and
  `dropped:`) runs the three runs of Randgevallen "Double run". Toets: `test/scripts/expand-kit.test.ts` (nieuw)
- **english-conversion-expand/AC-27** — Given the generators `new-resource`, `app-init`, `nieuwe-app` and the spec
  template, when they run, then their output is byte-equal to before phase 2 (generator output switches in phase 6).
  Toets: `test/scripts/expand-kit.test.ts` (nieuw)

Deel K — R-ids

- **english-conversion-expand/AC-28** — Given a rulebook that defines `R-WERK-07` and a document citing `R-WORK-07`,
  when `check-docs` rule 10 runs on a `.claude/rules/*.md` file citing `R-WORK-07` with the `WERK` prefix in state
  `both` or `new-only`, then the citation resolves; an id defined under both names is a duplicate; with the prefix in
  state `planned` the English id is undefined. Toets:
  `test/scripts/expand-rids.test.ts` (nieuw)
- **english-conversion-expand/AC-29** — Given a prefix in state `both` or `new-only`, when a line added against the
  merge-base cites the old id outside `docs/normen-vervallen.md`, `.kit/rename-map.json` and the Dutch fixtures, then
  the strict channel `old-rids` is red; with every prefix in state `planned` it returns nothing; `R-WERKX-1` and
  `R-WERK-7a` match only as whole ids; without a merge-base it reports a hit, never a skip; in a repository that is not
  the template it returns nothing. Toets: `test/scripts/expand-rids.test.ts` (nieuw)
- **english-conversion-expand/AC-30** — Given invariance B1 on a commit that replaces `R-WERK-07` by `R-WORK-07` with
  the prefix in state `both`, when it compares the R-id multisets, then the multisets are equal after mapping, and a
  test helper resolves the rulebook ids that tests read through the map, so the R-id rename PR changes no test. Toets:
  `test/scripts/expand-rids.test.ts` (nieuw)

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| Permanent Dutch readers (D4) | After phase 9 these keep reading Dutch, because their input is immutable history: `## Leerpunt` in merged PR bodies, owner comments `achterhaald:`, `duplicaat van`, `opgelost:`, old issue-form bodies, `geschrapt:` in `docs/normen-vervallen.md`, `### Bij een update` and `eerst in een eigen PR` in released changelog fragments, `### Fase` and `Herijking fase` in `docs/roadmap-archief.md`, old `Herzien:` lines in accepted ADRs, metrics records with `Schaduw` and `hoofdsessie`, and the legacy `status: gebouwd # #<n>`. Phase 9 makes Dutch input red everywhere else (G1 after the contract). In phase 2 every reader on this list reads Dutch already; the list is tested in phase 9, not here | n.v.t. |
| Common English words (D9) | `Test:` counts only with a backticked path after it; `CHANGED` only with an AC id; `trigger:` only at the start of a line or list item; `part <n>` only after `phase <n>,`; `n/a` only as `n/a — <reason>` alone in its section. Accepted variants of one glossary term: `N/A`, `as of <YYYY-MM-DD>` beside `State:`, `metric` beside `metrics`. They are written down here, not as second translations. Covered by AC-10 (`Test:`, `n/a`, `N/A`), AC-31 (`CHANGED`) and AC-14 (`trigger:`, `part <n>`, `as of`, `metric`) | n.v.t. |
| Double run (G2) | Three runs per reader that compares base with head: Dutch base and Dutch head, English base and English head, Dutch base and English head. The English side is `g2Copy` of the Dutch corpus for the part's concepts. Results are compared after canonicalising violation keys, because keys embed Dutch words (`kop-ontbreekt:<kop>`, `roadmap:bewijs:<regel>`). Budget checks (`leesbudget`, R-CODE-02) are left out, because byte counts change by design. The readers that compare base with head and their ACs: `check-docs` and `feiten specs` (AC-9), `Herzien:` (AC-11), `ac-toets` and `spec-koppen` (AC-12), `check-roadmap` and `roadmap-herijking` (AC-15), the schaduw register (AC-18), GitHub text (AC-23), `normen` shrink (AC-26); the copy itself is AC-3 | n.v.t. |
| Mixed-language document | A document may mix Dutch and English keywords during phases 3 to 8; each keyword is read on its own. One keyword is never split across languages. Covered by AC-10 (specs), AC-14 (roadmap) and AC-21 (GitHub text) | n.v.t. |
| Both names in one config file or row (D8) | Error naming both keys; the stricter value never silently wins. Covered by AC-17 (config files) and AC-25 (`RAILS_ANKER`/`RAILS_ANCHOR`) | n.v.t. |
| Case | A concept compares with the case its Dutch reader uses today; `alternation` adds no case variant the Dutch form does not have. Covered by AC-1 | n.v.t. |
| `vrij` as a written value | `vrij` is a legal written value of `schrijven` (`rails/hooks/lib/padtabel.mjs:38`), so `free` is read and ranked as `vrij`. Covered by AC-16 | n.v.t. |
| Mirror of the hooks | `.claude/hooks/` holds only stubs that load `rails/hooks` from `main` (`.claude/hooks/laden.mjs`); a `rails/hooks` change works in the hooks only after its merge. `laden.mjs` itself (`toolchain-herstel`, `RAILS_ANKER`) is phase 8. A fact about loading, not a rule a test can check here | n.v.t. |
| Agent-read words | `Wijzigt`/`Changes`, `Herziet`/`Revises`, `Vervangt`/`Supersedes` in an ADR header and `Leerpunt: ja (<soort>)`/`Lesson: yes (<kind>)` are read by the reviewer, not by a script; deel I edits `.claude/agents/reviewer.md` and `docs/operations/review-checklists.md` to accept both. No script reads them, so there is no test; the reviewer of deel I checks the two edits | n.v.t. |
| Rename-map entry of a tied kind in state `planned` | The table holds only pairs whose entry is `both`, so a `planned` entry of a tied kind is read by no reader. `rid-prefix` is not a tied kind: AC-7 reads every `rid-prefix` entry whatever its state, AC-28 to AC-30 depend on its state. Covered by AC-2 | n.v.t. |
| Repository is an app | The `bilingual-table` and `old-rids` channels return nothing (`inTemplate`). Covered by AC-2 and AC-29 | n.v.t. |
| No merge-base (shallow clone) | Strict channels that compare with the base report a hit, never a skip, as in phase 1. Covered by AC-29 (`old-rids`); `bilingual-table` does not compare with the base | n.v.t. |

## Raakt ook

- Route: full route and risk work for every part; `besluit-pr` for the parts that touch `rails/hooks/**`. Separate
  tester per part (R-WERK-04); the main session builds the modules (R-ROL-02).
- `pnpm ratchet`: new strict channels `bilingual-table` (deel A) and `old-rids` (deel K); each gets a line in
  `test/scripts/ratchet-modules-los.test.ts`.
- `docs/english-conversion.md`: phase 1 line names #1146; the G2 wording (D3), phase 2 bullet 3 (D5) and bullet 4 (D6,
  moved to phase 8) change in the deel A PR; each part ticks its box with evidence.
- `docs/glossary.md`: proposed terms per part (D12).
- `.kit/rename-map.json`: `both` entries per part.
- `.kit/parser-keywords.json`: class corrections (deel A); the `parser-keywords` channel adds the English literals a
  part writes into a parser only if the detector calls them Dutch, which it does not, so the file does not grow with
  English words.
- `.claude/agents/reviewer.md` (deel I, protected, main-session Edit, D10) and `docs/operations/review-checklists.md`
  (deel I).
- Not touched: `.claude/settings.json`, `.claude/gates.json`, `.claude/hooks/**`, `.claude/skills/**`, `.github/**`,
  `package.json`, `scripts/kit/gates.mjs`, `scripts/github-ruleset.sh` (except a second case arm per flag in deel G
  if the script reads one), `.claude/decisions.json`.
- `check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts`, permission tests: n.v.t. — no database or
  route.

## Buiten scope

- Translating any document, config file, comment or string; renaming any file, identifier, script, label, check or R-id
  (phases 3 to 8).
- Switching generator output, `.github/pull_request_template.md` or `.github/ISSUE_TEMPLATE/leerpunt.yml` to English
  (phase 6 and 8).
- Double CI names and the ruleset (D6, phase 8). The dead items of D11 (own PRs).
- Removing Dutch from the parsers and making `check:language` strict (phase 9).

## Testplan

- Per part: the tester's red tests first, then the main session's module; `pnpm test:unit`, `pnpm ratchet`,
  `pnpm lint` green.
- Deel A: this spec lands in an earlier commit of the deel A PR (R-WERK-07); `pnpm ratchet` shows AC-1 to AC-3 built.
- Each part: the PR body lists every reader it made bilingual with `file:line`, and the existing tests of the Dutch
  form that stay unchanged.
- Each PR after the first: fixdiff review after bringing in `origin/main` (R-WERK-11).

## Open vragen

n.v.t. — the owner approved every recommendation of the phase 2 inventory on 2026-12-03 (D1–D12 under Doel).
