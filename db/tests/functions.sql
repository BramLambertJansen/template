-- Function catalogue (framework §6, ADR 0045, ADR 0075, ADR 0050): every function in public and app is `client`
-- (executable for app_authenticated), `intern` (no API role), `auth` (only auth_service, no other API role) or `job`
-- (only app_jobs, no API role; spec achtergrondtaken jobs/AC-13). A new function without a class fails here. Every
-- client function checks the actor or has a recorded reason why not. Everything in one transaction that rolls back.
-- The list below is the kit part; own functions of an app are in db/tests/app/functions.psql (spec kit-and-app-parts).
begin;
set search_path = tap, public;
select plan(16);

-- New function of the kit: add a line here, in the same PR as the migration. Own function of an app: a row in
-- db/tests/app/functions.psql.
create temp table catalogus (functie text primary key, klasse text not null check (klasse in ('client', 'intern', 'auth', 'job')), reden text);
insert into catalogus values
  ('app.current_user_id()', 'client', 'is itself the source of the actor: returns only app.user_id'),
  ('app.session_strength()', 'client', 'returns only the session strength of its own actor'),
  ('app.is_mfa_admin()', 'client', null),
  ('app.assign_role(text, text)', 'client', null),
  ('app.set_account_blocked(text, boolean)', 'client', null),
  ('app.set_account_deactivated(text, boolean)', 'client', null),
  ('app.consume_rate_limit(text, integer, integer)', 'client', 'actor from app.current_user_id(); without an actor 42501 (spec rate-limit)'),
  ('app.user_roles_keep_one_admin()', 'intern', 'trigger function of public.user_roles'),
  -- Audit log (spec audit-log, audit/AC-19).
  ('app.request_id()', 'intern', 'read only by security definer functions of the audit log'),
  ('app.audit_log_guard()', 'intern', 'trigger function of app.audit_log'),
  ('app.audit(text, text, text, jsonb)', 'client', null),
  ('app.audit_account_action(text, text)', 'client', null),
  -- Retention catalogue (spec achtergrondtaken, deel A, AC-5 and AC-7).
  ('app.retention_cutoff(regclass)', 'intern', 'read by policies and triggers with a period'),
  ('app.audit_log_guard_delete()', 'intern', 'trigger function of app.audit_log'),
  -- Cleanup of app tables by app_jobs (spec achtergrondtaken, deel D, jobs/AC-30, jobs/AC-33).
  ('app.retention_targets()', 'job', 'only app_jobs: the tables core.purge cleans up'),
  ('app.purge_expired(regclass, integer)', 'job', 'only app_jobs: deletes expired rows in batches'),
  -- Mail outbox (spec mail-outbox, deel A, outbox/AC-11): enqueue by an MFA admin in its own transaction; the worker
  -- claims and marks as app_jobs.
  ('app.enqueue_mail(text, text)', 'client', null),
  ('app.claim_mail(integer, integer, integer)', 'job', 'only app_jobs: claims waiting mails with a lease'),
  ('app.mark_mail_sent(bigint, integer)', 'job', 'only app_jobs: marks an own claim as sent'),
  ('app.mark_mail_failed(bigint, integer, text, integer, integer)', 'job', 'only app_jobs: marks an own claim as failed or in backoff'),
  -- One-time use (ADR 0075, spec inloggat-dichten).
  ('app.claim_one_time_use(text, integer)', 'auth', 'claim of a TOTP code or email link by Better Auth'),
  -- Registry and switch per integration (spec koppelingsregister, AC-8).
  ('app.integration_enabled(text)', 'client', null),
  ('app.set_integration_enabled(text, boolean)', 'client', null),
  -- Role registry (spec rollenregister, ADR 0092).
  ('app.has_counted_beheer()', 'intern', 'read after the lock by the last-admin rules'),
  ('app.assert_roles_registered()', 'intern', 'check in the migration before the foreign key on user_roles.role'),
  ('app.roles_keep_one_beheer()', 'intern', 'trigger function of app.roles'),
  ('app.register_role(text, boolean)', 'intern', 'only app_migrator, in a migration'),
  ('app.unregister_role(text)', 'intern', 'only app_migrator, in a migration'),
  -- File storage (spec bestandsopslag, deel B): the trigger on public.files puts the key in the queue.
  ('app.enqueue_file_deletion()', 'intern', 'trigger function of public.files'),
  -- Privacy (spec privacy, deel B): export of one's own data; without an actor UNAUTHENTICATED (privacy/AC-9).
  ('app.export_me()', 'client', null),
  -- Privacy (spec privacy, part D): the same export in format 2, with English names (privacy/AC-24).
  ('app.kit_export_me()', 'client', null),
  -- Privacy (spec privacy, deel C): delete an account fully; only an admin with MFA, otherwise 42501 (privacy/AC-17).
  ('app.delete_account(text)', 'client', null),
  -- File storage (spec bestandsopslag, deel C): the job files.delete-blobs claims and finishes keys as app_jobs.
  ('app.claim_file_deletions(integer, integer)', 'job', 'only app_jobs: claims keys from app.file_deletions for the job files.delete-blobs'),
  ('app.finish_file_deletion(text)', 'job', 'only app_jobs: deletes the row after a successful delete of the object'),
  -- Emergency recovery (spec accountbeheer, accounts/AC-37): the audit row of admin:create --reset-mfa and account:recover.
  ('app.audit_second_factor_reset(text)', 'intern', 'only app_migrator without an actor: scripts/db/recovery-steps.mjs');

