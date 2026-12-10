-- app.claim_file_deletions and app.finish_file_deletion (spec bestandsopslag, deel C: files/AC-25, files/AC-26 for the
-- claim, files/AC-27, files/AC-32; ADR 0050 points 1 and 2): who may run the functions, what a claim takes or skips
-- (claimed_until, p_min_age_seconds, p_limit), what it updates (claimed_until, attempts), the refusal of a
-- p_min_age_seconds outside 0 to MAX_FILE_URL_TTL_SECONDS (900), finish, and app.purge_expired on public.files. The job
-- itself (AC-24, AC-26 with two runners, AC-28, AC-29) is in test/jobs/files-delete-blobs.int.test.ts. All in one
-- rolled-back transaction. Everything that touches the new objects is text in an assert, so a missing migration gives a
-- failing assert, not an aborted script. The queue is emptied first (the rollback undoes that), so a claim sees only
-- its own sample rows. app_migrator (member of app_definer) puts them in; pgTAP never runs as app_jobs. Requires that
-- app_migrator may SET ROLE app_jobs (db/init/02-test-tools.sql). api_user and auth_service cannot be switched to; for
-- them has_function_privilege tests the same boundary. app_jobs has no usage on schema public: app.purge_expired gets
-- the table as regclass from app.retention_targets() (as core.purge, src/core/api/db/purge-app.ts), not 'public.files'.
begin;
set search_path = tap, public;
select plan(31);

-- Runs SQL as a role and returns '00000' (succeeded) or the SQLSTATE.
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

-- Same for a query with one value (as text); on an error 'ERROR <sqlstate>'.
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

