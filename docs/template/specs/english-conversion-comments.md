---
status: proposed
namespace: english-conversion-comments
---

# English conversion, phase 5: comments

## Goal

Translate every Dutch comment in the repository to English without changing a token of code, a directive, a reference
or a test, so that the code reads in one language before phase 6 translates its strings (ADR 0116, plan
`docs/english-conversion.md`, "Phase 5 — comments"). Part A first gives the invariance proof (A4) and the language check
(D1) the file types they cannot see today; then one area per PR translates.

Facts at `origin/main` on 2026-12-07 (Dutch comment units: `extractUnits` and `isDutch` with the parser keywords masked,
the `EXCEPTIONS` of `scripts/kit/check-language.mjs` skipped; a JSDoc block is one unit):

- Code files: 1202 files, 10071 units, 14203 lines. Largest areas: `scripts/kit` 1667, `rails/hooks/lib` 831,
  `test/rails` 1245, `test/scripts` 1140, `test/hooks` 1062, `src/core/api` 1197.
- Other files, by a line scan, because no tool reads their comments yet: `db/tests` 23 files / 524 lines (pgTAP),
  `.github/workflows` 8 / 85, shell scripts in `scripts/` 10 / 196, root config 10 / 63, `db/init` 2 / 17,
  `db/docker` 1 / 2; CSS and HTML comment openings (`/*`, `<!--`): `src/core/web/styles` 4 files / 25,
  `src/web/styles` 2 / 5, `src/web/index.html` 1, `e2e/fixtures` 6 `.css` / 6 and 1 `.html` / 1 (their Dutch units are
  counted by part A).
- The file types come from `git ls-files` grouped by extension: `.ts` 1081, `.md` 502, `.json` 304, `.tsx` 260, `.mjs`
  161, `.sql` 131, `.fixture` 54, `.txt` 32, `.yml` 12, `.css` 12, `.sh` 11, `.js` 6, `.toml` 4, `.yaml` 3, `.svg` 3,
  `.html` 2, `.snap` 2, and single `.tpl`, `.conf`, `.env`, `.example` and dotfiles (`.gitignore`, `.gitattributes`,
  `.dockerignore`, `.prettierignore`, `.editorconfig`) plus `Dockerfile`s. The `.svg` files hold no comment; `.fixture`,
  `.txt`, `.snap` and `.tpl` are test data or templates (Out of scope).
- `scripts/kit/invariance.mjs` (`contentCheck`): under kind `comments` only code files (`.ts .tsx .mts .cts .js .jsx .mjs
  .cjs`) get the A4 token check; every other file is red with `no check for this file type`. So a `.sql`, `.yml`,
  `.sh`, `.toml` or dotfile comment cannot be translated under the trailer today.
- `scripts/kit/check-language.mjs` (`extractUnits`): comments are units only for code files; `.sql` yields only string
  literals, `.yml`, `.sh` and `.toml` yield nothing. A translation there would not lower the count, and D2 cannot see
  those comments.
- A4 already keeps the directive comments of `DIRECTIVE` in `scripts/kit/invariance-tokens.mjs` (`@ts-*`,
  `eslint-disable/enable*` with its rule list, `prettier-ignore`, istanbul/c8/v8 ignore) tied to the next token. It does
  not see what a comment says: a dropped AC id or a changed JSDoc type passes it.

Decisions:

- D0 the owner asked for the best and most future-proof option for every choice this spec makes; D13 to D15 follow
  from it and the owner confirms them with the merge of this spec.
- D1 owner decision, 2026-12-07 — models: the translator role of the build parts runs on the Sonnet model; the main
  session, the reviewer, the architect and the tester stay on Opus. Part B is the pilot on Sonnet; the main session
  compares it with phase 4 (D7) before any other part runs its translator on Sonnet.
- D2 part A, tools, first: it extends A4 and the language check (Reuse and UX, "Check rules") so that every comment this
  phase translates is proven by machine. Every translation part merges after part A; a part may be built in parallel
  with part A, but pastes the invariance output of part A's checks, run after bringing in `origin/main` with a merge
  commit. Parts H and I hold files part A edits (`check-language.mjs`, `ac-tekst.mjs`, `invariance*.mjs`) and start
  only after part A merged.
- D3 language-check baseline: `check:language` keeps no stored count; its shadow runner (`checkLanguage`) counts each
  changed file at the base and at the head with the extractor of the head. Part A's new extractor therefore raises no
  directory by itself: an unchanged file is not counted, and a changed file is counted on both sides with the same
  extractor. The totals of `pnpm check:language` (`perDirectory`) do rise once, by the newly counted `comment` units of
  `.sql` and `#` files; part A pastes the totals before and after per directory in its PR, names the rise as the new
  kind, and adds no exception, no baseline key and no shadow-mode change. The owner approves this with the merge of
  part A. From part A on, every translation PR lowers the count of the directories it touches (plan criterion D1) and
  raises none.
- D4 invariance per translation PR: only comments change, in one or more commits with the trailer
  `Invariance: comments`; the part test, its fixture and any changed test of D11 go in commits with `Invariance: none`.
  The PR body pastes `pnpm check:invariance <base>..HEAD --require-trailer --one-kind` and its green output, and A2
  (test inventory per file) is green because no test call changes.
