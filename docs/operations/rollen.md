# Database roles per environment

Runbook for framework §6 (R-DB-01) and ADR 0042 and 0050 point 5. Locally and in the runner `db/init/01-roles.sql` creates the roles
with demo passwords on the first start of an empty container. In every other environment (staging, production, a managed
provider) the administrator creates the same roles by hand, **before the first migration**, with real secrets from the secret manager
of the host. Migrations never create roles (R-DB-07); a migration that needs a role (such as `…_app_jobs.sql`) fails without it.

First check the server: `show server_version;` gives the same major as the tag in `db/docker/Dockerfile` and at least that patch (R-PROV-05).
A lower patch misses security fixes: upgrade before you create the roles, or choose a provider that offers the patch. After a new patch in
the template the same check holds for the environments that already run.

In the template `test/docs/rollen-runbook.test.ts` keeps this table equal to `db/init/01-roles.sql`.

## Overview

| Role | Attributes | Member of | Settings (`alter role … set`) | `connect` on the database | Env variable |
|---|---|---|---|---|---|
| `app_migrator` | `login`, no superuser | — (gets `app_definer`) | `lock_timeout = 5s` | yes, and owner of the database | `MIGRATOR_DATABASE_URL` (only migrations, scripts and tests) |
| `app_authenticated` | `nologin`, `noinherit` | — | — | no | — |
| `api_user` | `login`, `noinherit` | in role `app_authenticated` | `statement_timeout = 5s`, `idle_in_transaction_session_timeout = 10s` | yes | `DATABASE_URL` |
| `auth_service` | `login` | — | `statement_timeout = 5s`, `idle_in_transaction_session_timeout = 10s`, `search_path = better_auth` | yes | `AUTH_DATABASE_URL` |
| `app_definer` | `nologin` | — | — | no | — |
| `app_jobs` | `login`, `noinherit` | — | `statement_timeout = 5s`, `idle_in_transaction_session_timeout = 10s` | yes | `JOBS_DATABASE_URL` |

No role is a superuser or has `createrole`, `createdb` or `bypassrls`; `db/tests/rolattributen.sql` and
`db/tests/invarianten.sql` test that locally and in CI. In another environment only this runbook guards it: the startup check
of the server (ADR 0049 point 3) only checks whether the connection logs in as `app_jobs`, not the attributes of that role.

## Creating roles in a new environment

As administrator (the superuser or the provider's admin role), in the app's database. Replace each `<…>` with an own,
long secret (at least 24 characters, never the role name or a demo value: `env()` refuses those outside `local` and `test`).

```sql
create role app_migrator login password '<geheim-migrator>';
create role app_authenticated nologin noinherit;
create role api_user login noinherit password '<geheim-api>' in role app_authenticated;
create role auth_service login password '<geheim-auth>';
create role app_definer nologin;
create role app_jobs login noinherit password '<geheim-jobs>';

alter role api_user set statement_timeout = '5s';
alter role api_user set idle_in_transaction_session_timeout = '10s';
alter role auth_service set statement_timeout = '5s';
alter role auth_service set idle_in_transaction_session_timeout = '10s';
alter role auth_service set search_path = better_auth;
alter role app_jobs set statement_timeout = '5s';
alter role app_jobs set idle_in_transaction_session_timeout = '10s';
alter role app_migrator set lock_timeout = '5s';

revoke all on database app from public;
grant connect on database app to app_migrator, api_user, auth_service, app_jobs;
alter database app owner to app_migrator;
grant app_definer to app_migrator;
```

Then put the four URLs in the host's secret manager (`DATABASE_URL`, `AUTH_DATABASE_URL`, `JOBS_DATABASE_URL`,
and `MIGRATOR_DATABASE_URL` only for the migration step) and only then migrate. A managed provider with a pooler: `api_user`
may go through the pooler in transaction mode (ADR 0042); `app_jobs` uses only transaction advisory locks and may do so too.

## Adding a role to an existing environment (e.g. `app_jobs`)

An existing environment without `app_jobs` (created before ST-03): first the lines for `app_jobs` above (`create role`, the
two `alter role` lines and `grant connect`), then set `JOBS_DATABASE_URL`, then roll out the new version (the migration
`20261126120000_app_jobs.sql` and the server's startup check need the role). Locally: recreate the database volume
(`docker compose down -v`, then start again) or run the same lines by hand as `postgres`.

## Rotating a secret

`alter role <rol> password '<nieuw>';`, then update the URL in the secret manager and roll out the app again. Existing
connections keep working until they end. For `app_jobs`: an instance with the old password cannot
start after a restart (startup check, ADR 0049 point 3); so roll out the new URL before or right after the change.
