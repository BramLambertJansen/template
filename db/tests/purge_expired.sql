-- app.retention_targets and app.purge_expired (spec achtergrondtaken, deel D: jobs/AC-30, jobs/AC-31, jobs/AC-32,
-- jobs/AC-33; ADR 0050 points 1 and 2): tables app_jobs cleans up, period, batch size, refusals (22023), who may run
-- them.
-- Everything in one transaction that rolls back. Everything that touches the new objects is text in an assert, so a
-- missing migration gives a failing assert and not an aborted script. The owner (app_migrator, member of app_definer)
-- inserts rows with their own timestamp; pgTAP never runs as app_jobs or app_authenticated. Requires that app_migrator
-- may SET ROLE app_jobs (db/init/02-test-tools.sql). api_user and auth_service cannot be switched to; for them
-- has_function_privilege tests the same boundary (execute is missing, so 42501).
begin;
set search_path = tap, public;
select plan(37);

create function pg_temp.try_as(p_role text, p_sql text) returns text language plpgsql as $$
declare v_result text;
begin
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
    v_result := '00000';
  exception when others then
    v_result := sqlstate || '|' || sqlerrm;
  end;
  reset role;
  return v_result;
end $$;

create function pg_temp.query_as(p_role text, p_sql text) returns text language plpgsql as $$
declare v_result text;
begin
  execute format('set local role %I', p_role);
  begin
    execute p_sql into v_result;
  exception when others then
    v_result := 'ERROR ' || sqlstate;
  end;
  reset role;
  return v_result;
end $$;

-- The tables with a period: the kit list below, plus the own tables of an app in db/tests/app/purge.psql (spec
-- kit-and-app-parts). A row for a kit table, or for a name that format('%I.%I') gives for no table in public or app, is
-- refused and not added.
\ir kit/tables.psql
create temp table app_purge (tabel text not null);
\ir app/purge.psql
create temp view app_purge_refused as
  select a.tabel from app_purge a
  where a.tabel in (select table_name from kit_tables)
     or a.tabel not in (
       select format('%I.%I', n.nspname, c.relname)
       from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname in ('public', 'app') and c.relkind in ('r', 'p')
     );
create temp table purge_targets (tabel text);
insert into purge_targets values
  ('app.audit_log'), ('app.mail_outbox'), ('app.one_time_use'), ('app.rate_limits'), ('public.files');
select is(
  array(select tabel from app_purge_refused order by 1),
  '{}'::text[],
  'db/tests/app/purge.psql names only own tables, written as format(''%I.%I'') gives them'
);
insert into purge_targets select tabel from app_purge where tabel not in (select tabel from app_purge_refused);

select ok(pg_catalog.pg_has_role('app_migrator', 'app_jobs', 'set'), 'test environment: app_migrator may SET ROLE app_jobs (db/init/02-test-tools.sql)');

-- A table without a row in app.retention, for the refusal.
create table app.purge_probe (id integer, t timestamptz);

-- ===== jobs/AC-30: app.retention_targets =====
select is(
  pg_temp.query_as('app_jobs', $q$select string_agg(t::text, ',') from app.retention_targets() t$q$),
  (select string_agg(tabel, ',' order by tabel) from purge_targets),
  'app.retention_targets: as app_jobs exactly the tables with purger app and a period, sorted by name (jobs/AC-30, outbox/AC-14)'
);
select is(
  (select count(*)::integer from app.retention r
   where r.purger = 'app' and r.keep is not null and r.table_name <> all (array(select tabel::regclass from purge_targets))),
  0,
  'app.retention_targets: no other table with purger app and a period in the catalogue (jobs/AC-30)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $q$select * from app.retention_targets()$q$), 5),
  '42501',
  'app.retention_targets: as app_authenticated fails with 42501 (jobs/AC-30)'
);
select results_eq(
  $$select r.rolname, coalesce(pg_catalog.has_function_privilege(r.rolname, to_regprocedure('app.retention_targets()'), 'execute'), false)
    from (values ('app_authenticated'), ('api_user'), ('auth_service'), ('public'), ('app_jobs')) r (rolname)
    order by r.rolname collate "C"$$,
  $$values ('api_user', false), ('app_authenticated', false), ('app_jobs', true), ('auth_service', false), ('public', false)$$,
  'app.retention_targets: execute only for app_jobs, not for api_user, auth_service, app_authenticated and PUBLIC (jobs/AC-30)'
);
select results_eq(
  $$select p.proowner::regrole::text collate "default", p.prosecdef, p.proconfig @> array['search_path=""'], p.provolatile::text collate "default",
           p.prorettype::regtype::text collate "default", p.proretset,
           (select count(*)::integer from pg_catalog.pg_proc o join pg_catalog.pg_namespace n on n.oid = o.pronamespace
            where n.nspname = 'app' and o.proname = 'retention_targets')
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.retention_targets()')$$,
  $$values ('app_definer', true, true, 's', 'regclass', true, 1)$$,
  'app.retention_targets: security definer of app_definer, search_path empty, stable, setof regclass, no overload (jobs/AC-30)'
);