- D5 parts: one PR per part (table below), one area each. Each part fixes its file list at its own base: the part's
  fixture `test/scripts/fixtures/english-conversion/comments/<part>.json` holds `git ls-files` of its area at the
  merge-base, filtered to the files with at least one Dutch comment unit, and the base SHA; the PR names that SHA. A
  file added after that base is in no part (new code is written in English, ADR 0116 point 2; phase 9 covers it); a
  listed file that a later PR removes leaves the fixture in that PR, with the reason (R-TEST-02). Parts run in parallel
  except where "Depends on" says otherwise; each later PR brings in `origin/main` with a merge commit, never a rebase,
  and gets a fixdiff review.
- D6 pairs: parts M and N, O and P, Q and R split one directory in byte order of file names (`LC_ALL=C`). The first
  part of each pair (M, O, Q) always starts first and fixes the boundary at its base: the first file at which the
  cumulative Dutch comment units reach half of the directory's total; that file is the last file of the first part.
  The first part writes the boundary file name into its own fixture (field `boundary`) and into both plan lines in its
  PR; the second part (N, P, R) starts after the first merged, reads the boundary from the first part's fixture, and
  lists every file of the directory after it at its own base.
- D7 pilot and comparison: part B (`src/web`, 433 units in 116 files: `.ts` and `.tsx` with JSX comments, colocated
  tests with one change-marker line, no protected file, no directive the tools parse beyond `eslint-disable`). The
  translator of part B runs on Sonnet. After its merge the main session reads `pnpm meting --pr-tabel --branch <branch>`
  for part B and for the merged developer-translated parts of phase 4 (deel O, P, Q, U, V, W: the merged parts that a
  developer translated without a spec-form step; deel R is one file, deel S writes summaries and keeps the Dutch
  body, so neither is a whole-area translation, and deel T is not merged), and takes the two rows
  `Reviewrondes` and `CI-rood`. Part B is worse when its review rounds exceed the median of the comparators, or its CI
  red exceeds their median, or the reviewer reports a meaning change (a translation that says something else) as a
  blocking finding. A comparator whose row is `onbekend` drops out; with fewer than three comparators left the main
  session asks the owner before going on. Not worse: the translator of the remaining parts runs on Sonnet. Worse: the
  remaining parts run their translator on Opus; the main session informs the owner in the PR of the next part with the
  numbers. After the switch, a part whose review reaches round 3 (R-WORK-11) also moves the remaining parts back to
  Opus, with the same report. Known bias: the comparators translated Markdown, where B1 and B2 catch more than A4
  catches in code, and part B is code; the main session names this bias next to the numbers, and a borderline result
  (equal to the median) counts as not worse.
- D8 who translates, by what the role gate allows (`feiten.mjs pad`):
  - a code path the developer may write (`src/**` outside tests): a developer spawn, the translator;
  - an existing test file (`**/*.test.*`, `e2e/**`, `db/tests/**`, helpers under `test/`): a tester spawn, the
    translator, because the role gate refuses the developer every existing test (R-ROLE-01). The merge of this spec is
    the owner's approval (R-TEST-02, `.claude/agents/tester.md` point 5) for comment-only edits to existing tests,
    proven by A4 and A2; no assertion, test name or string changes in phase 5;
  - paths with write `voorReview` or `altijdVragen` (`scripts/**`, `rails/**`, `.github/**`, `db/init/**`), self-loading paths
    (`lefthook.yml`, `.claude/hooks/**`), fixtures and setup under `test/setup/` (R-ROLE-03) and the protected
    `.env.example` (R-SEC-05): the main session, the last two kinds and `.claude/hooks/**` with Edit and owner approval
    per change.
  - Deviation from D1, decided here: parts H to L and V (about 2750 units, 27 % of the code units) are translated by
    the main session on Opus, not by a Sonnet translator, because the role gate refuses every subagent on paths with
    write `voorReview` or `altijdVragen` (`rails/hooks/lib/rolhek.mjs:736-748`, the path table `paden` in
    `.claude/gates.json`). Known friction: every Edit of the main session on `scripts/**` and `rails/**` (about 115
    files) asks the owner. Mitigation: one Edit per file where possible, all comments of a file in one batch.
  - The model is set per spawn by the main session; no agent file changes (D1 is about the role, not the file). At this
    spec `.claude/agents/developer.md` has `model: inherit` and `.claude/agents/tester.md` has `model: sonnet`, so every
    spawn of the tester, the reviewer and the architect passes the model explicitly (`opus`), and every translator
    spawn passes `sonnet` or `opus` as D7 decided; each PR names the model of every spawn in its body.
- D9 the part test, per part, a new file `test/scripts/english-comments-<part>.test.ts`, written first by a tester on
  Opus and red on the base: for every file in the part's fixture, the head has no Dutch `comment` unit outside the
  part's kept list; every kept entry still exists in its file (no stale entry); and every AC id a listed file named at
  the base, stored in the fixture, is still named in that file (AC coverage, `rails/hooks/lib/ac-dekking.mjs`, reads
  any word in a test file, comments included). The kept list is in the fixture: one entry per unit, with file, exact
  text and one class of a closed set: `ui-text` (a comment that quotes a Dutch UI string and is Dutch only through
  it), `quote` (a comment that quotes a Dutch heading, message or doc text by name, which a later phase translates; not
  the reason of a directive, which is translated, D14), `dutch-on-purpose` (a comment that is a Dutch sample of a test about Dutch), `commented-code` (commented
  out code or a tag-only JSDoc unit that reads as Dutch solely because of types or names protected by D10).
  For example, part I records consecutive parameter tags without descriptions as `commented-code`. Translate
  descriptions and prose before a tag. When a part already filters out the verbatim tag fields before detection
  (part H), omit a tag-only unit from the kept list to avoid a stale entry. The reviewer checks each entry against its class.
