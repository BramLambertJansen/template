-- public.files, app.file_deletions and the trigger (spec bestandsopslag, deel B: files/AC-8 to files/AC-20, files/AC-28
-- for the trigger; ADR 0060): table, columns and grants, every policy by name, isolation between two users, the status
-- CHECK both ways, the CHECK limits, storage_key = 'files/' || id, the queue and the trigger (also on the cascade
-- from better_auth."user"). test/datapad/files-limits.int.test.ts proves the equality with src/core/shared/limits.ts;
-- here the limits are literal (26214400 and 255). All in one rolled-back transaction. The helpers switch role per call
-- (like the test kit); pgTAP itself is never called as app_authenticated or app_definer. Everything touching the new
-- objects is text in an assert, so a missing migration shows up as a failing assert.
begin;
set search_path = tap, public;
select plan(103);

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

-- As another role (app_definer, app_jobs, app_authenticated without an actor): row count or 'ERROR <sqlstate>'.
create function pg_temp.rows_role(p_role text, p_sql text) returns text language plpgsql as $$
declare v_rows bigint; v_result text;
begin
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
    v_result := v_rows::text;
  exception when others then
    v_result := 'ERROR ' || sqlstate;
  end;
  reset role;
  return v_result;
end $$;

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

-- An insert of one valid pending row with its own column value, for the CHECK probes.
create function pg_temp.insert_sql(p_columns text, p_values text) returns text language sql as $$
  select format('insert into public.files (%s) values (%s)', p_columns, p_values)
$$;

-- Test users (better_auth has no RLS; app_migrator is owner). Roles do not need the policies: they test only owner_id.
insert into better_auth."user" (id, name, email, "emailVerified") values
  ('f-a', 'User A', 'files-a@test.local', true),
  ('f-b', 'User B', 'files-b@test.local', true),
  ('f-c', 'User C', 'files-c@test.local', true);

-- ===== The table: existence, RLS, columns, key, indexes =====
select ok(to_regclass('public.files') is not null, 'public.files: the table exists');
select results_eq(
  $$select c.relrowsecurity, c.relforcerowsecurity, c.relowner::regrole::text
    from pg_catalog.pg_class c where c.oid = to_regclass('public.files')$$,
  $$values (true, true, 'app_migrator')$$,
  'public.files: RLS on and forced, owner app_migrator'
);
select results_eq(
  $$select a.attname::text collate "default", pg_catalog.format_type(a.atttypid, a.atttypmod)
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.files') and a.attnum > 0 and not a.attisdropped order by 1$$,
  $$values ('completed_at', 'timestamp with time zone'), ('content_type', 'text'), ('created_at', 'timestamp with time zone'),
           ('filename', 'text'), ('id', 'uuid'), ('owner_id', 'text'), ('size_bytes', 'bigint'), ('status', 'text'),
           ('storage_key', 'text'), ('upload_expires_at', 'timestamp with time zone')$$,
  'public.files: exactly these columns and types (no file content, no name in the key)'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.files') and a.attnum > 0 and not a.attisdropped and a.attnotnull order by 1$$,
  $$values ('content_type'), ('created_at'), ('filename'), ('id'), ('owner_id'), ('size_bytes'), ('status')$$,
  'public.files: mandatory are id, owner_id, filename, content_type, size_bytes, status and created_at; the time columns of the status are not'
);
select is(
  (select a.attgenerated::text from pg_catalog.pg_attribute a
   where a.attrelid = to_regclass('public.files') and a.attname = 'storage_key'),
  's',
  'public.files: storage_key is a generated (stored) column, never input'
);
select is(
  (select count(*)::integer from pg_catalog.pg_constraint k
   join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
   where k.conrelid = to_regclass('public.files') and k.contype = 'u' and a.attname = 'storage_key' and cardinality(k.conkey) = 1),
  1,
  'public.files: storage_key is unique'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
    where k.conrelid = to_regclass('public.files') and k.contype = 'p'$$,
  $$values ('id')$$,
  'public.files: id is the primary key'
);
select results_eq(
  $$select k.confrelid::regclass::text, k.confdeltype::text
    from pg_catalog.pg_constraint k where k.conrelid = to_regclass('public.files') and k.contype = 'f'$$,
  $$values ('better_auth."user"', 'c')$$,
  'public.files: owner_id references better_auth."user" with on delete cascade'
);
select is(
  (select count(*)::integer from pg_catalog.pg_indexes
   where schemaname = 'public' and tablename = 'files' and indexdef ~ '\(owner_id, created_at DESC, id DESC\)'),
  1,
  'public.files: index on (owner_id, created_at desc, id desc) for the owner and the cursor'
);

