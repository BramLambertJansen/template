---
soort: toegevoegd
---

- `pnpm pr:create <title-file> <body-file> [<branch>]` opens a PR on `main` through the GitHub REST API, the same locally and
  in the cloud, and prints one line (`scripts/kit/pr-create.mjs`, spec `github-route`, ADR 0120). The role gate releases only
  this exact form for the main session, under a hardened anchor check that also covers `pr:merge`, `pr:log`, `pr:snapshot` and
  `pr:resolve` and also works from a registered worktree. A branch that changes `scripts/`, `rails/` or a host file gets a
  refusal that names the fallback step.
