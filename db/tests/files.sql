-- public.files, app.file_deletions en de trigger (spec bestandsopslag, deel B: files/AC-8 t/m files/AC-20, files/AC-28 voor de
-- trigger; ADR 0060): tabel, kolommen en grants, elke policy op naam, isolatie tussen twee gebruikers, de status-CHECK in beide
-- richtingen, de CHECK-grenzen, storage_key = 'files/' || id, de wachtrij en de trigger (ook bij de cascade vanaf
-- better_auth."user"). De gelijkheid met src/core/shared/limits.ts bewijst test/datapad/files-limits.int.test.ts; hier staan de
-- grenzen letterlijk (26214400 en 255). Alles in één transactie die terugdraait. De hulpfuncties wisselen per aanroep van rol
-- (zoals de testkit); pgTAP zelf wordt nooit als app_authenticated of app_definer aangeroepen. Alles wat de nieuwe objecten
-- raakt staat als tekst in een assert, zodat een ontbrekende migratie als falende assert verschijnt.
begin;
set search_path = tap, public;
select plan(103);

-- Als app_authenticated met een actor zoals withUser hem zet. Geeft het aantal rijen van het statement, of 'ERROR <sqlstate>'.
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

-- Idem voor een query met één waarde (als tekst).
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

-- Als een andere rol (app_definer, app_jobs, app_authenticated zonder actor): aantal rijen of 'ERROR <sqlstate>'.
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

-- Een insert van één geldige pending-rij met een eigen kolomwaarde, voor de CHECK-proeven.
create function pg_temp.insert_sql(p_columns text, p_values text) returns text language sql as $$
  select format('insert into public.files (%s) values (%s)', p_columns, p_values)
$$;

-- Testgebruikers (better_auth heeft geen RLS; app_migrator is eigenaar). Rollen hebben de policies niet nodig: ze toetsen alleen owner_id.
insert into better_auth."user" (id, name, email, "emailVerified") values
  ('f-a', 'Gebruiker A', 'files-a@test.local', true),
  ('f-b', 'Gebruiker B', 'files-b@test.local', true),
  ('f-c', 'Gebruiker C', 'files-c@test.local', true);

-- ===== De tabel: bestaan, RLS, kolommen, sleutel, indexen =====
select ok(to_regclass('public.files') is not null, 'public.files: de tabel bestaat');
select results_eq(
  $$select c.relrowsecurity, c.relforcerowsecurity, c.relowner::regrole::text
    from pg_catalog.pg_class c where c.oid = to_regclass('public.files')$$,
  $$values (true, true, 'app_migrator')$$,
  'public.files: RLS aan en geforceerd, eigenaar app_migrator'
);
select results_eq(
  $$select a.attname::text collate "default", pg_catalog.format_type(a.atttypid, a.atttypmod)
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.files') and a.attnum > 0 and not a.attisdropped order by 1$$,
  $$values ('completed_at', 'timestamp with time zone'), ('content_type', 'text'), ('created_at', 'timestamp with time zone'),
           ('filename', 'text'), ('id', 'uuid'), ('owner_id', 'text'), ('size_bytes', 'bigint'), ('status', 'text'),
           ('storage_key', 'text'), ('upload_expires_at', 'timestamp with time zone')$$,
  'public.files: precies deze kolommen en types (geen bestandsinhoud, geen naam in de sleutel)'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.files') and a.attnum > 0 and not a.attisdropped and a.attnotnull order by 1$$,
  $$values ('content_type'), ('created_at'), ('filename'), ('id'), ('owner_id'), ('size_bytes'), ('status')$$,
  'public.files: verplicht zijn id, owner_id, filename, content_type, size_bytes, status en created_at; de tijdkolommen van de status niet'
);
select is(
  (select a.attgenerated::text from pg_catalog.pg_attribute a
   where a.attrelid = to_regclass('public.files') and a.attname = 'storage_key'),
  's',
  'public.files: storage_key is een gegenereerde (stored) kolom, nooit invoer'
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
  'public.files: id is de primaire sleutel'
);
select results_eq(
  $$select k.confrelid::regclass::text, k.confdeltype::text
    from pg_catalog.pg_constraint k where k.conrelid = to_regclass('public.files') and k.contype = 'f'$$,
  $$values ('better_auth."user"', 'c')$$,
  'public.files: owner_id verwijst naar better_auth."user" met on delete cascade'
);
select is(
  (select count(*)::integer from pg_catalog.pg_indexes
   where schemaname = 'public' and tablename = 'files' and indexdef ~ '\(owner_id, created_at DESC, id DESC\)'),
  1,
  'public.files: index op (owner_id, created_at desc, id desc) voor de eigenaar en de cursor'
);