-- ===== Grants: never id, owner_id, storage_key or created_at =====
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.files') and a.attnum > 0 and not a.attisdropped
      and pg_catalog.has_column_privilege('app_authenticated', a.attrelid, a.attnum, 'INSERT') order by 1$$,
  $$values ('content_type'), ('filename'), ('size_bytes'), ('upload_expires_at')$$,
  'public.files: app_authenticated may insert only filename, content_type, size_bytes and upload_expires_at'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.files') and a.attnum > 0 and not a.attisdropped
      and pg_catalog.has_column_privilege('app_authenticated', a.attrelid, a.attnum, 'UPDATE') order by 1$$,
  $$values ('completed_at'), ('status'), ('upload_expires_at')$$,
  'public.files: app_authenticated may change only status, upload_expires_at and completed_at'
);
select is(
  (select pg_catalog.has_table_privilege('app_authenticated', 'public.files', 'SELECT')
      and pg_catalog.has_table_privilege('app_authenticated', 'public.files', 'DELETE')
      and not pg_catalog.has_table_privilege('app_authenticated', 'public.files', 'INSERT')
      and not pg_catalog.has_table_privilege('app_authenticated', 'public.files', 'UPDATE')),
  true,
  'public.files: app_authenticated has table privilege select and delete, insert and update only per column'
);
select is(
  (select count(*)::integer
   from (values ('api_user'), ('auth_service'), ('app_jobs')) r (rolname)
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
   where pg_catalog.has_table_privilege(r.rolname, 'public.files', p.recht)),
  0,
  'public.files: api_user, auth_service and app_jobs have no table privilege'
);
select results_eq(
  $$select p.recht from (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
    where pg_catalog.has_table_privilege('app_definer', 'public.files', p.recht) order by 1$$,
  $$values ('DELETE'), ('SELECT')$$,
  'public.files: app_definer has only select and delete (for app.purge_expired), no insert or update'
);

-- ===== Policies: exist by name with the right shape =====
select policies_are(
  'public', 'files',
  array['files_select_own', 'files_insert_own', 'files_update_own', 'files_delete_own', 'files_definer_select', 'files_definer_delete_expired'],
  'public.files has exactly these six policies'
);
select results_eq(
  $$select p.policyname::text collate "default", p.cmd::text collate "default", p.roles::text collate "default"
    from pg_catalog.pg_policies p where p.schemaname = 'public' and p.tablename = 'files' order by 1$$,
  $$values ('files_definer_delete_expired', 'DELETE', '{app_definer}'), ('files_definer_select', 'SELECT', '{app_definer}'),
           ('files_delete_own', 'DELETE', '{app_authenticated}'), ('files_insert_own', 'INSERT', '{app_authenticated}'),
           ('files_select_own', 'SELECT', '{app_authenticated}'), ('files_update_own', 'UPDATE', '{app_authenticated}')$$,
  'files_select_own, files_insert_own, files_update_own and files_delete_own: each for one command to app_authenticated; the two definer policies to app_definer'
);
select is(
  (select count(*)::integer from pg_catalog.pg_policies p
   where p.schemaname = 'public' and p.tablename = 'files' and p.policyname in ('files_select_own', 'files_update_own', 'files_delete_own')
     and p.qual ~ 'owner_id = \(\s*SELECT app\.current_user_id\(\)'),
  3,
  'files_select_own: the using of select, update and delete is owner_id = (select app.current_user_id())'
);
select is(
  (select count(*)::integer from pg_catalog.pg_policies p
   where p.schemaname = 'public' and p.tablename = 'files' and p.policyname in ('files_insert_own', 'files_update_own')
     and p.with_check ~ 'owner_id = \(\s*SELECT app\.current_user_id\(\)'),
  2,
  'files_insert_own: the with check of insert and update is owner_id = (select app.current_user_id())'
);
select is(
  (select count(*)::integer from pg_catalog.pg_policies p
   where p.schemaname = 'public' and p.tablename = 'files' and p.policyname in ('files_definer_select', 'files_definer_delete_expired')
     and p.qual ~ 'upload_expires_at <' and p.qual ~ 'retention_cutoff' and p.qual ~ 'files'),
  2,
  'files_definer_select: both definer policies bound on upload_expires_at < app.retention_cutoff(''public.files'')'
);

-- ===== Setup: rows of A and B (as the user itself) =====
select is(pg_temp.rows_as('f-a', $$insert into public.files (filename, content_type, size_bytes, upload_expires_at)
  values ('pgtap-a-pending.pdf', 'application/pdf', 1024, now() + interval '1 day')$$), '1',
  'files_insert_own: a user creates an own pending row (owner_id from app.current_user_id())');
select is(pg_temp.rows_as('f-a', $$insert into public.files (filename, content_type, size_bytes, upload_expires_at)
  values ('pgtap-a-ready.pdf', 'application/pdf', 2048, now() + interval '1 day')$$), '1',
  'files_insert_own: a second own row');
select is(pg_temp.rows_as('f-a', $$insert into public.files (filename, content_type, size_bytes, upload_expires_at)
  values ('pgtap-a-expired.pdf', 'application/pdf', 512, now() - interval '1 day')$$), '1',
  'files_insert_own: an own row whose upload has already expired');
select is(pg_temp.rows_as('f-a', $$insert into public.files (filename, content_type, size_bytes, upload_expires_at)
  values ('pgtap-a-delete.pdf', 'application/pdf', 256, now() + interval '1 day')$$), '1',
  'files_insert_own: an own row to delete');
select is(pg_temp.rows_as('f-b', $$insert into public.files (filename, content_type, size_bytes, upload_expires_at)
  values ('pgtap-b-pending.pdf', 'application/pdf', 4096, now() + interval '1 day')$$), '1',
  'files_insert_own: user B creates an own row too');
select is(pg_temp.rows_as('f-a', $$update public.files set status = 'ready', upload_expires_at = null, completed_at = now()
  where filename = 'pgtap-a-ready.pdf'$$), '1',
  'files_update_own: a user sets their own row to ready (status, upload_expires_at and completed_at together)');

-- ===== Isolation: B sees, updates and deletes 0 rows of A =====
select results_eq(
  $$select pg_temp.scalar_as('f-a', $q$select string_agg(filename, ',' order by filename) from public.files$q$)$$,
  $$values ('pgtap-a-delete.pdf,pgtap-a-expired.pdf,pgtap-a-pending.pdf,pgtap-a-ready.pdf')$$,
  'files_select_own: a user sees only their own rows'
);
select is(pg_temp.scalar_as('f-b', $$select string_agg(filename, ',' order by filename) from public.files$$), 'pgtap-b-pending.pdf',
  'files_select_own: B sees nothing of A');
select is(pg_temp.rows_as('f-b', $$select * from public.files where filename = 'pgtap-a-ready.pdf'$$), '0',
  'files_select_own: B does not find a row of A by name either');
select is(pg_temp.rows_as('f-b', $$update public.files set status = 'pending', upload_expires_at = now() + interval '1 day', completed_at = null
  where filename like 'pgtap-a-%'$$), '0',
  'files_update_own: B changes 0 rows of A');
select is(pg_temp.rows_as('f-b', $$delete from public.files where filename like 'pgtap-a-%'$$), '0',
  'files_delete_own: B deletes 0 rows of A');
select is(pg_temp.scalar_as('f-a', $$select count(*)::text from public.files$$), '4',
  'files_select_own: the four rows of A are present unchanged after the attempts of B');
select is(pg_temp.scalar_as('f-a', $$select status from public.files where filename = 'pgtap-a-ready.pdf'$$), 'ready',
  'files_update_own: the ready row of A was not reset by B');
select is(pg_temp.scalar_as('', $$select count(*)::text from public.files$$), '0',
  'files_select_own: without an actor (outside withUser) no rows');

-- ===== No privilege on id, owner_id, storage_key and created_at; owner_id of another =====
select is(pg_temp.rows_as('f-a', $$insert into public.files (owner_id, filename, content_type, size_bytes, upload_expires_at)
  values ('f-b', 'pgtap-vreemd.pdf', 'application/pdf', 1, now() + interval '1 day')$$), 'ERROR 42501',
  'files_insert_own: an insert with the owner_id of another fails with 42501');
select is(pg_temp.rows_as('f-a', $$insert into public.files (owner_id, filename, content_type, size_bytes, upload_expires_at)
  values ('f-a', 'pgtap-eigen-owner.pdf', 'application/pdf', 1, now() + interval '1 day')$$), 'ERROR 42501',
  'files_insert_own: the own owner_id cannot be chosen either (42501)');
select is(pg_temp.rows_as('f-a', $$insert into public.files (id, filename, content_type, size_bytes, upload_expires_at)
  values (gen_random_uuid(), 'pgtap-id.pdf', 'application/pdf', 1, now() + interval '1 day')$$), 'ERROR 42501',
  'files_insert_own: a self-chosen id fails with 42501');
select is(pg_temp.rows_as('f-a', $$insert into public.files (created_at, filename, content_type, size_bytes, upload_expires_at)
  values (now() - interval '10 years', 'pgtap-tijd.pdf', 'application/pdf', 1, now() + interval '1 day')$$), 'ERROR 42501',
  'files_insert_own: a self-chosen created_at fails with 42501');
-- storage_key is generated always: insert fails with 428C9 before the privilege check; has_column_privilege tests it.
select is(
  pg_catalog.has_column_privilege('app_authenticated', 'public.files', 'storage_key', 'INSERT'), false,
  'files_insert_own: app_authenticated has no INSERT privilege on storage_key (a self-chosen storage_key is not possible)');
select is(pg_temp.rows_as('f-a', $$update public.files set owner_id = 'f-b' where filename = 'pgtap-a-pending.pdf'$$), 'ERROR 42501',
  'files_update_own: changing the owner_id fails with 42501');
select is(
  pg_catalog.has_column_privilege('app_authenticated', 'public.files', 'storage_key', 'UPDATE'), false,
  'files_update_own: app_authenticated has no UPDATE privilege on storage_key (changing the storage_key is not possible)');
select is(pg_temp.rows_as('f-a', $$update public.files set filename = 'anders.pdf' where filename = 'pgtap-a-pending.pdf'$$), 'ERROR 42501',
  'files_update_own: the file name cannot be changed after creation (no PATCH)');

-- ===== storage_key = 'files/' || id =====
select is(
  pg_temp.scalar_as('f-a', $$select bool_and(storage_key = 'files/' || id::text)::text from public.files$$), 'true',
  'public.files: storage_key is always files/<id>, never the file name'
);
select is(
  pg_temp.scalar_as('f-a', $$select count(*)::text from public.files where storage_key like '%pgtap%' or storage_key like '%.pdf'$$), '0',
  'public.files: the file name never ends up in storage_key'
);

-- ===== The status CHECK in both directions =====
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes', $$'pgtap-zonder-verloop.pdf', 'application/pdf', 1$$)),
  'ERROR 23514', 'public.files: a pending row without upload_expires_at fails with 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at, status',
  $$'pgtap-ready-met-verloop.pdf', 'application/pdf', 1, now() + interval '1 day', 'ready'$$)),
  'ERROR 42501', 'public.files: an insert with status (no column privilege) fails with 42501');
