---
soort: gewijzigd
---

- `pnpm pr:merge` refuses a PR on route ultra and a PR without exactly one line `Route: <lite|full|ultra>: <reason>` in its
  description (spec minimum-route; ADR 0126). The PR template has the line.
- `pnpm pr:preflight [lite|full|ultra]` takes the route and names the owner for ultra.

### Bij een update

- Add the `Route:` line to open PRs; without it the owner lands them.
