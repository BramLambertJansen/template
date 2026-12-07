# 0099 — The read list of the role gate gets wider; writing stays as strict, except for a withdrawn spec

Status: accepted

Revised: 2026-11-19: verwijzingen naar verwijderde documenten wijzen naar de opvolger of zijn weg (spec vervallen-documenten-weg)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revises [0087](0087-reviewer-zoekt-met-git-grep.md) point 5, [0064](0064-leesbudget-per-laag.md) point 5 (the sentence
"pipes and `git grep` are not added") and [0091](0091-effecttoets-vervalt.md) point 3 ("the check in advance is not
stripped down further"), for reading and for the content of a withdrawn spec (point 4); and
[0046](0046-werkstraat-en-beslisroute.md) point 6 for the content of a withdrawn spec. The sentence in R-ROLE-10 that
gets an exception through this has two sources: "no new rule per program any more" comes from a deleted ADR, "not
stripped further" from 0091 point 3. Threshold: A3 (the role gate gets wider) and A4. Owner decision 18 November 2026;
the owner decided the open questions OV-2 to OV-6 on 19 November 2026. Trigger: lessons #736, #753 and #757.
Elaboration: [spec rolhek-lezen](../specs/rolhek-lezen.md) AC-11 to AC-20.

## Context

A reviewer and an ad-hoc read subagent (an unknown subagent counts as a reviewer) got harmless read work refused: `wc`,
`head`, `sed -n`, `ls`, `git worktree list`, `git branch -r`, `git tag --list`, `git ls-tree`, `git cat-file -s`,
`git rev-parse`, `git -C <werkmap>`, `gh pr list`, `gh issue list --search` and pipes between readers. A triage therefore
stayed incomplete, or the main session had to supply everything in advance. For every role the role gate refuses every
text with the name of the merge script, also in a search pattern, `git add`, a commit message or a branch glob. A
subagent got a search pattern with `gh pr list` refused. For the other roles the role gate already lets the read
commands from #753 through. #757 turned out to be a correct refusal with a wrong message: it was about a withdrawn spec,
not a built one.

## Decision

1. **The reviewer gets more read forms, each with a fixed option list and with the dangerous neighbours explicitly
   closed.** These are file readers (`wc`, `head`, `tail`, `sed -n '<a>,<b>p'`, `ls`) that only read files that git
   tracks and whose real path is in the worktree, pipes between readers without a redirect, read forms of
   `git worktree`, `branch`, `tag`, `ls-tree`, `cat-file` and `rev-parse`, `git -C` to the root of the repo or of a
   worktree of its own, and `gh pr list` and `--search`. A read form is added with a lesson and a table test; that is
   not a rule per program for writing.
2. **The safety net on the merge script name refuses only a segment that can start something.** A name as a path,
   pattern or message text in a reader or in `git add|commit|…` does not count. A reader counts only in the form the
   reviewer may use, the same check for every role. A name does count in a segment with an output redirect, or in a
   reader that passes its output through a pipe to something that starts. With a substitution or an uncertain reading
   the current rule stays in force.
3. **The subagent safety net on `gh` in text gives way only for readers read with certainty** that read within the
   repo, so that `~/.config/gh` stays closed. The safety net on merging and approving (WS-04) stays for every role.
4. **Writing stays as strict, with one exception.** No write rule is withdrawn. The architect and the main session may
   change the content of a withdrawn spec (OV-2; the merge by the owner decides); a withdrawn ADR stays unchangeable
   (A4). A refusal at a document transition names the real rule.

## Alternatives

- **Allow everything that reads, without a list:** `sed`, `sort` and `uniq` write, `find`, `awk` and `sed e` start
  something; without a list the role gate does not see that difference.
- **Drop the name refusal for the merge script:** then a pipe to `node` or `xargs` opens the merge script outside the
  anchor check (ADR 0069).
- **Do nothing:** then triage and review stay dependent on what the main session supplies, and that undermines the
  independence (R-ROLE-05).

## Consequences

- R-ROLE-10 gets the exception "except read forms according to rolhek-lezen (0099)", and R-ROLE-11 gets
  `gh pr list --search "merge"` as a false positive.
- `git ls-files -- 'scripts/kit/pr-mer*' | xargs node` now also closes for the main session; until now it went through.
- The `w` and `e` commands of `sed` stay a known gap for the other roles (same class as `node -e`); it goes on the
  roadmap.
