---
status: voorstel
namespace: english-conversion-rulebook
---

# English conversion, phase 3: rulebook

## Doel

Translate the rulebook (`docs/framework.md`, `AGENTS.md`, `CLAUDE.md`, `docs/dod.md`, `.claude/agents/*.md`,
`.claude/rules/*.md`, `.claude/skills/*/SKILL.md`) to English without changing a single norm, so that every agent reads
the same rules in English (ADR 0116, plan `docs/english-conversion.md`, "Phase 3 — rulebook"). Phase 2 made every parser
of these files bilingual (P1); phase 3 adds the one missing tool (B3: references keep resolving) and then translates.

Owner decisions (2026-12-05):

- D1: phase 3 starts now and runs as parallel as possible. Every phase 3 PR merges only after phase 2 is closed: deel L
  of `docs/template/specs/english-conversion-expand.md` is on `main` (the concept `factsStart` reads "Begin met de
  feiten" / "Start with the facts" and "Begin met taakrelevante feiten" / "Start with task-relevant facts" in
  `scripts/kit/leespad-feiten.mjs:13`, the skill pointer of `check-schillen` and the `GATE_LOW_MEMORY`/`METRICS_*`
  names), and the two shared phase 2 boxes (`docs/english-conversion.md:128-129`) are ticked.
- D2: the glossary terms the rulebook uses that were proposed are frozen: regelboek → rulebook, gouden pad → golden
  path, padregel → path rule, werkmap → worktree, bewaking → safeguards, koppeling → integration, leerlus → learning
  loop, akkoord → approval, mini-spec → mini spec, AC-dekking → AC coverage, padtabel → path table, beslisroute →
  decision route, uitzondering (limitatief) → exception (closed list), verplicht → mandatory, mag niet / uitsluitend →
  may not / exclusively, `Hoe (geen norm)` → `How (not a norm)`. The PR of this spec moves these rows from "Proposed
  terms" to "Frozen terms" in `docs/glossary.md`.
- D3: the owner asks for the best and most future-proof option for the framework and the template; D4 to D16 follow
  from it.

Design decisions:

- D4 parts: one PR per part, owner-merged (table below). Deel A (the B3 tool) merges first; deel B to G merge in any
  order after it. Each later PR brings in `origin/main` with a merge commit, never a rebase (R-WERK-12), and gets a
  fixdiff review of the merge result (R-WERK-11).
- D5 B3 is a strict channel `doc-refs` of `pnpm ratchet`, not an invariance kind. `pnpm gate:fast` runs the ratchet in
  CI (`.github/workflows/ci.yml:57`), while `check:invariance` runs only by hand, and the channel keeps guarding every
  heading rename after the conversion (phases 4 to 9 and in apps). It compares the merge-base with the working tree,
  per pair of source file and target file, and is relative: a reference that was already broken at the base never
  blocks (Hergebruik en UX, "Channel rules").
- D6 the already broken references are not fixed in deel A, which stays one topic: "Nieuwe resource"
  (`.claude/skills/nieuw-route/SKILL.md:17`, no such heading in `docs/gouden-pad.md`) is fixed in deel F, which edits
  that skill anyway, to the heading `Begin met \`pnpm new:resource <naam>\`` (`docs/gouden-pad.md:19`); AGENTS.md "Docs
  in dezelfde PR" lives in comments of `.github/workflows/ci.yml:62`, `scripts/kit/check-docs-drift.mjs:1` and
  `test/rails/check-docs-drift.test.ts:4`, which phase 5 (comments) handles. The channel reads only `.md` files.
- D7 a heading rename carries its references: the PR that translates a heading updates every reference to it in the
  same PR, in any file outside the frozen list of D5, and a quoted name of a heading in a doc that is still Dutch stays
  verbatim. Known cases: `## 8. Werkstraat` (deel B: `docs/README.md:14`, `docs/operations/st-09-praktijkproef.md:10`),
  `### Template-updates naar een app` (deel B: `docs/template/specs/template-release.md:157`,
  `docs/template/specs/leerlus.md:116`), `## Werkafspraken` (deel C: `docs/nieuwe-app.md:141`, `:147`,
  `docs/template/specs/agent-recepten.md:167`), `## Stoppen en vragen` (deel C: `docs/template/adr/0105-begrensde-fixlus.md:6`,
  `:56`), `## Altijd` (deel D: `docs/dod.md:3`, `.claude/agents/reviewer.md:14`,
  `docs/template/specs/vereiste-checks.md:63`, `:83`, `docs/template/adr/0063-compacte-kennisbasis-en-lichtere-werkstraat.md:36`),
  `## Beveiliging en data` (deel D: `docs/template/specs/security-suite.md:204`). A reference fix in a spec or ADR is
  not a normative change: no `Herzien:` line, no status change. Deel D's edit of `reviewer.md:14` is one protected Edit
  in another part's file; if deel E merges first, deel D edits the English line, otherwise deel E keeps D's line.
