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

- D1: one spec with parts. Each part is one PR, owner-merged, merged serially in the order of the table below. Deel G
  is two PRs (D14).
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

Owner decisions of the spec correction (2026-12-04, before deel C is built; the owner asked for the option that is best
and most future-proof for the framework and the template; the merge of this correction is the decision, ADR 0046):

- D13 route: every part that adds a concept to `rails/hooks/lib/bilingual.mjs` is on a `besluit-pr` path, because
  `rails/hooks/**` is. That is deel A to J. Deel K adds no concept and touches only `scripts/kit/` (`eigenaar`) and
  `test/`; it is on `eigenaar` paths and owner-merged. Every part stays full route and risk work (R-WORK-04).
- D14 security order: a role-gate refusal of an English form is on `main` before any script accepts that form, because
  the hooks load from `main` while scripts run from the working tree. Deel G is therefore two PRs: deel G, PR 1 (the
  role gate, AC-20) merges before deel G, PR 2 (the scripts, AC-19, AC-35 to AC-37). The same holds in every other
  part: a reader that the role gate guards accepts an English form only after the guard does.
- D15 forms: a concept gets an optional `form` that fixes where its words are parsed (Datawijzigingen). `g2Copy`
  substitutes only in that position, so a status word inside a namespace, a path or prose is never copied; glossary
  rows keep the bare words. Deel C ships the field (AC-32), because AC-9 needs the `status` form. A concept may also
  hold `variants`: an extra English spelling of one pair that a reader accepts and `g2Copy` never writes (deel E, AC-41).
- D16 English words: each part proposes its pairs as rows of "Proposed terms" in `docs/glossary.md` in its own PR, and
  the owner confirms them with the merge (P4). Where a tester needs a word before the part is built, this spec fixes it
  (Datawijzigingen, per part); the part adds exactly that row. From deel C on, each new glossary row holds one pair, or
  a list whose items pair by position (AC-32).
