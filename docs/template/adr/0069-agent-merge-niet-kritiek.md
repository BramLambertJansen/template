# 0069 — The main session merges non-critical work itself

Status: accepted

Revised: 2026-11-03 (#456): point 3 (Codex condition in three parts, size limit `agentMerge.maxRegels`), point 5
(sample, fallback, transition), Consequences and Measuring; relaxes the Codex condition; details in
spec
Revised: 2026-11-03 (#468): point 3 (a 👀 from Codex or a review that is still busy counts as a trace and holds back the merge),
point 5 (transition) and Consequences; tightens the Codex condition; details in spec
Revised: 2026-11-03 (#473): point 3, byte limit `agentMerge.maxBytes` next to `maxRegels`; tightens the size limit;
details in spec agent-merge-bytegrens (withdrawn)
Revised: 2026-11-04 (#535): changed by [0079](0079-een-padtabel.md) point 1, `agentMerge.toegestaan` and
`agentMerge.kritiek` become the column `besluit` of the path table (`agent` or stricter); the outcome per path stays the same
Revised: 2026-11-05 (#568): points 3 and 5, Alternatives, Consequences and Measuring; relaxes the Codex condition: it lapses,
with `agentMerge.codex`, even when Codex does review; every agent merge is a sample (lesson #562: Codex is not a
requirement); details in
spec agent-merge-niet-kritiek (withdrawn), AC-7 through AC-10
Revised: 2026-11-12 (#696): by ADR 0089 points 2, 3 and 5, points 1, 2 and 3 become: no path of a code owner touched and checks green; the list from the path table becomes `CODEOWNERS`, the job `agent-merge` and the content check of `pnpm pr:merge` disappear, the size limit and the review comment on the head lapse as a check (the review stays a working agreement)
Revised: 2026-11-14 (#713): shortened to what still applies after ADR 0089; the point numbers are unchanged, the old text is in git
Revised: 2026-11-18 (#781): point 3, the script merges only when on `main` a ruleset with review of a code owner is active that whoever runs it cannot bypass, and `CODEOWNERS` has no errors; tightened (spec templateregime AC-14)
Revised: 2026-11-18 (#796): changed by [0093](0093-agent-onder-eigenaaraccount.md) points 2, 3 and 5, points 1, 2 and 3 become: the PR touches no protected path according to the path table on `main` (the script's path check) and the checks are green; the check on the ruleset and `CODEOWNERS` from the previous line lapses; points 4 and 5 no longer lapse with ADR 0089 point 9
Revised: 2026-11-18: extended by [0098](0098-botgesprekken-sluiten.md) points 4 and 7, point 4: the same anchor check also lets the main session run `pnpm pr:resolve <nr>` (close bot conversations, no merge route); `pnpm pr:merge` stays the only route to merge
Revised: 2026-11-19: references to removed documents point to the successor or are gone (spec vervallen-documenten-weg)
Revised: 2026-11-21: changed by [0102](0102-pr-log-buiten-de-sandbox.md) point 2, point 4: the anchor check without the mode also lets the main session run `pnpm pr:log <nr>` (read only, no merge route)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-18: changed by [0119](0119-pr-snapshot-outside-the-sandbox.md) point 3, point 4: the anchor check without the mode also lets the main session run `pnpm pr:snapshot <nr>` (writes only the two generated schema files, no merge route)
Revised: 2026-12-22: changed by [0120](0120-one-github-route.md) point 4, point 4: the anchor check is hardened (no git data of the worktree is trusted)
and also holds from a registered worktree root
Revised: 2026-12-22: changed by [0120](0120-one-github-route.md) points 1 and 3, points 3 and 4: `pnpm pr:merge` also refuses while a review thread is
neither answered nor outdated, and `pnpm pr:reply` replaces the close script under the same anchor check
Revised: 2026-12-24: by [0129](0129-land-own-skills.md), point 1: the main session also lands text changes of nine skills under `.claude/`

Changes [0046](0046-werkstraat-en-beslisroute.md) points 30, 31, 33, 34 and 35, the sentence "automatic agent merges are dropped" from
[0057](0057-risicogestuurde-werkstraat.md), in [0064](0064-leesbudget-per-laag.md) "as soon as the GitHub App exists" (R-DOC-09) and in
[0068](0068-samenhang-checks-en-rollen.md) point 3 the owner merge as the boundary; supplements
[0062](0062-spec-en-bouw-in-een-pr.md). Threshold: A3 (widening permissions). Worked out in:
[spec agent-samenvoegen](../specs/agent-samenvoegen.md), agent-samenvoegen/AC-8 to agent-samenvoegen/AC-11.

## Context

The owner wants an agent to merge work itself if it is not critical and the agent cannot break it (task of 3 November
2026). Until then only the owner merged, even a small fix with green CI and a clean review. That costs a waiting moment per
PR and scales with the owner's time, not with the output (same argument as 0068 point 5).

When this decision was made, the agent worked under the owner's account and GitHub could not tell an agent merge from an
owner merge. The boundary between critical and non-critical therefore lay with the merge script and the role gate, with an
allowed list, its own CI job and a size limit. Since 0089 the agent has a GitHub App and GitHub guards the boundary:
a path of a code owner requires its review.

## Decision

1. **What the agent may merge.** A PR that touches no path of a code owner (0089 point 3: `CODEOWNERS` follows the path table in
   `.claude/gates.json`). Every PR with a spec, ADR, test, `src/core`, script, hook, workflow or agent instruction is therefore merged by the
   owner. *Why an allowed list and not a deny list:* "cannot break it" cannot be closed as a deny list;
   every new config file that a tool loads automatically would slip through. In `CODEOWNERS` therefore everything first gets the
   owner and only the paths with decision `agent` are released. In case of doubt, critical.
2. *(withdrawn, see 0089 point 5)* The job `agent-merge` and the diff guard no longer exist; the judgement is the review of the
   code owner that the ruleset demands.
3. **Merge only via `pnpm pr:merge <nr>`.** The script reads everything via the GitHub API and merges (squash, with the head SHA
   as a condition) only if: the mode `merge` in `.claude/gates.json` at the head of `main` is `"niet-kritiek"` (missing or
   unreadable: `"eigenaar"`); the PR is open, not a draft, base `main`, head in the same repository and equal to the local `HEAD`;
   every check from `requiredChecks` is `success` on the head SHA; the latest result of `requiredChecks` at the head of `main`
   is green; on `main` an active ruleset with review by a code owner is in place that whoever runs the script cannot bypass,
   and `CODEOWNERS` has no errors (unreadable counts as no; spec templateregime AC-14); and the lesson rule of 0078 point 2
   gives no reason to wait. The content check, the size limit, the requirement that the
   PR contains the head of `main` and the review comment on the head have been dropped as a check (0089 point 5 and Consequences); the review
   by a fresh reviewer before the push stays a working agreement. *Why:* every condition covers its own failure mode: wrong PR
   or SHA, red CI, building on a red `main`, a repo where GitHub does not enforce the review of a code owner. Accepted risk: a PR that lags behind can make `main` red after the merge; the
   agent follows the CI on `main` after the merge.
4. **All other merge routes stay closed, and only in Claude Code.** `gh pr merge`, `gh api …/merge`, auto-merge,
   MCP merge and merging by a subagent stay refused for every role (role gate and deny rules in `.claude/settings.json`).
   The role gate allows the main session `pnpm pr:merge <nr>` without a prompt, only if on disk the script, its imports and the
   files that determine what `pnpm` runs are equal to the anchor on `main`. If the role gate fails open, the main session gets
   a prompt. *Why:* one narrow route can be tested; a modified script on one's own branch may not grant itself a right.
   This lapses with the identity rules of the role gate (0089 point 9); after that `pnpm pr:merge` is convenience and GitHub the boundary.
5. **The owner keeps the switch.** The mode is `"eigenaar"` by default; switching back is one line in a protected
   file. After every agent merge the agent reports PR and SHA in the thread, with the word "steekproef" (`pr:merge` prints that line);
   the owner checks the first ten afterwards and then says whether the message stays. The agent repairs an error with a
   revert PR. Fallback: after a revert of an agent merge, one red `main` caused by an
   agent merge or an agent merge that afterwards turns out critical, the main session merges nothing more via `pr:merge`, opens a PR that
   sets `merge` to `"eigenaar"` and reports that, and this decision is revised; only after a decision by the owner does it continue. Sample check and fallback are
   conventions, not a check. The switch lapses with 0089 point 9; after that the owner sets one required approval if needed.
6. *(withdrawn: the build PR has been merged)*

## Alternatives

- **Text only ("merge if it is not critical"):** the agent then chooses itself. Rejected.
- **Deny list:** a new config file slips through. Rejected in favour of the allowed list.
- **Auto-merge after green, or a label or comment as approval:** the agent sets it itself, and it does not look at content. Rejected.
- **A workflow that merges itself:** gives the Actions token write access (against R-REPO-02). Rejected.
- **An external reviewer (Codex) as a condition:** autonomy then depends on a paid service and stops when the credit
  runs out. Rejected; an app that wants this records it in its own app ADR.
- **Wider (`src/core` outside auth):** then an agent merges template code that every app inherits. Not now.

## Consequences

- Light work in app code and ordinary docs goes to `main` without a waiting moment. In the template most work falls under paths
  of the code owner and stays with the owner; in an app most of the light fixes are agent-mergeable.
- Residual risk: the fresh reviewer is the only reader of the substance in an agent merge; an error it misses, the owner only sees
  in the sample check or after a red `main`.
- Measure (0046 point 36): number of agent merges, reverts of them and red `main` after an agent merge.