-- Rows of the app. A row for a kit function is refused; the other rows join the catalogue after the assert on the job
-- functions of the kit.
create temp table app_catalogus (
  functie text primary key, klasse text not null check (klasse in ('client', 'intern', 'auth', 'job')), reden text
);
\ir app/functions.psql

-- Functions of extensions do not count (pgTAP is in schema tap).
create temp view functies as
  select n.nspname || '.' || p.proname || '(' || pg_catalog.oidvectortypes(p.proargtypes) || ')' as functie,
         p.oid, p.prosrc, p.prosecdef, p.proconfig, p.proowner
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app')
    and not exists (
      select 1 from pg_catalog.pg_depend d
      where d.classid = 'pg_catalog.pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
    );

create function pg_temp.zonder_klasse() returns setof text language sql stable as $$
  select functie from functies except select functie from catalogus order by 1
$$;

-- Client: app_authenticated may run it, app_jobs not. Intern: no API role at all, not app_jobs. Auth: auth_service yes,
-- the other API roles and app_jobs not. Job: app_jobs yes, no API role.
create function pg_temp.verkeerde_grants() returns setof text language sql stable as $$
  select format('%s (%s): %s', f.functie, c.klasse, r.rolname)
  from functies f join catalogus c using (functie)
  cross join (values ('app_authenticated'), ('api_user'), ('auth_service'), ('app_jobs')) r (rolname)
  where (c.klasse = 'client' and r.rolname = 'app_authenticated'
         and not pg_catalog.has_function_privilege(r.rolname, f.oid, 'execute'))
     or (c.klasse = 'client' and r.rolname = 'app_jobs' and pg_catalog.has_function_privilege(r.rolname, f.oid, 'execute'))
     or (c.klasse = 'job' and r.rolname = 'app_jobs' and not pg_catalog.has_function_privilege(r.rolname, f.oid, 'execute'))
     or (c.klasse = 'job' and r.rolname <> 'app_jobs' and pg_catalog.has_function_privilege(r.rolname, f.oid, 'execute'))
     or (c.klasse = 'intern' and pg_catalog.has_function_privilege(r.rolname, f.oid, 'execute'))
     or (c.klasse = 'auth' and r.rolname = 'auth_service'
         and not pg_catalog.has_function_privilege(r.rolname, f.oid, 'execute'))
     or (c.klasse = 'auth' and r.rolname <> 'auth_service'
         and pg_catalog.has_function_privilege(r.rolname, f.oid, 'execute'))
  order by 1
$$;

