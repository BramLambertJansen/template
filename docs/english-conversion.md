# English conversion

Plan for [ADR 0116](template/adr/0116-english-as-repository-language.md): everything in git becomes English; the agent
replies in the language the user writes in. Terms: [glossary](glossary.md). Roadmap item: "R-CODE-10 consequent" under
`## Now`. Tick a box only with evidence: a PR number, a check name or a test path. A phase is done when all its boxes are
ticked; the phase line then names the PR that closed it (in its `Spec:` line when a spec quotes the phase heading).

## Rules for every conversion PR

- One area per PR. The developer translates one area; invariance checks and gates run; the reviewer reads the Dutch base
  and the English head side by side; the `check:language` baseline goes down in the same PR.
- Content, identifiers and file names never in the same commit (P2). Renames with `git mv` at ≥ 90 % similarity.
- Never translate a document before its parser reads both languages (P1).
- Never: history rewrite, a change to a committed migration or a merged changelog fragment, a weakened or skipped test,
  a check in the baseline to let a translation pass, a new dependency without approval, machine translation without review.
- Protected files (`.claude/settings.json`, `.claude/hooks/`, `.claude/skills/`, `.claude/agents/`): the main session
  edits with Edit, with owner approval per change.

## Risk map

What must not break, and the phase that handles it.

1. **Parsed vocabulary** (phase 2). The list the tools read is `.kit/parser-keywords.json`: one entry per literal with
   its file and class; `check:language` masks these keywords. The hand list below is its origin (frozen copy:
   `test/scripts/fixtures/english-conversion/parser-keywords-hand-list.json`); the strict check `parser-keywords`
   scans the parsers in the forms of AC-18 of `docs/template/specs/english-conversion-tools.md` and keeps the file
   complete for them, and a token found later is added there before its document is translated. The file names in the hand list below are from before that scan; the file is authoritative.
   The stale check matches whole words within literals. When regenerating, a misplaced single word moves only to an exact parser literal.
   - _Documents:_ `Status:` and the spec and ADR statuses (`rails/hooks/lib/document-state.mjs`,
     `rails/hooks/lib/ac-dekking.mjs`, `scripts/kit/feiten-secties.mjs`, `scripts/kit/new-resource.mjs`,
     `scripts/kit/check-docs.mjs`); `Toets:` (`scripts/kit/ac-toets.mjs`); the markers `(nieuw)`, `(voorbeeld)` and
     `(vervallen)` after a path (`scripts/kit/check-docs.mjs`, `scripts/kit/ac-toets.mjs`); the AC withdrawal form
     `Vervallen door ADR <n> … Was: …` (`rails/hooks/lib/ac-dekking.mjs`, `scripts/kit/check-docs.mjs`);
     `n.v.t. — reden` (`scripts/kit/spec-koppen.mjs`); roadmap headings, `terug als:`, `aanleiding:` and the word
     `meting` in a trigger (`scripts/kit/check-roadmap.mjs`); `fase <n>, stuk <n>` in a roadmap item
     (`scripts/kit/feiten-tekst.mjs`); `Herzien:`; the spec template (`scripts/kit/templates/spec.md.tmpl`); the
     README lines `# App-template`, `Fundering…` and `## Nieuwe app starten` (`scripts/kit/app-init.mjs`); the heading
     `## Een tweede schil` in `docs/gouden-pad.md` (`scripts/kit/check-schillen.mjs`).
   - _GitHub text:_ the PR section `## Leerpunt` with `- #<nr>: trede …; bewijs …`, `geen test:`, `meting:`,
     `baseline:`, `geen baseline:`, `zonder <a>/3, met <b>/3`, `### Scenario #<nr>` with `Prompt:`, `Beginstand:`,
     `Criterium:` and the run lines; the place values, `Onderbouwing` and the owner comment `achterhaald:`
     (`scripts/kit/leerpunt.mjs`, `scripts/kit/leerpunt-bewijs.mjs`); the issue-form
     headings and options of `.github/ISSUE_TEMPLATE/leerpunt.yml` (`scripts/kit/leerpunt.mjs`,
     `scripts/kit/leerpunt-check.mjs`). `.github/pull_request_template.md` and `.github/ISSUE_TEMPLATE/leerpunt.yml` are
     not translated, and a `## Leerpunt` section in a PR body stays Dutch, until phase 2 makes these parsers bilingual.
   - _Agent reports:_ `## Bevindingen`, `Runnerbewijs: … groen op …` and `goedgekeurd onder voorbehoud van
     runnerchecks` (`rails/hooks/lib/werkstraat.mjs`, mirror in `.claude/hooks/`), the only report forms that hook
     parses at stop.
   - _Read by the reviewer, not by a script, under the same rule:_ `Wijzigt`, `Herziet` and `Vervangt` in an ADR header
     (R-CI-05) and the reviewer line `Leerpunt: ja (<soort>)`.
2. **Role gate** (`rails/hooks/lib/rolhek.mjs`, mirror in `.claude/hooks/`): messages are asserted in `test/hooks`.
3. **Immutable:** committed migrations, merged changelog fragments, git history.
4. **External names:** `requiredChecks` and the ruleset (`scripts/github-ruleset.sh`), `pnpm` scripts (`meting`,
   `leespad`, `check:catalogus`, `check:schillen`), hook paths in `.claude/settings.json` (the role gate has
   `onFailure: block`: rename it in one atomic PR with no other open branches), skill and agent names; the labels
   `leerpunt`, `leerpunt-onvolledig` and `leerpunt-zonder-bewijs` and the code that matches them (`.github/workflows/leerpunt.yml`,
   `scripts/kit/leerpunt.mjs`, `scripts/kit/leerpunt-check.mjs`, `rails/hooks/lib/rolhek.mjs`); issue titles a job matches
   (`TITEL` in `scripts/kit/check-toolchain.mjs`).
