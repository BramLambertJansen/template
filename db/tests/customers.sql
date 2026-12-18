-- public.customers (spec customers, customers/AC-10): table, columns and grants, RLS enabled and forced, every policy by
-- name, isolation between two users, no privilege on id, owner_id and created_at, and the CHECK limits (200, 254, 2000;
-- test/datapad/customers-limits.int.test.ts proves the equality with src/shared/limits.ts, here the limits are literal).
-- All in one rolled-back transaction. The helpers switch role per call (as db/tests/files.sql); everything touching the
-- new objects is text in an assert, so a missing migration shows up as a failing assert.
begin;
set search_path = tap, public;
select plan(54);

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

-- An insert of one customer with its own column values, for the CHECK probes.
create function pg_temp.insert_sql(p_columns text, p_values text) returns text language sql as $$
  select format('insert into public.customers (%s) values (%s)', p_columns, p_values)
$$;

insert into better_auth."user" (id, name, email, "emailVerified") values
  ('c-a', 'User A', 'customers-a@test.local', true),
  ('c-b', 'User B', 'customers-b@test.local', true);

-- ===== The table: existence, RLS, columns, key, index =====
select ok(to_regclass('public.customers') is not null, 'public.customers: the table exists');
select results_eq(
  $$select c.relrowsecurity, c.relforcerowsecurity, c.relowner::regrole::text
    from pg_catalog.pg_class c where c.oid = to_regclass('public.customers')$$,
  $$values (true, true, 'app_migrator')$$,
  'public.customers: RLS enabled and forced, owner app_migrator'
);
select results_eq(
  $$select a.attname::text collate "default", pg_catalog.format_type(a.atttypid, a.atttypmod)
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.customers') and a.attnum > 0 and not a.attisdropped order by 1$$,
  $$values ('created_at', 'timestamp with time zone'), ('email', 'text'), ('id', 'uuid'), ('name', 'text'),
           ('note', 'text'), ('owner_id', 'text'), ('updated_at', 'timestamp with time zone')$$,
  'public.customers: exactly these columns and types'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.customers') and a.attnum > 0 and not a.attisdropped and a.attnotnull order by 1$$,
  $$values ('created_at'), ('id'), ('name'), ('owner_id'), ('updated_at')$$,
  'public.customers: mandatory are id, owner_id, name, created_at and updated_at; email and note are optional'
);
select results_eq(
  $$select k.confrelid::regclass::text, k.confdeltype::text
    from pg_catalog.pg_constraint k where k.conrelid = to_regclass('public.customers') and k.contype = 'f'$$,
  $$values ('better_auth."user"', 'c')$$,
  'public.customers: owner_id references better_auth."user" with on delete cascade'
);
select is(
  (select count(*)::integer from pg_catalog.pg_indexes
   where schemaname = 'public' and tablename = 'customers' and indexdef ~ '\(owner_id, created_at DESC, id DESC\)'),
  1,
  'public.customers: index on (owner_id, created_at desc, id desc) for the owner and the cursor'
);

-- ===== Grants: never id, owner_id or created_at =====
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.customers') and a.attnum > 0 and not a.attisdropped
      and pg_catalog.has_column_privilege('app_authenticated', a.attrelid, a.attnum, 'INSERT') order by 1$$,
  $$values ('email'), ('name'), ('note')$$,
  'public.customers: app_authenticated may insert only name, email and note'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.customers') and a.attnum > 0 and not a.attisdropped
      and pg_catalog.has_column_privilege('app_authenticated', a.attrelid, a.attnum, 'UPDATE') order by 1$$,
  $$values ('email'), ('name'), ('note'), ('updated_at')$$,
  'public.customers: app_authenticated may change only name, email, note and updated_at'
);
select is(
  (select pg_catalog.has_table_privilege('app_authenticated', 'public.customers', 'SELECT')
      and pg_catalog.has_table_privilege('app_authenticated', 'public.customers', 'DELETE')
      and not pg_catalog.has_table_privilege('app_authenticated', 'public.customers', 'INSERT')
      and not pg_catalog.has_table_privilege('app_authenticated', 'public.customers', 'UPDATE')),
  true,
  'public.customers: app_authenticated has table privilege select and delete, insert and update only per column'
);
select is(
  (select count(*)::integer
   from (values ('api_user'), ('auth_service'), ('app_jobs'), ('app_definer')) r (rolname)
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
   where pg_catalog.has_table_privilege(r.rolname, 'public.customers', p.recht)),
  0,
  'public.customers: api_user, auth_service, app_jobs and app_definer have no table privilege'
);

