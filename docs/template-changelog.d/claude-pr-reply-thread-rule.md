---
soort: gewijzigd
---

- `pnpm pr:reply <nr> <id> <body-file>` replaces the close script for bot threads: it answers the thread of a bot's root
  review comment through the GitHub REST API, the same locally and in the cloud (`scripts/kit/pr-reply.mjs`, spec
  `github-route`, ADR 0120). Nothing resolves a thread any more. `pnpm pr:merge` refuses while a review thread was not opened
  by a bot, or is neither answered by an account in `leerpunt.accounts` of `.claude/gates.json` nor outdated. The role gate
  refuses the old script and the GraphQL mutation `resolveReviewThread` for every role.
- Apps: the ruleset must no longer require resolved review conversations. Run `scripts/github-ruleset.sh <owner>/<repo>`
  again, or clear "Require conversation resolution before merging" in the `main` ruleset; otherwise GitHub refuses a merge
  with an open thread. Also set the GitHub ids of the owner in `leerpunt.accounts` of `.claude/gates.json`: an answer from
  another account does not count, and without that list `pnpm pr:merge` refuses every PR.
