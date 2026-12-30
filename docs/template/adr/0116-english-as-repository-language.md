# 0116 — English is the language of the repository; the conversation follows the user

Status: accepted

Revised: 2026-12-03: thresholds and consequences: until phase 9 the language rule is not strict to 0; `check:language` runs in shadow from phase 1 and its `hard` decision (ADR 0106) makes it a per-directory, only-down ratchet (owner, spec `english-conversion-tools`, OV-1)
Revised: 2026-12-03: decision 12: the release is 0.4.0, not 0.3.1, because the fragment has update steps (ADR 0094 point 3; #1132)
Revised: 2026-12-06: criterion A behaviour: the test inventory may grow; `check:invariance` reports only a loss as red and growth as a note (owner, spec `english-conversion-tools`, AC-33, AC-34)
Revised: 2026-12-06: phases and criterion D: phase 4 also translates every doc no other phase owns, the ADR, design and PR templates move to phase 6, and the rows of `docs/normen-vervallen.md` join the closed list of exceptions (owner, spec `english-conversion-docs`, D2, D3)
Revised: 2026-12-06: by [0117](0117-english-names-and-messages-in-the-database.md) point 2 and 3: decision 8: the column is renamed in place in the expand migration, the old function name `has_counted_beheer` stays as a wrapper and `p_beheer` is renamed in the contract migration (owner, spec `english-conversion-database`)
Revised: 2026-12-22: decision 5: the check `leerpunt-bewijs` is not renamed but removed (revision of [0078](0078-leerlus-met-bewijs.md) point 1)
Revised: 2026-12-24: decision 6: the skill `opleveren` becomes `/deliver` instead of `/ship`, the name of the plan for own skills (D39, ticket 78, spec `deliver`)
Revised: 2026-12-27: by [0132](0132-one-check-on-new-dutch.md): criteria A and D and phases 6 and 7: `check:language` judges what a PR adds per file, as a fast gate, instead of a count per directory; the part tests go and the parts still to do get none
Revised: 2026-12-28: by [0134](0134-issues-instead-of-the-roadmap.md): point 7: `docs/roadmap-archief.md` is gone and leaves the closed list of exceptions
Revised: 2026-12-29: by [0135](0135-renames-proven-from-the-diff.md): criteria A, C and D: identifier renames are proven from the diff instead of the rename map, without aliases for apps; `check:language` also judges names
Revised: 2026-12-30: phase 9 is done (spec `english-conversion-contract`): every parser reads only the English word and `check:language` is strict per change. The plan, the tools of the conversion and the rename map are gone, so the map is no permanent bridge: git holds it, and `docs/normen-vervallen.md` keeps the old R-ids. Criterion E lapses (owner, D11 of that spec)

Thresholds: risk class A3 (R-CODE-10 changes; until phase 9 the language rule is not strict to 0 and the parsers accept two languages) and risk class A4 (accepted ADRs are revised and translated in phase 4). Trigger: owner decision
(2026-12-02), worked out with the main session; the merge by the owner is the decision. Plan and checklist:
`docs/english-conversion.md` (gone since phase 9); glossary: [`docs/glossary.md`](../../glossary.md).

## Context

R-CODE-10 asks for Dutch UI and English code, commits and branches, with an exception for the harness (`scripts/`,
`rails/`, `.claude/`, `.github/`, their tests, `pnpm` script names, `rails/*` lint rule names and keys in `.claude/*.json`)
and none for docs. The result is a mixed repository: on `main` at `1a38f66` (2026-12-03) about 273k lines in 2,140
tracked files, of which about 48k lines in about 1,830 files carry Dutch marker words and about 360 file names are Dutch
(heuristic count with a word list; phase 1 replaces it with `check:language`).

Issue #407 (closed; parked in the roadmap as "R-CODE-10 consequent") planned an earlier version: English technical names,
Dutch UI, stable R-ids, no ADR translation as a side effect. The owner chose a wider goal. Three deliberate deviations
from #407:

1. The UI becomes English by default with a language per app; #407 kept the UI Dutch.
2. R-id prefixes are renamed (with a permanent alias table); #407 kept R-ids stable.
3. ADRs are translated, each with a revision line; #407 excluded ADR translation as a side effect.

The other findings of #407 still hold: no measured gain in tokens or speed is claimed; #402 (a text check missed a
language variant) and #393 (norm words) stay open on their own and shape the checks of this plan.

## Decision