-- ===== Policies: exist by name with the right shape =====
select policies_are(
  'public', 'customers',
  array['customers_select_own', 'customers_insert_own', 'customers_update_own', 'customers_delete_own'],
  'public.customers has exactly these four policies (none for app_definer)'
);
select results_eq(
  $$select p.policyname::text collate "default", p.cmd::text collate "default", p.roles::text collate "default"
    from pg_catalog.pg_policies p where p.schemaname = 'public' and p.tablename = 'customers' order by 1$$,
  $$values ('customers_delete_own', 'DELETE', '{app_authenticated}'), ('customers_insert_own', 'INSERT', '{app_authenticated}'),
           ('customers_select_own', 'SELECT', '{app_authenticated}'), ('customers_update_own', 'UPDATE', '{app_authenticated}')$$,
  'customers_select_own, customers_insert_own, customers_update_own and customers_delete_own: each for one command to app_authenticated'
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
select is(pg_temp.rows_as('c-a', $$insert into public.customers (name, email, note) values ('pgtap-a-one', 'one@example.com', 'a note')$$), '1',
  'customers_insert_own: a user creates an own customer (owner_id from app.current_user_id())');
select is(pg_temp.rows_as('c-a', $$insert into public.customers (name) values ('pgtap-a-two')$$), '1',
  'customers_insert_own: a customer with only a name (email and note null)');
select is(pg_temp.rows_as('c-a', $$insert into public.customers (name) values ('pgtap-a-delete')$$), '1',
  'customers_insert_own: an own customer to delete');
select is(pg_temp.rows_as('c-b', $$insert into public.customers (name) values ('pgtap-b-one')$$), '1',
  'customers_insert_own: user B creates an own customer too');

-- ===== Isolation: B sees, updates and deletes 0 rows of A =====
select is(pg_temp.scalar_as('c-a', $$select string_agg(name, ',' order by name) from public.customers$$),
  'pgtap-a-delete,pgtap-a-one,pgtap-a-two',
  'customers_select_own: a user sees only their own rows');
select is(pg_temp.scalar_as('c-b', $$select string_agg(name, ',' order by name) from public.customers$$), 'pgtap-b-one',
  'customers_select_own: B sees nothing of A');
select is(pg_temp.rows_as('c-b', $$select * from public.customers where name = 'pgtap-a-one'$$), '0',
  'customers_select_own: B does not find a row of A by name either');
select is(pg_temp.scalar_as('', $$select count(*)::text from public.customers$$), '0',
  'customers_select_own: without an actor (outside withUser) no rows');
select is(pg_temp.rows_as('c-a', $$update public.customers set name = 'pgtap-a-edited', updated_at = now() where name = 'pgtap-a-two'$$), '1',
  'customers_update_own: a user changes their own row (name and updated_at)');
select is(pg_temp.rows_as('c-b', $$update public.customers set name = 'pgtap-hijacked' where name like 'pgtap-a-%'$$), '0',
  'customers_update_own: B changes 0 rows of A');
select is(pg_temp.scalar_as('c-a', $$select count(*)::text from public.customers where name = 'pgtap-hijacked'$$), '0',
  'customers_update_own: the rows of A were not renamed by B');
select is(pg_temp.rows_as('c-b', $$delete from public.customers where name like 'pgtap-a-%'$$), '0',
  'customers_delete_own: B deletes 0 rows of A');
select is(pg_temp.scalar_as('c-a', $$select count(*)::text from public.customers$$), '3',
  'customers_select_own: the three rows of A are present after the attempts of B');
select is(pg_temp.rows_as('c-a', $$delete from public.customers where name = 'pgtap-a-delete'$$), '1',
  'customers_delete_own: a user deletes their own row');
select is(pg_temp.scalar_as('c-a', $$select count(*)::text from public.customers$$), '2',
  'customers_delete_own: the deleted row is gone');

-- ===== No privilege on id, owner_id and created_at; owner_id of another =====
select is(pg_temp.rows_as('c-a', $$insert into public.customers (owner_id, name) values ('c-b', 'pgtap-foreign')$$), 'ERROR 42501',
  'customers_insert_own: an insert with the owner_id of another fails with 42501');
select is(pg_temp.rows_as('c-a', $$insert into public.customers (owner_id, name) values ('c-a', 'pgtap-own-owner')$$), 'ERROR 42501',
  'customers_insert_own: the own owner_id cannot be chosen either (42501)');
select is(pg_temp.rows_as('c-a', $$insert into public.customers (id, name) values (gen_random_uuid(), 'pgtap-id')$$), 'ERROR 42501',
  'customers_insert_own: a self-chosen id fails with 42501');
select is(pg_temp.rows_as('c-a', $$insert into public.customers (created_at, name) values (now() - interval '10 years', 'pgtap-time')$$), 'ERROR 42501',
  'customers_insert_own: a self-chosen created_at fails with 42501');
select is(pg_temp.rows_as('c-a', $$update public.customers set owner_id = 'c-b' where name = 'pgtap-a-one'$$), 'ERROR 42501',
  'customers_update_own: changing the owner_id fails with 42501');
select is(pg_temp.rows_as('c-a', $$update public.customers set id = gen_random_uuid() where name = 'pgtap-a-one'$$), 'ERROR 42501',
  'customers_update_own: changing the id fails with 42501');
select is(pg_temp.rows_as('c-a', $$update public.customers set created_at = now() where name = 'pgtap-a-one'$$), 'ERROR 42501',
  'customers_update_own: changing created_at fails with 42501');

-- ===== CHECK limits (equal to src/shared/limits.ts: name 200, email 254, note 2000) =====
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name', $$''::text$$)),
  'ERROR 23514', 'customers_name_length: an empty name fails with 23514');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name', $$repeat('a', 201)$$)),
  'ERROR 23514', 'customers_name_length: a name of 201 characters fails with 23514');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name', $$repeat('a', 200)$$)),
  '1', 'customers_name_length: a name of exactly 200 characters succeeds');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name', $$'a' || chr(10) || 'b'$$)),
  'ERROR 23514', 'customers_name_no_control: a name with a line break (C0) fails with 23514');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name', $$'a' || chr(9) || 'b'$$)),
  'ERROR 23514', 'customers_name_no_control: a name with a tab (C0) fails with 23514');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name', $$'a' || chr(127) || 'b'$$)),
  'ERROR 23514', 'customers_name_no_control: a name with DEL fails with 23514');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name', $$'a' || chr(133) || 'b'$$)),
  'ERROR 23514', 'customers_name_no_control: a name with a C1 control character fails with 23514');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name', $$'Zoe Muller-Lukasz ' || chr(235) || chr(321)$$)),
  '1', 'customers_name_no_control: a name with letters outside ASCII succeeds');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name, email', $$'pgtap-email-0', ''::text$$)),
  'ERROR 23514', 'customers_email_length: an empty email string fails with 23514');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name, email', $$'pgtap-email-255', repeat('a', 255)$$)),
  'ERROR 23514', 'customers_email_length: an email of 255 characters fails with 23514');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name, email', $$'pgtap-email-254', repeat('a', 254)$$)),
  '1', 'customers_email_length: an email of exactly 254 characters succeeds');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name, email', $$'pgtap-email-null', null$$)),
  '1', 'customers_email_length: a null email succeeds');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name, note', $$'pgtap-note-0', ''::text$$)),
  'ERROR 23514', 'customers_note_length: an empty note string fails with 23514');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name, note', $$'pgtap-note-2001', repeat('a', 2001)$$)),
  'ERROR 23514', 'customers_note_length: a note of 2001 characters fails with 23514');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name, note', $$'pgtap-note-2000', repeat('a', 2000)$$)),
  '1', 'customers_note_length: a note of exactly 2000 characters succeeds');
select is(pg_temp.rows_as('c-a', pg_temp.insert_sql('name, note', $$'pgtap-note-lines', 'line one' || chr(10) || 'line two'$$)),
  '1', 'customers_note_length: a note with a line break succeeds (multi-line text)');
select is(pg_temp.rows_as('c-a', $$update public.customers set name = repeat('a', 201) where name = 'pgtap-a-one'$$),
  'ERROR 23514', 'customers_name_length: an update to a name of 201 characters fails with 23514');
select is(pg_temp.rows_as('c-a', $$update public.customers set note = repeat('a', 2001) where name = 'pgtap-a-one'$$),
  'ERROR 23514', 'customers_note_length: an update to a note of 2001 characters fails with 23514');

select * from finish();
rollback;
