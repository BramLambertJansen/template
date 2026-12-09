-- user_roles (spec accountbeheer): every policy by name, the write function, the last-admin rule and the catalog.
-- Everything in one transaction that rolls back.
begin;
set search_path = tap, public;
select plan(17);

-- Test users (better_auth has no RLS; app_migrator is owner).
insert into better_auth."user" (id, name, email, "emailVerified") values
  ('u-user', 'User', 'user@test.local', true),
  ('u-admin', 'Admin', 'admin@test.local', true),
  ('u-admin2', 'Admin 2', 'admin2@test.local', true);
-- Countable admin (ADR 0043 point 16): an admin with a credential account and without blocked_at.
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values
  ('u-acc-admin', 'u-admin', 'credential', 'u-admin', 'hash', now(), now()),
  ('u-acc-admin2', 'u-admin2', 'credential', 'u-admin2', 'hash', now(), now());

select lives_ok($$select app.assign_role('u-user', 'user')$$, 'app_migrator (seed, admin:create) may assign a role');
select lives_ok($$select app.assign_role('u-admin', 'admin')$$, 'app_migrator may create the first admin');
select throws_ok($$select app.assign_role('u-user', 'baas')$$, '23503', null, 'only the roles user and admin exist');
select throws_ok($$select app.assign_role('onbekend', 'user')$$, '23503', null, 'a role belongs to an existing user');

-- Policies as app_authenticated, with the actor as withUser sets it (set_config with is_local = true).
set local role app_authenticated;
do $$ begin perform set_config('app.user_id', 'u-user', true); perform set_config('app.session_strength', 'password', true); end $$;
select results_eq($$select user_id from public.user_roles$$, $$values ('u-user')$$, 'user_roles_select_own: a user sees only their own role');
select throws_ok($$select app.assign_role('u-user', 'admin')$$, '42501', null, 'a user cannot make themselves admin');
select throws_ok($$insert into public.user_roles values ('u-admin2', 'admin')$$, '42501', null, 'app_authenticated never writes directly');
select throws_ok($$delete from public.user_roles$$, '42501', null, 'app_authenticated never deletes directly');

do $$ begin perform set_config('app.user_id', 'u-admin', true); perform set_config('app.session_strength', 'password', true); end $$;
select results_eq($$select user_id from public.user_roles$$, $$values ('u-admin')$$, 'user_roles_select_admin: an admin without MFA sees only their own role');
select throws_ok($$select app.assign_role('u-user', 'admin')$$, '42501', null, 'an admin without MFA assigns no roles');

do $$ begin perform set_config('app.user_id', 'u-admin', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select results_eq($$select user_id from public.user_roles where user_id like 'u-%' order by 1$$, $$values ('u-admin'), ('u-user')$$, 'user_roles_select_admin: an admin with MFA also sees the roles of others');
select lives_ok($$select app.assign_role('u-admin2', 'admin')$$, 'user_roles_definer_all: an admin with MFA assigns roles through app.assign_role');

do $$ begin perform set_config('app.user_id', '', true); perform set_config('app.session_strength', 'none', true); end $$;
select is((select count(*)::integer from public.user_roles), 0, 'without an actor (outside withUser) no rows');
reset role;

-- Last-admin rule (the race is in test/auth/roles.int.test.ts).
select lives_ok($$select app.assign_role('u-admin2', 'user')$$, 'demoting one of two admins is allowed');
select throws_ok($$select app.assign_role('u-admin', 'user')$$, 'P0001', 'LAST_ADMIN', 'demoting the last admin fails');
select throws_ok($$delete from better_auth."user" where id = 'u-admin'$$, 'P0001', 'LAST_ADMIN', 'deleting the last admin fails (cascade)');

-- Catalog: all security definer functions have search_path = '' and owner app_definer (framework §6).
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.prosecdef
     and (p.proowner <> 'app_definer'::regrole or not coalesce(p.proconfig @> array['search_path=""'], false))),
  null,
  'every security definer function in app: owner app_definer and search_path empty'
);

select * from finish();
rollback;
