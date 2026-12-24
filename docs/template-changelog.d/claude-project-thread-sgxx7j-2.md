---
soort: gewijzigd
---

- In the template, `permissions.deny` in `.claude/settings.json` refuses `gh` with a secret file (`.env*`, `.ssh/`) in
  `=@`, `--input`, `--body-file` or `-F`, and `permissions.ask` asks before `git clean`, `git reset --hard`,
  `git stash` with `-u`, `-a`, `drop` or `clear`, forced `git checkout` and `git switch`, and `git rm -f`.
- The guard hook of an app asks before `gh` sends a file from outside the worktree and the temp directory (`/tmp` counts too),
  and reads `new` as `create`, also for the rule on labels.
- For the role `tester` the hook reads a value attached to `-m` or `-F` as a value, so the path after it is checked.

### Bij een update

- `.claude/settings.json` comes from the template; an app that changed `permissions` itself keeps its own rows.
