# After the landing in the template

## Cleanup

Only after the PR has been merged, also when the owner merged it themselves. The lesson step ran while CI ran; now only file
each `## Lesson (to file)` that the PR still carries, with `pnpm issue:lesson create <title-file> <body-file>`, after "May it be public?" in `lessons.md`.

In the cloud (`CLAUDE_CODE_REMOTE=true`) steps 3 to 5 do not apply: no `switch --detach` and no `branch -D`. A
cloud session works on the branch the platform assigned (`docs/ENVIRONMENT.md`) and moves it forward after the merge following the
recipe row "New work after a merge on the same branch". If the owner gave permission for a separate branch per topic, the
next branch starts as it does locally, from a freshly fetched main; leave the merged branch in place (the container is
temporary). Steps 1, 2, 6 and 7 do apply, and the removal of the review packages in step 5.

1. Trigger: `merged_at` is filled in the row "State and head of a PR" of the card `docs/operations/recipes.md`; its `ref` and `sha` are `<headRefName>` and `<headRefOid>` below. Otherwise clean up nothing.
2. Stop and report, force nothing, if: `git status --porcelain` is not empty; the local branch is not `headRefName`; or the local branch
   has commits that are not in `headRefOid` (unpushed work).
3. First `git fetch origin` and the check from `docs/operations/agent-walkthrough.md`, "Branch switches in a sandbox",
   before the switch. If the step touches a file protected by the runtime (such as under
   `.claude/skills/`), do not try the switch: a separate clean worktree if that is allowed, otherwise the owner.
   Then `git switch --detach origin/main`, with the check against that target ref: a lagging local `main` can
   contain old protected files that the sandbox does not restore. Updating local `main` is no cleanup step; the
   owner does that outside the sandbox with `git switch main` and `git merge --ff-only origin/main`. No rebase: `main` is squash-merged.
   If the switch fails, stop; read HEAD, branch, worktree and index following that procedure before any repair or
   commit. Never `reset --hard`; report what has not been cleaned up yet.
4. Remove another worktree of that branch first: `git worktree remove <path>` without `--force` (otherwise git refuses to delete the branch).
   The worktree you run in yourself is cleaned up by the runtime or the owner; after step 3 there, step 5 works.
5. `git branch -D <headRefName>` (`-d` fails after a squash merge). Only that branch, never `main`. Also remove its review packages with `rm`: each
   `.reviewpakket/<slug>-<sha7>….md` whose first line names exactly this branch (`# Review package <branch> @ …`); an old package holds the next work on the same branch to its route.
6. Check whether the remote branch still exists: `git ls-remote --heads origin <headRefName>` (one line: it still exists).
   Locally: then `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<headRefName>"`, as a separate command
   (the role gate refuses `git push origin --delete`). Never `main`.
   It can raise a question for the owner. In the cloud no DELETE: the GitHub proxy refuses it. There
   the repo setting `delete_branch_on_merge` cleans up the branch at the merge; if it still exists, the final report says so and the
   owner deletes it on GitHub.
7. Final report: what was cleaned up (local branch, remote branch, worktree), which remote branch was left in place, and the SHA of HEAD after step 3 (in the cloud: after moving it forward).
   Repeat the answer of the lesson step, or give it now when `lessons.md` was not read, also when it is "nothing", to the fixed closing line: "What must change in the spec template, the golden path or a check
   so that the next feature does not pay for this again?"

Close the session with the fixed sentence "Workflow clean; start a new session for new work."