- D8 invariance proof (B1, B2) per translation PR: one commit with the trailer `Invariance: docs` that holds only `.md`
  files (the translation and the reference fixes of D7), and every other change (tests, `.kit/baseline.json`) in its
  own commit with `Invariance: none`, which `--one-kind` does not count as a kind (`scripts/kit/invariance.mjs:184`)
  and where A2 still runs on test files (:122). If B1 reports an anchor fix of D7 as a path difference, that fix moves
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
  owner confirms it with the merge (P4); a part never uses a term that is still proposed in its prose (Open vragen,
  OV-2).
- D11 budgets: `AGENTS.md` stays at most 9216 bytes and its line count stays equal (B2, R-DOC-01, check-docs rule 11);
  the English head is not larger than the Dutch base (8938 bytes), so the 85 % warning margin does not shrink. `CLAUDE.md`
  stays at most 50 lines. A head over a limit is a stop-and-ask: no limit is raised and no baseline key is added in
  phase 3. A resolved budget key is removed with `pnpm ratchet:update` in the `Invariance: none` commit.
- D12 shrink check: no new exemption. A translation is not a dropped norm, so it never adds a line to
  `docs/normen-vervallen.md`. If a binding file shrinks by more than 20 % and at least 1 KB (`scripts/kit/normen.mjs:9`),
  the translation lost content: the translator restores it, or the main session stops and asks the owner. An exemption
  for "translation" would stay usable after phase 3 to hide a real shrink, which is why it is not added.
- D13 verbatim (B1 enforces the first four; the reviewer checks the rest against Randgevallen): code spans and fenced
  blocks, paths, commands, URLs, numbers; R-ids keep their Dutch prefixes until the separate R-id rename PR; framework
  headings keep the prefix `## <n>. ` (`scripts/kit/check-docs.mjs:422`, `scripts/kit/leespad.mjs:69`); the R-ARCH-10
  line keeps its shape (`scripts/kit/mapindeling.mjs:31-49`: a backticked layer, a comma list, `;`, no "and" before the
  last item); skill and agent frontmatter `name:` (renamed in phase 8); quoted names of headings in docs that stay
  Dutch; spec and design template heading names; UI strings; parsed protocol words whose glossary row is not frozen.
