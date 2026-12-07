# 0074 — A changed ADR itself says by which ADR

Status: accepted

Revised: 2026-11-12 (#692): door ADR 0089 punt 2 en 6, in de template deels: punt 2 en 4, vervalt: de herzieningsregel en de check daarop; blijft in een app: de check voor een wijzigend app-ADR (0100 en hoger)
Revised: 2026-11-12 (#696): door ADR 0089 punt 4, 5 en 8, de vorige regel vervalt: punt 2 en 4 vervallen als check (`adrHerzienViolations` hoort niet bij wat in `check-docs` blijft); een herzieningsregel blijft een werkafspraak; de grens "vanaf 0100" vervalt
Revised: 2026-11-16 (#744): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Revised: 2026-11-18: gewijzigd door [0097](0097-herzieningsregel-zonder-pr-nummer.md) punt 1 en 2: in punt 2 heeft de regel geen PR-nummer meer nodig (`Herzien: JJJJ-MM-DD: wat`); een nummer mag nog
Revised: 2026-11-19: verwijzingen naar verwijderde documenten wijzen naar de opvolger of zijn weg (spec vervallen-documenten-weg)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0046](0046-werkstraat-en-beslisroute.md) point 2 (a revision line is from now on also mandatory when a later ADR
changes a point without rewriting the text); supplements [0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md) point 1
(the rulebook is binding). Threshold: A4 (convention about accepted ADRs) and a new check in `check-docs`. Worked out in:
R-CI-05 in `docs/framework.md` (the check lapsed with ADR 0089 point 5). Trigger: review of 3 November 2026, finding P8b.

## Context

A new ADR often changes a point of an older ADR without touching that older ADR. The header line of the new ADR says
so ("Changes 0046 points 30, 31 …"), the old ADR does not. Twelve accepted ADRs change another accepted ADR in that
way. ADR 0046 counts 194 lines, part of which has been changed by 0054, 0056, 0057, 0062, 0063 and 0069;
only the change by 0063 is in 0046 itself, as a revision line. Whoever opens 0046 does not see which points still apply.

The rulebook is binding (R-DOC-03), so an agent that only follows `docs/framework.md` does not go wrong. But the why is
in the ADRs, and whoever opens an ADR to read that why reads a point that no longer applies as applying. That costs reading
time and leads to wrong conclusions, and it gets worse with every new ADR.

The mechanism to say so already exists: the revision line `Herzien: JJJJ-MM-DD (#NNN): wat` (R-CI-05), which
`check-document-status` and the role gate know and which is allowed only in a decision PR. What is missing is the duty to
write it when a later ADR changes the point, and a check that enforces that.

## Decision

1. **The source is the header line of the new ADR.** An accepted ADR B that changes another accepted ADR A names that in
   the header (before the first `## ` heading) with the existing form: `Wijzigt`, `Herziet` or `Vervangt`, a link to A and,
   where points are concerned, the point numbers. `Vult … aan` changes nothing: the text of A stays valid.
2. **A gets a revision line that names B.** In the same PR as B, A gets a line
   `Herzien: JJJJ-MM-DD: gewijzigd door <link naar B> punt N, M` (form according to 0097) (without a point number: what B changes, in a few words). An
   existing revision line in A that names B also counts (like the lines that 0063 put in eight ADRs). The text of the
   points themselves does not change; a marking in the middle of the text is not needed.
3. **No new exception.** This is a rewrite according to R-CI-05. A superseded or withdrawn ADR gets no line.
4. *(withdrawn, see 0089 point 5)*
5. *(withdrawn: carried out)*

## Alternatives

- **A marking `(herzien door NNNN)` at the point itself** (the proposal from the review). More precise for the reader, but the guard
  sees every marking as a rewrite, so a revision line is needed anyway, or the guard must get an exception
  (A3, on a protected path, in its own PR beforehand). Two mechanisms for one goal; the revision line already names the points.
- **Only derive, nothing in the old ADR.** `feiten.mjs adr` could show per point that it has been changed. Cheap, but
  whoever opens the ADR with Read or on GitHub does not see it, and that is exactly the reader who goes wrong here.
- **Periodically consolidate old ADRs** (as 0039–0051 did). Cleans up once, but without a check the gap grows again
  afterwards. Can come later alongside this decision.
- **Do nothing; the rulebook wins anyway.** True for the behaviour, not for the reading time and the explanation to the owner.

## Consequences

- Every PR with a new ADR that changes an older ADR also touches that older ADR (one revision line); the reviewer thus sees
  in the diff which point lapses.
- A free wording in a header line ("the fixed role order") stays possible; the revision line then says in words what.
