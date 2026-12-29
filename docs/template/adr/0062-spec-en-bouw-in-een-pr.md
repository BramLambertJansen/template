# 0062 — Spec and build in one PR

Status: accepted

Revised: 2026-10-30 (#379): point 4 also applies after the merge; for a merged PR "the PR is open" from 0046 point 10 lapses and
the build proof follows from the merge commit (spec `gebouwd-na-merge` (withdrawn)).
Revised: 2026-10-30 (#385): in point 2 "gate label" and "or mandate" are withdrawn
([0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md)).
Revised: 2026-11-04 (#535): changed by [0079](0079-een-padtabel.md) point 2, the critical paths come from the column
`besluit: besluit-pr` of the path table in `.claude/gates.json`, no longer from a list in `scripts/kit/lane.mjs`
Revised: 2026-11-05 (#541): changed by [0080](0080-specarchief-en-bouwvorm.md) point 4, for a merged PR too the form with SHA lapses;
`gebouwd # #<PR>` then names the merged build PR
Revised: 2026-11-12 (#692): by ADR 0089 points 1 and 3, in the template partly: points 2 and 5, lapses: critical work and every ADR first in a separate decision PR; stays: spec review, spec before code, owner merge
Revised: 2026-11-12 (#696): by ADR 0089 points 5 and 8, the previous line lapses: no lane in the template; as soon as the GitHub App is proven, `check-document-status` disappears; points 2 and 5 (critical work first in a decision PR) and the order from point 3 become conventions that the owner decides with their approval on the PR; the spec review stays
Revised: 2026-11-12 (#703): points 2 and 5, in the template critical work also goes in one PR; the decision PR stays a convention in an app (ADR 0090 point 4)
Revised: 2026-11-16 (#744): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-11-18 (#805): changed by [0095](0095-gebouwd-zonder-pr-nummer.md) points 1 and 3, point 4: `status: gebouwd`
without a PR number; the check of `docs:status` after the merge lapses, and with that the first line above
Revised: 2026-11-19: references to removed documents point to the successor or are gone (spec vervallen-documenten-weg)
Revised: 2026-11-22: changed by [0104](0104-gebouwd-uit-ac-dekking.md) points 1, 2 and 7, point 4: the spec no longer goes to `gebouwd` by hand; it is built as soon as every live AC has a test on `main`; applies from the build PR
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
