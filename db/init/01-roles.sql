-- Local only: runs once at the first start of an empty container.
-- Only cluster-wide roles and database settings; everything else is in db/migrations.
-- Per environment the runbook creates the same roles with real secrets (docs/operations/).

-- Owner of all schemas and objects; migrations run as this role. No superuser,
-- so that FORCE ROW LEVEL SECURITY works locally just as with a managed provider.
create role app_migrator login password 'app_migrator';

-- Group role for logged-in users; policies and grants target it.
create role app_authenticated nologin noinherit;

-- The API: no rights of its own, may only SET LOCAL ROLE app_authenticated.
create role api_user login noinherit password 'api_user' in role app_authenticated;

-- Better Auth: only DML on schema better_auth (grants in the migration).
create role auth_service login password 'auth_service';

-- Owner of security definer functions; gets only the rights those functions need.
create role app_definer nologin;

-- Background jobs (ADR 0050 point 5): no table rights, only execute on functions of class job.
create role app_jobs login noinherit password 'app_jobs';

alter role api_user set statement_timeout = '5s';
alter role api_user set idle_in_transaction_session_timeout = '10s';
alter role auth_service set statement_timeout = '5s';
alter role auth_service set idle_in_transaction_session_timeout = '10s';
alter role auth_service set search_path = better_auth;
alter role app_jobs set statement_timeout = '5s';
alter role app_jobs set idle_in_transaction_session_timeout = '10s';
-- A migration does not wait endlessly for a lock of the running app.
alter role app_migrator set lock_timeout = '5s';

revoke all on database app from public;
grant connect on database app to app_migrator, api_user, auth_service, app_jobs;
-- Owner of the database, so via pg_database_owner also of schema public (PG15+: PUBLIC has no CREATE there;
-- dbmate creates public.schema_migrations and the baseline adjusts the rights on public).
alter database app owner to app_migrator;
grant app_definer to app_migrator;
