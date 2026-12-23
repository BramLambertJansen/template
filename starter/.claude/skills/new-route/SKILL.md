---
name: new-route
description: Add a new API route (contract, defineRoute, permission, tests) following the golden path. Only with an approved spec (ultra) or a reviewed brief (full).
---

# New route

First: on ultra (also: a new or widened permission) a spec with `status: approved` in `docs/specs/`, on full a brief, reviewed without open blocking findings. Read `src/shared/permissions.ts`, `src/shared/errors.ts` and the contracts in `src/shared/contracts/` for existing names.

A new resource starts with `pnpm new:resource <name> --roles ...`: contract, permissions and handlers that return 501. Then, or for a single route, follow `docs/gouden-pad.md` steps 4 to 7 in this order:

1. Permission in `src/shared/permissions.ts` (the owner reviews it), with a test per forbidden role. Error code in `src/shared/errors.ts` with text in `src/web/copy/errors.ts`.
2. Contract with zod and `.strict()` in `src/shared/contracts/<resource>.ts`, exported from `src/shared/contracts/index.ts`.
3. Integration tests first in `test/api/<resource>.int.test.ts`: per forbidden role `FORBIDDEN`, an admin without MFA `MFA_REQUIRED`, invalid input `VALIDATION`, and every acceptance criterion. A new or widened permission is ultra: the tester writes these tests before the handler; otherwise the developer writes them first.
4. Handler with `defineRoute(contract, handler)` in `src/api/routes/<resource>.ts` (copy `src/api/routes/accounts.ts`), registered in `src/api/app.ts`. Use `ctx.actor` and `tx`; do not look up the user or catch Postgres errors. Errors to the outside are only `{ code, requestId }`.
5. Proof: `pnpm exec vitest run <path>`, `pnpm test:db` for integration tests, `pnpm typecheck`.
