---
name: nieuw-route
description: Een nieuwe API-route toevoegen (contract, defineRoute, permissie, tests) volgens het gouden pad. Alleen met een goedgekeurde spec.
allowed-tools: Bash(node scripts/kit/feiten.mjs *)
---

# Nieuwe route

Eerst: een spec met `status: goedgekeurd` in `docs/specs/` (template: `docs/template/specs/`) en een spec-review zonder open
blokkerende bevindingen (R-WERK-07). Zonder die twee bouw je niets (AGENTS.md).

Feiten nu:

!`node scripts/kit/feiten.mjs routes permissies foutcodes`

Een nieuwe resource begint met `pnpm new:resource <naam> --rollen …` (hoofdsessie): contract, permissies en handlers die
501 geven. Wat hij afdrukt, zet de juiste rol met Edit (`docs/gouden-pad.md`, "Nieuwe resource"): de hoofdsessie de
wijzigingen in `src/shared/permissions.test.ts` en `src/web/routes.test.tsx`, met reden in de PR; de tester de declaratie in
`test/security/resources.ts` en de regels in `test/security/fixtures.ts`, en hij vult de samples in. Daarna, of voor een
losse route, `docs/gouden-pad.md`, stap 4 t/m 7, in deze volgorde (tests vóór de handler, R-WERK-04):
1. Permissie in `src/shared/permissions.ts` (geen gate-pad; in de template een eigenaarpad, in een app niet: `node scripts/kit/feiten.mjs pad <pad>` toont wie merget, R-REPO-03; de reviewer toetst een nieuwe permissie, met een test per verboden rol, R-TEST-03), foutcode in `src/shared/errors.ts` met tekst in `src/web/copy/errors.ts`.
2. Contract met zod en `.strict()` in `src/shared/contracts/<resource>.ts`, opgenomen in `src/shared/contracts/index.ts`.
3. Integratietests in `test/api/<resource>.int.test.ts`: per verboden rol `FORBIDDEN`, een admin zonder MFA `MFA_REQUIRED`, ongeldige input `VALIDATION`, en elk acceptatiecriterium. Een nieuwe of verruimde permissie is risicowerk: dan schrijft de aparte tester deze tests vóór de handler; anders schrijft de developer ze eerst zelf, in nieuwe testbestanden (R-WERK-04, R-WERK-10).
4. Handler met `defineRoute(contract, handler)` in `src/api/routes/<resource>.ts` (voorbeeld: `src/api/routes/accounts.ts`), opgenomen in `src/api/app.ts`. Gebruik `ctx.actor` en `tx`; vang geen Postgres-fouten af.
5. Bewijs tijdens het bouwen: unit- en DOM-tests met `pnpm exec vitest run <pad>`, de integratietests (`*.int.test.ts`,
   met database) via `pnpm test:db`, en `pnpm typecheck`.
   De volledige `pnpm gate:fast` draait de pre-push-hook en CI (`pnpm pr:verify`); start hem niet apart voor een overdracht.
