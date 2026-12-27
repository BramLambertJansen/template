# 0059 — Learning loop from app to template

Status: accepted

Revised: 2026-11-04 (#534): gewijzigd door [0078](0078-leerlus-met-bewijs.md) punt 1, 3, 4 en 7 (signaleren in elke sessie, MCP als schrijfweg in de cloud, wie verwerkt, meten; nieuw: sluitbewijs en issue-check)

Revised: 2026-11-05 (#543): gewijzigd door [0081](0081-leerlus-schrappen-en-vereenvoudigen.md) punt 1, 2 en 4 (signaal bij inefficiëntie, veld Onderbouwing, plek Schrappen of vereenvoudigen vóór de ladder)

Revised: 2026-11-12 (#696): door ADR 0089 punt 6, in punt 2 wordt "ADR (vanaf 0100) in de app" een ADR in `docs/adr/` van de app; de nummerreeks vervalt
Revised: 2026-11-16 (#744): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Revised: 2026-11-18 (#801): gewijzigd door [0094](0094-templaterelease-als-eenheid-van-een-update.md) punt 1, in punt 5: verspreiden via de merge van de volgende `template-v`-releasetag, niet via `git merge template/main`
Revised: 2026-11-22: gewijzigd door [0107](0107-gedragsbaseline-voor-tekstwijzigingen.md) punt 1–4, in punt 4: een les die op Skill, Padregel of AGENTS.md landt, bewijst het gedrag met een baseline van drie runs zonder en drie met de wijziging
Revised: 2026-11-22: gewijzigd door [0105](0105-begrensde-fixlus.md) punt 6, in punt 1: een "mislukte correctiepoging" is een fix na een blokkerende reviewbevinding (de fix na ronde 1 en die van de verse developer), geen reviewronde
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-23: changed by [0127](0127-stricter-learning-loop.md): a lesson becomes an issue at the second occurrence or when it is serious (points 1 to 3), an app sorts first and sends the template problems itself (points 2 and 3), the lesson step runs before the merge (point 1), a solved lesson that returns takes another form (point 5); in force once tickets 61 and 69 are built

Revised: 2026-12-23: changed by [0107](0107-gedragsbaseline-voor-tekstwijzigingen.md) points 3 to 6, in point 4: one failed run on the old text, and as many passed runs on the new text as it took to see it, instead of three and three
Revised: 2026-12-27: by [0133](0133-apps-only-from-the-starter.md) points 1 and 2, in point 5: a lesson spreads with the next release, which an app takes over with `kit:update`, not with a merge

Threshold: A3 (the agent gets a new write permission outside its own repo: creating an issue in the template repo).
Owner decision 2026-10-27; the merge by the owner makes it binding. Elaboration: [spec leerlus](../specs/leerlus.md).

## Context

Framework §1.5 (rails grow with evidence) and P1 (no extension without a trigger) ask that lessons from apps come back
to the template. Today that only happens when someone remembers it: the closing question of `opleveren` has no follow-up, the
ST-09 protocol asks for template findings but has no fixed channel, and an app may not change the template (ADR 0040).
Baseline: zero template improvements brought back from apps. Always-loaded prose may not grow (framework §9).

## Decision

1. **Signal** in every session (0078 point 4) at fixed moments: the closing question of `opleveren` after the merge, the third CI round on
   the same cause (stop reason b), an owner correction (already counted by `pnpm meting`), a blocking review finding
   and a second failed correction attempt. The closing step of `opleveren` collects all five from the session.
2. **Record** according to the template's issue template `leerpunt`, with the fields "Soort", "Bron", "Kosten" (counts
   only), "Generieke reproductie", "Voorstel voor de plek" on the ladder, "Template-SHA van de app" and optionally `eerder: #nnn`.
   Kinds: "Doorgeglipte fout", "Herhaald handwerk", "Onduidelijke instructie", "Ontbrekend component", "Wrijving in de werkstraat",
   "Valkuil zonder check", "Efficiëntie van de code", "Kracht van de coding agent" and "Tokenefficiëntie".
   A lesson that only applies to that app does not become an issue but a path rule, spec or ADR in `docs/adr/` of the app.
3. **Bring back**: the only channel is a GitHub issue in the template repo with the label `leerpunt`. A generic reproduction,
   no app code, app data or secrets. The main session may create the issue without asking with `gh issue create`, but only
   in the template repo and with the label `leerpunt`. Every other `gh issue create` stays the ordinary permission request to the
   owner: this decision sets the channel for lessons and does not ban other issues. Triage stays with the owner.
4. **Process** according to 0078 point 5, along the existing workflow. The lesson lands as high as possible on the
   ladder type → check → golden path/generator → skill → path rule → `AGENTS.md`; a check starts with a fixture that
   fails on the old code (framework §1.5).
5. **Spread** through the existing `git merge template/main`. A recurring error gets a new issue with
   `eerder: #nnn`: the signal that the rail does not work.
6. **Carried out within ST-09**, without a new roadmap item (ST09-08, -09 and -11 already ask for this).
7. **Measure** (P6): after ST-09 the number of lesson issues, the number picked up (0078 point 6) and the number of repeats
   (`eerder:`), against the baseline of zero.

## Alternatives

- **Shared agent memory or an always-loaded lessons file.** Rejected: grows without limit, cannot be checked and
  clashes with framework §9.
- **A registry in the app or a second registry in the template.** Rejected: two sources for one fact (P7); GitHub
  Issues already have status, labels and references.
- **Only the owner files issues.** Rejected by the owner: it costs him an action per lesson, and lessons get lost.
- **The app changes the template automatically.** Rejected: bypasses triage, the workflow and the owner merge.

## Consequences

- A new permission for the main session; subagents create no issues. The content of an issue (no app data) cannot be
  enforced technically: the agent shows the text in the final message and the owner checks it at triage.
- No telemetry to the outside: `pnpm meting` stays local; the issue holds only counts.
- No lesson without a reproduction; the owner closes such an issue.