-- ===== jobs/AC-33: app.purge_expired is not executable for the API roles =====
select results_eq(
  $$select r.rolname, coalesce(pg_catalog.has_function_privilege(r.rolname, to_regprocedure('app.purge_expired(regclass, integer)'), 'execute'), false)
    from (values ('app_authenticated'), ('api_user'), ('auth_service'), ('public'), ('app_jobs')) r (rolname)
    order by r.rolname collate "C"$$,
  $$values ('api_user', false), ('app_authenticated', false), ('app_jobs', true), ('auth_service', false), ('public', false)$$,
  'app.purge_expired: execute only for app_jobs, not for api_user, auth_service, app_authenticated and PUBLIC (jobs/AC-33)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $q$select app.purge_expired('app.audit_log', 10)$q$), 5),
  '42501',
  'app.purge_expired: as app_authenticated fails with 42501 (jobs/AC-33)'
);
select results_eq(
  $$select p.proowner::regrole::text collate "default", p.prosecdef, p.proconfig @> array['search_path=""'], p.provolatile::text collate "default",
           p.prorettype::regtype::text collate "default",
           (select count(*)::integer from pg_catalog.pg_proc o join pg_catalog.pg_namespace n on n.oid = o.pronamespace
            where n.nspname = 'app' and o.proname = 'purge_expired')
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.purge_expired(regclass, integer)')$$,
  $$values ('app_definer', true, true, 'v', 'integer', 1)$$,
  'app.purge_expired: security definer of app_definer, search_path empty, volatile, gives integer, no overload (jobs/AC-33)'
);

-- ===== jobs/AC-31: period and batch size on app.audit_log =====
select lives_ok(
  $$insert into app.audit_log (at, action, request_id) values
      (pg_catalog.now() - interval '2 years', 'pe.old', 'pe-old-1'),
      (pg_catalog.now() - interval '2 years', 'pe.old', 'pe-old-2'),
      (pg_catalog.now() - interval '2 years', 'pe.old', 'pe-old-3'),
      (pg_catalog.now() - interval '2 years', 'pe.old', 'pe-old-4'),
      (pg_catalog.now() - interval '2 years', 'pe.old', 'pe-old-5'),
      (pg_catalog.now() - interval '364 days', 'pe.nearly', 'pe-364-1'),
      (pg_catalog.now() - interval '364 days', 'pe.nearly', 'pe-364-2'),
      (pg_catalog.now(), 'pe.new', 'pe-new')$$,
  'setup: five rows of 2 years, two of 364 days and one of today'
);
select is(
  pg_temp.query_as('app_jobs', $q$select app.purge_expired('app.audit_log', 3)::text$q$),
  '3',
  'app.purge_expired: with p_batch 3 it deletes at most 3 expired rows and gives 3 (jobs/AC-31)'
);
select is(
  (select count(*)::integer from app.audit_log where request_id like 'pe-old-%'),
  2,
  'app.purge_expired: after a batch of 3, 2 of the 5 expired rows are left (jobs/AC-31)'
);
select is(
  pg_temp.query_as('app_jobs', $q$select app.purge_expired('app.audit_log', 1000)::text$q$),
  '2',
  'app.purge_expired: the next call deletes the remaining 2 and gives 2 (jobs/AC-31)'
);
select is(
  (select string_agg(request_id, ',' order by request_id) from app.audit_log where request_id like 'pe-%'),
  'pe-364-1,pe-364-2,pe-new',
  'app.purge_expired: rows of 364 days and of today stay (jobs/AC-31)'
);

-- Second table: app.rate_limits (period 60 seconds).
select lives_ok(
  $$insert into app.rate_limits (key, window_start, hits) values
      ('pe:old', pg_catalog.now() - interval '61 seconds', 1), ('pe:fresh', pg_catalog.now() - interval '30 seconds', 1)$$,
  'setup: a rate-limit row 61 and one 30 seconds old'
);
select is(
  pg_temp.query_as('app_jobs', $q$select app.purge_expired('app.rate_limits', 1000)::text$q$),
  '1',
  'app.purge_expired: app.rate_limits deletes the row of 61 seconds and gives 1 (jobs/AC-31)'
);
select is(
  (select string_agg(key, ',' order by key) from app.rate_limits where key like 'pe:%'),
  'pe:fresh',
  'app.purge_expired: the row of 30 seconds stays (jobs/AC-31)'
);