- D10 verbatim in a comment (part A enforces the first five, the reviewer the rest): directives and pragmas (Reuse and
  UX, "Parsed comments"); AC ids, R-ids in their form on `main`, ADR numbers, spec namespaces; paths, URLs and code in
  backticks; JSDoc tags with their type and name (`@param {string} file`, `@returns`, `@type`, `@typedef`, `@see`);
  numbers; quoted UI strings and quoted names of Dutch headings or messages; `file:line` references.
- D11 tests that read a comment: a test that asserts on the text of a comment changes with the part that translates the
  comment, by the main session, marked `CHANGED (english-conversion-comments/AC-n)`, with its reason in the PR
  (R-TEST-02); an assertion keeps its matcher on an English key word, never on a whole sentence (A3). Found at this
  spec: `test/docs/role-gate-closed-docs.test.ts:44-52` reads the JSDoc block of `.claude/hooks/laden.mjs` that holds
  `timeout van 10 s` (part L). Each part searches again before it translates:
  `git grep -n -F -e '<file path>' -- test e2e` for its files, and runs the tests that read them.
- D12 glossary: the translator uses the frozen rows of `docs/glossary.md`; a term without a row goes into "Proposed
  terms" in the part's PR and the owner confirms it with the merge; no part uses a term that is still proposed (B4).
- D13 change markers (owner merge confirms, D0): `scripts/kit/ac-tekst.mjs` treats a marker line
  `GEWIJZIGD (<ns>/AC-n): …` as new when its text changes, which would turn check-docs rule 20 red on about 500 lines.
  Part A makes `ac-tekst` read a translated marker line as the same marker (Check rules, rule 5), as phase 4 deel A did
  for the changelog, and the lines are translated like any comment; leaving them Dutch would leave about 500 lines that
  plan criterion D2 would have to except.
- D14 directive reasons (owner merge confirms, D0): in `eslint-disable…` and `eslint-enable…` lines the directive and its
  rule list stay byte-equal, and the reason after `--` may change (Check rules, rule 3); ESLint does not read the
  reason, so it is prose and is translated. A4 already compares only the directive word and the rule list
  (`scripts/kit/invariance-tokens.mjs:133-135`), so this decision needs no tool change, only the pinning test AC-28.
- D15 file counts: the counts in the table are per area at the base of this spec and approximate; the code areas of the
  table hold about 1200 files and `test/rails/fixtures/` 12, against 1202 in the facts, because the rows come from
  counts at different directory depths and from estimates (≈). Each part counts exactly at its own base (D5).

| Part | Area | Files | Units | Translator | Depends on |
|---|---|---|---|---|---|
| part A | tools: A4 for `.sql`, `#`, `.css` and `.html` files, more directives, comment references, the change-marker rule, comment units in `check:language` | — | — | main session | spec |
| part B | `src/web` (pilot), with `src/web/styles/*.css` and `src/web/index.html` | 116 + 3 | 433 + CSS/HTML (6 comments) | developer, tester (Sonnet) | built in parallel with A, merges after A |
| part C | `src/core/web`, `src/core/shared`, with `src/core/web/styles/*.css` | 151 + 4 | 645 + CSS (25 comments) | developer, tester | A, B (D7) |
| part D | `src/shared`, `src/api` | 48 | 219 | developer, tester | A, B |
| part E | `src/core/api/auth`, `src/core/api/db` | 46 | 345 | developer, tester | A, B |
| part F | `src/core/api` root, `http`, `route`, `server` | 56 | 440 | developer, tester | A, B |
| part G | the other `src/core/api` directories (`dev`, `integrations`, `jobs`, `mail`, `obs`, `outbound`, `privacy`, `storage`) | 60 | 412 | developer, tester | A, B |
| part H | `scripts/kit` from `ac-dekking.mjs` to `conflictmarkers.mjs` | ≈ 23 | ≈ 557 | main session | A |
| part I | `scripts/kit` from `depcruise.mjs` to `migratie-volgorde.mjs` | ≈ 32 | ≈ 537 | main session | A |
| part J | `scripts/kit` from `new-resource.mjs` to the end | ≈ 26 | ≈ 573 | main session | A |
| part K | role gate: `rails/hooks/lib/rolhek*.mjs`, `shell.mjs`, `zelfladend.mjs`, `verse-main.mjs` | 7 | ≈ 511 | main session | A |
| part L | the other `rails/hooks/lib/*.mjs`, `rails/hooks/*.mjs`, `rails/eslint`, `.claude/hooks/*.mjs` | 34 | ≈ 419 | main session | A |
| part M | `test/hooks`, first half (D6) | ≈ 57 | ≈ 531 | tester | A, B |
| part N | `test/hooks`, second half | ≈ 57 | ≈ 531 | tester | A, B |
| part O | `test/rails`, first half, without `test/rails/fixtures/` | ≈ 87 | ≈ 623 | tester | A, B |
| part P | `test/rails`, second half, without `test/rails/fixtures/` | ≈ 87 | ≈ 622 | tester | A, B |
| part Q | `test/scripts` with `test/scripts/helpers`, first half, without `test/scripts/fixtures/` | ≈ 61 | ≈ 570 | tester | A, B |
| part R | `test/scripts`, second half | ≈ 60 | ≈ 570 | tester | A, B |
| part S | `test/security`, `test/api` | 36 | 533 | tester | A, B |
| part T | the other `test/` directories (`jobs`, `auth`, `ui`, `docs`, `datapad`, `integrations`, `setup`, `support`, `outbound`, `audit`, `isolatie`) | ≈ 100 | 596 | tester; main session for `test/setup` | A, B |
| part U | `e2e` with `e2e/support` and the `.css` and `.html` files of `e2e/fixtures`, and `db/tests` (pgTAP) | 43 + 7 + 23 | 237 + CSS/HTML (7 comments) + `db/tests` (524 comment lines), counted by part A | tester | A, B |
| part V | config, CI and shell: root config files, `scripts/*.sh`, `scripts/*.mjs`, `scripts/db`, `db/init`, `db/docker`, `.github/workflows`, `.github/ISSUE_TEMPLATE/leerpunt.yml` | 13 code + ≈ 33 other | 154 + ≈ 370 comment lines | main session | A |
| part V2 | `.env.example` (protected, R-SEC-05), deferred from part V because the main session could not read it there | 1 | 2 | main session, owner approval per change | V |

