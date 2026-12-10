-- Role app_jobs (spec achtergrondtaken, deel B: jobs/AC-11, jobs/AC-12, jobs/AC-14; ADR 0050 point 5): role
-- attributes and timeouts, connect and usage on app, no table or column privilege at all in public, app and
-- better_auth, and the refusals as app_jobs. The invariant that catches a deliberate grant is in
-- db/tests/invarianten.sql (jobs/AC-12). Everything in one transaction that rolls back; everything that touches the
-- role or new objects is text in an assert or helper, so a missing role or migration fails an assert, not the script.
-- Requires SET ROLE app_jobs for app_migrator (db/init/02-test-tools.sql, as for app_authenticated); checked first.
begin;
set search_path = tap, public;
select plan(15);

-- Runs SQL as a role and returns '00000' (succeeded) or 'sqlstate|message'; the error rolls back only this statement.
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

-- The setting `p_name` of `p_role` as ALTER ROLE ... SET stores it (without a database), or null.
create function pg_temp.role_setting(p_role text, p_name text) returns text language sql stable as $$
  select substr(c.s, length(p_name) + 2)
  from pg_catalog.pg_db_role_setting d
  join pg_catalog.pg_roles r on r.oid = d.setrole
  cross join lateral unnest(d.setconfig) as c (s)
  where d.setdatabase = 0 and r.rolname = p_role and left(c.s, length(p_name) + 1) = p_name || '='
$$;

-- Every table, column or sequence privilege app_jobs has in public, app and better_auth, plus forbidden schema rights.
create function pg_temp.jobs_rechten() returns setof text language plpgsql stable as $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'app_jobs') then
    return next 'role app_jobs missing';
    return;
  end if;
  return query
  select v.regel from (
    select format('%s on %I.%I', p.recht, n.nspname, c.relname) as regel
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname in ('public', 'app', 'better_auth')
      and pg_catalog.has_table_privilege('app_jobs', c.oid, p.recht)
    union all
    select format('column privilege %s on %I.%I', p.recht, n.nspname, c.relname)
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) p (recht)
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname in ('public', 'app', 'better_auth')
      and pg_catalog.has_any_column_privilege('app_jobs', c.oid, p.recht)
    union all
    select format('usage on sequence %I.%I', n.nspname, c.relname)
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'S' and n.nspname in ('public', 'app', 'better_auth')
      -- CASE: otherwise the planner may call the function on a non-sequence before the filter on relkind.
      and case when c.relkind = 'S' then pg_catalog.has_sequence_privilege('app_jobs', c.oid, 'USAGE') else false end
  ) v order by v.regel collate "C";
end $$;

select ok(pg_catalog.pg_has_role('app_migrator', 'app_jobs', 'set'), 'test environment: app_migrator may SET ROLE app_jobs (db/init/02-test-tools.sql)');

-- jobs/AC-11: role attributes.
select is((select count(*)::integer from pg_catalog.pg_roles where rolname = 'app_jobs'), 1, 'app_jobs: the role exists (jobs/AC-11)');
select results_eq(
  $$select rolcanlogin, rolinherit, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls from pg_catalog.pg_roles where rolname = 'app_jobs'$$,
  $$values (true, false, false, false, false, false)$$,
  'app_jobs: login, noinherit, no superuser, createrole, createdb or bypassrls (jobs/AC-11)'
);
select is(
  (select count(*)::integer from pg_catalog.pg_auth_members m join pg_catalog.pg_roles u on u.oid = m.member where u.rolname = 'app_jobs'),
  0,
  'app_jobs: member of no role at all (jobs/AC-11)'
);
select is(pg_temp.role_setting('app_jobs', 'statement_timeout'), '5s', 'app_jobs: statement_timeout 5s (jobs/AC-11)');
select is(pg_temp.role_setting('app_jobs', 'idle_in_transaction_session_timeout'), '10s', 'app_jobs: idle_in_transaction_session_timeout 10s (jobs/AC-11)');

-- jobs/AC-12: connect and usage on app, nothing else.
select is(
  (select case when exists (select 1 from pg_catalog.pg_roles where rolname = 'app_jobs')
          then pg_catalog.has_database_privilege('app_jobs', pg_catalog.current_database(), 'connect') else false end),
  true,
  'app_jobs: connect on the database (jobs/AC-12)'
);
select is(
  (select case when exists (select 1 from pg_catalog.pg_roles where rolname = 'app_jobs')
          then pg_catalog.has_schema_privilege('app_jobs', 'app', 'usage') else false end),
  true,
  'app_jobs: usage on schema app (jobs/AC-12)'
);
select is(
  (select case when exists (select 1 from pg_catalog.pg_roles where rolname = 'app_jobs')
          then pg_catalog.has_schema_privilege('app_jobs', 'better_auth', 'usage') else true end),
  false,
  'app_jobs: no usage on schema better_auth (jobs/AC-12)'
);
select is(
  (select case when exists (select 1 from pg_catalog.pg_roles where rolname = 'app_jobs')
          then pg_catalog.has_schema_privilege('app_jobs', 'app', 'create') or pg_catalog.has_schema_privilege('app_jobs', 'public', 'create')
          else true end),
  false,
  'app_jobs: no create on app or public (jobs/AC-12)'
);
select is(array(select pg_temp.jobs_rechten()), '{}'::text[], 'app_jobs: no table or column privilege at all in public, app and better_auth (jobs/AC-12)');

-- jobs/AC-14: as app_jobs its client functions and tables are closed (42501).
select is(left(pg_temp.try_as('app_jobs', $$select app.current_user_id()$$), 5), '42501', 'app_jobs: select app.current_user_id() fails with 42501 (jobs/AC-14)');
select is(left(pg_temp.try_as('app_jobs', $$select app.assign_role('x', 'y')$$), 5), '42501', 'app_jobs: select app.assign_role(...) fails with 42501 (jobs/AC-14)');
select is(left(pg_temp.try_as('app_jobs', $$select * from app.audit_log$$), 5), '42501', 'app_jobs: select * from app.audit_log fails with 42501 (jobs/AC-14)');
select is(
  (select string_agg(left(pg_temp.try_as('app_jobs', t.stmt), 5), ',' order by t.nr)
   from (values (1, 'select * from app.retention'), (2, 'select * from public.user_roles'), (3, 'select * from better_auth.session')) t (nr, stmt)),
  '42501,42501,42501',
  'app_jobs: app.retention, public.user_roles and better_auth.session are closed too (42501, jobs/AC-14)'
);

select * from finish();
rollback;
