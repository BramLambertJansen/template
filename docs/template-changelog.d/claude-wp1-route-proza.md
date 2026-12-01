---
soort: documentatie
---

- AGENTS.md, R-WERK-09 (`docs/framework.md`, `.claude/rules/api.md`) en het gouden pad beschrijven de echte route-API:
  `defineRoute(contract, handler[, { prepare }])` met een contract uit `defineContract`, in plaats van een objectvorm die niet
  bestaat. Het gouden pad legt `prepare` uit (geen transactie, vóór rol en permissie, alleen lezen), zegt dat een
  `GET`-route read-only draait (geen `ctx.audit`) en dat een fout in `afterCommit` na de commit een 500 geeft.
