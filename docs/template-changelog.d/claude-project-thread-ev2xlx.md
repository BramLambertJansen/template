---
kind: removed
---

- The CI job `leerpunt-bewijs` is removed, with `.github/workflows/leerpunt-bewijs.yml` and
  `scripts/kit/leerpunt-bewijs.mjs`; a PR no longer proves a lesson's test on the old code and its lesson lines are not
  checked. The section `## Lesson` with its evidence line stays (spec `docs/template/specs/leerpunt-bewijs-weg.md`,
  ADR 0078).

### When updating

- `leerpunt-bewijs` leaves `requiredChecks`. The owner runs `scripts/github-ruleset.sh <owner>/<slug>` from a checkout of
  the update branch before the merge (`docs/nieuwe-app.md`, template update step 10), otherwise the update PR waits for a
  check that never reports.
