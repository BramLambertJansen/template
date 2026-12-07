# 0054 — `gebouwd` in the build PR, proven by the merge

Status: accepted

Revised: 2026-11-03 (#469): gewijzigd door [0057](0057-risicogestuurde-werkstraat.md) (de activering)
Revised: 2026-11-05 (#541): gewijzigd door [0080](0080-specarchief-en-bouwvorm.md) punt 1 en 5, `docs:status` schrijft ook na de merge alleen
`# #<PR>`; bestaande regels met `; gevalideerd: <sha>` worden omgezet
Revised: 2026-11-12 (#696): door ADR 0089 punt 2, 5 en 8, punt 2 vervalt met `check-document-status`: `gebouwd` in de bouw-PR is een afspraak; punt 4, de ruleset eist precies `requiredChecks`; punt 3 blijft: het bouwbewijs is de merge
Revised: 2026-11-16 (#744): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Revised: 2026-11-18 (#805): gewijzigd door [0095](0095-gebouwd-zonder-pr-nummer.md) punt 1 en 3, `status: gebouwd` zonder
PR-nummer in de bouw-PR; `pnpm docs:status` en de route achteraf vervallen
Revised: 2026-11-22: gewijzigd door [0104](0104-gebouwd-uit-ac-dekking.md) punt 1, 2, 5 en 7, punt 1 en 5: niemand schrijft `status: gebouwd`, ook niet achteraf; punt 3: het bouwbewijs blijft de merge, gelezen als de test per AC op `main`; geldt vanaf de bouw-PR
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0046](0046-werkstraat-en-beslisroute.md) point 10, and points 5 and 6 where they name `gebouwd`.
Threshold: A4 (replacing a point of an accepted ADR) and A3 (the guard accepts `gebouwd` without checking the checks itself).

## Context

Today a spec only goes to `gebouwd` after all mandatory checks are green: `pnpm docs:status <spec> gebouwd --pr N` writes
the PR and the validated SHA, and that is an extra commit, push and CI round per spec (`docs/operations/agent-doorloop.md`, "PR en
statussen afronden"). The guard (`canRecordBuilt`, `statusOnlyDiff`) then checks the check runs on that SHA itself and demands that the
later diff touches only status lines and the spec's own roadmap tick. Trigger (framework §1): measured friction, one round per
built spec, from the owner review "template slimmer and faster".

## Decision

1. **The claim is in the build PR.** The main session or the architect writes `status: gebouwd` in the same PR, without a
   PR number and before waiting for green (0095 point 1).
2. *(withdrawn, see 0089 point 5)*
3. **The build proof is the merge.** The ruleset only allows a merge when every mandatory GitHub Actions check is green on
   the head SHA, and that head holds the claim. The validated SHA is no longer in the text; GitHub keeps it with PR N
   (`headRefOid`). `gebouwd` on main means: PR N was merged with green mandatory checks.
4. *(withdrawn, see 0089 point 2)*
5. **Afterwards stays possible.** If the build PR forgets the status, a later PR sets `status: gebouwd` by hand; the route
   with `--pr` is withdrawn (0095 point 3). ADRs have no `gebouwd`.

Supersedes from 0046: point 10 (moment and form).

## Alternatives

- **Status quo, SHA after green:** the guard proves it itself, but every spec costs an extra round.
- **Derive it on reading from git or GitHub, without a status line:** `feiten` and `check-docs` then need the network, and a
  squash merge leaves no head SHA in git.
- **A workflow writes `gebouwd` on main after the merge:** a push to main outside a PR; only possible with its own App, and it
  moves the proof to a token.

## Consequences

- One round less per built spec; measured according to 0046 point 36.
- The guarantee shifts from the guard's own check-run control to the ruleset.
- On a branch `gebouwd` is a claim, not proof; if the owner closes the PR, the claim never reaches main.
