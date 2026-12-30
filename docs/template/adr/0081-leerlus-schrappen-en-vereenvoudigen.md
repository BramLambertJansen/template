# 0081 — Learning loop also for removing, simplifying and speeding up

Status: accepted

Revised: 2026-11-12 (#696): by ADR 0089 points 5 and 8, point 3, `leerpunt-bewijs` keeps checking the form; "the PR is not agent-mergeable" becomes a convention (the owner merges), no longer a check
Revised: 2026-11-16 (#744): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-22: by the revision of [0078](0078-leerlus-met-bewijs.md) point 1, in point 3: the job `leerpunt-bewijs` is removed, the form and the place of the issue are a convention

Revised: 2026-12-23: changed by [0127](0127-stricter-learning-loop.md), in point 4: such a signal becomes a lesson at the second occurrence, until then a line in its PR; in force once ticket 69 is built

Changes [0078](0078-leerlus-met-bewijs.md) points 1, 2, 3 and 8 and [0059](0059-leerlus-van-app-naar-template.md) points 1, 2 and 4.
Threshold: A4 (two accepted ADRs change). Worked out in: [spec leerlus-herzien](../specs/leerlus-herzien.md). Trigger:
question from the owner (5 November 2026, thread "Zelflerend systeem opnieuw beoordelen"): a signal when a piece is inefficient
or can be faster, also when it must be rewritten or must go, with a very strong rationale.

## Context

The learning loop only knows adding. Every place on the ladder (type, check, golden path or generator, skill, path rule, `AGENTS.md`)
lays down a new rule or check, and the closing evidence demands a test that fails on the old code. A lesson like "this check costs
every PR a minute and catches nothing any more" or "this code can be done in half" has no place: the template offers no choice, the
closing evidence is impossible (behaviour stays the same, so no test that fails on the base), and the pre-sorting never asks what can
go. The kinds "efficiëntie van de code" and "tokenefficiëntie" exist since 0059, but point only to steps that
add. Baseline measurement on main `19592eb`: 0 of the 40 lessons proposes to remove or simplify something; the
shrink proposals came only from separate reviews by the owner (2 and 3 November, "Framework versimpelen" of 5 November).

Removing is risky though: a check that is gone catches nothing any more, and you only notice when it goes wrong. That is why the owner asks for
a strong rationale, and why the framework already asks for a safety net with every shrink (R-PRIN-07: measure before and after; a rule stays
only if it demonstrably helps).

## Decision

1. **New place: "Schrappen of vereenvoudigen".** `Voorstel voor de plek` in the template gets this choice before the six
   steps: first the question whether something can go or be simpler, only then adding. It is a place next to the ladder, not a step: the
   ladder of 0059 point 4 ("as high as possible") stays for lessons that add something. The place covers rewriting, speeding up,
   merging and removing code, checks, rules, hooks, skills and docs, with behaviour caught equally or better.
2. **Rationale is mandatory and fixed in form.** At this place the issue has a field `Onderbouwing` with three
   parts, each not empty: `Meting:` (now and expected, each a number or `onbekend` with the reason, and the source: CI duration per job,
   lines, `pnpm leespad`, `pnpm meting`, prompts or turns), `Overname:` (which risk the piece covers now, and what covers it
   afterwards, or why that risk is gone) and `Terugval:` (by which signal you see that it was wrong, and how you
   roll it back). The issue check of 0078 point 3 tests that; if a part is missing, then `leerpunt-onvolledig`. At another
   place the field may be empty. The field, like `Bron` and `Generieke reproductie`, asks for no app code, app data or secrets.
3. **Closing evidence is a measurement, and the owner merges.** A PR that closes such a lesson puts in `## Leerpunt` the line
   `trede Schrappen of vereenvoudigen; bewijs meting: <voor> → <na> (<bron>)`, with two numbers and a source. The existing
   tests and mandatory checks stay green; removing or weakening a test stays owner approval (R-TEST-02). The issue
   itself has the place "Schrappen of vereenvoudigen", so that an ordinary fix does not escape the demand "red on the old code"
   through this place; no check tests that or the form. The owner merges (convention, like `geen test:` in 0078 point 2)
   and checks measurement and takeover.
4. **Signal in the session.** The closing step of `opleveren` also asks: was there a step, check, hook or instruction that in this
   session noticeably cost time, rounds or tokens without catching anything, or code you read that with the same behaviour can be much shorter
   or faster? If so: a lesson with this place. The reviewer may report such a piece as a finding with the proposal for a
   lesson. No new always-loaded prose.
5. **Signal from the week.** The weekly pre-sorting (0078 point 8) gets its own bucket for this place (never "Klein"),
   sorted by measured gain, asks per cluster of repeats which older rule or check makes the new one superfluous, and names the three
   slowest CI jobs on main of the past week against the week before, from GitHub Actions, read-only. If one grows
   by more than 20 percent, the routine proposes a lesson; it files nothing itself.
6. **Safety net.** If a removal PR is reverted or the covered error comes back, that is a new lesson with
   `eerder: #nnn` to the removal lesson; the pre-sorting shows those pairs at the top. As soon as ten removal lessons are
   closed, the pre-sorting reports that with the number of recurrences; more than one is a reason for the owner to make the rationale
   stricter.

## Alternatives

- **Removing through `geen test: <reden>` at an existing step.** Rejected: the step is not right (nothing is added) and the
  reason has no fixed form, so nothing checks the measurement.
- **A separate periodic clean-up round, outside the learning loop.** Rejected: second channel for the same kind of lesson (0059, P7), and
  the signal from the session gets lost.
- **Agents remove by themselves with agent-merge.** Rejected: a check that is gone catches nothing any more; that judgement stays with the
  owner until the follow-up measurement from point 6 says otherwise.
- **The routine also measures tokens and reading path.** Postponed: the routine runs read-only in the cloud; CI duration is in GitHub,
  tokens and reading path only locally.

## Consequences

- Template, ladder, issue check, closing evidence, `opleveren`, reviewer and pre-sorting change in one build PR; no new
  workflow, permission or dependency.
- A removal PR costs the owner a merge with a short test of measurement and takeover; a PR without a lesson notices nothing.
- Spec `leerlus` AC-1 and AC-2 ("exactly the seven fields", `ladder` with six options) change through this decision: eight fields, the
  place at the front, and the eighth field with the same exclusion of app data.
