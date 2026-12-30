---
status: proposed
namespace: english-conversion-rulebook
---

# English conversion, phase 3: rulebook

## Goal

Translate the rulebook (`docs/framework.md`, `AGENTS.md`, `CLAUDE.md`, `docs/dod.md`, `.claude/agents/*.md`,
`.claude/rules/*.md`, `.claude/skills/*/SKILL.md`) to English without changing a single norm, so that every agent reads
the same rules in English (ADR 0116, plan `docs/english-conversion.md`, "Phase 3 — rulebook"). Phase 2 made every parser
of these files bilingual (P1); phase 3 adds the one missing tool (B3: references keep resolving) and then translates.

Since phase 9 ([english-conversion-contract](english-conversion-contract.md)) this spec is a record of work that is done: the plan
`docs/english-conversion.md`, the spec `english-conversion-expand`, the invariance check and the rename map it names are gone.

Owner decisions (2026-12-05):

- D1: phase 3 starts now and runs as parallel as possible. Every phase 3 PR merges only after phase 2 is closed: deel L
  of `docs/template/specs/english-conversion-expand.md` is on `main` (the concept `factsStart` reads "Begin met de
  feiten" / "Start with the facts" and "Begin met taakrelevante feiten" / "Start with task-relevant facts" in
  `scripts/kit/reading-path-facts.mjs:13`, the skill pointer of `check-schillen` and the `GATE_LOW_MEMORY`/`METRICS_*`
  names), and the two shared phase 2 boxes (`docs/english-conversion.md:128-129`) are ticked.
- D2: the glossary terms the rulebook uses that were proposed are frozen: regelboek → rulebook, gouden pad → golden
  path, padregel → path rule, werkmap → worktree, bewaking → safeguards, koppeling → integration, leerlus → learning
  loop, akkoord → approval, mini-spec → mini spec, AC-dekking → AC coverage, padtabel → path table, beslisroute →
  decision route, uitzondering (limitatief) → exception (closed list), verplicht → mandatory, mag niet / uitsluitend →
  may not / exclusively, `Hoe (geen norm)` → `How (not a norm)`; and also (former OV-2) path-rule heading `Besloten,
  nog niet gebouwd` → `Decided, not yet built`, gate-register → gate registry, onderdrukking → suppression, spiegeling
  → mirror, herijking → recalibration, review findings `Leerpunt: ja` / `nee` → `Lesson: yes` / `no`. The PR of this
  spec moves these rows from "Proposed terms" to "Frozen terms" in `docs/glossary.md`.
- D2a the language check (former OV-1): before 2026-12-17 a separate PR makes `check-language` hard if its shadow
  notices are clean, and otherwise adjusts it with a new end date (`.kit/schaduw.json:8`).
- D3: the owner asks for the best and most future-proof option for the framework and the template; D4 to D16 follow
  from it.

Design decisions:

- D4 parts: one PR per part, owner-merged (table below). Deel A (the B3 tool) merges first; deel B to G merge in any
  order after it. Each later PR brings in `origin/main` with a merge commit, never a rebase (R-WORK-12), and gets a
  fixdiff review of the merge result (R-WORK-11).
- D5 B3 is a strict channel `doc-refs` of `pnpm ratchet`, not an invariance kind. `pnpm gate:fast` runs the ratchet in
  CI (`.github/workflows/ci.yml:57`), while `check:invariance` runs only by hand, and the channel keeps guarding every
  heading rename after the conversion (phases 4 to 9 and in apps). It compares the merge-base with the working tree,
  per pair of source file and target file, and is relative: a reference that was already broken at the base never
  blocks (Reuse and UX, "Channel rules").
- D6 the already broken references are not fixed in deel A, which stays one topic: "Nieuwe resource"
  (`.claude/skills/nieuw-route/SKILL.md:17`, no such heading in `docs/golden-path.md`) is fixed in deel F, which edits
  that skill anyway, to the heading `Begin met \`pnpm new:resource <naam>\`` (`docs/golden-path.md:19`); AGENTS.md "Docs
  in dezelfde PR" lives in comments of `.github/workflows/ci.yml:62`, `scripts/kit/check-docs-drift.mjs:1` and
  `test/rails/check-docs-drift.test.ts:4`, which phase 5 (comments) handles. The channel reads only `.md` files.
- D7 a heading rename carries its references: the PR that translates a heading updates every reference to it in the
  same PR, in any file outside the frozen list of D5, and a quoted name of a heading in a doc that is still Dutch stays
  verbatim. Known cases: `## 8. Werkstraat` (deel B: `docs/README.md:14`, and line 10 of the practice-trial protocol in
  `docs/operations/`), `### Template-updates naar een app` (deel B: `docs/template/specs/template-release.md:157`;
  by hand `docs/template/specs/leerlus.md:116`), `## Werkafspraken` (deel C: `docs/new-app.md:141`, `:147`,
  `docs/template/specs/agent-recepten.md:167`), `## Stoppen en vragen` (deel C:
  `docs/template/adr/0105-begrensde-fixlus.md:6`, `:56`), `## Altijd` (deel D: `docs/dod.md:3`,
  `.claude/agents/reviewer.md:14`, `docs/template/specs/vereiste-checks.md:63`, `:83`,
  `docs/template/adr/0063-compacte-kennisbasis-en-lichtere-werkstraat.md:36`), `### Beveiliging en data (geldt in elke
  fase)` (`docs/dod.md:18`; deel D, by hand `docs/template/specs/security-suite.md:204`). "By hand" marks a reference
  in a form the channel of deel A does not read (no target path on the line, or a shortened heading name): the part
  finds it with `git grep -n -F -e '<heading name>'` and the reviewer checks it. A reference fix changes no
  decision and no status, but any content change of an accepted ADR counts as a rewrite: the role gate classes it as A4
  (`beslisOvergang` in `rails/hooks/lib/document-state.mjs:198`) and allows it only to the main session or the
  architect (`rails/hooks/lib/role-gate.mjs:524-529`, in the template in any PR), and its message asks for a revision line
  (`A4_MELDING`, `document-state.mjs:136`; R-CI-05, `docs/framework.md:239`). No check enforces that line
  (`rolhek.mjs:521-523`), but the rule holds: the main session makes the fix in an accepted ADR and adds `Herzien:
  <date>: reference to the translated heading "<English name>" updated; no change in decision`. A reference fix in an
  approved spec is made by the main session as well (R-WORK-08: only architect and main session change an approved
  spec) and needs no revision line. Deel D's edit of
  `reviewer.md:14` is one protected Edit in another part's file; if deel E merges first, deel D edits the English line,
  otherwise deel E keeps D's line.