-- ===== Grants: nooit id, owner_id, storage_key of created_at =====
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.files') and a.attnum > 0 and not a.attisdropped
      and pg_catalog.has_column_privilege('app_authenticated', a.attrelid, a.attnum, 'INSERT') order by 1$$,
  $$values ('content_type'), ('filename'), ('size_bytes'), ('upload_expires_at')$$,
  'public.files: app_authenticated mag alleen filename, content_type, size_bytes en upload_expires_at inserten'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.files') and a.attnum > 0 and not a.attisdropped
      and pg_catalog.has_column_privilege('app_authenticated', a.attrelid, a.attnum, 'UPDATE') order by 1$$,
  $$values ('completed_at'), ('status'), ('upload_expires_at')$$,
  'public.files: app_authenticated mag alleen status, upload_expires_at en completed_at wijzigen'
);
select is(
  (select pg_catalog.has_table_privilege('app_authenticated', 'public.files', 'SELECT')
      and pg_catalog.has_table_privilege('app_authenticated', 'public.files', 'DELETE')
      and not pg_catalog.has_table_privilege('app_authenticated', 'public.files', 'INSERT')
      and not pg_catalog.has_table_privilege('app_authenticated', 'public.files', 'UPDATE')),
  true,
  'public.files: app_authenticated heeft tabelrecht select en delete, insert en update alleen per kolom'
);
select is(
  (select count(*)::integer
   from (values ('api_user'), ('auth_service'), ('app_jobs')) r (rolname)
   cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
   where pg_catalog.has_table_privilege(r.rolname, 'public.files', p.recht)),
  0,
  'public.files: api_user, auth_service en app_jobs hebben geen tabelrecht'
);
select results_eq(
  $$select p.recht from (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
    where pg_catalog.has_table_privilege('app_definer', 'public.files', p.recht) order by 1$$,
  $$values ('DELETE'), ('SELECT')$$,
  'public.files: app_definer heeft alleen select en delete (voor app.purge_expired), geen insert of update'
);

-- ===== Policies: bestaan op naam met de juiste vorm =====
select policies_are(
  'public', 'files',
  array['files_select_own', 'files_insert_own', 'files_update_own', 'files_delete_own', 'files_definer_select', 'files_definer_delete_expired'],
  'public.files heeft precies deze zes policies'
);
select results_eq(
  $$select p.policyname::text collate "default", p.cmd::text collate "default", p.roles::text collate "default"
    from pg_catalog.pg_policies p where p.schemaname = 'public' and p.tablename = 'files' order by 1$$,
  $$values ('files_definer_delete_expired', 'DELETE', '{app_definer}'), ('files_definer_select', 'SELECT', '{app_definer}'),
           ('files_delete_own', 'DELETE', '{app_authenticated}'), ('files_insert_own', 'INSERT', '{app_authenticated}'),
           ('files_select_own', 'SELECT', '{app_authenticated}'), ('files_update_own', 'UPDATE', '{app_authenticated}')$$,
  'files_select_own, files_insert_own, files_update_own en files_delete_own: elk voor één commando to app_authenticated; de twee definer-policies to app_definer'
);
select is(
  (select count(*)::integer from pg_catalog.pg_policies p
   where p.schemaname = 'public' and p.tablename = 'files' and p.policyname in ('files_select_own', 'files_update_own', 'files_delete_own')
     and p.qual ~ 'owner_id = \(\s*SELECT app\.current_user_id\(\)'),
  3,
  'files_select_own: de using van select, update en delete is owner_id = (select app.current_user_id())'
);
select is(
  (select count(*)::integer from pg_catalog.pg_policies p
   where p.schemaname = 'public' and p.tablename = 'files' and p.policyname in ('files_insert_own', 'files_update_own')
     and p.with_check ~ 'owner_id = \(\s*SELECT app\.current_user_id\(\)'),
  2,
  'files_insert_own: de with check van insert en update is owner_id = (select app.current_user_id())'
);
select is(
  (select count(*)::integer from pg_catalog.pg_policies p
   where p.schemaname = 'public' and p.tablename = 'files' and p.policyname in ('files_definer_select', 'files_definer_delete_expired')
     and p.qual ~ 'upload_expires_at <' and p.qual ~ 'retention_cutoff' and p.qual ~ 'files'),
  2,
  'files_definer_select: beide definer-policies begrenzen op upload_expires_at < app.retention_cutoff(''public.files'')'
);

-- ===== Voorbereiding: rijen van A en B (als de gebruiker zelf) =====
select is(pg_temp.rows_as('f-a', $$insert into public.files (filename, content_type, size_bytes, upload_expires_at)
  values ('pgtap-a-pending.pdf', 'application/pdf', 1024, now() + interval '1 day')$$), '1',
  'files_insert_own: een gebruiker maakt een eigen pending-rij (owner_id uit app.current_user_id())');
select is(pg_temp.rows_as('f-a', $$insert into public.files (filename, content_type, size_bytes, upload_expires_at)
  values ('pgtap-a-ready.pdf', 'application/pdf', 2048, now() + interval '1 day')$$), '1',
  'files_insert_own: een tweede eigen rij');
select is(pg_temp.rows_as('f-a', $$insert into public.files (filename, content_type, size_bytes, upload_expires_at)
  values ('pgtap-a-expired.pdf', 'application/pdf', 512, now() - interval '1 day')$$), '1',
  'files_insert_own: een eigen rij waarvan de upload al verlopen is');
select is(pg_temp.rows_as('f-a', $$insert into public.files (filename, content_type, size_bytes, upload_expires_at)
  values ('pgtap-a-delete.pdf', 'application/pdf', 256, now() + interval '1 day')$$), '1',
  'files_insert_own: een eigen rij om te verwijderen');
select is(pg_temp.rows_as('f-b', $$insert into public.files (filename, content_type, size_bytes, upload_expires_at)
  values ('pgtap-b-pending.pdf', 'application/pdf', 4096, now() + interval '1 day')$$), '1',
  'files_insert_own: ook gebruiker B maakt een eigen rij');
select is(pg_temp.rows_as('f-a', $$update public.files set status = 'ready', upload_expires_at = null, completed_at = now()
  where filename = 'pgtap-a-ready.pdf'$$), '1',
  'files_update_own: een gebruiker zet zijn eigen rij op ready (status, upload_expires_at en completed_at samen)');

-- ===== Isolatie: B ziet, wijzigt en verwijdert 0 rijen van A =====
select results_eq(
  $$select pg_temp.scalar_as('f-a', $q$select string_agg(filename, ',' order by filename) from public.files$q$)$$,
  $$values ('pgtap-a-delete.pdf,pgtap-a-expired.pdf,pgtap-a-pending.pdf,pgtap-a-ready.pdf')$$,
  'files_select_own: een gebruiker ziet alleen zijn eigen rijen'
);
select is(pg_temp.scalar_as('f-b', $$select string_agg(filename, ',' order by filename) from public.files$$), 'pgtap-b-pending.pdf',
  'files_select_own: B ziet niets van A');
select is(pg_temp.rows_as('f-b', $$select * from public.files where filename = 'pgtap-a-ready.pdf'$$), '0',
  'files_select_own: B vindt een rij van A ook niet op naam');
select is(pg_temp.rows_as('f-b', $$update public.files set status = 'pending', upload_expires_at = now() + interval '1 day', completed_at = null
  where filename like 'pgtap-a-%'$$), '0',
  'files_update_own: B wijzigt 0 rijen van A');
select is(pg_temp.rows_as('f-b', $$delete from public.files where filename like 'pgtap-a-%'$$), '0',
  'files_delete_own: B verwijdert 0 rijen van A');
select is(pg_temp.scalar_as('f-a', $$select count(*)::text from public.files$$), '4',
  'files_select_own: de vier rijen van A zijn na de pogingen van B ongewijzigd aanwezig');
select is(pg_temp.scalar_as('f-a', $$select status from public.files where filename = 'pgtap-a-ready.pdf'$$), 'ready',
  'files_update_own: de ready-rij van A is niet door B teruggezet');
select is(pg_temp.scalar_as('', $$select count(*)::text from public.files$$), '0',
  'files_select_own: zonder actor (buiten withUser) geen rijen');

-- ===== Geen recht op id, owner_id, storage_key en created_at; owner_id van een ander =====
select is(pg_temp.rows_as('f-a', $$insert into public.files (owner_id, filename, content_type, size_bytes, upload_expires_at)
  values ('f-b', 'pgtap-vreemd.pdf', 'application/pdf', 1, now() + interval '1 day')$$), 'ERROR 42501',
  'files_insert_own: een insert met de owner_id van een ander faalt met 42501');
select is(pg_temp.rows_as('f-a', $$insert into public.files (owner_id, filename, content_type, size_bytes, upload_expires_at)
  values ('f-a', 'pgtap-eigen-owner.pdf', 'application/pdf', 1, now() + interval '1 day')$$), 'ERROR 42501',
  'files_insert_own: ook de eigen owner_id is niet te kiezen (42501)');
select is(pg_temp.rows_as('f-a', $$insert into public.files (id, filename, content_type, size_bytes, upload_expires_at)
  values (gen_random_uuid(), 'pgtap-id.pdf', 'application/pdf', 1, now() + interval '1 day')$$), 'ERROR 42501',
  'files_insert_own: een zelfgekozen id faalt met 42501');
select is(pg_temp.rows_as('f-a', $$insert into public.files (created_at, filename, content_type, size_bytes, upload_expires_at)
  values (now() - interval '10 years', 'pgtap-tijd.pdf', 'application/pdf', 1, now() + interval '1 day')$$), 'ERROR 42501',
  'files_insert_own: een zelfgekozen created_at faalt met 42501');
-- storage_key is generated always: een insert faalt dan met 428C9 vóór de rechtencontrole; het ontbreken van het recht toets je met has_column_privilege.
select is(
  pg_catalog.has_column_privilege('app_authenticated', 'public.files', 'storage_key', 'INSERT'), false,
  'files_insert_own: app_authenticated heeft geen INSERT-recht op storage_key (een zelfgekozen storage_key is niet mogelijk)');
select is(pg_temp.rows_as('f-a', $$update public.files set owner_id = 'f-b' where filename = 'pgtap-a-pending.pdf'$$), 'ERROR 42501',
  'files_update_own: de owner_id wijzigen faalt met 42501');
select is(
  pg_catalog.has_column_privilege('app_authenticated', 'public.files', 'storage_key', 'UPDATE'), false,
  'files_update_own: app_authenticated heeft geen UPDATE-recht op storage_key (de storage_key wijzigen is niet mogelijk)');
select is(pg_temp.rows_as('f-a', $$update public.files set filename = 'anders.pdf' where filename = 'pgtap-a-pending.pdf'$$), 'ERROR 42501',
  'files_update_own: de bestandsnaam is na het aanmaken niet te wijzigen (geen PATCH)');

-- ===== storage_key = 'files/' || id =====
select is(
  pg_temp.scalar_as('f-a', $$select bool_and(storage_key = 'files/' || id::text)::text from public.files$$), 'true',
  'public.files: storage_key is altijd files/<id>, nooit de bestandsnaam'
);
select is(
  pg_temp.scalar_as('f-a', $$select count(*)::text from public.files where storage_key like '%pgtap%' or storage_key like '%.pdf'$$), '0',
  'public.files: de bestandsnaam komt nooit in storage_key'
);

-- ===== De status-CHECK in beide richtingen =====
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes', $$'pgtap-zonder-verloop.pdf', 'application/pdf', 1$$)),
  'ERROR 23514', 'public.files: een pending-rij zonder upload_expires_at faalt met 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at, status',
  $$'pgtap-ready-met-verloop.pdf', 'application/pdf', 1, now() + interval '1 day', 'ready'$$)),
  'ERROR 42501', 'public.files: een insert met status (geen kolomrecht) faalt met 42501');
