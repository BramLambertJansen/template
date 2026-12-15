---
status: proposed
namespace: english-conversion-identifiers
---

# English conversion, phase 7: identifiers

## Goal

Rename every Dutch identifier in code to English (variables, functions, parameters, classes, types, interfaces, enum
members, object properties that stay inside the repository, import and export names), so that code reads in one language
before phase 8 renames files and phase 9 removes the Dutch forms (ADR 0116, plan `docs/english-conversion.md`, "Phase 7 —
identifiers", criterion A5). A rename is behaviour-neutral only when every reference moves with it and nothing else
changes; part A first gives the `rename` kind and its tools what phase 7 needs, then one area per PR renames, each from a
reviewed list of names that a codemod applies across the whole repository.

Facts at `origin/main` 1f7803f (2026-12-15). Method: every tracked `.ts .tsx .mts .cts .js .jsx .mjs .cjs` file parsed with
`typescript`; a declared name (the name of a variable, function, class, interface, type alias, enum, parameter, binding
element, type parameter, import specifier, property assignment, property signature or declaration, method, accessor, enum
member or JSX attribute) is Dutch when one of its camelCase words is in `.kit/parser-dutch-words.json`, the glossary terms
or the `dutch` list of `.kit/language-words.json` (`dutchWord`, `scripts/kit/parser-keywords.mjs:118`), or when `isDutch`
calls its split words Dutch. This is an upper bound with false positives (`me`, `meRoute`); part A's extractor counts
exactly (rule 7), and each part counts at its own base.

- 1590 code files, 763 with a Dutch declared name: ≈ 6506 binding names, 1438 property names and 855 import specifiers;
  2685 distinct names, ≈ 48700 references. The most frequent: `naam` (308 files), `regel` (216), `tekst` (214), `pad`
  (198), `regels` (135), `uit` (123), `basis` (119), `lijst` (118), `bestanden` (109), `fout` (89), `melding` (87).
- ≈ 761 Dutch names are exported at module level, so their rename crosses files and, through the 855 import sites,
  areas: a role-gate export reaches `test/hooks`, a kit export `test/scripts` and `test/rails`, a `test/security` export
  the generated tests of every app.
- `scripts/kit/invariance.mjs:133` maps kind `rename` to A5, `renameCompare` (`scripts/kit/invariance-tokens.mjs:438-468`):
  every token equal except identifiers renamed as the `identifier` entries of `.kit/rename-map.json` whose `scope` equals
  the file; a property name never renames (`:457`); a mapped shorthand is red (`:453-456`). Comments are no tokens
  (`:2`), so a `rename` commit can change comment prose unseen; a `.md` file under `rename` is red (fail closed); a
  trailing comma Prettier adds after a longer name is red. One `identifier` entry covers one file, so a name exported to
  forty files needs forty entries.
- `.kit/rename-map.json` holds 91 entries, none of kind `identifier`; `KINDS` (`scripts/kit/rename-map.mjs:13-31`) has
  no kind for a property. Every part would append to that one file.
- `check:language` counts no identifier: "Dutch identifiers until phase 7: masked" (spec `english-conversion-tools`,
  Edge cases); its unit kinds are `prose`, `comment`, `string`, `testName` and `path` (`scripts/kit/check-language.mjs:19`).
- Names read as text: `scripts/kit/parser-keywords.mjs:160-173` matches the callee names `naarSamenvatting`, `fout`,
  `geweigerd`, `meld` and `waarschuw` as message helpers, so renaming those helpers without expanding the reader makes
  the parser-keyword scan read their messages as keywords. Phase 6 kept 1668 string units as `other-track` with owner
  `phase-7` (Dutch only through an identifier inside the string) in 19 fixtures under
  `test/scripts/fixtures/english-conversion/strings/`.
- App-facing names: an app imports `src/core/**`, registers resources in `test/security/resources.ts` (R-TEST-04) and
  gets generated code from `scripts/kit/templates/*.tmpl` and `scripts/kit/new-resource.mjs`. Dutch exports there:
  `lezen` and `schrijven` (`src/core/shared/limits.ts`), `Schil` and `naam` (`src/core/web/ui/testing.tsx`), `soort`
  (`src/core/api/auth/reset-password.ts`), and 66 in `test/security/*.ts` and `test/setup/vermogen.ts` (for example the
  `ResourceRegel` type with fields `pad`, `tabel`, `rol`, `stap`). The code templates hold no Dutch identifier; their
  sort values `nieuwste`/`oudste` belong to the API-contract track.
- Other tracks: `beheer`, `isBeheer`, `beheerDiffers` (`src/core/shared/roles.ts`) and the generated
  `src/api/db/schema.ts` follow the database names (ADR 0117); contract fields (`naam`, `rol`, `aangemaakt`, `stap` in
  `src/shared/contracts/*.ts`) are the API-contract track; the keys of the UI text modules (`src/web/copy/ui.ts`) are
  owned by spec `ui-language`.
- Blame: `.git-blame-ignore-revs` has 2 entries, both of #1186; the strict channel `blame-ignore-revs` accepts only a SHA
  on `main`, and the owner merges with merge commits, so the rename commits of a branch keep their SHAs on `main`.
- Hooks: every `.claude/hooks/*.mjs` is a stub that runs `rails/hooks/<name>.mjs` as it is on `main` of the remote
  (`.claude/hooks/laden.mjs:1-2`); the stubs and the loader hold 36 Dutch binding and 4 property names in 7 files.

Decisions (D0 as in phases 5 and 6: the owner asked for the best and most future-proof option; the owner confirms D1 to
D17 with the merge of this spec):

- D1 models: every translator spawn runs on Opus and passes `opus` explicitly (spec `english-conversion-strings`, D1);
  each PR names the model of every spawn.
- D2 part A, tools, first. Every rename part merges after part A. Part A adds (Reuse and UX, "Check rules"): map shards
  and the kind `property` (rules 1 and 2), the wider A5 (rules 3 to 6), runs across disjoint `none` commits (rule 8,
  lesson #1404), the codemod `scripts/kit/rename-identifiers.mjs` (rule 9), identifier units in `check:language` with
  recall shown by `--units` (rule 7, lesson #1430), the identifier checks of the shared part helper (rule 10) and blame
  entries from the branch (rule 11).
- D3 names are decided, not typed: translator spawns write a part's shard `.kit/rename-map.d/identifiers-<part>.json`
  (one `identifier` or `property` entry per name per file, keyed `(kind, scope, old)` as rule 2 says, `scope` the
  declaring file); the main session applies it with
  the codemod, which renames every reference in every file the TypeScript language service finds and adds the derived
  entries of the other files to the shard. A derived entry renames every token of that name in its file (rule 2), also an
  unrelated local of another part's area: it gets the same new name, or the codemod refuses (rule 9) and the part picks
  another new name or waits for the part that owns the local. No identifier is renamed by hand or by a text replacement (lesson #1423).
- D4 commits per rename PR: the shard and the part test, fixture and any reader expansion (D8) in commits with
  `Invariance: none`; every rename in commits with `Invariance: rename` that the codemod wrote, including the comment and
  Markdown changes of rules 4 and 5. The PR body pastes `pnpm check:invariance <base>..HEAD --require-trailer --one-kind`
  and its green output; the main session runs it before every push (lesson #1180). A slip is fixed forward by a
  following `rename` commit (rule 8). The trailer stands in the closing trailer block only; a body line that starts with
  `Invariance:` counts as a second trailer (lesson #1424, fixed by #1426), so commit bodies avoid that line start.
- D5 parts and fixtures: one PR per part (table below). Its fixture
  `test/scripts/fixtures/english-conversion/identifiers/<part>.json` holds `part`, `area`, `base` (the merge-base SHA),
  `files` (`git ls-files` of the area at the base, filtered to the files with a Dutch `identifier` unit or a recall hit),
  `acIds`, `kept` (D10) and `deferred` (D16), as in phase 6. A file added after the base is in no part: new code is
  written in English. Each later PR brings in `origin/main` with a merge commit, never a rebase, and gets a fixdiff
  review.
- D6 scope of a part: a part renames the names declared in its area, wherever they are referenced. Importers in other
  areas change in the same `rename` commit, through the derived entries of rule 9. A part does not rename a name declared
  in another area, even where that name is referenced in its files, except a same-named local in a file that holds a
  derived entry (D3): that local gets the same new name, or the codemod refuses; if the owning part's shard lists that
  entry too, it is the same entry (rule 2; a different new name is red). The reverse order is refused: when a part's
  entry would also rename an import binding of the same name from another area whose part has not run, the codemod
  refuses before writing (rule 9c) and the part waits for that producer part. When the producer part does not rename
  that name, the wait never ends, and what happens depends on why:
  - the producer deferred it (D16) or kept it as `other-track` (a later phase or track renames it): the consumer part
    leaves its entry for that file out of its shard and defers the file (D16) with a reason that names the producer's
    entry; the file is renamed when that name is;
  - the producer kept it as `external`, `parsed-dutch`, `dutch-on-purpose` or `quote` (no phase 7 part renames it;
    `parsed-dutch` waits for phase 9, the others for no phase): the file is not deferred, because its plan line would
    stay open through phase 7. The consumer part first writes, in a `none` commit, the import as
    `import { <old> as <English> }` and moves the references to that import in this file to `<English>`
    (`pnpm typecheck` proves the move). The `<old>` in front of `as` is a `property` token (rule 2), so the only
    `<old>` identifier tokens left are the local's, which then get its normal `identifier` entry in the `rename`
    commit; where the PR shows that the alias does not fit, the owner decides in that PR, and the local is kept with
    the class of the producer's entry instead.

  A deferral under D6 excuses only that file's own Dutch units: derived entries of other parts still apply in it (rule
  9e), so a declaration elsewhere and its importers still move together and `pnpm typecheck` stays green. An import
  binding that is a rename location of the entry's own declaration is never refused: that is the derived entry of D3.
- D7 who runs the codemod, by what the role gate allows (`feiten.mjs pad`, Path facts), as phase 6 D7: the main session
  first writes the derived entries (`--entries`, rule 9e); then each role runs the codemod with `--paths` limited to the
  paths it may write, and a run that leaves locations for another role exits 3 with the pending list (rule 9d); the main
  session ends with `--check` before the single `rename` commit. The roles: a developer spawn on `src/**` outside tests, a tester
  spawn on existing test files (the merge of this spec is the owner's approval under R-TEST-02 and
  `.claude/agents/tester.md` point 5 for edits that only rename identifiers, proven by A5 and A2), the main session on
  `scripts/**`, `rails/**`, `.github/**`, `.kit/**`, docs and the fixtures and setup under `test/`; `.claude/hooks/**` by
  the main session with Edit and owner approval per change (part K). Running the codemod on a path the role may not write
  is a circumvention (R-PRIN-09, lesson #1389). The main session makes every commit, so a declaration and its importers
  land in one `rename` commit.
- D8 names read as text: before a name is renamed, the codemod lists every string literal in `scripts/`, `rails/`,
  `test/`, `e2e/` and `src/` that equals the old name, and every key of a tracked `.json`, `.yml` or `.yaml` file that
  equals it (rule 9). Each hit is one of:
  - a reader that matches the name (the message helpers of `scripts/kit/parser-keywords.mjs:160-173`): a `none`
    commit before the rename makes the reader accept both names, with a test that is red for each name (G1); the Dutch
    name stays until phase 9 (P1), like a Dutch parser literal;
  - the same name inside the file's own strings (a code sample in a test input, a message that names the function): the
    entry gets `literals: true` and the rename commit changes its whole-word occurrences (rule 4);
  - an external name (a field written to a file, a CLI output key, a GitHub payload field, an environment variable, a
    config key of risk map item 5, a database or contract name): the name is not renamed; kept as `external` or
    `other-track` (D10);
  - unrelated (the same word in another sense): named in the PR as not a reader.
- D9 app-facing names: an export of `src/core/**`, of `test/security/**` or of `test/setup/**`, and every name the
  generators write, is renamed with a deprecated alias in a `none` commit after the rename: for a value
  `/** @deprecated use <New>; phase 9 removes it */ export const <Old> = <New>;`, for a type or the type side of a class
  the same JSDoc on `export type <Old><T extends C = D> = <New><T>;` (the alias copies the type parameters with their
  constraints and defaults; the right side passes only their names), and its shard entry gets state `both`; phase 9
  removes the alias and sets `new-only`. The alias declaration is defined once: a declaration with `@deprecated` whose
  name is the old name and whose initializer or type is the new name of an entry in state `both` in that file, with only
  the alias's own type parameter names as arguments.
  Every check that reads the old token skips it: A5's token map and rule 6, the codemod (rules 9a and 9f, so a re-run and
  `--check` stay idempotent), checks a to g and check h of rule 10; `check:language` may count it (shadow mode). The
  part adds a changelog fragment under `docs/template-changelog.d/` that names the renamed app-facing names, says that
  `@typescript-eslint/no-deprecated` (error in `strictTypeChecked`) makes an app's `pnpm lint` red until it uses the new
  names (OV-5), and says when an aliased interface loses declaration merging for an app's module augmentation. Properties of objects an app registers (`ResourceRegel` and the other types of
  `test/security/resources.ts`) are not renamed in phase 7 (kept `external`, OV-3).
- D10 kept classes, closed set; an entry is `{ file, name, class, reason }`, plus `owner` for `other-track`:
  - `other-track`: a name another track renames: an API contract field (`api-contracts`), a database name or a name
    generated from one (`database`, ADR 0117), a key of a UI text module (`ui-language`), a name derived from a file
    or script name that phase 8 renames (`phase-8`);
  - `external`: a name that leaves the repository's code (D8), or a property of an object an app registers (D9);
  - `parsed-dutch`: a name a bilingual reader keeps reading in Dutch until phase 9 (the Dutch helper name in the list
    of D8);
  - `dutch-on-purpose`: a Dutch name inside test input whose subject is Dutch (the detector, the invariance tests of
    A5 that rename `aantal`);
  - `quote`: a name inside frozen text (a committed migration, a merged changelog fragment, `docs/reviews/`).
  An `other-track` entry whose name is gone is released; an entry of the other classes must still be present. A
  `reason` never quotes a test name with a change-marker word next to a namespaced AC id: check-docs rule 20 reads it as
  a new marker line (lesson #1419).
- D11 what stays verbatim: string literals, except the whole-word occurrences of an entry with `literals: true`; a
  literal listed in `.kit/parser-keywords.json` always (rule 4); comments and Markdown, except the whole-word occurrences
  of a mapped name (rules 4 and 5); file and directory names (phase 8); the prefix `rolhek:` and every script name of
  `package.json`.
- D12 Markdown: a rename commit updates the code spans that name a renamed export in living docs (the rulebook, specs,
  `docs/operations/`, `docs/gouden-pad.md`, the other docs phase 4 translated), under rule 5. It does not change ADRs
  (decision records, OV-2), the frozen files (`docs/reviews/`, `docs/roadmap-archief.md`, the rows of
  `docs/normen-vervallen.md`, merged changelog fragments) or `docs/glossary.md`. Protected files (`.claude/agents/**`,
  `.claude/skills/**`) change by the main session with Edit and owner approval, in the same rename commit.
- D13 name choice: a new name follows the frozen rows of `docs/glossary.md` (`pad` → `path`, `rol` → `role`); a word
  without a row goes into "Proposed terms" of the PR and the owner confirms it with the merge (B4). American spelling
  (D15 of phase 6). A new name keeps the shape of the old one (camelCase, PascalCase, `SCREAMING_CASE`), does not shadow
  or equal a name already in scope of any reference (the codemod refuses it, rule 9), and keeps R-CODE-02: a name that
  pushes a function over its limit gets a shorter name, never a suppression.
- D14 phase 6 leftovers: each part resolves the `other-track` entries with owner `phase-7` of the phase 6 fixtures for
  its files: the string changes in the rename commit through `literals: true` (D8), or the entry moves to the part's
  `kept` with a class of D10 (lesson #1262). The part test checks this (rule 10).
- D15 parallel parts and conflicts: parts run in parallel (child sessions, one per part, as in phase 6), producers before
  the consumers that import them (table). A shard is per part, a blame section per part (rule 11), so parts conflict only
  in renamed lines. On a conflict the main session never resolves a renamed line by hand: it takes `origin/main`'s side of
  each conflicted file before the merge in a commit with `Invariance: none`, merges cleanly (rule 5 of phase 6), and
  re-runs the codemod on its shard in the next commit, with `Invariance: rename`; then it redoes in a `none` commit every
  non-codemod change of the part in those files (a reader expansion of D8, a shorter name of D13). The PR shows
  `git diff <pre-merge head> HEAD -- <file>` for each such file, so a dropped line is seen (lesson #1406); the part test
  proves every entry applied (rule 10). The commit that took `main`'s side is not listed for blame; the re-run is.
- D16 deferred files: as phase 6 D17 (`deferred` with reason, AC id and an unticked plan line).
- D17 file counts: the table counts per area at 1f7803f; each part counts exactly at its own base (D5) and writes its
  counts into its PR and plan line.

| Part | Area | Files | Binding | Property | Exported | Translator | Depends on |
|---|---|---|---|---|---|---|---|
| part A | tools: shards and kind `property`, wider A5, runs across disjoint `none` commits, the codemod, identifier units, part helper checks, blame entries from the branch | — | — | — | — | main session; tests by a tester | spec |
| part B | `src/web` outside the UI text modules | 49 | 59 | 66 | 37 | developer, tester | A, `ui-language` deel D |
| part C | `src/core/web`, `src/core/shared` | 25 | 30 | 33 | 7 | developer, tester | A, `ui-language` deel D |
| part D | `src/shared`, `src/api` | 20 | 10 | 41 | 22 | developer, tester | A |
| part E | `src/core/api` (all directories) | 24 | 34 | 19 | 1 | developer, tester | A |
| part F | `scripts/kit` from `ac-dekking.mjs` to `conflictmarkers.mjs` | 31 | 610 | 46 | 95 | main session; tester for importers in tests | A |
| part G | `scripts/kit` from `depcruise.mjs` to `migratie-volgorde.mjs` | 28 | 471 | 67 | 146 | main session; tester for importers in tests | A |
| part H | `scripts/kit` from `new-resource.mjs` to the end, with subdirectories | 30 | 641 | 43 | 120 | main session; tester for importers in tests | A |
| part I | role gate: `rails/hooks/lib/rolhek*.mjs` | 3 | 166 | 26 | 7 | main session; tester for importers in tests | A |
| part J | the other `rails/hooks`, `rails/eslint` | 31 | 382 | 36 | 67 | main session; tester for importers in tests | A |
| part K | `.claude/hooks` (Edit, owner approval per change) | 7 | 36 | 4 | — | main session | A, J |
| part L | `test/hooks` up to and including `test/hooks/rolhek-logscript.test.ts` | 45 | 464 | 64 | 34 | tester | A, I, J |
| part M | `test/hooks` after that boundary | 54 | 457 | 93 | 13 | tester | A, I, J |
| part N | `test/rails` up to and including `test/rails/eslint.test.ts`, without `test/rails/fixtures/` | 85 | 693 | 123 | 9 | tester | A, F, G, H, J |
| part O | `test/rails` after that boundary, without `test/rails/fixtures/` | 86 | 816 | 239 | 45 | tester | A, F, G, H, J |
| part P | `test/scripts` up to and including `test/scripts/nieuwe-app-kit.ts`, without `test/scripts/fixtures/` | 90 | 606 | 247 | 45 | tester; main session for helpers | A, F, G, H, U |
| part Q | `test/scripts` after that boundary | 48 | 477 | 91 | 27 | tester | A, F, G, H, U |
| part R | `test/security`, `test/api` (app-facing, D9) | 37 | 353 | 106 | 73 | tester; main session for `test/security` helpers | A, D, E |
| part S | the other `test/` directories, with `test/setup` (app-facing, D9) | 47 | 161 | 90 | 9 | tester; main session for `test/setup` | A and the producer parts its fixture names |
| part T | `e2e` | 11 | 24 | 3 | 1 | tester | A, B |
| part U | config and other code: root config files, `scripts/*.mjs`, `scripts/db` | 6 | 13 | 1 | — | main session | A |
| part V | `test/rails/fixtures/` | 6 | 3 | — | 3 | main session | A, N, O |

The boundaries of parts L to Q are those of phase 5 (fixtures `comments/m.json`, `comments/o.json`, `comments/q.json`,
field `boundary`), sorted in byte order (`LC_ALL=C`). `db/tests`, `db/migrations`, `scripts/*.sh` and the generator
templates hold no TypeScript identifier to rename (SQL and shell names: Out of scope; the code templates hold no Dutch
identifier). `test/scripts/fixtures/english-conversion/` is excepted (Dutch on purpose).

Route and classification (the main session names it in each PR, the reviewer checks it):

- This spec: its own PR with this file and the plan lines of phase 7 (Test plan); owner merge.
- Every part: full route; a whole-area rename is no limited fix (R-WORK-03); every part adds a test, so the owner merges.
- Part A changes gates (`scripts/kit/invariance*.mjs`, `scripts/kit/rename-map.mjs`, `scripts/kit/check-language.mjs`,
  `scripts/kit/blame-ignore-revs.mjs`) and adds a tool that writes code: risk work. A tester on Opus writes the red tests
  first; the main session writes the code; the owner approves the baseline handling of rule 7 with the merge.
- Critical work (R-WORK-05) and risk work: parts C and E (`src/core/**`; E also `src/core/api/auth/**`,
  `src/core/api/db/**` with decision `besluit-pr`), F, G, H (the `scripts/kit` files with decision `besluit-pr`,
  `.claude/gates.json`), I, J, K (`rails/hooks/**`, `.claude/hooks/**`), R and S (app-facing names, D9). A part whose codemod
  run touches an importer on a `besluit-pr` path is critical for that reason too, and its PR says so.
- Whoever writes a path runs `node scripts/kit/feiten.mjs pad <pad>` for it first.

Path facts (`node scripts/kit/feiten.mjs pad <pad>` at 1f7803f):

| Path | Write | Decision | Merge |
|---|---|---|---|
| `src/web/**`, `src/shared/**`, `src/api/**` | `vrij` | `agent` | main session |
| `src/core/**` | `gate` | `eigenaar`; `besluit-pr` for `src/core/api/auth/**`, `src/core/api/db/**` | owner |
| `scripts/**` | `voorReview` | `eigenaar`; `besluit-pr` for the kit files of `.claude/gates.json` | owner |
| `rails/**` | `voorReview` | `besluit-pr` for `rails/hooks/**` | owner |
| `.claude/hooks/**` | self-loading | `besluit-pr` | owner |
| `.kit/**` (`.kit/rename-map.json`, `.kit/rename-map.d/**`) | `voorReview` | `eigenaar` | owner |
| `.git-blame-ignore-revs` | `vrij` | `eigenaar` | owner |
| `test/**`, `**/*.test.*`, `e2e/**`, `test/rails/fixtures/**` | `gate` | `eigenaar` | owner |

## Roles and who sees what

n/a — developer-facing names; no app role, permission or route changes. Role-gate refusals keep their verdict and text
(A6, AC-18).

## Data changes (with grants)

n/a — no table, migration or grant; database names stay (ADR 0117, D10). Repository files: the shards
`.kit/rename-map.d/identifiers-<part>.json` (rule 1), the fixtures
`test/scripts/fixtures/english-conversion/identifiers/<part>.json` (D5) and one section per part in
`.git-blame-ignore-revs` (rule 11).

## Routes and error codes

n/a — no API route, permission or error code; contract field names are the API-contract track (D10).

## Integration

n/a — no external service. Names that reach GitHub or other outside readers are not renamed (D8).

## Copy the shape of

- `scripts/kit/rename-map.mjs` — `readRenameMap`, `renameMapViolations` and `namespace`: rule 1 reads the shards with the
  same entry shape and checks duplicates and cycles across all of them.
- `scripts/kit/invariance-tokens.mjs` — `renameCompare` and `stringsTokenCompare` (`withoutTrailingCommas`): rules 3 to 6
  widen A5 the way the `strings` kind widened A4.
- `scripts/kit/invariance-files.mjs` — the comment scanner of phase 5: rule 4 compares comment text through it.
- `scripts/kit/check-language.mjs` — `extractUnits`: rule 7 adds the kind `identifier`.
- `test/scripts/helpers/english-part.ts` — `registerPartSuite` and checks a to g: rule 10 adds the identifier checks.
- `test/scripts/english-strings-q.test.ts` — a phase 6 part test on the shared helper, the shape of the part tests.
- `test/scripts/invariance-rename.test.ts` — the A5 cases of AC-11 of spec `english-conversion-tools`, the shape of the
  cases of rules 2 to 6.
- `scripts/kit/blame-ignore-revs.mjs` — the strict channel that rule 11 widens.

## Reuse and UX

- Existing components: n/a — no UI. Reused modules: `typescript` (already a devDependency: language service for the
  codemod, R-SEC-06), `prettier` (already a devDependency) to format the touched files, `scripts/kit/rename-map.mjs`,
  `scripts/kit/language-detector.mjs` (`isDutch`), `scripts/kit/parser-keywords.mjs` (`dutchWord`, `readParserKeywords`
  for the guard of rule 4), `rails/hooks/lib/ac-dekking.mjs` (`heelWoord`).
- States per screen: n/a — no screen. Exit codes of the CLIs do not change; the codemod exits 0 on success, 1 on a
  refusal, 2 on wrong use.
- Focus order and keyboard: n/a — no UI.
- Visible text, part A, in English and verbatim; the line shape of `check:invariance` stays `<sha> <file> <check>: …`:
  - property rename not mapped: `rename: line <n>: property "<old>" -> "<new>" is not a mapped property rename in <file>`
  - comment change: `rename: comment changed beyond mapped names: "<old>" -> "<new>"`
  - literal change: `rename: literal changed beyond mapped names: "<old>" -> "<new>"`
  - parser literal: `rename: parser literal must stay: "<literal>"`
  - Markdown: `rename: Markdown changed beyond mapped code spans: "<old>" -> "<new>"`
  - codemod refusal, collision: `rename-identifiers: "<new>" already exists in <file>:<line>; choose another name`
  - codemod refusal, read as text: `rename-identifiers: "<old>" is read as text at <file>:<line>; decide per D8`
  - codemod refusal, app-facing: `rename-identifiers: "<old>" is app-facing (<file>); set state both and add the alias (D9)`
  - codemod refusal, entry not found: `rename-identifiers: no declaration "<old>" in <scope>`
  - `pnpm check:language --units <file>`: one line per unit, `<line> <kind> <dutch|recall|-> <text>`.

Check rules, part A:

1. Shards: `readRenameMap` reads `.kit/rename-map.json` and every `.kit/rename-map.d/*.json` (same `version` 1 and entry
   shape), in byte order; the strict channel `rename-map` checks duplicates (rule 2's key) and cycles across all of them.
   A shard is written by one part only, and only by the main session (D7).
2. Kind `property` joins `KINDS`: an entry with `scope` (the file) renames a property key (assignment, signature,
   declaration, method, accessor, enum member, destructuring key, JSX attribute) and a property access name in that
   file. An entry is keyed by `(kind, scope, old)`, for `property` as for `identifier` (`namespace` gains the scope), and
   renames every token of that kind and name in its file. The same entry (equal kind, scope, old and new) in two shards
   is one entry; the same key with two new names is red. A shorthand (`{ naam }`, `const { naam } = o`) under `rename`
   is green in three forms: with an `identifier` and a `property` entry to the same new name it becomes `{ name }`; with
   only an `identifier` entry it becomes `{ naam: name }` (the kept property stays, the binding moves); with only a
   `property` entry it becomes `{ name: naam }`. Any other change of a shorthand stays red. In an import or export
   specifier the name in front of `as` names the other module's export, so it is a `property` token too (today
   `isProperty`, `scripts/kit/invariance-tokens.mjs:116-121`, reads it as an identifier; part A changes that), and the
   name after `as` is the local binding. A specifier without `as` (`import { naam }`, `export { naam }`) is a shorthand
   in the same three forms: `{ name }` with both entries, `{ naam as name }` with only an `identifier` entry,
   `{ name as naam }` with only a `property` entry. An optional field `literals: true` and the state `both` for
   app-facing names (D9) are allowed on both kinds.
3. A5 normalizes the trailing comma before `)`, `]` or `}` on both sides, as the `strings` kind does
   (`withoutTrailingCommas`), so Prettier's rewrap after a longer name is no change; everything else of the current A5
   stays.
4. Under `rename`, the text of each comment and string literal of a code file may change only by replacing whole-word
   occurrences of the old names of that file's entries with their new names: in comments always, in literals only for
   entries with `literals: true`. A literal listed for that file in `.kit/parser-keywords.json` never changes. Every
   other change of comment or literal text is red. Directive comments stay as today. A code span inside a literal is
   compared as literal text, so a span built from a template expression or written with escaped backticks gets no
   special reading (lesson #1372).
5. A `.md` file under `rename` may change only inside code spans and fenced code, and only by whole-word replacements
   that some entry of the map names (any scope, old to its new name); prose stays byte-equal. Every other file type
   stays red under `rename`.
6. A5 also requires that no mapped old name of the file remains as an identifier or property token at the head of the
   commit (today's rule, now also for property entries).
7. `extractUnits` yields `identifier` units: one per declared name of the list in Goal, its camelCase words split, with
   its line; `isDutch` and the recall words decide as for the other kinds. `pnpm check:language --units <file>` prints
   the flag `dutch`, `recall` (a word of `.kit/parser-dutch-words.json` that `isDutch` misses) or `-` (lesson #1430). The
   totals rise once by the new units; part A pastes them before and after per directory and adds no exception, no
   baseline key and no shadow-mode change (as phase 6 D3). From part A on, every part lowers the directories it touches.
8. Runs (lesson #1404): a `none` commit that touches none of the files of a run does not end that run; a `none` commit
   that touches one of them, or a merge commit, still does. This holds for every kind.
9. The codemod `node scripts/kit/rename-identifiers.mjs --shard <file> [--paths <glob>…] [--entries] [--check]`:
   a. reads the shard's declaration entries; finds each declaration by `old` in `scope` (red when absent); an entry
      renames every binding of that name in its file, so the codemod refuses when two declarations of one name in one
      file would need different new names;
   b. collects the rename locations of each declaration through the TypeScript language service over the project's
      `tsconfig` files (JavaScript through `allowJs`/`checkJs`, `tsconfig.node.json`; a file in no project, such as
      `test/rails/fixtures/**`, excluded at `tsconfig.node.json:21`, is read as a project of its own; root configs outside
      every project, such as `eslint.config.js`, which imports `rails/eslint/klassen-kit.mjs` at `eslint.config.js:7`,
      are added as roots of the program, so their imports are found), plus the whole-word occurrences of rules 4 and 5 in
      `literals: true` literals and living docs (D12), and in comments only the code-like occurrences (in backticks, the
      name of a JSDoc `@param`, `@property` or `@typedef`, or followed by `(` or `.`); other comment hits (an English word
      such as "a basis for") are listed for a decision, not written;
   c. refuses, before writing anything: a new name that already occurs as an identifier or property in any file it would
      touch (D13); an old name read as text (D8: equal string literal or `.json`/`.yml`/`.yaml` key) that the entry does
      not acknowledge with `literals: true` or a listed `textRead` reason; an app-facing name (D9) whose entry is not in
      state `both`; an entry whose file also holds an import binding of the same name that is not a rename location of
      the entry's own declaration (D6; the importers of the declaration itself are the derived entries of D3), with
      `rename-identifiers: "<old>" in <file> is also imported from <area>; wait for its part or defer the file (D16)`;
   d. writes only inside `--paths`: a location outside it goes to a pending list printed on stdout, and the run exits 3,
      so the next role runs on its own paths (D7); writes edits by offset, never by `String.prototype.replace` with a
      string pattern (lesson #1423); writes a shorthand in the forms of rule 2 (TypeScript's
      `providePrefixAndSuffixTextForRename`); formats each touched file with the repository's Prettier;
   e. with `--entries` (main session only) writes nothing but the shard: per other file that holds a rename location,
      one derived entry per token kind found there (`scope` that file, same old and new): for a renamed export an
      importer gets a `property` entry for the name in its import specifier and, when it uses the name unaliased, an
      `identifier` entry for its local binding; an importer with an aliased import (`import { naam as n }`) gets only
      the `property` entry;
   f. is idempotent: a second run on the result changes nothing; `--check` writes nothing and exits 1 when an entry is
      not applied or a derived entry is missing.
10. The shared part helper `test/scripts/helpers/english-part.ts` takes the unit kind `identifier` and registers, besides
    checks a to g of phase 6: (h) every entry of the part's shard is applied at the head (no old token in its scope,
    lesson #1406); (i) no old name of an exported entry remains as a whole word in a code span of a living doc of D12 or as
    a code-like occurrence (rule 9b) in a comment of a code file (lessons #1241, #1402), so an English prose word equal to
    an old name ("a basis for") stays, and an occurrence listed in the part's `kept` (D10; its `file` may be a doc) is
    skipped; (j) every `other-track` entry with owner `phase-7` of the phase 6
    fixtures for the listed files is gone or is in the part's `kept` (D14, lesson #1262); (k) no entry of
    `.kit/parser-keywords.json` at the base is missing at the head unless its file is gone (lesson #1379); (l) every
    app-facing entry in state `both` has its alias declaration with the `@deprecated` tag at the head (D9); checks a to h
    skip that alias declaration.
11. Blame: the strict channel `blame-ignore-revs` also accepts a full SHA that is in the branch's own range
    (merge-base..HEAD) and carries an `Invariance: rename` or `Invariance: comments` trailer; at `main` it must be on
    `main`, as today. Part A adds one comment line `# phase 7 part <X>` per part, each followed by an empty line, so each
    part writes its `# #<PR> identifier-rename` lines under its own section and parallel parts do not touch the same
    lines.

## Acceptance criteria

Part A — tools

- **english-conversion-identifiers/AC-1** — Given `.kit/rename-map.json` and two shards under `.kit/rename-map.d/`, when
  the `rename-map` channel runs, then it reads all three; an `old` duplicated in one namespace across two files, a cycle
  across two files, and a `property` entry without `scope` are red; a `property` entry with `scope` and an entry with
  `literals: true` are green. Test: `test/scripts/rename-map.test.ts`
- **english-conversion-identifiers/AC-2** — Given a `property` entry, when A5 compares two files, then the mapped
  property key, access name, destructuring key and JSX attribute renamed are green; an unmapped property rename, a mapped
  property left unchanged and a shorthand changed in any other form are red; a shorthand becomes green as `{ name }` with
  both entries, as `{ naam: name }` with only an `identifier` entry and as `{ name: naam }` with only a `property` entry;
  the same `property` old in two scopes and the same entry in two shards are green, the same key with two new names is
  red; a later `rename` commit in a file that holds a D9 alias declaration is green; in an import or export specifier
  the name in front of `as` left unchanged under an `identifier`-only entry is green and renamed under a `property`
  entry is green, and `import { naam }` becomes green as `{ name }`, `{ naam as name }` or `{ name as naam }` by the
  entries it has. Test: `test/scripts/invariance-rename.test.ts`
- **english-conversion-identifiers/AC-3** — Given a `rename` commit, when it changes a comment by a mapped whole word,
  then A5 is green; when it changes any other comment word, a literal without `literals: true`, or a literal listed in
  `.kit/parser-keywords.json` (also with `literals: true`), then it is red with the texts of Reuse and UX; a literal
  changed by a mapped whole word under `literals: true` is green; a trailing comma added before `)` is green; a literal
  that builds a code span from a template expression or with escaped backticks is judged by the same whole-word rule,
  green when only a mapped name changes and red otherwise (lesson #1372). Test: `test/scripts/invariance-rename.test.ts`
- **english-conversion-identifiers/AC-4** — Given a `.md` file in a `rename` commit, when only a code span or fenced
  code changes by a mapped name, then A5 is green; a changed prose word, a code span changed to an unmapped name, a
  code span with an escaped backtick changed beyond a mapped name, and a `.json` file under `rename` are red. Test: `test/scripts/invariance-rename-docs.test.ts` (new)
- **english-conversion-identifiers/AC-5** — Given a `rename` commit with a slip, a `none` commit that touches only
  another file, and a `rename` commit that fixes the slip, when the CLI runs, then it exits 0; when the `none` commit
  touches a file of the run, then it exits 1. Test: `test/scripts/invariance-runs.test.ts`
- **english-conversion-identifiers/AC-6** — Given a temporary repository with a TypeScript and a JavaScript module that
  export a Dutch name, three importers (one of them a root `.js` config outside every `tsconfig`) and a shard, when the
  codemod runs, then every reference, the code-like comment occurrences and a code span in a living doc are renamed, an
  English prose word equal to the old name in a comment is listed and not written, a shorthand becomes `{ naam: name }`
  under an `identifier`-only entry, an unrelated second local of the same name in an importer gets the same new name,
  `--entries` writes the derived entries (a `property` and an `identifier` entry for an unaliased importer, only a
  `property` entry for an importer with `import { naam as n }`), `check:invariance` on the commit is green, and a second run changes nothing; a
  replacement text with `$$` is written as `$$`. Test:
  `test/scripts/rename-identifiers.test.ts` (new)
- **english-conversion-identifiers/AC-7** — Given the same repository, when the new name already exists in a touched
  file, when two declarations of one name in one file need different new names, when the old name equals a string
  literal in a reader or a `.json` key, when an app-facing entry is not in state `both`, when the file also imports the
  same name from another declaration than the entry's own, or when the declaration is absent, then the codemod exits 1 with the matching text of
  Reuse and UX and writes no file; when a location is outside `--paths`, it writes the locations inside, prints the
  others as pending and exits 3; after the D9 alias commit, a run and `--check` change nothing and exit 0. Test: `test/scripts/rename-identifiers.test.ts` (new)
- **english-conversion-identifiers/AC-8** — Given a file with Dutch declared names, when `extractUnits` reads it, then
  each declared name is an `identifier` unit and a Dutch one added to a changed file raises its directory in
  `checkLanguage`; `pnpm check:language --units <file>` prints `recall` for a unit with a recall word that `isDutch`
  misses. Test: `test/scripts/check-language-units.test.ts`
- **english-conversion-identifiers/AC-9** — Given a temporary repository with a base, a head, a shard, a phase 6 fixture
  and a part fixture, when the shared part helper runs with kind `identifier`, then it is red for a Dutch identifier
  outside `kept`, for a shard entry not applied, for an old exported name left in a doc code span or a comment, for a
  phase 6 `phase-7` entry neither resolved nor kept, for a lost parser-keyword entry and for an app-facing entry without
  its alias; it is green when all hold, also with an English prose word equal to an old name in a comment, a `kept`
  occurrence in a doc, and a D9 alias declaration, plain or generic, which is no Dutch unit outside `kept`. Test:
  `test/scripts/english-part.test.ts`
- **english-conversion-identifiers/AC-10** — Given a branch whose own `rename` commit SHA is listed in
  `.git-blame-ignore-revs`, when the channel runs on the branch, then it is green; a listed SHA that is neither on
  `main` nor a `rename` or `comments` commit of the branch's range is red, also a SHA in the range with another trailer
  and a merge commit in the range. Test: `test/scripts/blame-ignore-revs.test.ts`

Parts B to V — renames

- **english-conversion-identifiers/AC-11** — Given the fixture of part B (D5), when the part test runs on the head, then
  checks a to g of phase 6 and h to l of rule 10 hold for `identifier` units; the test is red on the base. Test:
  `test/scripts/english-identifiers-b.test.ts` (new)
- **english-conversion-identifiers/AC-12** — The same as AC-11 for part C, and every app-facing rename of `src/core`
  has its alias and a changelog fragment that names it (D9). Test: `test/scripts/english-identifiers-c.test.ts` (new)
- **english-conversion-identifiers/AC-13** — The same as AC-11 for part D. Test:
  `test/scripts/english-identifiers-d.test.ts` (new)
- **english-conversion-identifiers/AC-14** — The same as AC-12 for part E. Test:
  `test/scripts/english-identifiers-e.test.ts` (new)
- **english-conversion-identifiers/AC-15** — The same as AC-11 for part F, and `node scripts/kit/parser-keywords.mjs`
  reads the messages of each renamed message helper under its Dutch and its English name (D8). Test:
  `test/scripts/english-identifiers-f.test.ts` (new)
- **english-conversion-identifiers/AC-16** — The same as AC-11 for part G. Test:
  `test/scripts/english-identifiers-g.test.ts` (new)
- **english-conversion-identifiers/AC-17** — The same as AC-11 for part H, and the generator output of
  `pnpm new:resource` and `pnpm app:init` is byte-equal to the base (the golden hashes of
  `test/scripts/fixtures/english-conversion/expand/deel-j/golden.json` do not change). Test:
  `test/scripts/english-identifiers-h.test.ts` (new)
- **english-conversion-identifiers/AC-18** — The same as AC-11 for part I, and A6: every case of the attack corpus
  (`test/hooks/rolhek-aanvalscorpus.ts`) is refused at the head by the same rule with the same refusal text as at the
  base, and the number of cases is not lower. Test: `test/scripts/english-identifiers-i.test.ts` (new)
- **english-conversion-identifiers/AC-19** — The same as AC-11 for part J. Test:
  `test/scripts/english-identifiers-j.test.ts` (new)
- **english-conversion-identifiers/AC-20** — The same as AC-11 for part K, and each stub still runs its rails hook from
  `main` (the loader tests stay green unchanged). Test: `test/scripts/english-identifiers-k.test.ts` (new)
- **english-conversion-identifiers/AC-21** — The same as AC-11 for part L, and every listed file sorts at or before the
  `boundary` of fixture `comments/m.json`. Test: `test/scripts/english-identifiers-l.test.ts` (new)
- **english-conversion-identifiers/AC-22** — The same as AC-11 for part M, and every listed file sorts after that
  boundary. Test: `test/scripts/english-identifiers-m.test.ts` (new)
- **english-conversion-identifiers/AC-23** — The same as AC-21 for part N and the boundary of `comments/o.json`. Test:
  `test/scripts/english-identifiers-n.test.ts` (new)
- **english-conversion-identifiers/AC-24** — The same as AC-22 for part O and the boundary of `comments/o.json`. Test:
  `test/scripts/english-identifiers-o.test.ts` (new)
- **english-conversion-identifiers/AC-25** — The same as AC-21 for part P and the boundary of `comments/q.json`. Test:
  `test/scripts/english-identifiers-p.test.ts` (new)
- **english-conversion-identifiers/AC-26** — The same as AC-22 for part Q and the boundary of `comments/q.json`. Test:
  `test/scripts/english-identifiers-q.test.ts` (new)
- **english-conversion-identifiers/AC-27** — The same as AC-12 for part R, and the properties of the types an app
  registers in `test/security/resources.ts` are unchanged (D9). Test: `test/scripts/english-identifiers-r.test.ts` (new)
- **english-conversion-identifiers/AC-28** — The same as AC-12 for part S (the exports of `test/setup`). Test:
  `test/scripts/english-identifiers-s.test.ts` (new)
- **english-conversion-identifiers/AC-29** — The same as AC-11 for part T. Test:
  `test/scripts/english-identifiers-t.test.ts` (new)
- **english-conversion-identifiers/AC-30** — The same as AC-11 for part U. Test:
  `test/scripts/english-identifiers-u.test.ts` (new)
- **english-conversion-identifiers/AC-31** — The same as AC-11 for part V, and every test that reads a changed fixture
  keeps its verdict. Test: `test/scripts/english-identifiers-v.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Export renamed while an importer lies in another part's area | The importer changes in the declaring part's rename commit through a derived entry (D6, rule 9e) | n/a |
| Two parallel parts change the same line | Take `origin/main`'s side before the merge, merge cleanly, re-run the codemod in a following `rename` commit; check h proves completeness (D15) | n/a |
| New name equals a name in scope of a reference (shadowing) | Codemod refuses before writing (rule 9c, AC-7) | n/a |
| Callee name matched as text (`fout`, `meld` in `parser-keywords.mjs:160-173`) | Reader accepts both names in a `none` commit first, G1 test in both; Dutch name `parsed-dutch` until phase 9 (D8, AC-15) | n/a |
| Property written to a file, a CLI output or GitHub | Not renamed; kept `external` (D8) | n/a |
| Config key of `.claude/gates.json` or a `.kit` file read as a property | Not renamed; `external` (risk map item 5, phase 2 aliases) | n/a |
| API contract field, database name, UI text key | Kept `other-track` with owner `api-contracts`, `database` or `ui-language` (D10) | n/a |
| Export of `src/core`, `test/security`, `test/setup` | Renamed with a deprecated alias in state `both` and a changelog fragment (D9) | n/a |
| Field of a type an app registers (`ResourceRegel.pad`) | Unchanged in phase 7, `external` (D9, OV-3) | n/a |
| Shorthand `{ naam }` | Green as `{ name }` with both entries, `{ naam: name }` with only an `identifier` entry, `{ name: naam }` with only a `property` entry (rule 2) | n/a |
| A part's file imports a same-named name from a producer part that has not run | Codemod refuses; the part waits for the producer (D6, rule 9c) | n/a |
| The producer part defers (D16) or keeps as `other-track` that same-named name | The consumer part defers the file (D16) with a reason naming the producer's entry; derived entries of other parts still apply in it (D6) | n/a |
| The producer part keeps that name as `external`, `parsed-dutch`, `dutch-on-purpose` or `quote` | No deferral: an import alias `import { <old> as <English> }` in a `none` commit frees the local; otherwise the owner keeps the local with the producer's class (D6) | n/a |
| Dutch name inside a test's code sample string | `literals: true` on the entry, or kept `dutch-on-purpose` when the subject is Dutch (D8, D10) | n/a |
| Literal listed in `.kit/parser-keywords.json` | Never changed by a rename (rule 4) | n/a |
| Comment that names a renamed identifier | Changed in the rename commit by whole word; any other comment change is red (rule 4) | n/a |
| ADR or frozen doc that names an old identifier | Unchanged (D12, OV-2); the rename map is the lookup | n/a |
| Rulebook or skill file that names a renamed export | Changed in the rename commit, by Edit with owner approval for protected files (D12) | n/a |
| Trailing comma added by Prettier after a longer name | No change (rule 3) | n/a |
| Function over its line limit after a longer name | A shorter name, never a suppression (D13) | n/a |
| Generated file (`src/api/db/schema.ts`, `db/schema.snapshot.sql`, `.github/CODEOWNERS`) | Never edited; database names are another track | n/a |
| Role-gate rename | Hooks run `rails/hooks` from `main` as one tree, so a merged rename is consistent; A6 proven by AC-18 | n/a |
| A slip in a `rename` commit after push | Fixed forward in a following `rename` commit; a `none` commit on other files does not end the run (rule 8) | n/a |
| Rename commit not yet on `main` listed for blame | Accepted on the branch when it carries the `rename` trailer (rule 11) | n/a |
| A file the detector misses at the base | Listed through the recall check (check d) | n/a |
| A file the part cannot rename | `deferred` with reason and an unticked plan line of its own AC (D16) | n/a |
| A false positive of the detector (`me`) | Kept out by the exact extractor; reported to the owner, no `isDutch` change in a rename part | n/a |

## Also affects

- `pnpm ratchet`: `rename-map` (rule 1), `blame-ignore-revs` (rule 11), `parser-keywords`, `glossary`, `ac-toets`,
  `check-language` in shadow; part A changes `scripts/kit/rename-map.mjs`, `scripts/kit/invariance.mjs`,
  `scripts/kit/invariance-tokens.mjs`, `scripts/kit/check-language.mjs`, `scripts/kit/blame-ignore-revs.mjs`,
  `test/scripts/helpers/english-part.ts` and adds `scripts/kit/rename-identifiers.mjs`.
- Spec `english-conversion-tools`: its closed set of entry kinds (Data changes) and the note "Dutch identifiers until
  phase 7: masked" (Edge cases) change in part A's PR, named there.
- `pnpm lint`, `pnpm typecheck` (the proof that every reference moved) and `pnpm test:unit` for every part;
  `check:new-resource` for part H; `pnpm ui:check` for parts B, C and T; `pnpm test:db` for parts E and R;
  `pnpm check:catalogus` for parts B and C (component names).
- `docs/english-conversion.md`: this spec's PR adds the spec line and one unticked line per part under phase 7; each part
  ticks its line with its test file; the last part ticks the phase box.
- `docs/glossary.md`: proposed rows only for new terms (D13).
- `docs/template-changelog.d/`: one fragment for each part with an app-facing rename (C, E, R, S; D9).
- This spec: each part's PR edits it once, to drop `(new)` behind its own AC's `Test:` paths.
- `check:migrations`, `check:secdef`, `test/security/resources.ts` entries, permission tests: n/a — no migration, route
  or permission; the resource registry keeps its shape (D9).
- Not touched: `.claude/settings.json`, `.claude/gates.json`, `package.json` (the codemod runs with `node`),
  `db/migrations/**`, `db/schema.snapshot.sql`, `src/api/db/schema.ts`, `.kit/parser-keywords.json` (rule 4 keeps its
  literals).

## Out of scope

- File, directory, script, skill, hook, job and label names: phase 8. Database names: spec
  `english-conversion-database`. API contract names: plan section "API contracts". UI text keys: spec `ui-language`.
- SQL names in `db/tests` and shell variable names in `scripts/*.sh` and workflows (OV-4).
- Removing a Dutch alias, a Dutch helper name from a reader, or the deprecated aliases of D9; making `check:language`
  strict: phase 9.
- Committed migrations, merged changelog fragments, `docs/normen-vervallen.md` rows, `docs/reviews/`,
  `docs/roadmap-archief.md`, ADRs (OV-2), and the excepted fixtures under `test/scripts/fixtures/english-conversion/`.
- Running `check:invariance` in a hook or CI job (lesson #1180).

## Test plan

- This spec lands in its own PR (spec review, owner merge) with the plan lines of phase 7.
- Part A: the tester's red tests first (AC-1 to AC-10), then the change by the main session; `pnpm test:unit`,
  `pnpm ratchet`, `pnpm lint`, `pnpm typecheck` green; the PR pastes the `pnpm check:language` totals before and after
  (rule 7) and a dry run of the codemod on one small real file in a temporary copy.
- Each rename part, in the PR body: the base SHA and counts of its fixture; the shard with every name and its glossary
  row or proposed term; the D8 hits per name and what was decided; the invariance output (D4); the `pnpm check:language`
  totals before and after; the kept list per class; the ACs of other specs whose test files changed and why each still
  holds; the model of every spawn (D1); the blame lines under its section; the spec edit that drops `(new)`.
- The red proof of each part test is on the real base (check d), not only on synthetic input (lesson #1220).
- Runner and CI evidence, not a part test: parts E and R run `pnpm test:db`; parts B, C and T run `pnpm ui:check`; part H
  shows `check:new-resource` green.
- The reviewer reads the shard (the names), the D8 decisions and the kept list; the codemod output itself is proven by
  A5 and `pnpm typecheck`, so the reviewer reads it by sample.

## Open questions

- **OV-1** — Codemod versus hand renames. Recommendation: the codemod of rule 9 (D3). It reuses `typescript` (no new
  dependency), makes every part mechanical after the name review, lets parallel parts resolve a conflict by re-running it
  (D15), and is shipped to apps for their own app-facing renames (OV-3).
- **OV-2** — ADRs that name an old identifier. Recommendation: leave ADRs unchanged; they record a decision at a point in
  time, an edit would need a `Revised:` line each (R-CI-05), and the rename map is the lookup from old to new name.
  Living docs change with the rename (D12).
- **OV-3** — Fields of the types an app registers (`ResourceRegel` and the others of `test/security/resources.ts`).
  Recommendation: keep them Dutch in phase 7 (`external`) and rename them in phase 9 with an update step that runs the
  codemod with the app-facing shard on the app's own `test/security/resources.ts`, so the template and every app switch
  together; exports elsewhere get the alias of D9. That update step does not exist yet: this spec's PR adds it as an
  unticked line under phase 9 of `docs/english-conversion.md`.
- **OV-4** — SQL names in `db/tests` and shell variable names. Recommendation: out of phase 7 (A5 checks TypeScript and
  JavaScript only); pgTAP names follow the database track, and the few shell variables move with phase 8 when their
  scripts are renamed, under `Invariance: none` with the reviewer reading them.
- **OV-5** — Severity for apps of the D9 aliases: `@typescript-eslint/no-deprecated` is an error in `strictTypeChecked`,
  so an app that takes the update and still uses an old name builds and typechecks, but its `pnpm lint` is red.
  Recommendation: keep the error (the alias keeps runtime and typecheck working, the lint error asks the app to move to
  the new names), and the changelog fragment says so (D9); downgrading the rule would change the core lint config.