Units and files marked ≈ are estimated from comment lines per file (`scripts/kit`: 81 files with Dutch comments,
`rails/hooks/lib`: 28); each part counts exactly at its base and writes the count into
its PR and plan line. The code totals add up to 10058 of the 10071 units; the other 13 are in `test/rails/fixtures/`
(Out of scope).

Route and classification (the main session names it in each PR, the reviewer checks it):

- This spec: its own PR with this file and the plan lines of phase 5 (Test plan); owner merge.
- Every part: full route. A whole-area translation is no limited fix (R-WORK-03), and every part adds a test, so the
  owner merges every part (`test/**`: merge `eigenaar`).
- Part A changes gates (`scripts/kit/invariance*.mjs`, `scripts/kit/check-language.mjs`, `scripts/kit/ac-tekst.mjs`;
  write `voorReview`, decision `eigenaar`): risk work. A tester on Opus writes the red tests first against the current
  checks; the main session writes the code; the owner approves the baseline handling of D3 with the merge.
- Parts E, K, L and V touch paths with decision `besluit-pr` (`src/core/api/auth/**`, `src/core/api/db/**`,
  `rails/hooks/**`, `.claude/hooks/**`, `.github/**`, `db/init/**`) with code: critical work (R-WORK-05) and risk work; the owner approves the PR, in
  the template spec and build in one PR, so no decision PR. Parts H, I and J are critical too: they hold
  `scripts/kit` files with decision `besluit-pr` (`.claude/gates.json:84-91`): `check-roadmap.mjs` (H),
  `github-evidence.mjs`, `gates.mjs` (I), `pr-log.mjs`, `pr-merge.mjs`, `pr-resolve.mjs`, `pr-verify.mjs`,
  `status-git.mjs` (J). Every other part: full route, not risk work; the part test
  of D9 is still written first by a tester on Opus.
- Whoever writes a path runs `node scripts/kit/feiten.mjs pad <pad>` for it first; a path with decision `besluit-pr`
  outside the parts above makes that part critical too, and the PR says so.

Path facts (`node scripts/kit/feiten.mjs pad <pad>` at this spec):

| Path | Write | Decision | Merge |
|---|---|---|---|
| `src/web/**` | `vrij` | `agent` | main session |
| `src/core/**` | `gate` | `eigenaar`; `besluit-pr` for `src/core/api/auth/**`, `src/core/api/db/**` | owner |
| `scripts/**` | `voorReview` | `eigenaar` | owner |
| `scripts/kit/{check-roadmap,github-evidence,gates,pr-log,pr-merge,pr-resolve,pr-verify,status-git}.mjs` | `voorReview` | `besluit-pr` | owner |
| `rails/**` | `voorReview` | `besluit-pr` for `rails/hooks/**` | owner |
| `.github/**` | `altijdVragen` | `besluit-pr` | owner |
| `.claude/hooks/**` | `altijdVragen` | `besluit-pr` | owner |
| `db/init/**` | `voorReview` | `besluit-pr` | owner |
| `test/**`, `**/*.test.*`, `db/tests/**` | `gate` | `eigenaar` | owner |

## Roles and who sees what

n/a — developer-facing code comments; no app role and no data visible to users. No role-gate refusal or message
changes: phase 5 touches no string (A6 holds because A4 holds).

## Data changes (with grants)

