-- Phase 0, data path (ADR 0042): FORCE RLS also applies to the owner app_migrator (no superuser), app_definer sees
-- rows only through its own policy, and api_user has no privilege at all without withUser(). Everything in one
-- transaction that rolls back: the probe table exists only during the test.
begin;
set search_path = tap, public;
select plan(10);

select is(
  (select rolsuper or rolbypassrls from pg_catalog.pg_roles where rolname = current_user),
  false,
  'app_migrator is no superuser and has no BYPASSRLS'
);

create table app.datapad_probe (id integer primary key, owner text not null);
alter table app.datapad_probe enable row level security;
alter table app.datapad_probe force row level security;
grant select on app.datapad_probe to app_authenticated, app_definer;

select throws_ok(
  $$insert into app.datapad_probe values (1, 'a')$$,
  '42501', null,
  'FORCE RLS: the owner cannot insert without a policy'
);

create policy datapad_probe_migrator_insert on app.datapad_probe for insert to app_migrator with check (true);
select lives_ok(
  $$insert into app.datapad_probe values (1, 'a'), (2, 'b')$$,
  'with an insert policy the owner can insert'
);
select is((select count(*)::integer from app.datapad_probe), 0, 'FORCE RLS: the owner sees no rows without a select policy');

-- The pattern for data migrations (framework §6): a security definer function of app_definer.
create function app.datapad_probe_count() returns integer
  language sql stable security definer set search_path = ''
  as $$ select count(*)::integer from app.datapad_probe $$;
alter function app.datapad_probe_count() owner to app_definer;

select is(app.datapad_probe_count(), 0, 'app_definer sees no rows without its own policy');
create policy datapad_probe_definer_select on app.datapad_probe for select to app_definer using (owner = 'a');
select is(app.datapad_probe_count(), 1, 'app_definer sees only the rows of its own policy');

select is(has_schema_privilege('api_user', 'app', 'usage'), false, 'api_user (NOINHERIT) has no access to schema app without withUser()');
select is(has_table_privilege('api_user', 'app.datapad_probe', 'select'), false, 'api_user cannot read the table');
select is(has_table_privilege('app_authenticated', 'app.datapad_probe', 'select'), true, 'app_authenticated can (after SET LOCAL ROLE in withUser)');
select is(
  (select count(*)::integer from information_schema.role_table_grants where grantee in ('api_user', 'PUBLIC') and table_schema in ('app', 'public')),
  0,
  'api_user and PUBLIC have no table grant at all'
);

select * from finish();
rollback;
