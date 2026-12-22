---
kind: fixed
---

- The pre-push hook refuses a push when the branch, HEAD or an outgoing ref moved while the gates ran, or when a pushed
  branch is not the commit that is checked out (`scripts/kit/push-drift.mjs`, issue #1517). Pushing another branch than the
  one checked out therefore needs a switch or a worktree first; tags and deletions work as before.
- `docs/operations/recepten.md` has search forms that pass the role gate for words such as `merge` (issue #1118).
- The recipe card shows how the main session checks which files a helper changed, and the developer and docs agents stop
  after a refused write instead of trying another tool (issues #1106 and #1389).
