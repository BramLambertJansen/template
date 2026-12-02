-- app.claim_file_deletions en app.finish_file_deletion (spec bestandsopslag, deel C: files/AC-25, files/AC-26 voor de claim,
-- files/AC-27, files/AC-32; ADR 0050 punt 1 en 2): wie de functies mag uitvoeren, wat een claim wel en niet pakt (claimed_until,
-- p_min_age_seconds, p_limit), wat hij bijwerkt (claimed_until, attempts), de weigering van een p_min_age_seconds buiten
-- 0 t/m MAX_FILE_URL_TTL_SECONDS (900), finish, en app.purge_expired op public.files. De taak zelf (AC-24, AC-26 met twee
-- runners, AC-28, AC-29) staat in test/jobs/files-delete-blobs.int.test.ts. Alles in één transactie die terugdraait. Alles wat de
-- nieuwe objecten raakt staat als tekst in een assert, zodat een ontbrekende migratie een falende assert geeft en geen afgebroken
-- script. De wachtrij wordt eerst leeggemaakt (de rollback maakt dat ongedaan), zodat een claim alleen de eigen proefrijen ziet.
-- app_migrator (lid van app_definer) zet de proefrijen erin; pgTAP zelf draait nooit als app_jobs. Vereist dat app_migrator
-- SET ROLE app_jobs mag (db/init/02-test-tools.sql). api_user en auth_service zijn niet te wisselen; voor hen toetst
-- has_function_privilege dezelfde grens. app_jobs heeft geen usage op schema public: app.purge_expired krijgt de tabel daarom als
-- regclass uit app.retention_targets(), zoals de taak core.purge (src/core/api/db/purge-app.ts), niet als tekst 'public.files'.
begin;
set search_path = tap, public;
select plan(31);

-- Voert SQL uit als een rol en geeft '00000' (gelukt) of de SQLSTATE.
create function pg_temp.try_as(p_role text, p_sql text) returns text language plpgsql as $$
declare v_result text;
begin
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
    v_result := '00000';
  exception when others then
    v_result := sqlstate;
  end;
  reset role;
  return v_result;
end $$;

-- Idem voor een query met één waarde (als tekst); bij een fout 'ERROR <sqlstate>'.
create function pg_temp.q(p_role text, p_sql text) returns text language plpgsql as $$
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

