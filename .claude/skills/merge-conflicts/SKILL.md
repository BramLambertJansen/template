---
name: merge-conflicts
description: Solve a merge conflict by knowing why both sides changed. Use when bringing in main or another branch stops on a conflict, GitHub reports one on a PR, or a file holds conflict markers. Not for a merge that goes through without one.
---

# Merge conflicts

Read [`.claude/repo.md`](../../repo.md), the repo file, first, together with your other first reads: it says what holds in this repository.

Both sides had a reason. Nothing of either is lost unless you can say why.

## 1. See the whole

- Start with your own work committed, and use the commands of "Conflicts" in the repo file. Never rebase, force-push or `reset --hard`.
- List every conflicted file first (`git status`). A file with a rule of its own goes along step 4, the rest along steps 2 and 3.

## 2. Know why, per conflict

Read what both sides did since they parted, with the commit messages: `git log --merge -p -- <file>`; not clear enough, then the PR, ticket or spec behind it. You have this line for a conflict before you solve it; the lines go in the commit message and open the closing report:

```text
<file>: this branch <what and why>; the other side <what and why>; keep <both, or which one and why>
```

## 3. Solve

- Keep both where you can. That is one text that does what both wanted, not the two texts below each other.
- The same number, id or name given out twice: the one on the main branch stays, that of this branch moves to the next free one, in every place that names it.
- One side changed what the other removed, moved or renamed: carry the change to the new place.
- They really exclude each other: what the main branch decided later holds for wording. When a rule, behaviour, right or test would disappear, ask which one holds.
- Add nothing that neither side had. Never take a whole file from one side to be done: that also drops what git had merged in it. Only a branch for which "Conflicts" in the repo file asks it does so, and puts its own changes back.

## 4. Files with a rule of their own

- **Generated file or lockfile.** Never by hand: solve what it is made from first, then run the command that makes it: that writes the whole file again.
- **Migration.** One that is on the main branch never changes. Only your own, not yet landed, gets a new timestamp, later than all others.
- **Protected file.** Only in the way "Conflicts" in the repo file names; not possible, then stop and say so.

## 5. Look where git saw nothing

Git only compares lines. Search for what each side renamed, removed, numbered or made stricter, and see if the other side still uses the old form. No markers left: `git diff --check HEAD`, which also sees staged files. Compare with the side you brought in (`git diff MERGE_HEAD`): you see only the work of this branch, all of it.

## 6. Check, then commit

Run the checks for the conflicted files and the tests that both sides touched; red, then skill `debug`. The commit message holds the lines of step 2. Bringing in is new work: the review looks at it again.

## Sources

`supermatt`, `mattpocock-skills`. Licences: `plugins/THIRD-PARTY-NOTICES.md`.
