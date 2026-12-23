---
soort: gewijzigd
---

- The role gate refuses, for every role, the `gh` commands that the card `docs/operations/recepten.md` replaces: `gh pr view`,
  `diff`, `checks`, `list`, `status` and `create`, `gh run view`, `list` and `watch`, and `gh repo view`. The refusal names the command
  to use instead. GitHub MCP tools are refused too, except the issue tools and, in the cloud, `create_pull_request` while
  `pnpm pr:create` cannot run because the branch changes a checked file (spec `github-route`, ADR 0120).
- The main session reads its own repository and the template through `gh api` without a question: GET only, with `--paginate`, `--jq` and
  `--allow-escape-sequences`; secret scanning results keep their question. The reviewer also reads the check runs of a commit.
- `pnpm meting:tokens` counts GitHub calls, the size of their results, and refused or repeated attempts, per run.
- Apps: remove your own `gh pr` and `gh run` rules from `permissions.allow` in `.claude/settings.json`; they no longer release anything.
