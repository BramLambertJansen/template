---
status: proposed
namespace: english-conversion-tools
---

# English conversion, phase 1: tools

## Goal

Build the checks that phase 2 to 9 of the English conversion (ADR 0116, plan `docs/english-conversion.md`) lean on, so
that every later translation PR is proven by machine (P3) and the language rule gets a measured baseline; no text is
translated in this phase.

Language rule before phase 9 (owner, 2026-12-03): the language rule is not strict to 0 until phase 9. `check:language`
runs in shadow (ADR 0106), and its `hard` decision makes it the per-directory, only-down ratchet. ADR 0116 is clarified
to say so in the same PR as this spec (the deel A PR); the main session writes that revision.

Changed by spec schaduwmodus-weg (2026-12-20): shadow mode is gone. `check-language` no longer runs in `pnpm ratchet`; it
stays only as the manual command `pnpm check:language` until ticket 25 removes it. The shadow parts below are history.

The spec is split into six parts. Each part is one PR, owner-merged. The deel A PR carries this spec: the spec lands in
an earlier commit of that PR than the deel A build (R-WORK-07: spec and build in one PR). The main session sets the
status in that PR, and the owner's merge of it is the decision (R-WORK-08). Deel B to F each build ACs of this spec in
their own PR; they add no new AC unless it gets a new id here. Each part's PR removes the `(nieuw)` marker from the
Test of its own ACs when it adds the test file (`scripts/kit/ac-toets.mjs`). Every AC has exactly one Test path, in
the test file of the part that builds it.

| Part | Tool | Acceptance ids (plan) | Depends on |
|---|---|---|---|
| deel A | rename map and R-id alias generator | C1 | — |
| deel B | shared lexer, `check:language` detector, parser keyword list, corpus, shadow runner | D1, D3, risk map item 1, T | — |
| deel C | invariance CLI | A2, A4, A5, B1, B2, T | deel B (lexer) |
| deel D | `.git-blame-ignore-revs` convention and check | T | — |
| deel E | glossary check | B4, T | deel A |
| deel F | parser keyword scan | risk map item 1, T | deel B (`.kit/parser-keywords.json`, lexer) |

Building may overlap where the table allows it; merging is serial in the order A, B, C, D, E, F. Files that several
parts edit: `scripts/kit/ratchet.mjs` (maps `strikt` and `schaduw`; A, B, D, E, F), the `describe.each` list in
`test/scripts/ratchet-modules-loose.test.ts` (A, B, D, E, F), `package.json` (B, C), `.kit/parser-keywords.json` (B, F)
and `docs/english-conversion.md` (every part). After each merge the next open PR brings in `origin/main` with a merge
commit, never a rebase (R-WORK-12), and gets a fixdiff review of the merge result (R-WORK-11) before its own merge.

Parts in short:

- Deel A: `.kit/rename-map.json` with its strict channel `rename-map` and `aliasLines` (AC-1, AC-2, AC-23).
- Deel B: `scripts/kit/lexer.mjs`, the detector, the shadow runner `check-language`, the CLI `check:language`, and
  `.kit/parser-keywords.json`, created from the current hand list in risk map item 1 of `docs/english-conversion.md`;
  the detector reads its parsed keywords from that file from the start of the shadow (AC-3 to AC-8, AC-19, AC-20,
  AC-24, AC-25; the shadow adjustment of 2026-12-16 adds AC-39). Hard form after the shadow (owner, 2026-12-03): a merge-base comparison per directory like
  `scripts/kit/onderdrukkingen.mjs`, without a baseline file; `.kit/baseline.json` compares sets of keys
  (`scripts/kit/ratchet.mjs:73`), so counts would need encoded keys.
- Deel C: the range CLI `check:invariance` with A2, A4, A5, B1, B2 (AC-9 to AC-14, AC-21, AC-22, AC-29 to AC-34, AC-36).
- Deel D: `.git-blame-ignore-revs` and its strict channel (AC-15, AC-26, AC-38).
- Deel E: the glossary strict channel (AC-16, AC-17, AC-27).
- Deel F: the strict channel `parser-keywords`, which scans the parsers and checks that `.kit/parser-keywords.json`
  matches them (AC-18, AC-28). It does not change how the detector reads the file. Deel F may merge before the shadow
  decision; the PR of that decision lists the keywords deel F added during the shadow (owner, 2026-12-03).

Route and classification (R-WORK-02; the main session names it in each PR, the reviewer checks it):

- Every part is full route and risk work (R-WORK-04): each adds a strict channel or a shadow row to `pnpm ratchet`,
  which is the guarding itself, and its modules sit on gate paths. A separate tester writes the red tests before anyone
  builds the module.
- Deel B and deel C are critical work (R-WORK-05): they add scripts to `package.json` (`besluit-pr`, `altijdVragen`).
  The owner reviews and approves those PRs in substance (R-ROLE-05). Deel A, D, E and F touch only `eigenaar` paths and
  are owner-merged (R-REPO-01).

Rules for every part:

- A test file names only the AC ids of its own part, so an AC never counts as built before its part (`scripts/kit/ac-toets.mjs`).
- Who writes what (R-WORK-10, R-ROLE-01, R-ROLE-02): the tester writes `test/scripts/**`, including every fixture under
  `test/scripts/fixtures/english-conversion/`. The main session writes the modules (`scripts/kit/*.mjs`), the `.kit/`
  files, `package.json`, `.git-blame-ignore-revs` and the docs, because those paths have write `voorReview` or
  `altijdVragen` and the role gate refuses the developer there. No developer subagent is used for this spec.
- Red first (T): the tester commits the tests with deliberately wrong input before the module, against a stub with the
  final signatures (`.claude/agents/tester.md` point 4); they fail on an assertion, not on an import error.
- Dutch test data lives only in fixture files under `test/scripts/fixtures/english-conversion/`, never inline in a
  `*.test.ts`; test names and assertion messages are English.