-- auth_service outside better_auth (ADR 0075, R-LAYER-05): only usage on schema app and execute on class auth functions.
-- No privilege on a table, view or sequence in public or app, no other schema privilege, no other function.
create function pg_temp.auth_service_buiten_better_auth() returns setof text language sql stable as $$
  select v.regel from (
    select format('%s on %I.%I', p.recht, n.nspname, c.relname) as regel
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname in ('public', 'app')
      and case when c.relkind in ('r', 'p', 'v', 'm', 'f') then pg_catalog.has_table_privilege('auth_service', c.oid, p.recht) else false end
    union all
    select format('column privilege %s on %I.%I', p.recht, n.nspname, c.relname)
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) p (recht)
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname in ('public', 'app')
      and case when c.relkind in ('r', 'p', 'v', 'm', 'f')
        then not pg_catalog.has_table_privilege('auth_service', c.oid, p.recht)
          and pg_catalog.has_any_column_privilege('auth_service', c.oid, p.recht)
        else false end
    union all
    select format('usage on sequence %I.%I', n.nspname, c.relname)
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'S' and n.nspname in ('public', 'app')
      -- CASE: otherwise the planner may call the function on a non-sequence before the filter on relkind.
      and case when c.relkind = 'S' then pg_catalog.has_sequence_privilege('auth_service', c.oid, 'USAGE') else false end
    union all
    select format('%s on schema %s', s.recht, s.schema)
    from (values ('public', 'USAGE'), ('public', 'CREATE'), ('app', 'CREATE')) s (schema, recht)
    where pg_catalog.has_schema_privilege('auth_service', s.schema, s.recht)
    union all
    select 'execute on ' || f.functie
    from functies f left join catalogus c using (functie)
    where coalesce(c.klasse, '') <> 'auth' and pg_catalog.has_function_privilege('auth_service', f.oid, 'execute')
  ) v order by 1
$$;

select is(
  array(select functie from catalogus where klasse = 'job' order by 1),
  array[
    'app.claim_file_deletions(integer, integer)',
    'app.claim_mail(integer, integer, integer)',
    'app.finish_file_deletion(text)',
    'app.mark_mail_failed(bigint, integer, text, integer, integer)',
    'app.mark_mail_sent(bigint, integer)',
    'app.purge_expired(regclass, integer)',
    'app.retention_targets()'
  ],
  'app.retention_targets(), app.purge_expired(regclass, integer), the mail functions app.claim_mail, app.mark_mail_sent and app.mark_mail_failed and the two functions of files.delete-blobs are in the catalogue as job (jobs/AC-42, outbox/AC-11, files/AC-24)'
);
select is(
  array(select functie from app_catalogus where functie in (select functie from catalogus) order by 1),
  '{}'::text[],
  'db/tests/app/functions.psql names no kit function'
);
insert into catalogus select * from app_catalogus where functie not in (select functie from catalogus);
select is(array(select pg_temp.zonder_klasse()), '{}'::text[], 'every function in public and app is in the catalogue');
select is(
  array(select functie from catalogus except select functie from functies order by 1),
  '{}'::text[],
  'the catalogue names no functions that do not exist (any more)'
);
select is(array(select pg_temp.verkeerde_grants()), '{}'::text[], 'grants fit the class (client, intern, auth or job)');
select results_eq(
  $$select f.sig, r.rolname, coalesce(pg_catalog.has_function_privilege(r.rolname, to_regprocedure(f.sig), 'execute'), false)
    from (values ('app.enqueue_mail(text, text)'), ('app.claim_mail(integer, integer, integer)'), ('app.mark_mail_sent(bigint, integer)'),
                 ('app.mark_mail_failed(bigint, integer, text, integer, integer)')) f (sig)
    cross join (values ('app_authenticated'), ('api_user'), ('auth_service'), ('app_jobs'), ('public')) r (rolname)
    order by f.sig collate "C", r.rolname collate "C"$$,
  $$values ('app.claim_mail(integer, integer, integer)', 'api_user', false), ('app.claim_mail(integer, integer, integer)', 'app_authenticated', false),
           ('app.claim_mail(integer, integer, integer)', 'app_jobs', true), ('app.claim_mail(integer, integer, integer)', 'auth_service', false),
           ('app.claim_mail(integer, integer, integer)', 'public', false),
           ('app.enqueue_mail(text, text)', 'api_user', false), ('app.enqueue_mail(text, text)', 'app_authenticated', true),
           ('app.enqueue_mail(text, text)', 'app_jobs', false), ('app.enqueue_mail(text, text)', 'auth_service', false),
           ('app.enqueue_mail(text, text)', 'public', false),
           ('app.mark_mail_failed(bigint, integer, text, integer, integer)', 'api_user', false),
           ('app.mark_mail_failed(bigint, integer, text, integer, integer)', 'app_authenticated', false),
           ('app.mark_mail_failed(bigint, integer, text, integer, integer)', 'app_jobs', true),
           ('app.mark_mail_failed(bigint, integer, text, integer, integer)', 'auth_service', false),
           ('app.mark_mail_failed(bigint, integer, text, integer, integer)', 'public', false),
           ('app.mark_mail_sent(bigint, integer)', 'api_user', false), ('app.mark_mail_sent(bigint, integer)', 'app_authenticated', false),
           ('app.mark_mail_sent(bigint, integer)', 'app_jobs', true), ('app.mark_mail_sent(bigint, integer)', 'auth_service', false),
           ('app.mark_mail_sent(bigint, integer)', 'public', false)$$,
  'app.enqueue_mail is executable for app_authenticated only (client); app.claim_mail, app.mark_mail_sent and app.mark_mail_failed for app_jobs only (job) (outbox/AC-11)'
);
select is(
  array(select pg_temp.auth_service_buiten_better_auth()),
  '{}'::text[],
  'auth_service: outside better_auth only usage on app and execute on the functions of class auth'
);
select is(
  array(
    select f.functie from functies f join catalogus c using (functie)
    where c.klasse = 'client' and nullif(btrim(c.reden), '') is null
      and f.prosrc !~ 'app\.(current_user_id|is_mfa_admin)\(' order by 1
  ),
  '{}'::text[],
  'every client function checks the actor (app.current_user_id or app.is_mfa_admin) or has a reason'
);
select is(
  array(
    select functie from functies
    where prosecdef
      and (proowner <> 'app_definer'::regrole or not coalesce(proconfig @> array['search_path=""'], false))
    order by 1
  ),
  '{}'::text[],
  'every security definer function in public and app: owner app_definer and search_path empty'
);

