---
soort: gewijzigd
---

- `node scripts/kit/feiten.mjs gates` noemt na de gates per vereiste check of hij lokaal draait of alleen in CI, met het
  bewijs via `pnpm pr:verify <nr>` op de head-SHA; `pnpm build` en de kooi-proef draaien alleen in CI (spec
  vereiste-checks, `scripts/kit/gates.mjs`). `docs/dod.md` zegt hetzelfde.
- `pnpm ratchet` toetst `pnpm <script>` nu ook in `docs/framework.md`, `docs/dod.md`, `docs/gouden-pad.md` en
  `docs/operations/`; R-CI-01 noemt runner `ubuntu-26.04`.

### Bij een update

- Noemt `docs/operations/` of een ander bindend document in de app een `pnpm`-script dat niet in `package.json` staat, dan
  is `pnpm ratchet` na de update rood: verbeter de naam of haal `pnpm` voor een vervallen script weg.