- D17 test changes (R-TEST-02): an AC that needs an existing test changed names the file and the reason here, and the
  part's PR marks each changed line `GEWIJZIGD (english-conversion-expand/AC-n)`:
  - deel L: the tests that remove or set `GATE_WEINIG_GEHEUGEN`, `METING_DIR`, `METING_GH`, `METING_GH_TIMEOUT_MS` or
    `KIT_MELDING` in an inherited environment remove or set both names, through one helper in `test/support/` that
    takes the pairs from the shared table, so that a host with the English name set does not change their result
    (AC-44): `test/rails/gate-fast-memory.test.ts`, `test/scripts/vitest-workers.test.ts`,
    `test/scripts/browser-worker-budget.test.ts`, `test/hooks/melding.test.ts`, `test/rails/meting-overzicht.test.ts`,
    `test/rails/leesbudget.test.ts`, `test/rails/expand-config.test.ts`, `test/hooks/expand-reports.test.ts`,
    `test/rails/meting-per-rol.test.ts`, `test/rails/meting-volume.test.ts` and every other test the tester's grep for
    these five names finds when it writes the tests; a further test found later goes to the owner;
  - deel K: `test/scripts/ratchet-modules-los.test.ts` gets the `old-rids` channel (AC-29), as deel A did for
    `bilingual-table`;
  - deel K: the tests that read a rulebook id or assert an R-id inside a code message read it through
    `test/support/rule-ids.ts` (AC-30): `test/rails/gebouwd-zonder-nummer.test.ts`,
    `test/rails/gedragsbaseline.test.ts`, `test/rails/leesbudget-instructies.test.ts`,
    `test/rails/leerpunt-bijwerken-docs.test.ts`, `test/docs/cloud-pr-route.test.ts`,
    `test/rails/samenhang-checks-rollen.test.ts`, `test/scripts/bewaking.test.ts`,
    `test/hooks/rolhek-template-specs.test.ts`, `test/hooks/rolhek-merge-woord.test.ts` and
    `test/rails/eslint-route.test.ts`; a further test found later goes to the owner;
  - after deel K (owner decision, option a in #1164; dry run in `docs/english-conversion.md`, "R-id rename"):
    `test/scripts/expand-kit.test.ts` maps the one R-id of `docs/specs/_template.md` back through `ruleId()` before it
    hashes the template (AC-27). The R-id rename renames that id too, because `old-rids` would otherwise refuse every
    new spec copied from the template;
  - deel C: `test/scripts/g2-copy.test.ts` runs its AC-3 cases on formless copies of `specStatus` and `adrStatus`,
    because deel C gives both `form: 'status'` (D15); AC-3 holds for a concept without form (AC-32);
  - deel C: the recall test of `test/scripts/parser-keywords-forms.test.ts` counts a keyword of the frozen audit as
    covered when the file imports `rails/hooks/lib/bilingual.mjs`, directly or through one module that imports it, and
    an entry of that table holds it and the file no longer holds it as a literal, because a reader
    takes its words from the table ("Rules for every part"); the frozen audit and its counts stay as they are;
  - no other part changes an existing test. The spec templates and their three pinning tests move together in phase 6
    (deel D, Randgevallen "Spec templates").
- D18 names invented by testers are adopted: `scripts/kit/old-rids.mjs` exporting `oldRidsViolations(root)` (deel K),
  the test helper `test/support/rule-ids.ts` with `resolveRuleId` and `ruleId` (tester-owned), and the fixture folder
  per part `test/scripts/fixtures/english-conversion/expand/deel-<letter>/`.
- D19 evidence: `docs/english-conversion.md` gets one line per part under phase 2 (this correction adds them). A part's
  PR ticks its own line with the test file that proves it; the deel C PR also ticks deel A and deel B, which are on
  `main`. The three shared bullets are ticked by the last part that completes them.
- D20 GitHub labels: the English labels `lesson`, `lesson-incomplete` and `lesson-without-evidence` wait for phase 8.
  Deel H reads English headings and text; labels stay Dutch-only in every reader and writer, and no `label` entry of
  `.kit/rename-map.json` is in state `both` in phase 2. `label` stays a tied kind for phase 8.
- D21 reviewer budget: `.claude/agents/reviewer.md` stays under its 3900-byte cap and
  `docs/operations/review-checklists.md` under 4600 with its eight headings (`test/rails/review-checklists.test.ts`);
  deel I makes both edits byte-neutral by compacting other text. No test changes.
- D22 readers that cannot import the table inline their pairs, and a test pins them equal to the table: shell scripts
  (`scripts/*.sh` case arms), `rails/hooks/lib/padtabel.mjs` (copied by `app:init` and `check-core`) and
  `scripts/kit/nieuwe-app.mjs` (runs on its own in `~/setup` before the clone). `rails/hooks/lib/toolchain-herstel.mjs`
  imports the table: `bilingual.mjs` has no import at all, so the header rule "only `node:` modules" becomes "only
  `node:` modules and the import-free `bilingual.mjs`".
- D23 both names at once: D8 holds for documents and command lines too. Both key names, both forms of one heading, a
  value flag under both names or an environment variable under both names is an error with its own message (Hergebruik
  en UX). A boolean flag under both names counts as given twice: a reader that refuses a repeated flag today refuses it,
  a reader that accepts a repeated flag accepts it once.
- D24 apps: an app has Dutch specs and ADRs that phase 9 would make red after a template update. The phase 9 release
  ships an update step (`### When updating`) that runs the deterministic `g2Copy` for every document concept on the
  app's `docs/specs` and `docs/adr`. No permanent Dutch reader is added for app documents.
- D25 flag values get the new rename-map kind `cli-value` (deel G, PR 2, AC-36), added to `KINDS` in
  `scripts/kit/rename-map.mjs` and to the tied kinds of `scripts/kit/bilingual-table.mjs`. Environment variable names
  are `config-key` entries and their values `config-value` entries (deel I). `RAILS_ANKER` is not one of them: it is
  an internal channel that `.claude/hooks/laden.mjs` always writes for the hooks, not a setting a person makes, so it
  moves in phase 8 together with `laden.mjs` (D10, Buiten scope).
- D26 renamed R-ids in specs (after deel K; the dry run of the R-id rename is in PR #1165, and the owner merge of this
  correction is the decision, ADR 0046): the checks that compare a spec with the merge-base read a whole R-id in the Dutch form of its `rid-prefix`
  entry, in every state of the entry, as D2 does for words (AC-42). The R-id rename PR then rewrites ids in older specs
  without making them new or changed specs, so it does not have to add headings or `Toets:` paths to specs it only
  renames.
- D27 gaps of the phase 2 audit (5 December 2026, before the two shared phase 2 bullets were ticked): a reader that
  reads one hand-list word in two places reads it bilingually in both; a reader of a line that phase 3 translates reads
  that line bilingually before the translation (P1); and every environment name documented under `docs/` as a setting
  for a person is a `config-key` pair like `KIT_MELDING`/`KIT_NOTIFY` (D25). `check-schillen` reads the pointer of
  `.claude/skills/nieuw-scherm/SKILL.md` to the second-shell section through `shellHeading`, as it reads the heading
  itself (AC-43). `GATE_WEINIG_GEHEUGEN`, `METING_DIR`, `METING_GH` and `METING_GH_TIMEOUT_MS` get English names
  (AC-44); as for `KIT_MELDING`, an empty value counts as unset. `leespad-feiten` reads the facts line of the agent
  files and `AGENTS.md` through a new concept `factsStart` (AC-45). The `NIEUWE_APP_*` variables of
  `scripts/kit/nieuwe-app.mjs` are seams the tests set to simulate a host (ports, worktree, OS, PID 1, inotify), not
  settings documented for a person, so they are identifiers and move in phase 7 (Buiten scope). Deel L is the last part,
  so its PR ticks the two shared bullets and adds its own line (D19).

| Part | Area | Plan items | Depends on |
|---|---|---|---|
| deel A | spec, glossary rows, shared word table, its strict channel, G2 copy | P4, G2, T | — |
| deel B | security pairs: status readers of the role gate, `ALTIJD_HARD` aliases | risk map 1, 2, A6, G1 | A |
| deel C | spec and ADR statuses in every other reader; concept forms and positional glossary tie | risk map 1, G1, G2 | B |
| deel D | spec and ADR document words: headings, markers, `Toets:`, `Herzien:`, norm words | risk map 1, G1, G2 | C |
| deel E | roadmap and facts | risk map 1, 8, G1, G2 | C |
| deel F | config keys and values | risk map 5, G1, G2 | C |
| deel G | CLI flags and subcommands: PR 1 role gate, PR 2 scripts | risk map 6, A6, G1 | C, F |
| deel H | GitHub text: lesson section, issue form, owner comments (labels stay Dutch, D20) | risk map 1, 4, G1, G2 | C |
| deel I | hook reports, environment names and agent-read words | risk map 1, G1 | C, F, H |
| deel J | generators and the rest of the kit | risk map 1, 8, G1 | C |
| deel K | R-ids | phase 2 bullet 3, G1 | A, B |
| deel L | gaps of the phase 2 audit: the skill pointer of `check-schillen`, the facts line of `leespad-feiten`, environment names a person sets | risk map 1, 5, G1 | I, J |

Merging is serial in the order A to L. After each merge the next open PR brings in `origin/main` with a merge commit,
never a rebase (R-WORK-12), and gets a fixdiff review of the merge result (R-WORK-11). Deel F merges before any part
whose fixtures use an English config key, because the hooks read their code from `main`. Every part is on `main`
before phase 3 starts. Files that several parts edit: `rails/hooks/lib/bilingual.mjs` (each part adds its concepts),
`docs/glossary.md`, `.kit/rename-map.json` (state flips), `.kit/parser-keywords.json` (A, G), `rails/hooks/lib/rolhek.mjs`
(B, F, G), `rails/hooks/lib/document-state.mjs` (B, D), `rails/hooks/lib/ac-dekking.mjs` (B, C, D),
`scripts/kit/bilingual-table.mjs` and `scripts/kit/g2-copy.mjs` (C, E, G), `scripts/kit/spec-koppen.mjs` and
`scripts/kit/ac-toets.mjs` (C, D), `scripts/kit/check-docs.mjs` (C, D, F, K), `scripts/kit/rename-map.mjs` (G) and
`docs/english-conversion.md`.

Route and classification (R-WORK-02; the main session names it in each PR, the reviewer checks it):

- Every part is full route and risk work (R-WORK-04): it changes what a gate or the role gate accepts. A separate
  tester writes the red tests first (T), against the current code or a stub with the final signature.
- Parts A to J are on a `besluit-pr` path (D13): the owner reviews them in substance (R-ROLE-05) and merges. Deel K is
  on `eigenaar` paths and is owner-merged (R-REPO-01).
- Who writes what (R-WORK-10, R-ROLE-01, R-ROLE-02): the tester writes `test/**` and every fixture under
  `test/scripts/fixtures/english-conversion/expand/`. The main session writes `rails/hooks/**`, `scripts/**` and
  `.kit/` (write `voorReview`, which the role gate refuses the developer), the protected Edit of deel I, and the docs of
  each part. No developer subagent is used for this spec.

Rules for every part:

- Canonicalise at the reader, before any comparison (D2). A downstream literal comparison stays untouched; the test
  shows it is reached with an English input.
- Every word pair comes from `rails/hooks/lib/bilingual.mjs` (deel A), never from a second local list, with three
  exceptions: the readers of D22 inline their pairs and a test pins them equal to the table; R-id prefixes come from the
  `rid-prefix` entries of `.kit/rename-map.json` (deel B and K), which the table does not hold; and detector lists that
  canonicalise nothing, `NORMWOORD` and `HOE_KOP` in `scripts/kit/check-docs.mjs`, hold Dutch and English norm words
  side by side (deel D, AC-13).
- A list that is a subset of a concept (such as `MINI_KOPPEN` in `scripts/kit/check-docs.mjs`) is derived from the
  concept by name; a regex built from a concept word escapes it (`escape` in `bilingual.mjs`).
- G1: each changed reader gets a red fixture in Dutch and one in English, and a negative English fixture where the
  English word is common (D9). Existing tests of the Dutch form stay unchanged (R-TEST-02, D17).
- G2: a reader that compares a base with a head gets the three runs of Randgevallen "Double run" on its corpus.
- Dutch test data lives in fixture files under `test/scripts/fixtures/english-conversion/expand/deel-<letter>/`, never
  inline in a `*.test.ts`; test names and assertion messages are English.
- A test file names only the AC ids of its own part (`scripts/kit/ac-toets.mjs`). Each part's PR removes the `(nieuw)`
  marker from the Toets of its own ACs when it adds the test file.
- No new dependency (R-SEC-06). New files get English names (ADR 0116 decision 2); prose and output are English;
  parsed Dutch keywords stay Dutch until phase 9.
- A config key, config value, environment name, flag, flag value or subcommand pair that a part makes readable gets a
  `.kit/rename-map.json` entry with state `both` in the same PR (C1, C2); the deel A channel ties the two. Labels wait
  for phase 8 (D20).
- The PR body lists every reader made bilingual with `file:line`, and the result of the tester's grep for further
  readers; a reader the grep finds that no AC names becomes a new AC in a spec correction before the part merges.

Path facts (`node scripts/kit/feiten.mjs pad <pad>` and `.claude/gates.json`, at the spec correction):

| Path | Write | Decision |
|---|---|---|
| `docs/template/specs/english-conversion-expand.md` | `gate` | `eigenaar` |
| `rails/hooks/lib/*.mjs` (new and existing) | `voorReview` | `besluit-pr` |
| `scripts/kit/*.mjs` (new and existing) | `voorReview` | `eigenaar`, except `besluit-pr` for `status-git`, `github-evidence`, `pr-verify` (G), `check-roadmap` (E), `gates` (not touched), `pr-merge` (F), `pr-resolve` (F) and `pr-log` |
| `scripts/*.sh` (`runner.sh`, `db-generate.sh`, `check-snapshot.sh`, `github-ruleset.sh`) | `voorReview` | `eigenaar` |
| `test/**` | `gate` | `eigenaar` |
| `.kit/rename-map.json`, `.kit/parser-keywords.json` | `voorReview` | `eigenaar` |
| `docs/glossary.md`, `docs/english-conversion.md` | `vrij` | `agent` (the owner confirms proposed glossary terms with the merge, P4) |
| `docs/operations/review-checklists.md` | `vrij` | `eigenaar` |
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
  kinds a concept may name: `config-key`, `config-value`, `cli-flag`, `subcommand`, `label` and, from deel G, PR 2,
  `cli-value` (D25); `rid-prefix` is not a tied kind.
- Deel C extends the concept shape to `{ pairs, kind?, form?, document?, variants? }` (D15). `form` is one of:
  - `word` (the default): a whole word anywhere outside fenced code, as `g2Copy` does today;
  - `status`: only the value of the status line that `documentInfo` in `rails/hooks/lib/document-state.mjs` reads (the
    first `status:` line in the front matter, or the first `Status:` line in the first six lines after a `# NNNN — `
    title), and only in the document kind the concept names in `document` (`spec` or `adr`), so a
    copy never turns an ADR status that is a spec word, or the reverse, into a valid one (review of deel C); a
    `status` concept without a known `document` is red in `bilingual-table`;
  - `heading`: only the whole text of a line that is an ATX heading (`#` to `######` and a space), a bold line
    (`**…**`) or a bare line, each with an optional trailing colon;
  - `field`: only at the start of a line, of a list item (after `- `, `* ` or `<n>. ` and an optional `**`), or as a
    front-matter key;
  - `beforePath`: only when whitespace, one line break included, and a backticked path follow;
  - `afterPath`: only right after a backticked path and whitespace with at most one line break;
  - `roadmapRef`: only inside `fase <n>`, `fase <n>, stuk <n>`, `uit fase <n>` and `roadmap stuk <n>` (deel E);
  - `claim`: only in a sentence that holds the concept's first Dutch word (the claim phrase), with the sentence
    boundaries of `scripts/kit/zonder-prompt.mjs`, outside code spans and fenced code (deel J).
  `variants` is a list of `[variant, english]`: `canonical` maps the variant to the Dutch word of the pair whose English
  is `english`, `alternation` includes it, `g2Copy` never writes it, and it needs no glossary row or rename-map entry.
  `specStatus` and `adrStatus` get `form: 'status'` in deel C, with `document: 'spec'` and `document: 'adr'`.
  Deel G adds `booleans` to a `cli-flag` concept: its Dutch flags that take no value, so `dutchFlags` leaves them under
  both names to the script (D23) and `refuseBothNames` serves a reader that refuses a repeated flag;
  `bilingual-table` refuses a boolean that is not the Dutch flag of a pair of its own `cli-flag` concept.
- `.kit/rename-map.json`: each part adds the entries of a tied kind that it makes readable, with state `both`, except
  `label` (D20). No entry is renamed in phase 2.
- `.kit/parser-keywords.json` (deel A): class corrections the inventory found: `werkmapNegeer` is `config`, `soort:` in
  `scripts/kit/template-release.mjs` is `document`, `leerpunt` in `scripts/kit/check-docs.mjs` is `config`;
  `./recepten.mjs` in `scripts/kit/recept-rolhek.mjs` is a module path and leaves the list if the `parser-keywords`
  channel stays green without it. Deel G, PR 2 adds the CLI class corrections listed under AC-19.
- `docs/glossary.md` (deel A): new rows under "Proposed terms". Settled conflicts (D12): `geschrapt:` → `dropped:`;
  `### Bij een update` → `### When updating`; gates key `mcpLezen` → `mcpReadOnly`; `nieuwe-app.mjs koppel` → `connect`;
  spec heading `Raakt ook` → `Also affects`; owner comment `opgelost:` → `resolved:` and fragment kind `opgelost` →
  `fixed`, as two rows; `melding` → `notify`; `statusregel` → `statusline`; `hoofdsessie` as a config value →
  `main-session`; `--deel` → `--shard`; evidence kind `integratie` → `integration-test`; spec front-matter key
  `sjabloon` → `template`. Ruleset result codes keep one spelling in both modules (deel J). The deel A PR adds the rows
  that deel A to D read; each later part adds its own rows in its PR, so the owner confirms a term with the part that
  uses it.
- Pairs fixed by this correction (D16), per part; each part adds these rows, one pair per row:
  - deel D concepts: `specHeading` (`heading`): `Doel`/`Goal`, `Rollen en wie wat ziet`/`Roles and who sees what`,
    `Datawijzigingen (met grants)`/`Data changes (with grants)`, `Routes en foutcodes`/`Routes and error codes`,
    `Koppeling`/`Integration`, `Kopieer de vorm van`/`Copy the shape of`, `Hergebruik en UX`/`Reuse and UX`,
    `Acceptatiecriteria`/`Acceptance criteria`, `Randgevallen`/`Edge cases`, `Raakt ook`/`Also affects`,
    `Buiten scope`/`Out of scope`, `Testplan`/`Test plan`, `Open vragen`/`Open questions`; `specFrontKey` (`field`):
    `sjabloon`/`template`; `testField` (`beforePath`): `Toets:`/`Test:`; `pathMarker` (`afterPath`): `(nieuw)`/`(new)`,
    `(voorbeeld)`/`(example)`, `(vervallen)`/`(withdrawn)`, `(nog niet gebouwd)`/`(not yet built)`; `notApplicable`
    (`word`): `n.v.t.`/`n/a`; `revisionLabel` (`field`): `Herzien:`/`Revised:`; `acWithdrawal` (`word`):
    `Vervallen door ADR`/`Withdrawn by ADR`; `normHeading` (`heading`): `Hoe (geen norm)`/`How (not a norm)`;
    `testChangeMarker` (`word`): `GEWIJZIGD`/`CHANGED`; `acTextHolds` (`word`): `AC-tekst klopt`/`AC text holds`. No
    deel D concept has a `kind`. Glossary: `Koppeling` → `Integration` joins the spec heading row; `verplicht` →
    `mandatory` gets a row without an `Avoid` column (an avoid term `required` would hit "required checks").
  - deel E concepts: `roadmapHeading` (`heading`): `Nu`/`Now`, `Volgende`/`Next`, `Geparkeerd`/`Parked`,
    `Besluiten`/`Decisions`; `roadmapField` (`field`): `terug als:`/`back when:`, `aanleiding:`/`trigger:`;
    `triggerMetric` (`word`): `meting`/`metrics` with the variant `metric`; `roadmapRef` (`roadmapRef`): `fase`/`phase`,
    `stuk`/`part`, `uit fase`/`from phase`; `noPhase` (`word`): `doorlopend`/`ongoing`; `datedState` (`word`):
    `stand`/`as of`. `Klaar als:`, `Gedaan:` and `Stand:` have glossary rows but no reader, so no concept.
  - deel F concepts (kind `config-key` or `config-value`): the gates keys of the glossary row plus `testpaden`/
    `testPaths`, `gegenereerd`/`generated`, `migraties`/`migrations`, `mcpLezen`/`mcpReadOnly`,
    `schrijfrecht`/`writeAccess`, `zelfladend`/`selfLoading`; write values `vrij`/`free`, `altijdVragen`/`alwaysAsk`,
    `voorReview`/`beforeReview`; decision values `eigenaar`/`owner`, `besluit-pr`/`decision-pr`; merge values
    `eigenaar`/`owner`, `niet-kritiek`/`non-critical`; actor value `hoofdsessie`/`main-session` (Dutch cell
    "`hoofdsessie` as a config or record value", distinct from the frozen row); schaduw keys `naam`/`name`,
    `soort`/`kind`, `eind`/`end`, `drempel`/`threshold`, `aangepast`/`adjusted`, `aanpassen`/`adjust`,
    `verwijderen`/`remove`; schaduw kind value `lintregel`/`lint-rule`. Words equal in both languages (`gate`, `agent`,
    `hard`, `hook`, `check`) are no pair.
  - deel G concepts: one per kind per CLI, named after the phase-8 English script name (`factsFlags`,
    `factsSubcommands`, `runnerFlags`, `runnerValues`, `newAppSubcommands`, …); a Dutch flag shared by several CLIs
    has one rename-map entry and one translation. Pairs: `--alle`/`--all`, `--datum`/`--date`,
    `--zonder-codeql`/`--without-codeql`, `--deel`/`--shard`, `--sta-wijzigingen-toe`/`--allow-changes`,
    `--basis`/`--base`, `--sinds`/`--since`, `--pr-tabel`/`--pr-table`, `--schaduw`/`--shadow`,
    `--sessie`/`--session`, `--zonder-werkmap`/`--without-worktree`, `--werkmap`/`--worktree`, `--streng`/`--strict`,
    `--proef`/`--trial`, `--modus`/`--mode`, `--bewaar`/`--keep`, `--rollen`/`--roles`, `--schrijf`/`--write`,
    `--van-pr`/`--from-pr`, `--zichtbaarheid`/`--visibility`, `--beschrijving`/`--description`,
    `--controleer`/`--check`, `--naam`/`--name`, `--uit`/`--out`; subcommands `pad`/`path`, `hoofdstuk`/`chapter`,
    `migraties`/`migrations`, `permissies`/`permissions`, `foutcodes`/`error-codes`, `koppelingen`/`integrations`,
    `componenten`/`components`, `fase`/`phase`, `recepten`/`recipes`, `koppel`/`connect`, `poorten`/`ports`,
    `db-bewijs`/`db-proof`, `repo-instellingen`/`repo-settings`, `volg`/`follow`, `terug`/`back`,
    `voorbereiden`/`prepare`, `basis`/`base`, `draai`/`run`; values (`cli-value`) `werkmap`/`worktree` (`--modus`) and
    `gen-volgorde`/`gen-order` (runner suite). Collisions checked: `--write`, `--description`, `--since` and `--base`
    exist as English flags of other programs (`parser-keywords.mjs`, `gh repo edit`, git and gh in the role gate);
    concepts are per CLI, so no reader maps another program's flag.
  - deel H concepts (no `kind`): `lessonSection` `Leerpunt`/`Lesson`, `trede`/`step`, `bewijs`/`evidence`;
    `lessonEvidence` `geen test:`/`no test:`, `meting:`/`metrics:`, `geen baseline:`/`no baseline:`,
    `zonder`/`without`, `met`/`with`, `ja`/`yes`, `nee`/`no`; `lessonScenario` `Beginstand:`/`Start state:`,
    `Criterium:`/`Criterion:`; `ownerComment` (`field`) `achterhaald:`/`outdated:`, `duplicaat van`/`duplicate of`,
    `opgelost:`/`resolved:`; `issueFormHeading` (`heading`) `Soort`/`Kind`, `Bron`/`Source`, `Kosten`/`Cost`,
    `Generieke reproductie`/`Generic reproduction`, `Voorstel voor de plek`/`Proposed place`,
    `Onderbouwing`/`Rationale`, `Template-SHA van de app`/`Template SHA of the app`, `Eerder`/`Earlier`; `lessonKind`
    `Doorgeglipte fout`/`Missed error`, `Herhaald handwerk`/`Repeated manual work`, `Onduidelijke instructie`/`Unclear
    instruction`, `Ontbrekend component`/`Missing component`, `Wrijving in de werkstraat`/`Friction in the workflow`,
    `Valkuil zonder check`/`Pitfall without a check`, `Efficiëntie van de code`/`Code efficiency`, `Kracht van de
    coding agent`/`Coding agent strength`, `Tokenefficiëntie`/`Token efficiency`; `lessonPlace`
    `Schrappen of vereenvoudigen`/`Remove or simplify`, `Gouden pad of generator`/`Golden path or generator`,
    `Padregel`/`Path rule` (`Type`, `Check`, `Skill` and `AGENTS.md` are equal in both); `rationalePart` (`field`)
    `Meting:`/`Metrics:`, `Overname:`/`Takeover:`, `Terugval:`/`Fallback:`; the issue title of `check-toolchain` from
    the glossary.
  - deel I: `reviewReport` `Bevindingen`/`Findings`, `Runnerbewijs:`/`Runner evidence:`, `groen op`/`green on`,
    `goedgekeurd onder voorbehoud van runnerchecks`/`approved subject to runner checks`; environment names
    (`config-key`) `KIT_MELDING`/`KIT_NOTIFY` and value (`config-value`) `uit`/`off` (`RAILS_ANKER` is phase 8, D25);
    metrics record values `Schaduw`/`Shadow` and the actor value of deel F; agent-read glossary rows `Besloten, nog
    niet gebouwd` → `Decided, not yet built` and `Leerpunt: ja` / `nee` → `Lesson: yes` / `no`.
  - deel J: `fragmentKind` `toegevoegd`/`added`, `gewijzigd`/`changed`, `opgelost`/`fixed`, `verwijderd`/`removed`,
    `documentatie`/`documentation`; `fragmentKey` (`field`) `soort:`/`kind:`; `updateHeading` (`heading`)
    `Bij een update`/`When updating`; `firstOwnPr` `eerst in een eigen PR`/`first in its own PR`; `dropped` (`field`)
    `geschrapt:`/`dropped:`; `recipeTable` `Taak`/`Task`, `Lokaal`/`Local`, `idem`/`same`; `refusalWord` `nooit`/`never`,
    `weigert`/`refuses`, `weigeren`/`refuse`, `verboden`/`forbidden`, `dicht`/`closed`; `noPrompt`
    `zonder prompt`/`without a prompt`, `rolhek`/`role gate`, `en`/`and`, `of`/`or` (form `claim`: `g2Copy` applies
    `noPrompt` only to the claim sentences that `scripts/kit/zonder-prompt.mjs` reads, never to other prose); `shellHeading` (`heading`)
    `Een tweede schil`/`A second shell`; `readmeHeading` (`heading`) `Wat de app is`/`What the app is`,
    `Rollen`/`Roles`, `Provider en host`/`Provider and host`, `Nieuwe app starten`/`Starting a new app`,
    `Fundering`/`Foundation`, `Eigen commando's en valkuilen`/`Own commands and pitfalls`. The product name
    `App-template` is a name and gets no pair.
  - deel L: environment names (`config-key`) `GATE_WEINIG_GEHEUGEN`/`GATE_LOW_MEMORY`, `METING_DIR`/`METRICS_DIR`,
    `METING_GH`/`METRICS_GH`, `METING_GH_TIMEOUT_MS`/`METRICS_GH_TIMEOUT_MS` (glossary `meting` → `metrics`); no new
    word for `check-schillen`, which reuses `shellHeading`; `factsStart` (`field`) `Begin met de feiten`/`Start with
    the facts`, `Begin met taakrelevante feiten`/`Start with task-relevant facts`.
- `test/scripts/fixtures/english-conversion/expand/deel-<letter>/` (each part): fixtures per part, Dutch and English.

## Routes en foutcodes

n.v.t. — no API route, permission or error code.

## Koppeling

n.v.t. — no external service. Deel H freezes GitHub texts it reads as fixtures, read once with `gh api` by the main
session: the bodies of the five most recently merged PRs with a `## Leerpunt` section and one owner comment each with
`achterhaald:`, `duplicaat van` and `opgelost:`, stored in `deel-h/frozen/` with the PR or comment number in the file
name. They replace the hand-written stand-ins of the tester. The tests never call GitHub.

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
  - deel C: `bilingual table: <concept> has unknown form "<form>"`; `bilingual table: <concept> has form "status" but
    unknown document "<document>"`; `bilingual table: <concept> has document "<document>" but form is not "status"`;
    deel E:
    `bilingual table: <concept> variant "<variant>" has no pair with English "<english>"`.
  - deel D and E (D23): `<file>: key "sjabloon" and "template" both present`; `<file>: heading "<dutch>" and
    "<english>" both present`, where each heading is written with its own `#` prefix.
  - deel F: `<file>: key "<dutch>" and "<english>" both present` for D8; in a path-table row or a schaduw row
    `<file>: row "<glob or name>": key "<dutch>" and "<english>" both present`.
  - deel G (D23): `<script>: flag "<dutch>" and "<english>" both given`, where `<script>` is the file name of the
    script (`meting.mjs`).
  - deel H (D23): `issue #<n>: heading "### <dutch>" and "### <english>" both present`.
  - deel I (D23): `environment: "<dutch>" and "<english>" both set`.
  - deel K channel `old-rids`: `<file>:<line>: old R-id <old id>, use <new id>`; `old-rids: no merge-base, cannot
    compare`.
  - existing messages of each changed reader stay as they are; an English input that a reader refuses gets the same
    message as its Dutch form, with the raw word it read.
  - each ratchet module run on its own: `<name>: run through pnpm ratchet`.
- Focusvolgorde en toetsenbord: n.v.t. — no UI.

## Acceptatiecriteria

Deel A — shared word table, glossary tie, G2 copy

- **english-conversion-expand/AC-1** — Given `WORDS` with the concepts `specStatus` and `adrStatus`, when
  `canonical(concept, word)` runs on each Dutch and each English word of a concept, then it returns the Dutch word; on a
  word of another concept, a case variant that the concept does not list, or an empty string it returns `undefined`; and
  `alternation(concept)` matches exactly those words as a whole and none of `approvedx`, `pro posed` or `voorstel2`.
  Toets: `test/scripts/bilingual.test.ts`
- **english-conversion-expand/AC-2** — Given a table with a pair whose words have no glossary row (Dutch cell and
  English cell each holding the word as a whole word), a word twice in one concept, a pair with the same Dutch and
  English, a pair of a concept with `kind` that has no rename-map entry of that kind in state `both`, or a `both` entry
  of a tied kind that is in no concept, when the strict channel `bilingual-table` runs, then each case is red with its
  own message, the committed table is green, and outside the template the channel returns nothing. Toets:
  `test/scripts/bilingual.test.ts`
- **english-conversion-expand/AC-3** — Given a Markdown text and a list of concepts, when `g2Copy(text, concepts)` runs,
  then every whole-word Dutch word of those concepts outside fenced code is replaced by its English word, longest first,
  a word inside a longer word (`voorstellen`) is left, the result of a second run equals the first, and an unknown
  concept throws. Toets: `test/scripts/g2-copy.test.ts`

Deel B — security pairs

- **english-conversion-expand/AC-4** — Given a spec whose status goes from `voorstel` or `proposed` to `goedgekeurd`
  or `approved`, when a developer or tester writes it, then the role gate refuses all four combinations as it refuses
  the Dutch one today; deel B replaces the regex in `approvesSpec` (`rails/hooks/lib/rolhek.mjs`) by the status that
  `documentInfo` reads. A change that only swaps `goedgekeurd` for `approved` with an equal digest is no approval.
  Toets: `test/hooks/expand-security.test.ts`
- **english-conversion-expand/AC-5** — Given a spec or ADR whose status line holds an English status of the table,
  when `documentInfo` in `rails/hooks/lib/document-state.mjs` reads it, then its status is the canonical Dutch status,
  so a status swap with an equal digest is `vrij` and not `besluit`, and a decision record (`readRegistry` in
  `rails/hooks/lib/task-authority.mjs`) with status `built` is refused as one with `gebouwd` is. Toets:
  `test/hooks/expand-security.test.ts`
- **english-conversion-expand/AC-6** — Given a new spec status line `status: built` or `status: built # #12`, when
  `check-docs` runs, when any role writes it through the role gate, and when `canRecordStatus` checks it, then each
  refuses it as it refuses a new `status: gebouwd` (gebouwd-zonder-nummer/AC-19 and AC-20); `documentInfo` gives no
  valid status for it, and `eigenaarStatus` reads it as no owner status. Toets: `test/hooks/expand-security.test.ts`
- **english-conversion-expand/AC-7** — Given a shadow row in `.kit/schaduw.json` whose `rids` holds `R-ROLE-08`,
  `R-WORK-09`, `R-LAYER-08` or `R-PRIN-04`, when the schaduw register is checked, then it is refused like
  `R-ROL-08`, `R-WERK-09`, `R-LAAG-08` and `R-PRINC-04`, because `altijdHard` maps each prefix through the `rid-prefix`
  entries of `.kit/rename-map.json` whatever their state. Toets: `test/hooks/expand-security.test.ts`

Deel C — statuses everywhere else, concept forms

- **english-conversion-expand/AC-8** — Given specs and ADRs with English statuses (`approved`, `withdrawn`,
  `accepted`, `superseded by 0012`), when `ac-dekking`, `check-docs`, `ac-toets` (`specViolations`), `spec-koppen`
  (`specKoppenViolations`), `feiten-secties`, `feiten-tekst` (its filter, given the list `feiten-secties` builds),
  `new-resource` (`fase()` called directly with an English spec), `check-new-resource` (a pure function
  `approveSkeleton(text)` extracted from `genereer`, which turns a status line `voorstel` or `proposed` into
  `status: goedgekeurd`), `foutcode-status` and `zonder-prompt` read them, then each gives the same result as for the
  Dutch statuses, with list rows showing the canonical Dutch status (D2); an unknown English status (`accept`) is
  refused as an unknown Dutch one is, with the raw word in the existing message. Toets:
  `test/rails/expand-statuses.test.ts`
- **english-conversion-expand/AC-9** — Given a copy of `docs/template/specs` and `docs/template/adr` made with
  `g2Copy` for `specStatus` and `adrStatus` (form `status`, so only status lines change), when `check-docs` and
  `feiten.mjs specs` and `adr` run on the Dutch base and English head, on the English base and head, and on the Dutch
  base and head, then their results are equal after canonicalising the violation keys; the `check-docs` runs use a
  temporary repository whose `origin/main` is the base commit. Toets: `test/rails/expand-statuses.test.ts`
- **english-conversion-expand/AC-32** — Given concepts with each `form` of Datawijzigingen, when `g2Copy` runs, then it
  substitutes a word only in the position of its form: a `status` word only in the status line (not in
  `namespace: vervallen-documenten-weg`, a path such as `docs/normen-vervallen.md` or prose), a `heading` word only as
  the whole text of a heading line, a `field` word only at the start of a line or list item or as a front-matter key, a
  `beforePath` word only before a backticked path, an `afterPath` word only after one; a concept without `form`
  behaves as AC-3; `bilingual-table` is red on an unknown form; and a glossary row whose Dutch and English cells split
  (on ` / ` and `, ` outside code spans) into the same number of items ties a pair only when its Dutch word is in item
  i of the Dutch cell and its English word in item i of the English cell, so `--datum` / `--all` in the row of
  `--zonder-codeql`, `--datum`, `--alle` is red; a row whose cells split unequally ties as before. Toets:
  `test/scripts/bilingual-form.test.ts`

Deel D — spec and ADR document words

- **english-conversion-expand/AC-10** — Given a full and a mini spec with the English headings of `specHeading`, the
  front-matter key `template: mini`, `n/a — reason`, `Test:` with a backticked path and the markers `(new)`,
  `(example)` and `(withdrawn)`, when each reader runs, then each gives the same result as for the Dutch form, also
  when the spec mixes Dutch and English headings and keywords. The readers are `scripts/kit/spec-koppen.mjs`
  (`KOPPEN_VOL`, `KOPPEN_MINI`, `isLeeg`), `scripts/kit/ac-toets.mjs` (`TOETS`, `TOETS_MET_MERKTEKEN`, `MERKTEKEN`)
  and in `scripts/kit/check-docs.mjs`: `MINI_KOPPEN` (derived as a named subset of `specHeading`),
  `sjabloonViolations`, `specVormViolations` (`## Hergebruik en UX`), the sections `Open vragen` and `Kopieer de vorm
  van` and `PAD_MET_MERKTEKEN`. `KOPPEN_VOL` and `KOPPEN_MINI` stay exported byte-equal in Dutch, selected from
  `specHeading` by name, each in its own current order. A regex built from a heading escapes it (`Datawijzigingen (met grants)`). Bare `n/a`, `N/A`
  and `n/a.` are refused as bare `n.v.t.` is (`N/A` through the existing case-insensitivity of `isLeeg`, not a table
  entry), and `Test:` without a backticked path is no field, as `Toets:` is not. Toets:
  `test/rails/expand-document-words.test.ts`
- **english-conversion-expand/AC-11** — Given an ADR with `Revised:` lines and an AC withdrawn as `Withdrawn by ADR
  <n> … Was: …`, when `document-state` and `ac-dekking` read them, then they count as `Herzien:` and `Vervallen door
  ADR`. `nieuweHerzieningsregel` compares a revision line as canonical label, date, PR number and byte-equal remainder:
  an old `Herzien:` line relabelled to `Revised:` with an equal remainder is no new revision line, so a change that
  relabels only gives `herzien` with a new `Revised:` line and `a4` without one; an old line whose remainder is
  translated is a changed line (`a4`). This holds in the three runs of Randgevallen "Double run". Toets:
  `test/rails/expand-document-words.test.ts`
- **english-conversion-expand/AC-12** — Given a spec copied with `g2Copy` for the deel D concepts, when `ac-toets` and
  `spec-koppen` compare base and head in the three runs of Randgevallen "Double run", then no AC is reported as new or
  changed and no heading as missing, because `kopset` and `acItems` compare the canonical Dutch heading, field and
  marker forms: `normaliseer` maps `Test:` to `Toets:` before a backticked path, `(not yet built)` to `(nog niet
  gebouwd)` and `Withdrawn by ADR` to `Vervallen door ADR`, and drops `(new)`, `(example)` and `(withdrawn)` as
  `MERKTEKEN` drops their Dutch forms, but only directly after the closing backtick of a literal (spaces or one line
  break between; literals pair from the left), because they are common words (D9): `a (new) member` in AC prose and
  an inline literal `` `(new)` `` stay as they are; `(not yet built)` is not dropped, as `(nog niet gebouwd)` is not, but its two
  forms read as one, so no AC reads as changed; AC prose that names a heading in quotes
  (`Randgevallen "Double run"`) is left unchanged by the copy. Toets: `test/rails/expand-document-words.test.ts`
- **english-conversion-expand/AC-13** — Given a `.claude/rules/*.md` file with a section headed `How (not a norm)`
  (bare, as a Markdown heading or bold, with or without a colon, from `normHeading`) that holds a norm word, including
  `may not` and `exclusively`, which `NORMWOORD` gains beside `mag niet` and `uitsluitend`, when `check-docs` rule 12
  runs, then it reports the norm word as it does under `Hoe (geen norm)`; the violation key keeps the raw word;
  `required` and other descriptive words stay outside the list (`scripts/kit/check-docs.mjs`, the note above
  `NORMWOORD`). Toets: `test/rails/expand-document-words.test.ts`
- **english-conversion-expand/AC-31** — Given a test file with a new comment line `CHANGED (… <ns>/AC-n …)` and one
  with `AC text holds`, when `ac-tekst` (rule 20) compares it with the merge-base, then it gives the same result as for
  `GEWIJZIGD` and `AC-tekst klopt`. The marker is `CHANGED (` not preceded by a word character, with at least one AC id
  inside the parentheses; only such a line ends a continuation block as an English marker (the Dutch `GEWIJZIGD`
  keeps its current reading), and `SUBJECT_CHANGED` or `CHANGED` without an AC
  id is no marker. `kop` is compared with its label canonicalised, so an old `GEWIJZIGD` line relabelled to `CHANGED`
  with an equal remainder is no new marker, and the AC item is compared with its English words in Dutch form
  (`nederlandseWoorden` in `scripts/kit/ac-toets.mjs`), so an item whose labels were only translated still counts as
  unchanged. This holds in the three runs of Randgevallen "Double run". Toets:
  `test/rails/expand-document-words.test.ts`
- **english-conversion-expand/AC-33** — Given the marker `(not yet built)` after a path, when `check-docs` rule 9 reads
  a path in the rulebook, then it accepts it as `(nog niet gebouwd)`; and when a spec gains a new AC line with
  `(not yet built)`, then the `check-docs` refusal of gebouwd-zonder-nummer/AC-21 (`merktekenViolations`, which reads
  `acIds(text).gemarkeerd`) refuses it as it refuses the Dutch form. To that end `AC_REGEL` in
  `rails/hooks/lib/document-state.mjs` matches both markers, so `acIds` reports either in `gemarkeerd`; there is no
  second AC-line parser. The role-gate digest (`documentInfo`, `canonical`) drops the matched marker, Dutch or English,
  so adding or removing either is no content change. `MARKERING`, the form that tools write, stays Dutch until phase 6,
  and reading the Dutch marker is permanent (D4). Toets: `test/rails/expand-document-words.test.ts`
- **english-conversion-expand/AC-34** — Given a spec with both `sjabloon:` and `template:` in its front matter, or both
  `## Doel` and `## Goal`, when `check-docs` reads it, and `spec-koppen` reads it as a new or changed spec, then each
  reports `<file>: key "sjabloon" and "template" both present` (key `docs:<file>:sjabloon-dubbel`) or `<file>: heading
  "## Doel" and "## Goal" both present` (key `docs:<file>:kop-dubbel:<Dutch heading>`), one per such pair, and no first
  match wins; `documentInfo` returns `null` for it, as for any other invalid document, so `beslisOvergang` refuses the
  change and the role gate fails closed (`rails/hooks/lib/document-words.mjs`, `bothNames`). A heading counts with a
  suffix that does not continue the word, as `check-docs` reads its section (`## Open questions <!-- x -->`,
  `## Doel (concept)`; not `## Goalkeeper`). A `## ` line inside fenced
  code or a closed HTML comment is no heading and counts for neither name. Toets: `test/rails/expand-document-words.test.ts`

Deel E — roadmap and facts

- **english-conversion-expand/AC-14** — Given a roadmap with the English headings `Now`, `Next`, `Parked` and
  `Decisions`, items with `back when:`, `trigger:` at the start of a line (a continuation line of an item included) or
  list item, `phase <n>`, `phase <n>, part <n>`, `from phase <n>`, `ongoing` and `as of <YYYY-MM-DD>`, when
  `check-roadmap`, `feiten-tekst` and `roadmap-herijking` run, then each gives the same result as for the Dutch
  roadmap, also when Dutch and English items are mixed; `metric` in a trigger is read as `metrics`; `as of <date>` is
  dated state prose only at the start of a line or list item or right after a label such as `State:` (D9: `valid as
  of <date>` in a sentence is prose), while Dutch `stand <date>` stays dated anywhere in a line; `trigger:` and `back when:`
  in the middle of a sentence, a bare `part <n>` and any other order than `phase <n>, part <n>` are no keywords, while
  a bare Dutch `stuk <n>` keeps its meaning (phase 1). The patterns live in `scripts/kit/roadmap-words.mjs`. Toets:
  `test/scripts/expand-roadmap.test.ts`
- **english-conversion-expand/AC-15** — Given `docs/roadmap.md` copied with `g2Copy` for the deel E concepts (a bare
  `stuk <n>` stays Dutch in the copy, form `roadmapRef`), when `check-roadmap` (R1, R4 and the `[x]` rule),
  `roadmap-herijking` (`openPerFase`) and `feiten-tekst` (`fase`) run in the three runs of Randgevallen "Double run",
  then each gives the same verdict as Dutch against Dutch. Toets: `test/scripts/expand-roadmap.test.ts`
- **english-conversion-expand/AC-39** — Given a roadmap with both `## Nu` and `## Now` (or another pair of
  `roadmapHeading`), when `check-roadmap` runs, then it is an error with `docs/roadmap.md: heading "## Nu" and "## Now"
  both present` (key `roadmap:kop-dubbel:<Dutch heading>`), one per pair, and no first match wins. One heading twice in
  one language has no rule today and gets none here. Toets: `test/scripts/expand-roadmap.test.ts`
- **english-conversion-expand/AC-41** — Given a concept with `variants`, when `canonical`, `alternation`, `g2Copy` and
  `bilingual-table` run, then `canonical` maps the variant to the Dutch word, `alternation` matches it, `g2Copy` never
  writes it, it needs no glossary row, and a variant whose English is no pair of the concept is red. Toets:
  `test/scripts/bilingual-form.test.ts`

Deel F — config keys and values

- **english-conversion-expand/AC-16** — Given `.claude/gates.json` and `.claude/gates.app.json` with the English names
  of the deel F keys and values, when each reader that loads them runs, then it reaches the same decision as for the
  Dutch file. The readers are `rails/hooks/lib/rolhek.mjs` (config load), `rails/hooks/lib/rolhek-context.mjs`,
  `rails/hooks/lib/padtabel.mjs`, `rails/hooks/lib/runner-authority.mjs`, `rails/hooks/lib/zelfladend.mjs`,
  `rails/hooks/lib/werkstraat.mjs`, `isTemplate` and `inTemplate` in `scripts/kit/template-release.mjs` (the guard of
  every template-only channel), and in `scripts/kit/`: `check-docs` (`appViolations`, `SCHRIJFRECHT_ALLES`),
  `check-docs-drift`, `check-core`, `check-migrations`, `check-roadmap`, `draai-proef`, `leerpunt-check`, `mapindeling`,
  `merge-door`, `pr-merge`, `pr-resolve`, `pr-verify`, `reviewpakket`, `schaduw`, `template-status`, `codeowners`,
  `feiten` (`pad`), `recept-rolhek` and `app-init`; readers that go through the shared loader are reached through it.
  An English-only `selfLoading`, `maintenance` or `generated` still protects, and an English-only `maintenance` keeps
  every template-only channel active. `vrij` is the default write level and never written in a row
  (`rails/hooks/lib/padtabel.mjs`, `isSchrijven`, `alsRij`): a row with `schrijven: vrij` or `write: free` gets the same
  unknown-value error. `alwaysAsk` and `beforeReview` are values only; the old list keys stay refused by `check-docs`.
  Toets: `test/rails/expand-config.test.ts`
- **english-conversion-expand/AC-17** — Given `.claude/gates.json`, `.claude/gates.app.json`, `.kit/schaduw.json` or a
  path-table row with both the Dutch and the English name of one key, when it is loaded, then it is an error with the
  D8 message of Hergebruik en UX, the row form naming the glob or the shadow name. Toets:
  `test/rails/expand-config.test.ts`
- **english-conversion-expand/AC-18** — Given `.kit/schaduw.json` with the English keys `name`, `kind`, `end`,
  `adjusted`, the object key `threshold` with its keys `adjust` and `remove`, and the kind value `lint-rule`, when the
  register is validated in the three runs of Randgevallen "Double run" (working tree against merge-base), then it
  gives the same result as the Dutch row; the inlined pairs of `padtabel.mjs` equal the table. Toets:
  `test/rails/expand-config.test.ts`
- **english-conversion-expand/AC-40** — Given `.kit/schaduw.json` with English keys, when `scripts/kit/meting-schaduw.mjs`
  (keys `naam`, `eind`) and `weigerSchaduw` in `scripts/kit/template-release.mjs` read it, then `pnpm meting --schaduw`
  lists the same rows and a filled register refuses a release, as for the Dutch file. Toets:
  `test/rails/expand-config.test.ts`

Deel G — CLI flags and subcommands

- **english-conversion-expand/AC-19** — Given each `cli-flag` and `subcommand` entry of `.kit/rename-map.json` in state
  `both`, when the script parses its arguments, then the English and the Dutch form give the same result, and an
  unknown flag gets the same result as today (a usage error where the script has one; scripts that ignore unknown flags
  keep ignoring them). The readers are `scripts/kit/feiten.mjs` (sections, `pad`, `hoofdstuk`, `--alle`),
  `scripts/kit/meting.mjs` (`--sessie`, `--schaduw`, `--pr-tabel`), `scripts/kit/codeowners.mjs`,
  `scripts/kit/gate-fast.mjs`, `scripts/kit/check-new-resource.mjs`, `scripts/kit/leespad.mjs` (`--basis`),
  `scripts/kit/reviewpakket.mjs` (`--basis`), `scripts/kit/pr-verify.mjs` (`--zonder-werkmap`),
  `scripts/kit/new-resource.mjs` (`rollen`), `scripts/kit/nieuwe-app.mjs` (`koppel`, `poorten`, `db-bewijs`,
  `repo-instellingen`, `zichtbaarheid`, `beschrijving`, `controleer`), `scripts/kit/ontwerp-meten.mjs` (`naam`, `uit`),
  `scripts/kit/bijhalen.mjs` (`volg`, `terug`), `scripts/kit/leerpunt-bewijs.mjs` (`voorbereiden`, `basis`, `draai`),
  `scripts/kit/pnpm-installeer.mjs` (`--modus`), `scripts/kit/app-init.mjs`, `scripts/kit/template-release.mjs`
  (`--datum`), `scripts/kit/kooi.mjs` (`--werkmap`, `--streng`, `--proef`), and the case arms of `scripts/runner.sh`
  (`--sta-wijzigingen-toe`, suite `gen-volgorde`), `scripts/db-generate.sh` (`--van-pr`) and
  `scripts/github-ruleset.sh` (`--zonder-codeql`, a CLI flag; the ruleset and check names stay D6). A test pins each
  `.sh` case arm equal to the table (D22). `pr-verify` refuses `--zonder-werkmap --without-worktree` as the duplicate
  it refuses today. The hook events of `rails/hooks/lib/werkstraat.mjs` (`toolchain-herstel`) are not in deel G: they
  move with `.claude/hooks/laden.mjs` in phase 8. Deel G, PR 2 corrects `.kit/parser-keywords.json`: `koppel`,
  `poorten`, `db-bewijs`, `volg`, `terug`, the feiten sections and the `leerpunt-bewijs` subcommands are class `cli`,
  and the parseArgs option keys without a `--` literal are listed. Toets: `test/scripts/expand-cli.test.ts`
- **english-conversion-expand/AC-20** — Given a command the role gate refuses or limits for a role (including
  `--sta-wijzigingen-toe` and the reviewer read lists of `--alle`, `--basis`, `--pr-tabel`, `--schaduw` and
  `--sessie`), when the same command is given with the English flag or subcommand, then the role gate gives the same
  answer: it refuses `--allow-changes` as it refuses `--sta-wijzigingen-toe` (`rails/hooks/lib/rolhek.mjs`). The role
  gate canonicalises flags per recognised command, with that command's concept, before the list lookup, so `gh pr list
  --base` is not rewritten, the lists and the refusal message stay Dutch and byte-equal, and the English allowed set is
  exactly the Dutch one (A6). `scripts/kit/recept-rolhek.mjs` runs documented commands through the same `decide` and
  is covered by it. The issue-label allow-list (`LEERPUNT` in `rolhek.mjs`) stays Dutch-only (D20). This is deel G,
  PR 1, on `main` before any script accepts an English flag (D14). Toets: `test/hooks/expand-cli-gate.test.ts`
- **english-conversion-expand/AC-35** — Given a subcommand or flag in English, when a script writes a result file,
  a JSON key or a state value, then it uses the canonical Dutch word: `nieuwe-app.mjs ports` then `db-proof` finds
  `.template/nieuwe-app-poorten.json`, `feiten.mjs migrations` prints the key `migraties`, `bijhalen.mjs follow` stores
  `stand` as for `volg`. A value flag under both names (`--sessie a --session b`, `--basis x --base y`,
  `--rollen`/`--roles`) is a usage error with `<script>: flag "<dutch>" and "<english>" both given`. Where the Dutch
  reader accepts `--flag=value` (parseArgs in `new-resource.mjs`, `nieuwe-app.mjs`, `app-init.mjs`,
  `ontwerp-meten.mjs`), the English `=` form is accepted too: parseArgs readers declare both option names and merge
  them. Toets: `test/scripts/expand-cli.test.ts`
- **english-conversion-expand/AC-36** — Given the rename-map kind `cli-value` with the entries `werkmap`/`worktree`
  (`--modus`) and `gen-volgorde`/`gen-order` (runner suite) in state `both`, when `pnpm-installeer.mjs` and
  `scripts/runner.sh` read them, then both values give the same result, `rename-map` accepts the kind and
  `bilingual-table` ties it like the other tied kinds. Toets: `test/scripts/expand-cli.test.ts`
- **english-conversion-expand/AC-37** — Given the agent files and `AGENTS.md` copied with `g2Copy` for the `feiten`
  CLI concepts, when `scripts/kit/leespad-feiten.mjs` parses the `feiten.mjs` calls in them and `leespad` compares base
  and head in the three runs of Randgevallen "Double run", then it gives the same result as Dutch against Dutch.
  Toets: `test/scripts/expand-cli.test.ts`

Deel H — GitHub text

- **english-conversion-expand/AC-21** — Given PR bodies with `## Lesson`, `step`, `evidence`, `no test:`, `metrics:`,
  `no baseline:`, `### Scenario #<n>` with `Prompt:`, `Start state:` and `Criterion:`, `without <a>/3, with <b>/3`
  and the run lines `without <n>: yes|no` and `with <n>: yes|no`, when `leerpunt.mjs` and `leerpunt-bewijs.mjs` read
  them, then each gives the same result as the Dutch body; keywords of different languages may stand in one line
  (`without 2/3, met 3/3`), each read on its own; a block that mixes languages counts each run once, and one run given
  in both languages (`zonder 1:` and `without 1:`) is the duplicate error of the Dutch form. Toets:
  `test/scripts/expand-github.test.ts`
- **english-conversion-expand/AC-22** — Given owner comments `outdated:`, `duplicate of #<n>` and `resolved:`, issue
  bodies with the English issue-form headings, kind options, place values and rationale parts (`Metrics:`,
  `Takeover:`, `Fallback:`), mixed with Dutch headings, and the English toolchain issue title, when
  `leerpunt-check.mjs` (missing, order, empty and option checks on the canonical headings), `leerpunt.mjs` and
  `check-toolchain.mjs` read them, then each gives the same result as the Dutch form; a heading in both forms is an
  error with `issue #<n>: heading "### <dutch>" and "### <english>" both present`; labels are read and written in Dutch
  only (D20), and the scripts keep writing the Dutch title. Toets: `test/scripts/expand-github.test.ts`
- **english-conversion-expand/AC-23** — Given the frozen fixtures of Koppeling (merged PR bodies with `## Leerpunt` and
  owner comments read from GitHub), when they are copied with `g2Copy` for the deel H concepts and read again, then the
  results equal those of the frozen originals. Toets: `test/scripts/expand-github.test.ts`

Deel I — hook reports and agent-read words

- **english-conversion-expand/AC-24** — Given a reviewer report with `## Findings`, `Runner evidence: … green on …` or
  `approved subject to runner checks`, when the stop hook of `rails/hooks/lib/werkstraat.mjs` reads it, then it gives
  the same result as for `## Bevindingen`, `Runnerbewijs: … groen op …` and `goedgekeurd onder voorbehoud van
  runnerchecks`; these three are the only report forms parsed at stop, each read as a whole-line form in one language
  (`Runner evidence: … groen op …` is not read). Toets: `test/hooks/expand-reports.test.ts`
- **english-conversion-expand/AC-25** — Given metrics records with `Schaduw` or `hoofdsessie` and the English
  `Shadow` or `main-session`, when `scripts/kit/meting.mjs` and `scripts/kit/meting-schaduw.mjs` read them and
  `schaduwRegel` in `rails/hooks/lib/meting.mjs` checks a payload, then they give the same result and output with the
  Dutch key (D2); given `KIT_NOTIFY` or `KIT_MELDING` with `off` or `uit` in any combination,
  `rails/hooks/lib/melding.mjs` sends no notification; both `KIT_MELDING` and `KIT_NOTIFY` set, with equal values
  too, is the error `environment: "KIT_MELDING" and "KIT_NOTIFY" both set`, which `melding` writes to stderr while it
  sends nothing. `RAILS_ANKER` stays the only anchor name that `rails/hooks/lib/objecten.mjs`,
  `rails/hooks/lib/toolchain-herstel.mjs` and `rails/hooks/lib/check-env.mjs` read; a set `RAILS_ANCHOR` changes
  nothing (D25). Toets: `test/hooks/expand-reports.test.ts`

Deel J — generators and the rest of the kit

- **english-conversion-expand/AC-26** — Given the deel J pairs of Datawijzigingen, when `recepten`, `recept-rolhek`,
  `zonder-prompt`, `normen` (`dropped:`), `template-release` (`kind:` and the fragment kinds), `template-status`
  (`### When updating`, `first in its own PR`), `check-schillen` and `app-init` (README headings) run on the English
  form, then each gives the same result as for the Dutch form; a fragment with `kind:` and a Dutch value or `soort:`
  and an English value is read key and value on their own. The shrink check of `normen` (`geschrapt:` and `dropped:`)
  runs the three runs of Randgevallen "Double run" by calling `normViolations` with the byte counts held equal. Toets:
  `test/scripts/expand-kit.test.ts`
- **english-conversion-expand/AC-27** — Given the generators `new-resource`, `app-init`, `nieuwe-app`,
  `template-release` (`releaseSectie`), `template-status` and the spec templates (`docs/specs/_template.md`,
  `docs/specs/_mini.md`, `scripts/kit/templates/spec.md.tmpl`), when they run, then their output is byte-equal to
  before phase 2 (generator output switches in phase 6), except that the R-id rename may rename the one R-id of
  `docs/specs/_template.md` (D17), and that `app-init` writes the README origin line in English
  (`Built on [<repo>](https://github.com/<repo>).`; owner decision 2026-12-06, spec english-conversion-docs, Out of
  scope). Toets: `test/scripts/expand-kit.test.ts`

Deel K — R-ids

- **english-conversion-expand/AC-28** — Given a rulebook that defines `R-WERK-07` and a document citing `R-WORK-07`,
  or a rulebook that defines `R-WORK-07` and a document citing `R-WERK-07`, when `check-docs` rule 10 runs on a
  `.claude/rules/*.md` file with the `WERK` prefix in state `both` or `new-only`, then the citation resolves; an id
  defined under both names is a duplicate whose key and message name the canonical Dutch id and both forms; with the
  prefix in state `planned` the English id is undefined. Toets: `test/scripts/expand-rids.test.ts`
- **english-conversion-expand/AC-29** — Given a prefix in state `both` or `new-only`, when a line added against the
  merge-base cites the old id outside `docs/normen-vervallen.md`, `.kit/rename-map.json`, `.kit/parser-keywords.json`,
  `test/scripts/fixtures/english-conversion/**`, `docs/reviews/**`, `docs/roadmap-archief.md` and
  `docs/template-changelog.md`, then the strict channel `old-rids` (`oldRidsViolations(root)` in
  `scripts/kit/old-rids.mjs`) is red with `<file>:<line>: old R-id <old id>, use <new id>`; `R-WERK-7a` is an old id
  reported whole and `R-WERKX-1` is no hit. The checks run in this order: outside the template it returns nothing;
  with an unreadable rename map it returns nothing (the `rename-map` channel reports it); with every prefix in state
  `planned` it returns nothing; without a merge-base it reports `old-rids: no merge-base, cannot compare`, never a
  skip. Toets: `test/scripts/expand-rids.test.ts`
- **english-conversion-expand/AC-30** — Given invariance B1 on a commit that replaces `R-WERK-07` by `R-WORK-07` with
  the prefix in state `both`, when it compares the R-id multisets, then the multisets are equal after mapping; A4
  maps R-ids inside string and comment tokens through the same entries, so the code part of the rename PR passes; and
  `resolveRuleId` in `test/support/rule-ids.ts` resolves the ids that tests read through the map, so the R-id rename
  PR changes no test (the tests of D17 move to the helper in deel K). Toets: `test/scripts/expand-rids.test.ts`
- **english-conversion-expand/AC-38** — Given `ALTIJD_HARD` in `scripts/kit/schaduw.mjs` written with either the old or
  the new prefix and a shadow row citing the other form, when the register is checked with the prefix in state
  `planned`, `both` or `new-only`, then the row is refused, because `altijdHard` canonicalises both the constant and
  the input through the `rid-prefix` entries in both directions. Toets: `test/scripts/expand-rids.test.ts`
- **english-conversion-expand/AC-42** — Given a spec whose AC items or `## ` heading lines differ from the merge-base
  only in R-ids renamed through a `rid-prefix` entry of `.kit/rename-map.json` (`R-WERK-07` on the base and
  `R-WORK-07` in the working tree, or the reverse), with the entry in state `planned`, `both` or `new-only`, when
  `ac-toets`, `spec-koppen` and `ac-tekst` (rule 20) compare base and head, then no AC reads as new or changed and the
  spec does not read as changed (D26), because `nederlandseWoorden` in `scripts/kit/ac-toets.mjs` writes each whole
  R-id (read as `old-rids` reads it, so `R-WERK-7a` whole) in the Dutch form of its prefix through
  `nederlandseRids(text, entries)` and `dutchRid` in `scripts/kit/rename-map.mjs`, and `kopset` in
  `scripts/kit/spec-koppen.mjs` does the same for heading lines. For `ac-tekst` this means that a new `GEWIJZIGD` or
  `CHANGED` marker for an AC whose only change is a renamed id is reported, as for an unchanged AC. An id of an
  unmapped prefix and `R-WERKX-1` stay as they are, and a changed number (`R-WERK-07` to `R-WORK-08`) is still a
  change. The mapping takes one step: a chain of entries or two entries with one `new` (the map has neither) is not
  followed, and the first entry wins. `entries` defaults to `ridPrefixEntries(root)` in `scripts/kit/rename-map.mjs`
  for the repository the scripts run from: every `rid-prefix` entry whatever its state, none for a missing or
  malformed map (in the template the `rename-map` channel reports it). Toets: `test/scripts/expand-rids.test.ts`

Deel L — gaps of the phase 2 audit

- **english-conversion-expand/AC-43** — Given `.claude/skills/nieuw-scherm/SKILL.md` that points to
  `docs/gouden-pad.md` and names the section `Een tweede schil` or `A second shell`, when `receptFouten` in
  `scripts/kit/check-schillen.mjs` checks the recipe, then both forms pass, with the gouden-pad heading in either
  language; a skill that names both forms passes too (it is a pointer, not a heading, so D23 does not apply), and a
  skill that names neither form is red with the message it gives today for the Dutch form (D27). Toets:
  `test/scripts/expand-kit.test.ts`
- **english-conversion-expand/AC-44** — Given `GATE_LOW_MEMORY`, `METRICS_DIR`, `METRICS_GH` or
  `METRICS_GH_TIMEOUT_MS` in the environment, when `scripts/kit/geheugen.mjs`, `rails/hooks/lib/meting.mjs` and
  `scripts/kit/meting.mjs` read it, then each gives the same result as for `GATE_WEINIG_GEHEUGEN`, `METING_DIR`,
  `METING_GH` and `METING_GH_TIMEOUT_MS` with the same value; an empty value counts as unset. Both names of one
  variable set and non-empty, with equal values too, is the error
  `environment: "<Dutch name>" and "<English name>" both set` (D23): `weinigGeheugen` and `krapEnBelast` in `geheugen`
  throw it when they read `process.env` (an injected `override` is not checked), so `scripts/kit/gate-fast.mjs`,
  `vitest.config.ts` and `playwright.config.ts` stop with it and a non-zero exit; `scripts/kit/meting.mjs` checks its
  three pairs before it reads and stops with it on stderr and exit code 1; `opslagmap` in `rails/hooks/lib/meting.mjs`
  returns null, so the meethook stays fail-open and writes nothing, and `bewakingMeldingIn` in
  `scripts/kit/bewaking.mjs` shows the clash message instead of the warning for a missing storage map, so the person
  sees it once per session in the facts. The four pairs are `config-key` entries in state `both` in
  `.kit/rename-map.json` and pairs of the shared table (D27). Toets: `test/scripts/expand-kit.test.ts`
- **english-conversion-expand/AC-45** — Given an agent file with a line `1. Start with the facts …` or `AGENTS.md` with
  `- Start with task-relevant facts …`, when `feitenAanroepen` in `scripts/kit/leespad-feiten.mjs` reads it, then it
  counts the call and reports a missing call as for `1. Begin met de feiten` and `- Begin met taakrelevante feiten`,
  through the concept `factsStart`; a line in neither form is no facts line, as today (D27). Toets:
  `test/scripts/expand-kit.test.ts`

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| Permanent Dutch readers (D4) | After phase 9 these keep reading Dutch, because their input is immutable history: `## Leerpunt` in merged PR bodies, owner comments `achterhaald:`, `duplicaat van`, `opgelost:`, old issue-form bodies, `geschrapt:` in `docs/normen-vervallen.md`, `### Bij een update` and `eerst in een eigen PR` in released changelog fragments, `### Fase` and `Herijking fase` in `docs/roadmap-archief.md`, old revision-line remainders and labels in accepted ADRs, the Dutch `(nog niet gebouwd)` marker in `AC_REGEL` of `rails/hooks/lib/document-state.mjs`, metrics records with `Schaduw` and `hoofdsessie`, and the legacy `status: gebouwd # #<n>`. Phase 9 makes Dutch input red everywhere else (G1 after the contract). In phase 2 every reader on this list reads Dutch already; the list is tested in phase 9, not here | n.v.t. |
| Old revision lines | The text after `Herzien:` stays verbatim forever; a translation PR may only relabel it to `Revised:` and then adds its own new `Revised:` line (AC-11). Plan phase 4 says so | n.v.t. |
| Common English words (D9) | `Test:` counts only with a backticked path after it; `CHANGED` only as `CHANGED (` with an AC id; `trigger:` and `back when:` only at the start of a line or list item; `part <n>` only after `phase <n>,`; `as of` only with a date, at the start of a line or list item or right after a label. `N/A` is read through the existing case-insensitivity, not as a table entry. Accepted variant of one glossary term: `metric` beside `metrics` (`variants`, AC-41). Covered by AC-10 (`Test:`, `n/a`, `N/A`), AC-31 (`CHANGED`) and AC-14 (`trigger:`, `part <n>`, `as of`, `metric`) | n.v.t. |
| Double run (G2) | Three runs per reader that compares base with head: Dutch base and Dutch head, English base and English head, Dutch base and English head. The English side is `g2Copy` of the Dutch corpus for the part's concepts, each in the position of its form. Results are compared after canonicalising violation keys, because keys embed Dutch words (`kop-ontbreekt:<kop>`, `roadmap:bewijs:<regel>`). Budget checks (`leesbudget`, R-CODE-02) are left out, because byte counts change by design. The readers that compare base with head and their ACs: `check-docs` and `feiten specs` (AC-9), `Herzien:` (AC-11), `ac-toets` and `spec-koppen` (AC-12), `ac-tekst` rule 20 (AC-31), `check-roadmap`, `roadmap-herijking` and `feiten-tekst` (AC-15), the schaduw register (AC-18), `leespad` with `leespad-feiten` (AC-37), GitHub text (AC-23), `normen` shrink (AC-26); the copy itself is AC-3 and AC-32 | n.v.t. |
| Mixed-language document | A document may mix Dutch and English keywords during phases 3 to 8; each keyword is read on its own. One keyword is never split across languages. Covered by AC-10 (specs), AC-14 (roadmap), AC-21 and AC-22 (GitHub text) | n.v.t. |
| Both names at once (D8, D23) | Error naming both; the stricter value never silently wins and no first match wins. Covered by AC-17 (config files), AC-34 (spec key and headings), AC-39 (roadmap headings), AC-35 (value flags), AC-22 (issue headings) and AC-25 (environment) | n.v.t. |
| Case | A concept compares with the case its Dutch reader uses today; `alternation` adds no case variant the Dutch form does not have. Covered by AC-1 | n.v.t. |
| `vrij` as a written value | `vrij` is the default write level and is never written in a row (`rails/hooks/lib/padtabel.mjs`, `isSchrijven`); a row with `vrij` or `free` gets the same unknown-value error. Covered by AC-16 | n.v.t. |
| Mirror of the hooks | `.claude/hooks/` holds only stubs that load `rails/hooks` from `main` (`.claude/hooks/laden.mjs`); a `rails/hooks` change works in the hooks only after its merge. `laden.mjs` itself (`toolchain-herstel`, `RAILS_ANKER`) is phase 8: the loader always writes `RAILS_ANKER` for the hook it starts, so the anchor name moves together with the loader and no hook reads `RAILS_ANCHOR` before then (D25, AC-25). A fact about loading, not a rule a test can check here | n.v.t. |
| Agent-read words | `Wijzigt`/`Changes`, `Herziet`/`Revises`, `Vervangt`/`Supersedes` in an ADR header and the heading `Besloten, nog niet gebouwd`/`Decided, not yet built` in `.claude/rules/*.md` are read by the reviewer, not by a script; deel I adds one line naming these pairs to `docs/operations/review-checklists.md` and a pointer to it in `.claude/agents/reviewer.md`, both byte-neutral (D21). The reviewer line `Leerpunt: ja (<soort>)` stays Dutch until phase 3 translates `reviewer.md` and the skill `opleveren` that reads it, together. No script reads these words, so there is no test; the reviewer of deel I checks the two edits | n.v.t. |
| Spec templates | `docs/specs/_template.md`, `docs/specs/_mini.md` and `scripts/kit/templates/spec.md.tmpl` stay Dutch and byte-equal until phase 6 (AC-27), because `test/rails/spec-koppen.test.ts`, `test/rails/koppeling-agentlaag.test.ts` and `test/rails/new-resource-spec-vorm.test.ts` pin their Dutch headings. Phase 6 moves the three templates and those three tests in one PR with owner approval (R-TEST-02); phase 4 leaves them out | n.v.t. |
| Norm words in translation | `verplicht` is a norm word whose natural English `required` is excluded on purpose; the glossary row `verplicht` → `mandatory` and the phase 3 back-translation (G3) check that each Dutch norm word stays a norm word of `NORMWOORD` in English. Phase 9 removes the Dutch norm words from `NORMWOORD` and `HOE_KOP` | n.v.t. |
| Repository is an app (D24) | The `bilingual-table` and `old-rids` channels return nothing (`inTemplate`). The phase 9 release ships an update step that runs `g2Copy` for every document concept on the app's `docs/specs` and `docs/adr`, so no permanent Dutch reader serves app documents. Covered by AC-2 and AC-29. The spec checks of AC-42 map R-ids through the app's own `.kit/rename-map.json` when it has one and map nothing without it; an app spec that keeps old ids is then unchanged either way | n.v.t. |
| Rename-map entry of a tied kind in state `planned` | The table holds only pairs whose entry is `both`, so a `planned` entry of a tied kind is read by no reader. `rid-prefix` is not a tied kind: AC-7, AC-38 and AC-42 read every `rid-prefix` entry whatever its state, AC-28 to AC-30 depend on its state. Covered by AC-2 | n.v.t. |
| R-id rename and other comparisons with the base | AC-42 covers the spec checks only. The R-id rename leaves archived ADRs, the remainder after an old `Herzien:` label and changelog fragments already on the base untouched (they may not change, rule 17 and AC-11); an accepted ADR whose ids it renames goes through A4 with the owner merge. The first line of an open roadmap item under `## Nu` or `## Volgende` that holds an id is compared without mapping (`scripts/kit/check-roadmap.mjs`, R4); the dry run of 5 December 2026 showed no R4 hit, and an item that trips it gets its `aanleiding:` line in the rename PR | n.v.t. |
| No merge-base (shallow clone) | Strict channels that compare with the base report a hit, never a skip, as in phase 1. Covered by AC-29 (`old-rids`); `bilingual-table` does not compare with the base | n.v.t. |

## Raakt ook

- Route: full route and risk work for every part; `besluit-pr` for parts A to J, `eigenaar` for deel K (D13). Separate
  tester per part (R-WORK-04); the main session builds the modules (R-ROLE-02).
- `pnpm ratchet`: new strict channels `bilingual-table` (deel A) and `old-rids` (deel K, registered in
  `scripts/kit/ratchet.mjs`); each gets a line in `test/scripts/ratchet-modules-los.test.ts` (D17).
- `docs/english-conversion.md`: phase 1 line names #1146; the G2 wording (D3), phase 2 bullet 3 (D5) and bullet 4 (D6,
  moved to phase 8) change in the deel A PR. This correction adds one line per part under phase 2 (D19), drops
  `pr-merge.mjs` from the GitHub-text readers of the risk map, aligns the agent-report readers with AC-24, keeps old
  revision lines verbatim and moves the spec templates from phase 4 to phase 6.
