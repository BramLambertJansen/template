---
soort: toegevoegd
---

- The lint rule `rails/file-system-race` (`rails/eslint/file-system-race.mjs`, spec `file-system-race`) reports a check of
  a path followed by a read or write of it in the same function, what CodeQL calls "Potential file system race
  condition", before the first CI run. The guard of an app asks before a commit or push when the module differs.

### Bij een update

- The update brings a lint rule that can report the app's own code: run `pnpm lint` and repair each report as the message
  says, in the update PR. Keep what the check protected: `wx` instead of the check where an existing file must stay, `O_NOFOLLOW` where a
  symlink was refused. Recording a report is no way out: `eslint-suppressions.json` is a kit file, `check:kit` is red
  when an app changes it, and the next update replaces it.
