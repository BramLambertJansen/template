-- one_time_use (ADR 0075, spec inloggat-dichten/AC-10, inloggat-dichten/AC-11): RLS, both policies by name, the grants
-- per role and app.claim_one_time_use (first claim, second claim, expired claim, invalid input). Everything in one
-- transaction that rolls back; pg_catalog.now() stands still in it, so we expire the key by shifting expires_at as
-- app_migrator (member of app_definer). The integration test proves that auth_service can really call the function.
begin;
set search_path = tap, public;
select plan(26);

select is(
  (select relrowsecurity and relforcerowsecurity from pg_catalog.pg_class where oid = 'app.one_time_use'::regclass),
  true,
  'app.one_time_use: RLS on and forced'
);
select is(
  (select relpersistence::text from pg_catalog.pg_class where oid = 'app.one_time_use'::regclass),
  'p',
  'app.one_time_use is not unlogged (a claim survives a crash)'
);
select policies_are(
  'app', 'one_time_use',
  array['one_time_use_definer_all', 'one_time_use_definer_delete_expired'],
  'app.one_time_use has exactly these policies'
);
select is(
  (select not polpermissive and polcmd = 'd' from pg_catalog.pg_policy
   where polrelid = 'app.one_time_use'::regclass and polname = 'one_time_use_definer_delete_expired'),
  true,
  'one_time_use_definer_delete_expired is restrictive and only for delete'
);

-- Grants per role (AC-10).
select is(
  array(
    select r.rolname || ':' || p.privilege
    from (values ('app_authenticated'), ('api_user'), ('auth_service')) r (rolname)
    cross join (values ('select'), ('insert'), ('update'), ('delete')) p (privilege)
    where pg_catalog.has_table_privilege(r.rolname, 'app.one_time_use', p.privilege)
    order by 1
  ),
  '{}'::text[],
  'app_authenticated, api_user and auth_service have no privilege on the table'
);
select is(
  array(
    select p.privilege from (values ('select'), ('insert'), ('update'), ('delete')) p (privilege)
    where pg_catalog.has_table_privilege('app_definer', 'app.one_time_use', p.privilege)
    order by 1
  ),
  array['delete', 'insert', 'select', 'update'],
  'app_definer has select, insert, update and delete on the table'
);
select is(
  pg_catalog.has_function_privilege('auth_service', 'app.claim_one_time_use(text, integer)', 'execute'),
  true,
  'auth_service may run app.claim_one_time_use'
);
select is(
  pg_catalog.has_function_privilege('app_authenticated', 'app.claim_one_time_use(text, integer)', 'execute'),
  false,
  'app_authenticated may not run app.claim_one_time_use'
);
select is(
  pg_catalog.has_function_privilege('api_user', 'app.claim_one_time_use(text, integer)', 'execute'),
  false,
  'api_user may not run app.claim_one_time_use'
);
select is(
  pg_catalog.has_function_privilege('public', 'app.claim_one_time_use(text, integer)', 'execute'),
  false,
  'PUBLIC may not run app.claim_one_time_use'
);
select is(
  array(
    select p.privilege from (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) p (privilege)
    where pg_catalog.has_table_privilege('public', 'app.one_time_use', p.privilege)
  ),
  '{}'::text[],
  'PUBLIC has no privilege on the table'
);
select is(
  (select pg_catalog.pg_get_userbyid(proowner)::text from pg_catalog.pg_proc
   where oid = 'app.claim_one_time_use(text, integer)'::regprocedure),
  'app_definer',
  'app_definer is owner of the function'
);
select is(pg_catalog.has_schema_privilege('auth_service', 'app', 'usage'), true, 'auth_service has usage on schema app');

-- Claiming (AC-11): first true, then false; another key is independent.
select is(app.claim_one_time_use('test:een', 60), true, 'one_time_use_definer_all: the first claim is new');
select is(app.claim_one_time_use('test:een', 60), false, 'the same key once more: already in use');
select is(app.claim_one_time_use('test:twee', 60), true, 'another key is independent');

-- Expired: the key may be claimed again, and gets a new expiry time.
update app.one_time_use set expires_at = pg_catalog.now() - interval '1 second' where key = 'test:een';
select is(app.claim_one_time_use('test:een', 60), true, 'an expired key may be claimed again');
select is(
  (select expires_at from app.one_time_use where key = 'test:een'),
  pg_catalog.now() + interval '60 seconds',
  'the new claim gets a new expiry time'
);

-- Cleanup: only expired rows (one_time_use_definer_delete_expired).
update app.one_time_use set expires_at = pg_catalog.now() - interval '1 second' where key = 'test:twee';
set local role app_definer;
delete from app.one_time_use where key in ('test:een', 'test:twee');
reset role;
select results_eq(
  $$select key from app.one_time_use where key like 'test:%' order by key$$,
  $$values ('test:een')$$,
  'one_time_use_definer_delete_expired: app_definer deletes only an expired key'
);

-- Invalid input: 22023.
select throws_ok($$select app.claim_one_time_use('zonderprefix', 60)$$, '22023', null, 'key without a prefix: 22023');
select throws_ok($$select app.claim_one_time_use('test:' || repeat('x', 200), 60)$$, '22023', null, 'key longer than 200 characters: 22023');
select throws_ok($$select app.claim_one_time_use('', 60)$$, '22023', null, 'empty key: 22023');
select throws_ok($$select app.claim_one_time_use(null, 60)$$, '22023', null, 'key null: 22023');
select throws_ok($$select app.claim_one_time_use('test:x', null)$$, '22023', null, 'validity null: 22023');
select throws_ok($$select app.claim_one_time_use('test:x', 0)$$, '22023', null, 'validity 0: 22023');
select throws_ok($$select app.claim_one_time_use('test:x', 3601)$$, '22023', null, 'validity above 3600: 22023');

select * from finish();
rollback;