n/a — no database table and no migration; `db/tests` and `db/init` change only in their comments (part U, part V), and
`db/migrations/` is not touched. Repository files: the fixtures
`test/scripts/fixtures/english-conversion/comments/<part>.json` (D5, D9); no key of `.kit/baseline.json` is added (D3).

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/invariance.mjs` — `contentCheck` and `fileLines`: part A adds the non-code file types under kind
  `comments`; the line shape `<sha> <file> A4: <difference>` stays.
- `scripts/kit/invariance-tokens.mjs` — `DIRECTIVE` and `tokenCompare`: the directive list part A extends, and the shape
  of a token difference.
- `scripts/kit/check-policies.mjs` — its SQL scanner after the tokenization of Postgres (`--` and nested `/* */`
  comments, quoted text and names, dollar quotes): part A reuses it to strip SQL comments.
- `scripts/kit/check-language.mjs` — `extractUnits` and `readable`: the place where part A adds `comment` units for the
  new file types.
- `scripts/kit/ac-tekst.mjs` — `markeringen` and `canonicalKop`: the change-marker rule of D13.
- `test/scripts/invariance-tokens.test.ts` — red and green cases of A4 in both directions, the shape of part A's cases.

## Reuse and UX

- Existing components: n/a — no UI. Reused modules: `scripts/kit/invariance-checks.mjs` (`bucketCompare` for the
  comment references), `scripts/kit/rename-map.mjs` (`rid-prefix` entries), `scripts/kit/language-detector.mjs`
  (`isDutch`, `readParserKeywords`), `scripts/kit/check-language.mjs` (`extractUnits`, `EXCEPTIONS`) and
  `rails/hooks/lib/ac-dekking.mjs` in the part tests.
- States per screen: n/a — no screen. Exit codes of the CLIs do not change.
- Focus order and keyboard: n/a — no UI.
- Visible text, part A, in English and verbatim; the line shape of `check:invariance` stays `<sha> <file> <check>: …`:
  - a changed directive: `A4: directive changed: "<old directive line>" -> "<new directive line>"`
  - a changed reference in a comment: `A4: comment references: <the first line of bucketCompare>`
  - a changed JSDoc tag: `A4: JSDoc tag changed: "<old tag>" -> "<new tag>"`
  - a file type with no check stays `<kind>: no check for this file type`.

Check rules, part A:

1. SQL (`.sql`): A4 compares the token stream after removing `--` comments and `/* */` comments (nested), never inside a
   quoted string, a quoted name or a dollar-quoted body. A line `-- migrate:up` or `-- migrate:down` with its options
   (`transaction:false`) is a directive.
2. `#` files: `.yml`, `.yaml`, `.sh`, `.toml`, `Dockerfile`, `.conf`, `.gitignore`, `.gitattributes`, `.dockerignore`,
   `.prettierignore`, `.editorconfig`, `.env.example` and `.git-blame-ignore-revs`. A `#` starts a comment at the start
   of a line or after whitespace, outside quotes; in shell also not inside `${#…}`, `$#` or a here-document body; in
   YAML not inside a quoted scalar or a block scalar, except the body of a `run:` block scalar, which is scanned as
   shell; in TOML not inside a string. Directives: `#!` on line 1, `# shellcheck …`, `# yaml-language-server: …`,
   `# syntax=` and `# escape=` at the top of a Dockerfile. A construct the scanner cannot place is a token
   (fail closed). Every other file type stays red under `comments`.
3. More directives in code: `@vitest-environment`, `@jsxImportSource`, `@jsx`, `/// <reference …/>` and the shebang
   join `DIRECTIVE`; each must stay byte-equal and before the same token. For `eslint-disable…` and `eslint-enable…`
   the compared part stays what A4 compares today (`invariance-tokens.mjs:133-135`): the directive word and its rule
   list, up to the first `--`; the reason after it may change, and adding, removing or reordering a rule, or dropping
   `--` so the reason joins the rule list, stays red (D14). Part A does not change this comparison; AC-28 pins it.
4. Comment references: per file, `bucketCompare` (B1) over the text of all comments at the base and at the head is
   empty, with the R-id prefixes in state `both` or `new-only`; and the JSDoc tags with their type and name are equal
   in order.
5. Change markers (D13): in `scripts/kit/ac-tekst.mjs`, a head marker line counts as the same marker as a base marker
   line in the same file when the following conditions hold. Each base marker covers one translation.
   - Keep the text before the marker word identical after trimming the line, including prose on that line. Changing
     the prefix of a mid-line marker makes it a new marker. The marker word itself may be in either language.
   - Keep the same nonempty set of AC ids inside the parentheses, spelling each id exactly as on the base.
     Translate the surrounding prose there, including words introducing an owner decision or an ADR point.
     Check these words by hand even when the detector reports nothing. Translate prose in markers without an AC
     id too. The English marker word requires an AC id for recognition by rule 20.
   - The language detector must recognize the base reason as Dutch and the head reason as English. It reads the
     reason after the closing parenthesis, including continuation lines. Rewording an already English reason does
     not qualify. Changing only the marker word leaves the canonical line unchanged.
   If a change counts as a new marker, follow check-docs rule 20. Use `AC text holds` only after verifying that
   the existing AC still describes the test. A4 treats the marker line as a comment like any other.
6. `check:language`: `extractUnits` yields one `comment` unit per comment block (a run of comment lines) for `.sql` and
   the `#` files of rule 2, by the same scanners, and `readable` reads those types.
7. CSS and HTML: in `.css`, A4 compares the token stream after removing `/* */` comments, never inside a quoted string
   or `url(…)`; in `.html`, after removing `<!-- -->` comments outside `<script>` and `<style>` bodies, whose comments
   follow the rules of code and CSS. `extractUnits` yields one `comment` unit per comment for both types.

Parsed comments found at this spec (each is verbatim unless named otherwise):

- Directives A4 keeps today: `eslint-disable*` / `eslint-enable*` with rule list, `@ts-expect-error`, `@ts-ignore`,
  `@ts-nocheck`, `@ts-check`, `prettier-ignore`, istanbul / c8 / v8 ignore. For an eslint directive A4 already
  compares only the directive word and the rule list before `--` (`scripts/kit/invariance-tokens.mjs:133-135`), so a
  translated `eslint-disable-next-line rule -- reason` is green today; the reason is translated (D14, rule 3, AC-28).
- Pragmas part A adds: `@vitest-environment` (`src/core/web/lib/theme-app.test.ts`), `@jsxImportSource`, shebangs,
  `-- migrate:up` / `-- migrate:down` (read by `scripts/kit/check-migrations.mjs:113`, `scripts/kit/check-secdef.mjs:119`;
  in `db/migrations/`, out of scope, and in `test/rails/fixtures/`, phase 6).
