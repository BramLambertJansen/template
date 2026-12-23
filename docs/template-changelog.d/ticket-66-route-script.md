---
soort: gewijzigd
---

- `node scripts/kit/feiten.mjs route <path>…` prints the lowest allowed route for paths, with the reason per path and what only a
  reader can judge. `node scripts/kit/reviewpakket.mjs --route "<route>: <reason>"` puts it next to the chosen route; the reviewer
  blocks a route below it, and `pnpm pr:merge` refuses an ultra minimum and a route line lower than the reviewed one
  (spec minimum-route; ADR 0126).

### Bij een update

- Package an open branch again with `--route`; an older package has no route.