-- De sleutel van proefrij n: files/<uuid> met n in de laatste groep.
create function pg_temp.k(n integer) returns text language sql immutable as $$
  select format('files/00000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))
$$;

select ok(pg_catalog.pg_has_role('app_migrator', 'app_jobs', 'set'), 'testomgeving: app_migrator mag SET ROLE app_jobs (db/init/02-test-tools.sql)');

-- ===== Wie mag wat: klasse job, alleen app_jobs =====
select results_eq(
  $$select r.rolname, coalesce(pg_catalog.has_function_privilege(r.rolname, to_regprocedure('app.claim_file_deletions(integer, integer)'), 'execute'), false)
    from (values ('app_authenticated'), ('api_user'), ('auth_service'), ('public'), ('app_jobs')) r (rolname)
    order by r.rolname collate "C"$$,
  $$values ('api_user', false), ('app_authenticated', false), ('app_jobs', true), ('auth_service', false), ('public', false)$$,
  'app.claim_file_deletions: execute alleen voor app_jobs, niet voor api_user, auth_service, app_authenticated en PUBLIC (files/AC-26)'
);
select results_eq(
  $$select r.rolname, coalesce(pg_catalog.has_function_privilege(r.rolname, to_regprocedure('app.finish_file_deletion(text)'), 'execute'), false)
    from (values ('app_authenticated'), ('api_user'), ('auth_service'), ('public'), ('app_jobs')) r (rolname)
    order by r.rolname collate "C"$$,
  $$values ('api_user', false), ('app_authenticated', false), ('app_jobs', true), ('auth_service', false), ('public', false)$$,
  'app.finish_file_deletion: execute alleen voor app_jobs, niet voor api_user, auth_service, app_authenticated en PUBLIC (files/AC-24)'
);
select results_eq(
  $$select p.proowner::regrole::text collate "default", p.prosecdef, coalesce(p.proconfig @> array['search_path=""'], false),
           (select count(*)::integer from pg_catalog.pg_proc o where o.pronamespace = 'app'::regnamespace and o.proname = 'claim_file_deletions')
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.claim_file_deletions(integer, integer)')$$,
  $$values ('app_definer', true, true, 1)$$,
  'app.claim_file_deletions: security definer van app_definer, search_path leeg, geen overload'
);
select results_eq(
  $$select p.proowner::regrole::text collate "default", p.prosecdef, coalesce(p.proconfig @> array['search_path=""'], false),
           (select count(*)::integer from pg_catalog.pg_proc o where o.pronamespace = 'app'::regnamespace and o.proname = 'finish_file_deletion')
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.finish_file_deletion(text)')$$,
  $$values ('app_definer', true, true, 1)$$,
  'app.finish_file_deletion: security definer van app_definer, search_path leeg, geen overload'
);
select results_eq(
  $$select p.prorettype::regtype::text collate "default", p.proretset
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.claim_file_deletions(integer, integer)')$$,
  $$values ('text', true)$$,
  'app.claim_file_deletions: geeft een reeks sleutels (setof text)'
);
select is(
  pg_temp.try_as('app_authenticated', $q$select * from app.claim_file_deletions(10, 0)$q$),
  '42501',
  'app.claim_file_deletions: als app_authenticated faalt met 42501'
);
select is(
  pg_temp.try_as('app_authenticated', format($q$select app.finish_file_deletion(%L)$q$, pg_temp.k(1))),
  '42501',
  'app.finish_file_deletion: als app_authenticated faalt met 42501'
);

-- ===== files/AC-25 en files/AC-26: claimed_until, attempts =====
delete from app.file_deletions;
insert into app.file_deletions (storage_key, queued_at, claimed_until) values
  (pg_temp.k(1), now() - interval '10 minutes', null),
  (pg_temp.k(2), now() - interval '10 minutes', now() + interval '10 minutes'),
  (pg_temp.k(3), now() - interval '10 minutes', now() - interval '1 minute'),
  (pg_temp.k(4), now(), null);
select is(
  pg_temp.q('app_jobs', $q$select string_agg(k, ',' order by k) from app.claim_file_deletions(10, 0) k$q$),
  pg_temp.k(1) || ',' || pg_temp.k(3) || ',' || pg_temp.k(4),
  'app.claim_file_deletions: geeft de rijen zonder claim of met een verstreken claim, niet de rij met een lopende claim (files/AC-25)'
);
select results_eq(
  $$select storage_key, attempts from app.file_deletions order by storage_key$$,
  format($$values (%L, 1), (%L, 0), (%L, 1), (%L, 1)$$, pg_temp.k(1), pg_temp.k(2), pg_temp.k(3), pg_temp.k(4)),
  'app.claim_file_deletions: verhoogt attempts van de geclaimde rijen; de rij met een lopende claim blijft op 0 (files/AC-25)'
);
select is(
  (select count(*)::integer from app.file_deletions
   where claimed_until > now() and storage_key in (pg_temp.k(1), pg_temp.k(3), pg_temp.k(4))),
  3,
  'app.claim_file_deletions: zet claimed_until van de geclaimde rijen in de toekomst (files/AC-25)'
);
select is(
  pg_temp.q('app_jobs', $q$select string_agg(k, ',' order by k) from app.claim_file_deletions(10, 0) k$q$),
  null,
  'app.claim_file_deletions: een tweede claim direct erna vindt niets: alles staat onder een lopende claim (files/AC-26)'
);
update app.file_deletions set claimed_until = now() - interval '1 minute' where storage_key = pg_temp.k(1);
select is(
  pg_temp.q('app_jobs', $q$select string_agg(k, ',' order by k) from app.claim_file_deletions(10, 0) k$q$),
  pg_temp.k(1),
  'app.claim_file_deletions: na een verstreken claimed_until pakt een volgende claim de rij weer op (files/AC-25)'
);
select is(
  (select attempts from app.file_deletions where storage_key = pg_temp.k(1)),
  2,
  'app.claim_file_deletions: attempts stijgt bij elke claim (files/AC-25)'
);

-- ===== p_limit =====
delete from app.file_deletions;
insert into app.file_deletions (storage_key, queued_at)
  select pg_temp.k(g), now() - interval '10 minutes' from generate_series(1, 5) g;
select is(
  pg_temp.q('app_jobs', $q$select count(*)::text from app.claim_file_deletions(2, 0)$q$),
  '2',
  'app.claim_file_deletions: p_limit 2 geeft hooguit 2 sleutels'
);
select is(
  (select count(*)::integer from app.file_deletions where claimed_until is not null),
  2,
  'app.claim_file_deletions: alleen de teruggegeven rijen zijn geclaimd'
);
delete from app.file_deletions;
insert into app.file_deletions (storage_key, queued_at)
  select pg_temp.k(g), now() - interval '10 minutes' from generate_series(1, 1500) g;
select ok(
  (select r = 'ERROR 22023' or (r ~ '^[0-9]+$' and r::integer < 1500)
   from (select pg_temp.q('app_jobs', $q$select count(*)::text from app.claim_file_deletions(2147483647, 0)$q$) as r) s),
  'app.claim_file_deletions: een p_limit boven de vaste bovengrens wordt geweigerd (22023) of begrensd, nooit 1500 rijen in één claim'
);

-- ===== files/AC-32: p_min_age_seconds =====
delete from app.file_deletions;
insert into app.file_deletions (storage_key, queued_at) values
  (pg_temp.k(1), now() - interval '100 seconds'),
  (pg_temp.k(2), now() - interval '400 seconds'),
  (pg_temp.k(3), now() - interval '300 seconds'),
  (pg_temp.k(4), now() - interval '299 seconds');
select is(
  pg_temp.q('app_jobs', $q$select string_agg(k, ',' order by k) from app.claim_file_deletions(10, 300) k$q$),
  pg_temp.k(2) || ',' || pg_temp.k(3),
  'app.claim_file_deletions: p_min_age_seconds 300 geeft alleen rijen met queued_at minstens 300 seconden geleden (files/AC-32)'
);
select is(
  pg_temp.q('app_jobs', $q$select string_agg(k, ',' order by k) from app.claim_file_deletions(10, 0) k$q$),
  pg_temp.k(1) || ',' || pg_temp.k(4),
  'app.claim_file_deletions: met p_min_age_seconds 0 volgen de jongere rijen (files/AC-32)'
);
select is(
  pg_temp.try_as('app_jobs', $q$select * from app.claim_file_deletions(10, -1)$q$),
  '22023',
  'app.claim_file_deletions: p_min_age_seconds -1 faalt met 22023 (files/AC-32)'
);
select is(
  pg_temp.try_as('app_jobs', $q$select * from app.claim_file_deletions(10, 901)$q$),
  '22023',
  'app.claim_file_deletions: p_min_age_seconds boven MAX_FILE_URL_TTL_SECONDS (901) faalt met 22023 (files/AC-32)'
);
select is(
  pg_temp.try_as('app_jobs', $q$select * from app.claim_file_deletions(10, 900)$q$),
  '00000',
  'app.claim_file_deletions: p_min_age_seconds 900 (MAX_FILE_URL_TTL_SECONDS) is toegestaan (files/AC-32)'
);
select is(
  pg_temp.try_as('app_jobs', $q$select * from app.claim_file_deletions(10, 0)$q$),
  '00000',
  'app.claim_file_deletions: p_min_age_seconds 0 is toegestaan (files/AC-32)'
);

-- ===== app.finish_file_deletion (files/AC-24) =====
delete from app.file_deletions;
insert into app.file_deletions (storage_key, claimed_until, attempts) values
  (pg_temp.k(1), now() + interval '5 minutes', 1),
  (pg_temp.k(2), null, 0);
select is(
  pg_temp.try_as('app_jobs', format($q$select app.finish_file_deletion(%L)$q$, pg_temp.k(1))),
  '00000',
  'app.finish_file_deletion: als app_jobs slaagt de aanroep voor een geclaimde sleutel (files/AC-24)'
);
select is(
  (select string_agg(storage_key, ',' order by storage_key) from app.file_deletions),
  pg_temp.k(2),
  'app.finish_file_deletion: verwijdert de rij van de sleutel en alleen die (files/AC-24)'
);
select is(
  pg_temp.try_as('app_jobs', format($q$select app.finish_file_deletion(%L)$q$, pg_temp.k(99))),
  '00000',
  'app.finish_file_deletion: een sleutel zonder rij is geen fout (idempotent)'
);

-- ===== files/AC-27: app.purge_expired op public.files =====
delete from app.file_deletions;
insert into better_auth."user" (id, name, email, "emailVerified")
  values ('fd-a', 'Gebruiker FD', 'file-deletions@test.local', true);
alter table public.files no force row level security;
insert into public.files (owner_id, filename, content_type, size_bytes, status, upload_expires_at, completed_at) values
  ('fd-a', 'fd-expired.pdf', 'application/pdf', 1, 'pending', now() - interval '1 day', null),
  ('fd-a', 'fd-pending.pdf', 'application/pdf', 1, 'pending', now() + interval '1 day', null),
  ('fd-a', 'fd-ready.pdf', 'application/pdf', 1, 'ready', null, now());
create temp table fd_keys on commit drop as
  select filename, storage_key from public.files where owner_id = 'fd-a';
alter table public.files force row level security;
select ok(
  (select r ~ '^[0-9]+$' and r::integer >= 1
   from (select pg_temp.q('app_jobs', $q$select sum(app.purge_expired(t, 1000))::text from app.retention_targets() t where t::text = 'public.files'$q$) as r) s),
  'app.purge_expired: als app_jobs verwijdert hij de verlopen pending-rij van public.files (files/AC-27)'
);
alter table public.files no force row level security;
select is(
  (select count(*)::integer from public.files where filename = 'fd-expired.pdf'),
  0,
  'app.purge_expired: de verlopen pending-rij is weg (files/AC-27)'
);
select is(
  (select string_agg(filename, ',' order by filename) from public.files where owner_id = 'fd-a'),
  'fd-pending.pdf,fd-ready.pdf',
  'app.purge_expired: een pending-rij binnen de termijn en een ready-rij blijven staan (files/AC-27)'
);
alter table public.files force row level security;
select is(
  (select count(*)::integer from app.file_deletions d join fd_keys k using (storage_key) where k.filename = 'fd-expired.pdf'),
  1,
  'files_enqueue_deletion: de sleutel van de verlopen rij staat na app.purge_expired in app.file_deletions (files/AC-27)'
);
select is(
  (select count(*)::integer from app.file_deletions d join fd_keys k using (storage_key) where k.filename <> 'fd-expired.pdf'),
  0,
  'files_enqueue_deletion: de sleutels van de pending-rij binnen de termijn en van de ready-rij staan niet in de wachtrij (files/AC-27)'
);

select * from finish();
rollback;
