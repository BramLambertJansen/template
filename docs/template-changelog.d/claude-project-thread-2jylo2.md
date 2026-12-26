---
kind: changed
---

- The landing script and the ruleset script of an app (`scripts/kit/pr-merge.mjs`, `scripts/github-ruleset.mjs`) start `gh` and `git` only from the absolute folders of PATH that are no `node_modules/.bin`, and `gh` asks github.com. The landing script accepts only an origin on github.com (spec `kit-script-input`).
- `check:migrations` and `check:secdef` print every finding on one line: an unusual character in a file name, or a control character in a name from the SQL, is shown as `\u{…}`. A check that stops on an error prints its heading and one line with the error.

### When updating

- `pnpm pr:merge` accepts the origins `git@github.com:<owner>/<repo>`, and `https://` or `ssh://` URLs with the host `github.com` and no port, each with or without `.git`. Every other form is refused; `git remote set-url origin` with an accepted form solves it.
