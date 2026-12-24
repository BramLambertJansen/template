# 0105 — Bounded fix loop: small findings outside it, at most two fix rounds, then the owner decides

Status: accepted

Revised: 2026-12-06: reference to the translated heading "Stop and ask" updated; no change in decision
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-24: point 1: the doubt that blocks is about weight; what is not shown to be true is a question, which blocks until the reviewer has judged the answer when it would block if true (ticket 77, spec [sharper-reviewer](../specs/sharper-reviewer.md))

An ADR because it makes a check lighter (A3): a small review finding no longer has to be resolved before delivery
(R-WORK-11). It makes the stop rule concrete for review findings (R-WORK-20, CLAUDE.md "Stop and ask") and changes the
way of working in `docs/operations/review-checklists.md`. Changes [0059](0059-leerlus-van-app-naar-template.md)
point 1: what a "failed correction attempt" is (point 6). ADR 0046 point 25 (the reviewer sees fixes after the review
again) and the CI loop stay. Threshold: A3 and A4. Wave 4b of the adoption plan
(the removed review `2026-11-18-overnameplan-agentic` (git history) §6). Proposal of the main session; the merge by the owner is the decision.

## Context

PR #596 ran eight review rounds. The stop rule "after two failed correction attempts" does not distinguish between a
review round and a failed fix. Every round checks the whole delta again, and every finding, even a small one, starts a
new fix and thus a new round. The reviewer now calls a finding in the code review "blocking or not"; only the spec review
and the UX mode know blocking, important and small. The target of the plan is at most three review rounds per PR (§8). `pnpm meting --pr-tabel`
already counts the rounds.

## Decision

1. **Blocking or small.** Blocking is a finding that breaks an AC, the spec, an R-rule or `docs/dod.md`, a missing or
   sham test per AC, a doc that the diff makes untrue (R-WORK-15), and every finding in the class security, auth,
   authorisation, RLS or data isolation, role gate or hooks. That last class is never small. Everything else is small,
   including "important". When in doubt about its weight a finding is blocking; what is not shown to be true is a
   question, and one that would block if true blocks until the reviewer has judged the answer.
2. **Small findings never go into the loop.** They start no fix and no round. The main session puts them as one list under
   `## Kleine bevindingen` in the PR description, with `bestand:regel`. A generic lesson goes via the learning loop (ADR 0059).
3. **Round 1** is one full review of the diff (as now).
4. **Round 2 checks only the fix diff.** It gets the blocking findings from round 1 and `git diff <reviewer-sha>..HEAD`.
   Per finding the verdict is `opgelost` or `niet opgelost`. A new finding is allowed only if the fix diff itself causes a
   blocking error. The exceptions for a full partial review stay: a new file, a protected path or rail, or a previous sha
   that is not an ancestor of HEAD. There too only blocking counts.
5. **Round 3 goes to a fresh developer.** That is a new developer subagent that gets only: the open findings
   (`bestand:regel`, path from input to error), the spec and the ACs, and the branch. It does not get the earlier
   conversation or the earlier fix attempts. Then follows a fix-diff review as in point 4.
6. **Then one bundled decision by the owner.** If something is not resolved after round 3, the main session stops. In one
   question (R-WORK-21) it puts per open finding: the finding, both attempts in one line, the options (owner points out the
   fix, adjust spec or AC, accept with roadmap item or lesson, close PR) and a recommendation. The list of small findings
   goes along. This is the "second failed correction attempt" of R-WORK-20 and ADR 0059 point 1: the fix after round 1 and
   the fix by the fresh developer are the two attempts; a review round is not an attempt.
7. **CI loop and spec review.** The CI loop of `opleveren` stays without a fixed number of rounds, with its own reasons to
   stop (R-WORK-12). A CI fix after the review gets a fix-diff review. A blocking finding in it enters the loop at the
   state where it stands. The same loop applies to the spec review; there the architect or the main session fixes.

## Alternatives

- **Everything in the loop, as now:** unbounded (#596). Small findings cost as many rounds as blockers.
- **A hard limit of three rounds without a fresh developer:** the same context repeats the same error.
- **Taking small findings along in the next push:** every push brings a fix-diff review, so they come back into the loop
  through the back door.
- **A verifier per blocker, or the confidence the model states itself:** rejected in plan §7. An extra handover
  (ADR 0090), poorly calibrated.

## Consequences

- Build PR (main session, with approval of the owner on `.claude/**`). CLAUDE.md "Stop and ask": the attempt rule names
  the fix loop. Framework §8: R-WORK-11 (blocking resolved, small in the PR list) and R-WORK-20 (attempt = fix round,
  reference to 0105). `.claude/agents/reviewer.md`: per finding `blokkerend` or `klein` according to point 1, plus a mode fix diff with
  `opgelost`/`niet opgelost`. `.claude/agents/developer.md`: the fresh round-3 assignment. `.claude/skills/opleveren/SKILL.md`
  step 4: fix diff and loop. `docs/operations/review-checklists.md` "Way of working".
- R-DOC-02: two roadmap items. (a) The SubagentStop hook (`rails/hooks/lib/werkstraat.mjs`, `reviewerStop`) requires per
  finding `blokkerend` or `klein`, and in the fix-diff mode per finding `opgelost` or `niet opgelost`. (b) `pnpm meting` says
  "let op" above three review rounds per branch. A hard stop at round 4 cannot be enforced, because the round count is local.
- Accepted risk: a small finding stays open until the owner picks it up. Against that, security is never small and when
  in doubt about its weight a finding blocks.
- Done when: the build PR changes the named texts and the two roadmap items exist; measure according to plan §8 over the
  next ten PRs.