-- ===== jobs/AC-32: refusals =====
select is(
  left(pg_temp.try_as('app_jobs', $q$select app.purge_expired('app.purge_probe', 10)$q$), 5),
  '22023',
  'app.purge_expired: a table without a row in app.retention gives 22023 (jobs/AC-32)'
);
select is(
  left(pg_temp.try_as('app_jobs', format($q$select app.purge_expired(%s::oid::regclass, 10)$q$, 'better_auth.session'::regclass::oid)), 5),
  '22023',
  'app.purge_expired: better_auth.session (purger auth) gives 22023 (jobs/AC-32)'
);
select is(
  left(pg_temp.try_as('app_jobs', $q$select app.purge_expired('app.audit_log', 0)$q$), 5),
  '22023',
  'app.purge_expired: p_batch 0 gives 22023 (jobs/AC-32)'
);
select is(
  left(pg_temp.try_as('app_jobs', $q$select app.purge_expired('app.audit_log', 1001)$q$), 5),
  '22023',
  'app.purge_expired: p_batch 1001 gives 22023 (jobs/AC-32)'
);
select is(
  left(pg_temp.try_as('app_jobs', $q$select app.purge_expired('app.audit_log', -1)$q$), 5),
  '22023',
  'app.purge_expired: a negative p_batch gives 22023 (jobs/AC-32)'
);
select is(
  pg_temp.try_as('app_jobs', $q$select app.purge_expired('app.audit_log', 1000)$q$),
  '00000',
  'app.purge_expired: p_batch 1000 (the bound) is allowed (jobs/AC-32)'
);
-- The order: an unknown table goes before an invalid batch, an auth table too.
select is(
  left(pg_temp.try_as('app_jobs', $q$select app.purge_expired('app.purge_probe', 0)$q$), 5),
  '22023',
  'app.purge_expired: a table without a row with an invalid batch gives 22023 too (jobs/AC-32)'
);

-- public.user_roles has keep null: 0 and nothing disappears.
select lives_ok($$insert into better_auth."user" (id, name, email, "emailVerified") values ('pe-user', 'Pe', 'pe-user@example.test', true)$$, 'setup: an account for the role');
select lives_ok($$insert into public.user_roles (user_id, role) values ('pe-user', 'user')$$, 'setup: a row in public.user_roles (keep null)');
select is(
  pg_temp.query_as('app_jobs', format($q$select app.purge_expired(%s::oid::regclass, 1000)::text$q$, 'public.user_roles'::regclass::oid)),
  '0',
  'app.purge_expired: for public.user_roles (keep null) the result is 0 (jobs/AC-32)'
);
select is(
  (select count(*)::integer from public.user_roles where user_id = 'pe-user'),
  1,
  'app.purge_expired: public.user_roles loses no row (jobs/AC-32)'
);

-- A partitioned table (relkind p) is refused, also with a row in app.retention (ctid is not unique there).
create table app.purge_part (id integer, t timestamptz) partition by range (t);
select lives_ok($$alter table app.retention no force row level security$$, 'setup: FORCE RLS on app.retention off, only in this transaction');
select lives_ok($$insert into app.retention values ('app.purge_part', 't', interval '1 year', 'app', 'probe')$$, 'setup: a row for the partitioned table');
select is(
  left(pg_temp.try_as('app_jobs', format($q$select app.purge_expired(%s::oid::regclass, 10)$q$, 'app.purge_part'::regclass::oid)), 5),
  '22023',
  'app.purge_expired: a partitioned table (relkind p) gives 22023 (jobs/AC-32)'
);

-- The limit in the function is app.retention_cutoff (the table's policy is the second limit).
select is(
  (select count(*)::integer from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.purge_expired(regclass, integer)') and p.prosrc ~ 'retention_cutoff'),
  1,
  'app.purge_expired: the bound is app.retention_cutoff, not an own calculation (jobs/AC-31)'
);

-- ===== outbox/AC-3: app.mail_outbox is cleaned up after 30 days (spec mail-outbox, deel A) =====
select lives_ok($$insert into better_auth."user" (id, name, email, "emailVerified") values ('pe-mail', 'Pe Mail', 'pe-mail@example.test', true)$$, 'setup: an account for the outbox rows');
select lives_ok(
  $$insert into app.mail_outbox (kind, user_id, created_at) values
      ('core.invitation', 'pe-mail', pg_catalog.now() - interval '31 days'),
      ('core.password_reset', 'pe-mail', pg_catalog.now() - interval '29 days')$$,
  'setup: an outbox row 31 and one 29 days old'
);
select is(
  pg_temp.query_as('app_jobs', $q$select app.purge_expired('app.mail_outbox', 1000)::text$q$),
  '1',
  'app.purge_expired: app.mail_outbox deletes the row of 31 days and gives 1 (outbox/AC-3, outbox/AC-14)'
);
select is(
  (select string_agg(kind, ',' order by kind) from app.mail_outbox where user_id = 'pe-mail'),
  'core.password_reset',
  'app.purge_expired: the outbox row of 29 days stays (outbox/AC-3)'
);

select * from finish();
rollback;
