---
status: goedgekeurd
namespace: test-password-hashing
---

# Cheaper password hashing in integration tests only

## Doel

Make the serial integration suite (`pnpm test:db`, the critical path of CI) about 70–100 s faster by letting test code
give `createAuth` a cheaper scrypt setting, while production can neither choose it nor reach it, and at least one test
keeps proving the real setting.

**Toets aan framework §1.** Aanleiding: CI review requested by the owner (2026-12-03); measured run 47065380001: `gate:slow
(test:db)` 333 s, of which the int suite 270 s; an estimated 900–1100 scrypt calls (Better Auth default N=16384, r=16,
p=1, 32 MiB each) run one after another. No new dependency. No check disappears and no test is skipped. Risk work: it
touches `src/core/api/auth` (R-WERK-04), so a tester writes the tests first and the owner approves the PR. R-AUTH-09
(integration tests for the auth flows) stays covered on the real path by AC-1.

Precedent outside this repo: WordPress lowers the bcrypt cost in its tests
([changeset 60298](https://core.trac.wordpress.org/changeset/60298)), as do Drupal
([#3581948](https://www.drupal.org/node/3581948)) and AshAuthentication
([testing docs](https://repo.hex.pm/preview/ash_authentication/4.0.0/documentation/topics/testing.md)), always with
production keeping the real cost.

## Rollen en wie wat ziet

| Rol | Doet | Mag niet |
|---|---|---|
| test code (`test/**`, `src/**/*.int.test.ts`) | passes `testPasswordHashing` from `src/core/api/auth/testing.ts` to `createAuth` | — |
| production code (`src/**` outside tests, `deploy/`, `scripts/`) | uses Better Auth's default hashing, unchanged | construct or pass a password hashing setting |
| end user | nothing changes | — |

## Datawijzigingen (met grants)

n.v.t. — no migration, table or policy. Stored hashes of test accounts get a different, self-describing format (below);
production hashes are untouched.

## Routes en foutcodes

n.v.t. — no route, permission or error code.

| Methode | Pad | Permissie | Foutcodes |
|---|---|---|---|

## Koppeling

n.v.t. — no external service.

| Methode | Padsjabloon | Time-out | Herhaalbaar | Schema | Foutcode |
|---|---|---|---|---|---|

## Kopieer de vorm van

- `src/core/api/db/testing.ts` — a test-only entry point in core, guarded by the dependency-cruiser rule
  `testing-alleen-in-tests`; the new `src/core/api/auth/testing.ts` joins that rule.

## Hergebruik en UX

- Reused: Better Auth's own `emailAndPassword.password: { hash, verify }` option; `node:crypto` scrypt (same algorithm, lower
  cost); the `testing-alleen-in-tests` rule and `test/rails/depcruise.test.ts`.
- Screens, states, text, focus: n.v.t. — no UI.

### Werking (bindend)

1. **Type in a production module, value only in testing.** `src/core/api/auth/password-hashing.ts` (not a test module:
   `options.ts` imports its type, and dependency-cruiser counts type-only imports, `tsPreCompilationDeps:
   true`) exports only the type `TestPasswordHashing`: `{ hash, verify }` in Better Auth's shape plus a brand from a
   `declare const brand: unique symbol` that is not exported. The module has no runtime value and no factory.
   `src/core/api/auth/testing.ts` builds the single value `testPasswordHashing` with one `unsafeCast(…, reason)`
   (R-CODE-04). Code elsewhere cannot type a plain `{ hash, verify }` as `TestPasswordHashing` without its own visible
   `unsafeCast`.
2. **Option.** `AuthConfig` (`src/core/api/auth/options.ts`, which `CreateAuthConfig` extends) gets an optional
   `passwordHashing?: TestPasswordHashing`. `emailAndPasswordOptions` sets `password: { hash, verify }` from it only when it
   is present; without it there is no `password` key and Better Auth's default scrypt applies, exactly as now.
3. **Cheap but real.** `hash` uses `node:crypto` scrypt with N=1024, r=8, p=1, a 16-byte random salt and a 64-byte key, stored
   as `test-scrypt$<saltHex>$<keyHex>`. `verify` compares in constant time (`timingSafeEqual`) and returns false (never
   throws) on a malformed `test-scrypt$` hash. A stored hash without the `test-scrypt$` prefix (an account from the seed,
   a default-hashing `createAuth` on the same database, or a placeholder such as `'hash'` in
   `test/auth/roles.int.test.ts`) goes to Better Auth's own default `verifyPassword` (`better-auth/crypto`) and behaves
   exactly as today.
4. **Who passes it.** `test/auth/harness.ts` (`createTestApp`; through it also `ensureAccount` in the dev-login and
   roles-register int tests) and the `createAuth` calls in `test/api/mail-outbox.int.test.ts` and
   `test/api/mail-outbox-reset.int.test.ts`. Not: `src/core/api/server/compose.ts`, `scripts/seed.mjs`,
   `scripts/admin-create.mjs`, `e2e/support/accounts.ts` and `e2e/support/rate-limit.ts` (they create accounts for the
   production server path, which is unchanged), and `src/core/api/auth/runtime-warning-log.test.ts` (never hashes).
5. **Guard, three layers.** (a) `src/core/api/auth/testing.ts` joins `TESTING` in `.dependency-cruiser.mjs`, so no
   non-test file under `src/` may import it; (b) a source-as-text rail test covers what dependency-cruiser does not cruise
   (`scripts/`, `deploy/`); (c) the brand of step 1.

## Acceptatiecriteria

- **test-password-hashing/AC-1** — Given an app on a `createAuth` without `passwordHashing` (the production path), when an
  invited account sets its password through reset-password, signs in with the right password, then with a wrong one, then
  changes its password and signs in with the new one, then the stored hash has no `test-scrypt$` prefix and Better Auth's
  default `verifyPassword` accepts it, the right password gives 200, the wrong one the usual sign-in error, and after the
  change only the new password works. Toets: `test/auth/password-hashing.int.test.ts`
- **test-password-hashing/AC-2** — Given `createAuth` with `testPasswordHashing`, when an account sets a password and signs
  in, then the stored hash starts with `test-scrypt$`, sign-in with the right password gives 200 and with a wrong password
  the usual sign-in error. Toets: `test/auth/password-hashing.int.test.ts`
- **test-password-hashing/AC-3** — Given an account whose hash was stored with the default hashing, when a `createAuth` with
  `testPasswordHashing` signs it in, then the right password gives 200 and a wrong one the usual sign-in error. Toets:
  `test/auth/password-hashing.int.test.ts`
- **test-password-hashing/AC-4** — Given `testPasswordHashing.verify`, then a `test-scrypt$` hash with a changed salt or key,
  a key of another length, or missing or non-hex parts, is rejected without an exception. (A hash without the prefix is not
  in scope here: Werking 3 hands it to Better Auth's default, which behaves as today.) Toets: `src/core/api/auth/testing.test.ts`
- **test-password-hashing/AC-5** — Given `.dependency-cruiser.mjs`, then a file under `src/` that is not a test importing
  `src/core/api/auth/testing.ts` violates `testing-alleen-in-tests`. Toets: `test/rails/depcruise.test.ts`
- **test-password-hashing/AC-6** — Given `composeServer` with stubbed parts, then the config it passes to
  `parts.createAuth` has no `passwordHashing` key. Toets: `src/core/api/server/compose.test.ts`
- **test-password-hashing/AC-7** — Given the code files under `src/` (except `src/core/api/auth/testing.ts` and test files
  `*.test.ts(x)`), `scripts/` and `deploy/`, then none mentions `testPasswordHashing` or imports `auth/testing.ts`; a
  fixture line that does is reported. Toets: `test/rails/test-password-hashing.test.ts`

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| Test account created by the seed (default hash), signed in by the test harness | verified by the default `verifyPassword` (AC-3) | n.v.t. |
| Account created by the test harness, signed in by a default `createAuth` on the same database | the default verify rejects `test-scrypt$…`: sign-in fails loudly; no test does this today (all int sign-ins go through the harness app) | n.v.t. |
| A future test that needs the real cost (timing) | uses `createAuth` without `passwordHashing` (AC-1 shows how) | n.v.t. |
| App code tries to pass a hasher | type error without `unsafeCast`; importing `testing.ts` fails `pnpm ratchet` | n.v.t. |

## Raakt ook

- Code: `src/core/api/auth/options.ts` (option; `auth.ts` gets it through `AuthConfig`), new `src/core/api/auth/testing.ts`, `.dependency-cruiser.mjs`
  (`TESTING`), `test/auth/harness.ts`, `test/api/mail-outbox.int.test.ts`, `test/api/mail-outbox-reset.int.test.ts`.
- Code also: new `src/core/api/auth/password-hashing.ts` (type only).
- Tests: new `test/auth/password-hashing.int.test.ts`, `src/core/api/auth/testing.test.ts`,
  `test/rails/test-password-hashing.test.ts`; `test/rails/depcruise.test.ts` (fixture) and
  `src/core/api/server/compose.test.ts` (captured config) get a case naming their AC id (existing tests extended because
  this spec adds a rule).
- Docs: `docs/operations/testuitvoering.md` (one line: int tests use the cheap test hashing; real cost in AC-1),
  a fragment in `docs/template-changelog.d/`.
- Security review (skill `security-review`) on the build PR: it touches auth.

## Buiten scope

- `ui:check`: the e2e server runs the production server path; cheaper hashing there would need an env switch in production
  code. Separate decision, not in this spec.
- Changing Better Auth's production scrypt parameters.
- Other int-test speed-ups (PR #1134, and the `countMails` pause, which stays).

## Testplan

- Tester first (risk work): AC-1 to AC-7 red on the base (AC-1: red because the test file and its default-path app do not
  exist yet).
- Measurement in the build PR: `gate:slow (test:db)` duration against run 47065380001 (333 s) and against #1134's run.
- Negative proof in the PR: a temporary commit importing `src/core/api/auth/testing.ts` from `src/api/` turns `gate:fast`
  red (AC-5), linked in the PR.

## Open vragen

- **OV-1** — Also give `scripts/seed.mjs` the cheap hashing for local speed? Besloten (eigenaar, 2026-12-03): no; seed
  accounts are used by the real server (local dev, e2e), which verifies with the default.
- **OV-2** — Scrypt N=1024, r=8, p=1 (about 1 MiB, ~1 ms) or a plain fast hash? Besloten (eigenaar, 2026-12-03): scrypt
  with low cost: same code path and format checks as production, still far cheaper.
- **OV-3** — An ADR for this change to the auth boundary? Besloten (eigenaar, 2026-12-03): no; it copies the existing
  `testing.ts` pattern and production behaviour does not change; this spec, the security review and the owner's approval
  record the decision.
