-- Function catalogue (framework §6, ADR 0045, ADR 0075, ADR 0050): every function in public and app is `client`
-- (executable for app_authenticated), `intern` (no API role), `auth` (only auth_service, no other API role) or `job`
-- (only app_jobs, no API role; spec achtergrondtaken jobs/AC-13). A new function without a class fails here. Every
-- client function checks the actor or has a recorded reason why not. Everything in one transaction that rolls back.
begin;
set search_path = tap, public;
select plan(15);

-- New function: add a line here, in the same PR as the migration.
create temp table catalogus (functie text primary key, klasse text not null check (klasse in ('client', 'intern', 'auth', 'job')), reden text);
insert into catalogus values
  ('app.current_user_id()', 'client', 'is zelf de bron van de actor: geeft alleen app.user_id terug'),
  ('app.session_strength()', 'client', 'geeft alleen de sessiesterkte van de eigen actor terug'),
  ('app.is_mfa_admin()', 'client', null),
  ('app.assign_role(text, text)', 'client', null),
  ('app.set_account_blocked(text, boolean)', 'client', null),
  ('app.set_account_deactivated(text, boolean)', 'client', null),
  ('app.consume_rate_limit(text, integer, integer)', 'client', 'actor uit app.current_user_id(); zonder actor 42501 (spec rate-limit)'),
  ('app.user_roles_keep_one_admin()', 'intern', 'triggerfunctie van public.user_roles'),
  -- Audit log (spec audit-log, audit/AC-19).
  ('app.request_id()', 'intern', 'alleen gelezen door security definer-functies van de audit log'),
  ('app.audit_log_guard()', 'intern', 'triggerfunctie van app.audit_log'),
  ('app.audit(text, text, text, jsonb)', 'client', null),
  ('app.audit_account_action(text, text)', 'client', null),
  -- Retention catalogue (spec achtergrondtaken, deel A, AC-5 and AC-7).
  ('app.retention_cutoff(regclass)', 'intern', 'gelezen door policies en triggers met een termijn'),
  ('app.audit_log_guard_delete()', 'intern', 'triggerfunctie van app.audit_log'),
  -- Cleanup of app tables by app_jobs (spec achtergrondtaken, deel D, jobs/AC-30, jobs/AC-33).
  ('app.retention_targets()', 'job', 'alleen app_jobs: de tabellen die core.purge opruimt'),
  ('app.purge_expired(regclass, integer)', 'job', 'alleen app_jobs: verwijdert verlopen rijen in batches'),
  -- Mail outbox (spec mail-outbox, deel A, outbox/AC-11): enqueue by an MFA admin in its own transaction; the worker
  -- claims and marks as app_jobs.
  ('app.enqueue_mail(text, text)', 'client', null),
  ('app.claim_mail(integer, integer, integer)', 'job', 'alleen app_jobs: claimt wachtende mails met een lease'),
  ('app.mark_mail_sent(bigint, integer)', 'job', 'alleen app_jobs: markeert een eigen claim als verzonden'),
  ('app.mark_mail_failed(bigint, integer, text, integer, integer)', 'job', 'alleen app_jobs: markeert een eigen claim als mislukt of in backoff'),
  -- One-time use (ADR 0075, spec inloggat-dichten).
  ('app.claim_one_time_use(text, integer)', 'auth', 'claim van een TOTP-code of e-maillink door Better Auth'),
  -- Registry and switch per integration (spec koppelingsregister, AC-8).
  ('app.integration_enabled(text)', 'client', null),
  ('app.set_integration_enabled(text, boolean)', 'client', null),
  -- Role registry (spec rollenregister, ADR 0092).
  ('app.has_counted_beheer()', 'intern', 'gelezen na de lock door de laatste-beheerder-regels'),
  ('app.assert_roles_registered()', 'intern', 'controle in de migratie voor de foreign key op user_roles.role'),
  ('app.roles_keep_one_beheer()', 'intern', 'triggerfunctie van app.roles'),
  ('app.register_role(text, boolean)', 'intern', 'alleen app_migrator, in een migratie'),
  ('app.unregister_role(text)', 'intern', 'alleen app_migrator, in een migratie'),
  -- File storage (spec bestandsopslag, deel B): the trigger on public.files puts the key in the queue.
  ('app.enqueue_file_deletion()', 'intern', 'triggerfunctie van public.files'),
  -- Privacy (spec privacy, deel B): export of one's own data; without an actor UNAUTHENTICATED (privacy/AC-9).
  ('app.export_me()', 'client', null),
  -- Privacy (spec privacy, deel C): delete an account fully; only an admin with MFA, otherwise 42501 (privacy/AC-17).
  ('app.delete_account(text)', 'client', null),
  -- File storage (spec bestandsopslag, deel C): the job files.delete-blobs claims and finishes keys as app_jobs.
  ('app.claim_file_deletions(integer, integer)', 'job', 'alleen app_jobs: claimt sleutels uit app.file_deletions voor de taak files.delete-blobs'),
  ('app.finish_file_deletion(text)', 'job', 'alleen app_jobs: verwijdert de rij na een geslaagde delete van het object');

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
    select format('%s op %I.%I', p.recht, n.nspname, c.relname) as regel
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname in ('public', 'app')
      and case when c.relkind in ('r', 'p', 'v', 'm', 'f') then pg_catalog.has_table_privilege('auth_service', c.oid, p.recht) else false end
    union all
    select format('kolomrecht %s op %I.%I', p.recht, n.nspname, c.relname)
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) p (recht)
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname in ('public', 'app')
      and case when c.relkind in ('r', 'p', 'v', 'm', 'f')
        then not pg_catalog.has_table_privilege('auth_service', c.oid, p.recht)
          and pg_catalog.has_any_column_privilege('auth_service', c.oid, p.recht)
        else false end
    union all
    select format('usage op reeks %I.%I', n.nspname, c.relname)
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'S' and n.nspname in ('public', 'app')
      -- CASE: anders kan de planner de functie op een niet-reeks aanroepen vóór het filter op relkind.
      and case when c.relkind = 'S' then pg_catalog.has_sequence_privilege('auth_service', c.oid, 'USAGE') else false end
    union all
    select format('%s op schema %s', s.recht, s.schema)
    from (values ('public', 'USAGE'), ('public', 'CREATE'), ('app', 'CREATE')) s (schema, recht)
    where pg_catalog.has_schema_privilege('auth_service', s.schema, s.recht)
    union all
    select 'execute op ' || f.functie
    from functies f left join catalogus c using (functie)
    where coalesce(c.klasse, '') <> 'auth' and pg_catalog.has_function_privilege('auth_service', f.oid, 'execute')
  ) v order by 1
