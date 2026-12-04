---
soort: gewijzigd
---

- The `gh api` rules in `permissions.deny` of `.claude/settings.json` name the endpoint instead of a bare word
  (agent-recepten/AC-9). Merging (`*/merge*`, `*/auto*merge*` and the GraphQL merge mutations), commit statuses,
  check runs and PR reviews stay refused. A word in a PR title or body, or a read filter such as `--jq .merged_at`, no
  longer is.

### Bij een update

- `.claude/settings.json` comes from the template; an app that added its own `gh api` deny rules keeps them.
