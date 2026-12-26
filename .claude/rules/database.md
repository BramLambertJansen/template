---
paths:
  - "db/**"
  - "src/core/api/db/**"
  - "src/api/db/**"
---

# Rules for `db/` and database access (`src/core/api/db`; `src/api/db` is generated)

Verbatim from `docs/framework.md`; on a difference the rulebook wins.

- **R-DB-12** `db/schema.snapshot.sql` is the only schema file; `pnpm db:generate` writes it with `src/core/api/db/schema.ts` (kit tables that core uses, from the list in `scripts/db/kit-tables.mjs`, the same in every app) and `src/api/db/schema.ts` (re-exports that one and adds the other tables), never by hand; read the snapshot, not all migrations (0042, 0124)
- **R-DB-07** Migration = a new file in `db/migrations/` (dbmate, no down, as `app_migrator`); never change a committed migration; version later than every existing migration (`check:migrations`; in an app an unchanged migration of the template or the kit is exempt, on main the check compares afterwards with the previous commit); names that start with `kit_`, the names in `scripts/kit/kit-names.json` and versions that end in 60 to 99 are the kit's: an app makes none, and a new migration of the kit makes only `kit_` names (or listed ones) with such a version (`check:migrations`, spec kit-names); expand/contract; an added migration that locks or loses data in a filled database gives a reason in the file, `-- unsafe-ok(<rule>): <reason>` (`check:migrations`); never by hand on production, except by a person with `scripts/db-migrate.sh` as a step of an approved release (R-REL-01) (0042)
- **R-DB-01** Roles: `app_migrator` (owner, no superuser), `app_authenticated` (NOLOGIN), `api_user` (NOINHERIT, only `SET LOCAL ROLE app_authenticated`), `auth_service`, `app_definer` (NOLOGIN, owner of security definer), `app_jobs` (LOGIN, NOINHERIT, background jobs: no table rights, only `execute` on functions of class `job`, nothing on `better_auth`); roles never in migrations but in `db/init/` and the runbook `docs/operations/rollen.md` (0042, 0050)
- **R-DB-05** Every table in `public` or `app` (except `public.schema_migrations`), never in `better_auth` or `tap`: RLS on and `FORCE`, explicit grants with only the necessary rights in the same migration (never TRUNCATE, REFERENCES, TRIGGER; nothing for PUBLIC), policies with `(select app.current_user_id())`, per policy a pgTAP test by name (0042)
- **R-DB-17** Retention catalogue `app.retention`: every table in `public` and `app` has a row; `app.retention_cutoff()` the only source for periods in policies and triggers; exception to R-DB-05: the migration that creates a table sets `app.retention` `no force`, inserts only that row (`insert into app.retention [(…)] values (…)` with only literals, no comment in between), then `force` (0051)
- **R-JOB-05** `app.mail_outbox`: RLS forced, only `app_definer` through policies; no address, link or token text in a row (core mail: `{kind, user_id}`, `recipient` only for an app mail until it is sent), `last_error` only a code from the fixed list, never text from the mail server; into it only through `app.enqueue_mail` or an own security definer per mail kind, in the transaction of the requester; sending by the job `core.mail` at-least-once with a lease, bounded attempts and a final error status, the link only at sending (`sendCoreMail`, `src/core/api/auth`); the log of the job and Better Auth holds no address, link or SMTP text (0050)
- **R-TEST-05** A CSRF change has the matrix from ADR 0041 as tests; hooks have table tests; pgTAP starts (after `begin;` and psql meta lines) with `set search_path = tap, public`, `select plan(n)` before the first `set local role`, no `no_plan()` (strict in `pnpm ratchet`); screenshot baselines only in the pinned Playwright image (0041, 0045)
- **R-CODE-10** Files kebab-case, components PascalCase, tables and columns snake_case. Everything in git is English: code, identifiers, comments, tests, docs, this rulebook, agent instructions, hooks, scripts, file names, CI, GitHub text (PRs, issues, lessons, review comments) and everything code prints; the agent replies in the language the user writes in. UI text: English by default with a language per app; it stays Dutch until the UI language sets are built. Transition (`docs/english-conversion.md`): existing Dutch text applies until its phase translates it; new files and every text unit a PR adds or rewrites are English, a small edit inside a Dutch unit may stay Dutch; keywords a parser reads (risk map item 1 of that plan, such as statuses, `Toets:` and `aanleiding:`) stay Dutch until their parser reads both. Fixed exceptions: `docs/roadmap-archief.md`, `docs/glossary.md`, fixtures that test Dutch on purpose, committed migrations, merged changelog fragments and, once built, the Dutch UI language set (0116)
- **R-CODE-07** Amounts in whole cents (`Cents`); time `timestamptz`/ISO string; formatting only through `lib/format.ts`; limits only from `limits.ts` (a CHECK with the same value gets an equality test) (0040)
- **R-DB-09** `security definer` only with `set search_path = ''`, fully qualified names, owner `app_definer`, no overload, never `alter function … security definer`, not in a `do` block or dynamic SQL (fw)
- **R-DB-10** Views: `security_invoker = true`; otherwise `security_barrier`, names with schema, an `app.` function as actor filter (heuristic: pgTAP and review), owner `app_definer`; no materialized views (fw)
- **R-DB-08** A data migration over all rows: through a reviewed security definer function, never switch RLS off; the table gets a policy `to app_definer` with only the necessary rights and a pgTAP test (fw)
- **R-DB-11** Every function in `public` and `app` is in the function catalogue (`db/tests/functies.sql`, own functions of an app in `db/tests/app/functions.psql`) as `client`, `intern`, `job` or `auth` (only `auth_service`); a client function checks the actor (0045, 0050, 0075)
- **R-DB-13** `better_auth` tables from `node scripts/auth-schema.mjs` in a migration with `set local search_path = better_auth;` and `reset search_path;`, never `auth migrate`; the rows belong to Better Auth: never directly from `src/core/api/db` or app code, only through an `app_definer` function or view (R-DB-14) or testkit `asUser` (rolling back) (0041, 0043)
- **R-DB-14** `app_definer` reads from `better_auth` only the column allowlist in `db/tests/invarianten.sql` (extra column: ADR), writes only `blocked_at`, `deactivated_at`, `session_version` and deletes only through `app.delete_account` (delete on `"user"` and `verification`, select `verification."value"`, 0051); FK to `better_auth."user"`: `on delete cascade` or `set null` (0043, 0051, 0052)
- **R-PROV-02** No provider functions or schemas (`auth.uid()`, Data API, `storage.*`, `realtime.*`); the provider data API for the browser off, a smoke test proves it; for storage only signed URLs from the API, Storage policies, public buckets and listing stay off and the smoke test of the app (app ADR) proves that a browser session without a signed URL reads or writes nothing (0039, 0060)
- **R-CODE-08** No `SET ROLE` or `set_config(…, false)`; `set_config`/`current_setting` only in `src/core/api/db` and schema `app` (0042)
- **R-CODE-05** Branded IDs through zod `.brand()`; a column `id` or `*_id` gets a brand through an FK or `db/ids.json` (kit columns: `scripts/db/kit-ids.json`) (or `null` with a reason); types exported separately per resource (fw)
- **R-DB-03** `withUser(actor, tx => …)` the only entry: one transaction per request (GET read only), checks `current_user = session_user`, sets role, `app.user_id`, `app.session_strength`, `app.request_id` (server `requestId`) with `set_config(…, true)` (0042, 0051)
- **R-DB-15** `app.audit_log` append-only, RLS forced, the row in the same transaction, details only IDs and enums, retention at least 1 year, read only by an admin role with MFA (`app.is_mfa_admin()`). Known gap: if the route commit fails after inviting, an account without a role and without an audit row remains (0051, 0092)
- **R-LAYER-06** `src/core/api/db` exports only `withUser()`, `withJob()` (batch of a background job), `checkJobsDatabase()` (startup check), `purgeAppTables()` (the job `core.purge`), `pingDatabase()` (readiness) and `closeDatabase()` (stopping); the last five only from `src/core/api/server.ts` (lint rule `no-restricted-imports`), `createAuditFn()` from audit.ts and `readIntegrationSwitch()` from integration-switch.ts (the only files besides index, schema (generated tables, no connection), testing, types; only `app.audit` in `tx`, respectively only reading the switch), `testing.ts` (tests only) (0042, 0124)

