# 0053 — Closed ADRs move to `docs/adr/archief/`

Status: accepted

Revised: 2026-10-30 (#385): the consequence rule about mandate records in `.claude/decisions.json` lapses; the records go
([0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md)).
Revised: 2026-11-12 (#692): by ADR 0089 point 2, in the template partly: points 1 and 2, lapses: the archive does not change and does not disappear; stays: moving under the same name is allowed, numbers are not reused
Revised: 2026-11-12 (#696): by ADR 0089 points 1, 5, 6 and 7, the previous line lapses: points 1, 2, 3, 4 and 5 lapse; the archive disappears with the move, the guard that watched it disappears, and `docs/template/adr/` has no archive (git is the history); numbers are unique per folder; `feiten.mjs adr` shows two lists, app first
Revised: 2026-11-16 (#744): shortened to what still applies; the point numbers are unchanged, the old text is in git; unlike what the line of #696 says, points 1 through 5 still apply to the archive in an app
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