1. **Goal.** Everything in git is English: code, identifiers, comments, tests, docs, the rulebook, agent instructions,
   hooks, scripts, file names, CI, GitHub text (PRs, issues, lessons, review comments) and everything code prints. The
   agent replies in the language the user writes in; there is no setting. The conversion runs to the end before other
   work; only emergency fixes run in between. ST-09 (trial app) starts after it.
2. **Transition.** Existing Dutch text keeps applying until its phase translates it. New files and every text unit that
   a PR adds or rewrites (paragraph, list item, table row, rule, comment block) are English. A small edit inside an
   existing Dutch unit may stay Dutch until that unit's phase. Keywords a parser reads stay Dutch until phase 2 makes the
   parser read both languages (P1); the list is risk map item 1 of the plan, which phase 1 replaces with a scan of the parsers. Among them: spec and ADR statuses, `Status:`, `Toets:`, `(nieuw)`, `(voorbeeld)`,
   `n.v.t. — reden`, `Herzien:`, `Wijzigt`, `Herziet`, `Vervangt` (read by the reviewer), roadmap headings, `fase <n>`, `aanleiding:`, `terug als:`,
   the spec template headings, and in GitHub text the PR section `## Leerpunt` and the lesson issue form.
3. **UI.** English by default, language fixed per app at build time. The template ships English and Dutch, both complete
   and tested; existing Dutch texts move to the Dutch language set. No language switcher for end users, no i18n library
   (no new dependency), two language sets with a type check on equal keys. This is a feature with its own spec before any
   UI text is translated; it covers `<html lang>`, date and number locale, validation messages (zod in `src/shared`),
   `src/core/web/copy/{ui,errors}.ts`, `src/web/copy/`, mail texts and e2e fixtures. Until it is built, UI text stays Dutch.
4. **R-ids.** Prefixes are renamed, numbers stay: WERK→WORK, PRINC→PRIN, LAAG→LAYER, ROL→ROLE, UIT→EXC, OPSL→STOR,
   FASE→PHASE. A permanent alias table maps old to new. During the transition `feiten.mjs`, `check-docs` and role gate
   messages accept both; a strict check refuses old ids in new or changed lines, except in
   `docs/normen-vervallen.md` and the rename map. One mechanical PR after the rulebook
   phase; proof: per id, the number of occurrences before equals after. `docs/normen-vervallen.md` gets one line
   `old → new` per renamed id (R-DOC-07); it is the alias table.
5. **GitHub.** PRs, issues, lessons and review comments are English. The label `leerpunt` is renamed to `lesson` (renamed,
   not recreated), with the labels `leerpunt-onvolledig` and `leerpunt-zonder-bewijs`. Existing issues and PRs stay as they are.
6. **What the owner sees and types is English:** skills `/deliver` (was `opleveren`), `/migration`, `/new-route`,
   `/new-screen`, `/new-component`, `/new-integration`, `/adopt-design`; status line, notifications, script output.
7. **History.** ADRs are translated, each with a revision line (R-CI-05). `docs/reviews/` and `docs/roadmap-archief.md`
   are frozen in Dutch with an English summary at the top (a fixed exception of the language check). Only
   `docs/template-changelog.md` is translated, with no exception from the strict check. No release during the conversion.
8. **Database.** Column `app.roles.beheer`, parameter `p_beheer`, functions `has_counted_beheer` and
   `roles_keep_one_beheer` and every Dutch `raise exception` message and detail in the live functions (18 distinct messages in 22 statements and 1 distinct detail in 5 at `1a38f66`;
   an earlier count said 8) change in a new migration (expand, then contract), with pgTAP, an ADR for risk class A2 and a regenerated snapshot. Committed migrations never change.
9. **Protected files** (`.claude/settings.json`, `.claude/hooks/`, `.claude/skills/`, `.claude/agents/`): the main session
   edits with Edit, with owner approval per change; the owner merges.
10. **Pace.** Phased, about 50 PRs, one area per PR (plan, "Phases").
11. **Apps.** No app exists yet, so no transition release or migration script for apps. An app created after phase 9
    is born English; `app:init` and its generators change with phase 8.
12. **Release 0.4.0** goes out before phase 1 (owner decision, 2026-12-03); no release during the conversion.

## Glossary

