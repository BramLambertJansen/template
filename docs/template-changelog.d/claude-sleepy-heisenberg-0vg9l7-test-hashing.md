---
soort: toegevoegd
---

- Cheaper password hashing in integration tests only (spec `docs/template/specs/test-password-hashing.md`): `createAuth`
  takes an optional `passwordHashing` (`src/core/api/auth/options.ts`), whose branded type comes from
  `src/core/api/auth/password-hashing.ts`. The only value, `testPasswordHashing` (scrypt N=1024, r=8, p=1, stored as
  `test-scrypt$<salt>$<key>`), lives in `src/core/api/auth/testing.ts`, which only test files may import (dependency-cruiser
  `testing-alleen-in-tests`, rail `test/rails/test-password-hashing.test.ts`). A hash without that prefix still goes to
  Better Auth's default `verifyPassword`. Production keeps Better Auth's default hashing; `test/auth/harness.ts` passes the
  test hashing.
