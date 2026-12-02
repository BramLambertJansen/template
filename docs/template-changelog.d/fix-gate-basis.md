---
soort: gewijzigd
---

- De gates die met `origin/main` vergelijken (`pnpm ratchet`, `check:roadmap`, `check:migrations`) bepalen hun basis met
  één functie, `scripts/kit/basis.mjs`: de merge-base, of op main met een schone werkmap de eerste ouder van HEAD. Zonder
  basis zijn ze lokaal en in CI rood met de hint `git fetch origin main`; de "let op"-regels zonder merge-base vervallen.
  `check-docs` leest de index met `git ls-files -z` en meldt een met `rm` verwijderd bestand leesbaar
  (`docs:index-zonder-bestand:<pad>`) in plaats van met een stacktrace (spec gate-basis).

### Bij een update

- Draait de app de gates in een kloon zonder `origin/main` of met een ondiepe geschiedenis, dan zijn ze na de update rood:
  haal `origin/main` op (`git fetch origin main`) of gebruik in CI `fetch-depth: 0`.
