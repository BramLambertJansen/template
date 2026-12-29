# 0070 — Metrics that steer: difference with the base, real reading path, recalibrating with a trigger

Status: accepted

Revised: 2026-11-16 (#745): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-28: by [0134](0134-issues-instead-of-the-roadmap.md): point 5: closing a phase asks for no recalibration line any more; point 4: `fase` has no list of items

Changes [0064](0064-leesbudget-per-laag.md) point 1 (the threshold is shown alongside, "let op" comes only from the difference with
the base) and [0065](0065-grenzen-als-meting.md) points 2 and 4 (when "let op" comes); the rest of both still applies.

## Context

The review of main on 2 November 2026 found three weaknesses in the metrics (L5–L7). Metrics only steer if they fire
when something changes, measure what an agent really reads, and run at the agreed moment.

- **L5, notices that always fire.** `pnpm leespad` reports "let op: N erboven" on every run, even where 0065 calls the
  target value itself unattainable. In `pnpm meting --trend` any rise suffices, even of 0.1. The notices of the
  ratchet are not even in a green CI log: `gate:fast` only shows the output of red gates.
- **L6, the reading path measures a fixed list.** Mandatory read actions do not count: the `feiten.mjs` calls that agents and
  skills prescribe (the skill `spec` even injects them into the context) and the path rules in `.claude/rules/`, which
  Claude Code loads as soon as an agent reads in that path. The output of `feiten.mjs specs`, `adr` and `fase` grows with every
  spec, ADR and open roadmap item. That clashes with R-DOC-09.
- **L7, recalibrating has no trigger.** R-DOC-08 puts recalibrating at the closing of a roadmap phase, but nothing
  invokes it there. 0065 named the same weakness for "per release".

## Decision

1. **"Let op" only on a difference with the base.** The base is the merge base with `origin/main`, as with
   `check:roadmap`, measured with the current scripts on the files of the base (`git show`, without a worktree);
   facts sections that come from code measure the worktree on both sides and drop out in the difference. A
   scenario reports only at a growth of at least 1 KB; a kind only if a unit newly comes above the target value or
   grows by at least 1 KB above it. Target and threshold are shown alongside, without "let op". *Why:* a notice that fires on every run
   is ignored; a difference with the base says something about this PR. The reading path is already far above the target and
   now counts facts output, so without a minimum step every new spec reported again. The same code on both trees
   compares like with like; a worktree without `node_modules` would measure nothing.
2. **The trend reports only a real step.** At least 0.5 and, with a previous average above 0, at least 25 % higher,
   on rounded values. *Why:* one extra finding over ten PRs is 0.1; absolute and relative together ignore noise for
   small and large averages alike.
3. **Notices are on the PR.** `ratchet` and `leespad` write to the summary of the CI job themselves, even if it is
   red; `opleveren` puts the "let op" lines in the PR description. No PR comment. *Why:* the owner reads the PR,
   not the log; a comment would give the workflow write access to PRs.
4. **The reading path counts what an agent must read.** The `feiten.mjs` calls come from the files of the scenario
   itself (injections and the step "Begin met de feiten"), so that a new call counts automatically; for `nieuwe-feature`
   the path rules of an app feature count too. What grows with the repo gets a ceiling: `specs` shows open specs,
   `adr` the proposed ones and the ten accepted ones with the highest number, `fase` everything under "Now" and five under "Next", each with
   a count and `--alle` (for `adr` therefore no longer only for history). A growth test proves the ceiling.
   *Why:* the metrics underestimated exactly the part that grows; a ceiling makes R-DOC-09 true instead of a wish.
5. **Recalibrating gets a trigger.** `check:roadmap` sees that a PR closes a phase (on the base an open item under "Now"
   or "Next" with that phase, afterwards none) and then demands a line `Herijking fase <n>:` with date, reading path in KB and trend
   in `docs/roadmap-archief.md`. *Why:* prose in the DoD was skipped (0065); a check makes recalibrating
   unavoidable. A mandatory phase on every new item would trigger more often, but does not outweigh a trigger that
   fires a few times per lifetime. Existing items without a phase, and `doorlopend`, do not count; we accept that until they are rewritten.

## Alternatives

- **Raise target values until nothing is above them any more:** the alarm goes quiet, even at real growth. Rejected.
- **Compare with the head of `main`:** what landed on main in the meantime then counts as growth of this PR. Rejected.
- **A PR comment by CI:** the most visible, but the workflow gets write access. Rejected.
- **List facts calls per scenario by hand:** gets out of step with the agent files. Rejected.
- **Do not count path rules because the runtime loads them:** exactly the part an agent cannot skip. Rejected.
- **Recalibrating via a step in `docs/dod.md`:** prose without a check was already skipped (0065). Rejected.

## Consequences

- A notice means something again and is on the PR.
- The measured reading path for `nieuwe-feature` rises sharply (facts output and path rules count). `lichte-fix` counts no
  path rules; that is a known undercount.
- Whoever looks for a built spec, an older ADR or a later roadmap item uses `--alle` or the folder.
- A PR that ticks off or parks the last open task of a phase also contains the recalibration.