select is(pg_temp.rows_as('f-a', $$update public.files set status = 'ready', completed_at = now() where filename = 'pgtap-a-pending.pdf'$$),
  'ERROR 23514', 'public.files: ready with an upload_expires_at fails with 23514');
select is(pg_temp.rows_as('f-a', $$update public.files set status = 'ready', upload_expires_at = null where filename = 'pgtap-a-pending.pdf'$$),
  'ERROR 23514', 'public.files: ready without completed_at fails with 23514');
select is(pg_temp.rows_as('f-a', $$update public.files set completed_at = now() where filename = 'pgtap-a-pending.pdf'$$),
  'ERROR 23514', 'public.files: pending with a completed_at fails with 23514');
select is(pg_temp.rows_as('f-a', $$update public.files set upload_expires_at = now() + interval '1 day' where filename = 'pgtap-a-ready.pdf'$$),
  'ERROR 23514', 'public.files: a ready row with an upload_expires_at fails with 23514');
select is(pg_temp.rows_as('f-a', $$update public.files set status = 'rejected' where filename = 'pgtap-a-pending.pdf'$$),
  'ERROR 23514', 'public.files: only the statuses pending and ready exist (no rejected)');
select is(pg_temp.rows_as('f-a', $$update public.files set upload_expires_at = now() + interval '2 days' where filename = 'pgtap-a-pending.pdf'$$),
  '1', 'public.files: a pending row with another upload_expires_at stays valid');

