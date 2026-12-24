---
soort: gewijzigd
---

- The guard hook of an app recognizes a secret file also inside an option of a command (`body=@.env`, `-F.env`, `.env#label`).
- It asks before git throws away work that was never committed: `git clean` outside a dry run, `git reset --hard` and `--merge`,
  `git stash` with `-u` or `-a`, `git stash drop` and `clear`, forced `git checkout` and `git switch`, and `git rm -f`.
- It reads a value attached to a short git option, such as the branch name in `-Bmain`, and recognizes a reset of `main` wherever
  `-B` or `-C` stands. For the role `tester` it refuses `git commit -am"…"` too.
