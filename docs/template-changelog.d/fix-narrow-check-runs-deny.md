---
soort: gewijzigd
---

- `permissions.deny` in `.claude/settings.json` refuses only writes to `check-runs`: `gh api` with `-X`, `--method`, `-f`,
  `-F`, `--field`, `--raw-field` or `--input` before, between or after the endpoint. A read such as
  `gh api "repos/{owner}/{repo}/commits/<sha>/check-runs" --jq .total_count` is no longer refused
  (`docs/operations/token-baseline.md`, run 3; agent-recepten/AC-9). `statuses` stays fully refused.

### Bij een update

- `.claude/settings.json` comes from the template; an app that added its own `check-runs` deny rule keeps it.