- `docs/glossary.md`: proposed terms per part (D12, D16).
- `.kit/rename-map.json`: `both` entries per part, no `label` entry (D20).
- `scripts/kit/rename-map.mjs` and `scripts/kit/bilingual-table.mjs`: the kind `cli-value` (deel G, PR 2, D25).
- `.kit/parser-keywords.json`: class corrections (deel A, deel G); the `parser-keywords` channel adds the English
  literals a part writes into a parser only if the detector calls them Dutch, which it does not, so the file does not
  grow with English words.
- `.claude/agents/reviewer.md` (deel I, protected, main-session Edit, D10) and `docs/operations/review-checklists.md`
  (deel I), both byte-neutral (D21).
- `scripts/runner.sh`, `scripts/db-generate.sh` and `scripts/github-ruleset.sh`: a second case arm per Dutch flag
  they read (deel G, PR 2), pinned by a test (D22).
- Deel L: `scripts/kit/check-schillen.mjs`, `scripts/kit/leespad-feiten.mjs`, `scripts/kit/geheugen.mjs`,
  `scripts/kit/meting.mjs`, `scripts/kit/bewaking.mjs`, `rails/hooks/lib/meting.mjs`, `rails/hooks/lib/bilingual.mjs`,
  `.kit/rename-map.json`, `docs/glossary.md`, `docs/english-conversion.md` (the deel L line and the two shared bullets,
  D19), the tests of D17, and the English names next to the Dutch ones in `docs/operations/agent-doorloop.md` and
  `docs/ENVIRONMENT.md` (R-WORK-15). The Dutch side of each pair lives in `bilingual.mjs`; the Dutch literals that stay in
  the readers are in comments and messages, so their entries in `.kit/parser-keywords.json` stay valid; `node scripts/kit/parser-keywords.mjs --write` settles any entry the build moves.