- No new dependency (R-SEC-06). A4, A5 and deel F use `typescript`, already a devDependency; Markdown parts reuse
  `CODESPAN`, `HEK` and `sluitHek` (`scripts/kit/markdown.mjs:4-11`) and `zichtbareRegels` (`scripts/kit/normen.mjs:31`).
- One shared span lexer `scripts/kit/lexer.mjs` (deel B builds it; deel C and F import it) emits comments, strings,
  template parts, regexes and JSX text with their text and line. `rails/hooks/lib/testteller.mjs` stays untouched; a
  test pins that both agree on the test count of the A2 fixtures, so they cannot drift.
- New files get English names (ADR 0116 decision 2). Prose and output are English; parsed Dutch keywords stay Dutch.
- Registration (owner, 2026-12-03): no row in `scripts/kit/gates.mjs`. Checks that judge repo state run inside the
  existing `ratchet` gate (`scripts/kit/ratchet.mjs:34-61`, maps `schaduw`, `strikt`, `meldingen`); range checks and the
  read-only per-directory table of `check:language` are `pnpm` scripts.
- Ratchet modules and CLIs are separate files. Each ratchet module, run on its own, exits 1 and names `pnpm ratchet`
  and itself, and is added to the `describe.each` list in `test/scripts/ratchet-modules-loose.test.ts`:
  `rename-map` (A), `check-language` (B), `blame-ignore-revs` (D), `glossary` (E), `parser-keywords` (F). The `pnpm`
  scripts call separate entry files: `check:language` runs `node scripts/kit/check-language-cli.mjs` (imports
  `check-language.mjs`); `check:invariance` runs `node scripts/kit/invariance.mjs`, which is a range CLI and not a
  ratchet module, so it is not in that list. `scripts/kit/lexer.mjs` is a library and not in the list either.

Path facts (`node scripts/kit/feiten.mjs pad <pad>`, as found by the scout on `1a38f66`):

| Path | Write | Decision |
|---|---|---|
| `scripts/kit/*.mjs` (new), `scripts/kit/ratchet.mjs` | `voorReview` | `eigenaar` |
| `package.json` | `altijdVragen` | `besluit-pr` |
| `.kit/schaduw.json`, `.kit/rename-map.json`, `.kit/parser-keywords.json`, `.kit/parser-dutch-words.json`, `.kit/language-words.json` | `voorReview` | `eigenaar` |
| `test/scripts/**` | `gate` | `eigenaar` |
| `.git-blame-ignore-revs` | `vrij` | `eigenaar` |
| `docs/glossary.md` | `vrij` | `agent` |
| `scripts/kit/gates.mjs` | `voorReview` | `besluit-pr` (not touched by this spec) |

Whoever writes a new path runs `feiten.mjs pad` for it first; a different result goes to the owner.

## Roles and who sees what

n/a — developer tooling; no app role, no data visible to users. Agents and the owner run the commands locally; the
reviewer gets read-only `pnpm check:language` and `pnpm check:invariance <base>..<head>` with `--require-trailer` and
`--one-kind` (the role gate must allow them as reading forms, test in deel B and C; `rails/hooks/lib/rolhek.mjs`,
`REVIEWER_READS`).

## Data changes (with grants)

n/a — no database, no migration. New repository files only:

- `.kit/rename-map.json` (deel A; location owner, 2026-12-03: `voorReview`, owner-decided, readable without install):
  `{ "version": 1, "entries": [ { "kind", "old", "new", "scope"?, "state" } ] }`.
  `kind` is a closed set: `file`, `identifier`, `pnpm-script`, `cli-flag`, `subcommand`, `config-key`, `config-value`,
  `label`, `check`, `job`, `workflow`, `skill`, `agent`, `hook`, `rid-prefix`, `token`. `state` is `planned`, `both` or
  `new-only` (C2). Names collide (`duplicate old`) or chain (`cycle`) only within one namespace: the same `kind` and,
  for `identifier`, the same `scope`; the same `old` in two kinds or two scopes is two names. Phase 1 fills only the `rid-prefix` entries WERK→WORK, PRINC→PRIN, LAAG→LAYER, ROL→ROLE, UIT→EXC,
  OPSL→STOR, FASE→PHASE, state `planned`; the R-id rename PR sets them to `both` (`docs/english-conversion.md`); later phases add their own entries. The R-id alias table stays
  `docs/normen-vervallen.md`, generated from the `rid-prefix` entries.
- `.kit/schaduw.json` (deel B): one row in the ADR 0106 shape: `naam: "check-language"`, `soort: "check"`,
  `spec: "docs/template/specs/english-conversion-tools.md"`, `rids: ["R-CODE-10"]`, `start`, `eind` = `start` + 14 days
  (`scripts/kit/schaduw.mjs:25`), `aangepast: 0`, and `drempel` (owner, 2026-12-03): `hard` at most 1 false increase in
  10 runs and at least 1 true one; `aanpassen` when false hits come from identifiers or test names; `verwijderen` when
  there is no true hit.

  Adjusted once (owner, 2026-12-16, ADR 0106 point 6). A replay over the 183 PRs merged in the first term found too many
  false increases for `hard` and true ones too, so the decision was `aanpassen`. Most false hits came from text that is
  Dutch on purpose (UI copy, fixtures that test Dutch parsing, Dutch CLI synonyms and file names) and from short English
  words read as Dutch (`open`). The counting rules of AC-39 narrow the scope. The row becomes `aangepast: 1`,
  `start: "2026-12-17"`, `eind: "2026-12-31"`, and a new `drempel`: `hard` at most 1 false increase in 10 runs since the
  adjustment and at least 1 true one; `aanpassen` no longer possible (already adjusted once); `verwijderen` when there is
  no true hit since the adjustment. On the same replay the narrowed count gives about 0.4 false increases per 10 runs
  (before: about 1.2).
- `.kit/parser-keywords.json` (deel B creates it, deel F checks it): the committed list of Dutch literals that a parser
  reads, one entry per literal with its file and a source class (`document`, `github`, `report`, `config`, `cli`).
  Deel B fills it from the hand list in risk map item 1 of `docs/english-conversion.md`; deel F's scan regenerates it
  and adds the literals the scan finds (AC-18).