- D8 invariance proof (B1, B2) per translation PR: one commit with the trailer `Invariance: docs` that holds only `.md`
  files (the translation and the reference fixes of D7), and every other change (tests, `.kit/baseline.json`) in its
  own commit with `Invariance: none`, which `--one-kind` does not count as a kind (`scripts/kit/invariance.mjs:202`)
  and where A2 still runs on test files (:131). If B1 reports an anchor fix of D7 as a path difference, that fix moves
  to the `Invariance: none` commit. The PR body pastes `pnpm check:invariance origin/main..HEAD --require-trailer
  --one-kind` and its green output.
- D9 back-translation (G3): a fresh subagent that never saw the Dutch gets only the English head of each changed
  rulebook file inline, with no repository tools, and translates it back to Dutch. The reviewer compares that text with
  the Dutch base for meaning drift, line pair by line pair (B2 keeps the pairs aligned), and checks every norm word:
  moet / mag / nooit / alleen / verplicht / mag niet / uitsluitend become must / may / never / only / mandatory /
  may not / exclusively, and "should" never stands for "moet". The PR body records the agent, the files and each finding
  with how it was resolved.
- D10 language and glossary: the PR body pastes the totals of `pnpm check:language` (`scripts/kit/check-language-cli.mjs`)
  before and after; no directory rises and the directories of the part go down (D1 of the plan). B4 is the strict
  channel `glossary`. A term a translator needs that has no row goes into "Proposed terms" in the part's PR, and the
  owner confirms it with the merge (P4); a part never uses a term that is still proposed in its prose.
- D11 budgets: `AGENTS.md` stays at most 9216 bytes and its line count stays equal (B2, R-DOC-01, check-docs rule 11);
  the English head is not larger than the Dutch base (8938 bytes), so the 85 % warning margin does not shrink. `CLAUDE.md`
  stays at most 50 lines. A head over a limit is a stop-and-ask: no limit is raised and no baseline key is added in
  phase 3. A resolved budget key is removed with `pnpm ratchet:update` in the `Invariance: none` commit.
- D12 shrink check: no new exemption. A translation is not a dropped norm, so it never adds a line to
  `docs/normen-vervallen.md`. If a binding file shrinks by more than 20 % and at least 1 KB (`scripts/kit/norms.mjs:9`),
  the translation lost content: the translator restores it, or the main session stops and asks the owner. An exemption
  for "translation" would stay usable after phase 3 to hide a real shrink, which is why it is not added.
- D13 verbatim (B1 enforces the first four; the reviewer checks the rest against Edge cases): code spans and fenced
  blocks, paths, commands, URLs, numbers; R-ids keep their Dutch prefixes until the separate R-id rename PR; framework
  headings keep the prefix `## <n>. ` (`scripts/kit/check-docs.mjs:422`, `scripts/kit/reading-path.mjs:69`); the R-ARCH-10
  line keeps its shape (`scripts/kit/folder-layout.mjs:31-49`: a backticked layer, a comma list, `;`, no "and" before the
  last item); skill and agent frontmatter `name:` (renamed in phase 8); quoted names of headings in docs that stay
  Dutch; spec and design template heading names; UI strings; parsed protocol words whose glossary row is not frozen.