- The change marker `GEWIJZIGD (… <ns>/AC-n …)` / `CHANGED (…)` with `AC-tekst klopt` / `AC text holds`, read by
  `scripts/kit/ac-tekst.mjs:17-56` (check-docs rule 20) and listed in `rails/hooks/lib/bilingual.mjs:88`: about 500
  lines in 156 files under `test`, `e2e`, `src` and `db`; translated under rule 5 (D13).
- AC ids and test names in comments, read by the AC coverage (`rails/hooks/lib/ac-dekking.mjs`): verbatim (D9, D10).
- `.kit/parser-keywords.json` lists literals inside parser code, not comments; a comment that quotes such a literal
  keeps it verbatim (D10).
- A comment text read by a test: `.claude/hooks/laden.mjs` (D11).
- Not comments, but next to them: the header lines of `.github/CODEOWNERS` are generated from strings in
  `scripts/kit/codeowners.mjs:25-29` (phase 6); `.claude/settings.json` is strict JSON with no comment.

## Acceptance criteria

Part A — tools

- **english-conversion-comments/AC-1** — Given a `.sql` file, when a commit with `Invariance: comments` translates only
  its `--` and `/* */` comments, then `check:invariance` reports nothing; when it also changes a token, a `--` inside a
  quoted string, a comment-like text inside a dollar-quoted body, or a `-- migrate:down` line, then it reports an A4
  difference for that file. Test: `test/scripts/invariance-comments-files.test.ts`
- **english-conversion-comments/AC-2** — Given one sample of every file type of rule 2 (`.yml`, `.yaml`, `.sh`,
  `.toml`, `.conf`, `Dockerfile`, `.gitignore`, `.gitattributes`, `.dockerignore`, `.prettierignore`, `.editorconfig`,
  `.env.example`, `.git-blame-ignore-revs`), when a
  `comments` commit translates only their comments, then nothing is reported; a changed value, a changed `#` inside
  quotes, a here-document or a YAML block scalar outside `run:`, a changed comment-like line in a `run:` body that is
  shell code, a changed shebang, `# shellcheck` or `# yaml-language-server` line is reported; a `.json` or unknown
  file type is still reported with `comments: no check for this file type`. Test:
  `test/scripts/invariance-comments-files.test.ts`
- **english-conversion-comments/AC-3** — Given a code file, when a `comments` commit changes or moves a
  `@vitest-environment`, `@jsxImportSource` or `/// <reference` comment or a shebang, then A4 reports
  `directive changed`; translating a `{/* … */}` comment in JSX keeps A4 green, and removing its braces is red. Test:
  `test/scripts/invariance-tokens.test.ts`
- **english-conversion-comments/AC-4** — Given a code or `.sql` file whose comment names an AC id, an R-id, an ADR
  number, a path, a URL, a code span or a number, when a `comments` commit drops or changes one of them, or changes the
  type or name of a JSDoc tag, then A4 reports `comment references` or `JSDoc tag changed`; the same comment translated
  with all of them kept is green, and an R-id under its Dutch name on the base and its new name on the head is green
  once its prefix is `both`. Test: `test/scripts/invariance-comments-refs.test.ts`
- **english-conversion-comments/AC-5** — Given a branch that changes only the extractor, when `checkLanguage` runs, then
  it reports nothing; given a changed `.yml` or `.sql` file that gains a Dutch comment, then that file is a finding, and
  a file whose Dutch comment is translated is none. Test:
  `test/scripts/check-language.test.ts`
- **english-conversion-comments/AC-6** — Given a test file whose change-marker line `GEWIJZIGD (<ns>/AC-n): <Dutch
  reason>` is on the base, when a `comments` commit rewrites it as `CHANGED (<ns>/AC-n): <English reason>` or keeps
  `GEWIJZIGD` with the English reason, then `ac-tekst` reports no new marker; when the head line names another or an
  extra AC id, rewrites the Dutch reason into another Dutch reason, or rewrites an English reason, then it reports the
  new marker as today. Test: `test/rails/ac-text.test.ts`
- **english-conversion-comments/AC-28** — Given a code file with `// eslint-disable-next-line rule-a, rule-b -- <Dutch
  reason>`, when a `comments` commit translates only the reason, then A4 reports nothing; when it adds, removes or
  reorders a rule, changes the directive word, or drops ` -- ` so the reason joins the rule list, then A4 reports
  `directive changed`; the same holds for a `/* eslint-disable rule -- reason */` block. Test:
  `test/scripts/invariance-tokens.test.ts`
- **english-conversion-comments/AC-29** — Given a `.css` file and an `.html` file, when a `comments` commit translates
  only their `/* */` and `<!-- -->` comments, then A4 reports nothing; a changed declaration, a changed `/*` inside a
  quoted string or `url(…)`, or a changed `<!--` inside a `<script>` string is reported; and `extractUnits` yields one
  `comment` unit per comment of both types, so a Dutch comment added to a `.css` file is a finding of
  `checkLanguage`. Test: `test/scripts/invariance-comments-files.test.ts`, `test/scripts/check-language.test.ts`

Part B to V — translations

- **english-conversion-comments/AC-7** — Withdrawn by ADR 0132 (the part tests went). Was: Given the fixture of part B (its file list and base, D5), when the part test
  runs on the head, then no listed file has a Dutch `comment` unit outside the kept list, every kept entry is present
  with a class of D9, and every AC id a listed file named at the base is still named in it; the test is red on the
  base. Test: `test/scripts/english-comments-b.test.ts`