select is(pg_temp.rows_as('f-a', $$update public.files set status = 'ready', completed_at = now() where filename = 'pgtap-a-pending.pdf'$$),
  'ERROR 23514', 'public.files: ready met een upload_expires_at faalt met 23514');
select is(pg_temp.rows_as('f-a', $$update public.files set status = 'ready', upload_expires_at = null where filename = 'pgtap-a-pending.pdf'$$),
  'ERROR 23514', 'public.files: ready zonder completed_at faalt met 23514');
select is(pg_temp.rows_as('f-a', $$update public.files set completed_at = now() where filename = 'pgtap-a-pending.pdf'$$),
  'ERROR 23514', 'public.files: pending met een completed_at faalt met 23514');
select is(pg_temp.rows_as('f-a', $$update public.files set upload_expires_at = now() + interval '1 day' where filename = 'pgtap-a-ready.pdf'$$),
  'ERROR 23514', 'public.files: een ready-rij met een upload_expires_at faalt met 23514');
select is(pg_temp.rows_as('f-a', $$update public.files set status = 'rejected' where filename = 'pgtap-a-pending.pdf'$$),
  'ERROR 23514', 'public.files: alleen de statussen pending en ready bestaan (geen rejected)');
select is(pg_temp.rows_as('f-a', $$update public.files set upload_expires_at = now() + interval '2 days' where filename = 'pgtap-a-pending.pdf'$$),
  '1', 'public.files: een pending-rij met een andere upload_expires_at blijft geldig');