- D14 test changes (R-TEST-02, `docs/framework.md:92`; `.claude/agents/tester.md`, line `- Existing tests:`), with no exception: this
  spec changes the behavior the tests pin, so the main session edits the existing tests, names each with its reason in
  the PR, and marks each changed line `GEWIJZIGD (english-conversion-rulebook/AC-n)`. A sentence test on a rulebook
  file that a part touches becomes a structure test: it asserts headings, R-ids, links, paths, code spans, numbered
  points and a few English key words per point (the pattern of `heeftRegel` in
  `test/hooks/agent-texts-ac-together.test.ts`), never a whole sentence. The same matcher stays only for headings and
  structure (a heading regex stays a heading regex on the English heading). Every absence assertion on a translated
  file (`expectAbsent`) gets an English equivalent with English `recognizes` and `allows` samples, so the ban still
  fails on English text (for example `test/rails/spec-headings.test.ts:455-462`: "omit" except "never omit", "leave …
  out"); the Dutch assertion stays as long as the file may still hold Dutch. Each changed assertion is red on the
  Dutch base or on an English sample that breaks it, and green on the head; the inventory per file stays equal or grows
  (A2). The files per part are listed in "Also affects"; a further test found later goes to the owner before the part
  merges. A new test file is written by the tester.
- D15 a guard against Dutch creeping back: deel A adds the table-driven test `test/docs/rulebook-english.test.ts`, which
  reads one verbatim file per rulebook source file from `test/scripts/fixtures/english-conversion/rulebook/verbatim/`
  (already an exception of the language check), named after the source path with `/` as `__` and `.json` added (for
  example `.claude__agents__reviewer.md.json`). For each verbatim file present it runs the language detector of
  `scripts/kit/check-language.mjs` (`extractUnits` :185, the detector of `checkLanguage` :292) on the source and allows
  as Dutch only the units listed there. A missing `verbatim/` folder counts as empty (git tracks no empty folder, so
  deel A adds none and no placeholder). Deel A ships the test with no verbatim file and one fixture case of its own;
  each translation part adds only the verbatim files of its own sources, so parts B to G never edit the same file.
  Phase 9 replaces the test with the strict language check.
- D16 plan lines: the deel A PR adds the spec name and one line per part under phase 3 of `docs/english-conversion.md`,
  as phase 2 did; each part ticks its own line with the test file that proves it, and the last part ticks the phase
  box.

| Part | Area | Plan items | Depends on |
|---|---|---|---|
| deel A | strict channel `doc-refs`, plan lines | B3, T | phase 2 deel L |
| deel B | `docs/framework.md` and `.claude/rules/*.md` together (`test/rails/reading-budget-instructions.test.ts:60-70` requires every `- **R-..**` line of the rules to equal a framework line byte for byte) | B1–B4, G3 | A |
| deel C | `AGENTS.md` and `CLAUDE.md` | B1–B4, G3, R-DOC-01 | A |
| deel D | `docs/dod.md` | B1–B4, G3 | A |
| deel E | `.claude/agents/*.md` (architect, developer, reviewer, tester; `docs` until spec shared-agents) | B1–B4, G3 | A |
| deel F | skills `migratie`, `nieuw-component`, `nieuw-route`, `nieuw-scherm`, `nieuwe-koppeling`, `ontwerp-overnemen`, `security-review`, `spec` | B1–B4, G3 | A |
| deel G | skill `opleveren` (read by six tests) | B1–B4, G3 | A |

Route and classification (R-WORK-02; the main session names it in each PR, the reviewer checks it):

- Every part is full route and risk work (R-WORK-04): deel A changes a gate, and deel B to G rewrite the instructions
  every agent follows. A whole-file translation is no limited fix (R-WORK-03). None is critical work: no phase 3 path
  is `besluit-pr` (`.claude/gates.json:4-8`, `:14`). Every part is owner-merged (R-REPO-01).
- Deel A: the tester writes the red tests first (T) against a stub with the final signatures; the main session builds
  `scripts/kit/doc-refs.mjs`.
- Deel B to G: a developer translates `docs/framework.md`, `.claude/rules/*.md`, `AGENTS.md`, `CLAUDE.md` and
  `docs/dod.md` in place. `.claude/agents/**` and `.claude/skills/**` are outside the Bash sandbox
  (`docs/ENVIRONMENT.md`, "Limits of the sandbox"): the developer drafts in a
  scratch file and the main session applies it with Edit, with owner approval per change. The main session edits the
  existing tests of D14 (R-TEST-02); a tester per part writes the verbatim files of D15 and any new test, and checks
  that each changed assertion of the main session fails on a breaking English sample; the back-translator of D9 is a
  separate read-only subagent (R-ROLE-02); the reviewer reads base and head side by side.

Path facts (`node scripts/kit/facts.mjs pad <pad>` and `.claude/gates.json`, at this spec):

| Path | Write | Decision |
|---|---|---|
| `docs/template/specs/english-conversion-rulebook.md` | `gate` | `eigenaar` |
| `docs/framework.md`, `docs/dod.md` | `voorReview` | `eigenaar` |
| `AGENTS.md`, `CLAUDE.md` | `voorReview` | `eigenaar` |
| `.claude/rules/*.md` | `voorReview` | `eigenaar` |
| `.claude/agents/*.md`, `.claude/skills/*/SKILL.md` | `voorReview`, protected (main-session Edit) | `eigenaar` |
| `scripts/kit/doc-refs.mjs` (new), `scripts/kit/ratchet.mjs` | `voorReview` | `eigenaar` |
| `test/**` | `gate` | `eigenaar` |
| `docs/glossary.md`, `docs/english-conversion.md` | `vrij` | `agent` (the owner confirms glossary rows with the merge, P4) |

Whoever writes another path (the reference fixes of D7) runs `facts.mjs pad` for it first; a result outside this
table goes to the owner.

## Roles and who sees what

n/a — developer tooling and instructions; no app role and no data visible to users. No role-gate refusal changes:
the role gate reads no rulebook prose (it only cites "(AGENTS.md)" and "framework §8" in its messages).

## Data changes (with grants)

n/a — no database and no migration. Repository files:

- `docs/glossary.md`: the rows of D2 move to "Frozen terms" (this spec's PR); later parts add proposed rows only for
  new terms (D10).
- `.kit/baseline.json`: only resolved budget keys go (D11); no key is added.
- `test/scripts/fixtures/english-conversion/rulebook/`: `deel-a/` holds the fixtures of the channel and of the
  language test, `verbatim/` one file of verbatim units per converted source file (D15).

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service. The G3 back-translator is a subagent of the same runtime, not a translation service.

## Copy the shape of

- `scripts/kit/old-rids.mjs` — a strict channel that compares the merge-base with the working tree and reports a hit
  when there is no merge-base; the shape of `docRefsViolations`.
- `scripts/kit/glossary.mjs` — reading tracked files from the repository root and returning `file:line` violations.
- `scripts/kit/check-docs.mjs` — `linkViolations` (:742-752) for the relative link reader; deel A reads the fragment
  that it cuts off.
- `test/rails/repo-kit.ts` (renamed from the shadow kit by spec schaduwmodus-weg) — temporary git repositories with a merge-base for the base/head cases of deel A.
- `test/scripts/ratchet-modules-loose.test.ts` — the run-on-its-own contract of a new ratchet module.

## Reuse and UX

- Existing components: n/a — no UI. Reused modules: `scripts/kit/base.mjs` (merge-base),
  `scripts/kit/ratchet.mjs`, `scripts/kit/check-language.mjs`.
- States per screen: n/a — no screen. Exit codes of existing CLIs do not change.
- All visible text verbatim (English, R-CODE-10), channel `doc-refs`:
  - `<file>:<line>: link <target>#<slug> resolved at the base and no longer resolves`
  - `<file>:<line>: section "<name>" of <target> resolved at the base and no longer resolves`
  - `doc-refs: no merge-base, cannot compare`
  - `doc-refs: cannot read the <base|head>: <reason>` (a git read of the base or the head fails)
  - run on its own: `doc-refs: run through pnpm ratchet`
- Focus order and keyboard: n/a — no UI.

Channel rules (deel A):

- Sources: every tracked `.md` file except the frozen history of D2 of the plan:
  `docs/roadmap-archief.md`, `docs/template-changelog.md`, `docs/template-changelog.d/` and `CHANGELOG.md`. Lines in
  fenced code blocks are skipped. Inside a code span, link syntax and quoted names are ignored (an example such as a
  backticked link is no reference), but a path in a code span counts as a target path for quote candidates.
  As in CommonMark, a code span may wrap across the lines of one paragraph; a blank line, a heading, a table row or
  a list item ends the paragraph, and an unmatched backtick run is literal.
- Link candidates: a markdown link (link text in brackets, then `target#slug` in parentheses) whose target is a
  relative path to a tracked `.md` file (resolved against the source's directory), and a link to `#slug` alone into the
  source itself. The fragment is percent-decoded and compared case-sensitively with the target's anchors.
- Anchors of a file: the GitHub slug of every ATX heading (`#` to `######`, outside fenced blocks) plus every
  `<a id="…">` or `<a name="…">`. The slug: the heading text with inline markup removed (backticks dropped and their
  content kept; link text kept; emphasis markers `*`, `**`, `_`/`__` around a word dropped, a `_` inside a word kept;
  inline HTML tags dropped and their text kept), lowercased, every character removed that is not a letter, mark,
  number, `_`, `-` or space, then every space turned into `-`. A repeated slug in one file gets `-1`, `-2`, … in document
  order. Examples: `## 8. Werkstraat` → `8-werkstraat`; ``## Begin met `pnpm new:resource <naam>` `` →
  `begin-met-pnpm-newresource-naam`; `## Één — twee` → `één--twee`; `## **Vet** en <kbd>Esc</kbd>` → `vet-en-esc`;
  `## gate_pad` → `gate_pad`; a second `## Doel` → `doel-1`.
- Quote candidates: on one line, a quoted name (`"…"` or `“…”`, 1 to 100 characters, outside code spans) together
  with a target path to a `.md` file (backticked or bare, such as `` `docs/golden-path.md` `` or `CLAUDE.md`). A line
  suffix after the path (`:19`, `:63-83`, `#slug`) is dropped before resolving. A path resolves from the repository
  root, then from the source's directory, then as the unique tracked file with that base name; a path that resolves to
  no file names no target. No pairing by position: a quoted name belongs to every target path on its line.
- Section names of a file: the ATX heading texts (markup removed as for slugs, case kept, a leading `<n>. ` also
  stripped, so "Werkstraat" names `## 8. Werkstraat`), the first cell of every table row, and the bold label at the
  start of a line or list item (`**Foutvolgorde**`, a trailing `:` dropped). A quote candidate resolves at a target
  when its name equals a section name of that target after whitespace is collapsed; it resolves when it resolves at
  any target on its line, and is unresolved when it resolves at none. A link candidate has exactly one target.
- Keys: a resolving candidate has the key target plus fragment (link) or, for a quote, target plus name for each target
  where it resolves. An unresolved candidate counts against every target on its line. So in
  `.claude/agents/reviewer.md:22`, where `.claude/skills/spec/SKILL.md` comes before `"Padparameters en foutvolgorde"
  in `docs/golden-path.md``, the quote resolves at `docs/golden-path.md` and its key is that target and that name.
- Counts per pair of source file S and target file T, at the base and at the head: `R(k)`, the number of candidates
  in S that resolve at T with key k; `U`, the number of unresolved candidates in S that count against T.
- Verdict per pair, for links and quotes separately; two rules, either one makes it red:
  - key rule: a key k with `R(k) ≥ 1` at the base, and at the head a candidate in S with the same name or fragment,
    with T on its line (for a link: T as its target), that does not resolve at T. This catches a renamed heading whose
    references stay, also when the same PR adds another working reference of the pair. Reported: each such candidate;
  - lost-key rule: some key k has a lower `R(k)` at the head than at the base, and the unresolved candidates of the pair
    at the head minus those at the base, matched by name or fragment as a multiset, are not empty. This catches a
    reference whose own text was translated while its target stayed, also when the same PR adds a working reference
    to another section of the pair, and also when the source quotes the same section twice and only one quote is
    translated. Reported: the unresolved candidates of the pair at the head beyond those at the
    base, matched by name or fragment as a multiset.
  A deleted reference (every `R(k)` may drop while `U` stays), an already broken one (in `U` at both sides) and a new
  quote that names no section while no key loses a candidate stay green. One hit per candidate and target; when both
  rules fire for a candidate, the key-rule message wins.
- Known limits: k-a (unchanged) a PR that deletes one resolving reference and, in the same pair, adds a quote that
  names no section is red by the lost-key rule; the fix is to make the new quote resolve or drop it. k-b a PR that
  translates a quote while its target stays and, in the same source, adds a working quote of that same section keeps
  `R(k)` equal and is green; the section stays referenced from the source, and the reviewer's side-by-side reading of
  D9 catches the dangling translated quote.
- Deterministic: tracked files only (`git ls-files` at the base and in the working tree), no network, output sorted by
  file and line. The channel runs in the template and in apps.

## Acceptance criteria

Deel A — strict channel `doc-refs`

- **english-conversion-rulebook/AC-1** — Given the headings `## 8. Werkstraat`, ``## Begin met `pnpm new:resource
  <naam>` ``, `## Één — twee`, two headings `## Doel`, a heading inside a fenced block and an `<a id="x">`, when
  `headingAnchors(markdown)` runs, then it returns exactly `8-werkstraat`, `begin-met-pnpm-newresource-naam`,
  `één--twee`, `doel`, `doel-1` and `x`, in that order; `## **Vet** en <kbd>Esc</kbd>` gives `vet-en-esc` and
  `## gate_pad` gives `gate_pad`. Test: `test/scripts/doc-refs.test.ts`
- **english-conversion-rulebook/AC-2** — Given a base where `docs/a.md` links to `../AGENTS.md#werkafspraken` and
  `AGENTS.md` has `## Werkafspraken`, when the head renames the heading to `## Working agreements` and leaves the link,
  then `docRefsViolations` reports `docs/a.md:<line>: link ../AGENTS.md#werkafspraken resolved at the base and no longer
  resolves`; when the head also changes the link to `#working-agreements`, or deletes the link, it reports nothing; and
  a link to `#kop` alone into the source itself behaves the same. Test: `test/scripts/doc-refs.test.ts`
- **english-conversion-rulebook/AC-3** — Given a base where `CLAUDE.md` holds `` "Grens van de sandbox"
  (`docs/ENVIRONMENT.md`) ``, a `.claude/skills/x/SKILL.md` line holds `` (`docs/golden-path.md`, "Een tweede schil") ``
  and a line holds `` "Foutvolgorde" in `docs/p.md` `` where `docs/p.md` has the list item `**Foutvolgorde:**`, and a
  line names `"Leerpunten zoeken"` with a recipe file whose table row starts with that cell, when the head translates
  any one of these quoted names while its target stays Dutch, then exactly that line is reported with the
  `section "<name>" of <target>` message; when the head translates the target heading and every quote together, it
  reports nothing. In the shape of `.claude/agents/reviewer.md:22`, a line
  `` `docs/s.md:12` … "Padparameters en foutvolgorde" in `docs/golden-path.md` `` (first path with a suffix, no such
  section in `docs/s.md`) resolves at `docs/golden-path.md`; when the head translates the quote only, the line is
  reported once, for `docs/golden-path.md` and not for `docs/s.md` (that pair had no key), and when the head renames
  the heading in `docs/golden-path.md` only, it is reported too; a quoted name inside a code span is no candidate. Test:
  `test/scripts/doc-refs.test.ts`
- **english-conversion-rulebook/AC-4** — Given a base with a quote that already names no section ("Nieuwe resource"
  with `docs/golden-path.md`), a link with an unknown fragment, and a head that adds a quote naming no section next to a
  `.md` path, when the channel runs, then it reports nothing; given a head that both deletes one resolving reference
  and breaks another of the same pair, it reports the broken one; and given a base where `docs/a.md` holds a working
  link `AGENTS.md#werkafspraken` and a head that renames that heading, keeps the link and adds a second working link of
  the same pair (so the resolving count stays equal), it reports the old link (key rule); given a head that translates
  one quote while its target stays Dutch and adds a working quote of another section of the same target, it reports
  the translated quote (lost-key rule); given a source that quotes the same section of a target on two lines and a head
  that translates one of the two quotes, it reports that line (lost-key rule, `R(k)` from 2 to 1), and deleting one
  of the two instead reports nothing; given a head that deletes one resolving quote and adds a quote naming no section
  in the same pair, it reports the new quote (known limit k-a); and given a head that translates a quote and adds a
  working quote of the same section in the same source, it reports nothing (known limit k-b). Test:
  `test/scripts/doc-refs.test.ts`
- **english-conversion-rulebook/AC-5** — Given a broken reference whose source is
  `docs/template-changelog.md`, a file under `docs/template-changelog.d/` or `CHANGELOG.md`,
  or a reference inside a code span or a fenced block, when the channel runs, then it reports nothing for it; the same
  break in `docs/template/specs/s.md` or `docs/template/adr/0001-x.md` is reported. Test: `test/scripts/doc-refs.test.ts`
- **english-conversion-rulebook/AC-6** — Given a repository without a merge-base, when the channel runs, then it
  returns the hit `doc-refs: no merge-base, cannot compare`; given a base or head that git cannot read (a missing
  object, a missing tree or a corrupt index), it returns exactly one hit `doc-refs: cannot read the <base|head>: <reason>`;
  given the committed repository, it returns nothing; and run on its own the module prints
  `doc-refs: run through pnpm ratchet`. Test: `test/scripts/doc-refs.test.ts`
- **english-conversion-rulebook/AC-7** — Given `scripts/kit/ratchet.mjs`, when the modules are listed, then `doc-refs`
  is a strict channel and `test/scripts/ratchet-modules-loose.test.ts` runs it on its own. Test:
  `test/scripts/ratchet-modules-loose.test.ts`
- **english-conversion-rulebook/AC-20** — Withdrawn by ADR 0132 (the test of the rulebook went). Was: Given the table-driven `test/docs/rulebook-english.test.ts` and no
  `verbatim/` folder yet, when it runs on its own fixture (an English source with one allowed Dutch unit in its verbatim file,
  under `deel-a/`), then it is green; when the fixture source gets one more Dutch sentence, or its verbatim file lists a
  unit the source no longer holds, it is red; a verbatim file whose source does not exist is red. Test:
  `test/docs/rulebook-english.test.ts`

Deel B — framework and rules

- **english-conversion-rulebook/AC-8** — Given `docs/framework.md` and `.claude/rules/*.md` at the head, when the test
  runs, then chapter 9 is found as `## 9. Documentation and token budget`, every `- **R-..**` line of the rules equals a
  framework line byte for byte, and the R-DOC lines still end in their source; the assertion on the heading is red on
  the Dutch base. Test: `test/rails/reading-budget-instructions.test.ts`
- **english-conversion-rulebook/AC-9** — Given `docs/framework.md` at the head, when the leerlus tests run, then the
  §10 section `### Template updates to an app` (found by its heading) still holds the label `leerpunt` in its code span
  and the link to ADR 0059; and the §8 rows (the lines from `## 8. ` to `## 9. ` that start with `|` or `- ` and match
  `/role gate/i`) still hold `gh issue create`, `leerpunt` and `onderhoud.repository` and a writing `gh issue`
  subcommand. The label stays `leerpunt` (a code span, verbatim until phase 8). The heading and row-filter assertions
  are red on the Dutch base. Test: `test/rails/deliver-skill-text.test.ts`
- **english-conversion-rulebook/AC-21** — Given `docs/framework.md` at the head, when the tests run, then the R-SEC-09
  and R-ROLE-12 lines each hold the English key words `lesson` and `cloud` and `PR` (the sentence "PR aanmaken in de
  cloud" becomes key words, D14); exactly one line holds the code span `status: gebouwd`, it is the R-WORK-08 line,
  and the English key word `approved` follows within 160 characters; the absence assertion on the old build-PR
  sentence gets an English equivalent ("in a normal commit of the build PR") beside the Dutch one. Test:
  `test/docs/cloud-pr-route.test.ts`, `test/rails/built-without-number.test.ts`
- **english-conversion-rulebook/AC-10** — Withdrawn by ADR 0132 (the test of the rulebook went). Was: Given `docs/framework.md` and `.claude/rules/*.md` at the head, when the
  language test runs, then the detector classes as Dutch only their units in their verbatim files (R-ids, code spans,
  `Meer laden`, `Annuleren`, `Annuleer`, quoted Dutch section names); the heading `Decided, not yet built` and
  `How (not a norm)` are English; a Dutch sentence added to a rules file makes it red. Test:
  `test/docs/rulebook-english.test.ts` (new)

Deel C — AGENTS.md and CLAUDE.md

- **english-conversion-rulebook/AC-11** — Withdrawn by ADR 0132 (the test of the rulebook went). Was: Given `AGENTS.md` and `CLAUDE.md` at the head, when the language test runs,
  then the detector classes as Dutch only their verbatim units (the quoted section names "Nieuw werk beginnen",
  "Grens van de sandbox" and "Branchwissels in een sandbox", code spans), `AGENTS.md` holds `## Working agreements` and
  the line `- Start with task-relevant facts`, and `CLAUDE.md` still holds the line `@docs/app.md`. Test:
  `test/docs/rulebook-english.test.ts`

Deel D — definition of done

- **english-conversion-rulebook/AC-12** — Given `docs/dod.md` at the head, when the test runs, then it splits on
  `## Always` (heading matcher kept) and the first `- [ ] ` item holds the English key words `locally`, `required
  check`, `passed`, `approval`, `does not exist yet` and `issue is open` and the sentence on opening an issue to bypass a check (ADR 0134); the
  sentence assertion becomes these key words (D14). The heading assertion is red on the Dutch base. Test:
  `test/rails/required-checks.test.ts`
- **english-conversion-rulebook/AC-13** — Withdrawn by ADR 0132 (the test of the rulebook went). Was: Given `docs/dod.md` at the head, when the language test runs, then the
  detector classes as Dutch only its verbatim units. Test: `test/docs/rulebook-english.test.ts` (new)

Deel E — agents

- **english-conversion-rulebook/AC-14** — Given `.claude/agents/*.md` at the head, when the agent tests run, then the
  heading and structure assertions keep their matcher on the English form: each agent's step 1 starts with
  `Start with the facts`, `reviewer.md` keeps `## Bevindingen` in its code span and holds the headings
  `## Spec review mode` and `## UX mode`, `developer.md` holds `## Which skill you load`, the reviewer's
  `## Rapport` heading is found as `## Report`, and reviewer point `1. ` names `reviewpakket`. Every
  sentence or phrase assertion (budget paragraph, skill router point 5, tester approval point, AC-together points (the tester's stands in the skill `tdd`), UX
  terms, `n/a — reason`) becomes a structure assertion: numbered point plus English key words, code spans, numbers
  (`25`, `15`) and paths (D14). Each absence assertion on these files gets an English equivalent with English
  `recognizes` and `allows` samples. Deel E splits the shared loop of `test/rails/spec-headings.test.ts:452` into one
  test per file (`architect.md` in deel E, `.claude/skills/spec/SKILL.md` in deel F), so deel F runs in parallel. Each
  changed heading assertion is red on the Dutch base, each English absence assertion red on its `recognizes` samples.
  The English `reviewer.md` names `risk class` and stays within the 3900-byte cap of the review checklists test (owner
  decision 2026-12-06: shorten the text, keep the cap).
  Test: `test/hooks/agents.test.ts`, `test/hooks/agent-budget.test.ts`, `test/hooks/agent-texts.test.ts`,
  `test/hooks/agent-texts-ac-together.test.ts`, `test/hooks/developer-skillrouter.test.ts`,
  `test/hooks/role-gate-test-approval-notice.test.ts`, `test/rails/reviewer-ux-mode.test.ts`,
  `test/rails/spec-and-build.test.ts`, `test/scripts/review-package.test.ts`, `test/rails/spec-headings.test.ts`,
  `test/rails/review-checklists.test.ts`
- **english-conversion-rulebook/AC-15** — Withdrawn by ADR 0132 (the test of the rulebook went). Was: Given `.claude/agents/*.md` at the head, when the language test runs, then
  the detector classes as Dutch only their verbatim units (frontmatter `name:`, `## Bevindingen`, `Runnerbewijs:`,
  `Geen blokkerende bevindingen`, spec-template heading names, quoted Dutch section names). Test:
  `test/docs/rulebook-english.test.ts`

Deel F — skills except `opleveren`

- **english-conversion-rulebook/AC-16** — Given the eight skills of deel F at the head, when the skill tests run, then
  the `ontwerp-overnemen` description holds the key words `HTML`, `URL` and `image`; the `security-review` key-word
  assertions use the English words `one-time`, `invitation` or `reset`, `email change` and `reusable`, while the rate-limit point keeps the code span `duur`;
  the `spec` skill's own test (split off in deel E) holds `n/a — reason`, and its absence assertions get English
  equivalents ("omit" except "never omit", "leave … out") with English `recognizes` and `allows` samples beside the
  Dutch ones; the AC-together point of the `spec` skill holds `#1081` and the English key words `exception` and `id of
  that AC`; and `new-screen` still quotes "Een tweede schil" with `docs/golden-path.md` (proved by `pnpm check:shells`,
  `scripts/kit/check-shells.mjs`, in `gate:fast`; lesson #1181 dropped the duplicate test). Each changed key-word
  assertion is red on the Dutch base, each English absence assertion red on its `recognizes` samples. Test: `test/rails/adopt-design-skill.test.ts`,
  `test/rails/security-review-skill.test.ts`, `test/rails/spec-headings.test.ts`,
  `test/hooks/agent-texts-ac-together.test.ts`
- **english-conversion-rulebook/AC-17** — Withdrawn by ADR 0132 (the test of the rulebook went). Was: Given the eight skills at the head, when the language test runs, then the
  detector classes as Dutch only their verbatim units, and `new-route` points to `docs/golden-path.md` with "Start with
  `pnpm new:resource`", the start of its heading, instead of "Nieuwe resource" (D6). Test: `test/docs/rulebook-english.test.ts`

Deel G — skill `opleveren`

- **english-conversion-rulebook/AC-18** — Changed by deliver/AC-9: the rules stand in the five files of `.claude/skills/deliver/`, and the tests read each there. Given `.claude/skills/opleveren/SKILL.md` (withdrawn) at the head, when its tests run,
  then the heading and structure assertions keep their matcher on the English headings `## CI loop until green`,
  `## Merging`, `## Cleanup`, the step `7. Final report` and the step `8. Lesson`; the PR-body forms `## Leerpunt`, `trede`
  and `bewijs` stay Dutch while their glossary row is proposed; the full-sentence constants (`SLOTREGEL`, `SLOTSTAP`)
  and phrase assertions become structure assertions (section, numbered step, English key words, code spans, issue
  numbers) (D14); and each absence assertion on the skill gets an English equivalent with English `recognizes` and
  `allows` samples. Each changed heading assertion is red on the Dutch base, each English absence assertion red on its
  `recognizes` samples. Test: `test/rails/deliver-skill-text.test.ts`,
  `test/rails/metrics-steer.test.ts`, `test/rails/lesson-update-docs.test.ts`,
  `test/rails/behavior-baseline.test.ts`, `test/rails/learning-loop-revised.test.ts`,
  `test/rails/deliver-lesson-notice.test.ts`
- **english-conversion-rulebook/AC-19** — Withdrawn by ADR 0132 (the test of the rulebook went). Was: Given the skill at the head, when the language test runs, then the detector
  classes as Dutch only its verbatim units (the quoted section names of `docs/operations/agent-walkthrough.md`,
  `docs/operations/review-checklists.md` and `docs/operations/recipes.md`, the PR-body forms, code spans). Test:
  `test/docs/rulebook-english.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Parsed protocol words | In a code span they stay as written in phase 3 (B1): `## Bevindingen`, `Runnerbewijs: … groen op …`, `goedgekeurd onder voorbehoud van runnerchecks` (concept `reviewReport`, `rails/hooks/lib/workflow.mjs:363-373`), `Leerpunt: ja`. In prose a frozen row is used in English: `Decided, not yet built`, `How (not a norm)` (D2; `normHeading`, `scripts/kit/check-docs.mjs:570`). The PR-body forms `## Leerpunt`, `trede`, `bewijs` (`lessonSection`) stayed Dutch in this phase, because their row was still proposed; part Z of spec english-conversion-strings froze the row and switched the PR template and the skill to `## Lesson`, `step`, `evidence`. Claim words ("without a prompt", `scripts/kit/without-prompt.mjs:29-38`) and refusal words (`scripts/kit/recipe-role-gate.mjs:29`) are read in both languages, so a translated sentence keeps its exemption. Covered by AC-10, AC-15, AC-18 | n/a |
| Quoted names of Dutch docs | Stay verbatim while their target is Dutch: `CLAUDE.md` "Nieuw werk beginnen", "Grens van de sandbox", "Branchwissels in een sandbox"; `opleveren` "Als pr:verify niet start of de werkmap weigert", "Werkwijze", "PR en statussen afronden", "Nieuw werk na een merge op dezelfde branch", "Branchwissels in een sandbox", "Leerpunten zoeken", "Issue bekijken"; `migratie` "Migratie in de cloud"; `nieuw-scherm` "Een tweede schil" (also read by `scripts/kit/check-shells.mjs:386`); `ontwerp-overnemen` "Thema en tokens"; `spec` and `reviewer.md` "Padparameters en foutvolgorde"; `.claude/rules/web.md` "Screenshot-baselines van de catalogus"; `nieuwe-koppeling` "Foutvolgorde". The channel of deel A catches a change (AC-3) | n/a |
| Spec and design template headings | The headings of `docs/specs/_template.md` are English since phase 6 part Y ("Reuse and UX", "Copy the shape of", "Open questions", "Also affects", "Integration"); the design template has "Deliberately left out" (`docs/design/_template.md`) since phase 6 part Z | n/a |
| UI strings | `Meer laden` (`docs/framework.md:84`) and the Dutch UI word list `Annuleren`/`Annuleer` (`.claude/rules/web.md:33`) stay: they are the Dutch UI language set, a fixed exception (D2 of the plan) | n/a |
| Frontmatter | `name:` stays the Dutch directory or role name (phase 8); an English `description:` stays strict YAML: quoted when it holds `: ` or ` #` (`test/hooks/agents.test.ts:91-105`) | n/a |
| Two parts quote each other | The part that renames the heading edits the quote, also in another part's file (D7); a merge conflict on that one line is resolved in the later PR's merge commit, keeping the renamed form | n/a |
| Norm words | `verplicht` → `mandatory`, never `required`; `moet` → `must`, never `should`; `mag niet` → `may not`. The back-translation of D9 and the reviewer check each pair; `NORMWOORD` (`scripts/kit/check-docs.mjs:564-567`) already holds the English norm words | n/a |
| Heading anchors in apps | An app's own docs that link into a template rulebook file break when the update brings the English heading; `doc-refs` reports them in the app's update PR, which fixes the anchor. No mapping table is added | n/a |
| Budget overflow | `AGENTS.md` over 9216 bytes or `CLAUDE.md` over 50 lines: stop and ask (D11) | n/a |
| Shrink alarm | A binding file shrinks by more than 20 % and 1 KB: the translation lost content (D12) | n/a |
| No merge-base | `doc-refs` reports a hit, never a skip (AC-6) | n/a |
| Language check after 2026-12-17 | The shadow term of `check-language` ends (`.kit/schaduw.json:8`); after it the strict channel `schaduw-termijn` is red until the register changes. D2a settles it in a separate PR before that date | n/a |

## Also affects

- Route: full route and risk work for every part; owner merge; not critical work. A tester per part (R-WORK-04); the
  main session edits the existing tests (D14).
- `pnpm ratchet`: the new strict channel `doc-refs` (deel A), registered in `scripts/kit/ratchet.mjs` and in
  `test/scripts/ratchet-modules-loose.test.ts` (D14).
- New in deel A (tester): `test/scripts/doc-refs.test.ts`, the table-driven `test/docs/rulebook-english.test.ts` with
  its `deel-a/` fixture; the folder `test/scripts/fixtures/english-conversion/rulebook/verbatim/` arrives with the
  first verbatim file of a later part (D15).
- Existing tests changed by the main session (D14), per part:
  - deel A: `test/scripts/ratchet-modules-loose.test.ts`.
  - deel B: `test/rails/reading-budget-instructions.test.ts` (:42), `test/rails/deliver-skill-text.test.ts` (only the framework
    block :123-142: the §10 heading and the §8 row filter `/role gate/i`), `test/docs/cloud-pr-route.test.ts` (:66-72),
    `test/rails/built-without-number.test.ts` (:472-484, including an English equivalent of the absence assertion at
    :483). Must hold unchanged: `test/scripts/github-ruleset.test.ts:254-261` ("runner" stays before
    `` `ubuntu-26.04` ``), `test/docs/cloud-toolchain-self-repair.test.ts:47-50`,
    `test/rails/behavior-baseline.test.ts:83-88`, `test/rails/check-docs-folder-layout.test.ts`.
  - deel C: `test/rails/lesson-update-docs.test.ts` (:133-141, :237-252; found during the build: it read the
    Dutch line on external services in `AGENTS.md`, it reads the English line now with an English absence assertion
    beside the Dutch one; put to the owner in the PR); `CLAUDE.md` keeps `@docs/app.md` (check-docs rule 13).
  - deel D: `test/rails/required-checks.test.ts` (:241-267).
  - deel E: `test/hooks/agents.test.ts` (:37), `test/hooks/agent-budget.test.ts` (:82-104),
    `test/hooks/agent-texts.test.ts` (:36-37, :45-47), `test/hooks/agent-texts-ac-together.test.ts` (:26, :31),
    `test/rails/review-checklists.test.ts` (:57-61: `risk class` and the 3900-byte cap),
    `test/hooks/developer-skillrouter.test.ts` (:7, :62-69), `test/hooks/role-gate-test-approval-notice.test.ts` (:106-110),
    `test/rails/reviewer-ux-mode.test.ts` (:19-49), `test/rails/spec-and-build.test.ts` (:53-59),
    `test/scripts/review-package.test.ts` (:269-271), `test/rails/spec-headings.test.ts` (splits the shared loop at :452
    into one test per file and changes the `architect.md` test, with English absence assertions beside the Dutch ones).
  - deel F: `test/rails/adopt-design-skill.test.ts` (:36-40 and the fixture samples at :47 and :80-86; :90-101
    reads the mapping template, not the skill, and stays), `test/rails/security-review-skill.test.ts` (:57-71; the
    terms at :45-55 are code spans and stay), `test/hooks/agent-texts-ac-together.test.ts` (:21; this file
    holds no absence assertion, only key words per point, which become English key words),
    `test/rails/spec-headings.test.ts` (the `.claude/skills/spec/SKILL.md` test split off by deel E; if deel F is ready
    first, deel F does the split and deel E only changes the `architect.md` test).
  - deel G: `test/rails/deliver-skill-text.test.ts` (all but :123-142), `test/rails/metrics-steer.test.ts` (:62-64),
    `test/rails/lesson-update-docs.test.ts`, `test/rails/behavior-baseline.test.ts` (:16-26, :50-58),
    `test/rails/learning-loop-revised.test.ts` (:12), `test/rails/deliver-lesson-notice.test.ts` (:10-11, :23, :34-52;
    it also reads the quote in `docs/template/specs/leerlus.md`, translated with the skill, owner decision 2026-12-06);
    the absence assertions in `opleveren-skill`, `leerpunt-bijwerken-docs`, `opleveren-leerpunt-melding` and
    `gedragsbaseline` get English equivalents.
  - every translation part adds only the verbatim files of its own sources (D15); none edits
    `test/docs/rulebook-english.test.ts`.
- Files edited by several parts: `docs/english-conversion.md` (each part's line), `test/rails/deliver-skill-text.test.ts`
  (B and G, separate blocks), `test/rails/spec-headings.test.ts` (E and F, separate tests after the split) and
  `test/hooks/agent-texts-ac-together.test.ts` (E and F, separate tests), `.claude/agents/reviewer.md` (E, plus one
  line of D).
- Reference fixes outside the rulebook (D7): `docs/README.md`, the practice-trial protocol in `docs/operations/`,
  `docs/new-app.md`, `docs/template/specs/template-release.md`, `docs/template/specs/leerlus.md`,
  `docs/template/specs/agent-recepten.md`, `docs/template/specs/vereiste-checks.md`,
  `docs/template/specs/security-suite.md`, `docs/template/adr/0105-begrensde-fixlus.md`,
  `docs/template/adr/0063-compacte-kennisbasis-en-lichtere-werkstraat.md`.
- `pnpm reading-path`: measurement only; `scripts/kit/reading-path-facts.mjs` counts the English step lines once deel L is on
  `main` (D1).
- Not touched: `.claude/settings.json`, `.claude/gates.json`, `.claude/hooks/**`, `rails/**`, `.github/**`,
  `package.json`, `docs/normen-vervallen.md` (D12), `.kit/rename-map.json`.
- `check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts`, permission tests: n/a — no database or
  route.

## Out of scope

- The R-id rename (its own mechanical PR), renaming skills, agents and files (phase 8), the spec and design templates
  (phase 6), comments in code and workflows (phase 5), other docs (phase 4) apart from the reference fixes of D7.
- Making `check:language` strict (phase 9) and the shadow change of D2a itself (its own PR).
- A mechanical norm-word parity check: "alleen"/"only" and "mag"/"may" also occur outside norms, so a hard check would
  be weak or noisy; the back-translation of D9 catches the drift a word count cannot.
- Quoted section names in non-`.md` files and references in the frozen history (D5).
- Raising any R-DOC-01 limit or adding a shrink exemption (D11, D12).

## Test plan

- Deel A: this spec lands in an earlier commit of the deel A PR or its own PR (R-WORK-07); the tester's red tests
  against a stub, then the module; `pnpm test:unit`, `pnpm ratchet`, `pnpm lint` green; `pnpm ratchet` on `main` shows
  no `doc-refs` hit.
- Each translation part, in the PR body: the invariance output (D8); the G3 record (D9); the `pnpm check:language`
  totals before and after (D10); the `AGENTS.md` bytes and lines for deel C (D11); the green `pnpm ratchet` (B3 through
  `doc-refs`, B4 through `glossary`, budgets, shrink); the list of changed tests with the reason per file (D14).
- The reviewer reads the Dutch base and the English head side by side, checks D13 and the Edge cases rows, checks
  that each heading or structure assertion keeps its matcher, that each former sentence assertion still pins a numbered
  point with its key words, and that each absence assertion has an English equivalent (A3, D14), and checks the "by
  hand" references of D7.
- Each PR after the first: fixdiff review after bringing in `origin/main` (R-WORK-11); each part ticks its line in
  `docs/english-conversion.md` (D16).

## Open questions

- **OV-1 ✅ besloten** — The shadow term of `check-language` ends on 2026-12-17 (`.kit/schaduw.json:8`). Owner
  decision (2026-12-05, D2a): before 2026-12-17 a separate PR makes `check-language` hard if the shadow notices are
  clean, and otherwise adjusts it with a new end date.
- **OV-2 ✅ besloten** — The remaining proposed terms the rulebook prose uses (`Besloten, nog niet gebouwd` →
  `Decided, not yet built`, gate-register → gate registry, onderdrukking → suppression, spiegeling → mirror, herijking
  → recalibration, `Leerpunt: ja` / `nee` → `Lesson: yes` / `no`) were frozen by the owner on 2026-12-05 (D2).