- **english-conversion-comments/AC-8** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part C. Test:
  `test/scripts/english-comments-c.test.ts`
- **english-conversion-comments/AC-9** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part D. Test:
  `test/scripts/english-comments-d.test.ts`
- **english-conversion-comments/AC-10** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part E. Test:
  `test/scripts/english-comments-e.test.ts`
- **english-conversion-comments/AC-11** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part F. Test:
  `test/scripts/english-comments-f.test.ts`
- **english-conversion-comments/AC-12** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part G. Test:
  `test/scripts/english-comments-g.test.ts`
- **english-conversion-comments/AC-13** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part H. Test:
  `test/scripts/english-comments-h.test.ts`
- **english-conversion-comments/AC-14** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part I. Test:
  `test/scripts/english-comments-i.test.ts`
- **english-conversion-comments/AC-15** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part J. Test:
  `test/scripts/english-comments-j.test.ts`
- **english-conversion-comments/AC-16** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part K. Test:
  `test/scripts/english-comments-k.test.ts`
- **english-conversion-comments/AC-17** — The docs test of the role gate finds the JSDoc block of
  `.claude/hooks/laden.mjs` by an English key word and its `onFailure: "block"` code span (D11). Test:
  `test/docs/role-gate-closed-docs.test.ts`
- **english-conversion-comments/AC-18** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part M, and its fixture holds the field `boundary` of D6:
  every listed file sorts at or before it, and the boundary is the first file at which the cumulative Dutch comment
  units of `test/hooks` at the part's base reach half of the total. Test: `test/scripts/english-comments-m.test.ts`
- **english-conversion-comments/AC-19** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part N, and every listed file sorts after the `boundary`
  of part M's fixture (D6). Test: `test/scripts/english-comments-n.test.ts`
- **english-conversion-comments/AC-20** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-18 for part O and `test/rails` without `test/rails/fixtures/`.
  Test: `test/scripts/english-comments-o.test.ts`
- **english-conversion-comments/AC-21** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-19 for part P after the `boundary` of part O's fixture. Test:
  `test/scripts/english-comments-p.test.ts`
- **english-conversion-comments/AC-22** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-18 for part Q and `test/scripts` with `test/scripts/helpers`,
  without `test/scripts/fixtures/`. Test: `test/scripts/english-comments-q.test.ts`
- **english-conversion-comments/AC-23** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-19 for part R after the `boundary` of part Q's fixture. Test:
  `test/scripts/english-comments-r.test.ts`
- **english-conversion-comments/AC-24** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part S. Test:
  `test/scripts/english-comments-s.test.ts`
- **english-conversion-comments/AC-25** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part T. Test:
  `test/scripts/english-comments-t.test.ts`
- **english-conversion-comments/AC-26** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part U, with the `db/tests`, `.css` and `.html` files
  counted by part A's extractor. Test: `test/scripts/english-comments-u.test.ts`
- **english-conversion-comments/AC-27** — Withdrawn by ADR 0132 (the part tests went). Was: The same as AC-7 for part V, with the non-code files counted by part A's
  extractor. Test: `test/scripts/english-comments-v.test.ts`