-- ===== CHECK-grenzen (gelijk aan src/core/shared/limits.ts: MAX_FILE_BYTES 26214400, MAX_FILENAME_LENGTH 255) =====
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$''::text, 'application/pdf', 1, now()$$)),
  'ERROR 23514', 'public.files: een lege bestandsnaam faalt met 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$repeat('a', 256), 'application/pdf', 1, now()$$)),
  'ERROR 23514', 'public.files: een bestandsnaam van 256 tekens faalt met 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$repeat('a', 255), 'application/pdf', 1, now()$$)),
  '1', 'public.files: een bestandsnaam van precies 255 tekens slaagt');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a' || chr(10) || 'b.pdf', 'application/pdf', 1, now()$$)),
  'ERROR 23514', 'public.files: een bestandsnaam met een regeleinde (stuurteken) faalt met 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a' || chr(127) || 'b.pdf', 'application/pdf', 1, now()$$)),
  'ERROR 23514', 'public.files: een bestandsnaam met DEL (stuurteken) faalt met 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a' || chr(9) || 'b.pdf', 'application/pdf', 1, now()$$)),
  'ERROR 23514', 'public.files: een bestandsnaam met een tab (stuurteken) faalt met 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'../x.pdf', 'application/pdf', 1, now()$$)),
  '1', 'public.files: een naam als ../x.pdf is gewoon weergavetekst en slaagt (hij komt nooit in storage_key)');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', ''::text, 1, now()$$)),
  'ERROR 23514', 'public.files: een leeg content_type faalt met 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', repeat('a', 256), 1, now()$$)),
  'ERROR 23514', 'public.files: een content_type van 256 tekens faalt met 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', repeat('a', 255), 1, now()$$)),
  '1', 'public.files: een content_type van precies 255 tekens slaagt');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', 'application/pdf', 0, now()$$)),
  'ERROR 23514', 'public.files: size_bytes 0 faalt met 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', 'application/pdf', -1, now()$$)),
  'ERROR 23514', 'public.files: een negatieve size_bytes faalt met 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', 'application/pdf', 26214401, now()$$)),
  'ERROR 23514', 'public.files: size_bytes boven 26214400 (MAX_FILE_BYTES) faalt met 23514');