- Not touched: `.claude/settings.json`, `.claude/gates.json`, `.claude/hooks/**`, `.claude/skills/**`, `.github/**`,
  `package.json`, `scripts/kit/gates.mjs`, `.claude/decisions.json`.
- `check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts`, permission tests: n.v.t. — no database or
  route.

## Buiten scope

- Translating any document, config file, comment or string; renaming any file, identifier, script, label, check or R-id
  (phases 3 to 8).
- Switching generator output, the spec templates, `.github/pull_request_template.md` or
  `.github/ISSUE_TEMPLATE/leerpunt.yml` to English (phase 6 and 8).
- Double CI names, check names in `requiredChecks` and the ruleset (D6, phase 8). The dead items of D11 (own PRs).
- English GitHub labels (D20) and the hook events of `rails/hooks/lib/werkstraat.mjs` with `.claude/hooks/laden.mjs`
  and its anchor variable `RAILS_ANKER` (D25) (phase 8).
- `.kit/baseline.json` keys (D2), `eslint-suppressions.json` (tool-owned) and CODEOWNERS (generated by
  `scripts/kit/codeowners.mjs` from the gates file, output unchanged).
- Making readers that ignore an unknown flag strict, and making a reader that stays silent on an unknown heading red:
  new behaviour, not expand; phase 9 G1 covers the Dutch side.