$$;

select is(array(select pg_temp.zonder_klasse()), '{}'::text[], 'elke functie in public en app staat in de catalogus');
select is(
  array(select functie from catalogus except select functie from functies order by 1),
  '{}'::text[],
  'de catalogus noemt geen functies die niet (meer) bestaan'
);
select is(array(select pg_temp.verkeerde_grants()), '{}'::text[], 'grants passen bij de klasse (client, intern, auth of job)');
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
  'app.retention_targets(), app.purge_expired(regclass, integer), de mail-functies app.claim_mail, app.mark_mail_sent en app.mark_mail_failed en de twee functies van files.delete-blobs staan als job in de catalogus (jobs/AC-42, outbox/AC-11, files/AC-24)'
);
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
  'app.enqueue_mail is uitvoerbaar voor app_authenticated alleen (client); app.claim_mail, app.mark_mail_sent en app.mark_mail_failed voor app_jobs alleen (job) (outbox/AC-11)'
);
select is(
  array(select pg_temp.auth_service_buiten_better_auth()),
  '{}'::text[],
  'auth_service: buiten better_auth alleen usage op app en execute op de functies van klasse auth'
);
select is(
  array(
    select f.functie from functies f join catalogus c using (functie)
    where c.klasse = 'client' and c.reden is null
      and f.prosrc !~ 'app\.(current_user_id|is_mfa_admin)\(' order by 1
  ),
  '{}'::text[],
  'elke client-functie controleert de actor (app.current_user_id of app.is_mfa_admin) of heeft een reden'
);
select is(
  array(
    select functie from functies
    where prosecdef
      and (proowner <> 'app_definer'::regrole or not coalesce(proconfig @> array['search_path=""'], false))
    order by 1
  ),
  '{}'::text[],
  'elke security definer-functie in public en app: eigenaar app_definer en search_path leeg'
);

-- Check: a new function without a class, and an internal function with a grant to app_authenticated, are caught.
create function app.catalogus_probe() returns integer language sql return 1;
select is(array(select pg_temp.zonder_klasse()), array['app.catalogus_probe()'], 'controle: een functie zonder klasse wordt gevangen');

insert into catalogus values ('app.catalogus_probe()', 'intern', null);
grant execute on function app.catalogus_probe() to app_authenticated;
select is(
  array(select pg_temp.verkeerde_grants()),
  array['app.catalogus_probe() (intern): app_authenticated'],
  'controle: een interne functie die app_authenticated mag uitvoeren wordt gevangen'
);

-- Check: a grant to auth_service on a function that is not in class auth is caught.
revoke execute on function app.catalogus_probe() from app_authenticated;
grant execute on function app.catalogus_probe() to auth_service;
select is(
  array(select pg_temp.auth_service_buiten_better_auth()),
  array['execute op app.catalogus_probe()'],
  'controle: auth_service met execute op een functie buiten klasse auth wordt gevangen'
);

-- Check class job (jobs/AC-13): a probe's grants are caught per class. First remove the grant of the previous check.
revoke execute on function app.catalogus_probe() from auth_service;
create function app.jobs_probe() returns integer language sql return 1;
insert into catalogus values ('app.jobs_probe()', 'job', null);
select is(
  array(select pg_temp.verkeerde_grants()),
  array['app.jobs_probe() (job): app_jobs'],
  'controle: een job-functie die app_jobs niet mag uitvoeren wordt gevangen (jobs/AC-13)'
);
grant execute on function app.jobs_probe() to app_jobs, app_authenticated;
select is(
  array(select pg_temp.verkeerde_grants()),
  array['app.jobs_probe() (job): app_authenticated'],
  'controle: een job-functie die app_authenticated wel mag uitvoeren wordt gevangen (jobs/AC-13)'
);
revoke execute on function app.jobs_probe() from app_authenticated;
create function app.client_probe() returns integer language sql return 1;
insert into catalogus values ('app.client_probe()', 'client', 'probe');
grant execute on function app.client_probe() to app_authenticated, app_jobs;
select is(
  array(select pg_temp.verkeerde_grants()),
  array['app.client_probe() (client): app_jobs'],
  'controle: een client-functie die app_jobs wel mag uitvoeren wordt gevangen (jobs/AC-13)'
);
revoke execute on function app.client_probe() from app_jobs;
create function app.auth_probe() returns integer language sql return 1;
insert into catalogus values ('app.auth_probe()', 'auth', 'probe');
grant execute on function app.auth_probe() to auth_service, app_jobs;
select is(
  array(select pg_temp.verkeerde_grants()),
  array['app.auth_probe() (auth): app_jobs'],
  'controle: een auth-functie die app_jobs wel mag uitvoeren wordt gevangen (jobs/AC-13)'
);

select * from finish();
rollback;
