---
soort: gewijzigd
---

- `pnpm pr:merge` refuses a PR on route ultra and a PR without exactly one line `Route: <lite|full|ultra>: <reason>` in its
  description (spec minimum-route; ADR 0126). The PR template has the line.
- `pnpm pr:preflight [lite|full|ultra]` takes the route and names the owner for ultra.
- `node scripts/kit/feiten.mjs route <path>…` prints the lowest allowed route for paths, with the reason per path and what only a
  reader can judge. `node scripts/kit/reviewpakket.mjs --route "<route>: <reason>"` puts it next to the chosen route; the reviewer
  blocks a route below it, and `pnpm pr:merge` refuses an ultra minimum and a route line lower than the reviewed one.

### Bij een update

- Add the `Route:` line to open PRs; without it the owner lands them.
- Package an open branch again with `--route`; an older package has no route.