- `foutcode-status` beyond statuses (it reads cell shapes, no Dutch word) and the marker of `snapshot-van-ci` (it holds
  only the script name, renamed in phase 8).
- Removing Dutch from the parsers and making `check:language` strict (phase 9).
- The test seams `NIEUWE_APP_WERKMAP`, `NIEUWE_APP_BEZETTE_POORTEN`, `NIEUWE_APP_INOTIFY_WATCHES`,
  `NIEUWE_APP_OS_RELEASE` and `NIEUWE_APP_PID1_COMM` of `scripts/kit/nieuwe-app.mjs` (identifiers, phase 7, D27).

## Testplan

- Per part: the tester's red tests first, then the main session's module; `pnpm test:unit`, `pnpm ratchet`,
  `pnpm lint` green.
- Deel A: this spec lands in an earlier commit of the deel A PR (R-WORK-07); `pnpm ratchet` shows AC-1 to AC-3 built.
- Each part: the PR body lists every reader it made bilingual with `file:line`, the tester's grep for further readers
  (parseArgs `options` keys, `argv[i] ===` and `includes` comparisons, `.sh` case arms for deel G), and the existing
  tests of the Dutch form that stay unchanged.
- Deel G: PR 1 (AC-20) merges before PR 2 (AC-19, AC-35 to AC-37); PR 2 keeps a test that the role gate refuses
  `--allow-changes` wherever it refuses `--sta-wijzigingen-toe`.
- Each PR after the first: fixdiff review after bringing in `origin/main` (R-WORK-11); each part ticks its line in
  `docs/english-conversion.md` (D19).

## Open vragen

n.v.t. — the owner approved every recommendation of the phase 2 inventory on 2026-12-03 (D1–D12 under Doel), and this
correction settles every gap the plans and testers of deel C to K and the phase 2 audit found (D13–D27); the owner's merge is the decision.