select is(pg_temp.rows_as('f-a', pg_temp.insert_sql('filename, content_type, size_bytes, upload_expires_at', $$'a.pdf', 'application/pdf', 26214400, now()$$)),
  '1', 'public.files: size_bytes van precies 26214400 slaagt');

-- ===== app.file_deletions: de wachtrij =====
select is(to_regclass('app.file_deletions')::text, 'app.file_deletions', 'app.file_deletions: de tabel bestaat in schema app');
select results_eq(
  $$select c.relrowsecurity, c.relforcerowsecurity, c.relowner::regrole::text
    from pg_catalog.pg_class c where c.oid = to_regclass('app.file_deletions')$$,
  $$values (true, true, 'app_migrator')$$,
  'app.file_deletions: RLS aan en geforceerd, eigenaar app_migrator'
);
select results_eq(
  $$select a.attname::text collate "default", pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('app.file_deletions') and a.attnum > 0 and not a.attisdropped order by 1$$,
  $$values ('attempts', 'integer', true), ('claimed_until', 'timestamp with time zone', false),
           ('queued_at', 'timestamp with time zone', true), ('storage_key', 'text', true)$$,
  'app.file_deletions: kolommen storage_key, queued_at, claimed_until en attempts met de types uit de spec'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
    where k.conrelid = to_regclass('app.file_deletions') and k.contype = 'p'$$,
  $$values ('storage_key')$$,
  'app.file_deletions: storage_key is de primaire sleutel'
);
select is(
  (select count(*)::integer from pg_catalog.pg_constraint where conrelid = to_regclass('app.file_deletions') and contype = 'f'),
  0,
  'app.file_deletions: geen foreign key (de rij blijft staan nadat het bestand uit public.files is)'
);
select results_eq(
  $$select a.attname::text collate "default", pg_catalog.pg_get_expr(d.adbin, d.adrelid) collate "default"
    from pg_catalog.pg_attrdef d join pg_catalog.pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
    where d.adrelid = to_regclass('app.file_deletions') order by 1$$,
  $$values ('attempts', '0'), ('queued_at', 'now()')$$,
  'app.file_deletions: defaults attempts 0 en queued_at now()'
);
select policies_are(
  'app', 'file_deletions',
  array['file_deletions_definer_all'],
  'app.file_deletions heeft precies de policy file_deletions_definer_all'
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
  'app.file_deletions: app_authenticated, api_user, auth_service en app_jobs hebben geen enkel recht (ook niet per kolom)'
);
select results_eq(
  $$select p.recht from (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
    where pg_catalog.has_table_privilege('app_definer', 'app.file_deletions', p.recht) order by 1$$,
  $$values ('DELETE'), ('INSERT'), ('SELECT'), ('UPDATE')$$,
  'app.file_deletions: app_definer heeft select, insert, update en delete'
);
select is(pg_temp.rows_as('f-a', $$select * from app.file_deletions$$), 'ERROR 42501',
  'file_deletions_definer_all: app_authenticated leest de wachtrij niet (42501)');
select is(pg_temp.rows_as('f-a', $$insert into app.file_deletions (storage_key) values ('files/00000000-0000-4000-8000-000000000001')$$), 'ERROR 42501',
  'file_deletions_definer_all: app_authenticated schrijft niet in de wachtrij (42501)');
select is(pg_temp.rows_role('app_definer', $$insert into app.file_deletions (storage_key) values ('files/00000000-0000-4000-8000-000000000002')$$), '1',
  'file_deletions_definer_all: app_definer schrijft in de wachtrij');
select is(pg_temp.scalar_role('app_definer', $$select count(*)::text from app.file_deletions where storage_key = 'files/00000000-0000-4000-8000-000000000002'$$), '1',
  'file_deletions_definer_all: app_definer leest de wachtrij');

-- ===== app_definer: alleen verlopen pending-rijen =====
select is(
  pg_temp.scalar_role('app_definer', $$select string_agg(filename, ',' order by filename) from public.files where owner_id in ('f-a', 'f-b') and filename like 'pgtap-%'$$),
  'pgtap-a-expired.pdf',
  'files_definer_select: app_definer ziet alleen de verlopen pending-rij, geen ready-rij en geen pending-rij binnen de termijn'
);
select is(pg_temp.rows_role('app_definer', $$update public.files set size_bytes = 1 where owner_id = 'f-a'$$), 'ERROR 42501',
  'files_definer_select: app_definer wijzigt geen rijen (geen update-recht)');
select is(pg_temp.rows_role('app_definer', $$delete from public.files where owner_id = 'f-a' and filename in ('pgtap-a-ready.pdf', 'pgtap-a-pending.pdf', 'pgtap-a-delete.pdf')$$), '0',
  'files_definer_delete_expired: app_definer verwijdert 0 ready-rijen en 0 pending-rijen binnen de termijn');
select is(pg_temp.scalar_as('f-a', $$select count(*)::text from public.files where filename in ('pgtap-a-ready.pdf', 'pgtap-a-pending.pdf')$$), '2',
  'files_definer_delete_expired: de ready-rij en de lopende pending-rij van A staan er nog');

-- ===== De trigger: enqueue bij delete (eigen delete, verlopen delete door app_definer, cascade) =====
select is(
  (select count(*)::integer from pg_catalog.pg_trigger t
   where t.tgrelid = to_regclass('public.files') and t.tgname = 'files_enqueue_deletion' and not t.tgisinternal
     and (t.tgtype & 1) = 1 and (t.tgtype & 2) = 0 and (t.tgtype & 8) = 8 and (t.tgtype & 4) = 0 and (t.tgtype & 16) = 0
     and t.tgfoid = 'app.enqueue_file_deletion()'::regprocedure),
  1,
  'public.files: trigger files_enqueue_deletion is een after-delete-trigger per rij op app.enqueue_file_deletion()'
);
select results_eq(
  $$select p.prosecdef, p.proowner::regrole::text, coalesce(p.proconfig @> array['search_path=""'], false), p.prorettype::regtype::text
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.enqueue_file_deletion()')$$,
  $$values (true, 'app_definer', true, 'trigger')$$,
  'app.enqueue_file_deletion: security definer van app_definer, search_path leeg, geeft een trigger'
);
select is(
  (select count(*)::integer from pg_catalog.pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'enqueue_file_deletion'),
  1,
  'app.enqueue_file_deletion: geen overload'
);
create temp table keys (naam text primary key, sleutel text not null);
insert into keys select 'eigen', pg_temp.scalar_as('f-a', $$select storage_key from public.files where filename = 'pgtap-a-delete.pdf'$$);
insert into keys select 'verlopen', pg_temp.scalar_role('app_definer', $$select storage_key from public.files where filename = 'pgtap-a-expired.pdf'$$);
select is(pg_temp.rows_as('f-a', $$delete from public.files where filename = 'pgtap-a-delete.pdf'$$), '1',
  'files_delete_own: een gebruiker verwijdert zijn eigen rij');
select is(
  pg_temp.scalar_role('app_definer', format($$select count(*)::text from app.file_deletions where storage_key = %L and attempts = 0 and claimed_until is null$$, (select sleutel from keys where naam = 'eigen'))),
  '1',
  'files_enqueue_deletion: na een eigen delete staat de sleutel in app.file_deletions (attempts 0, niet geclaimd)'
);
select ok(
  (select sleutel from keys where naam = 'eigen') ~ '^files/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  'voorbereiding: de sleutel van de verwijderde rij is gelezen en heeft de vorm files/<uuid>'
);
select is(pg_temp.rows_role('app_definer', $$delete from public.files where owner_id = 'f-a' and filename = 'pgtap-a-expired.pdf'$$), '1',
  'files_definer_delete_expired: app_definer verwijdert de verlopen pending-rij (en alleen die)');
select is(
  pg_temp.scalar_role('app_definer', format($$select count(*)::text from app.file_deletions where storage_key = %L$$, (select sleutel from keys where naam = 'verlopen'))),
  '1',
  'files_enqueue_deletion: ook de verlopen rij die app_definer verwijdert komt in de wachtrij'
);
-- Dezelfde sleutel staat al in de wachtrij (on conflict do nothing): de delete mag niet falen.
insert into keys select 'dubbel', pg_temp.scalar_as('f-b', $$select storage_key from public.files where filename = 'pgtap-b-pending.pdf'$$);
select is(
  pg_temp.rows_role('app_definer', format($$insert into app.file_deletions (storage_key) values (%L)$$, (select sleutel from keys where naam = 'dubbel'))),
  '1',
  'voorbereiding: de sleutel van B staat al in de wachtrij'
);
select is(pg_temp.rows_as('f-b', $$delete from public.files where filename = 'pgtap-b-pending.pdf'$$), '1',
  'files_enqueue_deletion: een delete van een rij waarvan de sleutel al in de wachtrij staat slaagt (on conflict do nothing)');
select is(
  pg_temp.scalar_role('app_definer', format($$select count(*)::text from app.file_deletions where storage_key = %L$$, (select sleutel from keys where naam = 'dubbel'))),
  '1',
  'files_enqueue_deletion: de sleutel staat nog precies één keer in de wachtrij');

-- Cascade vanaf better_auth."user" (files/AC-28): alle sleutels van het account komen in de wachtrij.
select is(pg_temp.rows_as('f-c', $$insert into public.files (filename, content_type, size_bytes, upload_expires_at)
  select 'pgtap-c-' || g || '.pdf', 'application/pdf', 100, now() + interval '1 day' from generate_series(1, 3) g$$), '3',
  'files_insert_own: gebruiker C maakt drie rijen');
insert into keys select 'c' || row_number() over (order by s), s
  from unnest(string_to_array(pg_temp.scalar_as('f-c', $$select string_agg(storage_key, ',' order by storage_key) from public.files$$), ',')) s;
select is((select count(*)::integer from keys where naam ~ '^c[0-9]$'), 3, 'voorbereiding: de drie sleutels van C zijn gelezen');
delete from better_auth."user" where id = 'f-c';
select is(
  pg_temp.scalar_role('app_definer', $$select count(*)::text from public.files where owner_id = 'f-c'$$), '0',
  'public.files: de rijen van een verwijderd account verdwijnen mee (on delete cascade)');
select is(
  (select count(*)::integer from keys k where k.naam ~ '^c[0-9]$'
     and pg_temp.scalar_role('app_definer', format($$select count(*)::text from app.file_deletions where storage_key = %L$$, k.sleutel)) = '1'),
  3,
  'files_enqueue_deletion: bij de cascade vanaf better_auth."user" staan alle drie de sleutels in de wachtrij'
);

-- ===== Bewaarcatalogus (app.retention) =====
select results_eq(
  $$select pg_temp.scalar_role('app_definer', $q$select r.time_column || '|' || r.keep::text || '|' || r.purger
      from app.retention r where r.table_name = 'public.files'::regclass$q$)$$,
  $$values ('upload_expires_at|00:00:00|app')$$,
  'app.retention: public.files heeft tijdkolom upload_expires_at, termijn 0 en opruimer app'
);
select is(
  pg_temp.scalar_role('app_definer', $$select (r.reason ~ 'onvoltooide upload')::text from app.retention r where r.table_name = 'public.files'::regclass$$), 'true',
  'app.retention: de reden van public.files noemt de onvoltooide upload'
);
select results_eq(
  $$select pg_temp.scalar_role('app_definer', $q$select r.time_column || '|' || coalesce(r.keep::text, 'null') || '|' || r.purger
      from app.retention r where r.table_name = 'app.file_deletions'::regclass$q$)$$,
  $$values ('queued_at|null|app')$$,
  'app.retention: app.file_deletions heeft tijdkolom queued_at, termijn null en opruimer app'
);
select is(
  pg_temp.scalar_role('app_definer', $$select (r.reason ~ 'files\.delete-blobs')::text from app.retention r where r.table_name = 'app.file_deletions'::regclass$$), 'true',
  'app.retention: de reden van app.file_deletions noemt de taak files.delete-blobs'
);
select is(
  pg_temp.scalar_role('app_definer', $$select (app.retention_cutoff('public.files') = pg_catalog.now())::text$$), 'true',
  'files_definer_select: de grens is app.retention_cutoff (termijn 0: nu), geen eigen berekening'
);

select * from finish();
rollback;
