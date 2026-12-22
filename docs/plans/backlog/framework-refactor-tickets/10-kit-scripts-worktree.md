# 10: Kit scripts from a worktree

**What to build:** the role gate allows the kit scripts (`pr:log`, `pr:snapshot` and the like) from a worktree under the
same anchor check as from the repo root.

**Blocked by:** 07

**Lands:** the owner (loosens one role-gate rule)

**Status:** ready-for-agent

**Source:** B1 "still open"

- [x] Allowed in their exact form from a worktree of this repo
- [x] A test shows a script outside the anchor, or in another form, is still refused
- [x] Pinned fixture updated
