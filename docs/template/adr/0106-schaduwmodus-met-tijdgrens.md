# 0106 — A new check first runs in shadow, with a threshold named in advance and a mandatory decision

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0091](0091-effecttoets-vervalt.md) (the objection to only logging under Alternatives) and
[0071](0071-rolhek-vooraf-vaste-lijst.md) point 6; the effect check itself does not come back. Threshold: A4 (changes two
accepted ADRs) and A3 (a new check does not yet block during its shadow period). Precondition: R-PRIN-09
and R-PRIN-10, no existing check becomes softer. Wave 4c of the adoption plan (review 2026-11-18, §6). The merge by the
owner is the decision.

## Context

More than 22,000 lines of workflow were built and later removed again. On 12 November 2026 the effect check gave well over 340
reports in one session, none of them a violation, and blocked the Stop hook, `pnpm pr:verify` and `pnpm pr:merge` (0091).
ADR 0071 point 6 had a shadow mode with a measurement series; it was dropped with the effect check. ADR 0091 rejected "only logging" because
nobody reads the log until it goes wrong. That objection applies to a log without an end, not to a log with a fixed end date
and a decision that cannot fail to come.

The building blocks exist: the metrics store per session (`rails/hooks/lib/meting.mjs`, outside git in `<git common dir>/agent-meting`,
only counts and keys, overview `pnpm meting`) and the ratchet with the channels `meldingen` ("let op", never a different
exit code) and `strikt` (always red, never in the baseline) (0065). In CI every skipped test is red (0088 point 3).

## Decision

1. **What may run in shadow.** A new hook in `rails/hooks/`, a new check in `scripts/kit/` or a gate, or an own
   lint rule may at first only log. That also applies to the new part of a tightened check; the existing part
   stays hard. The spec chooses shadow, it is not an obligation. A check that is already hard never goes back to shadow (R-PRIN-09).
2. **Always hard at once:** auth and sessions (R-AUTH), permissions and `can()` (R-CODE-03, R-TEST-03), RLS, grants, roles and
   `security definer` (R-DB-01, R-DB-05, R-DB-09, R-CODE-08), secrets and env (R-SEC-05, R-LAYER-08), error leaks, CSRF,
   headers and rate limit (R-SEC-01 to R-SEC-04, R-SEC-08), dependencies and supply chain (R-SEC-06), the role gate for `.git`,
   self-loading paths, GitHub write actions, identity and skipping or deleting tests (0071 points 1 and 2, R-ROLE-03), skipping in
   CI (0088 point 3), ruleset and required checks (R-CI-01, R-CI-07, R-REPO-02), negative security tests (R-TEST-04), and a
   rail fix after an error that slipped through (R-PRIN-04). When in doubt: hard.
3. **Registry with a threshold in advance.** Every check in shadow is in `.kit/schaduw.json` (protected) with name, spec, the
   R-ids it serves, start date, end date (at most 14 days after the start) and the threshold: which result means "hard"
   (default: at most one false hit in ten, and at least one correct one), which "adjust" and which "remove".
   Without a threshold and an end date, no shadow.
4. **Where hits land.** A hook writes a metrics line `Schaduw` with check and key to the metrics store, never content.
   A check in CI reports via the channel `meldingen` with the prefix `schaduw:`; the exit code does not change. A check in
   shadow runs in full, never as a skip.
5. **The time limit enforces the decision.** The check `schaduw-termijn` reports in the channel `strikt` (red) as soon as the
   commit date of HEAD is after the end date and the check is still in the registry; three days earlier it reports in
   `meldingen` ("let op", exit 0). The commit date counts, not the clock, so that the same commit gives the same result; that this
   date can be set is accepted (R-PRIN-09 forbids getting around it). Extending with the same check and threshold is not possible.
6. **The decision.** Before the end date the main session submits a PR with the counts (`pnpm meting --schaduw` and the
   reports from CI), the threshold and one outcome: **hard** (the check blocks and disappears from the registry),
   **adjusted** (once, only with a changed check or threshold, a new period of at most 14 days) or
   **removed** (code and registry line gone). The merge
   by the owner is the decision.
7. **R-PRIN-10 stays whole.** A check in shadow blocks nothing and therefore does not count as a check. Removing it takes
   away nothing that blocked. The rulebook names it only when it becomes hard (R-DOC-10); until then it is in the registry and
   in its spec.
8. **Only in the template.** The registry and `schaduw-termijn` apply only where `.claude/gates.json` has `onderhoud` (the
   template); in an app the check skips. `pnpm template:release` refuses as long as the registry contains a check, so that
   an app never receives a check in shadow or an expired term.

## Alternatives

- **Every new check hard at once (now):** the build and demolition costs and friction as with the effect check remain.
- **A log without an end (the old shadow mode of 0071 point 6):** the objection from 0091 applies, nobody reads it.
- **A limit in number of PRs or hits:** says nothing with little traffic and then never ends; the number of hits counts
  in the threshold, not in the limit.
- **A roadmap item with a date:** the roadmap keeps no status in a date (`docs/roadmap.md`) and nothing turns red.
- **The clock date in the check:** an old commit turns red afterwards, and the same run then does not always give the same result.

## Consequences

- Build PR (full route, tests first): the registry with a schema check; `schaduw-termijn` in `strikt` and `meldingen`, with the
  skip in an app and the refusal in `template:release`; the prefix
  `schaduw:` in `meldingen`; the metrics line `Schaduw` in `rails/hooks/lib/meting.mjs` with `pnpm meting --schaduw`; the norm in the
  rulebook (§4 or a new R-id under R-PRINC); `docs/` updated.
- Failing fixtures (R-PRIN-04): a registry line without a threshold or end date; an end date later than 14 days after the start;
  an R-id from the list of point 2; a second adjustment; HEAD after the end date gives red, three days before "let op" with
  exit 0; a shadow check that skips; an app with a registry line stays green; a release with a registry line is
  refused.
- After the end date every PR in the template is red until the decision is merged, also a PR that has nothing to do with it, and
  the CI on `main` too. That is the intent; the decision PR changes the registry and itself turns green.
- The metrics store is local. Hits of hooks on another machine or in the cloud are missing; that risk is accepted.
- Done when: the fixtures fail on the code from before the build PR and are green after it, and `pnpm ratchet` shows `schaduw-termijn`
  in `strikt`.
