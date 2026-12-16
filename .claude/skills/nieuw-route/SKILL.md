---
name: nieuw-route
description: Add a new API route (contract, defineRoute, permission, tests) following the golden path. Only with an approved spec.
allowed-tools: Bash(node scripts/kit/feiten.mjs *)
---

# New route

First: a spec with `status: goedgekeurd` in `docs/specs/` (template: `docs/template/specs/`) and a spec review without open
blocking findings (R-WORK-07). Without those two you build nothing (AGENTS.md).

Facts now:

!`node scripts/kit/feiten.mjs routes permissies foutcodes`

A new resource starts with `pnpm new:resource <naam> --rollen …` (main session): contract, permissions and handlers that
return 501. The right role applies what it prints with Edit (`docs/gouden-pad.md`, "Start with `pnpm new:resource <naam>`"): the main session the
changes in `src/shared/permissions.test.ts` and `src/web/routes.test.tsx`, with the reason in the PR; the tester the declaration in
`test/security/resources.ts` and the lines in `test/security/fixtures.ts`, and the tester fills in the samples. Then, or for a
single route, `docs/gouden-pad.md`, steps 4 to 7, in this order (tests before the handler, R-WORK-04):
1. Permission in `src/shared/permissions.ts` (no gate path; in the template an owner path, in an app not: `node scripts/kit/feiten.mjs pad <pad>` shows who merges, R-REPO-03; the reviewer checks a new permission, with a test per forbidden role, R-TEST-03), error code in `src/shared/errors.ts` with text in `src/web/copy/errors.ts`.
2. Contract with zod and `.strict()` in `src/shared/contracts/<resource>.ts`, included in `src/shared/contracts/index.ts`.
3. Integration tests in `test/api/<resource>.int.test.ts`: per forbidden role `FORBIDDEN`, an admin without MFA `MFA_REQUIRED`, invalid input `VALIDATION`, and every acceptance criterion. A new or widened permission is risk work: then the separate tester writes these tests before the handler; otherwise the developer writes them first, in new test files (R-WORK-04, R-WORK-10).
4. Handler with `defineRoute(contract, handler)` in `src/api/routes/<resource>.ts` (example: `src/api/routes/accounts.ts`), included in `src/api/app.ts`. Use `ctx.actor` and `tx`; do not catch Postgres errors.
5. Proof while building: unit and DOM tests with `pnpm exec vitest run <pad>`, the integration tests (`*.int.test.ts`,
   with a database) through `pnpm test:db`, and `pnpm typecheck`.
   The pre-push hook runs `pnpm gate:push` (scoped) and CI (`pnpm pr:verify`) the full `pnpm gate:fast`; do not start it separately for a handover.
