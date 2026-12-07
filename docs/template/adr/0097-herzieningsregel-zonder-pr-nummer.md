# 0097 — The revision line no longer has a PR number

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0074](0074-herziene-adr-punten-gemarkeerd.md) point 2 (the form of the line). Threshold: A4 (convention about
accepted ADRs). Decisions of the owner, 2026-11-18.

## Context

A rewritten ADR, or one changed by a later ADR, gets `Herzien: JJJJ-MM-DD (#NNN): wat` at the top, with the number of its
own PR (R-CI-05, 0074 point 2). That number exists only after opening the PR. The agent guesses it, opens the PR and
makes an extra commit and push if it is wrong; issues and PRs share one counter, so guessing fails regularly (#804 became
#805 on 2026-11-18). The git log holds about ten commits that only set that number.

No check uses the number. The role gate requires the form only to call a rewrite `herzien` instead of `a4`, and treats the
two the same; the revision check in `check-docs` disappeared with 0089 point 5. Whoever looks for the PR finds it via the
commit on main, which carries the number (`git log --first-parent -S '<regel>' -- <adr>` or `git blame`).

## Decision

1. **Form:** `Herzien: JJJJ-MM-DD: wat`. If a later ADR changes the point, the line names that ADR and the points
   (`gewijzigd door <link naar B> punt N, M`), as 0074 point 2 already asks; that makes a line unique, also next to
   another line on the same date.
2. **A PR number is still allowed** (`Herzien: JJJJ-MM-DD (#NNN): wat`), also in a new line, but is not required;
   existing lines stay valid and no one converts them.
3. **Source of the PR** is the git history: the commit on main that added the line.

## Alternatives

- **Forbid the number in new lines:** requires a check that sees the difference between old and new, for no gain.
- **The branch name instead of the number:** same work, less value; a branch disappears after the merge.
- **A placeholder that CI fills in:** CI may not push to main; filling it in before the merge again gives a commit and a
  new CI run.

## Consequences

- No more commit after opening the PR to set a number.
- On GitHub the PR is no longer directly in the line; `git blame` or `git log -S` finds it.
- R-CI-05, the message text in `rails/hooks/lib/document-state.mjs` and `docs/operations/agent-doorloop.md` name the new
  form.
