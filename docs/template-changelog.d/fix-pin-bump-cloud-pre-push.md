---
soort: toegevoegd
---

- Een Node- of pnpm-pinbump kan in een cloudsessie door de git-hooks (spec `pin-toolchain`, leerpunt #1087):
  `node scripts/kit/pin-toolchain.mjs` haalt de toolchain van de branch-pin met inhoudscontrole naar `.toolchain/`, en het
  rc-bestand van lefthook (`scripts/kit/hook-toolchain.sh`) zet die vóór op PATH van elke hook zolang hij bij de pin hoort.
  `gate:fast` meldt een Node die niet bij de pin past met één regel in plaats van tientallen rode tests, en `feiten.mjs`
  noemt in de cloud beide herstelroutes. Zonder `.toolchain/` (lokaal, CI) verandert er niets.

### Bij een update

- `lefthook.yml` krijgt `rc: scripts/kit/hook-toolchain.sh`; `lefthook install` (of de eigen sync van lefthook) zet het in
  de hooks. `.gitignore` krijgt `/.toolchain/`.
