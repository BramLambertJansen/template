-- public.customers (customers/AC-10; AC-12 for the cascade): table, columns and grants, every policy by name,
-- isolation between two users, the CHECK limits and the retention row. test/api/customers-limits.int.test.ts proves the
-- equality with src/shared/limits.ts; here the limits are literal (200, 254 and 2000). All in one rolled-back transaction.
-- The helpers switch role per call (like the test kit); pgTAP itself is never called as app_authenticated or app_definer.
-- Everything touching the new objects is text in an assert, so a missing migration shows up as a failing assert.
begin;
set search_path = tap, public;
select plan(62);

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

-- As another role (app_definer for the retention catalogue): one value as text, or 'ERROR <sqlstate>'.
create function pg_temp.scalar_role(p_role text, p_sql text) returns text language plpgsql as $$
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

-- An insert of one row with its own column values, for the CHECK probes.
create function pg_temp.insert_sql(p_columns text, p_values text) returns text language sql as $$
  select format('insert into public.customers (%s) values (%s)', p_columns, p_values)
$$;

-- Test users (better_auth has no RLS; app_migrator is owner). The policies only test owner_id, so no roles are needed.
insert into better_auth."user" (id, name, email, "emailVerified") values
  ('cu-a', 'User A', 'customers-a@test.local', true),
  ('cu-b', 'User B', 'customers-b@test.local', true),
  ('cu-c', 'User C', 'customers-c@test.local', true);

-- ===== The table: existence, RLS, columns, key, index =====
select ok(to_regclass('public.customers') is not null, 'public.customers: the table exists');
select results_eq(
  $$select c.relrowsecurity, c.relforcerowsecurity, c.relowner::regrole::text
    from pg_catalog.pg_class c where c.oid = to_regclass('public.customers')$$,
  $$values (true, true, 'app_migrator')$$,
  'public.customers: RLS on and forced, owner app_migrator'
);
select results_eq(
  $$select a.attname::text collate "default", pg_catalog.format_type(a.atttypid, a.atttypmod)
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.customers') and a.attnum > 0 and not a.attisdropped order by 1$$,
  $$values ('created_at', 'timestamp with time zone'), ('email', 'text'), ('id', 'uuid'), ('name', 'text'),
           ('note', 'text'), ('owner_id', 'text')$$,
  'public.customers: exactly these columns and types'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.customers') and a.attnum > 0 and not a.attisdropped and a.attnotnull order by 1$$,
  $$values ('created_at'), ('id'), ('name'), ('owner_id')$$,
  'public.customers: mandatory are id, owner_id, name and created_at; email and note are optional'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
    where k.conrelid = to_regclass('public.customers') and k.contype = 'p'$$,
  $$values ('id')$$,
  'public.customers: id is the primary key'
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
  'customers_insert_own: app_authenticated may insert only name, email and note'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.customers') and a.attnum > 0 and not a.attisdropped
      and pg_catalog.has_column_privilege('app_authenticated', a.attrelid, a.attnum, 'UPDATE') order by 1$$,
  $$values ('email'), ('name'), ('note')$$,
  'customers_update_own: app_authenticated may change only name, email and note'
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
  'public.customers: app_authenticated has table privilege select and delete, insert and update only per column'
);
select is(
  (select count(*)::integer
   from (values ('api_user'), ('auth_service'), ('app_jobs')) r (rolname)
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
   where pg_catalog.has_table_privilege(r.rolname, 'public.customers', p.recht)),
  0,
  'public.customers: api_user, auth_service and app_jobs have no table privilege'
);

-- ===== Policies: exist by name with the right shape =====
select policies_are(
  'public', 'customers',
  array['customers_select_own', 'customers_insert_own', 'customers_update_own', 'customers_delete_own'],
  'public.customers has exactly these four policies (no admin policy)'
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
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('name, email, note', $$'pgtap-a-one', 'one@a.test', 'note one'$$)), '1',
  'customers_insert_own: a user creates an own row with name, email and note');
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('name', $$'pgtap-a-two'$$)), '1',
  'customers_insert_own: a second own row with only a name (email and note stay null)');
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('name', $$'pgtap-a-delete'$$)), '1',
  'customers_insert_own: a third own row, to delete');
select is(pg_temp.rows_as('cu-b', pg_temp.insert_sql('name', $$'pgtap-b-one'$$)), '1',
  'customers_insert_own: user B creates an own row too');
