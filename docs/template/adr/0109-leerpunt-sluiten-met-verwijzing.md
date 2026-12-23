# 0109 — Closing a lesson as resolved, with a reference to evidence on main

Status: proposed

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-22: by the revision of [0078](0078-leerlus-met-bewijs.md) point 1, in point 4 and "Why this is safe": the job `leerpunt-bewijs` is removed
Revised: 2026-12-23: by [0120](0120-one-github-route.md) point 8 (spec [issue-leerpunt](../specs/issue-leerpunt.md)): points 3 and 5: closing as resolved runs through `pnpm issue:leerpunt close-resolved`, not through `gh issue` or the MCP issue tool, and takes one reference instead of a list of references

Changes [0101](0101-leerpunt-bijwerken-en-sluiten.md) points 2, 4 and 5 and [0078](0078-leerlus-met-bewijs.md) points 3
and 5; supplements R-WORK-13, R-ROLE-07, R-ROLE-12 and R-SEC-09. Threshold: A3 (a widening of the role gate and of the
MCP exception) and A4 (changes an accepted ADR). Trigger: choice of the owner, 2026-11-24, variant "with a reference".
Concretely: #830 was resolved by ADR 0100 and #834, but stayed open, because the main session may only close as a
duplicate; the precedent is a comment on #830. Elaboration: spec [leerlus-bewijs](../specs/leerlus-bewijs.md) AC-16 up to
and including AC-21.

## Context

ADR 0101 point 2 lets the main session close a lesson only as a duplicate; a resolved lesson closes via a PR with
`Closes #<nr>` and `## Leerpunt` (0078 point 1). That does not cover the case where the solution is already on `main`
without that closing word: an ADR, or a PR that did not name the lesson or had it only partly as its goal. Those lessons
stay open until the owner sees them, and the presorting counts them as work. The alternative "completed after merge with
`opgelost door #<pr>`" dropped out in 0101 because it duplicated `Closes #<nr>`; the case meant here has precisely no PR
that closes the issue.

## Decision

1. **Closing as resolved.** The main session may close a lesson with the reason *completed*, only after it placed a
   comment that starts with `opgelost: ` and names the evidence that is already on `main`, as a list of one or more
   references: a PR merged into `main` (`#<nr>`), a commit SHA on `main`, or an accepted ADR on `main` (`ADR <nnnn>`).
   Every reference must be valid; if one is invalid, it does not close, but leaves a comment (0101 point 6, `deels`).
2. **Order.** Target check (`gh issue view <nr> --repo <repo> --json labels,state,url`, label `leerpunt`, 0101 point 4),
   then the comment `opgelost: <verwijzing>`, then closing.
3. **Channels.** Locally the role gate lets through, besides the three forms from 0101 point 5, also
   `gh issue close <nr> --reason completed`, with the same requirements on repo, number and options. In the cloud the MCP
   issue tool may set the state `closed` with `state_reason` `completed` on a lesson; the role gate keeps asking there
   per write action.
4. **Unchanged.** Closing as *not planned* or outdated and reopening stay with the owner. The route via the PR
   (`Closes #<nr>`, `## Leerpunt`) and closing as a duplicate stay as they are.

## Why this is safe

The comment names evidence anyone can verify: a PR number, a SHA or an ADR file on `main`. The closing is a consequence
of work that has already been merged and reviewed, not a new judgement. A PR
that closes a lesson still needs a test that fails on the old code (0078 point 1, a convention).

## Alternatives

- **Leave everything with the owner (0101).** Rejected by the owner: resolved lessons stay lying around, like #830.
- **Closing without a reference.** Rejected: then it cannot be verified why it is closed.
- **Also not planned and reopening.** Rejected: that is triage (0078 point 5).

## Consequences

- Role gate (`rails/hooks/lib/rolhek.mjs`) and table test: the form `--reason completed` next to `--duplicate-of`.
- The skill `opleveren` step 8, `docs/framework.md` R-WORK-13, R-ROLE-07, R-ROLE-12 and R-SEC-09 and `AGENTS.md` name the
  new form.
- `scripts/kit/leerpunt-check.mjs` recognises a valid `opgelost:` comment as evidence, otherwise it would set
  `leerpunt-zonder-bewijs` on every closing under this decision (owner, 2026-11-24).
- `AGENTS.md`: in the MCP exception "closing as a duplicate" becomes "closing" (owner, 2026-11-24).
- Residual risk: such a closing has no test that is red on the base; the lesson may therefore hold less firmly than with
  the PR route.
- Residual risk: the role gate is offline and does not see the content of the comment, nor whether the reference is right
  or is on `main`; that is a convention, with the issue check and reopening by the owner as the brake.