- **english-conversion-comments/AC-30** — Withdrawn by ADR 0132 (the part tests went). Was: Given `.env.example` at the base of part V2, when its comments are translated,
  then it has no Dutch `comment` unit, and the part V test no longer lists it in `DEFERRED`. Test:
  `test/scripts/english-comments-v2.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Comment inside JSX `{/* … */}` | Translated; braces and position stay (AC-3) | n/a |
| JSDoc with `@param {T} name` | Prose translated; tag, type and name byte-equal (AC-4) | n/a |
| Commented-out code | Not translated, kept with class `commented-code` (D9); removing it is no translation and is out of scope | n/a |
| URL, path, `file:line` or code span in a comment | Verbatim (D10, AC-4) | n/a |
| Dutch UI text quoted in a comment | Quote verbatim, the rest translated; a unit Dutch only through the quote is kept as `ui-text` | n/a |
| Comment that quotes a Dutch heading or message | Verbatim while its target is Dutch; kept as `quote`; the phase that translates the target updates it | n/a |
| Reason after ` -- ` in an `eslint-disable` or `eslint-enable` line | Translated; the directive and its rule list stay byte-equal (D14, AC-28) | n/a |
| Change-marker line `GEWIJZIGD (<ns>/AC-n): …` | Translated; ids byte-equal, the marker word may become `CHANGED` (D13, AC-6) | n/a |
| License or third-party header | Verbatim; none found at this spec | n/a |
| Generated file (`db/schema.snapshot.sql`, `.github/CODEOWNERS`, `pnpm-lock.yaml`, anything `feiten.mjs pad` calls generated) | Not edited (R-REPO-03); its generator's strings change in phase 6 | n/a |
| `eslint-suppressions.json` | JSON without comments; counts per file and rule do not change because no token changes | n/a |
| Prettier or line length after a translation | Rewrap the comment by hand within 120 columns; a function that grows past its line limit (R-CODE-02) gets a shorter comment, never a suppression or a raised limit | n/a |
| Runner host file (`scripts/runner.sh` and the other host files of R-RUNNER-03) | Comment change still counts as a host change: part V proves it with throwaway CI (`pnpm pr:verify`) | n/a |
| Self-loading or protected file (`lefthook.yml`, `.claude/hooks/**`, `.env.example`) | Main session with Edit and owner approval per change (D8) | n/a |
| A listed file the main session cannot read in its environment | Deferred to its own part with the reason, its own AC and an unticked plan line; the part test names it in `DEFERRED` (part V2) | n/a |
| The base of a part moved during its work | The fixture keeps its base SHA; a file added later is in no part, a removed file leaves the fixture with the reason (D5) | n/a |
| Two parts touch the same file (a test helper read by two halves) | The fixture of only one part lists it; the later PR resolves a conflict in its merge commit | n/a |
| A Dutch comment unit the detector misses or a false positive | A miss is translated anyway when the reviewer sees it; a false positive on English text is reported to the owner, no `isDutch` change in a translation part | n/a |

## Also affects

- `pnpm ratchet`: `ac-tekst` (rule 20, D13), `check-language` in shadow, `parser-keywords`, `glossary`, `old-rids` run
  on every part and stay green; part A changes `scripts/kit/invariance.mjs`, `scripts/kit/invariance-tokens.mjs`,
  `scripts/kit/check-language.mjs`, `scripts/kit/ac-tekst.mjs` and their tests.
- `docs/english-conversion.md`: this spec's PR adds the spec line and one unticked line per part under phase 5; each
  part ticks its line with its test file; the last part ticks the phase box.
- `docs/glossary.md`: proposed rows only for new terms (D12).
- This spec: each part's PR edits it once, to drop `(new)` behind its own AC's `Test:` path once that file exists
  (`ac-toets`); no other change to the spec in a part PR.
- Existing tests changed by the main session (D11): `test/docs/role-gate-closed-docs.test.ts` (part L); more only as
  found by the search of D11, each named in the PR.
- `pnpm test:db` runs for part U, `pnpm pr:verify` for part V (host files), `pnpm lint` and `pnpm typecheck` for every
  part.
- Not touched: `.claude/settings.json`, `.claude/gates.json`, `.claude/agents/**`, `.claude/skills/**`,
  `package.json`, `.kit/rename-map.json`, `.kit/baseline.json`, `db/migrations/**`.
- `check:migrations`, `check:secdef`, `test/security/resources.ts`, permission tests: n/a — no migration, route or
  permission.

## Out of scope

- Committed migrations (`db/migrations/`, immutable, R-DB-07) and merged changelog fragments
  (`docs/template-changelog.d/`, immutable): both stay excepted from the language check.
- Fixtures: `test/scripts/fixtures/english-conversion/` (Dutch on purpose, excepted), and `test/rails/fixtures/`
  (12 code files with 13 units and 30 other files with 37 comment lines): their comments are input of the checks they
  test (for example `down-comment.sql`, `comment-text-rls-off.sql`) and the role gate guards them as fixtures
  (R-ROLE-03), so they move to phase 6 with the other test data; none tests Dutch on purpose.
- String literals, test names, script output and the templates (`scripts/kit/templates/*.tmpl`, the spec, ADR and
  design templates, `.github/pull_request_template.md`): phase 6. Identifiers: phase 7. File names: phase 8.
  Markdown: phase 4. UI texts are string literals (phase 6 and the UI-language work), and the Dutch UI language set is
  a fixed exception of plan criterion D2, so no phase translates it.
- `.claude/settings.json` (strict JSON, no comment) and the agent and skill files (Markdown, phase 4 and phase 6).
- Machine translation without review; making `check:language` strict (phase 9).

## Test plan

- This spec lands in its own PR (spec review, owner merge) with the plan lines of phase 5.
- Part A: the tester's red tests first (AC-1 to AC-6, AC-29; AC-28 is a pinning test of today's behavior and may be
  green on the base), then the change by the main session; `pnpm test:unit`,
  `pnpm ratchet`, `pnpm lint` green; the PR pastes `pnpm check:language` totals before and after (D3).
- Part B (pilot): the measurement of D7 in the PR of the next part, with the decision Sonnet or Opus.
- Each translation part, in the PR body: the base SHA and file count of its fixture; the invariance output (D4); the
  `pnpm check:language` totals before and after, with no directory up and the part's directories down; the kept list
  per class; the tests changed by D11 with their reason; the model of every spawn (translator, tester, reviewer, D8);
  the spec edit that drops `(new)` behind the part's own AC.
- Runner and CI evidence, not a part test: part U runs `pnpm test:db` and every pgTAP file still passes; part V shows
  green CI for the workflows it touched, `pnpm pr:verify` for runner host files, the strict check `blame-ignore-revs`
  green (every SHA still commented), and `test/scripts/lesson-check.test.ts` green for the issue form.
- Known friction (D8): parts H to L and V ask the owner for each main-session Edit on `scripts/**` and `rails/**`
  (about 115 files); the main session batches all comments of a file into one Edit where possible.
- The reviewer reads the Dutch base and the English head side by side, checks D10 and the kept list, and may split a
  large part over several runs with one bundled verdict.
- Each PR after the first: fixdiff review after bringing in `origin/main`; each part ticks its plan line.

## Open questions

- **OV-1 ✅ decided** — Change-marker lines are translated; part A makes `ac-tekst` read a translated marker line as
  the same marker (D13, AC-6; owner instruction "best and most future-proof", the merge confirms).
- **OV-2 ✅ decided** — Models are set per spawn, no agent file changes; tester, reviewer and architect spawns pass
  `opus` explicitly because `tester.md` has `model: sonnet` (D8; the merge confirms).
- **OV-3 ✅ decided** — The reason after ` -- ` in an ESLint directive is translated; the directive and its rule list
  stay byte-equal (D14, AC-28; the merge confirms).