select is(
  pg_temp.scalar_as('cu-a', $$select bool_and(owner_id = 'cu-a')::text from public.customers$$), 'true',
  'customers_insert_own: owner_id of a new row is the actor, never chosen'
);
select is(
  pg_temp.scalar_as('cu-a', $$select count(*)::text from public.customers where email is null and note is null and name = 'pgtap-a-two'$$), '1',
  'customers_insert_own: an absent email and note are stored as null'
);

-- ===== customers_select_own: the owner sees their own rows, another sees none of them =====
select is(
  pg_temp.scalar_as('cu-a', $$select string_agg(name, ',' order by name) from public.customers$$),
  'pgtap-a-delete,pgtap-a-one,pgtap-a-two',
  'customers_select_own: a user sees only their own rows'
);
select is(pg_temp.scalar_as('cu-b', $$select string_agg(name, ',' order by name) from public.customers$$), 'pgtap-b-one',
  'customers_select_own: B sees nothing of A');
select is(pg_temp.rows_as('cu-b', $$select * from public.customers where name = 'pgtap-a-one'$$), '0',
  'customers_select_own: B does not find a row of A by name either');
select is(pg_temp.scalar_as('', $$select count(*)::text from public.customers$$), '0',
  'customers_select_own: without an actor (outside withUser) no rows');

-- ===== customers_update_own =====
select is(pg_temp.rows_as('cu-a', $$update public.customers set name = 'pgtap-a-one-renamed', email = null where name = 'pgtap-a-one'$$), '1',
  'customers_update_own: a user changes their own row (name and email)');
select is(pg_temp.scalar_as('cu-a', $$select name || '|' || coalesce(email, 'null') || '|' || note from public.customers where name like 'pgtap-a-one%'$$),
  'pgtap-a-one-renamed|null|note one',
  'customers_update_own: the own change shows (an untouched column stays)');
select is(pg_temp.rows_as('cu-b', $$update public.customers set name = 'hacked' where name like 'pgtap-a-%'$$), '0',
  'customers_update_own: B changes 0 rows of A');
select is(pg_temp.scalar_as('cu-a', $$select string_agg(name, ',' order by name) from public.customers$$),
  'pgtap-a-delete,pgtap-a-one-renamed,pgtap-a-two',
  'customers_update_own: the rows of A are unchanged after the attempt of B');
select is(pg_temp.rows_as('', $$update public.customers set name = 'hacked'$$), '0',
  'customers_update_own: without an actor no row can be changed');
select is(pg_temp.rows_as('cu-a', $$update public.customers set owner_id = 'cu-b' where name = 'pgtap-a-two'$$), 'ERROR 42501',
  'customers_update_own: changing the owner_id fails with 42501');
select is(pg_temp.rows_as('cu-a', $$update public.customers set id = gen_random_uuid() where name = 'pgtap-a-two'$$), 'ERROR 42501',
  'customers_update_own: changing the id fails with 42501');
select is(pg_temp.rows_as('cu-a', $$update public.customers set created_at = now() - interval '10 years' where name = 'pgtap-a-two'$$), 'ERROR 42501',
  'customers_update_own: changing created_at fails with 42501');

-- ===== customers_insert_own: no id, owner_id or created_at of your own =====
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('owner_id, name', $$'cu-b', 'pgtap-foreign'$$)), 'ERROR 42501',
  'customers_insert_own: an insert with the owner_id of another fails with 42501');
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('owner_id, name', $$'cu-a', 'pgtap-own-owner'$$)), 'ERROR 42501',
  'customers_insert_own: the own owner_id cannot be chosen either (42501)');
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('id, name', $$gen_random_uuid(), 'pgtap-id'$$)), 'ERROR 42501',
  'customers_insert_own: a self-chosen id fails with 42501');
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('created_at, name', $$now() - interval '10 years', 'pgtap-time'$$)), 'ERROR 42501',
  'customers_insert_own: a self-chosen created_at fails with 42501');
select is(
  (select count(*)::integer
   from unnest(array['id', 'owner_id', 'created_at']) c (colname)
   where pg_catalog.has_column_privilege('app_authenticated', 'public.customers', c.colname, 'INSERT')
      or pg_catalog.has_column_privilege('app_authenticated', 'public.customers', c.colname, 'UPDATE')),
  0,
  'customers_insert_own: app_authenticated has no insert or update privilege on id, owner_id or created_at'
);
select is(
  pg_temp.rows_as('', pg_temp.insert_sql('name', $$'pgtap-no-actor'$$)) in ('ERROR 42501', 'ERROR 23502', 'ERROR 23503'),
  true,
  'customers_insert_own: without an actor an insert is refused'
);

