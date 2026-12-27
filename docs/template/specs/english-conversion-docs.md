---
status: proposed
namespace: english-conversion-docs
---

# English conversion, phase 4: docs

## Goal

Translate every document outside the rulebook to English without changing a decision, a status, an AC or a
reference, so that the template's history and guides read in one language (ADR 0116, plan
`docs/english-conversion.md`, "Phase 4 — docs"). Phase 2 made the parsers of these documents bilingual (P1) and phase 3
added the strict channel `doc-refs` (B3); phase 4 adds the one gate change the changelog needs and then translates, one
area per PR.

Order: no part of phase 4 is built before the R-id rename PR (plan, "R-id rename") is merged on `main`. That PR rewrites
the R-ids in nearly every document of this phase; a part built before it would conflict with it on almost every
file, and after it `old-rids` refuses an old id in every line a translation adds.

Owner decisions (2026-12-06):

- D1 changelog: before deel A, `changelog-behoud` (`scripts/kit/check-docs.mjs:401-426`) compared every released
  section of `docs/template-changelog.md` byte for byte with the merge-base, so no translation of a released section
  could pass. Deel A (#1207) changed the check (`changelogBehoud` calls `notATranslation`): a released section may change only when its version heading stays byte-equal, its B1
  multiset and B2 structure equal the base, and every text unit it changes is a translation out of Dutch (the unit
  that went is Dutch, the unit that came is English; "Check rule" under Reuse and UX). A Dutch-to-Dutch edit and any edit
  of an English unit stay red, so the relaxation closes itself once the file is English. ADR 0116 point 7 (the
  changelog is translated, with no exception) stays as it is.
- D2 scope: phase 4 translates every `.md` document that no other phase owns: the areas the plan names and also
  `docs/gouden-pad.md`, `docs/ENVIRONMENT.md`, `docs/nieuwe-app.md`, `docs/app-naslag.md`, `docs/README.md`,
  `README.md`, `START-NIEUWE-APP.md`, `docs/design-system-catalogue.md`, `docs/offline-en-print.md` and
  `docs/template-changelog.d/README.md`. The three remaining templates, `docs/adr/_template.md`,
  `docs/ontwerp/_template.md` and `.github/pull_request_template.md`, move to phase 6 with the spec templates, because
  tests pin their headings (`test/rails/ontwerp-overnemen-skill.test.ts:94-104`) or scripts read them
  (`scripts/kit/leerpunt.mjs`). This spec's PR updates the plan lines of phase 4 and phase 6 and adds a revision line to
  ADR 0116.
- D3 `docs/normen-vervallen.md`: every row `old → target` stays byte-equal (`scripts/kit/normen.mjs:220-233` refuses
  any other change, and the file is the permanent alias table); only its intro is translated. The Dutch rows join the
  closed list of exceptions of plan criterion D2; this spec's PR adds them to that list in the plan and in ADR 0116.
- D4 older specs: a translated AC counts as changed (`normaliseer`, `scripts/kit/ac-toets.mjs:99-101`, maps only
  parsed words back to Dutch), so `ac-toets` and then `spec-koppen` check the whole spec. Measured on `main` at
  `d6eeb06`: 87 specs lack one or more template headings and 718 ACs in 73 specs have no `Toets:` path, while every
  one of those 718 ACs is built (a test names it). The part that translates a spec brings it to the current form first
  (D10); no check changes.
- D5 the owner asked for the best and most future-proof option; D6 to D21 follow from it.

Design decisions:

- D6 parts: one PR per part, owner-merged (table below). Deel A and deel B merge before the parts that need them; the
  other parts merge in any order. Each later PR brings in `origin/main` with a merge commit, never a rebase, and gets a
  fixdiff review of the merge result. Parts that touch no shared file run in parallel sessions.
- D7 spec and ADR batches: the specs (123 files, 2.3 MB) and the ADRs (76 files, 451 KB) are split into ranges of file
  names in byte order (`LC_ALL=C`), each about 250 KB (specs) or 160 KB (ADRs) at `d6eeb06`. The ranges hold on both
  ends: "from `a.md` to `b.md`" includes both names. Each part fixes its file list at its own base, inside its part
  test, so the test never moves with later work: a file added after that base belongs to no part (new files are written
  in English, ADR 0116 point 2) and phase 9's strict language check covers it; a listed file that a later PR removes
  drops out of the test's list in that PR, which changes an existing test with the reason in the PR (R-TEST-02; the
  removal follows the existing route for withdrawn documents).
- D8 who translates: the role gate lets only the architect and the main session rewrite an accepted ADR
  (`rails/hooks/lib/rolhek.mjs:524-529`) or the content of an approved spec (`rails/hooks/lib/rolhek.mjs:602-605`), and
  refuses the developer every spec change (`rails/hooks/lib/rolhek.mjs:572-575`). So the architect translates the ADR
  and spec parts in place (in the template on request of the main session); a developer translates every other part.
  The main session edits the existing tests (D15) and every protected file (`.claude/skills/**`, `.claude/agents/**`)
  with Edit, with owner approval per change; a tester per part writes the new part test and the verbatim files (D16).
- D9 keywords: a parsed keyword whose glossary row is frozen is written in English, because phase 2 made every reader
  read both forms: `Status:` values (`proposed`, `approved`, `withdrawn`, `accepted`, `superseded by NNNN`), `Test:`,
  `(new)`, `(example)`, `(withdrawn)`, `(not yet built)`, `Withdrawn by ADR <n> … Was: …`, `n/a — reason`,
  `Revised:`, the spec headings (`Goal`, …, `Open questions`, exactly as in `rails/hooks/lib/bilingual.mjs:61-75`), the
  front-matter key `template:`, the ADR header words `Changes` / `Revises` / `Supersedes`, the roadmap headings,
  `back when:`, `trigger:`, `metrics`, `phase <n>, part <n>`, `from phase <n>`, `ongoing`, `as of <date>`,
  `### When updating`, and the recipe card columns `Task`, `Local`, cell `same`. The PR of this spec moves the rows
  phase 4 needs from "Proposed terms" to "Frozen terms" in `docs/glossary.md` (P4; the owner confirms with the merge).
  Four exceptions stay as written:
  - a legacy status comment stays byte-equal behind the English word (`status: approved # #538`);
  - a spec heading changes language only for all headings of that spec at once: a spec with the same heading in both
    languages is refused (`rails/hooks/lib/document-words.mjs:110-134`, and `documentInfo` reads no status from it,
    `rails/hooks/lib/document-state.mjs:96-97`);
  - in an error-code table with an `HTTP` column (the tables `scripts/kit/foutcode-status.mjs:43-45` reads, as `code`
    or `foutcode` next to `HTTP`), a column `Code` stays and a column `Foutcode` becomes `Code`, never `Error code`,
    which would silently drop the table out of the check; in any other table, such as an Edge cases table, `Foutcode`
    becomes `Error code`;
  - a bare roadmap `stuk <n>` becomes `phase 1, part <n>`, because a bare `part <n>` is not read as a phase
    (`scripts/kit/roadmap-words.mjs:79`; `scripts/kit/feiten-tekst.mjs:178-179` reads a bare `stuk <n>` as phase 1), and
    both words of one reference are in the same language (`roadmap-words.mjs:72-81`).
