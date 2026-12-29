---
status: proposed
namespace: english-conversion-strings
---

# English conversion, phase 6: strings, test names and templates

## Goal

Translate every non-UI Dutch string literal, every Dutch test name and the templates to English, so that script output,
check messages, role-gate refusals, error and log text and test names read in one language before phase 7 renames
identifiers (ADR 0116, plan `docs/english-conversion.md`, "Phase 6 — strings and tests"). Unlike phase 5, a string is
behaviour: where a reader parses a string, the string and its reader switch together, and no reader loses Dutch before
phase 9. Part A first gives the invariance proof a `strings` kind and fixes the tool friction phase 5 paid for; then one
area per PR translates; two template parts close the phase with owner approval.

Facts at `origin/main` 34de58c (2026-12-08; Dutch units by `extractUnits` and `isDutch` with the parser keywords masked
and the `EXCEPTIONS` of `scripts/kit/check-language.mjs` skipped; a `string` unit is one literal, a `testName` unit the
first argument of `it`, `test` or `describe`, `scripts/kit/check-language.mjs:71-99`):

- 1174 files with at least one Dutch unit: 10930 `string` units and 8093 `testName` units. Of the strings, 610 are in
  the UI text modules that spec `ui-language` owns (`src/web/copy/**`, `src/core/web/copy/**`, the design-system
  catalogue), 14 in the generated `db/schema.snapshot.sql` (Database spec) and 1 a config value in
  `.claude/gates.json`. Per area: see the parts table.
- Blind spots: `extractUnits` reads strings only in code, `.json` and `.sql` (`scripts/kit/check-language.mjs:132-148`).
  Strings in `.sh`, `.yml`, `.yaml`, `.toml` and in `scripts/kit/templates/*.tmpl` are invisible to the ratchet (by a
  line scan: `scripts/*.sh` 132 lines, the workflows and the issue form, `scripts/kit/templates/*.tmpl` 48 lines, 33 of
  them in `spec.md.tmpl`).
- `scripts/kit/invariance.mjs:21` knows the kinds `comments`, `rename`, `docs`, `test-names`, `paths` and `none`. There
  is no kind for string literals: a string commit today can only be `none`, which checks nothing. `test-names` lets only
  the text of a test name change (`scripts/kit/invariance-tokens.mjs:216-228`). A2 (test inventory) runs on every
  touched test file; A3 and A6 have no machine check.
- Parsed strings: `.kit/parser-keywords.json` lists 883 Dutch parser literals (document 740, cli 83, github 49, report 7,
  config 4); the strict channel `parser-keywords` is red for a listed literal that no longer occurs in its file
  (`scripts/kit/parser-keywords.mjs:4-7`). A reader that does not read English yet exists:
  `rails/hooks/lib/werkstraat.mjs:522` matches `/^✗ (.+) niet bereikbaar/` on the output of `scripts/doctor.sh:83`,
  pinned by `test/hooks/sessionstart-slim.test.ts`.
- Pinned strings: about 369 Dutch assertion literals (`toContain`, `toMatch`, `toBe`) in 143 test files pin kit and hook
  messages; the role gate's refusal fragments are pinned per rule in `FRAGMENT` of `test/hooks/role-gate-attack-corpus.ts`
  and its users (`test/hooks/role-gate-attack-corpus.test.ts`, `-bewijs.test.ts`, `rolhek-netwerkvorm*.test.ts`,
  `shell-reader-differential.test.ts`, `shell-words-bash.test.ts`); docs quote refusals verbatim (for example
  `docs/template/specs/rolhek-lezen.md:66`).
- Generators: `test/scripts/expand-kit.test.ts:312-402` pins sha256 hashes of the generator output (new-resource
  skeleton and build, the three spec templates, the template-release section, app-init, nieuwe-app `.env`) against
  `test/scripts/fixtures/english-conversion/expand/deel-j/golden.json`; `rails/hooks/lib/bilingual.mjs:109-110` says the
  generators keep writing Dutch until phase 6. `.github/CODEOWNERS:1-5` is generated from `KOP` in
  `scripts/kit/codeowners.mjs:24-30`.
- Snapshots: only `src/api/mail/__snapshots__/invitation.test.ts.snap` (withdrawn), in `src/core/api/account/` since account-module PR 4, and
  `src/core/api/mail/__snapshots__/layout.test.ts.snap`; their keys are test names. The mail tests of
  `src/core/api/mail` and of the invitation mail render mail text (spec `ui-language` deel C), so their test names and
  snapshot keys are kept as `ui-text` in parts G and D and move with deel C.
- Templates: `docs/specs/_template.md`, `docs/specs/_mini.md` and `scripts/kit/templates/spec.md.tmpl` are read by
  `scripts/kit/spec-koppen.mjs:21-37` through the shared word table (concept `specHeading`, both languages since phase 2)
  and pinned by `test/scripts/spec-headings.test.ts:441-449`, `test/scripts/new-resource-spec-form.test.ts:63-81`,
  `test/scripts/check-docs-mini.test.ts:65` and the hashes above; `docs/adr/_template.md` by
  `test/docs/document-integrity.test.ts:62`; `docs/ontwerp/_template.md` by
  `test/rails/adopt-design-skill.test.ts:99-103`; `.github/pull_request_template.md` (read by the lesson scripts,
  bilingual since phase 2 deel H) by `test/rails/spec-and-build.test.ts:70-75`, `test/rails/deliver-skill-text.test.ts:218-222`,
  `test/rails/learning-loop-revised.test.ts:40-46`, `test/rails/behavior-baseline.test.ts:68-71`; the issue form
  `.github/ISSUE_TEMPLATE/leerpunt.yml` by `test/scripts/expand-github.test.ts:263-264`,
  `test/scripts/lesson-template.test.ts:34`, `test/scripts/lesson-check.test.ts:20` and
  `test/rails/learning-loop-revised.test.ts:14`. Every app is created from the GitHub template repository
  (`scripts/kit/nieuwe-app.mjs:816`), so every template reaches every new app.
- UI language: spec `ui-language` is built in four parts (deel A to D); its OV-3 puts its deel D before
  the phase 6 parts of `src/web` and `e2e`.

Decisions (D0 as in phase 5: the owner asked for the best and most future-proof option for every choice; the owner
confirms D1 to D18 with the merge of this spec):