-- Check: a new function without a class, and an internal function with a grant to app_authenticated, are caught.
create function app.catalogus_probe() returns integer language sql return 1;
select is(array(select pg_temp.zonder_klasse()), array['app.catalogus_probe()'], 'check: a function without a class is caught');

insert into catalogus values ('app.catalogus_probe()', 'intern', null);
grant execute on function app.catalogus_probe() to app_authenticated;
select is(
  array(select pg_temp.verkeerde_grants()),
  array['app.catalogus_probe() (intern): app_authenticated'],
  'check: an internal function app_authenticated may run is caught'
);

-- Check: a grant to auth_service on a function that is not in class auth is caught.
revoke execute on function app.catalogus_probe() from app_authenticated;
grant execute on function app.catalogus_probe() to auth_service;
select is(
  array(select pg_temp.auth_service_buiten_better_auth()),
  array['execute on app.catalogus_probe()'],
  'check: auth_service with execute on a function outside class auth is caught'
);

-- Check class job (jobs/AC-13): a probe's grants are caught per class. First remove the grant of the previous check.
revoke execute on function app.catalogus_probe() from auth_service;
create function app.jobs_probe() returns integer language sql return 1;
insert into catalogus values ('app.jobs_probe()', 'job', null);
select is(
  array(select pg_temp.verkeerde_grants()),
  array['app.jobs_probe() (job): app_jobs'],
  'check: a job function app_jobs may not run is caught (jobs/AC-13)'
);
grant execute on function app.jobs_probe() to app_jobs, app_authenticated;
select is(
  array(select pg_temp.verkeerde_grants()),
  array['app.jobs_probe() (job): app_authenticated'],
  'check: a job function app_authenticated may run is caught (jobs/AC-13)'
);
revoke execute on function app.jobs_probe() from app_authenticated;
create function app.client_probe() returns integer language sql return 1;
insert into catalogus values ('app.client_probe()', 'client', 'probe');
grant execute on function app.client_probe() to app_authenticated, app_jobs;
select is(
  array(select pg_temp.verkeerde_grants()),
  array['app.client_probe() (client): app_jobs'],
  'check: a client function app_jobs may run is caught (jobs/AC-13)'
);
revoke execute on function app.client_probe() from app_jobs;
create function app.auth_probe() returns integer language sql return 1;
insert into catalogus values ('app.auth_probe()', 'auth', 'probe');
grant execute on function app.auth_probe() to auth_service, app_jobs;
select is(
  array(select pg_temp.verkeerde_grants()),
  array['app.auth_probe() (auth): app_jobs'],
  'check: an auth function app_jobs may run is caught (jobs/AC-13)'
);

select * from finish();
rollback;