-- ===== customers_delete_own =====
select is(pg_temp.rows_as('cu-b', $$delete from public.customers where name like 'pgtap-a-%'$$), '0',
  'customers_delete_own: B deletes 0 rows of A');
select is(pg_temp.rows_as('', $$delete from public.customers$$), '0',
  'customers_delete_own: without an actor no row can be deleted');
select is(pg_temp.scalar_as('cu-a', $$select count(*)::text from public.customers$$), '3',
  'customers_delete_own: the three rows of A are present after the attempts');
select is(pg_temp.rows_as('cu-a', $$delete from public.customers where name = 'pgtap-a-delete'$$), '1',
  'customers_delete_own: a user deletes their own row');
select is(pg_temp.scalar_as('cu-a', $$select count(*)::text from public.customers$$), '2',
  'customers_delete_own: the deleted row is gone, the others stay');
select is(pg_temp.scalar_as('cu-b', $$select count(*)::text from public.customers$$), '1',
  'customers_delete_own: the row of B is untouched by the delete of A');

-- ===== The CHECK limits (equal to src/shared/limits.ts: 200, 254 and 2000) =====
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('name', $$''::text$$)), 'ERROR 23514',
  'public.customers: an empty name fails with 23514');
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('name', $$'   '$$)), 'ERROR 23514',
  'public.customers: a name of only spaces fails with 23514');
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('name', $$repeat('a', 201)$$)), 'ERROR 23514',
  'public.customers: a name of 201 characters fails with 23514');
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('name', $$repeat('a', 200)$$)), '1',
  'public.customers: a name of exactly 200 characters succeeds');
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('name, email', $$'pgtap-mail', repeat('a', 255)$$)), 'ERROR 23514',
  'public.customers: an email of 255 characters fails with 23514');
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('name, email', $$'pgtap-mail', repeat('a', 254)$$)), '1',
  'public.customers: an email of exactly 254 characters succeeds');
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('name, note', $$'pgtap-note', repeat('a', 2001)$$)), 'ERROR 23514',
  'public.customers: a note of 2001 characters fails with 23514');
select is(pg_temp.rows_as('cu-a', pg_temp.insert_sql('name, note', $$'pgtap-note', repeat('a', 2000)$$)), '1',
  'public.customers: a note of exactly 2000 characters succeeds');
select is(pg_temp.rows_as('cu-a', $$update public.customers set name = '' where name = 'pgtap-a-two'$$), 'ERROR 23514',
  'public.customers: changing a name to an empty one fails with 23514 as well');

-- ===== Retention catalogue (app.retention) =====
select results_eq(
  $$select pg_temp.scalar_role('app_definer', $q$select coalesce(r.time_column, 'null') || '|' || coalesce(r.keep::text, 'null') || '|' || r.purger
      from app.retention r where r.table_name = 'public.customers'::regclass$q$)$$,
  $$values ('null|null|app')$$,
  'app.retention: public.customers has no time column and no period, purger app (it goes with the account)'
);
select is(
  pg_temp.scalar_role('app_definer', $$select (r.reason ~ 'verdwijnt met het account')::text from app.retention r where r.table_name = 'public.customers'::regclass$$), 'true',
  'app.retention: the reason of public.customers says it goes with the account'
);

-- ===== The cascade from better_auth."user" (customers/AC-12): the rows of a deleted account go with it =====
select is(pg_temp.rows_as('cu-c', $$insert into public.customers (name) select 'pgtap-c-' || g from generate_series(1, 3) g$$), '3',
  'customers_insert_own: user C creates three rows');
select lives_ok($$alter table public.customers no force row level security$$,
  'setup: FORCE RLS off as owner, only in this transaction');
select is((select count(*)::integer from public.customers where owner_id = 'cu-c'), 3,
  'public.customers: the three rows of C are there before the account goes');
delete from better_auth."user" where id = 'cu-c';
select is((select count(*)::integer from public.customers where owner_id = 'cu-c'), 0,
  'public.customers: the rows of a deleted account go with it (on delete cascade)');
select is((select count(*)::integer from public.customers where owner_id = 'cu-a'), 5,
  'public.customers: the rows of A stay when C is deleted');
select is((select count(*)::integer from public.customers where owner_id = 'cu-b'), 1,
  'public.customers: the row of B stays when C is deleted');

select * from finish();
rollback;
