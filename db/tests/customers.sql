-- public.customers (spec customers: customers/AC-8 and customers/AC-9): table, columns, grants, every policy by name,
-- isolation between two users, no privilege on id, owner_id and created_at, and the cascade from better_auth."user"
-- (also through app.delete_account). The CHECK limits are proven in test/datapad/customers-limits.int.test.ts.
-- All in one rolled-back transaction. The helpers switch role per call (like the test kit); pgTAP itself is never called
-- as app_authenticated. Everything touching the new objects is text in an assert, so a missing migration shows up as a
-- failing assert and not as an aborted script.
begin;
set search_path = tap, public;
select plan(51);

-- As app_authenticated with an actor as withUser sets it. Gives the row count of the statement, or 'ERROR <sqlstate>'.
create function pg_temp.rows_as(p_user text, p_sql text) returns text language plpgsql as $$
declare v_rows bigint; v_result text;
begin
  set local role app_authenticated;
  perform set_config('app.user_id', p_user, true);
  perform set_config('app.session_strength', 'password', true);
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
    v_result := v_rows::text;
  exception when others then
    v_result := 'ERROR ' || sqlstate;
  end;
  reset role;
  perform set_config('app.user_id', '', true);
  perform set_config('app.session_strength', '', true);
  return v_result;
end $$;

-- Same for a query with one value (as text).
create function pg_temp.scalar_as(p_user text, p_sql text) returns text language plpgsql as $$
declare v_result text;
begin
  set local role app_authenticated;
  perform set_config('app.user_id', p_user, true);
  perform set_config('app.session_strength', 'password', true);
  begin
    execute p_sql into v_result;
  exception when others then
    v_result := 'ERROR ' || sqlstate;
  end;
  reset role;
  perform set_config('app.user_id', '', true);
  perform set_config('app.session_strength', '', true);
  return v_result;
end $$;

-- Runs app.delete_account as app_authenticated with the set actor and session strength: 'ok' or 'sqlstate|message'.
create function pg_temp.delete_as(p_user text, p_strength text, p_target text) returns text language plpgsql as $$
declare v_result text;
begin
  perform set_config('app.user_id', p_user, true);
  perform set_config('app.session_strength', p_strength, true);
  set local role app_authenticated;
  begin
    perform app.delete_account(p_target);
    v_result := 'ok';
  exception when others then
    v_result := sqlstate || '|' || sqlerrm;
  end;
  reset role;
  perform set_config('app.user_id', '', true);
  perform set_config('app.session_strength', '', true);
  return v_result;
end $$;

-- Test users (better_auth has no RLS; app_migrator is owner). cu-admin has a credential account and the role admin, so
-- it counts as admin for app.delete_account.
insert into better_auth."user" (id, name, email, "emailVerified") values
  ('cu-a', 'User A', 'customers-a@test.local', true),
  ('cu-b', 'User B', 'customers-b@test.local', true),
  ('cu-c', 'User C', 'customers-c@test.local', true),
  ('cu-d', 'User D', 'customers-d@test.local', true),
  ('cu-e', 'User E', 'customers-e@test.local', true),
  ('cu-admin', 'Admin Customers', 'customers-admin@test.local', true);
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values
  ('cuacc-admin', 'cu-admin', 'credential', 'cu-admin', 'HASH-A', now(), now());
do $$ begin
  perform app.assign_role('cu-admin', 'admin');
  perform app.assign_role('cu-d', 'user');
end $$;

-- ===== customers/AC-8: the table: existence, RLS, columns, key, index =====
select ok(to_regclass('public.customers') is not null, 'customers/AC-8: public.customers: the table exists');
select results_eq(
  $$select c.relrowsecurity, c.relforcerowsecurity, c.relowner::regrole::text
    from pg_catalog.pg_class c where c.oid = to_regclass('public.customers')$$,
  $$values (true, true, 'app_migrator')$$,
  'customers/AC-8: public.customers: RLS on and forced, owner app_migrator'
);
select results_eq(
  $$select a.attname::text collate "default", pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.customers') and a.attnum > 0 and not a.attisdropped order by 1$$,
  $$values ('created_at', 'timestamp with time zone', true), ('email', 'text', false), ('id', 'uuid', true),
           ('name', 'text', true), ('note', 'text', false), ('owner_id', 'text', true)$$,
  'customers/AC-8: public.customers: exactly these columns, types and nullability (email and note optional)'
);
select results_eq(
  $$select k.confrelid::regclass::text, k.confdeltype::text
    from pg_catalog.pg_constraint k where k.conrelid = to_regclass('public.customers') and k.contype = 'f'$$,
  $$values ('better_auth."user"', 'c')$$,
  'customers/AC-8: public.customers: owner_id references better_auth."user" with on delete cascade'
);
select is(
  (select count(*)::integer from pg_catalog.pg_indexes
   where schemaname = 'public' and tablename = 'customers' and indexdef ~ '\(owner_id, created_at DESC, id DESC\)'),
  1,
  'customers/AC-8: public.customers: index on (owner_id, created_at desc, id desc) for the owner and the cursor'
);