-- ===== CHECK limits (equal to src/core/shared/limits.ts: MAX_FILE_BYTES 26214400, MAX_FILENAME_LENGTH 255) =====
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$''::text, 'application/pdf', 1, now()$$)),
  'ERROR 23514', 'public.files: an empty file name fails with 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$repeat('a', 256), 'application/pdf', 1, now()$$)),
  'ERROR 23514', 'public.files: a file name of 256 characters fails with 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$repeat('a', 255), 'application/pdf', 1, now()$$)),
  '1', 'public.files: a file name of exactly 255 characters succeeds');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a' || chr(10) || 'b.pdf', 'application/pdf', 1, now()$$)),
  'ERROR 23514', 'public.files: a file name with a line break (control character) fails with 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a' || chr(127) || 'b.pdf', 'application/pdf', 1, now()$$)),
  'ERROR 23514', 'public.files: a file name with DEL (control character) fails with 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a' || chr(9) || 'b.pdf', 'application/pdf', 1, now()$$)),
  'ERROR 23514', 'public.files: a file name with a tab (control character) fails with 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'../x.pdf', 'application/pdf', 1, now()$$)),
  '1', 'public.files: a name like ../x.pdf is just display text and succeeds (it never ends up in storage_key)');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', ''::text, 1, now()$$)),
  'ERROR 23514', 'public.files: an empty content_type fails with 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', repeat('a', 256), 1, now()$$)),
  'ERROR 23514', 'public.files: a content_type of 256 characters fails with 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', repeat('a', 255), 1, now()$$)),
  '1', 'public.files: a content_type of exactly 255 characters succeeds');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', 'application/pdf', 0, now()$$)),
  'ERROR 23514', 'public.files: size_bytes 0 fails with 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', 'application/pdf', -1, now()$$)),
  'ERROR 23514', 'public.files: a negative size_bytes fails with 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', 'application/pdf', 26214401, now()$$)),
  'ERROR 23514', 'public.files: size_bytes above 26214400 (MAX_FILE_BYTES) fails with 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', 'application/pdf', 26214400, now()$$)),
  '1', 'public.files: size_bytes of exactly 26214400 succeeds');

