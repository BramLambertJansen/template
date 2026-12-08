-- Local and in CI only: pgTAP in its own schema, outside the schema snapshot (pg_dump -N tap).
create schema tap;
create extension pgtap schema tap;
grant usage on schema tap to app_authenticated, app_migrator;
grant execute on all functions in schema tap to app_authenticated, app_migrator;
-- pgTAP tests switch as app_migrator to app_authenticated to test policies (local and in CI only;
-- inherit false: app_migrator gets no rights of that role, only SET ROLE).
grant app_authenticated to app_migrator with inherit false, set true;
-- Likewise for app_jobs (spec achtergrondtaken): pgTAP tests the rights of the job role and app.purge_expired as
-- that role.
grant app_jobs to app_migrator with inherit false, set true;
