# 0053 — Closed ADRs move to `docs/adr/archief/`

Status: accepted

Revised: 2026-10-30 (#385): de gevolgregel over mandaatrecords in `.claude/decisions.json` vervalt; de records gaan weg
([0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md)).
Revised: 2026-11-12 (#692): door ADR 0089 punt 2, in de template deels: punt 1 en 2, vervalt: het archief wijzigt niet en verdwijnt niet; blijft: verhuizen onder dezelfde naam mag, nummers worden niet hergebruikt
Revised: 2026-11-12 (#696): door ADR 0089 punt 1, 5, 6 en 7, de vorige regel vervalt: punt 1, 2, 3, 4 en 5 vervallen; het archief verdwijnt bij de verhuizing, de guard die het bewaakte verdwijnt, en `docs/template/adr/` heeft geen archief (git is de historie); nummers zijn uniek per map; `feiten.mjs adr` toont twee lijsten, app eerst
Revised: 2026-11-16 (#744): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git; anders dan de regel van #696 zegt, blijven punt 1 tot en met 5 gelden voor het archief in een app
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Threshold: A4 (the route from [0046](0046-werkstraat-en-beslisroute.md) points 2 and 5 for ADRs with an owner status) and A3 (a
guard allows a transition that it refuses today).

## Context

Of the 53 ADRs in `docs/adr/`, 39 are `vervangen door NNNN` or `vervallen`: 284 of the 393 KB. The consolidation (0039–0052)
took over their content, but every `grep`, every list from `feiten.mjs adr` and every agent that looks for "the ADR about X"
hits the old text first. Trigger (framework §1): measured friction from the owner review "template slimmer and faster".

## Decision

`docs/template/adr/` has no archive (0089 point 1); the role gate and checks still enforce what follows for
`docs/adr/archief/` in an app.

1. **Moving is allowed, changing is not.** An ADR that has `vervangen door NNNN` or `vervallen` on main may move to
   `docs/adr/archief/` under the same file name, byte for byte. The role gate refuses every other write in `archief/`.
2. **A4 also applies in the archive.** An archived ADR is an ADR document: its text and status do not change and it is not
   deleted; every content change there gives `a4`.
3. **Numbers keep counting.** The next free number and the check for duplicate numbers count `docs/adr/` and `archief/` together;
   a number is never reused.
4. **Links stay checkable.** `check-docs` resolves a link to `docs/adr/NNNN-*.md` against `docs/adr/` or `archief/`, and a
   relative link from `archief/` as if the file were still in `docs/adr/`. Links outside `docs/adr/` move to the new path
   in the same PR.
5. **Lists show the active part.** `feiten.mjs adr` shows `docs/adr/` without the archive; the archive counts for numbers and
   for `vervangen door NNNN` references.
6. *(withdrawn: carried out)*

## Alternatives

- **Leave them in place:** nothing to build, but the noise stays and grows with every consolidation.
- **Move them and rewrite the links:** the links work on GitHub, but the text changes; then "unchangeable" can no longer
  be checked byte for byte and every correction calls for a judgement.

## Consequences

- Relative links in archived ADRs point to a path that does not exist on GitHub; the check catches them, a reader does not.
- A `vervangen door` chain stays traceable: the number refers, not the path.
