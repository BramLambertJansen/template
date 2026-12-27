---
kind: added
---

- `pnpm kit:update template-v<x.y.z> --apply` puts the update on the new branch `kit-update/<tag>`: one commit that is exactly the plan and that `check:kit` of the new release accepts, or nothing changes. The own branch, worktree and index stay as they are. The files that have to be made again are named with their commands. In an app the guard lets the plan be shown and asks before every other form of the command (spec `kit-update-apply`). Every git call that reads or writes objects now allows no protocol, so a partial clone does not fetch a missing object with the settings of the repository. With this, the sentence "It does not carry out the update yet" on `pnpm kit:update` in this same release no longer holds.