- `.kit/parser-dutch-words.json` (deel F, owner, 2026-12-03): `{ version: 1, words: string[] }`, the frozen Dutch words
  that make a single-word parser literal Dutch (`deels`, `gebouwd`, `GEWIJZIGD`), seeded from an independent audit of
  every parser. Every audit word is in this list or the glossary, or on the named exception list in
  `test/scripts/parser-keywords-forms.test.ts`: words that are also English or common in code (`open`, `trend`, `en`,
  `of`, `in`), left out here; such a
  keyword is listed by hand in `.kit/parser-keywords.json`, where the stale check still guards it.
- `.kit/language-words.json` (deel B, owner, 2026-12-03): the detector's word lists, `{ version: 1, dutch: string[],
  english: string[] }` (function words only in that language). The detector source holds no Dutch word, so extending a
  list is never a `check:language` hit; the file is on the closed exception list.
- `.git-blame-ignore-revs` (deel D): empty apart from a header comment. In the template a missing file is red
  (`.git-blame-ignore-revs: missing`), because a `blame.ignoreRevsFile` setting fails without it; a line that is not
  hex is red as `not a full lowercase SHA`.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service; all tools read the local git repository only.

## Copy the shape of

- `scripts/kit/onderdrukkingen.mjs` — comparison against the merge-base without a baseline file, renames carried via
  `leesHernoemingen` (line 161); the shape of the deel B ratchet after the shadow decision.
- `scripts/kit/ac-toets.mjs` — a strict channel limited to added lines against the merge-base; the shape of deel E.
- `scripts/kit/normen.mjs` — `leesLijst` and `doelProbleem` (line 152) for the `old → new` alias lines of deel A.
- `test/rails/repo-kit.ts` (renamed from the shadow kit by spec schaduwmodus-weg) — temporary git repos with a merge-base for the range tests of deel B, C and D.
- `test/support/absence.ts` — recognises/allows pairs per pattern (lesson #402) for the corpus of deel B.
- `test/scripts/ratchet-modules-loose.test.ts` — the run-on-its-own contract of every new ratchet module.

## Reuse and UX

- Existing components: n/a — no UI. Reused modules: `scripts/kit/markdown.mjs`, `scripts/kit/normen.mjs`,
  `scripts/kit/ratchet.mjs`, `scripts/kit/schaduw.mjs`, `scripts/kit/onderdrukkingen.mjs`, `typescript`.
- States per screen: n/a — no screen. CLI exit codes: 0 green, 1 differences found, 2 usage error.
- All visible text verbatim (English, R-CODE-10):
  - `check:language` (CLI, full count): `<dir>: <base> -> <head> (Dutch units)` per directory that rose;
    `check:language: no base, run against origin/main` when no merge-base exists.
  - shadow runner `check-language`: `<dir>: +<n> (Dutch units in changed files)`; without a merge-base
    `check-language: no merge-base`.
  - `check:invariance`: `<sha> <file> <check>: <difference>`; `<sha>: missing Invariance trailer`; `<sha>: unknown
    invariance kind "<kind>"`; `<sha>: one invariance kind per commit`; `<sha> <file> <kind>: no check for this file
    type`; `<sha> <file> paths: not a pure mapped rename`; `<sha> <file> paths: <difference>`; `one invariance kind per PR: <kind>, <kind>`;
    `<sha>: merge commit changes files beyond its parents`; `check:invariance: unknown option <option>`;
    `check:invariance: cannot read the parent of <sha>`; `<sha> <file> A2: renamed out of test discovery (<old>)`;
    `<sha> <file> A2 note: <metric>: <old> -> <new>` for a grown metric (a note, never red; AC-34);
    `check:invariance: cannot read the merge <sha>` (AC-31).
  - glossary: `<file>:<line>: "<term>" is not the frozen translation of "<dutch>"; use "<english>"`.
  - rename map: `rename map: <reason> (<kind> <old>)` for an entry; `rename map: .kit/rename-map.json <reason>` for the
    file itself (`missing`, `not valid JSON`, `not version 1`, `entry is not an object`, `entry without kind, old, new or
    state`, `entry with an empty name`, `scope is not a string`); `aliasLines` throws the file-level message.
  - blame-ignore: `.git-blame-ignore-revs:<line>: <reason>`.
  - parser scan: `<file>: Dutch parser literal "<literal>" is not in .kit/parser-keywords.json`, and `… listed but no
    longer in <file>`.
  - each ratchet module run on its own: `<name>: run through pnpm ratchet`.
- Focus order and keyboard: n/a — no UI.

## Acceptance criteria

Deel A — rename map (C1) and R-id aliases

- **english-conversion-tools/AC-1** — Given a rename map with an unknown kind, an unknown state, a duplicate `old`, an
  entry with `old` equal to `new`, a cycle, or an `identifier` entry without `scope`, when the `rename-map` strict channel
  runs, then each case is red with its own message, and the committed map is green. Test:
  `test/scripts/rename-map.test.ts`
- **english-conversion-tools/AC-2** — Given the `rid-prefix` entries, when `aliasLines(ids)` runs on a list of defined
  R-ids, then it returns exactly one `- R-<OLD>-<n> → R-<NEW>-<n>` line per id with a renamed prefix and none for an id
  whose prefix is not in the map (for example `R-CODE-10`). Test: `test/scripts/rename-map.test.ts`
- **english-conversion-tools/AC-23** — Given a repository that is not the template (the `inTemplate` test of
  `scripts/kit/schaduw.mjs`) and has no `.kit/rename-map.json`, when the `rename-map` strict channel runs, then it
  returns no hit and throws no error. Test: `test/scripts/rename-map.test.ts`

Deel B — `check:language` (D1, D3) and the parser keyword list

- **english-conversion-tools/AC-3** — Given the corpus `test/scripts/fixtures/english-conversion/language/`, when the
  detector classifies each text unit, then every unit in `dutch/` is Dutch, every unit in `english/` is not, and each
  line in `mixed/` is found once with its own line number. Test: `test/scripts/language-detector.test.ts`
- **english-conversion-tools/AC-4** — Given a concept in both language variants from the pair fixture
  `test/scripts/fixtures/english-conversion/language/pairs.json` (lesson #402: a compound, a conjugation, capitals,
  Dutch with and without diacritics), when the detector runs, then the Dutch variant is found and the English variant
  passes, for every pair. Test: `test/scripts/language-detector.test.ts`
- **english-conversion-tools/AC-5** — Given an English sentence with Dutch only inside a code span, a path, an
  identifier, an R-id, a URL or a parsed keyword at its anchored position (such as `Toets:` at the start of an AC), when
  the detector runs, then the unit is not Dutch; and given a Dutch sentence placed around the same keyword, it is Dutch.
  Test: `test/scripts/language-detector.test.ts`
- **english-conversion-tools/AC-19** — Given a `.kit/parser-keywords.json` fixture, when the detector masks parsed
  keywords, then it reads them from that file and holds no keyword list of its own: a keyword added to the fixture is
  masked and a keyword removed from it is no longer masked; and the `.kit/parser-keywords.json` that deel B commits equals the frozen fixture copy of the hand list in risk map
  item 1 (`test/scripts/fixtures/english-conversion/parser-keywords-hand-list.json`); later parts may add and remove
  entries. Test:
  `test/scripts/language-detector.test.ts`
- **english-conversion-tools/AC-20** — Given the frozen hand-labelled sample of 200 real units from `src/`, `scripts/`,
  `docs/` and `.github/` (`test/scripts/fixtures/english-conversion/language/labelled-sample.json`), when the detector
  classifies every unit, then precision is at least 0.98 and recall at least 0.95, and the test prints both values.
  Test: `test/scripts/language-detector.test.ts`
- **english-conversion-tools/AC-6** — Given a Markdown paragraph, a comment block, a string literal, a test name and a
  file name segment, each Dutch, when the unit extractor runs, then each one is reported with its kind (`prose`,
  `comment`, `string`, `testName`, `path`). Test: `test/scripts/check-language.test.ts`
- **english-conversion-tools/AC-7** — Given, for each entry of the closed exception list, a Dutch file inside the entry
  and the same file just outside it, when `perDirectory` counts, then only the file outside is counted; a Dutch test name
  inline in a `test/scripts/*.test.ts` is counted; and the list equals the frozen array named in "Edge cases", entry by
  entry, with no entry read from configuration. Test: `test/scripts/check-language.test.ts`
- **english-conversion-tools/AC-39** — Scope: `check:language`, both forms (ADR 0132), until phase 9. The strict form
  of phase 9 (D2, `docs/english-conversion.md`, "Phase 9 — contract") counts every unit kind again outside the closed
  exception list, so a short Dutch string or a Dutch string in a test file is red there. Given the counting rules of the
  shadow adjustment (owner, 2026-12-16), when
  `perDirectory` or the check itself counts Dutch units, then a `path` unit, a `string` unit in a test file
  (`*.test.<ext>` or `*.spec.<ext>`, `<ext>` one of `ts tsx mts cts js jsx mjs cjs`; a `.tmpl` file by its name before
  `.tmpl`, as the extractor reads it) and a `string` unit whose `text`, as
  the extractor reports it, has at most two whitespace-separated words are not counted, even when the detector reads them as Dutch; a `testName` or `comment` unit
  in a test file and a `string` unit of three or more words elsewhere still count; and the unit extractor still reports every unit with
  its kind (AC-6). Test: `test/scripts/check-language.test.ts`
- **english-conversion-tools/AC-8** — Withdrawn by ADR 0132 (`check:language` became a gate). Was: Given a merge-base and a head that adds one Dutch line in `src/web`, when the
  shadow runner `check-language` runs, then it returns `{ treffers: ['src/web: +1 (Dutch units in changed files)'] }`; a
  renamed file carries its count, a drop gives no hit, and without a merge-base it returns a hit, never
  `{ overgeslagen }` and never an exception. Test: `test/scripts/check-language.test.ts`
- **english-conversion-tools/AC-24** — Withdrawn by ADR 0132 (`check:language` became a gate). Was: Given a range in which 3 of the tracked files change, when the shadow runner
  `check-language` runs with an injected blob reader, then it reads exactly the changed paths of
  `git diff -M --name-status <base>...HEAD` (on both sides, the old name at the base for a rename) and no other file;
  `check-language-cli.mjs` still counts every tracked file. Test: `test/scripts/check-language.test.ts`
- **english-conversion-tools/AC-25** — Withdrawn by ADR 0132 (`check:language` became a gate). Was: Given a repository that is not the template (the `inTemplate` test of
  `scripts/kit/schaduw.mjs`) and a head that adds Dutch lines, when the shadow runner `check-language` runs, then it
  returns no hit and throws no error. Test: `test/scripts/check-language.test.ts`

Deel C — invariance CLI (A2, A4, A5, B1, B2)

- **english-conversion-tools/AC-9** — Given a test file pair where an `it` is removed, an `it` becomes `it.skip`, a
  `test.todo` is added, a `describe` is flattened or an `expect` is removed, when A2 runs, then each is red, and `expect`
  inside a comment or string is not counted. Test: `test/scripts/invariance-test-inventory.test.ts`
- **english-conversion-tools/AC-10** — Given a commit that translates a comment and also changes a token, a string
  literal, JSX text, a regex containing `//`, or removes a directive comment (`@ts-expect-error`, `eslint-disable`,
  `prettier-ignore`), when A4 runs, then each is red, and a pure comment translation is green. Test:
  `test/scripts/invariance-tokens.test.ts`
- **english-conversion-tools/AC-11** — Given two TypeScript files of a `rename` commit, when A5 compares them, then a
  rename of names, read from the diff without the rename map
  ([english-conversion-identifiers](english-conversion-identifiers.md), rule 1), is green, and a name left unchanged in
  scope or a rename combined with any other token change (for example a changed number literal) is red. Test:
  `test/scripts/invariance-rename.test.ts`
- **english-conversion-tools/AC-12** — Given a translated Markdown file, when B1 runs, then a changed number
  (`90 %` becomes `80 %`), a dropped R-id, a translated code span, an altered URL, a renumbered AC id or ADR number, or a
  changed path is red with the bucket and its multiset difference; and a faithful translation with reordered words,
  `0,98` becoming `0.98`, `1.000` becoming `1,000`, a spelled-out number and a changed link anchor (`#…`) are green.
  Test: `test/scripts/invariance-docs.test.ts`
- **english-conversion-tools/AC-13** — Given a translated Markdown file, when B2 runs, then two merged list items, a
  changed heading level, a dropped table row or a ticked checkbox is red. Test: `test/scripts/invariance-docs.test.ts`
- **english-conversion-tools/AC-14** — Given a temporary repo with commits carrying `Invariance: comments`, an unknown
  kind, or no trailer, when `node scripts/kit/invariance.mjs <base>..<head> --require-trailer` runs, then it exits 0, 2
  and 1 respectively, and A2 runs on every commit that touches a test file whatever the trailer says. Test:
  `test/scripts/invariance-cli.test.ts`
- **english-conversion-tools/AC-21** — Given a temporary repo, when the CLI runs on one commit at a time, then an
  `Invariance: comments` commit that also changes a token exits 1 naming A4; an `Invariance: docs` commit that drops an
  R-id exits 1 naming B1; an `Invariance: rename` commit that also changes a number literal exits 1 naming A5; and a
  trailer naming two kinds (`Invariance: comments, rename: …`) exits 2 with `one invariance kind per commit`. Test:
  `test/scripts/invariance-cli.test.ts`
- **english-conversion-tools/AC-22** — Given an `Invariance: comments` commit that changes a file type without a
  comment check (a `.json` or `.txt` file; `.sql`, `#`, `.css` and `.html` files have one since spec
  english-conversion-comments, Check rules 1, 2 and 7), and an `Invariance: docs` commit that changes a `.ts` file, when
  the CLI runs, then each exits 1 with `<sha> <file> <kind>: no check for this file type`, never 0. Test:
  `test/scripts/invariance-cli.test.ts`
- **english-conversion-tools/AC-29** — Given a temporary repo with a rename map, when the CLI runs on one commit at a
  time, then an `Invariance: paths` commit with a rename that is not a `file` entry of the map at the merge-base exits 1
  with `<sha> <file> paths: not a pure mapped rename`, and one with a difference that is no permitted replacement exits 1
  with `<sha> <file> paths: <difference>` (english-conversion-names, rule 6); an `Invariance: paths` commit that is a
  pure rename of a mapped `.yml` file, or whose only differences are mapped replacements, exits 0; an `Invariance: test-names` commit that changes a token outside the first
  argument of `describe`/`it`/`test` exits 1 naming A4; and an `Invariance: test-names` commit that only translates test
  names exits 0. Test: `test/scripts/invariance-cli.test.ts`
- **english-conversion-tools/AC-30** — Given a temporary repo with a commit range, when the CLI runs with `--one-kind`,
  then a range whose trailers name two different kinds exits 1 with `one invariance kind per PR: <kind>, <kind>`, a range
  with one kind (plus commits with `Invariance: none`) exits 0, and without `--one-kind` the same mixed range exits 0
  (owner, 2026-12-03). Test: `test/scripts/invariance-cli.test.ts`
- **english-conversion-tools/AC-31** — Given a temporary repo whose branch brings in its base with a merge commit, when
  the CLI runs on `<base>..<head>`, then it follows only the first-parent line, so no commit of the base is checked; a
  merge commit needs no trailer, also with `--require-trailer`; a merge that only combines its parents exits 0, also when
  both sides changed one file in different hunks, and also when they changed nearby lines that git merges without a
  conflict, although `git diff-tree --cc` prints a combined hunk for them (lesson #1183); a merge is
  green exactly when git merges its two parents without conflict and the merge commit's tree equals the tree
  `git merge-tree --write-tree <p1> <p2>` gives; every other merge exits 1 with
  `<sha>: merge commit changes files beyond its parents`, also a conflict resolved by taking one side of a file whole
  (`git checkout --ours`), whose `git diff-tree --cc` patch is empty (owner, 2026-12-03; stricter on 2026-12-08). A merge
  with more than two parents, or a git that cannot run `merge-tree --write-tree` (before 2.38), exits 2 with
  `check:invariance: cannot read the merge <sha>`; a conflict that `merge-tree` reports (its exit 1) stays exit 1, red.
  Test: `test/scripts/invariance-cli.test.ts`
- **english-conversion-tools/AC-32** — Given a temporary repo, when the CLI runs, then a test file with a non-ASCII path
  that loses an `it` under `Invariance: none` exits 1 naming A2; an unknown option (`--require-trailers`), a second
  positional word, or a commit in the range whose parent cannot be read exits 2. Test:
  `test/scripts/invariance-cli.test.ts`
- **english-conversion-tools/AC-33** — Given a test file pair where an `it`, a `describe` or an `expect` is added, or an
  `it.skip` becomes `it`, when A2 runs, then `testInventory` reports no difference and `testInventoryGrowth` reports
  `<metric>: <old> -> <new>` for each grown metric; and when a pair both adds an `it` and removes an `expect`, then
  `testInventory` reports only `expects` and `testInventoryGrowth` only `tests`; and when an `it.skip` is deleted, then
  `testInventory` reports `skips: 1 -> 0` and `testInventoryGrowth` nothing (owner, 2026-12-06). Test:
  `test/scripts/invariance-test-inventory.test.ts`
- **english-conversion-tools/AC-34** — Given a temporary repo, when the CLI runs on one commit at a time, then a commit
  that only adds tests, describes or expects to an existing test file exits 0 and prints
  `<sha> <file> A2 note: <metric>: <old> -> <new>`; a commit that adds an `it` to one test file and removes one from
  another exits 1 naming A2 for the second file; and a test file renamed out of test discovery still exits 1 (owner,
  2026-12-06). Test: `test/scripts/invariance-cli.test.ts`
- **english-conversion-tools/AC-36** — Given a Markdown file with a paragraph that holds an odd number of backtick runs
  (`` `Start with \`pnpm new:resource <name>\` ``: a backslash does not escape inside a code span), followed by
  paragraphs, headings and a later code span, when B1 runs on a translation of the prose between them, then fenced code
  blocks are taken out first as items of their own (each fenced block one code-span item, as today; a ```` ``` ```` or
  `~~~` fence, and a fence that never closes runs to the end of the file), and in the rest an
  unmatched backtick run ends at its paragraph end (a blank line, a heading, a table row or a list item), as CommonMark
  does, so no code span crosses a paragraph and B1 reports no difference; a real changed code span in the same file is
  still red, and changed text inside a fenced block that holds a blank line is still red under B1 (lesson #1251). The A4
  comment-reference buckets reuse the B1 buckets, so the same paragraph rule holds over comment text. Test:
  `test/scripts/invariance-docs.test.ts`

Deel D — `.git-blame-ignore-revs`

- **english-conversion-tools/AC-15** — Given a blame-ignore file with a short SHA, a duplicate SHA, a SHA without a
  preceding `# #<PR> <kind>` comment, or a SHA that is not reachable from the comparison base, when the
  `blame-ignore-revs` strict channel runs, then each is red, and the committed file is green. Test:
  `test/scripts/blame-ignore-revs.test.ts`
- **english-conversion-tools/AC-26** — Given a repository that is not the template (the `inTemplate` test of
  `scripts/kit/schaduw.mjs`) with an unreachable SHA in `.git-blame-ignore-revs`, when the `blame-ignore-revs` strict
  channel runs, then it returns no hit and throws no error. Test: `test/scripts/blame-ignore-revs.test.ts`
- **english-conversion-tools/AC-38** — Given a blame-ignore file that lists a reachable, commented, full SHA of a commit
  with more than one parent (a merge commit), when the `blame-ignore-revs` strict channel runs, then that line is red
  with `merge commit: list the mechanical branch commits instead`; a single-parent commit stays green; a SHA whose
  parents cannot be read, or that is unreachable, or a run without a base gets only the existing message for that case,
  not this one (lesson #1190). The description of the channel in `scripts/kit/gates.mjs` follows in a separate decision
  PR (owner, 2026-12-08). Test: `test/scripts/blame-ignore-revs.test.ts`

Deel E — glossary check (B4)

- **english-conversion-tools/AC-16** — Given a glossary with one Dutch term mapped to two English terms, when the
  `glossary` strict channel runs, then it is red; and given a `token` entry in the rename map without a glossary row, it
  is red. Test: `test/scripts/glossary.test.ts`
- **english-conversion-tools/AC-17** — Given an added line against the merge-base that uses a rejected translation from
  the glossary's optional third column "Avoid" outside a code span, when the channel runs, then it is red with the
  frozen term; the same word in an unchanged line, in `docs/glossary.md` or in a code span is not reported. Test:
  `test/scripts/glossary.test.ts`
- **english-conversion-tools/AC-27** — Given a repository that is not the template (the `inTemplate` test of
  `scripts/kit/schaduw.mjs`) with a rejected glossary term in an added line, or without `docs/glossary.md`, when the
  `glossary` strict channel runs, then it returns no hit and throws no error. Test: `test/scripts/glossary.test.ts`

Deel F — parser keyword scan

- **english-conversion-tools/AC-18** — Given a parser file with a new Dutch parser literal in any scanned form (a
  `/^Toets:/` regex, `new RegExp('…')`, a member of an array or `Set`, a string argument of a call that does not only
  write output, `=== 'gebouwd'`, a `case` label, `'onderhoud' in x`, `x['naam']`, or an UPPER_CASE string constant), when the
  `parser-keywords` strict channel runs, then each literal is red until it is in `.kit/parser-keywords.json`, a new Dutch
  word (a word of the lists) beside a listed one is red, a listed literal that no longer occurs is red too, a listed
  literal that another scanned file holds as a whole string, template or regex in any position (`{ code: 'X' }`) is red
  until it is listed for that file too, and an invalid entry, an unknown class or a missing word list is red; and the
  committed file covers every keyword of the frozen independent audit
  (`test/scripts/fixtures/english-conversion/parser-keywords-recall.json`), where every audit word is a word of the
  lists or on a named exception list of words that are also English or common in code. Test:
  `test/scripts/parser-keywords.test.ts`
- **english-conversion-tools/AC-28** — Given a repository that is not the template (the `inTemplate` test of
  `scripts/kit/schaduw.mjs`) with a Dutch parser literal missing from `.kit/parser-keywords.json`, when the
  `parser-keywords` strict channel runs, then it returns no hit and throws no error. Test:
  `test/scripts/parser-keywords.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Closed exception list of `check:language` (D2) | Frozen array in `scripts/kit/check-language.mjs`, exactly these entries: `docs/reviews/`, `docs/glossary.md`, `test/scripts/fixtures/english-conversion/` (every fixture of this spec: corpus, pairs, labelled sample, invariance, glossary and parser fixtures), `.kit/rename-map.json`, `.kit/parser-keywords.json`, `.kit/language-words.json`, `db/migrations/` files present on the merge-base, `docs/template-changelog.d/` fragments present on the merge-base, and the Dutch set files of the UI languages, by path (`*.nl.ts`; [ui-language](ui-language.md), AC-11; until its deel D2 the directories `src/web/copy/` and `src/core/web/copy/`, added by the shadow adjustment of 2026-12-16). Test files outside the entries are not excepted; until phase 9, AC-39 narrows which of their units count. | n/a |
| Parser literal and Dutch in deel F (owner, 2026-12-03) | Scanned forms as in AC-18; a string of more than six space-separated parts is a message and skipped (regexes and `new RegExp` excepted); arguments of `console.*`, `write`, `push`, `fail`, `exit` and the message helpers `fout`, `geweigerd`, `meld`, `waarschuw` are messages. A template counts per text part around `${…}`. Property names written as identifiers are code, renamed by the rename map in phase 2. A literal is Dutch when the deel B detector says so or one of its words (camelCase split) is a glossary term or in `.kit/parser-dutch-words.json` | n/a |
| Words rule of deel F (owner, 2026-12-03) | A found literal is listed when it is listed verbatim for its file, or when every Dutch word in it (glossary term or frozen word) is a word of a literal listed for that file; so `/^Toets:\s*(\S+)/` is covered by `Toets:` and a new Dutch word beside it is red. A literal that is Dutch only by the detector must be listed verbatim | n/a |
| Shared literal in deel F (owner, 2026-12-03, after review) | The words rule lets a listed message cover a keyword's words, so a code made in one parser and read in another (`INSTELLINGEN_ONLEESBAAR`) could be listed on one side only. A listed literal that another scanned file holds as a whole string, template or regex, in any position, must be listed verbatim for that file too; `--write` adds it with the class of the listed entry | n/a |
| Directory granularity of D1 (owner, 2026-12-03) | A directory is the first two path segments (`src/web`, `scripts/kit`, `docs/template`); a file at the root counts under `.` | n/a |
| Invariance trailer (owner, 2026-12-03) | `Invariance: comments\|rename\|docs\|test-names\|paths\|none: <reason>`, one kind per commit (P2); a missing trailer is red only with `--require-trailer` | n/a |
| Invariance kind to checks | `comments` → A4; `rename` → A5; `docs` → B1 and B2; `test-names` → A4 with the text of the first argument of `describe`/`suite`/`it`/`test` treated as a comment (the `${…}` expressions of a template literal stay tokens, each within its own boundaries; a tagged `test.each` table stays tokens); `paths` → moves of a mapped `file` entry and the permitted replacements of english-conversion-names rule 6, by the entries of the map at the merge-base with `origin/main` (`scripts/kit/invariance-paths.mjs`; AC-29); `none` → no content check. A2 runs on every commit that touches a test file, whatever the kind; only a loss is red (fewer tests, describes or expects, more skips, or fewer skips without as many new cases, so a deleted skipped test stays red), growth is a note that does not change the exit code (owner, 2026-12-06; AC-33, AC-34); a test file renamed to a name outside `*.test.*`/`*.spec.*` is red as `A2: renamed out of test discovery (<old>)`. | n/a |
| What A4 and A5 compare (Codex review of #1139) | A4: every leaf token; JSX text as React renders it (a text without a line break is kept whole, whitespace included; across line breaks indentation and empty lines drop out), so re-indenting is green and a dropped space is red; every directive comment is tied to the token after it, so moving one to other code is red. A5 (since [english-conversion-identifiers](english-conversion-identifiers.md), rule 1, `scripts/kit/invariance-rename.mjs:judgeRename`): the old text with only the renamed names replaced, formatted by Prettier, is the new text; variables, types and imports keep their declaration; a property is neither swapped nor split within a file; a comment word follows only a pair of the run. | n/a |
| File types per check | A4 and A5: `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs`. A2: `*.test.*` and `*.spec.*` with those extensions. B1 and B2: `.md`. Fail closed applies only to the kinds with a content check (`comments`, `rename`, `docs`, `test-names`): a file with another extension under one of them is red (AC-22). `paths` and `none` accept every extension. | n/a |
| pgTAP and non-JS comments (owner, 2026-12-03) | pgTAP tests in `db/tests/` (phase 6) and comments in `.sh`, `.yml`, `.yaml` and `.sql` (phase 5) are out of phase 1 and fail closed under a kind with a content check until then; a later AC in this spec adds a `#`/`--` line-comment mode to the lexer and a pgTAP `plan(n)` and assertion count to A2 before phase 5 starts | n/a |
| Numbers in B1 | Only digit sequences count; spelled-out numbers count on neither side. A separator followed by exactly three digits within a digit group (`1.000`, `1,000`) is a thousands separator and is removed; any other `,` or `.` between digits is a decimal point (`0,98` equals `0.98`). Spacing around `%` and units is ignored. | n/a |
| Link anchors in B1 | The `#…` fragment of a link is excluded from the URL bucket, because translated headings change it; checking anchors is B3 (phase 9) | n/a |
| Repository is an app | Every new channel and the shadow runner return nothing (`inTemplate` guard as in `scripts/kit/schaduw.mjs:64`): template SHAs are not in an app's history, and an app need not have `docs/glossary.md` or `.kit/rename-map.json` (AC-23, AC-25 to AC-28) | n/a |
| Cost of the shadow runner in `pnpm ratchet` | Reclassifies only the files changed in `git diff -M <base>...HEAD`; an unchanged file adds the same count on both sides. The full per-directory count runs only in `pnpm check:language` (AC-24). A rename carries its count to the directory of its new name, so a rename across directories is no hit in the runner, while the CLI shows the new directory as risen and the old one as dropped (AC-8); a rename out of an exception entry counts its old side as 0, as the full count does | n/a |
| No merge-base (shallow clone) | Shadow runner and strict channels report a hit, never a skip (`schaduw.mjs` turns a skip red) | n/a |
| Cleanup in one file hides new Dutch in another of the same directory | Accepted by D1; the shadow threshold notes it | n/a |
| Dutch identifiers | Masked in texts; `check:language` judges names apart since [english-conversion-identifiers](english-conversion-identifiers.md), rule 4; file name segments are reported as kind `path` (AC-6, C3) but not counted from the shadow adjustment of 2026-12-16 until phase 9 (AC-39) | n/a |
| Squash merge by `pr:merge` (`scripts/kit/pr-merge.mjs:280`) drops per-commit trailers and SHAs (owner, 2026-12-03) | Squash stays. A mechanical conversion PR has one invariance kind; the invariance CLI checks each commit of the PR range before the merge (a run of consecutive commits of one kind counts as one change, spec `english-conversion-strings`, Check rule 4); the squash SHA is added to `.git-blame-ignore-revs` in a follow-up PR. A PR merged with a merge commit instead keeps its branch commits on main, and `git blame` follows them, not the merge commit: then the follow-up PR lists the mechanical branch commits (`docs`, `comments`), not the merge SHA or a `none` commit (#1186) | n/a |
| Blame-ignore scope (owner, 2026-12-03) | List R-id and identifier rename commits and A4 comment-only commits; not pure file renames, which `git blame -M` follows | n/a |
| Alias line `- <old id> → <new id>` while `<new id>` is not yet defined | Refused by `doelProbleem` (`scripts/kit/normen.mjs:161`), so the lines land in the R-id rename PR, generated by AC-2 | n/a |
| A rename of `R-ROL-*` would leave `ALTIJD_HARD` (`scripts/kit/schaduw.mjs:36`) blind | Out of phase 1; phase 2 makes it alias-aware before the rename PR | n/a |
| `.kit/schaduw.json` not empty | `template:release` refuses; release 0.4.0 (#1132) goes out before deel B merges (ADR 0116 decision 12) | n/a |
| Shadow end date passes without a decision PR | Every PR is red (ADR 0106); the decision PR is scheduled before `eind` | n/a |

## Also affects

- Route: full route and risk work for every part, critical work for deel B and C; see "Route and classification" under
  Goal. Separate tester per part (R-WORK-04); the main session builds the gate-path modules (R-ROLE-02).
- ADR 0116: clarified in the deel A PR on the language rule before phase 9 (see Goal); written by the main session.
- `pnpm ratchet`: new strict channels `rename-map` (deel A), `blame-ignore-revs` (deel D), `glossary` (deel E),
  `parser-keywords` (deel F); shadow runner `check-language` (deel B); each of these five modules gets a line in
  `test/scripts/ratchet-modules-loose.test.ts`.
- `package.json` (`besluit-pr`): `check:language` → `node scripts/kit/check-language-cli.mjs` (deel B) and
  `check:invariance` → `node scripts/kit/invariance.mjs` (deel C). `check-docs` compares `pnpm <script>` mentions with
  `package.json`, so docs name them only in the same PR.
- `.kit/schaduw.json`: one row (deel B); removed with shadow mode (spec schaduwmodus-weg).
- `.kit/parser-keywords.json`: created by deel B from risk map item 1; deel F regenerates it with
  `node scripts/kit/parser-keywords.mjs --write`. That adds the Dutch literals the scan finds (the file grows from 116
  to 635 entries, six of them listed by hand: `⚠ open`, `\btrend\b`, `hard`, `n\.v\.t\.`, `\ben\b|\bof\b`, whose words
  are also English, and `repo-instellingen`, whose words a listed message of the same file already covers; 63 come from
  the four words added for the shared result codes and from the shared-literal rule, such as `INSTELLINGEN_ONLEESBAAR` in both `ruleset-controle.mjs` and `nieuwe-app.mjs`; 26 come from
  counting the six-part limit per text part of a template, such as `stack uit: ` and `let op: `) and
  moves a hand-list entry listed under the wrong file to the file whose parser literal holds it. It drops the five hand-list literals that no parser holds as written (`Was:`, `Prompt:`, `Beginstand:`,
  `Criterium:`, `zonder <a>/3, met <b>/3`: comments, or labels built from parts). What counts as a parser literal and
  as Dutch: Edge cases.
- `.kit/parser-dutch-words.json` (deel F): new, 195 words: 191 from the audit plus `onleesbaar`, `methoden`, `rechten` and `onbekend`
  from the shared result codes of `ruleset-controle.mjs` (owner, 2026-12-03).
- `docs/english-conversion.md`: tick the phase 1 boxes with evidence; deel B replaces risk map item 1 by a pointer to
  `.kit/parser-keywords.json`.
- `docs/glossary.md` (deel E, owner, 2026-12-03): an optional third column "Avoid" with rejected translations; B4 is red
  on an avoid term in an added line.
- Not touched: `scripts/kit/gates.mjs`, `.github/**`, `.claude/**`, `rails/hooks/**`, `scripts/kit/pr-merge.mjs`.
- `check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts`, permission tests: n/a — no database
  or route.

## Out of scope

- Translating any text, renaming any file, identifier, script, label or R-id (phases 2 to 9).
- Bilingual parsers, alias-aware `ALTIJD_HARD` and `check-docs`, double CI names (phase 2).
- A CI job or required check for `check:invariance`, and a change to `pr:merge`
  (squash stays, owner, 2026-12-03).
- B3 (links and anchors), G1 to G3, the C3 end-state check, `check:language` strict to 0 (phase 9, D2).
- Writing the R-id alias lines into `docs/normen-vervallen.md` (R-id rename PR; phase 1 only generates them).
- Invariance for pgTAP plan and assertion counts and for comments in `.sh`, `.yml`, `.yaml` and `.sql`; until then such
  files fail closed under a kind with a content check.

## Test plan

- Per part: the tester's red tests first against stubs, then the main session's module; `pnpm test:unit`,
  `pnpm ratchet`, `pnpm lint` green.
- Deel A: this spec is an earlier commit of the same PR (R-WORK-07); `pnpm ratchet` shows AC-1, AC-2 and AC-23 built
  and no `(nieuw)` left on their Test.
- Deel B: AC-20 prints precision and recall on the labelled sample; 100 % on `dutch/` and `english/` (AC-3). The PR body
  lists the per-directory counts of `pnpm check:language` on `main` (D4 reading round starts from them) and the time
  `pnpm ratchet` takes with and without the shadow runner. The shadow starts with the detector reading
  `.kit/parser-keywords.json` (AC-19).
- Deel C: green controls on a real commit of `main` (a pure comment change) in the PR body.
- Deel D: `pnpm ratchet` on the committed empty file.
- Each PR after the first: fixdiff review after bringing in `origin/main` (R-WORK-11).

## Open questions

n/a — the owner decided OV-1 to OV-11 on 2026-12-03; each decision is recorded where it applies (Goal, Data changes,
Edge cases, Also affects, Out of scope).