-- The key of sample row n: files/<uuid> with n in the last group.
create function pg_temp.k(n integer) returns text language sql immutable as $$
  select format('files/00000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))
$$;

select ok(pg_catalog.pg_has_role('app_migrator', 'app_jobs', 'set'), 'test environment: app_migrator may SET ROLE app_jobs (db/init/02-test-tools.sql)');

-- ===== Who may do what: class job, only app_jobs =====
select results_eq(
  $$select r.rolname, coalesce(pg_catalog.has_function_privilege(r.rolname, to_regprocedure('app.claim_file_deletions(integer, integer)'), 'execute'), false)
    from (values ('app_authenticated'), ('api_user'), ('auth_service'), ('public'), ('app_jobs')) r (rolname)
    order by r.rolname collate "C"$$,
  $$values ('api_user', false), ('app_authenticated', false), ('app_jobs', true), ('auth_service', false), ('public', false)$$,
  'app.claim_file_deletions: execute only for app_jobs, not for api_user, auth_service, app_authenticated and PUBLIC (files/AC-26)'
);
select results_eq(
  $$select r.rolname, coalesce(pg_catalog.has_function_privilege(r.rolname, to_regprocedure('app.finish_file_deletion(text)'), 'execute'), false)
    from (values ('app_authenticated'), ('api_user'), ('auth_service'), ('public'), ('app_jobs')) r (rolname)
    order by r.rolname collate "C"$$,
  $$values ('api_user', false), ('app_authenticated', false), ('app_jobs', true), ('auth_service', false), ('public', false)$$,
  'app.finish_file_deletion: execute only for app_jobs, not for api_user, auth_service, app_authenticated and PUBLIC (files/AC-24)'
);
select results_eq(
  $$select p.proowner::regrole::text collate "default", p.prosecdef, coalesce(p.proconfig @> array['search_path=""'], false),
           (select count(*)::integer from pg_catalog.pg_proc o where o.pronamespace = 'app'::regnamespace and o.proname = 'claim_file_deletions')
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.claim_file_deletions(integer, integer)')$$,
  $$values ('app_definer', true, true, 1)$$,
  'app.claim_file_deletions: security definer of app_definer, search_path empty, no overload'
);
select results_eq(
  $$select p.proowner::regrole::text collate "default", p.prosecdef, coalesce(p.proconfig @> array['search_path=""'], false),
           (select count(*)::integer from pg_catalog.pg_proc o where o.pronamespace = 'app'::regnamespace and o.proname = 'finish_file_deletion')
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.finish_file_deletion(text)')$$,
  $$values ('app_definer', true, true, 1)$$,
  'app.finish_file_deletion: security definer of app_definer, search_path empty, no overload'
);
select results_eq(
  $$select p.prorettype::regtype::text collate "default", p.proretset
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.claim_file_deletions(integer, integer)')$$,
  $$values ('text', true)$$,
  'app.claim_file_deletions: gives a set of keys (setof text)'
);
select is(
  pg_temp.try_as('app_authenticated', $q$select * from app.claim_file_deletions(10, 0)$q$),
  '42501',
  'app.claim_file_deletions: as app_authenticated fails with 42501'
);
select is(
  pg_temp.try_as('app_authenticated', format($q$select app.finish_file_deletion(%L)$q$, pg_temp.k(1))),
  '42501',
  'app.finish_file_deletion: as app_authenticated fails with 42501'
);

-- ===== files/AC-25 and files/AC-26: claimed_until, attempts =====
delete from app.file_deletions;
insert into app.file_deletions (storage_key, queued_at, claimed_until) values
  (pg_temp.k(1), now() - interval '10 minutes', null),
  (pg_temp.k(2), now() - interval '10 minutes', now() + interval '10 minutes'),
  (pg_temp.k(3), now() - interval '10 minutes', now() - interval '1 minute'),
  (pg_temp.k(4), now(), null);
select is(
  pg_temp.q('app_jobs', $q$select string_agg(k, ',' order by k) from app.claim_file_deletions(10, 0) k$q$),
  pg_temp.k(1) || ',' || pg_temp.k(3) || ',' || pg_temp.k(4),
  'app.claim_file_deletions: gives the rows without a claim or with an expired claim, not the row with a running claim (files/AC-25)'
);
select results_eq(
  $$select storage_key, attempts from app.file_deletions order by storage_key$$,
  format($$values (%L, 1), (%L, 0), (%L, 1), (%L, 1)$$, pg_temp.k(1), pg_temp.k(2), pg_temp.k(3), pg_temp.k(4)),
  'app.claim_file_deletions: raises attempts of the claimed rows; the row with a running claim stays at 0 (files/AC-25)'
);
select is(
  (select count(*)::integer from app.file_deletions
   where claimed_until > now() and storage_key in (pg_temp.k(1), pg_temp.k(3), pg_temp.k(4))),
  3,
  'app.claim_file_deletions: sets claimed_until of the claimed rows in the future (files/AC-25)'
);
select is(
  pg_temp.q('app_jobs', $q$select string_agg(k, ',' order by k) from app.claim_file_deletions(10, 0) k$q$),
  null,
  'app.claim_file_deletions: a second claim right after finds nothing: everything is under a running claim (files/AC-26)'
);
update app.file_deletions set claimed_until = now() - interval '1 minute' where storage_key = pg_temp.k(1);
select is(
  pg_temp.q('app_jobs', $q$select string_agg(k, ',' order by k) from app.claim_file_deletions(10, 0) k$q$),
  pg_temp.k(1),
  'app.claim_file_deletions: after an expired claimed_until a next claim picks the row up again (files/AC-25)'
);
select is(
  (select attempts from app.file_deletions where storage_key = pg_temp.k(1)),
  2,
  'app.claim_file_deletions: attempts rises on every claim (files/AC-25)'
);

-- ===== p_limit =====
delete from app.file_deletions;
insert into app.file_deletions (storage_key, queued_at)
  select pg_temp.k(g), now() - interval '10 minutes' from generate_series(1, 5) g;
select is(
  pg_temp.q('app_jobs', $q$select count(*)::text from app.claim_file_deletions(2, 0)$q$),
  '2',
  'app.claim_file_deletions: p_limit 2 gives at most 2 keys'
);
select is(
  (select count(*)::integer from app.file_deletions where claimed_until is not null),
  2,
  'app.claim_file_deletions: only the returned rows are claimed'
);
delete from app.file_deletions;
insert into app.file_deletions (storage_key, queued_at)
  select pg_temp.k(g), now() - interval '10 minutes' from generate_series(1, 1500) g;
select ok(
  (select r = 'ERROR 22023' or (r ~ '^[0-9]+$' and r::integer < 1500)
   from (select pg_temp.q('app_jobs', $q$select count(*)::text from app.claim_file_deletions(2147483647, 0)$q$) as r) s),
  'app.claim_file_deletions: a p_limit above the fixed upper bound is refused (22023) or capped, never 1500 rows in one claim'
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
  'app.claim_file_deletions: p_min_age_seconds 300 gives only rows with queued_at at least 300 seconds ago (files/AC-32)'
);
select is(
  pg_temp.q('app_jobs', $q$select string_agg(k, ',' order by k) from app.claim_file_deletions(10, 0) k$q$),
  pg_temp.k(1) || ',' || pg_temp.k(4),
  'app.claim_file_deletions: with p_min_age_seconds 0 the younger rows follow (files/AC-32)'
);
select is(
  pg_temp.try_as('app_jobs', $q$select * from app.claim_file_deletions(10, -1)$q$),
  '22023',
  'app.claim_file_deletions: p_min_age_seconds -1 fails with 22023 (files/AC-32)'
);
select is(
  pg_temp.try_as('app_jobs', $q$select * from app.claim_file_deletions(10, 901)$q$),
  '22023',
  'app.claim_file_deletions: p_min_age_seconds above MAX_FILE_URL_TTL_SECONDS (901) fails with 22023 (files/AC-32)'
);
select is(
  pg_temp.try_as('app_jobs', $q$select * from app.claim_file_deletions(10, 900)$q$),
  '00000',
  'app.claim_file_deletions: p_min_age_seconds 900 (MAX_FILE_URL_TTL_SECONDS) is allowed (files/AC-32)'
);
select is(
  pg_temp.try_as('app_jobs', $q$select * from app.claim_file_deletions(10, 0)$q$),
  '00000',
  'app.claim_file_deletions: p_min_age_seconds 0 is allowed (files/AC-32)'
);

-- ===== app.finish_file_deletion (files/AC-24) =====
delete from app.file_deletions;
insert into app.file_deletions (storage_key, claimed_until, attempts) values
  (pg_temp.k(1), now() + interval '5 minutes', 1),
  (pg_temp.k(2), null, 0);
select is(
  pg_temp.try_as('app_jobs', format($q$select app.finish_file_deletion(%L)$q$, pg_temp.k(1))),
  '00000',
  'app.finish_file_deletion: as app_jobs the call for a claimed key succeeds (files/AC-24)'
);
select is(
  (select string_agg(storage_key, ',' order by storage_key) from app.file_deletions),
  pg_temp.k(2),
  'app.finish_file_deletion: deletes the row of the key and only that one (files/AC-24)'
);
select is(
  pg_temp.try_as('app_jobs', format($q$select app.finish_file_deletion(%L)$q$, pg_temp.k(99))),
  '00000',
  'app.finish_file_deletion: a key without a row is no error (idempotent)'
);

-- ===== files/AC-27: app.purge_expired on public.files =====
delete from app.file_deletions;
insert into better_auth."user" (id, name, email, "emailVerified")
  values ('fd-a', 'User FD', 'file-deletions@test.local', true);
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
  'app.purge_expired: as app_jobs it deletes the expired pending row of public.files (files/AC-27)'
);
alter table public.files no force row level security;
select is(
  (select count(*)::integer from public.files where filename = 'fd-expired.pdf'),
  0,
  'app.purge_expired: the expired pending row is gone (files/AC-27)'
);
select is(
  (select string_agg(filename, ',' order by filename) from public.files where owner_id = 'fd-a'),
  'fd-pending.pdf,fd-ready.pdf',
  'app.purge_expired: a pending row within the period and a ready row stay (files/AC-27)'
);
alter table public.files force row level security;
select is(
  (select count(*)::integer from app.file_deletions d join fd_keys k using (storage_key) where k.filename = 'fd-expired.pdf'),
  1,
  'files_enqueue_deletion: the key of the expired row is in app.file_deletions after app.purge_expired (files/AC-27)'
);
select is(
  (select count(*)::integer from app.file_deletions d join fd_keys k using (storage_key) where k.filename <> 'fd-expired.pdf'),
  0,
  'files_enqueue_deletion: the keys of the pending row within the period and of the ready row are not in the queue (files/AC-27)'
);

select * from finish();
rollback;