5. **Config keys:** `.claude/gates.json` (`paden`, `onderhoud`, `schrijven`, `besluit`, `altijdVragen`, `voorReview`,
   `goedkeurders`, `werkmapNegeer`, `leerpunt`, …), `.kit/schaduw.json`, `.kit/baseline.json`, `eslint-suppressions.json`, CODEOWNERS.
6. **CLI flags and subcommands:** `--zonder-codeql`, `--datum`, `--trend`, `--alle`, `feiten.mjs pad|hoofdstuk`,
   `werkstraat.mjs toolchain-herstel`, `bijhalen main|volg|terug`.
7. **API contracts:** `src/shared/contracts/me.ts` (`naam`, `rol`, `tweestap`, `apparaat`, `aangemaakt`, `laatstActief`,
   `huidig`) and the sort values `nieuwste|oudste|naam-az|naam-za` (`src/shared/contracts/accounts.ts`,
   `src/api/routes/accounts.ts`): API and web change together (`.strict()`), one PR per contract with regression tests.
8. **Anchors and section references** (`#anchor`, `"Section name"`), metric scripts (`eigenaarberichten`, `beurten`,
   `prompts` → `permissionRequests`), the `app:init` generators (a new app must be born English), line-length rules
   (R-CODE-02) and the rulebook budget.
9. Lessons #402 (a text check missed a language variant) and #393 (norm words).

## Acceptance criteria

The ids below are referenced from the phase checklists. They are not the risk classes A1–A4 of R-WORK-06, which this
plan always writes as "risk class A2". Principles: P1 expand → migrate → contract; P2 content, identifiers and file names
never in the same commit; P3 invariance proven by machine; P4 one frozen glossary; P6 no history rewrite (P5 was
dropped; the numbers stay).

- **A behaviour.** A1 all gates green. A2 test inventory per file equal or grown: counts of `it`, `test`, `describe` and
  `expect` do not drop, no new skip or todo; growth is a note, not red (owner, 2026-12-06). A3 changed assertions equally specific. A4 comment-only commits: the token stream without comments
  is byte-equal. A5 identifier renames: equal AST after applying the rename map. A6 role gate refusals stay refusals.
- **G gates equally strict.** G1 red fixtures per parser in Dutch and English; after the contract, Dutch input is red, not
  silently ignored. G2 double run during expand: the parser on the corpus and on an English copy gives the same result;
  the copy substitutes only the parsed words from the shared word table (`scripts/kit/g2-copy.mjs`), it is not a machine
  translation of prose. G3 back-translation by a separate agent, for rulebook files only. Shadow mode (ADR 0106) only for the
  new `check:language`.
- **B docs.** B1 per file an equal multiset of code spans, paths, URLs, R-ids, ADR numbers, AC ids and numbers. B2 equal
  structure: headings, list items, table rows. B3 links and anchors resolve. B4 glossary check.
- **C names.** C1 one machine-readable rename map. C2 external names atomic: first both, then the old one goes. C3 end
  state: no Dutch path, script, job, label or skill name.
- **D language check** `check:language`. D1 ratchet per directory, only down. D2 end state 0 outside the closed list of
  exceptions: `docs/reviews/`, `docs/roadmap-archief.md`, `docs/glossary.md`, fixtures that test Dutch on purpose, the
  Dutch UI language set, and what must never change: committed migrations, merged changelog fragments and the rows of
  `docs/normen-vervallen.md` (owner, 2026-12-06). D3 the detector has its own test corpus. D4 a reading round per directory.
- **E** one trial session in Dutch and one in English after phase 9.
- **T** every tool from phase 1 first gets tests with deliberately wrong input that must be red.

## Phases

Phases 2 and 9 are strictly sequential. Between them, areas may run in parallel, one area per PR.

### Phase 0 — decision