- D1 models: every translator spawn runs on Opus. Phase 5 tried Sonnet in its pilot (part B) and it counted as worse
  under its D7 (a dropped spec reference, review round 3; PR #1289, "Pilot outcome"). `.claude/agents/tester.md` has
  `model: sonnet` and `.claude/agents/developer.md` `model: inherit`, so every tester and developer spawn passes
  `opus` explicitly; each PR names the model of every spawn.
- D2 part A, tools, first. Every translation part merges after part A and pastes the output of part A's checks, run
  after bringing in `origin/main` with a merge commit. Parts that edit files part A edits (`scripts/kit/invariance*.mjs`,
  `scripts/kit/check-language.mjs`: parts H and I) start after part A merged. Part A adds (Reuse and UX, "Check rules"):
  the invariance kind `strings` (rules 1-3), runs of same-kind commits judged as one (rule 4, lesson #1290), clean merges
  of adjacent lines (rule 5, lesson #1183), string units for `.sh`, `.yml`, `.yaml`, `.toml` and `.tmpl` files and a
  per-file unit listing (rule 6, lesson #1214), and the shared part helper (rule 7, lessons #1220, #1259, #1298).
- D3 language-check baseline: as phase 5 D3. `check:language` keeps no stored count; part A's new extractor counts a
  changed file on both sides with the head's extractor, so it raises no directory by itself. The totals of
  `pnpm check:language` rise once by the newly counted units; part A pastes the totals before and after per directory
  and adds no exception, no baseline key and no shadow-mode change. From part A on, every part lowers the directories
  it touches and raises none.
- D4 commits per translation PR: the translation in one or more commits with `Invariance: strings` (string literals,
  test names, regex bodies, rule 1); the part test, its fixture, a doc that quotes a changed string (D12) and any other
  change in commits with `Invariance: none`, each named in the PR. The PR body pastes
  `pnpm check:invariance <base>..HEAD --require-trailer --one-kind` and its green output; A2 stays green because no
  test call is added, removed or skipped. The main session runs that command before every push: it runs in no hook and
  in no CI job (lesson #1180); after part A a slip is fixed forward in a following `strings` commit (rule 4).
  Exception, template files: `strings` has no check for `.tmpl` or Markdown (rule 1), so the translation of a template
  (`scripts/kit/templates/*.tmpl` in part J, the Markdown templates and `spec.md.tmpl` of parts Y and Z) goes in its own
  commit with `Invariance: none`, one template per commit or a group named in the PR. That commit holds the template and
  exactly the pins of that template, and nothing else: its golden hash (K5), the tests that pin its headings (part Y)
  and the reader tests that read it (part Z). Its proof is the part test (AC-16, AC-31 to AC-34), those pins and
  `check:new-resource`; the reviewer reads the base and the head side by side. The issue form
  `.github/ISSUE_TEMPLATE/leerpunt.yml` is a `#` file and goes in a `strings` commit (rule 1), unless its K2 pins
  include Markdown (the CLI block of the skill `opleveren`, the kind list of the reviewer): then it goes in the template
  group with those pins, as part Z did.
- D5 parts and fixtures: one PR per part (table below), one area each. Each part fixes its file list at its own base:
  its fixture `test/scripts/fixtures/english-conversion/strings/<part>.json` holds `part`, `area`, `base` (the
  merge-base SHA), `files` (`git ls-files` of the area at the base, filtered to the files with a Dutch `string` or
  `testName` unit or a recall hit, rule 7d), `acIds` (per file, stored split as in phase 5), `kept` (D10) and `deferred`
  (D17). A file added after the base is in no part: new code is written in English (ADR 0116 point 2) and phase 9 makes
  the check strict. A listed file that a later PR removes leaves the fixture in that PR with the reason (R-TEST-02).
  Each later PR brings in `origin/main` with a merge commit, never a rebase, and gets a fixdiff review.
- D6 pairs: parts M and N, O and P, Q and R split their directory at the boundaries phase 5 fixed (fixtures
  `comments/m.json`, `comments/o.json`, `comments/q.json`, field `boundary`): `test/hooks/role-gate-log-script.test.ts`,
  `test/rails/eslint.test.ts`, `test/scripts/new-app-kit.ts`; the first part lists the files at or before the
  boundary in byte order (`LC_ALL=C`), the second the files after it. The boundaries are known, so both parts of a pair
  may run in parallel; no part recomputes a boundary.
- D7 who translates, by what the role gate allows (`feiten.mjs pad`, Path facts), as phase 5 D8:
  - a code path the developer may write (`src/**` outside tests): a developer spawn;
  - an existing test file (`**/*.test.*`, `e2e/**`, `db/tests/**`, helpers under `test/`): a tester spawn, because the
    role gate refuses the developer every existing test (R-ROLE-01). The merge of this spec is the owner's approval
    (R-TEST-02, `.claude/agents/tester.md` point 5) for edits to existing tests that change only test names and string
    literals under D8, D11 and D13, proven by the `strings` kind and A2;
  - paths with write `voorReview` or `altijdVragen` (`scripts/**`, `rails/**`, `.github/**`, `db/init/**`), self-loading
    paths (`lefthook.yml`, `.claude/hooks/**`) and fixtures and setup under `test/` (R-ROLE-03): the main session;
    `.claude/hooks/**` with Edit and owner approval per change;
  - the agents edit; the main session makes every commit, so a writer and its readers on paths of different roles land
    in one commit (D8).
- D8 strings a reader reads, per kind; "same commit" means one `strings` commit made by the main session, by the part
  that owns the writer, even when a reader lies in another part's area:
  - K1, read by code: a literal of `.kit/parser-keywords.json`, a string another script matches (for example
    `scripts/doctor.sh:83` read by `rails/hooks/lib/werkstraat.mjs:522`), or generator output a parser reads (fragment
    kinds, `soort:`, the spec skeleton). If the reader reads English already (the shared word table
    `rails/hooks/lib/bilingual.mjs` names the pair), only the writer changes. Otherwise the same commit makes the reader
    read both forms (the Dutch form stays until phase 9, P1) with a red fixture in both languages (G1), and switches the
    writer. In both cases `node scripts/kit/parser-keywords.mjs --write` runs in that commit. No phase 6 part removes
    a Dutch form from a reader.
  - K2, pinned by a test assertion: every assertion that pins the string (found by D12) changes in the same commit as
    the writer, with the same matcher over the translated form of the same span (A3: a whole sentence stays a whole
    sentence, a fragment stays the same fragment; never shortened to a key word, never lengthened).
  - K3, role-gate refusals (`rails/hooks/lib/rolhek*.mjs`, part K): the refusal and every corpus fragment and assertion
    that pins it in the same commit; A6: every case of the attack corpus is still refused, by the same rule, and the
    number of corpus cases does not drop (AC-17). The prefix `rolhek:` of a refusal stays verbatim until phase 8.
  - K4, written to GitHub (issue titles, comments and PR sections of the lesson scripts, `check-toolchain.mjs`): the
    writer switches only where the reader of the stored text reads both forms (phase 2 deel H), so an open issue with a
    Dutch title is still found; labels and the file name of the issue form stay Dutch until phase 8.
  - K5, generator output (`new-resource.mjs`, `app-init.mjs`, `nieuwe-app.mjs`, `template-release.mjs`,
    `codeowners.mjs`): the output switches in the part that owns the generator, with the golden hashes of
    `test/scripts/fixtures/english-conversion/expand/deel-j/golden.json` and, for `codeowners.mjs`, the regenerated
    `.github/CODEOWNERS`, in the same commit (R-TEST-02 reason in the PR); when the output comes from a template file,
    that commit is the template commit of the D4 exception; `check:new-resource` stays green. The UI keys
    `new-resource` writes into `src/web/copy/ui.ts` stay (spec `ui-language` deel B). The spec skeleton
    `scripts/kit/templates/spec.md.tmpl` moves in part Y, not in part J.
  - K6, read by people only (log lines, thrown errors, script output, Better Auth messages, the stop messages of
    `src/core/api/env.ts`, `ongeldige cursor` in `src/core/shared/cursor.ts:51`): translated; a doc that quotes the old
    text changes in the same PR (D12).
- D9 UI boundary: UI text is what spec `ui-language` owns: the text modules (`src/web/copy/**`, `src/core/web/copy/**`,
  the future `src/shared/copy/validation`, the mail texts of `src/core/api/mail` and `src/core/shared/account`), the
  design-system catalogue `src/web/features/design-system/**`, the literals it names (`list-toolbar.tsx:164`, `:169`,
  `:188`, the dev role switcher, the sample theme labels), the zod messages of `src/core/shared/account/schemas.ts` and
  `src/shared/contracts/**`, and every test literal that equals or selects such a text (its deel D). Phase 6 changes
  none of them; a unit Dutch only through UI text is kept as `ui-text`. Parts B, C and U start after spec
  `ui-language` deel D merged, so their test names and selectors move once (its OV-3); every other part does not wait.
- D10 kept classes, closed set; an entry is `{ file, text, class }`, plus `owner` for `other-track`:
  - `ui-text`: UI text or a test literal of it (D9); owner spec `ui-language`;
  - `other-track`: Dutch only through a name another track renames: an identifier, key or file path inside a string
    (`phase-7`, `phase-8`, for example `'sqlstate|melding'`), an API contract name (`api-contracts`), a database name
    or message (`database`, ADR 0117), a label (`phase-8`); lesson #1262;
  - `parsed-dutch`: the Dutch form a bilingual reader keeps until phase 9 (a parser literal, a Dutch alias in a G1
    fixture inside a test);
  - `dutch-on-purpose`: Dutch input of a test whose subject is Dutch input (the detector, the bilingual readers);
  - `quote`: a quote of frozen text (a committed migration, a merged changelog fragment, a row of
    `docs/normen-vervallen.md`, `docs/reviews/`, `docs/roadmap-archief.md`, a commit subject in git history).
  An entry of `ui-text` or `other-track` whose text is gone is released, not stale: the owning track removed it. An
  entry of the other three classes must still be present.
- D11 verbatim inside a translated string, enforced by rule 2: placeholders (`${…}` as tokens, `%s`, `%d`, `%o`, `%j`,
  `{name}`, `$1`), AC ids, R-ids in their form on `main`, ADR numbers, `spec <namespace>` and `deel`/`part <letter>`
  references (lesson #1258; `deel X` may become `part X`), paths, URLs, code in backticks, numbers byte-equal with their
  unit and decimal separator (lesson #1273; a separator change is behaviour and goes in its own `none` commit with the
  reason), and the machine-read symbols `✓`, `✗`, `→`, `⚠` and the leading tool prefix of a message: `rolhek:` or the
  name of a script of `package.json` followed by `:` (`check:invariance:`, `ratchet:`), which phase 8 renames. An
  ordinary word with a colon (`Gebruik:`, `Fout:`, `Let op:`) is prose and is translated. A parsed word of `.kit/parser-keywords.json` stays verbatim
  too, except where K1 or K5 switches it together with its reader; that exception is checked by the reviewer and by the
  strict channel `parser-keywords` (a listed literal that leaves its file without `--write` is red), not by rule 2.
- D12 readers found by search (lessons #1318, #1319, #1210): before translating, the part gets the reader list with
  `node scripts/kit/touched-tests.mjs --readers <path> [<path> …]`, which holds every file under `test`, `e2e`, `src` and
  `db/tests` that names the path, and still searches by hand for a distinctive fragment of each changed literal with
  `git grep -n -F -e '<fragment>' -- test e2e src db/tests docs scripts rails`. Each hit in a test is changed under K2;
  each hit in a doc changes in a `none` commit of the same PR; each other hit is named in the PR as not a reader. The PR
  names every AC of another spec whose `Test:` names a changed test file, and says why that AC still holds.
- D13 test names: translated like strings; an AC id in a test name stays a whole literal (a `<ns>/AC-${n}` template
  literal hides it from the AC coverage, lesson #1285); a test name that keys a snapshot changes with its `.snap` file in
  the same commit, and only the key line of the snapshot changes; a test name that is a change-marker line follows
  `scripts/kit/ac-tekst.mjs` (`isTranslation`, `:88-106`): the text before the marker word byte-equal (lesson #1293).
- D14 inline Dutch test data (lessons #1320, #1226): Dutch sample text in a test whose subject is not Dutch input is
  translated; lists of Dutch names or texts that a part test needs go in its fixture under
  `test/scripts/fixtures/english-conversion/`, never inline in a test file.
- D15 glossary and spelling: the translator uses the frozen rows of `docs/glossary.md`; a term without a row goes into
  "Proposed terms" in the part's PR and the owner confirms it with the merge; no part uses a term that is still proposed
  (B4). Spelling is American (behavior, color, catalog, -ize), owner decision of 2026-12-08, recorded in the intro of
  `docs/glossary.md`; text that phase 5 wrote in British spelling is swept separately (issue #1349).
- D16 templates (owner approval per the plan, OV-1): part Y switches `docs/specs/_template.md`, `docs/specs/_mini.md`
  and `scripts/kit/templates/spec.md.tmpl` to the English names of the concept `specHeading` and English guidance text,
  with the tests that pin their headings, in one PR; part Z switches `docs/adr/_template.md`,
  `docs/ontwerp/_template.md`, `.github/pull_request_template.md` and the visible text of
  `.github/ISSUE_TEMPLATE/leerpunt.yml`. The readers read both languages since phase 2, so a Dutch spec, ADR, PR body
  or lesson issue written before stays valid. Each part adds a changelog fragment under `docs/template-changelog.d/`,
  because the templates reach apps.
- D17 deferred files: a listed file a part cannot translate (for example a file the main session cannot read in its
  environment, as `.env.example` in phase 5) goes into `deferred` with the reason and the id of its own AC and plan line;
  the part test then requires that plan line to be unticked (lesson #1298).
- D18 file counts: the counts in the table are per area at 34de58c; each part counts exactly at its own base (D5) and
  writes its counts into its PR and plan line.

| Part | Area | Files | `string` | `testName` | Translator | Depends on |
|---|---|---|---|---|---|---|
| part A | tools: invariance kind `strings`, runs of commits, clean merges, string units for `#` files and templates, `--units`, the shared part helper | — | — | — | main session; tests by a tester | spec |
| part B | `src/web` outside the UI text of D9 | 86 | 156 (733 with 577 UI) | 224 | developer, tester | A, `ui-language` deel D |
| part C | `src/core/web`, `src/core/shared` outside the UI text | 147 | 593 (626 with 33 UI) | 652 | developer, tester | A, `ui-language` deel D |
| part D | `src/shared`, `src/api` outside the UI text | 32 | 58 | 78 | developer, tester | A |
| part E | `src/core/api/auth`, `src/core/api/db` | 34 | 102 | 127 | developer, tester | A |
| part F | `src/core/api` root, `http`, `route`, `server` | ≈ 48 | ≈ 290 | ≈ 300 | developer, tester | A |
| part G | the other `src/core/api` directories | ≈ 47 | ≈ 297 | ≈ 303 | developer, tester | A |
| part H | `scripts/kit` from `ac-dekking.mjs` to `conflictmarkers.mjs`, with `codeowners.mjs` → `.github/CODEOWNERS` | 23 | 286 | 0 | main session; tester for the test edits of K2 and K3 | A |
| part I | `scripts/kit` from `depcruise.mjs` to `migratie-volgorde.mjs` | 24 | 195 | 0 | main session; tester for the test edits of K2 and K3 | A |
| part J | `scripts/kit` from `new-resource.mjs` to the end, with `scripts/kit/templates/*.tmpl` except `spec.md.tmpl` | 24 + 6 | 419 + ≈ 15 lines | 0 | main session; tester for the test edits of K2 and K3 | A |
| part K | role gate: `rails/hooks/lib/rolhek*.mjs` | 2 | 174 | 0 | main session; tester for the test edits of K2 and K3 | A |
| part L | the other `rails/hooks`, `rails/eslint`, `.claude/hooks` | 19 | 123 | 0 | main session; tester for the test edits of K2 and K3 | A |
| part M | `test/hooks` up to and including the boundary (D6) | 54 | 575 | 797 | tester | A, K, L |
| part N | `test/hooks` after the boundary | 62 | 760 | 872 | tester | A, K, L |
| part O | `test/rails` up to and including the boundary, without `test/rails/fixtures/` | 89 | 1279 | 1009 | tester | A, H, I, J, L |
| part P | `test/rails` after the boundary, without `test/rails/fixtures/` | 94 | 813 | 1018 | tester | A, H, I, J, L |
| part Q | `test/scripts` with `test/scripts/helpers` up to and including the boundary, without `test/scripts/fixtures/` | 84 | 1080 | 879 | tester | A, H, I, J, V |
| part R | `test/scripts` after the boundary | 54 | 602 | 659 | tester | A, H, I, J, V |
| part S | `test/security`, `test/api` | 43 | 420 | 522 | tester | A, D, E, F, G |
| part T | the other `test/` directories | 94 | 269 | 534 | tester; main session for `test/setup` | A and the writer parts its fixture names (D12) |
| part U | `e2e` | 43 | 341 | 119 | tester | A, B, `ui-language` deel D |
| part V | config, CI and shell: root config, `scripts/*.sh`, `scripts/*.mjs`, `scripts/db`, `db/init`, `.github/workflows` | 14 code + ≈ 20 other | 156 + ≈ 150 lines | 0 | main session; tester for the test edits of K2 and K3 | A |
| part W | `db/tests` (pgTAP descriptions; comments inside dollar-quoted bodies) | 22 | 1278 | — | tester | A |
| part X | `test/rails/fixtures/` (strings and the comments phase 5 left there) | 33 | 39 + 13 comment units, 37 comment lines | 0 | main session | A, O, P |
| part Y | spec templates: `docs/specs/_template.md`, `docs/specs/_mini.md`, `scripts/kit/templates/spec.md.tmpl` and the tests that pin them | 3 | — | — | main session; tests by a tester | spec; owner approval (OV-1) |
| part Z | `docs/adr/_template.md`, `docs/ontwerp/_template.md`, `.github/pull_request_template.md`, the visible text of `.github/ISSUE_TEMPLATE/leerpunt.yml` | 4 | — | — | main session; tests by a tester | spec; owner approval (OV-1) |

Parts F and G split 95 files, 587 strings and 603 test names of `src/core/api` outside `auth` and `db` (≈: split by
estimate along the phase 5 split); part V's `#`-file strings and part J's `.tmpl` lines are counted exactly by part A's
extractor. The `string` totals add up to 10305 of the 10930 units; the other 625 are the UI text of D9 (610), the
generated snapshot (14) and `.claude/gates.json` (1, a config value, risk map item 5).

Route and classification (the main session names it in each PR, the reviewer checks it):

- This spec: its own PR with this file and the plan lines of phase 6 (Test plan); owner merge.
- Every part: full route; a whole-area translation is no limited fix (R-WORK-03), and every part adds a test, so the
  owner merges every part (`test/**`: merge `eigenaar`).
- Part A changes gates (`scripts/kit/invariance*.mjs`, `scripts/kit/check-language.mjs`; write `voorReview`, decision
  `eigenaar`): risk work. A tester on Opus writes the red tests first; the main session writes the code; the owner
  approves the baseline handling of D3 with the merge.
- Critical work (R-WORK-05) and risk work: parts E (`src/core/api/auth/**`, `src/core/api/db/**`), H, I, J (they hold
  `scripts/kit` files with decision `besluit-pr`, `.claude/gates.json:84-91`: `check-roadmap.mjs` (H; part H also
  regenerates `.github/CODEOWNERS` from `codeowners.mjs`, a `.github/**` path with decision `besluit-pr`); `github-evidence.mjs`, `gates.mjs` (I); `pr-log.mjs`, `pr-merge.mjs`,
  `pr-resolve.mjs`, `pr-verify.mjs`, `status-git.mjs` (J)), K, L (`rails/hooks/**`, `.claude/hooks/**`), V
  (`.github/**`, `db/init/**`) and Z (`.github/**`). The owner approves the PR; in the template spec and build are one
  PR, so no decision PR. A part whose K1 commit expands a reader on a `besluit-pr` path (for example part V changing
  `rails/hooks/lib/werkstraat.mjs`) is critical for that reason too, and its PR says so.
- Part Y: full route with owner approval of the templates (the plan); `docs/specs/_template.md` has decision
  `eigenaar`. Every other part: full route, not risk work; its part test is still written first by a tester on Opus.
- Whoever writes a path runs `node scripts/kit/feiten.mjs pad <pad>` for it first.

Path facts (`node scripts/kit/feiten.mjs pad <pad>` at 34de58c):

| Path | Write | Decision | Merge |
|---|---|---|---|
| `src/web/**`, `src/shared/**`, `src/api/**` | `vrij` | `agent` | main session |
| `src/core/**` | `gate` | `eigenaar`; `besluit-pr` for `src/core/api/auth/**`, `src/core/api/db/**` | owner |
| `scripts/**` | `voorReview` | `eigenaar`; `besluit-pr` for the kit files named above | owner |
| `rails/**` | `voorReview` | `besluit-pr` for `rails/hooks/**` | owner |
| `.github/**` | `altijdVragen` | `besluit-pr` | owner |
| `.claude/hooks/**` | self-loading (the role gate refuses even `feiten.mjs pad` on it) | `besluit-pr` | owner |
| `test/**`, `**/*.test.*`, `e2e/**`, `db/tests/**`, `test/rails/fixtures/**` | `gate` | `eigenaar` | owner |
| `docs/specs/_template.md`, `docs/specs/_mini.md` | `gate` | `eigenaar` | owner |
| `docs/adr/_template.md` | `gate` | `besluit-pr` | owner |
| `docs/ontwerp/_template.md` | `vrij` | `eigenaar` | owner |

## Roles and who sees what

n/a — developer-facing strings, test names and templates; no app role, permission or route changes, and no text a user
of an app sees (D9). Role-gate refusals change text, not verdict (K3, AC-17).

## Data changes (with grants)

n/a — no table, migration or grant. `db/tests` changes only in pgTAP descriptions and comments (part W); a pgTAP
expectation of a database message is `other-track` until the Database spec deel A translates the message (ADR 0117).
`db/migrations/` and `db/schema.snapshot.sql` are not touched. Repository files: the fixtures
`test/scripts/fixtures/english-conversion/strings/<part>.json` (D5).

## Routes and error codes

n/a — no API route, permission or error code. The API keeps answering `{ code, requestId }` only (R-SEC-02); Better
Auth messages and thrown developer errors change text, not codes.

## Integration

n/a — no external service. GitHub text keeps working through the bilingual readers of phase 2 (K4).

## Copy the shape of

- `scripts/kit/invariance.mjs` — `KINDS` and `contentCheck`: part A adds the kind `strings`; the line shape
  `<sha> <file> <check>: …` stays.
- `scripts/kit/invariance-tokens.mjs` — `lex`, `isTestName` and `tokenCompare`: the `test-names` kind lets only the
  text of a test name change; `strings` widens that to every string literal and regex body (rule 1).
- `scripts/kit/invariance-checks.mjs` — `bucketCompare`: the reference buckets rule 2 compares per literal.
- `scripts/kit/check-language.mjs` — `extractUnits` and `readable`: the place where part A adds `string` units for the
  `#` files and templates (rule 6).
- `test/scripts/invariance-cli.test.ts` — the temporary-repo cases of AC-31 of spec `english-conversion-tools`, the
  shape of the cases of rules 4 and 5.

## Reuse and UX

- Existing components: n/a — no UI. Reused modules: `scripts/kit/invariance-checks.mjs` (`bucketCompare`),
  `scripts/kit/rename-map.mjs` (`rid-prefix` entries), `scripts/kit/language-detector.mjs` (`isDutch`,
  `readParserKeywords`), `.kit/parser-dutch-words.json` (the Dutch word list of the recall check), `rails/hooks/lib/ac-dekking.mjs`
  (`AC_ID`, `heelWoord`) and `scripts/kit/template-release.mjs` (`inTemplate`) in the part helper.
- States per screen: n/a — no screen. Exit codes of the CLIs do not change.
- Focus order and keyboard: n/a — no UI.
- Visible text, part A, in English and verbatim; the line shape of `check:invariance` stays `<sha> <file> <check>: …`:
  - a token outside a literal changed: `A4: <the token difference as today>`
  - a reference in a literal changed: `A4: string references: <the first line of bucketCompare>`
  - a placeholder changed: `A4: placeholder changed: "<old>" -> "<new>"`
  - a symbol or tool prefix changed: `A4: symbol or prefix changed: "<old>" -> "<new>"`
  - regex flags changed: `A4: regex flags changed: "<old>" -> "<new>"`
  - JSX text under `strings`: `A4: JSX text is UI text (spec ui-language)`
  - `pnpm check:language --units <file>`: one line per unit, `<line> <kind> <dutch|-> <text>`.

Check rules, part A:

1. Kind `strings`: A4 compares the token stream of a code file (`.ts .tsx .mts .cts .js .jsx .mjs .cjs`) where the text
   of each string literal, no-substitution template, template head, middle and tail, test name and regex body may
   change; every other token, the `${…}` boundaries and their expressions, the regex flags and JSX text stay
   byte-equal. Two Prettier side effects of a literal's new length or content are no change: a trailing comma
   directly before `)`, `]` or `}` counts as absent on both sides (a comma that ends an array hole, `[a,,]` or `[,]`,
   stays), and the delimiter of a plain string literal (`'…'` or `"…"`) is free; a switch to or from a template
   literal stays red (`scripts/kit/invariance-tokens.mjs`, `withoutTrailingCommas`). A `.json` file: values may change, keys and structure stay. A `.sql` file: quoted literals may change,
   dollar-quoted bodies are compared as text with their comments removed by the scanner of phase 5. The `#` files of
   phase 5 rule 2: quoted values and the argument text of `echo` and `printf` may change, commands, keys and options
   stay; a here-document body and an empty gap beside a shell expansion stay code, and a YAML value (quoted, plain
   or block) may change only where its path makes it prose: in an issue form under `name`, `description`, `label`,
   `placeholder`, `title`, `about`, `value` or as an item under `options`, elsewhere a step `name` or a `description`
   (a job name is a check name and stays). Any other file type, `.tmpl` and `.md` included, is red with `strings: no check for this file type`; template
   translations use the exception of D4.
2. Per changed literal: `bucketCompare` over its old and new text is empty (AC ids, R-ids with the prefixes in state
   `both` or `new-only`, ADR numbers, paths, URLs, code spans, numbers with their unit), the placeholders are equal in
   order, the symbols `✓ ✗ → ⚠` are equal as a multiset, a leading tool prefix of D11 (`rolhek:` or a `package.json` script
   name with `:`) is byte-equal, and
   `spec <namespace>` references are equal with `deel <x>` read as `part <x>`; a one-word namespace counts when it is
   the file name of a spec in `docs/template/specs` or `docs/specs` (`spec privacy`) or is followed by `deel`/`part <x>`.
3. `test-names` stays as it is; a `strings` commit may change test names too, so a part needs one kind (`--one-kind`).
4. Runs (lesson #1290): consecutive first-parent commits with the same trailer kind are judged as one change, from the
   parent of the first to the last; a commit of another kind or a merge commit ends the run. The trailer check per
   commit stays.
5. Clean merges (lesson #1183): a merge commit whose tree equals the tree of `git merge-tree --write-tree` of its two
   parents changes nothing beyond its parents, also when `git diff-tree --cc` prints a combined hunk for adjacent
   lines; a merge with any other tree stays red as AC-31 of spec `english-conversion-tools` says.
6. `extractUnits` yields `string` units for the `#` files of phase 5 rule 2 (quoted values, `echo` and `printf`
   arguments, here-document bodies; in YAML the scalar values, a `run:` body as shell) and for `.tmpl` files by the type
   their name carries before `.tmpl` (`spec.md.tmpl` as Markdown prose, `route.ts.tmpl` as code). `pnpm check:language
   --units <file>` prints the units of one file and exits 0; it reads only, so a tester may run it (lesson #1214).
7. The shared part helper `test/scripts/helpers/english-part.ts` takes the unit kinds (`string`, `testName`, or
   `comment`), the fixture directory, the AC id and the closed class set, and registers per part:
   a. no Dutch unit of those kinds outside the kept list in any listed file;
   b. every kept entry of `parsed-dutch`, `dutch-on-purpose` or `quote` still present; an entry of `ui-text` or
      `other-track` may be gone (released, D10);
   c. every namespaced AC id (`<ns>/AC-n`) a listed file named at the base still named as a whole word (`heelWoord`); a
      bare `AC-n` cannot be stored in the fixture (D5) and is guarded inside a changed literal by rule 2;
   d. coverage at the base (lessons #1298, #1220): `git ls-tree` of the area at `base`, each file read with
      `git show <base>:<file>`, gives exactly the listed files plus `deferred`; a file counts when it has a Dutch unit
      or a recall hit, a unit with a word of `.kit/parser-dutch-words.json` that `isDutch` misses (lesson #1259);
   e. recall at the head: no unit of a listed file holds such a word outside the kept list;
   f. each `deferred` entry names a reason and an AC id whose plan line in `docs/english-conversion.md` is unticked;
   g. when the base commit is missing (a shallow clone), the suite fails with a message that names
      `git fetch --unshallow`; it never skips.

## Acceptance criteria

Part A — tools

- **english-conversion-strings/AC-1** — Given a code file, when a commit with `Invariance: strings` changes only the
  text of string literals, template parts, test names and regex bodies, then `check:invariance` reports nothing; when
  it also changes a token outside a literal, a `${…}` boundary or expression, regex flags, or JSX text, then it reports
  an A4 difference for that file. Test: `test/scripts/invariance-strings.test.ts`
- **english-conversion-strings/AC-2** — Given a literal that holds an AC id, an R-id, an ADR number, a path, a URL, a
  code span, a number with a unit, a `%s` or `{name}` placeholder, a `✗` or `→`, a leading `rolhek:` or `check:invariance:` prefix, or a
  `spec <namespace>, deel <x>` reference, when a `strings` commit drops or changes one of them, then A4 reports
  `string references`, `placeholder changed` or `symbol or prefix changed`; the same literal translated with all of them
  kept, `deel X` written `part X`, `Gebruik:` written `Usage:`, or an R-id under its new name once its prefix is
  `both`, is green. Test: `test/scripts/invariance-strings.test.ts`
- **english-conversion-strings/AC-3** — Given a `.json`, a `.sql` and a `.sh` file, when a `strings` commit changes only
  their string values, then nothing is reported; a changed key, command, option or SQL token is reported; a `.md` or
  unknown file type is reported with `strings: no check for this file type`. Test:
  `test/scripts/invariance-strings.test.ts`
- **english-conversion-strings/AC-4** — Given a branch with a `strings` commit that drops a reference and a following
  `strings` commit that restores it, when the CLI runs on the range, then it exits 0; when the following commit
  restores it under a `none` commit, or the run's net difference changes a token, then it exits 1. Test:
  `test/scripts/invariance-runs.test.ts`
- **english-conversion-strings/AC-5** — Given a branch and a `main` that changed adjacent lines of one file, when the
  branch brings in `main` with a clean merge commit, then the CLI exits 0; a merge commit whose tree differs from the
  tree of `git merge-tree --write-tree` of its parents still exits 1 with
  `merge commit changes files beyond its parents`. Test: `test/scripts/invariance-merge.test.ts`
- **english-conversion-strings/AC-6** — Given a `.sh`, a `.yml` with a `run:` block and a `spec.md.tmpl`, when
  `extractUnits` reads them, then a Dutch `echo` argument, a Dutch YAML value, a Dutch string in the `run:` body and a
  Dutch heading of the template are units, and a Dutch value added to a changed `.sh` file is a finding of
  `checkLanguage`; `pnpm check:language --units <file>` prints one line per unit with kind, line and Dutch flag. Test:
  `test/scripts/check-language.test.ts`, `test/scripts/check-language-units.test.ts`
- **english-conversion-strings/AC-7** — Withdrawn by ADR 0132 (the part tests went). Was: Given a temporary repository with a base and a head and a fixture, when the
  shared part helper runs, then it is red for a Dutch `string` or `testName` unit outside the kept list, for a missing
  `quote` entry, for a lost AC id, for a file of the area with a Dutch unit or a recall hit at the base that is neither
  listed nor deferred, for a recall hit at the head, and for a deferred entry whose plan line is ticked; it is green for
  a released `ui-text` or `other-track` entry; and with the base commit missing it fails naming
  `git fetch --unshallow`. Test: `test/scripts/english-part.test.ts`

Parts B to X — translations

- **english-conversion-strings/AC-8** — Withdrawn by ADR 0132 (the part tests went). Was: Given the fixture of part B (D5), when the part test runs on the head, then the
  checks a to g of rule 7 hold for `string` and `testName` units; the test is red on the base. Test:
  `test/scripts/english-strings-b.test.ts` (new)
- **english-conversion-strings/AC-9** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part C. Test: `test/scripts/english-strings-c.test.ts`
  (new)
- **english-conversion-strings/AC-10** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part D. Test: `test/scripts/english-strings-d.test.ts`
- **english-conversion-strings/AC-11** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part E. Test: `test/scripts/english-strings-e.test.ts`
- **english-conversion-strings/AC-12** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part F. Test: `test/scripts/english-strings-f.test.ts`
- **english-conversion-strings/AC-13** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part G. Test: `test/scripts/english-strings-g.test.ts`
- **english-conversion-strings/AC-14** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part H, and `.github/CODEOWNERS` equals the output of
  `scripts/kit/codeowners.mjs` with its English header. Test: `test/scripts/english-strings-h.test.ts`
- **english-conversion-strings/AC-15** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part I. Test: `test/scripts/english-strings-i.test.ts`
- **english-conversion-strings/AC-16** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part J, and the generators write English: the skeleton of
  `pnpm new:resource` outside the UI keys, the fragment kinds and `soort:` words, app-init and the template-release
  section, each read back by its parser in a temporary copy; the golden hashes match the new output. Test:
  `test/scripts/english-strings-j.test.ts`
- **english-conversion-strings/AC-17** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part K, and A6: every case of the attack corpus
  (`test/hooks/role-gate-attack-corpus.ts`) is refused at the head by the same rule as at the base, the number of cases is
  not lower, and every `FRAGMENT` occurs in the refusal of its rule. Test: `test/scripts/english-strings-k.test.ts`
- **english-conversion-strings/AC-18** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part L. Test: `test/scripts/english-strings-l.test.ts`
- **english-conversion-strings/AC-19** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part M, and every listed file sorts at or before the
  `boundary` of fixture `comments/m.json` (D6). Test: `test/scripts/english-strings-m.test.ts`
- **english-conversion-strings/AC-20** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part N, and every listed file sorts after that boundary.
  Test: `test/scripts/english-strings-n.test.ts`
- **english-conversion-strings/AC-21** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-19 for part O and the boundary of `comments/o.json`. Test:
  `test/scripts/english-strings-o.test.ts`
- **english-conversion-strings/AC-22** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-20 for part P and the boundary of `comments/o.json`. Test:
  `test/scripts/english-strings-p.test.ts`
- **english-conversion-strings/AC-23** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-19 for part Q and the boundary of `comments/q.json`. Test:
  `test/scripts/english-strings-q.test.ts`
- **english-conversion-strings/AC-24** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-20 for part R and the boundary of `comments/q.json`. Test:
  `test/scripts/english-strings-r.test.ts`
- **english-conversion-strings/AC-25** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part S. Test: `test/scripts/english-strings-s.test.ts`
- **english-conversion-strings/AC-26** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part T. Test: `test/scripts/english-strings-t.test.ts`
- **english-conversion-strings/AC-27** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part U. Test: `test/scripts/english-strings-u.test.ts`
  (new)
- **english-conversion-strings/AC-28** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part V, with the `#`-file units of rule 6, and the
  session-start hook still folds a doctor run with the stack down into one line when `scripts/doctor.sh` writes its
  English "not reachable" line, and still when it writes the Dutch one (K1: `rails/hooks/lib/werkstraat.mjs` reads
  both). Test: `test/scripts/english-strings-v.test.ts`
- **english-conversion-strings/AC-29** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part W, with the `.sql` units of `db/tests`. Test:
  `test/scripts/english-strings-w.test.ts`
- **english-conversion-strings/AC-30** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-8 for part X, for `string` and `comment` units of
  `test/rails/fixtures/`, and every test that reads a changed fixture keeps its verdict. Test:
  `test/scripts/english-strings-x.test.ts`

Parts Y and Z — templates

- **english-conversion-strings/AC-31** — Withdrawn by ADR 0132 (the part tests went). Was: Given `docs/specs/_template.md`, `docs/specs/_mini.md` and
  `scripts/kit/templates/spec.md.tmpl`, when the part Y test reads them, then their `## ` headings are the English
  names of the concept `specHeading` in the order of `KOPPEN_VOL` and `KOPPEN_MINI`, they hold no Dutch prose unit, the
  front matter words are English, and a new spec with the English headings and one with the Dutch headings both pass
  `spec-koppen`; a spec missing one English heading is red. Test: `test/scripts/english-strings-y.test.ts`
- **english-conversion-strings/AC-32** — Withdrawn by ADR 0132 (the part tests went). Was: Given `pnpm new:resource <name>` in a temporary copy after part Y, when it
  writes `docs/specs/<name>.md`, then the spec has the English headings and `AC-n` lines with `Test:`, and
  `pnpm ratchet` (`spec-koppen`, `ac-toets`) reads it as a complete spec. Test: `test/scripts/english-strings-y.test.ts`
- **english-conversion-strings/AC-33** — Withdrawn by ADR 0132 (the part tests went). Was: Changed by spec leerpunt-bewijs-weg (the lesson-evidence script is gone). Given `docs/adr/_template.md`, `docs/ontwerp/_template.md` and
  `.github/pull_request_template.md`, when the part Z test reads them, then they hold no Dutch prose unit, and a PR body
  filled from the English PR template with a lesson section is read by `scripts/kit/leerpunt.mjs` with the same result as the Dutch body of the base. Test:
  `test/scripts/english-strings-z.test.ts`
- **english-conversion-strings/AC-34** — Withdrawn by ADR 0132 (the part tests went). Was: Given `.github/ISSUE_TEMPLATE/leerpunt.yml` at the head, when the part Z test
  renders a submission from it (each field label as a `### ` heading with a sample answer, the first option of each
  dropdown), then `scripts/kit/leerpunt-check.mjs` accepts it as a complete lesson with the same kind and place as the
  Dutch submission of the base; the form name, title prefix, descriptions, labels and options hold no Dutch unit; the
  file name and the applied label are unchanged (`leerpunt`, phase 8). Test: `test/scripts/english-strings-z.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Parsed literal whose reader reads English already | Only the writer changes; `parser-keywords --write` in the same commit (K1) | n/a |
| Parsed literal whose reader is Dutch only (`werkstraat.mjs:522` on `doctor.sh:83`) | The writer's part makes the reader read both and switches the writer in one commit, red fixture in both languages (K1, AC-28) | n/a |
| Assertion that pins a message in another part's area | Changed by the writer's part in the writer's commit, same matcher and span (K2) | n/a |
| Assertion that pins a whole Dutch sentence | Pins the whole English sentence; never shortened to a key word (A3) | n/a |
| Role-gate refusal quoted in a doc | The doc changes in a `none` commit of part K (D12) | n/a |
| Identifier, key or path inside a string (`'sqlstate|melding'`) | Kept as `other-track`, owner `phase-7` or `phase-8` (D10) | n/a |
| UI text or a selector of it in a test | Kept as `ui-text`; spec `ui-language` deel D moves it; the entry is then released (D9, D10) | n/a |
| pgTAP expectation of a database message | Kept as `other-track`, owner `database`, until Database deel A | n/a |
| AC id in a test name | Whole literal, never `${…}` (D13, rule 2) | n/a |
| Test name that keys a snapshot | Changed with its `.snap` key line in one commit (D13) | n/a |
| Number with a decimal comma in a message | Byte-equal; a separator change is its own `none` commit (D11) | n/a |
| Dutch input of a test about Dutch (detector, bilingual readers) | Kept as `dutch-on-purpose`; new Dutch samples go in a fixture (D14) | n/a |
| Generator output pinned by a golden hash | Hash updated in the generator's commit with the R-TEST-02 reason (K5) | n/a |
| Translation of a `.tmpl` or Markdown template | Own `Invariance: none` commit with the template and exactly its pins (golden hash, heading pins, reader tests), proven by the part test and `check:new-resource` (D4 exception); the `.yml` issue form goes in a `strings` commit, or in the template group when its pins include Markdown (D4) | n/a |
| Toolchain issue open with a Dutch title | Still found: the title reader reads both (K4) | n/a |
| Label `leerpunt` or issue-form file name | Unchanged until phase 8 | n/a |
| A slip in a `strings` commit after push | Fixed forward in a following `strings` commit (rule 4) | n/a |
| Clean merge of `main` touching adjacent plan lines | Accepted (rule 5) | n/a |
| A file the detector misses at the base | Listed through the recall check (rule 7d) | n/a |
| A file the part cannot translate | `deferred` with reason and an unticked plan line of its own AC (D17) | n/a |
| Generated file (`db/schema.snapshot.sql`, `.github/CODEOWNERS`, `pnpm-lock.yaml`) | Never edited by hand; regenerated from its source when the source changes (K5) | n/a |
| Line length or function length after a translation | Prettier wraps code; a function over its limit (R-CODE-02) gets a shorter text, never a suppression | n/a |
| Runner host file (`scripts/runner.sh` and the other host files of R-RUNNER-03) | A string change is a host change: part V proves it with CI (`pnpm pr:verify`) | n/a |
| A false positive of the detector on English text | Reported to the owner; no `isDutch` change in a translation part | n/a |

## Also affects

- `pnpm ratchet`: `parser-keywords` (K1), `ac-toets`, `ac-tekst` (check-docs rule 20, D13), `glossary`, `old-rids`, `check-language`
  in shadow run on every part and stay green; part A changes `scripts/kit/invariance.mjs`,
  `scripts/kit/invariance-tokens.mjs`, `scripts/kit/check-language.mjs` and adds `test/scripts/helpers/english-part.ts`.
- `test/scripts/expand-kit.test.ts` and its golden fixture (part J, part Y), `test/scripts/spec-headings.test.ts`,
  `test/scripts/new-resource-spec-form.test.ts`, `test/scripts/check-docs-mini.test.ts` (part Y),
  `test/docs/document-integrity.test.ts`, `test/rails/adopt-design-skill.test.ts`, `test/rails/spec-and-build.test.ts`,
  `test/rails/deliver-skill-text.test.ts`, `test/rails/learning-loop-revised.test.ts`, `test/rails/behavior-baseline.test.ts`,
  `test/scripts/expand-github.test.ts`, `test/scripts/lesson-template.test.ts`, `test/scripts/lesson-check.test.ts`
  (part Z): changed with the reason in the PR (R-TEST-02), each named.
- `check:new-resource` (part J, part Y), `pnpm test:db` (part W), `pnpm ui:check` (parts B, C, U), `pnpm pr:verify` for
  host files (part V); `pnpm lint` and `pnpm typecheck` for every part.
- `docs/english-conversion.md`: this spec's PR adds the spec line and one unticked line per part under phase 6; each part
  ticks its line with its test file; the last part ticks the phase boxes.
- `docs/glossary.md`: proposed rows only for new terms (D15).
- `docs/template-changelog.d/`: one fragment each for part J (generator output), part Y and part Z (templates).
- This spec: each part's PR edits it once, to drop `(new)` behind its own AC's `Test:` paths.
- Not touched: `.claude/settings.json`, `.claude/gates.json`, `.claude/agents/**`, `.claude/skills/**`,
  `package.json` (`--units` is a flag of the existing `pnpm check:language`), `.kit/rename-map.json`, `.kit/baseline.json`, `db/migrations/**`.
- `check:migrations`, `check:secdef`, `test/security/resources.ts`, permission tests: n/a — no migration, route or
  permission.

## Out of scope

- UI text (D9): spec `ui-language`. API contract names: plan section "API contracts". Database names and messages:
  spec `english-conversion-database`. Identifiers: phase 7. File names, script, skill, label and job names: phase 8.
- Removing the Dutch form from any reader, and making `check:language` strict: phase 9.
- Committed migrations, merged changelog fragments, `docs/normen-vervallen.md` rows, `docs/reviews/`,
  `docs/roadmap-archief.md` and the excepted fixtures under `test/scripts/fixtures/english-conversion/`.
- Config keys and values (`.claude/gates.json`, `.kit/*.json`) and CLI flags: risk map items 5 and 6, renamed with phase 8.
- Machine translation without review; running `check:invariance` in a hook or CI job (lesson #1180; D4 names the manual
  step).

## Test plan

- This spec lands in its own PR (spec review, owner merge) with the plan lines of phase 6.
- Part A: the tester's red tests first (AC-1 to AC-7), then the change by the main session; `pnpm test:unit`,
  `pnpm ratchet`, `pnpm lint` green; the PR pastes the `pnpm check:language` totals before and after (D3).
- Each translation part, in the PR body: the base SHA and counts of its fixture; the invariance output (D4); the
  `pnpm check:language` totals before and after, with no directory up and the part's directories down; the kept list
  per class; the searches of D12 with their hits and what changed; every K1 reader expanded and every K2 assertion
  changed, each in the writer's commit; the ACs of other specs whose test files changed (D12); the model of every spawn
  (D1); the spec edit that drops `(new)`.
- The red proof of each part test is on the real base (rule 7d), not only on synthetic input (lesson #1220).
- Runner and CI evidence, not a part test: part W runs `pnpm test:db`; parts B, C and U run `pnpm ui:check`; part V shows
  green CI for the workflows it touched and `pnpm pr:verify` for runner host files; part J shows `check:new-resource`
  green.
- The reviewer reads the Dutch base and the English head side by side, checks D11, the kept list and the reader pairs
  of D8, and may split a large part over several runs with one bundled verdict.
- Parts Y and Z: the owner approves the templates in the PR (OV-1); the reviewer checks the English headings against
  the concept `specHeading` and that Dutch specs, ADRs, PR bodies and lesson issues written before stay valid.

## Open questions

- **OV-1** — Templates need owner approval (plan, phase 6). Recommendation: the owner approves each template in the PR of
  part Y and part Z, not in this spec; this spec fixes only the rule (D16): the English names of `specHeading` for the
  spec headings, English guidance text, readers that keep reading both languages, and a changelog fragment for apps.
- **OV-2** — Order against spec `ui-language`. Recommendation: parts B, C and U start after its deel D (its OV-3); the
  other parts do not wait, and their `ui-text` entries are released when deel D moves the texts (D10).
- **OV-3** — Spelling. Decided by the owner on 2026-12-08: American (D15); the glossary intro records it, the reviewer
  checks it.
