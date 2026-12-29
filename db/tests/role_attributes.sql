-- Role attributes and timeouts from db/init/01-roles.sql (R-DB-01, R-DB-02): who may log in, who inherits nothing, who
-- is no superuser or BYPASSRLS, how api_user reaches app_authenticated and which timeouts apply per role. Only what
-- db/init sets: so a change there must change this test too. All in one rolled-back transaction; only catalog reads.
begin;
set search_path = tap, public;
select plan(15);

-- The setting `p_name` of `p_role` as ALTER ROLE ... SET stores it (without a database), or null.
create function pg_temp.role_setting(p_role text, p_name text) returns text language sql stable as $$
  select substr(c.s, length(p_name) + 2)
  from pg_catalog.pg_db_role_setting d
  join pg_catalog.pg_roles r on r.oid = d.setrole
  cross join lateral unnest(d.setconfig) as c (s)
  where d.setdatabase = 0 and r.rolname = p_role and left(c.s, length(p_name) + 1) = p_name || '='
$$;

-- ===== The roles and their attributes (R-DB-01) =====
select is(
  (select count(*)::integer from pg_catalog.pg_roles
    where rolname in ('app_migrator', 'app_authenticated', 'api_user', 'auth_service', 'app_definer', 'app_jobs')),
  6,
  'role attributes: the six roles from db/init exist'
);
select results_eq(
  $$select rolname::text collate "default", rolcanlogin from pg_catalog.pg_roles
    where rolname in ('app_migrator', 'app_authenticated', 'api_user', 'auth_service', 'app_definer', 'app_jobs')
    order by rolname::text collate "C"$$,
  $$values ('api_user', true), ('app_authenticated', false), ('app_definer', false), ('app_jobs', true), ('app_migrator', true), ('auth_service', true)$$,
  'role attributes: only app_migrator, api_user, auth_service and app_jobs may log in; app_authenticated and app_definer are NOLOGIN'
);
select results_eq(
  $$select rolname::text collate "default", rolinherit from pg_catalog.pg_roles
    where rolname in ('app_authenticated', 'api_user', 'app_jobs') order by rolname::text collate "C"$$,
  $$values ('api_user', false), ('app_authenticated', false), ('app_jobs', false)$$,
  'role attributes: api_user, app_authenticated and app_jobs are NOINHERIT'
);
select is(
  (select count(*)::integer from pg_catalog.pg_roles
    where rolname in ('app_migrator', 'app_authenticated', 'api_user', 'auth_service', 'app_definer', 'app_jobs') and (rolsuper or rolbypassrls)),
  0,
  'role attributes: none of the six roles is superuser or has BYPASSRLS (FORCE RLS applies to all)'
);
select results_eq(
  $$select rolsuper, rolbypassrls from pg_catalog.pg_roles where rolname = 'app_migrator'$$,
  $$values (false, false)$$,
  'role attributes: app_migrator is no superuser and has no BYPASSRLS'
);

-- ===== Memberships (R-DB-01) =====
select results_eq(
  $$select m.inherit_option, m.set_option
    from pg_catalog.pg_auth_members m
    join pg_catalog.pg_roles g on g.oid = m.roleid
    join pg_catalog.pg_roles u on u.oid = m.member
    where g.rolname = 'app_authenticated' and u.rolname = 'api_user'$$,
  $$values (false, true)$$,
  'role attributes: api_user is a member of app_authenticated without inherit, only with SET (SET LOCAL ROLE in withUser)'
);
select is(
  (select count(*)::integer
    from pg_catalog.pg_auth_members m
    join pg_catalog.pg_roles u on u.oid = m.member
    where u.rolname = 'api_user'),
  1,
  'role attributes: api_user is a member of no role other than app_authenticated'
);
select is(
  (select count(*)::integer
    from pg_catalog.pg_auth_members m
    join pg_catalog.pg_roles g on g.oid = m.roleid
    join pg_catalog.pg_roles u on u.oid = m.member
    where g.rolname = 'app_definer' and u.rolname = 'app_migrator'),
  1,
  'role attributes: app_migrator is a member of app_definer (migrations create functions that belong to app_definer)'
);

-- ===== Timeouts per role (R-DB-02) =====
select is(pg_temp.role_setting('api_user', 'statement_timeout'), '5s', 'role attributes: api_user has statement_timeout 5s');
select is(pg_temp.role_setting('api_user', 'idle_in_transaction_session_timeout'), '10s', 'role attributes: api_user has idle_in_transaction_session_timeout 10s');
select is(pg_temp.role_setting('auth_service', 'statement_timeout'), '5s', 'role attributes: auth_service has statement_timeout 5s');
select is(pg_temp.role_setting('auth_service', 'idle_in_transaction_session_timeout'), '10s', 'role attributes: auth_service has idle_in_transaction_session_timeout 10s');
select is(pg_temp.role_setting('app_migrator', 'lock_timeout'), '5s', 'role attributes: app_migrator has lock_timeout 5s');
select is(pg_temp.role_setting('auth_service', 'search_path'), 'better_auth', 'role attributes: auth_service has search_path better_auth');
select is(
  (select count(*)::integer from pg_catalog.pg_db_role_setting d
    join pg_catalog.pg_roles r on r.oid = d.setrole
    where r.rolname in ('app_migrator', 'app_authenticated', 'api_user', 'auth_service', 'app_definer', 'app_jobs') and d.setdatabase <> 0),
  0,
  'role attributes: no role setting per database that would override the role settings'
);

select * from finish();
rollback;