How (not a norm):

- Migration in dbmate format (`-- migrate:up`); expand/contract: the previous code version keeps working. Grants and schemas: R-DB-05. The policy name is literally in the pgTAP test (`app_authenticated` has no TEMP). Money in `bigint`/`integer` cents.
- Security definer: `alter function … owner to app_definer` (`pnpm check:secdef`, R-DB-09). A view without `security_invoker` demands of `check:secdef` a `where` with the actor filter.
- pgTAP pitfalls (#1075): test `proconfig` with `p.proconfig @> array['search_path=""']`, not as `text[]` in `results_eq` (no collation); `-` binds tighter than `->`, so `(e -> 'x') - 'y'`; `app.assign_role` in a seed writes an audit row `core.role.assign` itself.
- Example of R-DB-13: `app.accounts` is a view of `app_definer` on `better_auth."user"`; `app.set_account_blocked` writes `blocked_at`. dbmate writes `schema_migrations` in the same transaction.
- `pnpm db:generate` runs in the runner on a fresh test database; commit the snapshot and both schema files with the migration. IDs in `db/ids.json` with `brandedId()` from `src/core/shared/ids.ts`. An unknown column type (or `timestamp` without a time zone) makes the generator fail.
- `app.request_id()` reads `app.request_id`, set by `withUser()` (R-DB-03). `app.audit_log`: deletion after the period through `app.retention_cutoff` (R-DB-17); writing through `app.audit`/`app.audit_account_action` by `app.assign_role` and `app.set_account_blocked`, and by `app.audit_second_factor_reset` (`admin:create`, `account:recover`).
- `audit.ts` provides `createAuditFn` for `ctx.audit` (R-LAYER-06). `app.session_strength` is `password` or `mfa` (otherwise `withUser()` refuses); outside that `app.session_strength()` gives `none`.

## Built: where everything is

`withUser()` with Drizzle `tx` and error translation; pgTAP invariants (`db/tests/invarianten.sql`: RLS
forced, no TRUNCATE/REFERENCES/TRIGGER, `better_auth` closed, nothing for PUBLIC) and the function catalogue
(`db/tests/functies.sql`: a new function of the kit gets a line there, an own function of an app a row in `db/tests/app/functions.psql`, in the same PR as the migration); the testkit in
`testing.ts` (`beginTestDb(pool)`: `asUser(rol)`, `withUser` with a savepoint per call, `rollback()`; the pool connects
as `app_migrator` and is only created in `test/`).
`pnpm db:generate` with `db/schema.snapshot.sql`, `src/core/api/db/schema.ts` and `src/api/db/schema.ts` (own generator in `scripts/db/`, no drizzle-kit).
`pnpm check:secdef` (static on the migrations, in `gate:fast`; the function catalogue is the runtime side in `gate:slow`).
`pnpm check:migrations` also tests the shape: no SQL after `-- migrate:down`, no `disable row level security`, and `no force`
only in the form of R-DB-17. `db/tests/migratiepoorten.sql`: only the schemas `public`, `app`, `better_auth` and `tap`, every
FK to `better_auth."user"` with `on delete cascade` or `set null`, unique policy names (spec migratiepoorten).
It also refuses an added migration that locks or loses data in a filled database, unless a reason stands directly above the
statement; the message gives the safe form (`scripts/kit/migration-safety.mjs`, spec migration-safety).
`pnpm check:snapshot` (snapshot comparison, in `gate:slow`) and `check-policies` (every policy a pgTAP assert by name, in `pnpm test:db`).
Account deletion: `app.delete_account` (class `client`, `db/migrations/20261201130000_delete_account.sql`, second admin check
after the lock in `20261209120000_delete_account_recheck.sql`; R-PRIV-02, R-DB-14). `app.set_account_blocked`,
`app.set_account_deactivated` and `app.assign_role` (on an account with a role) repeat their check after that lock, and
`app.is_mfa_admin()` is false for a blocked or deactivated actor (`20261223120000_admin_recheck.sql`). Background jobs: role `app_jobs`
(runbook `docs/operations/rollen.md`), `withJob()` and `checkJobsDatabase()`, `app.retention_targets()` and `app.purge_expired`
(class `job`), and the mail outbox `app.mail_outbox` with `app.enqueue_mail` (class `client`) and `app.claim_mail`,
`app.mark_mail_sent`, `app.mark_mail_failed` (class `job`; R-JOB-05, runbook `docs/operations/mail-outbox.md`).

## Decided, not yet built

ST-22 beheeroverzichten (spec `beheeroverzichten`, approved); the requirements are at that roadmap item (R-DOC-10).