-- ===== app.file_deletions: the queue =====
select is(to_regclass('app.file_deletions')::text, 'app.file_deletions', 'app.file_deletions: the table exists in schema app');
select results_eq(
  $$select c.relrowsecurity, c.relforcerowsecurity, c.relowner::regrole::text
    from pg_catalog.pg_class c where c.oid = to_regclass('app.file_deletions')$$,
  $$values (true, true, 'app_migrator')$$,
  'app.file_deletions: RLS on and forced, owner app_migrator'
);
select results_eq(
  $$select a.attname::text collate "default", pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('app.file_deletions') and a.attnum > 0 and not a.attisdropped order by 1$$,
  $$values ('attempts', 'integer', true), ('claimed_until', 'timestamp with time zone', false),
           ('queued_at', 'timestamp with time zone', true), ('storage_key', 'text', true)$$,
  'app.file_deletions: columns storage_key, queued_at, claimed_until and attempts with the types from the spec'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
    where k.conrelid = to_regclass('app.file_deletions') and k.contype = 'p'$$,
  $$values ('storage_key')$$,
  'app.file_deletions: storage_key is the primary key'
);
select is(
  (select count(*)::integer from pg_catalog.pg_constraint where conrelid = to_regclass('app.file_deletions') and contype = 'f'),
  0,
  'app.file_deletions: no foreign key (the row stays after the file has left public.files)'
);
select results_eq(
  $$select a.attname::text collate "default", pg_catalog.pg_get_expr(d.adbin, d.adrelid) collate "default"
    from pg_catalog.pg_attrdef d join pg_catalog.pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
    where d.adrelid = to_regclass('app.file_deletions') order by 1$$,
  $$values ('attempts', '0'), ('queued_at', 'now()')$$,
  'app.file_deletions: defaults attempts 0 and queued_at now()'
);
select policies_are(
  'app', 'file_deletions',
  array['file_deletions_definer_all'],
  'app.file_deletions has exactly the policy file_deletions_definer_all'
);
select results_eq(
  $$select p.cmd::text collate "default", p.roles::text collate "default", p.permissive::text collate "default"
    from pg_catalog.pg_policies p where p.schemaname = 'app' and p.tablename = 'file_deletions'$$,
  $$values ('ALL', '{app_definer}', 'PERMISSIVE')$$,
  'file_deletions_definer_all: for all to app_definer'
);
select is(
  (select count(*)::integer
   from (values ('app_authenticated'), ('api_user'), ('auth_service'), ('app_jobs')) r (rolname)
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
   where pg_catalog.has_table_privilege(r.rolname, 'app.file_deletions', p.recht)
      or (p.recht in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') and pg_catalog.has_any_column_privilege(r.rolname, 'app.file_deletions', p.recht))),
  0,
  'app.file_deletions: app_authenticated, api_user, auth_service and app_jobs have no privilege at all (not per column either)'
);
select results_eq(
  $$select p.recht from (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
    where pg_catalog.has_table_privilege('app_definer', 'app.file_deletions', p.recht) order by 1$$,
  $$values ('DELETE'), ('INSERT'), ('SELECT'), ('UPDATE')$$,
  'app.file_deletions: app_definer has select, insert, update and delete'
);
select is(pg_temp.rows_as('f-a', $$select * from app.file_deletions$$), 'ERROR 42501',
  'file_deletions_definer_all: app_authenticated does not read the queue (42501)');
select is(pg_temp.rows_as('f-a', $$insert into app.file_deletions (storage_key) values ('files/00000000-0000-4000-8000-000000000001')$$), 'ERROR 42501',
  'file_deletions_definer_all: app_authenticated does not write to the queue (42501)');
select is(pg_temp.rows_role('app_definer', $$insert into app.file_deletions (storage_key) values ('files/00000000-0000-4000-8000-000000000002')$$), '1',
  'file_deletions_definer_all: app_definer writes to the queue');
select is(pg_temp.scalar_role('app_definer', $$select count(*)::text from app.file_deletions where storage_key = 'files/00000000-0000-4000-8000-000000000002'$$), '1',
  'file_deletions_definer_all: app_definer reads the queue');

-- ===== app_definer: only expired pending rows =====
select is(
  pg_temp.scalar_role('app_definer', $$select string_agg(filename, ',' order by filename) from public.files where owner_id in ('f-a', 'f-b') and filename like 'pgtap-%'$$),
  'pgtap-a-expired.pdf',
  'files_definer_select: app_definer sees only the expired pending row, no ready row and no pending row within the period'
);
select is(pg_temp.rows_role('app_definer', $$update public.files set size_bytes = 1 where owner_id = 'f-a'$$), 'ERROR 42501',
  'files_definer_select: app_definer changes no rows (no update privilege)');
select is(pg_temp.rows_role('app_definer', $$delete from public.files where owner_id = 'f-a' and filename in ('pgtap-a-ready.pdf', 'pgtap-a-pending.pdf', 'pgtap-a-delete.pdf')$$), '0',
  'files_definer_delete_expired: app_definer deletes 0 ready rows and 0 pending rows within the period');
select is(pg_temp.scalar_as('f-a', $$select count(*)::text from public.files where filename in ('pgtap-a-ready.pdf', 'pgtap-a-pending.pdf')$$), '2',
  'files_definer_delete_expired: the ready row and the running pending row of A are still there');

-- ===== The trigger: enqueue on delete (own delete, expired delete by app_definer, cascade) =====
select is(
  (select count(*)::integer from pg_catalog.pg_trigger t
   where t.tgrelid = to_regclass('public.files') and t.tgname = 'files_enqueue_deletion' and not t.tgisinternal
     and (t.tgtype & 1) = 1 and (t.tgtype & 2) = 0 and (t.tgtype & 8) = 8 and (t.tgtype & 4) = 0 and (t.tgtype & 16) = 0
     and t.tgfoid = 'app.enqueue_file_deletion()'::regprocedure),
  1,
  'public.files: trigger files_enqueue_deletion is an after-delete trigger per row on app.enqueue_file_deletion()'
);
select results_eq(
  $$select p.prosecdef, p.proowner::regrole::text, coalesce(p.proconfig @> array['search_path=""'], false), p.prorettype::regtype::text
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.enqueue_file_deletion()')$$,
  $$values (true, 'app_definer', true, 'trigger')$$,
  'app.enqueue_file_deletion: security definer of app_definer, search_path empty, gives a trigger'
);
select is(
  (select count(*)::integer from pg_catalog.pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'enqueue_file_deletion'),
  1,
  'app.enqueue_file_deletion: no overload'
);
create temp table keys (naam text primary key, sleutel text not null);
insert into keys select 'own', pg_temp.scalar_as('f-a', $$select storage_key from public.files where filename = 'pgtap-a-delete.pdf'$$);
insert into keys select 'expired', pg_temp.scalar_role('app_definer', $$select storage_key from public.files where filename = 'pgtap-a-expired.pdf'$$);
select is(pg_temp.rows_as('f-a', $$delete from public.files where filename = 'pgtap-a-delete.pdf'$$), '1',
  'files_delete_own: a user deletes their own row');
select is(
  pg_temp.scalar_role('app_definer', format($$select count(*)::text from app.file_deletions where storage_key = %L and attempts = 0 and claimed_until is null$$, (select sleutel from keys where naam = 'own'))),
  '1',
  'files_enqueue_deletion: after an own delete the key is in app.file_deletions (attempts 0, not claimed)'
);
select ok(
  (select sleutel from keys where naam = 'own') ~ '^files/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  'setup: the key of the deleted row was read and has the form files/<uuid>'
);
select is(pg_temp.rows_role('app_definer', $$delete from public.files where owner_id = 'f-a' and filename = 'pgtap-a-expired.pdf'$$), '1',
  'files_definer_delete_expired: app_definer deletes the expired pending row (and only that one)');
select is(
  pg_temp.scalar_role('app_definer', format($$select count(*)::text from app.file_deletions where storage_key = %L$$, (select sleutel from keys where naam = 'expired'))),
  '1',
  'files_enqueue_deletion: the expired row app_definer deletes also goes into the queue'
);
-- The same key is already in the queue (on conflict do nothing): the delete must not fail.
insert into keys select 'double', pg_temp.scalar_as('f-b', $$select storage_key from public.files where filename = 'pgtap-b-pending.pdf'$$);
select is(
  pg_temp.rows_role('app_definer', format($$insert into app.file_deletions (storage_key) values (%L)$$, (select sleutel from keys where naam = 'double'))),
  '1',
  'setup: the key of B is already in the queue'
);
select is(pg_temp.rows_as('f-b', $$delete from public.files where filename = 'pgtap-b-pending.pdf'$$), '1',
  'files_enqueue_deletion: a delete of a row whose key is already in the queue succeeds (on conflict do nothing)');
select is(
  pg_temp.scalar_role('app_definer', format($$select count(*)::text from app.file_deletions where storage_key = %L$$, (select sleutel from keys where naam = 'double'))),
  '1',
  'files_enqueue_deletion: the key is still exactly once in the queue');

-- Cascade from better_auth."user" (files/AC-28): all keys of the account go into the queue.
select is(pg_temp.rows_as('f-c', $$insert into public.files (filename, content_type, size_bytes, upload_expires_at)
  select 'pgtap-c-' || g || '.pdf', 'application/pdf', 100, now() + interval '1 day' from generate_series(1, 3) g$$), '3',
  'files_insert_own: user C creates three rows');
insert into keys select 'c' || row_number() over (order by s), s
  from unnest(string_to_array(pg_temp.scalar_as('f-c', $$select string_agg(storage_key, ',' order by storage_key) from public.files$$), ',')) s;
select is((select count(*)::integer from keys where naam ~ '^c[0-9]$'), 3, 'setup: the three keys of C were read');
delete from better_auth."user" where id = 'f-c';
select is(
  pg_temp.scalar_role('app_definer', $$select count(*)::text from public.files where owner_id = 'f-c'$$), '0',
  'public.files: the rows of a deleted account go with it (on delete cascade)');
select is(
  (select count(*)::integer from keys k where k.naam ~ '^c[0-9]$'
     and pg_temp.scalar_role('app_definer', format($$select count(*)::text from app.file_deletions where storage_key = %L$$, k.sleutel)) = '1'),
  3,
  'files_enqueue_deletion: on the cascade from better_auth."user" all three keys are in the queue'
);

-- ===== Retention catalogue (app.retention) =====
select results_eq(
  $$select pg_temp.scalar_role('app_definer', $q$select r.time_column || '|' || r.keep::text || '|' || r.purger
      from app.retention r where r.table_name = 'public.files'::regclass$q$)$$,
  $$values ('upload_expires_at|00:00:00|app')$$,
  'app.retention: public.files has time column upload_expires_at, period 0 and purger app'
);
select is(
  pg_temp.scalar_role('app_definer', $$select (r.reason ~ 'onvoltooide upload')::text from app.retention r where r.table_name = 'public.files'::regclass$$), 'true',
  'app.retention: the reason of public.files names the unfinished upload'
);
select results_eq(
  $$select pg_temp.scalar_role('app_definer', $q$select r.time_column || '|' || coalesce(r.keep::text, 'null') || '|' || r.purger
      from app.retention r where r.table_name = 'app.file_deletions'::regclass$q$)$$,
  $$values ('queued_at|null|app')$$,
  'app.retention: app.file_deletions has time column queued_at, period null and purger app'
);
select is(
  pg_temp.scalar_role('app_definer', $$select (r.reason ~ 'files\.delete-blobs')::text from app.retention r where r.table_name = 'app.file_deletions'::regclass$$), 'true',
  'app.retention: the reason of app.file_deletions names the job files.delete-blobs'
);
select is(
  pg_temp.scalar_role('app_definer', $$select (app.retention_cutoff('public.files') = pg_catalog.now())::text$$), 'true',
  'files_definer_select: the bound is app.retention_cutoff (period 0: now), no own calculation'
);

select * from finish();
rollback;