- [x] ADR 0116, this plan, `docs/glossary.md`, R-CODE-10 rewritten, the language rule in `AGENTS.md`, the roadmap
      updated; merged by the owner (#1131).

### Phase 1 — tools (closed by #1146)

- [x] Invariance checks for A2, A4, A5, B1 and B2, each with red fixtures (T): `pnpm check:invariance <base>..<head>`
      (`test/scripts/invariance-cli.test.ts` and the other `test/scripts/invariance-*.test.ts`).
- [x] `check:language` in shadow mode (ADR 0106) with its own corpus (D3) and a baseline per directory (D1)
      (`test/scripts/check-language.test.ts`, `test/scripts/language-detector.test.ts`, shadow runner `check-language`).
- [x] Machine-readable rename map (C1) and the generator of the R-id alias lines (`test/scripts/rename-map.test.ts`,
      check `rename-map`); the lines themselves land in `docs/normen-vervallen.md` with the R-id rename.
- [x] `.git-blame-ignore-revs` for the mechanical commits (`test/scripts/blame-ignore-revs.test.ts`, check
      `blame-ignore-revs`); locally `git config blame.ignoreRevsFile .git-blame-ignore-revs`.
- [x] Glossary check (B4) (`test/scripts/glossary.test.ts`, check `glossary`).
- [x] Parser keyword scan: every parser literal of `scripts/kit/*.mjs` and `rails/hooks/` in the forms of AC-18 of
      the spec whose words the detector or the word lists call Dutch is covered by `.kit/parser-keywords.json`; the
      file covers the frozen independent audit of every parser, and every audit word is in the word lists or a named
      exception (`test/scripts/parser-keywords-forms.test.ts`, check `parser-keywords`). Coverage is per word, so a
      keyword whose words a listed message of the same file holds needs a hand entry. Property names written as identifiers are not
      scanned: the rename map renames them. Regenerate with `node scripts/kit/parser-keywords.mjs --write`; a new
      Dutch keyword word goes in `.kit/parser-dutch-words.json`.

### Phase 2 — expand

Spec: `docs/template/specs/english-conversion-expand.md` (deel A to L, one PR each, except deel G: two PRs, the role
gate first). Closed by #1168.

- [x] Every parser from risk map item 1 reads Dutch and English, with red fixtures in both (G1) and a double run (G2)
      (`test/scripts/g2-copy.test.ts`, `test/scripts/expand-kit.test.ts`).
- [x] Config keys (risk map item 5) and CLI flags (item 6) accept both names (`test/rails/expand-config.test.ts`,
      `test/scripts/expand-cli.test.ts`, `test/scripts/expand-kit.test.ts`).
- [x] `check-docs` rule 10, `ALTIJD_HARD` in `scripts/kit/schaduw.mjs`, invariance B1 and the tests that read the
      rulebook accept old and new R-ids; a strict check refuses old ids (except in the files that keep them on purpose,
      `scripts/kit/old-rids.mjs:14-21`) in new or changed lines (`test/scripts/expand-rids.test.ts`,
      `test/scripts/expand-kit.test.ts`; dry run under "R-id rename").

Each PR ticks its own line with the test file that proves it; the deel C PR also ticks deel A and B.

- [x] Deel A: shared word table, its strict channel and the G2 copy (#1150; `test/scripts/bilingual.test.ts`,
      `test/scripts/g2-copy.test.ts`).
- [x] Deel B: security pairs (status readers of the role gate, `ALTIJD_HARD` aliases) (#1152;
      `test/hooks/expand-security.test.ts`).
- [x] Deel C: spec and ADR statuses in every other reader (`test/rails/expand-statuses.test.ts`,
      `test/scripts/bilingual-form.test.ts`).
- [x] Deel D: spec and ADR document words (`test/rails/expand-document-words.test.ts`).
- [x] Deel E: roadmap and facts (`test/scripts/expand-roadmap.test.ts`, `test/scripts/bilingual-form.test.ts`).
- [x] Deel F: config keys and values (`test/rails/expand-config.test.ts`).
- [x] Deel G: CLI flags and subcommands (PR 1 role gate, PR 2 scripts). PR 1: the role gate refuses
  `--allow-changes` and reads the reviewer lists in English (`test/hooks/expand-cli-gate.test.ts`). PR 2: every
  script reads its English flags and subcommands through the shared table (`test/scripts/expand-cli.test.ts`).
- [x] Deel H: GitHub text (labels stay Dutch). The lesson scripts read the English PR-body section, issue form, owner
  comments and toolchain issue title (`test/scripts/expand-github.test.ts`).
- [x] Deel I: hook reports, environment names and agent-read words. The reviewer stop hook, the metrics readers and the
  notification hook read the English forms (`test/hooks/expand-reports.test.ts`).
- [x] Deel J: generators and the rest of the kit. The kit reads the English recipe card, refusal and claim words,
  changelog fragments, `dropped:`, the second-shell heading and README headings; generator output is unchanged
  (`test/scripts/expand-kit.test.ts`).
- [x] Deel K: R-ids. `check-docs` rule 10, invariance B1 and A4 and `ALTIJD_HARD` read both prefixes, and the strict
  channel `old-rids` refuses an added old id (`test/scripts/expand-rids.test.ts`).
- [x] Deel L: gaps of the phase 2 audit. `check-schillen` reads the skill pointer to the second shell in both forms,
  `GATE_WEINIG_GEHEUGEN` and the three `METING_*` names have English names, and `leespad-feiten` reads the English
  facts line (`test/scripts/expand-kit.test.ts`).

### Phase 3 — rulebook

Spec: `docs/template/specs/english-conversion-rulebook.md` (deel A to G, one PR each; deel A first, the others in any
order after it). Closed by #1177.

- [x] `docs/framework.md`, `AGENTS.md`, `CLAUDE.md`, `docs/dod.md`, `.claude/agents/`, `.claude/rules/`, `.claude/skills/`,
      each with B1–B3 and G3; the budgets of R-DOC-01 hold (deel A to G below, `test/docs/rulebook-english.test.ts`,
      `test/rails/leesbudget-instructies.test.ts`, `test/rails/leesbudget.test.ts`, checks `check-docs` and `doc-refs`).

Each PR ticks its own line with the test file that proves it; the last part also ticks the phase box.

- [x] Deel A: the strict channel `doc-refs` of `pnpm ratchet` (`scripts/kit/doc-refs.mjs`, B3): a link fragment or
      quoted section name that resolved at the merge-base keeps resolving; and the guard against Dutch creeping back
      into a translated source (`test/scripts/doc-refs.test.ts`, `test/docs/rulebook-english.test.ts`).
- [x] Deel B: `docs/framework.md` and `.claude/rules/*.md` together (`test/rails/leesbudget-instructies.test.ts`,
      `test/rails/opleveren-skill.test.ts`, `test/docs/cloud-pr-route.test.ts`, `test/docs/rulebook-english.test.ts`).
- [x] Deel C: `AGENTS.md` and `CLAUDE.md` (`test/docs/rulebook-english.test.ts`, `test/rails/leerpunt-bijwerken-docs.test.ts`).
- [x] Deel D: `docs/dod.md` (`test/rails/vereiste-checks.test.ts`, `test/docs/rulebook-english.test.ts`).
- [x] Deel E: `.claude/agents/*.md` (`test/docs/rulebook-english.test.ts`, `test/hooks/agents.test.ts`).
- [x] Deel F: the skills `migratie`, `nieuw-component`, `nieuw-route`, `nieuw-scherm`, `nieuwe-koppeling`,
      `ontwerp-overnemen`, `security-review` and `spec` (`test/docs/rulebook-english.test.ts`,
      `test/rails/security-review-skill.test.ts`).
- [x] Deel G: the skill `opleveren` (`test/rails/opleveren-skill.test.ts`, `test/docs/rulebook-english.test.ts`).

### R-id rename

- [x] One mechanical PR (#1186, `check:invariance`, strict channels `old-rids` and `rename-map`): WERK→WORK, PRINC→PRIN, LAAG→LAYER, ROL→ROLE, UIT→EXC, OPSL→STOR, FASE→PHASE; per id the
      occurrence count before equals after, outside `docs/normen-vervallen.md`, which gets one line `old → new` per
      renamed id (R-DOC-07) and serves as the permanent alias table.

Dry run (5 December 2026, main at a184244): in a clone, every whole old id was renamed in all tracked files except
`test/**`, `e2e/**`, `*.test.*`, `*.spec.*`, `db/tests/**`, the two `.kit` maps, `docs/normen-vervallen.md`,
`docs/roadmap-archief.md`, `changelog/**` and `CHANGELOG.md`, and each `rid-prefix` entry was set to `both`. The unit
suite then ran from inside the clone (vitest takes paths from the working directory). Of 17,102 tests, three turned
red:

- `test/scripts/expand-kit.test.ts` (AC-27, spec template hash): fixed before the rename; the test maps the one id in
  the template back through `ruleId()`, and passes in the renamed clone.
- `test/scripts/parser-keywords.test.ts` (AC-18): two ids in `ALTIJD_HARD` are listed literals. After
  `node scripts/kit/parser-keywords.mjs --write` in the renamed clone (two entries dropped), the test passes.
- `test/scripts/rename-map.test.ts:116` (AC-1) pins state `planned`, as `docs/template/specs/english-conversion-tools.md`
  prescribes. Plan: the rename PR changes the pin to `both` and that spec sentence together (R-TEST-02).

`pnpm ratchet` in the renamed clone is red on four things the rename PR must handle (not run: pgTAP, e2e, the slow
gates):

- 70 ids without a line `old → new` in `docs/normen-vervallen.md` (R-DOC-07, already in scope).
- Released sections of `docs/template-changelog.md` changed (`changelog-behoud`): keep that file out of the rename, as
  `old-rids` does.
- 15 missing headings (`spec-koppen`) and 12 `ac-toets` hits in older specs that only the rename touches. These checks
  saw a renamed id as a changed line. Settled by spec `docs/template/specs/english-conversion-expand.md`, D26: they now
  read a whole id in the Dutch form of its `rid-prefix` entry, so the rename PR does not rewrite those specs.
- Once a prefix is `both`, `old-rids` refuses an added test line that still writes the old id, also inside `ruleId()`;
  new tests write the new form.

The prefix `R-ROL-` in `ALTIJD_HARD.voorvoegsels` is not a whole id, so a whole-id rename leaves it. It stays correct:
`altijdHard` reads alias pairs both ways (AC-38).

### Phase 4 — docs

Spec: `docs/template/specs/english-conversion-docs.md` (deel A to W, one PR each). No part is built before the R-id
rename PR is merged on `main`; deel A merges before deel T, deel B before deel C to N, the others in any order. Closed by #1256.

- [x] ADRs, each with a `Revised:` line (R-CI-05); the text of old revision lines stays verbatim, only their label may
      become `Revised:` (deel C to E, `test/docs/english-docs-adr-c.test.ts`, `test/docs/english-docs-adr-d.test.ts`,
      `test/docs/english-docs-adr-e.test.ts`).
- [x] Specs, `docs/operations/`, UI docs, roadmap, `docs/template-changelog.md`, and every other doc no phase owns
      (`docs/gouden-pad.md`, `docs/ENVIRONMENT.md`, `docs/nieuwe-app.md`, `docs/app-naslag.md`, `docs/README.md`,
      `README.md`, `START-NIEUWE-APP.md`, `docs/design-system-catalogue.md`, `docs/offline-en-print.md`,
      `docs/template-changelog.d/README.md`, the intro of `docs/normen-vervallen.md`); not the templates
      (`docs/specs/_template.md`, `docs/specs/_mini.md`, `docs/adr/_template.md`, `docs/ontwerp/_template.md`,
      `.github/pull_request_template.md`), which move in phase 6. A bare roadmap `stuk <n>` becomes `phase 1, part <n>`
      (deel F to R and T to W, the part tests listed below, guard `test/docs/rulebook-english.test.ts`).
- [x] `docs/reviews/` and `docs/roadmap-archief.md` frozen in Dutch with an English summary at the top
      (deel S; `docs/reviews/` and its test `test/docs/english-docs-history.test.ts` were removed on 2026-12-18).

Each PR ticks its own line with the test file that proves it; the last part also ticks the phase boxes.

- [x] Deel A: `changelog-behoud` accepts a translated released section (B1, B2, a translation out of Dutch)
      (`test/rails/changelog-behoud.test.ts`).
- [x] Deel B: English equivalents of the folder-wide assertions on specs and ADRs
      (`test/docs/vervallen-documenten-weg.test.ts`, `test/rails/gebouwd-zonder-nummer.test.ts`).
- [x] Deel C: ADRs `0039` to `0063` (`test/docs/english-docs-adr-c.test.ts`).
- [x] Deel D: ADRs `0064` to `0092` (`test/docs/english-docs-adr-d.test.ts`).
- [x] Deel E: ADRs from `0093` to the end (`test/docs/english-docs-adr-e.test.ts`).
- [x] Deel F: specs `ac-toets.md` to `app-padtabel.md` (`test/docs/english-docs-specs-f.test.ts`).
- [x] Deel G: specs `app-thema.md` to `ci-log.md` (`test/docs/english-docs-specs-g.test.ts`).
- [x] Deel H: specs `claude-sandbox-werkstraat.md` to `een-proefkopie.md` (`test/docs/english-docs-specs-h.test.ts`).
- [x] Deel I: specs `eigen-account.md` to `gebouwd-zonder-nummer.md` (`test/docs/english-docs-specs-i.test.ts`).
- [x] Deel J: specs `gedragsbaseline.md` to `lijstpagina.md` (`test/docs/english-docs-specs-j.test.ts`).
- [x] Deel K: specs `mail-outbox.md` to `pnpm-sandbox-installatie.md` (`test/docs/english-docs-specs-k.test.ts`).
- [x] Deel L: specs `privacy.md` to `rolhek-vooraf.md` (`test/docs/english-docs-specs-l.test.ts`).
- [x] Deel M: specs `rolhek-weigerroute.md` to `suite-volgt-contract.md` (`test/docs/english-docs-specs-m.test.ts`,
      `test/rails/gebouwd-zonder-nummer.test.ts`).
- [x] Deel N: specs from `template-release.md` to the end (`test/docs/english-docs-specs-n.test.ts`).
- [x] Deel O: `docs/operations/agent-doorloop.md`, `recepten.md`, `review-checklists.md`
      (`test/docs/english-docs-operations-o.test.ts`).
- [x] Deel P: the other `docs/operations/*.md` (`test/docs/english-docs-operations-p.test.ts`).
- [x] Deel Q: UI docs (`test/docs/english-docs-ui.test.ts`).
- [x] Deel R: `docs/roadmap.md` (`test/docs/english-docs-roadmap.test.ts`, `test/rails/meting-stuurt-leespad.test.ts`).
- [x] Deel S: English summaries of `docs/reviews/` and `docs/roadmap-archief.md`
      (`test/docs/english-docs-history.test.ts`, removed on 2026-12-18 with `docs/reviews/`; the archive summary is no
      longer guarded; english-conversion-docs/AC-20 was removed from the spec by owner decision).
- [ ] english-conversion-strings/AC-26: deferred entry for `test/docs/english-docs-history.test.ts`, removed on 2026-12-18
      together with `docs/reviews/` (cleanup item 4 of the framework refactor); part T lists it as deferred, because its
      base commit is pinned; this line and the entry go when the part tests go (cleanup item 1).
- [x] Deel T: `docs/template-changelog.md`, `docs/template-changelog.d/README.md`, `CHANGELOG.md`
      (`test/docs/english-docs-changelog.test.ts`).
- [x] Deel U: `docs/gouden-pad.md`, `docs/README.md`, `docs/app-naslag.md`, the intro of `docs/normen-vervallen.md`
      (`test/docs/english-docs-guides-u.test.ts`).
- [x] Deel V: `docs/ENVIRONMENT.md` (`test/docs/english-docs-environment.test.ts`).
- [x] Deel W: `docs/nieuwe-app.md`, `README.md`, `START-NIEUWE-APP.md` (`test/docs/english-docs-setup.test.ts`).

### Phase 5 — comments

Spec: `docs/template/specs/english-conversion-comments.md` (part A to V, one PR each). Part A merges before every
translation part; part B is the pilot on Sonnet, and the other translation parts start after its comparison.

- [ ] Comments per area (A4).

Keep spec namespaces and part letters in translated comments. The per-file comparison treats `deel C` and `part C` as the same reference.

Keep measurements in comments verbatim (D10). The comment reference check compares the spelling and count of each
number with `s`, `ms`, `px`, `%`, `rem` or `em` per file, including decimal punctuation and spacing. For example, changing
`0,5 s` to `0.5 s` fails even though the Markdown check treats those numbers as equal.

Each PR ticks its own line with the test file that proves it; the last part also ticks the phase box.

- [x] Part A: A4 for `.sql`, `#`, `.css` and `.html` files, more directives, comment references and change markers; comment units in
      `check:language` (`test/scripts/invariance-comments-files.test.ts`, `test/scripts/invariance-comments-refs.test.ts`).
- [x] Part B: `src/web` (pilot) (`test/scripts/english-comments-b.test.ts`).
- [x] Part C: `src/core/web`, `src/core/shared`, 155 files, 670 units (`test/scripts/english-comments-c.test.ts`).
- [x] Part D: `src/shared`, `src/api`, 47 files, 218 units (`test/scripts/english-comments-d.test.ts`).
- [x] Part E: `src/core/api/auth`, `src/core/api/db`, 46 files, 345 units (`test/scripts/english-comments-e.test.ts`).
- [x] Part F: `src/core/api` root, `http`, `route`, `server`, 56 files, 440 units
      (`test/scripts/english-comments-f.test.ts`).
- [x] Part G: the other `src/core/api` directories, 60 files, 412 units (`test/scripts/english-comments-g.test.ts`).
- [x] Part H: `scripts/kit` `ac-dekking.mjs` to `conflictmarkers.mjs`, 28 files, 619 units
      (`test/scripts/english-comments-h.test.ts`).
- [x] Part I: `scripts/kit` `depcruise.mjs` to `migratie-volgorde.mjs` (`test/scripts/english-comments-i.test.ts`).
- [x] Part J: `scripts/kit` from `new-resource.mjs` to the end, 27 files, 587 units
      (`test/scripts/english-comments-j.test.ts`).
- [x] Part K: the role gate in `rails/hooks/lib` (`test/scripts/english-comments-k.test.ts`).
- [x] Part L: the other `rails/hooks`, `rails/eslint`, `.claude/hooks` (34 files, 416 units at `eed26b95`;
      `test/scripts/english-comments-l.test.ts`).
- [x] Part M: `test/hooks`, first half, up to and including the boundary `test/hooks/rolhek-logscript.test.ts`, 51 files,
      534 units (`test/scripts/english-comments-m.test.ts`).
- [x] Part N: `test/hooks`, second half, the files after the boundary `test/hooks/rolhek-logscript.test.ts` of part M,
      63 files, 528 units (`test/scripts/english-comments-n.test.ts`).
- [x] Part O: `test/rails`, first half, up to and including the boundary `test/rails/eslint.test.ts`, 87 files, 632
      units (`test/scripts/english-comments-o.test.ts`).
- [x] Part P: `test/rails`, second half, the files after the boundary `test/rails/eslint.test.ts` of part O, 87 files,
      613 units (`test/scripts/english-comments-p.test.ts`).
- [x] Part Q: `test/scripts`, first half, up to and including the boundary `test/scripts/nieuwe-app-kit.ts`, 72 files,
      598 units (`test/scripts/english-comments-q.test.ts`).
- [x] Part R: `test/scripts`, second half, the files after the boundary `test/scripts/nieuwe-app-kit.ts` of part Q, 49
      files, 542 units (`test/scripts/english-comments-r.test.ts`).
- [x] Part S: `test/security`, `test/api`, 36 files, 533 units (`test/scripts/english-comments-s.test.ts`).
- [x] Part T: the other `test/` directories, 90 files, 596 units (`test/scripts/english-comments-t.test.ts`).
- [x] Part U: `e2e` (with the `.css` and `.html` files of `e2e/fixtures`) and `db/tests`, 73 files, 542 units
      (`test/scripts/english-comments-u.test.ts`).
- [x] Part V: config, CI and shell scripts, 44 files, 332 units (`test/scripts/english-comments-v.test.ts`).
- [ ] Part V2: `.env.example` (protected), deferred from part V.

### Phase 6 — strings and tests

Spec: `docs/template/specs/english-conversion-strings.md` (part A to Z, one PR each). Part A merges before every
translation part; parts B, C and U start after deel D of spec `ui-language`; parts Y and Z need the owner's approval of
the templates.

- [ ] Script output, test names and non-UI strings per area (A2, A3, A6).
- [x] The spec templates `docs/specs/_template.md`, `docs/specs/_mini.md` and `scripts/kit/templates/spec.md.tmpl`
      together with the three tests that pin their headings, in one PR with owner approval.
- [x] The other templates `docs/adr/_template.md`, `docs/ontwerp/_template.md` (its headings are pinned by
      `test/rails/ontwerp-overnemen-skill.test.ts`) and `.github/pull_request_template.md` (read by the lesson scripts),
      moved here from phase 4 (owner, 2026-12-06) (`test/scripts/english-strings-z.test.ts`).
- [x] Translate the visible text of the lesson issue form in `.github/ISSUE_TEMPLATE/leerpunt.yml`, including the form
      name, title prefix, descriptions, field labels and dropdown options. Prove that the lesson scripts read a
      submission from the English form. The file name and applied GitHub label move in phase 8
      (`test/scripts/english-strings-z.test.ts`).

Each PR ticks its own line with the test file that proves it; part Y ticks the spec-template box, part Z the boxes of
the other templates and the issue form, and the last translation part ticks the first box.
For each unit the detector misses that contains a frozen parser word, `pnpm check:language --units <file>` prints
a separate `recall:` line on stderr. Check these candidates against the part’s scope and kept list.


- [x] Part A: invariance kind `strings`, runs of same-kind commits, clean merges, string units for `#` files and
      templates, `check:language --units`, the shared part helper (`test/scripts/invariance-strings.test.ts`,
      `test/scripts/invariance-runs.test.ts`, `test/scripts/invariance-merge.test.ts`,
      `test/scripts/check-language-units.test.ts`, `test/scripts/english-part.test.ts`).
- [ ] Part B: `src/web` outside the UI text.
- [ ] Part C: `src/core/web`, `src/core/shared` outside the UI text.
- [x] Part D: `src/shared`, `src/api` outside the UI text; 33 files at base d862151, 64 `string` and 79 `testName`
      units (`test/scripts/english-strings-d.test.ts`).
- [x] Part E: `src/core/api/auth`, `src/core/api/db`, 37 files, 113 strings, 130 test names at `d862151a`
      (`test/scripts/english-strings-e.test.ts`).
- [ ] Part F: `src/core/api` root, `http`, `route`, `server`.
- [x] Part G: the other `src/core/api` directories, 41 files, 361 `string` and 259 `testName` units at the base
      (`test/scripts/english-strings-g.test.ts`).
- [x] Part H: `scripts/kit` `ac-dekking.mjs` to `conflictmarkers.mjs`, with `.github/CODEOWNERS`, 28 files, 287
      `string` units (`test/scripts/english-strings-h.test.ts`).
- [x] Part I: `scripts/kit` `depcruise.mjs` to `migratie-volgorde.mjs`, 30 files, 464 units at `59913c18`
      (`test/scripts/english-strings-i.test.ts`).
- [x] Part J: `scripts/kit` from `new-resource.mjs` to the end, with the generator templates; 33 files, 420 Dutch
      `string` units and 348 recall hits at base 59913c1 (`test/scripts/english-strings-j.test.ts`).
- [x] Part K: the role gate in `rails/hooks/lib` (A6) (`test/scripts/english-strings-k.test.ts`).
- [x] Part L: the other `rails/hooks`, `rails/eslint`, `.claude/hooks`; 30 files at base eb57d97, 552 `string` and 0
      `testName` units (`test/scripts/english-strings-l.test.ts`).
- [x] Part M: `test/hooks` up to and including `test/hooks/rolhek-logscript.test.ts`; 56 files at base 14804fb, 1272
      `string` and 890 `testName` units (`test/scripts/english-strings-m.test.ts`).
- [x] Part N: `test/hooks` after `test/hooks/rolhek-logscript.test.ts`; 62 files at base 624552a, 637 `string` and
      872 `testName` units (`test/scripts/english-strings-n.test.ts`).
- [x] Part O: `test/rails` up to and including `test/rails/eslint.test.ts`, without `test/rails/fixtures/`; 91 files at
      base 3770672, 1123 `string` and 1009 `testName` units (`test/scripts/english-strings-o.test.ts`).
- [x] Part P: `test/rails` after `test/rails/eslint.test.ts`, without `test/rails/fixtures/`; 95 files at base 41852f6, 642
      `string` and 996 `testName` units (`test/scripts/english-strings-p.test.ts`).
- [x] Part Q: `test/scripts` up to and including `test/scripts/nieuwe-app-kit.ts`; 106 files at base dca583f, 867
      `string` and 885 `testName` units (`test/scripts/english-strings-q.test.ts`).
- [x] Part R: `test/scripts` after `test/scripts/nieuwe-app-kit.ts`; 58 files at base 3770672, 1202 `string` and 697
      `testName` units (`test/scripts/english-strings-r.test.ts`).
- [x] Part S: `test/security`, `test/api`, 44 files, 617 `string` and 541 `testName` units at base 648049a
      (`test/scripts/english-strings-s.test.ts`).
- [x] Part T: the other `test/` directories; 117 files at base e60eb57, 255 `string` and 534 `testName` units and 408
      recall hits (`test/scripts/english-strings-t.test.ts`).
- [ ] Part U: `e2e`.
- [x] Part V: config, CI and shell scripts (35 files at base eb57d97, `test/scripts/english-strings-v.test.ts`).
- [x] Part W: `db/tests` (`test/scripts/english-strings-w.test.ts`).
- [x] Part X: `test/rails/fixtures/`; 76 files at base 380d035, 99 `string` and 64 `comment` units with a Dutch unit or
      a recall hit (`test/scripts/english-strings-x.test.ts`).
- [x] Part Y: the spec templates (owner approval), 3 files (`test/scripts/english-strings-y.test.ts`).
- [x] Part Z: the ADR, design and PR templates and the lesson issue form (owner approval), 4 files
      (`test/scripts/english-strings-z.test.ts`).

"Beschermd pad" in a message becomes **gate path** or **owner path**, whichever axis the message means (glossary:
`gate-pad`, `eigenaarpad`), never "protected path" (owner, 2026-12-08, #1350). The part that translates the file does it:
the role gate (`rails/hooks/lib/rolhek.mjs`, "is een beschermd pad") in part K, the refusal reason of
`scripts/kit/pr-merge.mjs` ("raakt een beschermd pad") in part J, the `$comment` of `.claude/gates.json` in part V, each
with the docs and tests that quote the message. The same part checks the prose that says "protected path" next to it
(`git grep -n -i -e 'protected path'`) and names the axis where one is meant.

### Phase 7 — identifiers

Spec: `docs/template/specs/english-conversion-identifiers.md` (part A to V, one PR each). Part A merges before every
rename part; parts B, C and T start after deel D of spec `ui-language`; a consumer part starts after the producer parts
its table row names.

- [ ] Identifiers per area (A5).

Each PR ticks its own line with the test file that proves it; the last part also ticks the phase box.

- [ ] Part A: map shards and kind `property`, wider A5, runs across disjoint `none` commits, the codemod
      `scripts/kit/rename-identifiers.mjs`, identifier units, part helper checks, blame entries from the branch.
- [ ] Part B: `src/web` outside the UI text modules.
- [ ] Part C: `src/core/web`, `src/core/shared`.
- [ ] Part D: `src/shared`, `src/api`.
- [ ] Part E: `src/core/api`.
- [ ] Part F: `scripts/kit` `ac-dekking.mjs` to `conflictmarkers.mjs`.
- [ ] Part G: `scripts/kit` `depcruise.mjs` to `migratie-volgorde.mjs`.
- [ ] Part H: `scripts/kit` from `new-resource.mjs` to the end.
- [ ] Part I: the role gate in `rails/hooks/lib` (A6).
- [ ] Part J: the other `rails/hooks`, `rails/eslint`.
- [ ] Part K: `.claude/hooks` (owner approval per change).
- [ ] Part L: `test/hooks` up to and including `test/hooks/rolhek-logscript.test.ts`.
- [ ] Part M: `test/hooks` after `test/hooks/rolhek-logscript.test.ts`.
- [ ] Part N: `test/rails` up to and including `test/rails/eslint.test.ts`, without `test/rails/fixtures/`.
- [ ] Part O: `test/rails` after `test/rails/eslint.test.ts`, without `test/rails/fixtures/`.
- [ ] Part P: `test/scripts` up to and including `test/scripts/nieuwe-app-kit.ts`.
- [ ] Part Q: `test/scripts` after `test/scripts/nieuwe-app-kit.ts`.
- [ ] Part R: `test/security`, `test/api`.
- [ ] Part S: the other `test/` directories.
- [ ] Part T: `e2e`.
- [ ] Part U: root config files, `scripts/*.mjs`, `scripts/db`.
- [ ] Part V: `test/rails/fixtures/`.

### Phase 8 — names

- [ ] File names, skills (`/ship`, `/migration`, `/new-route`, `/new-screen`, `/new-component`, `/new-integration`,
      `/adopt-design`), hooks, scripts, jobs (C2, C3).
- [ ] Double CI names where a check is renamed (C2): both in `requiredChecks` and the ruleset, before the old name
      goes (moved here from phase 2: nothing is renamed before phase 8).
- [ ] Label `leerpunt` → `lesson` (renamed) and labels `leerpunt-onvolledig` → `lesson-incomplete`, `leerpunt-zonder-bewijs` → `lesson-without-evidence`; CI workflow and
      check `leerpunt-bewijs` → `lesson-evidence`; the code accepts both names before GitHub changes (C2).

### UI language

Spec: `docs/template/specs/ui-language.md` (deel A to D, one PR each; the template switches to English in deel D).

- [x] Spec for the UI language sets (English default, language per app at build, no switcher, no i18n library, equal keys
      by type check), reviewed before building (#1191).
- [ ] Built: number of keys Dutch = English; e2e in English plus a smoke test in Dutch; the text selectors in tests move.

### API contracts

- [x] `src/shared/contracts/me.ts` (one PR, regression tests): the seven fields, spec eigen-account AC-15,
      `test/api/me-english-fields.int.test.ts`.
- [x] Sort values in `src/shared/contracts/accounts.ts` and `src/api/routes/accounts.ts` (one PR, regression tests):
      `newest|oldest|name-asc|name-desc`, spec lijstpagina AC-24 and AC-7, `test/api/accounts-english-sorts.int.test.ts`.
- [ ] The remaining Dutch contract names, out of scope for the two items above (owner, 2026-12-06): `stap: oud|nieuw` and the
      path `/me/email/bevestigen` in `me.ts`; the `exportOutput` keys `formaat`/`gemaakt` in `me.ts` and the fields `naam`,
      `grootte`, `aangemaakt` of the exporter `bestanden` in `src/api/privacy.ts`; `exportKern` in `me.ts`, owned by this
      track: its keys follow `app.export_me()`, which neither ADR 0117 nor the Database spec covers, so that PR needs a
      migration and its own spec decision; in
      `accounts.ts` the filters `rol`, `status` and their values, the fields of `accountItem` and `inviteInput`; `FILE_SORTS`
      `nieuwste` in `files.ts`, the sorts `nieuwste`/`oudste` of the `new:resource` templates and of spec beheeroverzichten; the dev route `/api/dev/login-as { rol }` (`src/core/api/http/create-app.ts`). Glossary
      rows first.

### Database

Decision: [ADR 0117](template/adr/0117-english-names-and-messages-in-the-database.md); spec
`docs/template/specs/english-conversion-database.md` (deel A expand, deel B contract, one PR each). Scope:
`app.roles.beheer`, `p_beheer`, `has_counted_beheer`, `roles_keep_one_beheer` and every Dutch `raise exception` message
and detail in the live functions (18 distinct messages in 22 statements and 1 distinct detail in 5 in
`db/schema.snapshot.sql` at `1a38f66`, recounted unchanged at `d6eeb06`).

- [x] ADR 0117 and the spec, merged by the owner (#1188).
- [ ] Deel A, expand: the column renamed in place, `has_counted_admin` and `roles_keep_one_admin`, every message and
      detail in English, the wrapper `has_counted_beheer`, all consumers moved; pgTAP; regenerated snapshot.
- [ ] Deel B, contract: the wrapper gone, parameter `p_counts_as_admin`; pgTAP; regenerated snapshot.

### Phase 9 — contract

- [ ] Dutch out of the parsers (G1: Dutch input is red), aliases out of the tools, `check:language` strict (D2).
- [ ] Prove that `check:language` fails when any in-scope Dutch unit remains, even if the count stayed the same. A Dutch
      label, description or option in the lesson issue form must fail. A frozen row in `docs/normen-vervallen.md` is
      exempt, and Dutch prose in that file's introduction must still fail.
- [ ] Trial sessions in Dutch and English (E).
- [ ] The release ships an update step that runs `g2Copy` on an app's `docs/specs` and `docs/adr`.
- [ ] The release ships an update step that runs `scripts/kit/rename-identifiers.mjs` with the app-facing shard on an
      app's own code, and the deprecated aliases of spec `english-conversion-identifiers` (D9, OV-3) go.

## Before phase 1

- Release 0.4.0 (#1132; a minor, because the fragment has update steps, ADR 0094 point 3) with the fragment `docs/template-changelog.d/fix-files-upload-margin.md` (#1130), merged after 0.3.0
  (owner decision, 2026-12-03). It must happen before phase 1: during the conversion a filled `.kit/schaduw.json`
  refuses a release.
