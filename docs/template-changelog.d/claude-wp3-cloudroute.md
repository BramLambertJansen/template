---
soort: opgelost
---

- `pnpm pr:resolve` stopt in een cloudsessie meteen met de echte oorzaak (GitHub GraphQL is daar geblokkeerd; de eigenaar
  sluit het gesprek), in plaats van de algemene reden "niet te lezen" (`scripts/kit/pr-resolve.mjs`). `pnpm pr:merge` meldt
  een lopende CI op `main` als "loopt nog" en niet als rode `main` (`scripts/kit/pr-merge.mjs`). De skill `opleveren`, de
  receptkaart en de doorloop beschrijven de cloudroute: botgesprekken, leerpunten zoeken en bekijken via `gh api`, en de
  branch in de cloud (start en opruimen).