-- ===== customers/AC-8: grants: never id, owner_id or created_at =====
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.customers') and a.attnum > 0 and not a.attisdropped
      and pg_catalog.has_column_privilege('app_authenticated', a.attrelid, a.attnum, 'INSERT') order by 1$$,
  $$values ('email'), ('name'), ('note')$$,
  'customers/AC-8: public.customers: app_authenticated may insert only name, email and note'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.customers') and a.attnum > 0 and not a.attisdropped
      and pg_catalog.has_column_privilege('app_authenticated', a.attrelid, a.attnum, 'UPDATE') order by 1$$,
  $$values ('email'), ('name'), ('note')$$,
  'customers/AC-8: public.customers: app_authenticated may change only name, email and note'
);
select is(
  (select pg_catalog.has_table_privilege('app_authenticated', 'public.customers', 'SELECT')
      and pg_catalog.has_table_privilege('app_authenticated', 'public.customers', 'DELETE')
      and not pg_catalog.has_table_privilege('app_authenticated', 'public.customers', 'INSERT')
      and not pg_catalog.has_table_privilege('app_authenticated', 'public.customers', 'UPDATE')
      and not pg_catalog.has_table_privilege('app_authenticated', 'public.customers', 'TRUNCATE')
      and not pg_catalog.has_table_privilege('app_authenticated', 'public.customers', 'REFERENCES')
      and not pg_catalog.has_table_privilege('app_authenticated', 'public.customers', 'TRIGGER')),
  true,
  'customers/AC-8: public.customers: app_authenticated has table privilege select and delete, insert and update only per column, never truncate, references or trigger'
);
select is(
  (select count(*)::integer
   from (values ('api_user'), ('auth_service'), ('app_jobs'), ('app_definer')) r (rolname)
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
   where pg_catalog.has_table_privilege(r.rolname, 'public.customers', p.recht)
      or (p.recht in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
          and pg_catalog.has_any_column_privilege(r.rolname, 'public.customers', p.recht))),
  0,
  'customers/AC-8: public.customers: api_user, auth_service, app_jobs and app_definer have no privilege at all (not per column either)'
);
select is(
  (select count(*)::integer
   from pg_catalog.pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
   where c.oid = to_regclass('public.customers') and a.grantee = 0),
  0,
  'customers/AC-8: public.customers: nothing is granted to PUBLIC'
);

-- ===== customers/AC-8: policies exist by name with the right shape =====
select policies_are(
  'public', 'customers',
  array['customers_select_own', 'customers_insert_own', 'customers_update_own', 'customers_delete_own'],
  'customers/AC-8: public.customers has exactly these four policies'
);
select results_eq(
  $$select p.policyname::text collate "default", p.cmd::text collate "default", p.roles::text collate "default"
    from pg_catalog.pg_policies p where p.schemaname = 'public' and p.tablename = 'customers' order by 1$$,
  $$values ('customers_delete_own', 'DELETE', '{app_authenticated}'), ('customers_insert_own', 'INSERT', '{app_authenticated}'),
           ('customers_select_own', 'SELECT', '{app_authenticated}'), ('customers_update_own', 'UPDATE', '{app_authenticated}')$$,
  'customers/AC-8: customers_select_own, customers_insert_own, customers_update_own and customers_delete_own: each for one command to app_authenticated'
);
select is(
  (select count(*)::integer from pg_catalog.pg_policies p
   where p.schemaname = 'public' and p.tablename = 'customers'
     and p.policyname in ('customers_select_own', 'customers_update_own', 'customers_delete_own')
     and p.qual ~ 'owner_id = \(\s*SELECT app\.current_user_id\(\)'),
  3,
  'customers_select_own: the using of select, update and delete is owner_id = (select app.current_user_id())'
);
select is(
  (select count(*)::integer from pg_catalog.pg_policies p
   where p.schemaname = 'public' and p.tablename = 'customers'
     and p.policyname in ('customers_insert_own', 'customers_update_own')
     and p.with_check ~ 'owner_id = \(\s*SELECT app\.current_user_id\(\)'),
  2,
  'customers_insert_own: the with check of insert and update is owner_id = (select app.current_user_id())'
);

