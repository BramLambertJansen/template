# After the landing in this app

1. Clean up only when the PR has landed. Save it with `gh api "repos/{owner}/{repo}/pulls/<nr>"` in a file in the temporary folder and read there that `merged_at` is filled, with the branch and SHA under `head`. The guard refuses that word in a `gh` filter.
2. Stop and force nothing when `git status --porcelain` shows anything, also a file that was never committed; when the local branch is another one; or when it has commits that are not in the head of the PR (unpushed work). Name it and ask.
3. In a container that disappears: no local cleanup, go on with step 5.
4. `git fetch origin`, `git switch --detach origin/main`, then `git branch -D <branch>`: only that branch, never `main`. A switch that fails: stop and report, never `reset --hard`.
5. `git ls-remote --heads origin <branch>`: when the remote branch still exists, it stays. Name it in the report, so that the owner can delete it on GitHub: the guard refuses that to you.
6. The PR carries `## Lesson (to file)`: try the command once more (`.claude/skills/deliver/lessons.md`); refused again: it stays, and the report names it.
7. Report what was cleaned up, what stayed, and the SHA of `main`. Answer in one sentence, "nothing" is a good answer: what must change in a spec, the golden path or a check, so that the next feature does not pay for this again?

Close the session with the fixed sentence "Workflow clean; start a new session for new work."