- D10 the current form of a spec (D4), in its own commit before the translation (D12): every heading of its template
  (`scripts/kit/spec-koppen.mjs:22-48`) is present, with content or `n.v.t. — <reason>`; a reason says why the heading
  does not apply to that spec (for `Koppeling`: no external service; for `Datawijzigingen (met grants)`: no table or
  migration; for `Routes en foutcodes`: no API route), or points to the section of the spec that covers it. A heading
  that does apply but has no content (for example an external call without the six fields of the integration section)
  is a stop-and-ask: the translator invents no content. Every own AC without a valid `Toets:` path gets
  `` Toets: `<path>` ``, with `<path>` a tracked test file that names the AC id as a whole word (the index of
  `rails/hooks/lib/ac-dekking.mjs:131-143`); `ac-toets` AC-7 proves that the path exists and names the id. If more
  than one file names it, the translator picks the file whose test names the id in a `describe` or `test` title. No AC
  text, no AC id and no AC coverage changes (AC-7 to AC-15: every AC built at the part's base is still built).
- D11 accepted ADRs: each translated ADR gets exactly one new line
  `Revised: <YYYY-MM-DD>: translated to English (ADR 0116, phase 4); no change in decision`, below the existing
  revision lines; every existing `Herzien:` line keeps its text byte for byte and its label becomes `Revised:`
  (`herzieningen` compares the canonical label, `rails/hooks/lib/document-state.mjs:140-155`, so the role gate sees
  the old lines as kept). The `Status:` line, the title shape `# NNNN — <title>` and the file name stay as they are,
  apart from the status word (D9). The role gate does not require the new line (`rolhek.mjs:521-523`), so the part test
  does (AC-4 to AC-6). An ADR whose text is already English at the part's base (at `d6eeb06` only ADR 0116) is not
  translated and gets no such line; its part only relabels its `Herzien:` lines to `Revised:`, text byte for byte, and
  its part test names it as already English.
- D12 invariance proof (B1, B2) per translation PR, as in phase 3: the form fixes of D10 and every other change that
  B1 or B2 would report (tests, verbatim files, an added summary of D17, reference fixes that change a path) go in
  commits with the trailer `Invariance: none`, and the translation itself in one commit with `Invariance: docs` that
  holds only `.md` files. The PR body pastes `pnpm check:invariance origin/main..HEAD --require-trailer --one-kind` and
  its green output. B1 reads an R-id under its Dutch name once its prefix is `both` (`bucketCompare`,
  `scripts/kit/invariance-checks.mjs:80`).
- D13 verbatim (B1 enforces the first four; the reviewer checks the rest against Edge cases): code spans and fenced
  blocks, paths, commands, URLs, numbers; AC ids and their order; R-ids in their form on `main`; quoted names of
  headings in docs that are still Dutch; UI strings and the Dutch UI word lists; the rows of
  `docs/normen-vervallen.md` (D3); the marker `<!-- terminal: eigenaar -->` (read by
  `test/rails/docs-codeblok-rolhek.test.ts:88-104`); the anchor row `` | `<app-tabel>` | `` of
  `docs/operations/privacyregister.md` (`scripts/kit/new-resource.mjs:270-279`); the README line `# App-template`
  (`scripts/kit/app-init.mjs:120`); the line `## [Unreleased]` and every changelog version heading
  (`scripts/kit/template-release.mjs:103-118`); and every heading whose name a file other than a `.md` file cites (D14).
- D14 headings and references: a part that translates a heading updates every editable reference to it in the same PR, in any
  `.md` file, also in another part's file and in the rulebook; `doc-refs` (`scripts/kit/doc-refs.mjs`) reports a missed
  one. A heading whose name a non-`.md` file cites keeps its Dutch text until phase 6 translates that string, because
  the citing message would otherwise point at a section that does not exist. Found at `d6eeb06`
  (`git grep -n -e 'agent-doorloop' -e 'ENVIRONMENT.md' -e 'gouden-pad' -- rails scripts .claude/hooks ':!*.md'`):
  - `docs/operations/agent-doorloop.md`: "Migratie in de cloud" (`rails/hooks/lib/werkstraat.mjs:34`,
    `scripts/db-generate.sh:20`), "Metingen lezen" (`scripts/kit/meting.mjs:77`);
  - `docs/ENVIRONMENT.md`: "Cloud: commit, push, PR en bewijs" (`rails/hooks/lib/rolhek.mjs:3008`,
    `scripts/kit/pr-resolve.mjs:25`, `scripts/kit/snapshot-van-ci.mjs:6`), "Grens van de sandbox"
    (`rails/hooks/lib/rolhek.mjs:3070`), "Problemen" (`rails/hooks/lib/toolchain-herstel.mjs:23`,
    `rails/hooks/lib/toolchain-herstel.mjs:397`, `scripts/cloud-setup.sh:46`, `:212`,
    `scripts/kit/pnpm-installeer.mjs:180-181`), "Opzetten" (`scripts/cloud-omgeving.sh:2`), "Terugval"
    (`scripts/cloud-setup.sh:136`, `:145`);
  - `docs/gouden-pad.md`: "Een tweede schil" (`scripts/kit/check-schillen.mjs:12`), "Padparameters en foutvolgorde"
    (`scripts/kit/templates/spec.md.tmpl:58`).
  Exception found by deel U: the code comment in `src/shared/roles.ts` cites "Een rol toevoegen of weghalen"; AC-22 needs
  that section in English, so deel U points the comment at the English heading (a comment is no printed message). The
  text of a built spec's AC that names a heading another part translates is not edited; AC-22 and the tests of D15
  supersede it.
  Before translating a heading, also search for its name in revision lines (D11), released changelog sections
  (D1) and committed fragments. Use the name as cited, including shorter forms without a parenthetical suffix:
  `git grep -n -F -e '<heading name>' -- docs/template/adr docs/adr docs/template-changelog.md docs/template-changelog.d`.
  If a citation must stay verbatim, keep the heading and references to it as written for as long as that citation
  remains fixed. Record the heading and the citation in the part's verbatim list and PR. For example, the revision
  line in ADR 0076 cites point 4 under the original heading in `docs/template/specs/ci-in-delen.md`.
  The earlier search for code references covered `rails`, `scripts` and `.claude/hooks` only; each part searches its own headings again over
  the whole repository with `git grep -n -F -e '<heading name>' -- ':!*.md'` (also `src`, `test`, `.github`) before it
  translates them; a hit not listed here is kept Dutch in the same way and named in the PR. A reference from a protected file is
  one main-session Edit; when two parts edit the same line, the later PR resolves the conflict in its merge commit and
  keeps both translations.
- D15 test changes, with no exception (R-TEST-02, `docs/framework.md:92`; `.claude/agents/tester.md` point 5):
  this spec changes the text that the tests listed per part pin, so the main session edits those tests, names each with
  its reason in the PR and marks each changed line `CHANGED (english-conversion-docs/AC-n)`. A sentence assertion on a
  translated document becomes a structure assertion (heading, numbered point or list item, code spans, paths, numbers,
  a few English key words), never a whole English sentence; a heading assertion keeps its matcher on the English
  heading. Every absence assertion on a translated document gets an English equivalent with English `recognizes` and
  `allows` samples beside the Dutch one, so the ban still fails on English text. Each changed assertion is red on the
  Dutch base or on an English sample that breaks it, and green on the head; the test inventory per file stays equal or
  grows (A2). A test found later that reads a part's document goes to the owner before the part merges.
- D16 guard against Dutch creeping back: phase 3's table-driven `test/docs/rulebook-english.test.ts` already checks every
  verbatim file in `test/scripts/fixtures/english-conversion/rulebook/verbatim/` against its source, whatever the path
  (english-conversion-rulebook/AC-20). Each phase 4 part adds one verbatim file per translated source there (the source
  path with `/` as `__` and `.json` added, for example `docs__template__adr__0046-werkstraat-en-beslisroute.md.json`)
  and never edits that test; a part's own test (AC-4 to AC-24) asserts that every source of its file list (D7) has its
  verbatim file. Each part's test file is new and its own, so no two parts edit the same test file except where "Also affects"
  says so. Phase 9 replaces the guard with the strict language check. One exception: `CHANGELOG.md` (deel T) has no
  verbatim file, because `app:init` rewrites it in an app with a start line that stays Dutch until phase 6, so no list
  holds in both copies; the part test holds it to no Dutch line in the template and to the `app:init` form in an app.
- D17 frozen history: `docs/roadmap-archief.md` keeps its Dutch text byte for byte below a new
  section `## Summary (English)` right below the title, of at most 15 lines, that says what the document is, its date
  and its main outcome. The 15 files of `docs/reviews/` were part of this until the folder was removed on 2026-12-18
  (cleanup item 4 of the framework refactor); on the same day one link to a removed review left the archive body and
  its hash in the base fixture was re-pinned. The Dutch body is listed in no verbatim file, because this file is already an exception of the
  language check (`EXCEPTIONS`, `scripts/kit/check-language.mjs:28-29`). The summary of the archive holds no line that
  `scripts/kit/roadmap-herijking.mjs:39-56` reads (`### Fase <n>`, a line starting with `Herijking fase`).
- D18 budgets and shrink: no R-DOC-01 target is raised and no baseline key is added; `docs/operations/review-checklists.md`
  stays within the 4600-byte cap of `test/rails/review-checklists.test.ts` (shorten the text, keep the cap). A
  translation is no dropped norm and adds no line to `docs/normen-vervallen.md`. A rulebook file a part edits for a
  reference fix (D14) keeps its line count; `CLAUDE.md` stays at most 50 lines and `AGENTS.md` at most 9216 bytes.
- D19 language: the PR body pastes the totals of `pnpm check:language` before and after; no directory rises and the
  directories of the part go down (plan criterion D1). B4 is the strict channel `glossary`. A term a translator needs
  that has no row goes into "Proposed terms" in the part's PR, and the owner confirms it with the merge; a part never
  uses a term that is still proposed. The guide `docs/glossary.md` stays an exception and is not translated.
- D20 back-translation (G3) is for rulebook files only (plan criterion G3) and does not apply; the reviewer reads the
  Dutch base and the English head side by side, and may split a large part over several reviewer runs, one range of
  files each, with one bundled verdict in the PR.
- D21 plan lines: this spec's PR adds the spec name and one line per part under phase 4 of
  `docs/english-conversion.md`, as phase 3 did; each part ticks its own line with the test file that proves it, and
  the last part ticks the phase boxes.

| Part | Area | Plan items | Depends on |
|---|---|---|---|
| deel A | `changelog-behoud` reads a translated released section as unchanged when B1 and B2 hold (D1) | B1, B2, T | R-id rename |
| deel B | English equivalents of the folder-wide assertions on specs and ADRs (D15) | A3 | R-id rename |
| deel C | ADRs from `0039-stack-provider-neutraal-en-toolchain.md` to `0063-compacte-kennisbasis-en-lichtere-werkstraat.md` (24 files) | B1–B4 | B |
| deel D | ADRs from `0064-leesbudget-per-laag.md` to `0092-rollen-als-register.md` (28 files) | B1–B4 | B |
| deel E | ADRs from `0093-agent-onder-eigenaaraccount.md` to the end (24 files) | B1–B4 | B |
| deel F | specs from `ac-toets.md` to `app-padtabel.md` (11 files) | B1–B4 | B |
| deel G | specs from `app-thema.md` to `ci-log.md` (11 files) | B1–B4 | B |
| deel H | specs from `claude-sandbox-werkstraat.md` to `een-proefkopie.md` (17 files) | B1–B4 | B |
| deel I | specs from `eigen-account.md` to `gebouwd-zonder-nummer.md` (8 files, with this spec) | B1–B4 | B |
| deel J | specs from `gedragsbaseline.md` to `lijstpagina.md` (16 files) | B1–B4 | B |
| deel K | specs from `mail-outbox.md` to `pnpm-sandbox-installatie.md` (12 files) | B1–B4 | B |
| deel L | specs from `privacy.md` to `rolhek-vooraf.md` (14 files) | B1–B4 | B |
| deel M | specs from `rolhek-weigerroute.md` to `suite-volgt-contract.md` (14 files) | B1–B4 | B |
| deel N | specs from `template-release.md` to the end (21 files) | B1–B4 | B |
| deel O | `docs/operations/agent-doorloop.md`, `recepten.md`, `review-checklists.md` (quoted by the rulebook) | B1–B4 | R-id rename |
| deel P | the other `docs/operations/*.md` | B1–B4 | R-id rename |
| deel Q | UI docs: `docs/ui-*.md`, `docs/design-system-catalogue.md`, `docs/offline-en-print.md` | B1–B4 | R-id rename |
| deel R | `docs/roadmap.md` | B1–B4 | R-id rename |
| deel S | summaries of `docs/reviews/*.md` and `docs/roadmap-archief.md` (D17) | B4 | R-id rename |
| deel T | `docs/template-changelog.md`, `docs/template-changelog.d/README.md`, `CHANGELOG.md` | B1–B4 | A |
| deel U | `docs/gouden-pad.md`, `docs/README.md`, `docs/app-naslag.md`, the intro of `docs/normen-vervallen.md` | B1–B4 | R-id rename |
| deel V | `docs/ENVIRONMENT.md` | B1–B4 | R-id rename |
| deel W | `docs/nieuwe-app.md`, `README.md`, `START-NIEUWE-APP.md` | B1–B4 | R-id rename |

Route and classification (the main session names it in each PR, the reviewer checks it):

- Every part is full route and owner-merged. Deel A changes a gate and deel B changes tests that guard every spec and
  ADR: both are risk work, the tester writes the red tests first. The translation parts rewrite accepted decisions and
  the guides agents follow: a whole-file translation is no limited fix; they run as risk work with a tester as in
  phase 3. None is critical work: no phase 4 path is `besluit-pr` (`.claude/gates.json`).
- Deel A: the tester writes the red tests first against `changelogBehoud` as it stood before deel A (#1207); the main session changes
  `scripts/kit/check-docs.mjs`.

Path facts (`node scripts/kit/feiten.mjs pad <pad>` at this spec):

| Path | Write | Decision |
|---|---|---|
| `docs/template/specs/*.md`, `docs/template/adr/*.md` | `gate` | `eigenaar` |
| `docs/operations/*.md`, `docs/gouden-pad.md`, `docs/reviews/*.md`, `README.md`, `START-NIEUWE-APP.md` | `vrij` | `eigenaar` |
| `docs/roadmap.md`, `docs/roadmap-archief.md`, `docs/nieuwe-app.md` | `gate` | `eigenaar` |
| `docs/normen-vervallen.md` | `voorReview` | `eigenaar` |
| `docs/ui-*.md`, `docs/design-system-catalogue.md`, `docs/ENVIRONMENT.md`, `docs/README.md`, `docs/app-naslag.md`, `docs/template-changelog.md` | `vrij` | `agent` |
| `scripts/kit/check-docs.mjs` (deel A) | `voorReview` | `eigenaar` |
| `test/**` | `gate` | `eigenaar` |
| `CLAUDE.md`, `.claude/skills/*/SKILL.md` (reference fixes, D14) | `voorReview`, skills protected (main-session Edit) | `eigenaar` |
| `docs/glossary.md`, `docs/english-conversion.md` | `vrij` | `agent` (the owner confirms glossary rows with the merge, P4) |

Every part is owner-merged whatever its paths, because each changes tests (`test/**`). Whoever writes another path runs
`feiten.mjs pad` for it first; a result outside this table goes to the owner.

## Roles and who sees what

n/a — developer documentation; no app role and no data visible to users. No role-gate refusal changes: the role gate
reads the status line, the revision lines and the AC lines of these documents, all of which D9 and D11 keep readable
(phase 2, `test/rails/expand-statuses.test.ts`).

## Data changes (with grants)

n/a — no database and no migration. Repository files:

- `docs/glossary.md`: the rows of D9 move to "Frozen terms" (this spec's PR); later parts add proposed rows only for
  new terms (D19).
- `test/scripts/fixtures/english-conversion/rulebook/verbatim/`: one file per translated source (D16).
- No key of `.kit/baseline.json` is added (D18).

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/check-docs.mjs` — `changelogBehoud` (:401-426), the check deel A changes; its key and message shape stay.
- `scripts/kit/invariance-markdown.mjs` — `bucketCompare` (:72) and `structureCompare` (:131), re-exported by
  `scripts/kit/invariance-checks.mjs:16`, the B1 and B2 comparisons deel A reuses per released section.
- `test/rails/changelog-behoud.test.ts` — temporary repositories with a merge-base, the cases deel A extends.
- `test/docs/rulebook-english.test.ts` — the verbatim guard every translation part feeds (D16) and the shape of a part
  test (heading assertions with a red case on the Dutch base).
- `docs/template/specs/english-conversion-rulebook.md` — parts, invariance commits, reference fixes and test changes per
  part.

## Reuse and UX

- Existing components: n/a — no UI. Reused modules: `scripts/kit/invariance-checks.mjs`, `scripts/kit/rename-map.mjs`
  (the `rid-prefix` entries for B1), `scripts/kit/template-release.mjs` (`releaseTeksten`), `scripts/kit/check-language.mjs`
  and `scripts/kit/language-detector.mjs` (through the guard of D16), `rails/hooks/lib/ac-dekking.mjs` (coverage).
- States per screen: n/a — no screen. Exit codes of existing CLIs do not change.
- All visible text verbatim (English), deel A, check `changelog-behoud`; the key stays `docs:changelog-behoud:<version>`:
  - a released section that vanished: `docs/template-changelog.md: the released section [<version>] is gone; restore it and put the change in a fragment in docs/template-changelog.d/`
  - a changed version heading: `docs/template-changelog.md: the heading of the released section [<version>] changed; restore it and put the change in a fragment in docs/template-changelog.d/`
  - any other change: `docs/template-changelog.md: the released section [<version>] changed beyond a translation (<reason>); restore it and put the change in a fragment in docs/template-changelog.d/`, with `<reason>` the first line of `bucketCompare`, else of `structureCompare`, else `structure: text units: <old> -> <new>`, else `not a translation from Dutch: "<the first 60 characters of the first offending unit>"`
- Focus order and keyboard: n/a — no UI.

Check rule (deel A): for each released section `v` of the merge-base (`releaseTeksten`), the head has a section `v`;
its first line is byte-equal to the base's first line; and either the two sections are equal after trimming trailing
whitespace (today's rule), or all three hold:

- `bucketCompare(base, head, prefixes)` is empty, where `prefixes` are the `rid-prefix` entries of
  `.kit/rename-map.json` in state `both` or `new-only`;
- `structureCompare(base, head)` is empty;
- the Markdown text units of both sections (one per paragraph, `markdownUnits` in `scripts/kit/markdown-units.mjs`,
  the units `check:language` uses) are equal in number, else the reason is `structure: text units: <old> -> <new>`
  (B2 does not count paragraphs, so a purely added or dropped paragraph would pass); and, paired by position, each
  pair is equal or its base unit is Dutch (`isDutch`) and its head unit English (`isEnglish`, the mirror of `isDutch`:
  "not Dutch" would let a short Dutch edit such as `- aangepast` pass), both with the parser keywords of the repository
  (`scripts/kit/language-detector.mjs`). Pairing by position also refuses reordered paragraphs. A heading unit whose
  text is a word of the word-table concepts `updateHeading` or `fragmentKind` (capitalized) counts in its Dutch form,
  so `### When updating` equals `### Bij een update` (AC-21) and `### Added` equals `### Toegevoegd`. The first
  offending unit is from the first unequal pair in document order: its base unit when that is not Dutch, else its head
  unit.

A new section is still allowed; without a merge-base or without the file on the base the check still reports nothing
(unchanged).

## Acceptance criteria

Deel A — `changelog-behoud` reads a translation

- **english-conversion-docs/AC-1** — Given a base whose released section `[0.1.0]` holds Dutch prose with a code span, a
  path, a version number and three list items, when the head translates only the prose and keeps the version heading,
  the code span, the path, the number and the three items, then `changelog-behoud` reports nothing; the same section
  with one changed code span, one changed number, one list item more, or a changed date in its heading is reported
  under `docs:changelog-behoud:0.1.0`, with the heading message for the date and the "changed beyond a translation"
  message naming the first difference for the others; a vanished section gets the "is gone" message. Test:
  `test/rails/changelog-behoud.test.ts`
- **english-conversion-docs/AC-2** — Given a released section, when the head rewrites one Dutch unit into another Dutch
  unit, or adds an English sentence to a unit that is already English, or rewrites an English unit, with B1 and B2
  equal, then the section is reported with `not a translation from Dutch: "<unit>"`; the existing cases of the file
  (among them "committed change in a line of section 0.1.0", a Dutch-to-Dutch edit) keep their verdict. Given a
  released section that cites an R-id in a code span next to Dutch prose, with the old form of a prefix on the base and
  its new form on the head, when the head also translates the prose and that prefix is `both` in the rename map of the
  fixture, then nothing is reported; with the prefix still `planned` the section is reported (the sample ids live in
  the fixture, not in this spec). Test: `test/rails/changelog-behoud.test.ts`

Deel B — folder-wide assertions in English

- **english-conversion-docs/AC-3** — Given every spec and ADR under `docs/template`, when the folder-wide tests run,
  then the absence assertions read both languages: no status line `^status: (vervallen|vervangen door|withdrawn|superseded by)`
  (`test/docs/vervallen-documenten-weg.test.ts` (withdrawn), AC-3 block), no AC line with `(nog niet gebouwd)` or
  `(not yet built)` right after its id (AC-2 block), no status line `^status: (gebouwd|built)`
  (`test/rails/gebouwd-zonder-nummer.test.ts`, AC-27 block); a mention `spec <naam>` of a removed spec is history on a
  `Herzien:` or a `Revised:` line (AC-4 (b) block); each English form is red on an English sample that breaks it. Test:
  `test/docs/vervallen-documenten-weg.test.ts` (withdrawn), `test/rails/gebouwd-zonder-nummer.test.ts`

Deel C to E — ADRs

- **english-conversion-docs/AC-4** — Given the file list of deel C fixed in its part test (D7), when the test runs on
  the head, then each ADR's status line holds an English status word, it holds exactly one line that matches
  `^Revised: \d{4}-\d{2}-\d{2}: translated to English \(ADR 0116, phase 4\); no change in decision$`, every revision
  line of the base is still there with its text byte for byte behind `Revised:`, no line starts with `Herzien:`, its
  title keeps `# NNNN — `, and it has a verbatim file; the test is red on the Dutch base of each listed ADR. Test:
  `test/docs/english-docs-adr-c.test.ts`
- **english-conversion-docs/AC-5** — The same as AC-4 for the file list of deel D. Test:
  `test/docs/english-docs-adr-d.test.ts`
- **english-conversion-docs/AC-6** — The same as AC-4 for the file list of deel E, except an ADR the test names as
  already English at the part's base (ADR 0116, D11): it gets no translated line, and its four revision lines of
  `main` at this spec keep their text byte for byte, each with the label `Revised:`. Test:
  `test/docs/english-docs-adr-e.test.ts`

Deel F to N — specs

- **english-conversion-docs/AC-7** — Given the file list of deel F fixed in its part test (D7), when the test runs on
  the head, then each spec's status is an English word (a legacy comment after it unchanged), a mini spec has
  `template: mini`, every heading of its template is present in English with content or `n/a — <reason>`, every own
  AC holds a `Test:` path, no `Toets:`, `(nieuw)`, `(voorbeeld)`, `(vervallen)` or `n.v.t.` is left outside a code
  span, it has a verbatim file, and every AC id the test lists as built at the part's base is still built
  (`acDekking`; an AC built later is no change); the heading and keyword assertions are red on the Dutch base of each
  listed spec that held Dutch headings there (a spec already English at the base, named so in the test, is checked
  for the end state only), and the coverage assertion is red on a copy without the test that names one listed id.
  Test: `test/docs/english-docs-specs-f.test.ts`
- **english-conversion-docs/AC-8** — The same as AC-7 for the file list of deel G. Test:
  `test/docs/english-docs-specs-g.test.ts`
- **english-conversion-docs/AC-9** — The same as AC-7 for the file list of deel H. Test:
  `test/docs/english-docs-specs-h.test.ts`
- **english-conversion-docs/AC-10** — The same as AC-7 for the file list of deel I. Test:
  `test/docs/english-docs-specs-i.test.ts`
- **english-conversion-docs/AC-11** — The same as AC-7 for the file list of deel J, and `leerlus.md` keeps
  `report only the issue number (#<nr>), not the text`. Test: `test/docs/english-docs-specs-j.test.ts`,
  `test/rails/leerpunt-sjabloon.test.ts`
- **english-conversion-docs/AC-12** — The same as AC-7 for the file list of deel K. Test:
  `test/docs/english-docs-specs-k.test.ts`
- **english-conversion-docs/AC-13** — The same as AC-7 for the file list of deel L, and `rolhek-vooraf.md` has status
  `approved`. Test: `test/docs/english-docs-specs-l.test.ts`, `test/docs/vervallen-documenten-weg.test.ts` (withdrawn)
- **english-conversion-docs/AC-14** — The same as AC-7 for the file list of deel M, `sandbox-plaatshouders.md` has status
  `approved`, and `specarchief-en-bouwvorm/AC-10` keeps the withdrawal form as `— Withdrawn by ADR 0095 … Was: `.
  Test: `test/docs/english-docs-specs-m.test.ts`, `test/rails/gebouwd-zonder-nummer.test.ts`
- **english-conversion-docs/AC-15** — The same as AC-7 for the file list of deel N, `template-repo/AC-5` keeps the
  withdrawal form as `— Withdrawn by ADR 0095 … Was: `, and the `templateregime` AC-1, AC-6, AC-7 and AC-14 blocks
  still pin ADR 0093 with English key words (`withdrawn`, `content check`). Test:
  `test/docs/english-docs-specs-n.test.ts`, `test/scripts/pr-merge-samenvoegen.test.ts`

Deel O to W — the other docs

- **english-conversion-docs/AC-16** — Given `docs/operations/agent-doorloop.md`, `recepten.md` and
  `review-checklists.md` at the head, when the tests run, then the eight review-checklist headings are found in English
  in their order, the file stays within 4600 bytes and keeps `#395` to `#412`, the recipe card is read by `receptRijen`
  with the English task cells and its commands and placeholders (`<nr>`, `<run-id>`, `<job-id>`, `<volledige-sha>`,
  `<zoekwoord>`) unchanged, the cloud paragraph still names `mcp__github__create_pull_request`, the headings
  "Migratie in de cloud" and "Metingen lezen" stay Dutch (D14), and each file has a verbatim file; each changed heading
  or key-word assertion is red on the Dutch base. Test: `test/docs/english-docs-operations-o.test.ts`,
  `test/rails/review-checklists.test.ts`, `test/rails/check-docs-recept-rolhek.test.ts`,
  `test/docs/cloud-pr-route.test.ts`
- **english-conversion-docs/AC-17** — Given the other `docs/operations/*.md` at the head, when the tests run, then the
  mail-outbox runbook still has a find, a repair and an at-least-once section with English key words, the practice-trial
  protocol keeps its `### 5.` final-report section and the lesson chain with English key words, the pre-sort guide
  keeps `## Prompt` and the label code spans, `` | `<app-tabel>` `` and `<!-- terminal: eigenaar -->` are unchanged,
  and each file has a verbatim file; each changed assertion is red on the Dutch base. Test:
  `test/docs/english-docs-operations-p.test.ts`, `test/docs/mail-outbox-runbook.test.ts`,
  `test/rails/leerpunt-sjabloon.test.ts`, `test/rails/opleveren-skill.test.ts`
- **english-conversion-docs/AC-18** — Given the UI docs at the head, when the part test runs, then each has a verbatim
  file that lists only UI strings and quoted Dutch names, and its headings are English. Test:
  `test/docs/english-docs-ui.test.ts`
- **english-conversion-docs/AC-19** — Given `docs/roadmap.md` at the head, when the tests run, then its headings are
  `## Now`, `## Next`, `## Parked`, `## Decisions`, every former bare `stuk <n>` reads `phase 1, part <n>`, `feiten fase`
  shows the same items with the same phases as on the base, `check:roadmap` reports nothing against the base, and the
  leespad test replaces the English `## Next` heading; the heading assertion is red on the Dutch base. Test:
  `test/docs/english-docs-roadmap.test.ts`, `test/rails/meting-stuurt-leespad.test.ts`
- **english-conversion-docs/AC-20** — Given `docs/roadmap-archief.md` at the head, when the part test runs, then a
  section `## Summary (English)` of at most 15 lines follows the title, the detector classes none of its units as Dutch,
  the rest of the file is byte-equal to the base (hash re-pinned on 2026-12-18), and the summary holds no `### Fase`
  heading and no line starting with `Herijking fase`. Test: `test/docs/english-docs-history.test.ts`
- **english-conversion-docs/AC-21** — Given `docs/template-changelog.md` at the head, when the tests run, then
  `## [Unreleased]` holds exactly one English line that names `docs/template-changelog.d/`, every version heading is
  byte-equal to the base, every `### Bij een update` is `### When updating`, `releasesUit` reads the same versions and
  update steps as on the base, `changelog-behoud` reports nothing, and the file and `docs/template-changelog.d/README.md`
  have verbatim files. Test: `test/docs/english-docs-changelog.test.ts`,
  `test/scripts/template-changelog-unreleased.test.ts`
- **english-conversion-docs/AC-22** — Given `docs/gouden-pad.md`, `docs/README.md`, `docs/app-naslag.md` and
  `docs/normen-vervallen.md` at the head, when the tests run, then the golden path keeps "Een tweede schil" and
  "Padparameters en foutvolgorde" as Dutch headings (D14), its other headings that tests read are found in English
  (the resource start heading at line 19, the integration section, the role section with its `**Permissions**` step),
  the three reference headings of `docs/app-naslag.md` are English and each over 300 characters, every row of
  `docs/normen-vervallen.md` is byte-equal to the base and `leesLijst` reports no error, and each file has a verbatim
  file. Test: `test/docs/english-docs-guides-u.test.ts`, `test/docs/rulebook-english.test.ts`,
  `test/rails/koppeling-agentlaag.test.ts`, `test/rails/web-role-guide.test.ts`,
  `test/docs/nieuwe-app-script-docs.test.ts`
- **english-conversion-docs/AC-23** — Given `docs/ENVIRONMENT.md` at the head, when the tests run, then the headings of
  D14 stay Dutch, the other headings tests read are English (what the script does, minimum Claude Code version), the
  phrase assertions read English key words, the script messages it quotes stay byte-equal, and it has a verbatim file;
  each changed assertion is red on the Dutch base. Test: `test/docs/english-docs-environment.test.ts`,
  `test/docs/cloud-pr-route.test.ts`, `test/docs/cloud-toolchain-zelfherstel.test.ts`,
  `test/docs/cloud-zelfinstallatie.test.ts`, `test/docs/rolhek-dicht-docs.test.ts`
- **english-conversion-docs/AC-24** — Given `docs/nieuwe-app.md`, `README.md` and `START-NIEUWE-APP.md` at the head,
  when the tests run, then `README.md` starts with `# App-template` and a `Foundation` line and `app:init` still removes
  its setup section and writes the English origin line `Built on [` (in an app copy the README tests assert that app
  form), the README link into `START-NIEUWE-APP.md` resolves to the English heading of the supported
  operating systems, the setup step 6 of `START-NIEUWE-APP.md` still runs its bash block, the headings of
  `docs/nieuwe-app.md` and `docs/operations/template-app.md` that tests split on are found in English, the sentence assertions on the workflow push read
  English key words, and each file has a verbatim file; each changed assertion is red on the Dutch base. Test:
  `test/docs/english-docs-setup.test.ts`, `test/docs/nieuwe-app-script-docs.test.ts`,
  `test/docs/workflow-push-docs.test.ts`, `test/docs/setup-platforms.test.ts`, `test/docs/start-nieuwe-app.test.ts`,
  `test/scripts/app-start-docs.test.ts`, `test/scripts/github-ruleset.test.ts`, `test/scripts/app-init-template.test.ts`,
  `test/scripts/app-init.test.ts`, `test/scripts/template-repo-app-init.test.ts`, `test/scripts/expand-kit.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Legacy spec form (D4, D10) | Missing headings and `Toets:` paths are added in a Dutch `Invariance: none` commit before the translation; a heading that applies but has no content is a stop-and-ask. Covered by AC-7 to AC-15 | n/a |
| Status words | English in every translated spec and ADR (D9); a legacy comment behind the word stays. `built` stays refused like `gebouwd` (`rails/hooks/lib/ac-dekking.mjs:36`); no spec writes either | n/a |
| Old revision lines | Text byte for byte, label `Revised:` (D11); the role gate compares the canonical label and sees them kept | n/a |
| Heading cited by code or frozen text | Keep the heading until the code citation can change in phase 6 or the frozen citation can be updated (D14). List it in the part's verbatim file. | n/a |
| Quoted names of Dutch docs | Stay verbatim while their target heading is Dutch; the part that translates the target fixes every quote (D14), `doc-refs` catches a miss | n/a |
| Two parts edit the same line | The later PR resolves it in its merge commit and keeps both translations (D14) | n/a |
| Spec and design templates | `docs/specs/_template.md`, `docs/specs/_mini.md`, `docs/adr/_template.md`, `docs/ontwerp/_template.md`, `.github/pull_request_template.md`: phase 6 (D2) | n/a |
| UI strings | Stay Dutch (the Dutch UI language set, plan criterion D2) | n/a |
| `docs/normen-vervallen.md` rows | Byte-equal (D3); listed in its verbatim file | n/a |
| Frozen history | Dutch body byte-equal below an English summary (D17) | n/a |
| Changelog generator | `template:release` still writes Dutch `###` kind headings (`scripts/kit/template-release.mjs:58-64`) until phase 6; no release runs during the conversion (ADR 0116 point 12) | n/a |
| Budget or shrink overflow | Stop and ask (D18) | n/a |
| A spec or ADR added during phase 4 | Written in English already (ADR 0116 point 2); it is in no part's file list and no part test checks it (D7); phase 9's strict language check covers it | n/a |
| An AC built after its part merged | No change for the part test, which checks only that the ACs built at its base stay built (AC-7 to AC-15) | n/a |
| Language check after 2026-12-17 | Settled by phase 3, D2a, in its own PR | n/a |

## Also affects

- Route: full route and risk work for every part; owner merge; not critical work (Route and classification).
- `pnpm ratchet`: `changelog-behoud` changes in deel A (`scripts/kit/check-docs.mjs`); `ac-toets`, `spec-koppen`,
  `doc-refs`, `glossary`, `check:roadmap` and `check-schillen` run on every part and must stay green.
- New per part (tester): the part test of AC-4 to AC-24 (`test/docs/english-docs-*.test.ts`) and the verbatim files of
  D16; no part edits `test/docs/rulebook-english.test.ts` except deel U (below).
- Existing tests changed by the main session (D15), per part:
  - deel A: `test/rails/changelog-behoud.test.ts` (new cases; the existing cases keep their verdict).
  - deel B: `test/docs/vervallen-documenten-weg.test.ts` (withdrawn) (AC-2 block :166-173, AC-3 block :195-201, AC-4 (b)
    :236-249), `test/rails/gebouwd-zonder-nummer.test.ts` (:438-444).
  - deel C to E: none expected. Must hold: `test/rails/expand-statuses.test.ts:351-472`,
    `test/scripts/feiten-per-map.test.ts:500-538`, `test/rails/opleveren-skill.test.ts:176`.
  - deel F to N: `test/rails/leerpunt-sjabloon.test.ts:296` (deel J, status `approved # #538`);
    `test/docs/vervallen-documenten-weg.test.ts:160-163` (deel L and M: the shared `test.each` gets one expected value
    per row; the first of the two parts splits it); `test/rails/gebouwd-zonder-nummer.test.ts:393-399` (deel M and N:
    the rows of `VERVALLEN` get one expected form each; the first of the two parts splits it);
    `test/scripts/pr-merge-samenvoegen.test.ts:488-505` (deel N). Must hold:
    `test/rails/opleveren-leerpunt-melding.test.ts`, `test/rails/koppeling-agentlaag.test.ts:96-105`.
  - deel O: `test/rails/review-checklists.test.ts` (:37-46, :66-75), `test/rails/check-docs-recept-rolhek.test.ts`
    (:48-59), `test/docs/cloud-pr-route.test.ts` (:58-64). Must hold: `test/hooks/rolhek-lezen.test.ts:1444-1454`,
    `test/hooks/werkstraat-migratie-cloudroute.test.ts:36`, `test/docs/typecheck-recovery.test.ts`. Reference fixes:
    `CLAUDE.md`, `.claude/skills/opleveren/SKILL.md` (withdrawn) and their verbatim files (main-session Edit for the skill).
  - deel P: `test/docs/mail-outbox-runbook.test.ts` (:50-114), `test/rails/leerpunt-sjabloon.test.ts` (:282-291,
    :297-298), `test/rails/opleveren-skill.test.ts` (:171-191). Must hold: `test/docs/rollen-runbook.test.ts`,
    `test/rails/gedragsbaseline.test.ts:77-86`, `test/rails/privacyregister.test.ts`,
    `test/rails/new-resource.test.ts:177-185`, `test/rails/docs-codeblok-rolhek.test.ts`.
  - deel Q: none.
  - deel R: `test/rails/meting-stuurt-leespad.test.ts` (:337-376). Must hold: `test/rails/check-roadmap.test.ts:399-454`,
    `test/scripts/feiten.test.ts:134-141`.
  - deel S: none. Must hold: `test/rails/check-roadmap.test.ts` (the herijking rules read the archive).
  - deel T: `test/scripts/template-changelog-unreleased.test.ts` (:34-44). Must hold:
    `test/scripts/template-version.test.ts`, `test/scripts/app-init-template.test.ts`.
  - deel U: `test/docs/rulebook-english.test.ts` (:217-222) with
    `test/scripts/fixtures/english-conversion/rulebook/deel-f/fixture.json` (`goudenPadHeading`),
    `test/rails/koppeling-agentlaag.test.ts` (:108-170), `test/rails/web-role-guide.test.ts` (:6-10),
    `test/docs/nieuwe-app-script-docs.test.ts` (:99-108). Must hold: `test/rails/check-schillen.test.ts`,
    `test/rails/krimp-op-normen.test.ts:176-178`, `test/rails/new-resource.test.ts:277-284`. Reference fixes:
    `.claude/skills/nieuw-route/SKILL.md` (main-session Edit).
  - deel V: `test/docs/cloud-pr-route.test.ts` (:30-56), `test/docs/cloud-toolchain-zelfherstel.test.ts` (:26-44),
    `test/docs/cloud-zelfinstallatie.test.ts` (:27-61), `test/docs/rolhek-dicht-docs.test.ts` (:55-60). Must hold:
    `test/scripts/bewaking.test.ts:274-276`, `test/rails/kooi-gate-fast.test.ts:59`, and the tests that pin the Dutch
    headings kept by D14: `test/scripts/pnpm-installeer.test.ts:199-217`, `test/scripts/cloud-zelfinstallatie.test.ts:266`
    and the network-form tests of the role gate in `test/hooks/`. Reference fixes: `CLAUDE.md` and
    `AGENTS.md` keep "Grens van de sandbox" (D14).
  - deel W: `test/docs/nieuwe-app-script-docs.test.ts` (:30-98, :109-132), `test/docs/workflow-push-docs.test.ts`
    (:11-19), `test/docs/setup-platforms.test.ts`, `test/docs/start-nieuwe-app.test.ts` (:15-16),
    `test/scripts/app-start-docs.test.ts` (:6-11), `test/scripts/github-ruleset.test.ts` (:103-115),
    `test/docs/cloud-zelfinstallatie.test.ts` (:63-69), `test/scripts/app-init-template.test.ts` (:34-127; unchanged,
    app:init reads both forms). For the origin-line exception (Out of scope): `test/scripts/app-init.test.ts` (:112-113),
    `test/scripts/template-repo-app-init.test.ts` (:78-79), `test/scripts/expand-kit.test.ts` (:393-395, golden
    `appInit` in `test/scripts/fixtures/english-conversion/expand/deel-j/golden.json`). Must hold:
    `test/rails/leerpunt-bijwerken-docs.test.ts:152-168`.
- Files edited by several parts: `docs/english-conversion.md` (each part's line), `docs/glossary.md` (proposed rows),
  `test/docs/cloud-pr-route.test.ts` (O and V, separate blocks), `test/docs/nieuwe-app-script-docs.test.ts` (U and W,
  separate blocks), `test/docs/cloud-zelfinstallatie.test.ts` (V and W, separate blocks),
  `test/rails/leerpunt-sjabloon.test.ts` (J and P, separate blocks), `test/rails/gebouwd-zonder-nummer.test.ts` (B, M,
  N), `test/docs/vervallen-documenten-weg.test.ts` (withdrawn) (B, L, M), and the rulebook and docs lines that quote a heading
  another part renames (D14).
- This spec's PR: `docs/english-conversion.md` (phase 4 and phase 6 lines, the exception list of criterion D2),
  `docs/glossary.md` (D9), `docs/template/adr/0116-english-as-repository-language.md` (a revision line for D2 and D3).
- Not touched: `.claude/settings.json`, `.claude/gates.json`, `.claude/hooks/**`, `rails/**`, `.github/**`,
  `package.json`, `.kit/rename-map.json`, `docs/framework.md` apart from a reference fix of D14.
- `check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts`, permission tests: n/a — no database or
  route.

## Out of scope

- The R-id rename (its own PR, before every part), the rulebook (phase 3), comments (phase 5), the templates and every
  string in code, including the messages that cite a Dutch heading (phase 6), file names (phase 8), the UI language
  set and UI texts. One exception, owner decision 2026-12-06 (deel W): `app:init` writes the English origin line
  `Built on [<repo>](https://github.com/<repo>).` into an app's `README.md` (`scripts/kit/app-init.mjs`), because
  `check:new-resource` runs the verbatim guard of `README.md` in an app copy after `app:init`, where a Dutch origin
  line has no place in that list; english-conversion-expand/AC-27 names the same exception.
- Translating the Dutch body of `docs/reviews/` and `docs/roadmap-archief.md`, or the rows of
  `docs/normen-vervallen.md` (D3, D17).
- A machine translation without review, and a back-translation (G3 is for the rulebook only).
- Making `check:language` strict (phase 9).

## Test plan

- This spec lands in its own PR before deel A (spec review, owner merge); it adds the plan lines (D21), moves the
  glossary rows (D9) and adds the ADR 0116 revision line.
- Deel A and B: the tester's red tests first, then the change; `pnpm test:unit`, `pnpm ratchet`, `pnpm lint` green.
- Each translation part, in the PR body: the invariance output (D12); the `pnpm check:language` totals before and after
  (D19); the green `pnpm ratchet` (`ac-toets`, `spec-koppen`, `doc-refs`, `glossary`, budgets, shrink); for a spec part
  the count of headings and `Test:` paths added by D10; for an ADR part the list of revision lines added; the list of
  changed tests with the reason per file (D15); the headings kept Dutch by D14.
- The reviewer reads the Dutch base and the English head side by side, checks D9, D13, D14 and the Edge cases rows,
  checks each `n/a — <reason>` of D10 against the spec, and checks that each changed assertion keeps its matcher or
  pins a numbered point with its key words, and that each absence assertion has an English equivalent (A3, D15).
- Each PR after the first: fixdiff review after bringing in `origin/main`; each part ticks its line in
  `docs/english-conversion.md` (D21).

## Open questions

- **OV-1 ✅ decided** — The changelog check: B1/B2-aware (owner, 2026-12-06, D1).
- **OV-2 ✅ decided** — The scope: every unowned doc in phase 4, the three remaining templates in phase 6 (owner,
  2026-12-06, D2).
- **OV-3 ✅ decided** — `docs/normen-vervallen.md`: rows verbatim, a fixed exception (owner, 2026-12-06, D3).
- **OV-4 ✅ decided** — Older specs come to the current form in the translating part, no check change (owner,
  2026-12-06, D4).