-- ===== Setup: rows of A and B (as the user itself) =====
select is(pg_temp.rows_as('cu-a', $$insert into public.customers (name, email, note)
  values ('pgtap-a-one', 'one@example.test', 'first note')$$), '1',
  'customers_insert_own: a user creates an own customer with name, email and note (owner_id from app.current_user_id())');
select is(pg_temp.rows_as('cu-a', $$insert into public.customers (name, email, note)
  values ('pgtap-a-two', null, null)$$), '1',
  'customers_insert_own: email and note may be null');
select is(pg_temp.rows_as('cu-a', $$insert into public.customers (name, email, note)
  values ('pgtap-a-delete', null, null)$$), '1',
  'customers_insert_own: a third own customer, to delete');
select is(pg_temp.rows_as('cu-b', $$insert into public.customers (name, email, note)
  values ('pgtap-b-one', 'b@example.test', null)$$), '1',
  'customers_insert_own: user B creates an own customer too');

-- ===== customers/AC-8: isolation: B sees, changes and deletes 0 rows of A =====
select is(
  pg_temp.scalar_as('cu-a', $$select string_agg(name, ',' order by name) from public.customers$$),
  'pgtap-a-delete,pgtap-a-one,pgtap-a-two',
  'customers_select_own: a user sees only their own customers'
);
select is(pg_temp.scalar_as('cu-b', $$select string_agg(name, ',' order by name) from public.customers$$), 'pgtap-b-one',
  'customers_select_own: B sees nothing of A');
select is(pg_temp.rows_as('cu-b', $$select * from public.customers where name = 'pgtap-a-one'$$), '0',
  'customers_select_own: B does not find a customer of A by name either');
select is(pg_temp.scalar_as('', $$select count(*)::text from public.customers$$), '0',
  'customers_select_own: without an actor (outside withUser) no rows');
select is(pg_temp.rows_as('cu-b', $$update public.customers set name = 'taken-over', email = null, note = null
  where name like 'pgtap-a-%'$$), '0',
  'customers_update_own: B changes 0 rows of A');
select is(pg_temp.rows_as('cu-b', $$delete from public.customers where name like 'pgtap-a-%'$$), '0',
  'customers_delete_own: B deletes 0 rows of A');
select is(pg_temp.scalar_as('cu-a', $$select count(*)::text from public.customers$$), '3',
  'customers_select_own: the three customers of A are present after the attempts of B');
select is(
  pg_temp.scalar_as('cu-a', $$select email || '|' || note from public.customers where name = 'pgtap-a-one'$$),
  'one@example.test|first note',
  'customers_update_own: the customer of A was not changed by B'
);

-- ===== The owner's own update and delete =====
select is(pg_temp.rows_as('cu-a', $$update public.customers set name = 'pgtap-a-renamed', email = null, note = 'changed'
  where name = 'pgtap-a-one'$$), '1',
  'customers_update_own: a user changes name, email and note of their own customer');
select is(
  pg_temp.scalar_as('cu-a', $$select name || '|' || coalesce(email, 'null') || '|' || note from public.customers where name = 'pgtap-a-renamed'$$),
  'pgtap-a-renamed|null|changed',
  'customers_update_own: the new values are stored'
);
select is(pg_temp.rows_as('cu-a', $$delete from public.customers where name = 'pgtap-a-delete'$$), '1',
  'customers_delete_own: a user deletes their own customer');
select is(pg_temp.scalar_as('cu-a', $$select count(*)::text from public.customers where name = 'pgtap-a-delete'$$), '0',
  'customers_delete_own: the deleted customer is gone');

-- ===== customers/AC-8: no privilege on id, owner_id and created_at; owner_id of another =====
select is(pg_temp.rows_as('cu-a', $$insert into public.customers (owner_id, name) values ('cu-b', 'pgtap-vreemd')$$), 'ERROR 42501',
  'customers_insert_own: an insert with the owner_id of another fails with 42501');
