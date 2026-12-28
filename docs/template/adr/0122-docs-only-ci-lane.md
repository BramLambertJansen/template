# 0122 — A docs-only PR runs a short CI lane

Status: accepted

Revised: 2026-12-22: point 1, `.kit/budget.json` no longer comes along next to a document; the file is gone (spec
`budget-per-pr`).
Revised: 2026-12-27: by [0133](0133-apps-only-from-the-starter.md) point 4: the part `checks` of `check:new-resource` still runs on a docs-only PR, now in the assembled starter, where some documents ship

Changes [0057](0057-risicogestuurde-werkstraat.md) (point 2 and "Selective CI is dropped"),
[0058](0058-beperkte-fixroute-en-volledige-featurestraat.md) point 6, [0073](0073-een-proefkopie-per-pr.md) point 3,
[0076](0076-ci-in-delen.md) points 1 and 2, [0096](0096-pnpm-store-in-de-ci-cache.md) point 3 and the text of R-CI-08. Threshold:
A3 (a required check does less on some PRs) and A4 (accepted decisions change). Worked out in:
[spec](../specs/docs-lane.md). Trigger: the framework refactor, plan B9 and ticket 21; the merge by the owner is the
decision.

## Context

Every PR runs the full CI, also one that only changes a plan or an ADR. Such a PR waits for the browser tests
(`ui:check 1/2` took 385 s in the run of #1594, the longest job) although no database, browser or image job reads a
document. In the 319 failed PR runs from 10 October to 22 December 2026, no slow job or image job failed on a docs-only PR
because of its docs: four times one was red, once because Docker Hub did not answer and three times on a browser test.

Two gates do read docs. `gate:fast` holds `check-docs`, the budget and many tests that read a document by path.
`check:new-resource` runs those same gates in a copy that became an app, where some docs rules differ.

## Decision

1. **A classifier decides, and fails closed.** A job `docs-lane` compares the PR with its base. The lane is `docs` only when
   every changed path is a normal Markdown file under `docs/`. Everything else is `full`: another path, a symlink or executable
   file, an empty diff, no base, a push to `main`.
2. **`docs/operations/**` is never docs-only.** Checks and tests execute what is written there (`recepten.md`).
3. **What the lane leaves out.** The four parts of `gate:slow`, the image build, and the two test halves of
   `check:new-resource`. `gate:fast` runs whole, and so does the part `checks` of `check:new-resource`.
4. **The required names stay and never pass on a bare skip.** The summarising job accepts a skipped part only when
   the classifier itself succeeded and said `docs`. A failed, cancelled or missing classifier is red.
5. **`main` always runs everything.** The full CI after the merge is the backstop for what the lane left out.
   A newer push to `main` cancels a running one, so the backstop holds for the newest tree, not per merge.

## Alternatives

- **A `paths` filter on the workflow.** The required checks then never report and the PR hangs, or GitHub counts the
  skipped job as passed without anyone having judged the diff.
- **Leave out `check:new-resource` completely.** One job fewer, but then nothing checks the docs in the form an app gets.
- **Keep the test halves of the copy too.** They run the same tests on the same docs as `gate:fast`; the few files that
  `app:init` rewrites do not come from the PR's docs.
- **Leave it as it is.** No risk, but every plan change keeps waiting for, and failing on, browser tests.

## Consequences

- A docs-only PR waits for `gate:fast` (about 290 s) instead of `ui:check` (about 385 s), runs seven heavy jobs fewer and
  can no longer turn red on a flaky browser test.
- Every other PR waits some 15 seconds longer for the slow jobs, because they start after the classifier.
- Accepted risk: a docs change that only breaks a test half in the copy shows up on `main` instead of on the PR.
- Fallback: if a docs-only merge turns `main` red on a job that the lane left out, the classifier always answers `full` until
  the owner decides.
