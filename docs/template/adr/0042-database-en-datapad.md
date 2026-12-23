# 0042 — Database and data path

Status: accepted

Revised: 2026-12-22: changed by [0124](0124-account-module-in-core.md) points 6 and 7, points 9 and 13: `src/core/api/db/schema.ts` (generated tables, no connection) is also importable outside `src/core/api/db`; the account module in core uses the query builder

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Supersedes 0004 and 0012. Threshold: A4. Consolidation without a change in substance
(owner decision 2026-10-21, 0038 Consequences). The proof and the measurement of the data path are in 0012.

## Context

The database is plain Postgres ([0039](0039-stack-provider-neutraal-en-toolchain.md)). A bug in the API may not leak data of
someone else: the API connects without privileges of its own and every request runs under the identity of the user, also behind
a pooler in transaction mode as managed providers offer it. FORCE RLS works only for non-superusers.

## Decision

1. **Postgres 17** (was 0004), patch pinned exactly in `db/docker/Dockerfile`; Renovate follows patches. 18 only when all intended
   providers offer it by default.
2. **Roles** (was 0004; schema was 0010). Cluster-wide, so not in migrations: locally in `db/init/01-roles.sql`, per environment
   via the runbook.

   | Role | Purpose |
   |---|---|
   | `app_migrator` | Owner of the database, schemas and objects; runs migrations. Not a superuser, so that FORCE RLS works locally just as at a provider |
   | `app_authenticated` | NOLOGIN group that grants and policies target |
   | `api_user` | Login of the API; NOINHERIT, only `SET LOCAL ROLE app_authenticated`; statement and idle timeout |
   | `auth_service` | Login of Better Auth; only DML on schema `better_auth` |
   | `app_definer` | NOLOGIN owner of `security definer` functions, with only the privileges those functions need |

3. **Everything per database in migrations** (was 0004): schemas, default privileges (`for role app_migrator`) and grants.
4. **dbmate** (was 0004, 0010). Plain SQL, timestamp versions (no clash at template merges), runs as `app_migrator`.
   No down migrations; you never change a committed migration.
5. **Snapshot** (was 0004). `db/schema.snapshot.sql`, a schema-only dump without `tap`, is the only schema file.
6. **pgTAP** (was 0004) in its own image and own schema `tap`, only locally and in CI.
7. **RLS invariant** (was 0004, 0010) for all tables in `public` and `app`, except `public.schema_migrations`. Schema
   `better_auth` is not reachable for `app_authenticated` and falls under an invariant of its own
   ([0041](0041-auth-in-de-api.md) point 3).
8. **Driver** (was 0012 point 1): `pg`, one small pool per process in `src/core/api/db`.
9. **`withUser(actor, tx => …, { readOnly })`** (was 0012 point 2) is the only entry to data. One transaction per call
   (read only for GET): check the actor, require `current_user = session_user` (otherwise refuse and discard the connection),
   `set local role app_authenticated`, `set_config(…, true)` for `app.user_id` and `app.session_strength`, then commit or
   rollback (if that fails, the connection is dropped). Everything is transaction-local, so it works the same directly and via a
   pooler in transaction mode. Other exports of `src/core/api/db` only per ADR; at present these are `pingDatabase()` and
   `closeDatabase()` (0018, extended in 0020 and
   0036), `createAuditFn()` (worked out from 0021 point 5, built in #128) and `testing.ts` (point 12).
10. **Contract** (was 0012 point 3): `Actor = { userId: UserId; sessionStrength: 'password' | 'mfa' }`. `none` exists only
    in the database, outside `withUser()`.
11. **`tx` is a Drizzle transaction** over the same connection (was 0012 point 4).
12. **`testing.ts`** (was 0012 point 5) only from test files, with an injected transaction per test (savepoint).
13. **Boundary enforced** (was 0012 point 6). Dependency-cruiser: outside `src/core/api/db` only the index; `pg` only in
    `src/core/api/{db,auth}`. ESLint blocks `SET ROLE` and `set_config(…, false)` everywhere, and outside `src/core/api/db` also
    `set_config` and `current_setting`.
14. **Pooler** (was 0012 point 7): PgBouncer in transaction mode with `scram-sha-256`, pinned on digest, as a compose profile
    locally and in the runner.
15. **Error translation** (was 0012 point 8) in one place in core: 23505 → `ALREADY_EXISTS`, 23503 → `NOT_FOUND`, 42501 → `FORBIDDEN`.

## Alternatives

- **Supabase CLI or drizzle-kit migrate** (was 0004): tied to a provider, or a second source for the schema.
- **Migrations as superuser** (was 0004): FORCE RLS is ignored locally, so local is not equal to production.
- **Testcontainers with bare Postgres** (was 0004): tests a different database than the one we run.
- **Session settings (`SET ROLE`, `set_config(…, false)`)** (was 0012): leaks on a shared connection and does not work in
  transaction mode.
- **A role per user in the database** (was 0012): no pool possible, and roles are cluster-wide.
- **`pg` client as the lasting `tx` type** (was 0012): untyped SQL in every handler; rejected by the owner.
- **Another driver (`postgres.js`)** (was 0012): works too, but Drizzle and Better Auth support `pg` most widely.

## Consequences

- A managed provider must allow own roles; that is a selection criterion in the app ADR (was 0004).
- An app that picks a pooler repeats the leak test against the pooler of the provider (was 0002, 0012).
- Data migrations under FORCE RLS see no rows as `app_migrator`; they run via a reviewed `security definer` function or
  a temporary policy in the same migration (was 0004).
