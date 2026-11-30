---
soort: gewijzigd
---

- Renovate werkt nu ook de pnpm-versie in de `Dockerfile` bij (`npm install --global pnpm@x`), via een custom manager in
  `renovate.json`. Een niet-major komt in de groep `dev-tools`, samen met `packageManager` in `package.json`; een major
  van pnpm komt in een eigen groep `pnpm`. Eerder zag Renovate die regel niet en werd elke pnpm-update rood op
  `test/scripts/dockerfile.test.ts` (PR #1043). `test/scripts/renovate-config.test.ts` bewaakt dit.