select is(pg_temp.rows_as('cu-a', $$insert into public.customers (owner_id, name) values ('cu-a', 'pgtap-own-owner')$$), 'ERROR 42501',
  'customers_insert_own: the own owner_id cannot be chosen either (42501)');
select is(pg_temp.rows_as('cu-a', $$insert into public.customers (id, name) values (gen_random_uuid(), 'pgtap-id')$$), 'ERROR 42501',
  'customers_insert_own: a self-chosen id fails with 42501');
select is(pg_temp.rows_as('cu-a', $$insert into public.customers (created_at, name) values (now() - interval '10 years', 'pgtap-tijd')$$), 'ERROR 42501',
  'customers_insert_own: a self-chosen created_at fails with 42501');
select is(pg_temp.rows_as('cu-a', $$update public.customers set owner_id = 'cu-b' where name = 'pgtap-a-renamed'$$), 'ERROR 42501',
  'customers_update_own: changing the owner_id fails with 42501');
select is(pg_temp.rows_as('cu-a', $$update public.customers set id = gen_random_uuid() where name = 'pgtap-a-renamed'$$), 'ERROR 42501',
  'customers_update_own: changing the id fails with 42501');
select is(pg_temp.rows_as('cu-a', $$update public.customers set created_at = now() where name = 'pgtap-a-renamed'$$), 'ERROR 42501',
  'customers_update_own: changing created_at fails with 42501');
select is(
  (select count(*)::integer
   from unnest(array['id', 'owner_id', 'created_at']) c (kolom)
   cross join unnest(array['INSERT', 'UPDATE', 'REFERENCES']) p (recht)
   where pg_catalog.has_column_privilege('app_authenticated', 'public.customers', c.kolom, p.recht)),
  0,
  'customers_insert_own: app_authenticated has no INSERT, UPDATE or REFERENCES privilege on id, owner_id and created_at'
);
select is(
  pg_temp.scalar_as('cu-b', $$select string_agg(distinct owner_id, ',') from public.customers$$),
  'cu-b',
  'customers_insert_own: the owner_id of the row of B was set from app.current_user_id() (default), never by the client'
);

-- ===== customers/AC-9: the cascade from better_auth."user" =====
select is(pg_temp.rows_as('cu-c', $$insert into public.customers (name, email, note)
  select 'pgtap-c-' || g, null, null from generate_series(1, 2) g$$), '2',
  'customers_insert_own: user C creates two customers');
select is(pg_temp.rows_as('cu-d', $$insert into public.customers (name, email, note)
  select 'pgtap-d-' || g, 'd@example.test', 'note' from generate_series(1, 3) g$$), '3',
  'customers_insert_own: user D creates three customers');
select is(pg_temp.rows_as('cu-e', $$insert into public.customers (name, email, note)
  select 'pgtap-e-' || g, null, null from generate_series(1, 2) g$$), '2',
  'customers_insert_own: user E creates two customers');
select is(pg_temp.scalar_as('cu-c', $$select count(*)::text from public.customers$$), '2',
  'customers_select_own: setup: C sees the two customers before the account is deleted');

delete from better_auth."user" where id = 'cu-c';
select is(pg_temp.scalar_as('cu-c', $$select count(*)::text from public.customers$$), '0',
  'customers/AC-9: the customers of a deleted account go with it (on delete cascade)');
select is(pg_temp.scalar_as('cu-e', $$select count(*)::text from public.customers$$), '2',
  'customers/AC-9: the customers of another account remain after that cascade');
select is(pg_temp.scalar_as('cu-a', $$select count(*)::text from public.customers$$), '2',
  'customers/AC-9: the customers of A remain too');

select is(pg_temp.scalar_as('cu-d', $$select count(*)::text from public.customers$$), '3',
  'customers_select_own: setup: D sees the three customers before app.delete_account');
select is(pg_temp.delete_as('cu-admin', 'mfa', 'cu-d'), 'ok',
  'customers/AC-9: app.delete_account deletes the account of D');
select is(pg_temp.scalar_as('cu-d', $$select count(*)::text from public.customers$$), '0',
  'customers/AC-9: through app.delete_account the customers of D are gone');
select is(pg_temp.scalar_as('cu-e', $$select count(*)::text from public.customers$$), '2',
  'customers/AC-9: the customers of E remain after app.delete_account');
select is(pg_temp.scalar_as('cu-b', $$select count(*)::text from public.customers$$), '1',
  'customers/AC-9: the customer of B remains too');

select * from finish();
rollback;