Frozen terms (P4); the full list, with the proposed terms this PR adds, is in [`docs/glossary.md`](../../glossary.md).
eigenaar=owner · hoofdsessie=main session · werkstraat=workflow · rolhek=role gate · kooi=cage · leerpunt=lesson ·
besluit-PR=decision PR · eigenaarpad/gate-pad=owner path/gate path · licht/volledig=light/full · beperkte fix=limited fix ·
risicowerk/kritiek werk=risk work/critical work · spec statuses voorstel/goedgekeurd/gebouwd/vervallen=
proposed/approved/built/withdrawn · ADR statuses voorgesteld/geaccepteerd/vervangen door/vervallen=
proposed/accepted/superseded by/withdrawn · `Toets:`/(nieuw)/(voorbeeld)=`Test:`/(new)/(example) ·
`n.v.t. — reden`=`n/a — reason` · `Herzien:`=`Revised:` · roadmap Nu/Volgende/Geparkeerd/Besluiten=
Now/Next/Parked/Decisions, `terug als:`=`back when:`, `aanleiding:`=`trigger:` · schil=shell ·
feiten/recepten/meting/leespad=facts/recipes/metrics/reading-path · schaduw(modus)=shadow (mode) ·
onderhoudsmodus=maintenance mode · moet/mag/nooit/alleen=must/may/never/only (never "should" for "moet").

## Phases

0 decision (this PR) · 1 tools (invariance checks, `check:language` in shadow, rename map, `.git-blame-ignore-revs`) ·
2 expand (parsers and config keys read Dutch and English, G1/G2, aliases, double CI names) · 3 rulebook (framework,
AGENTS, CLAUDE, dod, agents, rules, skills; G3) · R-id rename · 4 docs (ADRs with `Revised:`, specs, operations, UI docs,
roadmap, changelog, and every other doc no phase owns) · 5 comments · 6 strings, tests and templates · 7 identifiers · 8 file names, skills, hooks, scripts, jobs, label ·
UI language spec and UI texts · API contracts · DB migration · 9 contract (Dutch out of the parsers, aliases out,
`check:language` strict). Phases 2 and 9 are strictly sequential; in between, areas may run in parallel.

## Acceptance criteria

Principles: P1 expand → migrate → contract, never a moment where a gate does not recognise a document; P2 content,
identifiers and file names never in the same commit, renames with `git mv` at ≥ 90 % similarity; P3 invariance proven by
machine; P4 one frozen glossary; P6 no history rewrite (P5 was dropped; the numbers stay). The ids A, G, B, C, D below are
not the risk classes of R-WORK-06.

- **A behaviour:** all gates green; test inventory per file equal or grown (`it`/`test`/`describe` and `expect` counts
  do not drop, no new skip or todo; growth is a note); changed assertions equally specific; comment-only commits have a byte-equal token stream without
  comments; identifier renames have an equal AST after the rename map; role gate refusals stay refusals.
- **G gates equally strict:** G1 red fixtures per parser in Dutch and English (after the contract, Dutch input is red, not
  silently ignored); G2 double run during expand (parser on the corpus and on a machine-translated English copy: same
  result); G3 back-translation by a separate agent, for rulebook files only. Shadow mode (ADR 0106) only for the new
  `check:language`.
- **B docs:** per file an equal multiset of code spans, paths, URLs, R-ids, ADR numbers, AC ids and numbers; equal
  structure (headings, list items, table rows); links and anchors resolve; glossary check.
- **C names:** one machine-readable rename map; external names atomic (first both, then the old one goes); end state has
  no Dutch path, script, job or skill name.
- **D language check** `check:language`: ratchet per directory, only down, end state 0 outside the closed list of
  exceptions (`docs/reviews/`, `docs/roadmap-archief.md`, `docs/glossary.md`, fixtures that test Dutch on purpose, the
  Dutch UI language set, committed migrations, merged changelog fragments and the rows of `docs/normen-vervallen.md`); a detector with its own test corpus; plus a reading round per directory.
- **E** afterwards one trial session in Dutch and one in English.
- The tools of phase 1 first get tests with deliberately wrong input that must be red.

## Alternatives

- **Keep #407 (Dutch UI, stable R-ids, untranslated ADRs):** leaves two languages in the rulebook and the history and a
  Dutch-only UI for apps that need English.
- **Translate in one big PR:** cannot be reviewed, and breaks the parsers that read Dutch keywords.
- **Rename R-ids without aliases:** breaks every reference in history, issues and PRs.
- **An i18n library for the UI:** a new dependency for two fixed language sets.

## Consequences

- About 50 PRs; other work is frozen until phase 9, apart from emergency fixes. ST-09 and ST-14 are parked until then.
- R-CODE-10 is rewritten in this PR; `AGENTS.md` gets the language rule within its budget.
- The rename map, the alias table and the glossary become permanent bridges to the Dutch history.
- Accepted risk: until `check:language` runs strict to 0 (phase 9), it only stops the Dutch count of a directory from rising; the rest is enforced by review.
