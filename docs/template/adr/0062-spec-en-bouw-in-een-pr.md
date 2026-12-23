# 0062 — Spec and build in one PR

Status: accepted

Revised: 2026-10-30 (#379): punt 4 geldt ook na de merge; voor een gemergde PR vervalt "de PR open is" uit 0046 punt 10 en
volgt het bouwbewijs uit de mergecommit (spec `gebouwd-na-merge` (vervallen)).
Revised: 2026-10-30 (#385): in punt 2 vervallen "gate-label" en "of mandaat"
([0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md)).
Revised: 2026-11-04 (#535): gewijzigd door [0079](0079-een-padtabel.md) punt 2, de kritieke paden komen uit de kolom
`besluit: besluit-pr` van de padtabel in `.claude/gates.json`, niet meer uit een lijst in `scripts/kit/lane.mjs`
Revised: 2026-11-05 (#541): gewijzigd door [0080](0080-specarchief-en-bouwvorm.md) punt 4, ook voor een gemergde PR vervalt de vorm met SHA;
`gebouwd # #<PR>` noemt dan de gemergde bouw-PR
Revised: 2026-11-12 (#692): door ADR 0089 punt 1 en 3, in de template deels: punt 2 en 5, vervalt: kritiek werk en elk ADR eerst in een aparte besluit-PR; blijft: spec-review, spec vóór code, eigenaarmerge
Revised: 2026-11-12 (#696): door ADR 0089 punt 5 en 8, de vorige regel vervalt: geen lane in de template; zodra de GitHub App bewezen is, verdwijnt `check-document-status`; punt 2 en 5 (kritiek werk eerst in een besluit-PR) en de volgorde uit punt 3 worden afspraken die de eigenaar met zijn goedkeuring op de PR beslist; de spec-review blijft
Revised: 2026-11-12 (#703): punt 2 en 5, in de template gaat ook kritiek werk in één PR; de besluit-PR blijft een afspraak in een app (ADR 0090 punt 4)
Revised: 2026-11-16 (#744): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Revised: 2026-11-18 (#805): gewijzigd door [0095](0095-gebouwd-zonder-pr-nummer.md) punt 1 en 3, punt 4: `status: gebouwd`
zonder PR-nummer; de toets van `docs:status` na de merge vervalt, en daarmee de eerste regel hierboven
Revised: 2026-11-19: verwijzingen naar verwijderde documenten wijzen naar de opvolger of zijn weg (spec vervallen-documenten-weg)
Revised: 2026-11-22: gewijzigd door [0104](0104-gebouwd-uit-ac-dekking.md) punt 1, 2 en 7, punt 4: de spec gaat niet meer met de hand naar `gebouwd`; ze is gebouwd zodra elk levend AC een test op `main` heeft; geldt vanaf de bouw-PR
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revised: 2026-12-23: by [0128](0128-brief-for-full-work.md): spec and build in one PR is now the form of ultra; full has a brief in the PR

Changes [0046](0046-werkstraat-en-beslisroute.md) points 5, 10, 12, 14 and 15. Threshold: A3 (the lane check in
`check-document-status` allows more) and A4 (agreements from an accepted ADR). Elaboration: [spec gebouwd-zonder-nummer](../specs/gebouwd-zonder-nummer.md), gebouwd-zonder-nummer/AC-13 and gebouwd-zonder-nummer/AC-14.

## Context

The owner wants spec and build in one PR (task 2026-10-29): the separate spec PR and the status commit afterwards hold up the flow.
Measured friction (P1, P6): every full piece of template work cost two PRs, each with its own CI loop, for example #362 and #346
(app-init trial) and #371 and #372 (sandbox). After that `gebouwd` costs one more CI round on a status commit, which moreover
turns red after a `git merge origin/main` (lesson #314).

The cause is the narrow feature lane from 0046 point 14: only one new mini spec, and no `src/core`, no path from
`voorReview` and no changed existing test. Nearly all template work falls outside it. The early stopping point that the separate
spec PR gave is worth little for ordinary work: a rejected PR costs only agent time, and the owner judges spec and code
together at the merge anyway.

## Decision

1. **One PR is the default.** One or more specs with an owner status (new, full or mini, or a substantive change
   to an approved spec) may go together with code, tests and docs in one PR. The merge by the owner stays the decision
   (0046 point 1); rejecting stays closing the PR.
2. **Critical work in an app first in a separate decision PR (R-WORK-05); in the template in one PR (0090 point 4):**
   - every ADR (new, rewritten, superseded or withdrawn);
   - auth and data isolation: `src/core/api/auth/`, `src/core/api/db/`, `db/init/`, a migration outside the owner table pattern
     from `new:resource`, and a changed or deleted migration;
   - the safeguards themselves: the paths in `altijdVragen` (CI, hooks, Claude settings, the gate and decision registry,
     dependencies) and the scripts that judge decisions and merges.
   When in doubt, it counts as critical. For other `src/core`, `scripts/`, `rails/` and instructions, CODEOWNERS,
   the role gate and the owner review still apply; a spec in the PR gives no extra write permissions.
3. **Securing the spec in the same PR.** Before the build, every spec in the PR gets a spec review by an independent
   reviewer, who also checks the choice "not critical". The spec is in the PR in a commit before the first commit with code or
   tests. The PR description opens with what is being decided and the result of the
   spec review.
4. **`gebouwd` in the same PR.** A spec may go straight to `status: gebouwd` in the PR that holds its implementation, without a
   PR number and without a status commit afterwards (0095 point 1). The build proof is then the ruleset on main, which demands the mandatory
   checks on the merged head. If the implementation is already on main, a later PR sets the line by hand (0095 point 3).
5. *(withdrawn, see 0089 point 5 and 0090 point 4)*

## Alternatives

- **Leave everything as it was:** two PRs and a status commit per piece of work; the measured friction stays.
- **Critical work in one PR too:** loses the stopping point before work on auth, RLS or the safeguards themselves, where an error in the
  design costs the most and the checks that guard the work change themselves.
- **Spec review only by the owner in the session:** again calls for a waiting point; the reviewer does it without waiting and the
  owner sees the result in the PR.
- **`gebouwd` automatically after the merge:** a docs step after the merge deliberately does not exist (framework §8).

## Consequences

Ordinary full work is one PR with one CI loop. Lesson #314 lapses for new work. Metrics (P6): the number of PRs per spec up to the final status on main,
before (baseline two PRs and a status commit) and after the first five specs under this decision.