- D14 test changes (R-TEST-02): the tests that pin Dutch rulebook prose or headings assert the English text after their
  part. A changed assertion pins the translation of the same span with the same matcher (A3: never a looser regex,
  never a bilingual alternative, because a rulebook file is in one language at a time); the inventory per file stays
  equal (A2). The tester writes them after the translator's draft; each changed line carries `GEWIJZIGD
  (english-conversion-rulebook/AC-n)`; each changed assertion is red on the Dutch base and green on the head. The files
  per part are listed in "Raakt ook"; a further test found later goes to the owner before the part merges. This spec,
  merged by the owner, is the approval for exactly those files (R-TEST-02, `.claude/agents/tester.md`).
- D15 a guard against Dutch creeping back: the new test `test/docs/rulebook-english.test.ts` runs the language detector
  of `scripts/kit/check-language.mjs` (`extractUnits` :185, the detector of `checkLanguage` :292) on each converted file
  and allows as Dutch only the verbatim units of that file in
  `test/scripts/fixtures/english-conversion/rulebook/verbatim.json` (already an exception of the language check). Each
  translation part adds its files and their verbatim units. Phase 9 replaces the test with the strict language check.
- D16 plan lines: the deel A PR adds the spec name and one line per part under phase 3 of `docs/english-conversion.md`,
  as phase 2 did; each part ticks its own line with the test file that proves it, and the last part ticks the phase
  box.

| Part | Area | Plan items | Depends on |
|---|---|---|---|
| deel A | strict channel `doc-refs`, plan lines | B3, T | phase 2 deel L |
| deel B | `docs/framework.md` and `.claude/rules/*.md` together (`test/rails/leesbudget-instructies.test.ts:60-70` requires every `- **R-..**` line of the rules to equal a framework line byte for byte) | B1–B4, G3 | A |
| deel C | `AGENTS.md` and `CLAUDE.md` | B1–B4, G3, R-DOC-01 | A |
| deel D | `docs/dod.md` | B1–B4, G3 | A |
| deel E | `.claude/agents/*.md` (architect, developer, docs, reviewer, tester) | B1–B4, G3 | A |
| deel F | skills `migratie`, `nieuw-component`, `nieuw-route`, `nieuw-scherm`, `nieuwe-koppeling`, `ontwerp-overnemen`, `security-review`, `spec` | B1–B4, G3 | A |
| deel G | skill `opleveren` (read by six tests) | B1–B4, G3 | A |

Route and classification (R-WERK-02; the main session names it in each PR, the reviewer checks it):

- Every part is full route and risk work (R-WERK-04): deel A changes a gate, and deel B to G rewrite the instructions
  every agent follows. A whole-file translation is no limited fix (R-WERK-03). None is critical work: no phase 3 path
  is `besluit-pr` (`.claude/gates.json:4-8`, `:14`). Every part is owner-merged (R-REPO-01).
- Deel A: the tester writes the red tests first (T) against a stub with the final signatures; the main session builds
  `scripts/kit/doc-refs.mjs`.
- Deel B to G: a developer translates `docs/framework.md`, `.claude/rules/*.md`, `AGENTS.md`, `CLAUDE.md` and
  `docs/dod.md` in place. `.claude/agents/**` and `.claude/skills/**` are outside the Bash sandbox
  (`docs/ENVIRONMENT.md`, "Grens van de sandbox"; plan, "Rules for every conversion PR"): the developer drafts in a
  scratch file and the main session applies it with Edit, with owner approval per change. A tester per part updates
  the tests of D14 and adds the part's case to `test/docs/rulebook-english.test.ts`; the back-translator of D9 is a
  separate read-only subagent (R-ROL-02); the reviewer reads base and head side by side.

Path facts (`node scripts/kit/feiten.mjs pad <pad>` and `.claude/gates.json`, at this spec):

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

Whoever writes another path (the reference fixes of D7) runs `feiten.mjs pad` for it first; a result outside this
table goes to the owner.

## Rollen en wie wat ziet

n.v.t. — developer tooling and instructions; no app role and no data visible to users. No role-gate refusal changes:
the role gate reads no rulebook prose (it only cites "(AGENTS.md)" and "framework §8" in its messages).

## Datawijzigingen (met grants)

n.v.t. — no database and no migration. Repository files:

- `docs/glossary.md`: the rows of D2 move to "Frozen terms" (this spec's PR); later parts add proposed rows only for
  new terms (D10).
- `.kit/baseline.json`: only resolved budget keys go (D11); no key is added.
- `test/scripts/fixtures/english-conversion/rulebook/`: `deel-a/` holds the fixtures of the channel, `verbatim.json`
  the verbatim units per converted file (D15).

## Routes en foutcodes

n.v.t. — no API route, permission or error code.

## Koppeling

n.v.t. — no external service. The G3 back-translator is a subagent of the same runtime, not a translation service.

## Kopieer de vorm van

- `scripts/kit/old-rids.mjs` — a strict channel that compares the merge-base with the working tree and reports a hit
  when there is no merge-base; the shape of `docRefsViolations`.
- `scripts/kit/glossary.mjs` — reading tracked files from the repository root and returning `file:line` violations.
- `scripts/kit/check-docs.mjs` — `linkViolations` (:742-752) for the relative link reader; deel A reads the fragment
  that it cuts off.
- `test/rails/schaduw-kit.ts` — temporary git repositories with a merge-base for the base/head cases of deel A.
- `test/scripts/ratchet-modules-los.test.ts` — the run-on-its-own contract of a new ratchet module.

## Hergebruik en UX

- Bestaande componenten: n.v.t. — no UI. Reused modules: `scripts/kit/basis.mjs` (merge-base),
  `scripts/kit/ratchet.mjs`, `scripts/kit/check-language.mjs`.
- Staten per scherm: n.v.t. — no screen. Exit codes of existing CLIs do not change.
- Alle zichtbare tekst letterlijk (English, R-CODE-10), channel `doc-refs`:
  - `<file>:<line>: link <target>#<slug> resolved at the base and no longer resolves`
  - `<file>:<line>: section "<name>" of <target> resolved at the base and no longer resolves`
  - `doc-refs: no merge-base, cannot compare`
  - run on its own: `doc-refs: run through pnpm ratchet`
- Focusvolgorde en toetsenbord: n.v.t. — no UI.

Channel rules (deel A):

- Sources: every tracked `.md` file except the frozen history of D2 of the plan: `docs/reviews/`,
  `docs/roadmap-archief.md`, `docs/template-changelog.md`, `docs/template-changelog.d/` and `CHANGELOG.md`. Lines in
  fenced code blocks are skipped; a reference inside a code span is no reference.
- Link candidates: a markdown link (link text in brackets, then `target#slug` in parentheses) whose target is a relative path to a tracked `.md` file
  (resolved against the source's directory), and a link to `#slug` alone into the source itself. The fragment is
  percent-decoded and compared case-sensitively with the target's anchors.
- Anchors of a file: the GitHub slug of every ATX heading (`#` to `######`, outside fenced blocks) plus every
  `<a id="…">` or `<a name="…">`. The slug: the heading text with inline markup removed (backticks dropped and their
  content kept, link text kept, `*` dropped, `_` kept), lowercased, every character removed that is not a letter, mark,
  number, `_`, `-` or space, then every space turned into `-`. A repeated slug in one file gets `-1`, `-2`, … in document
  order. Examples: `## 8. Werkstraat` → `8-werkstraat`; ``## Begin met `pnpm new:resource <naam>` `` →
  `begin-met-pnpm-newresource-naam`; `## Één — twee` → `één--twee`; a second `## Doel` → `doel-1`.
- Quote candidates: on one line, a quoted name (`"…"` or `“…”`, 1 to 100 characters) together with a target path to a
  `.md` file (backticked or bare, such as `` `docs/gouden-pad.md` `` or `CLAUDE.md`). A path resolves from the
  repository root, then from the source's directory, then as the unique tracked file with that base name; a path that
  resolves to no file names no target. Every quoted name on the line pairs with every target on the line.
- Section names of a file: the ATX heading texts (markup removed as for slugs, case kept, a leading `<n>. ` also
  stripped, so "Werkstraat" names `## 8. Werkstraat`), the first cell of every table row, and the bold label at the
  start of a line or list item (`**Foutvolgorde**`, a trailing `:` dropped). A quote candidate resolves when its name
  equals a section name of its target after whitespace is collapsed.
- Verdict per pair of source file and target file, for links and quotes separately: red when the number of resolving
  candidates is lower at the head than at the base and the number of unresolved candidates is higher. A deleted
  reference, an already broken one and a new quote that names no section stay green; a reference whose heading or quote
  changed without the other is red. The message lists each unresolved candidate of that pair at the head that has no
  equal unresolved candidate at the base.
- Deterministic: tracked files only (`git ls-files` at the base and in the working tree), no network, output sorted by
  file and line. The channel runs in the template and in apps.

## Acceptatiecriteria

Deel A — strict channel `doc-refs`

- **english-conversion-rulebook/AC-1** — Given the headings `## 8. Werkstraat`, ``## Begin met `pnpm new:resource
  <naam>` ``, `## Één — twee`, two headings `## Doel`, a heading inside a fenced block and an `<a id="x">`, when
  `headingAnchors(markdown)` runs, then it returns exactly `8-werkstraat`, `begin-met-pnpm-newresource-naam`,
  `één--twee`, `doel`, `doel-1` and `x`, in that order. Toets: `test/scripts/doc-refs.test.ts` (nieuw)
- **english-conversion-rulebook/AC-2** — Given a base where `docs/a.md` links to `../AGENTS.md#werkafspraken` and
  `AGENTS.md` has `## Werkafspraken`, when the head renames the heading to `## Working agreements` and leaves the link,
  then `docRefsViolations` reports `docs/a.md:<line>: link ../AGENTS.md#werkafspraken resolved at the base and no longer
  resolves`; when the head also changes the link to `#working-agreements`, or deletes the link, it reports nothing; and
  a link to `#kop` alone into the source itself behaves the same. Toets: `test/scripts/doc-refs.test.ts` (nieuw)
- **english-conversion-rulebook/AC-3** — Given a base where `CLAUDE.md` holds `` "Grens van de sandbox"
  (`docs/ENVIRONMENT.md`) ``, a `.claude/skills/x/SKILL.md` line holds `` (`docs/gouden-pad.md`, "Een tweede schil") ``
  and a line holds `` "Foutvolgorde" in `docs/p.md` `` where `docs/p.md` has the list item `**Foutvolgorde:**`, and a
  line names `"Leerpunten zoeken"` with a recipe file whose table row starts with that cell, when the head translates
  any one of these quoted names while its target stays Dutch, then exactly that line is reported with the
  `section "<name>" of <target>` message; when the head translates the target heading and every quote together, it
  reports nothing. Toets: `test/scripts/doc-refs.test.ts` (nieuw)
- **english-conversion-rulebook/AC-4** — Given a base with a quote that already names no section ("Nieuwe resource"
  with `docs/gouden-pad.md`), a link with an unknown fragment, and a head that adds a quote naming no section next to a
  `.md` path, when the channel runs, then it reports nothing; and given a head that both deletes one resolving
  reference and breaks another of the same pair, it reports the broken one. Toets: `test/scripts/doc-refs.test.ts`
  (nieuw)
- **english-conversion-rulebook/AC-5** — Given a broken reference whose source is `docs/reviews/r.md`,
  `docs/roadmap-archief.md`, `docs/template-changelog.md`, a file under `docs/template-changelog.d/` or `CHANGELOG.md`,
  or a reference inside a code span or a fenced block, when the channel runs, then it reports nothing for it; the same
  break in `docs/template/specs/s.md` or `docs/template/adr/0001-x.md` is reported. Toets: `test/scripts/doc-refs.test.ts`
  (nieuw)
- **english-conversion-rulebook/AC-6** — Given a repository without a merge-base, when the channel runs, then it
  returns the hit `doc-refs: no merge-base, cannot compare`; given the committed repository, it returns nothing; and run
  on its own the module prints `doc-refs: run through pnpm ratchet`. Toets: `test/scripts/doc-refs.test.ts` (nieuw)
- **english-conversion-rulebook/AC-7** — Given `scripts/kit/ratchet.mjs`, when the modules are listed, then `doc-refs`
  is a strict channel and `test/scripts/ratchet-modules-los.test.ts` runs it on its own. Toets:
  `test/scripts/ratchet-modules-los.test.ts`

Deel B — framework and rules

- **english-conversion-rulebook/AC-8** — Given `docs/framework.md` and `.claude/rules/*.md` at the head, when the test
  runs, then chapter 9 is found as `## 9. Documentation and token budget`, every `- **R-..**` line of the rules equals a
  framework line byte for byte, and the R-DOC lines still end in their source; the assertion on the heading is red on
  the Dutch base. Toets: `test/rails/leesbudget-instructies.test.ts`
- **english-conversion-rulebook/AC-9** — Given `docs/framework.md` at the head, when the tests run, then the section
  `### Template updates to an app` holds the §8 rows with `gh issue create`, the word `lesson` and
  `onderhoud.repository`; R-SEC-09 and R-ROL-12 name the lesson issue and the cloud PR in English; and exactly one line
  holds `status: gebouwd` followed by the English approval wording; each changed assertion is red on the Dutch base.
  Toets: `test/rails/opleveren-skill.test.ts`, `test/docs/cloud-pr-route.test.ts`,
  `test/rails/gebouwd-zonder-nummer.test.ts`
- **english-conversion-rulebook/AC-10** — Given `docs/framework.md` and `.claude/rules/*.md` at the head, when the
  language test runs, then the detector classes as Dutch only their units in `verbatim.json` (R-ids, code spans,
  `Meer laden`, `Annuleren`, `Annuleer`, the heading `Besloten, nog niet gebouwd` while OV-2 is open, quoted Dutch
  section names); a Dutch sentence added to a rules file makes it red. Toets: `test/docs/rulebook-english.test.ts`
  (nieuw)

Deel C — AGENTS.md and CLAUDE.md

- **english-conversion-rulebook/AC-11** — Given `AGENTS.md` and `CLAUDE.md` at the head, when the language test runs,
  then the detector classes as Dutch only their verbatim units (the quoted section names "Nieuw werk beginnen",
  "Grens van de sandbox" and "Branchwissels in een sandbox", code spans), `AGENTS.md` holds `## Working agreements` and
  the line `- Start with task-relevant facts`, and `CLAUDE.md` still holds the line `@docs/app.md`. Toets:
  `test/docs/rulebook-english.test.ts` (nieuw)

Deel D — definition of done

- **english-conversion-rulebook/AC-12** — Given `docs/dod.md` at the head, when the test runs, then it splits on
  `## Always` and the first item says, in English, to run every required check locally, a passed result or approval,
  what does not exist yet, and that `docs/roadmap.md` is a protected path; each changed assertion is red on the Dutch
  base. Toets: `test/rails/vereiste-checks.test.ts`
- **english-conversion-rulebook/AC-13** — Given `docs/dod.md` at the head, when the language test runs, then the
  detector classes as Dutch only its verbatim units. Toets: `test/docs/rulebook-english.test.ts` (nieuw)

Deel E — agents

- **english-conversion-rulebook/AC-14** — Given `.claude/agents/*.md` at the head, when the agent tests run, then each
  agent's step 1 starts with `Start with the facts`, `reviewer.md` keeps `## Bevindingen` in its code span and holds
  `## Spec review mode` and `## UX mode`, `developer.md` holds `## Which skill you load`, and the budget, skill-router,
  tester-approval, AC-together, review-package and `n/a — reason` assertions pin the English text with the same matcher;
  each changed assertion is red on the Dutch base. Toets: `test/hooks/agents.test.ts`, `test/hooks/agent-budget.test.ts`,
  `test/hooks/agent-teksten.test.ts`, `test/hooks/agent-teksten-ac-samen.test.ts`,
  `test/hooks/developer-skillrouter.test.ts`, `test/hooks/rolhek-testakkoord-melding.test.ts`,
  `test/rails/reviewer-ux-modus.test.ts`, `test/rails/spec-en-bouw.test.ts`, `test/scripts/reviewpakket.test.ts`,
  `test/rails/spec-koppen.test.ts`
- **english-conversion-rulebook/AC-15** — Given `.claude/agents/*.md` at the head, when the language test runs, then
  the detector classes as Dutch only their verbatim units (frontmatter `name:`, `## Bevindingen`, `Runnerbewijs:`,
  `Geen blokkerende bevindingen`, spec-template heading names, quoted Dutch section names). Toets:
  `test/docs/rulebook-english.test.ts` (nieuw)

Deel F — skills except `opleveren`

- **english-conversion-rulebook/AC-16** — Given the eight skills of deel F at the head, when the skill tests run, then
  the `ontwerp-overnemen` description holds `HTML`, `URL` and `image`, the `security-review` assertions pin the English
  words for one-time, invitation or reset, e-mail change, reusable and duration, the `spec` skill holds `n/a — reason`
  and the AC-together wording in English, and `nieuw-scherm` still quotes "Een tweede schil" with `docs/gouden-pad.md`;
  each changed assertion is red on the Dutch base. Toets: `test/rails/ontwerp-overnemen-skill.test.ts`,
  `test/rails/security-review-skill.test.ts`, `test/rails/spec-koppen.test.ts`,
  `test/hooks/agent-teksten-ac-samen.test.ts`, `test/rails/check-schillen.test.ts`
- **english-conversion-rulebook/AC-17** — Given the eight skills at the head, when the language test runs, then the
  detector classes as Dutch only their verbatim units, and `nieuw-route` quotes the heading of `docs/gouden-pad.md:19`
  instead of "Nieuwe resource" (D6). Toets: `test/docs/rulebook-english.test.ts` (nieuw)

Deel G — skill `opleveren`

- **english-conversion-rulebook/AC-18** — Given `.claude/skills/opleveren/SKILL.md` at the head, when its tests run,
  then the sections `## CI loop until green`, `## Merging` and `## Cleanup`, the step `8. Lesson`, the heading
  `### 5. Final report` and the closing sentences are found in English, the PR-body forms `## Leerpunt`, `trede` and
  `bewijs` stay Dutch while their glossary row is proposed, and every phrase assertion pins the English text with the
  same matcher; each changed assertion is red on the Dutch base. Toets: `test/rails/opleveren-skill.test.ts`,
  `test/rails/meting-stuurt.test.ts`, `test/rails/leerpunt-bijwerken-docs.test.ts`,
  `test/rails/gedragsbaseline.test.ts`, `test/rails/leerlus-herzien.test.ts`,
  `test/rails/opleveren-leerpunt-melding.test.ts`
- **english-conversion-rulebook/AC-19** — Given the skill at the head, when the language test runs, then the detector
  classes as Dutch only its verbatim units (the quoted section names of `docs/operations/agent-doorloop.md`,
  `docs/operations/review-checklists.md` and `docs/operations/recepten.md`, the PR-body forms, code spans). Toets:
  `test/docs/rulebook-english.test.ts` (nieuw)

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| Parsed protocol words | Stay as written until their glossary row is frozen, even where the reader is bilingual: `## Bevindingen`, `Runnerbewijs: … groen op …`, `goedgekeurd onder voorbehoud van runnerchecks` (concept `reviewReport`, `rails/hooks/lib/werkstraat.mjs:363-373`), the PR-body forms `## Leerpunt`, `trede`, `bewijs` (`lessonSection`), `Besloten, nog niet gebouwd` (`pathMarker`). `Hoe (geen norm)` becomes `How (not a norm)` (frozen, D2; `normHeading`, `scripts/kit/check-docs.mjs:570`). Claim words ("without a prompt", `scripts/kit/zonder-prompt.mjs:29-38`) and refusal words (`scripts/kit/recept-rolhek.mjs:29`) are read in both languages, so a translated sentence keeps its exemption. Covered by AC-10, AC-15, AC-18 | n.v.t. |
| Quoted names of Dutch docs | Stay verbatim while their target is Dutch: `CLAUDE.md` "Nieuw werk beginnen", "Grens van de sandbox", "Branchwissels in een sandbox"; `opleveren` "Als pr:verify niet start of de werkmap weigert", "Werkwijze", "PR en statussen afronden", "Nieuw werk na een merge op dezelfde branch", "Branchwissels in een sandbox", "Leerpunten zoeken", "Issue bekijken"; `migratie` "Migratie in de cloud"; `nieuw-scherm` "Een tweede schil" (also read by `scripts/kit/check-schillen.mjs:386`); `ontwerp-overnemen` "Thema en tokens"; `spec` and `reviewer.md` "Padparameters en foutvolgorde"; `.claude/rules/web.md` "Screenshot-baselines van de catalogus"; `nieuwe-koppeling` "Foutvolgorde". The channel of deel A catches a change (AC-3) | n.v.t. |
| Spec and design template headings | "Hergebruik en UX", "Kopieer de vorm van", "Open vragen", "Raakt ook", "Koppeling" (`docs/specs/_template.md`) and "Bewust buiten" (`docs/ontwerp/_template.md`) stay Dutch until phase 6 moves the templates | n.v.t. |
| UI strings | `Meer laden` (`docs/framework.md:84`) and the Dutch UI word list `Annuleren`/`Annuleer` (`.claude/rules/web.md:33`) stay: they are the Dutch UI language set, a fixed exception (D2 of the plan) | n.v.t. |
| Frontmatter | `name:` stays the Dutch directory or role name (phase 8); an English `description:` stays strict YAML: quoted when it holds `: ` or ` #` (`test/hooks/agents.test.ts:91-105`) | n.v.t. |
| Two parts quote each other | The part that renames the heading edits the quote, also in another part's file (D7); a merge conflict on that one line is resolved in the later PR's merge commit, keeping the renamed form | n.v.t. |
| Norm words | `verplicht` → `mandatory`, never `required`; `moet` → `must`, never `should`; `mag niet` → `may not`. The back-translation of D9 and the reviewer check each pair; `NORMWOORD` (`scripts/kit/check-docs.mjs:564-567`) already holds the English norm words | n.v.t. |
| Heading anchors in apps | An app's own docs that link into a template rulebook file break when the update brings the English heading; `doc-refs` reports them in the app's update PR, which fixes the anchor. No mapping table is added | n.v.t. |
| Budget overflow | `AGENTS.md` over 9216 bytes or `CLAUDE.md` over 50 lines: stop and ask (D11) | n.v.t. |
| Shrink alarm | A binding file shrinks by more than 20 % and 1 KB: the translation lost content (D12) | n.v.t. |
| No merge-base | `doc-refs` reports a hit, never a skip (AC-6) | n.v.t. |
| Language check after 2026-12-17 | The shadow term of `check-language` ends (`.kit/schaduw.json:8`); after it the strict channel `schaduw-termijn` is red until the owner decides (OV-1). A part that merges later needs that decision first | n.v.t. |

## Raakt ook

- Route: full route and risk work for every part; owner merge; not critical work. A tester per part (R-WERK-04).
- `pnpm ratchet`: the new strict channel `doc-refs` (deel A), registered in `scripts/kit/ratchet.mjs` and in
  `test/scripts/ratchet-modules-los.test.ts` (D14).
- Existing tests changed (D14), per part:
  - deel A: `test/scripts/ratchet-modules-los.test.ts`.
  - deel B: `test/rails/leesbudget-instructies.test.ts` (:42), `test/rails/opleveren-skill.test.ts` (only the framework
    block :125-140), `test/docs/cloud-pr-route.test.ts` (:66-72), `test/rails/gebouwd-zonder-nummer.test.ts`
    (:472-484). Must hold unchanged: `test/scripts/github-ruleset.test.ts:254-261` ("runner" stays before
    `` `ubuntu-26.04` ``), `test/docs/cloud-toolchain-zelfherstel.test.ts:47-50`,
    `test/rails/gedragsbaseline.test.ts:83-88`, `test/rails/check-docs-mapindeling.test.ts`.
  - deel C: none found; `CLAUDE.md` keeps `@docs/app.md` (check-docs rule 13).
  - deel D: `test/rails/vereiste-checks.test.ts` (:241-267).
  - deel E: `test/hooks/agents.test.ts` (:37), `test/hooks/agent-budget.test.ts` (:77-100),
    `test/hooks/agent-teksten.test.ts` (:36-37), `test/hooks/agent-teksten-ac-samen.test.ts` (:26, :31),
    `test/hooks/developer-skillrouter.test.ts` (:7, :62-69), `test/hooks/rolhek-testakkoord-melding.test.ts` (:106-110),
    `test/rails/reviewer-ux-modus.test.ts` (:19-49), `test/rails/spec-en-bouw.test.ts` (:53-59),
    `test/scripts/reviewpakket.test.ts` (:269-271), `test/rails/spec-koppen.test.ts` (architect part of :452-462).
  - deel F: `test/rails/ontwerp-overnemen-skill.test.ts` (:36-40; :94-99 only if it reads the skill),
    `test/rails/security-review-skill.test.ts` (:46-70), `test/hooks/agent-teksten-ac-samen.test.ts` (:21),
    `test/rails/spec-koppen.test.ts` (skill part of :452-462).
  - deel G: `test/rails/opleveren-skill.test.ts` (all but :125-140), `test/rails/meting-stuurt.test.ts` (:62),
    `test/rails/leerpunt-bijwerken-docs.test.ts`, `test/rails/gedragsbaseline.test.ts` (:16-26),
    `test/rails/leerlus-herzien.test.ts` (:24-45), `test/rails/opleveren-leerpunt-melding.test.ts` (:23, :34-51).
  - every translation part adds its case to `test/docs/rulebook-english.test.ts` and its units to `verbatim.json` (D15).
- Files edited by several parts: `docs/english-conversion.md` (each part's line), `test/rails/opleveren-skill.test.ts`
  (B and G, separate blocks), `test/rails/spec-koppen.test.ts` and `test/hooks/agent-teksten-ac-samen.test.ts` (E and
  F), `test/rails/gedragsbaseline.test.ts` (G only changes), `.claude/agents/reviewer.md` (E, plus one line of D),
  `test/docs/rulebook-english.test.ts` and `verbatim.json` (B to G).
- Reference fixes outside the rulebook (D7): `docs/README.md`, `docs/operations/st-09-praktijkproef.md`,
  `docs/nieuwe-app.md`, `docs/template/specs/template-release.md`, `docs/template/specs/leerlus.md`,
  `docs/template/specs/agent-recepten.md`, `docs/template/specs/vereiste-checks.md`,
  `docs/template/specs/security-suite.md`, `docs/template/adr/0105-begrensde-fixlus.md`,
  `docs/template/adr/0063-compacte-kennisbasis-en-lichtere-werkstraat.md`.
- `pnpm leespad`: measurement only; `scripts/kit/leespad-feiten.mjs` counts the English step lines once deel L is on
  `main` (D1).
- Not touched: `.claude/settings.json`, `.claude/gates.json`, `.claude/hooks/**`, `rails/**`, `.github/**`,
  `package.json`, `docs/normen-vervallen.md` (D12), `.kit/rename-map.json`.
- `check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts`, permission tests: n.v.t. — no database or
  route.

## Buiten scope

- The R-id rename (its own mechanical PR), renaming skills, agents and files (phase 8), the spec and design templates
  (phase 6), comments in code and workflows (phase 5), other docs (phase 4) apart from the reference fixes of D7.
- Making `check:language` strict (phase 9) and the owner's shadow decision itself (OV-1, its own PR).
- A mechanical norm-word parity check: "alleen"/"only" and "mag"/"may" also occur outside norms, so a hard check would
  be weak or noisy; the back-translation of D9 catches the drift a word count cannot.
- Quoted section names in non-`.md` files and references in the frozen history (D5).
- Raising any R-DOC-01 limit or adding a shrink exemption (D11, D12).

## Testplan

- Deel A: this spec lands in an earlier commit of the deel A PR or its own PR (R-WERK-07); the tester's red tests
  against a stub, then the module; `pnpm test:unit`, `pnpm ratchet`, `pnpm lint` green; `pnpm ratchet` on `main` shows
  no `doc-refs` hit.
- Each translation part, in the PR body: the invariance output (D8); the G3 record (D9); the `pnpm check:language`
  totals before and after (D10); the `AGENTS.md` bytes and lines for deel C (D11); the green `pnpm ratchet` (B3 through
  `doc-refs`, B4 through `glossary`, budgets, shrink); the list of changed tests with the reason per file (D14).
- The reviewer reads the Dutch base and the English head side by side, checks D13 and the Randgevallen rows, and checks
  that each changed assertion is as specific as before (A3).
- Each PR after the first: fixdiff review after bringing in `origin/main` (R-WERK-11); each part ticks its line in
  `docs/english-conversion.md` (D16).

## Open vragen

- **OV-1** — The shadow term of `check-language` ends on 2026-12-17 (`.kit/schaduw.json:8`); after it the strict
  channel `schaduw-termijn` turns every PR red until the owner decides: make it hard, adjust it, or remove it.
  Aanbeveling: decide in its own PR before 2026-12-17 from the shadow notices; make it hard if they show no false
  positive, otherwise adjust it with a new end date, because phase 3 PRs only lower the counts and the check then guards
  them.
- **OV-2** — The rulebook prose uses terms whose glossary row is still proposed: `Besloten, nog niet gebouwd` →
  `Decided, not yet built`, gate-register → gate registry, onderdrukking → suppression, spiegeling → mirror, herijking
  → recalibration, and the reviewer line `Leerpunt: ja` → `Lesson: yes`. Until a row is frozen, a part keeps such a
  parsed heading Dutch and does not merge with the term in its prose. Aanbeveling: freeze these rows with the merge of
  this spec, as D2 did for the others, so that no part waits on them.
