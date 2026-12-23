-- app.roles and the role registry (spec rollenregister, ST-16: rollenregister/AC-3 to AC-12 and AC-17): table, CHECK,
-- RLS, every policy by name, grants, the functions (register_role, unregister_role, assert_roles_registered,
-- has_counted_beheer), the two triggers of the last-admin rule, the FK of user_roles and beheer as the source of
-- is_mfa_admin. All in one rolled-back transaction. The races (AC-10) are in test/auth/roles-races.int.test.ts.
-- Everything touching the new objects goes through text (pg_temp.attempt, pg_temp.scalar, results_eq or lives_ok), so
-- a missing migration shows up as a failing assert, not as an aborted script. Test registry: planner (no beheer),
-- owner (beheer) and supervisor (beheer). pgTAP runs on a fresh, account-free database (as db/tests/user_roles.sql).
begin;
set search_path = tap, public;
select plan(118);

-- Runs SQL and returns '00000' (succeeded) or 'sqlstate|message'; the error rolls back only this statement.
create function pg_temp.attempt(p_sql text) returns text language plpgsql as $$
declare v_result text;
begin
  begin
    execute p_sql;
    v_result := '00000';
  exception when others then
    v_result := sqlstate || '|' || sqlerrm;
  end;
  return v_result;
end $$;

-- Same for a query with one value; an error gives 'ERROR sqlstate|message'.
create function pg_temp.scalar(p_sql text) returns text language plpgsql as $$
declare v_result text;
begin
  begin
    execute p_sql into v_result;
  exception when others then
    v_result := 'ERROR ' || sqlstate || '|' || sqlerrm;
  end;
  return v_result;
end $$;

-- As a role with an actor as withUser sets it (set_config with is_local = true), like the test kit; empty = no actor.
create function pg_temp.attempt_as(p_role text, p_user text, p_strength text, p_sql text) returns text language plpgsql as $$
declare v_result text;
begin
  perform set_config('app.user_id', p_user, true);
  perform set_config('app.session_strength', p_strength, true);
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
    v_result := '00000';
  exception when others then
    v_result := sqlstate || '|' || sqlerrm;
  end;
  reset role;
  perform set_config('app.user_id', '', true);
  perform set_config('app.session_strength', '', true);
  return v_result;
end $$;

create function pg_temp.scalar_as(p_role text, p_user text, p_strength text, p_sql text) returns text language plpgsql as $$
declare v_result text;
begin
  perform set_config('app.user_id', p_user, true);
  perform set_config('app.session_strength', p_strength, true);
  execute format('set local role %I', p_role);
  begin
    execute p_sql into v_result;
  exception when others then
    v_result := 'ERROR ' || sqlstate || '|' || sqlerrm;
  end;
  reset role;
  perform set_config('app.user_id', '', true);
  perform set_config('app.session_strength', '', true);
  return v_result;
end $$;

-- AC-17: drop the FK, add a row with an unknown role and call the check. Everything the function changes
-- is rolled back (the exception at the end); the outcome stays in the variable.
create function pg_temp.assert_with_unregistered_row() returns text language plpgsql as $$
declare v_result text;
begin
  begin
    alter table public.user_roles drop constraint user_roles_role_fkey;
    insert into public.user_roles (user_id, role) values ('r-boss', 'boss');
    begin
      perform app.assert_roles_registered();
      v_result := '00000';
    exception when others then
      v_result := sqlstate || '|' || sqlerrm;
    end;
    raise exception 'roll back' using errcode = 'ZZ001';
  exception when others then
    if sqlstate <> 'ZZ001' then v_result := 'SETUP|' || sqlerrm; end if;
  end;
  return v_result;
end $$;

-- ===== Phase A: empty database (rollenregister/AC-9) =====
select is(
  pg_temp.scalar($$select count(*) from public.user_roles$$),
  '0',
  'precondition: the database has no role assigned yet (empty database, as AC-9 asks)'
);
select is(pg_temp.scalar($$select app.has_counted_beheer()$$), 'false', 'rollenregister/AC-9: without accounts there is no countable admin');
select lives_ok($$select app.register_role('planner', false)$$, 'rollenregister/AC-9: without accounts register_role(planner, false) succeeds');
select lives_ok($$select app.register_role('owner', true)$$, 'rollenregister/AC-9: without accounts register_role(owner, true) succeeds');
select lives_ok($$select app.register_role('owner', false)$$, 'rollenregister/AC-9: after that register_role(owner, false) succeeds, without holders');
select results_eq(
  $$select beheer from app.roles where name = 'owner'$$,
  $$values (false)$$,
  'rollenregister/AC-9: register_role is an upsert: owner now has beheer false'
);
select lives_ok($$select app.unregister_role('owner')$$, 'rollenregister/AC-9: without holders unregister_role(owner) succeeds');
select is(
  pg_temp.scalar($$select count(*) from app.roles where name = 'owner'$$),
  '0',
  'rollenregister/AC-9: after that owner is no longer in app.roles'
);
select lives_ok($$select app.register_role('owner', true)$$, 'setup: owner again with beheer');
select lives_ok($$select app.register_role('supervisor', true)$$, 'setup: supervisor with beheer');

-- ===== The table (Data changes 1) =====
select is(to_regclass('app.roles')::text, 'app.roles', 'app.roles: the table exists in schema app');
select results_eq(
  $$select c.relrowsecurity, c.relforcerowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('app.roles')$$,
  $$values (true, true)$$,
  'app.roles: RLS on and forced'
);
select results_eq(
  $$select a.attname::text collate "default", pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('app.roles') and a.attnum > 0 and not a.attisdropped order by a.attnum$$,
  $$values ('name', 'text', true), ('beheer', 'boolean', true)$$,
  'app.roles: columns name text and beheer boolean, both not null'
);
select col_is_pk('app', 'roles', 'name', 'app.roles: name is the primary key');
select results_eq(
  $$select name, beheer from app.roles where name in ('user', 'admin') order by name$$,
  $$values ('admin', true), ('user', false)$$,
  'app.roles: the base roles user (no beheer) and admin (beheer) are always in it'
);
select results_eq(
  $$select count(*)::integer, bool_and(keep is null) from app.retention where table_name = to_regclass('app.roles')$$,
  $$values (1, true)$$,
  'app.retention: a row for app.roles without a period (keep null, R-DB-17)'
);

-- ===== Policies by name (Data changes 2) =====
select policies_are(
  'app', 'roles',
  array['roles_select_authenticated', 'roles_definer_select', 'roles_definer_insert', 'roles_definer_update', 'roles_definer_delete'],
  'app.roles has exactly these five policies'
);
select results_eq(
  $$select p.cmd::text collate "default", p.roles::text collate "default", p.permissive::text collate "default",
           coalesce(p.qual, '-')::text collate "default", coalesce(p.with_check, '-')::text collate "default"
    from pg_catalog.pg_policies p where p.schemaname = 'app' and p.tablename = 'roles' and p.policyname = 'roles_select_authenticated'$$,
  $$values ('SELECT', '{app_authenticated}', 'PERMISSIVE', '(( SELECT app.current_user_id() AS current_user_id) IS NOT NULL)', '-')$$,
  'roles_select_authenticated: for select to app_authenticated using ((select app.current_user_id()) is not null)'
);
select results_eq(
  $$select p.cmd::text collate "default", p.roles::text collate "default", p.permissive::text collate "default",
           coalesce(p.qual, '-')::text collate "default", coalesce(p.with_check, '-')::text collate "default"
    from pg_catalog.pg_policies p where p.schemaname = 'app' and p.tablename = 'roles' and p.policyname = 'roles_definer_select'$$,
  $$values ('SELECT', '{app_definer}', 'PERMISSIVE', 'true', '-')$$,
  'roles_definer_select: for select to app_definer using (true)'
);
select results_eq(
  $$select p.cmd::text collate "default", p.roles::text collate "default", p.permissive::text collate "default",
           coalesce(p.qual, '-')::text collate "default", coalesce(p.with_check, '-')::text collate "default"
    from pg_catalog.pg_policies p where p.schemaname = 'app' and p.tablename = 'roles' and p.policyname = 'roles_definer_insert'$$,
  $$values ('INSERT', '{app_definer}', 'PERMISSIVE', '-', 'true')$$,
  'roles_definer_insert: for insert to app_definer with check (true)'
);
select results_eq(
  $$select p.cmd::text collate "default", p.roles::text collate "default", p.permissive::text collate "default",
           coalesce(p.qual, '-')::text collate "default", coalesce(p.with_check, '-')::text collate "default"
    from pg_catalog.pg_policies p where p.schemaname = 'app' and p.tablename = 'roles' and p.policyname = 'roles_definer_update'$$,
  $$values ('UPDATE', '{app_definer}', 'PERMISSIVE', 'true', 'true')$$,
  'roles_definer_update: for update to app_definer using (true) with check (true)'
);
select results_eq(
  $$select p.cmd::text collate "default", p.roles::text collate "default", p.permissive::text collate "default",
           coalesce(p.with_check, '-')::text collate "default", p.qual like '%user%' and p.qual like '%admin%'
    from pg_catalog.pg_policies p where p.schemaname = 'app' and p.tablename = 'roles' and p.policyname = 'roles_definer_delete'$$,
  $$values ('DELETE', '{app_definer}', 'PERMISSIVE', '-', true)$$,
  'roles_definer_delete: for delete to app_definer using (name not in (user, admin))'
);

-- Behaviour per policy.
select is(
  pg_temp.scalar_as('app_authenticated', '', '', $$select count(*) from app.roles$$),
  '0',
  'roles_select_authenticated: app_authenticated without an actor sees no roles'
);
select is(
  pg_temp.scalar_as('app_authenticated', 'r-ingelogd', 'password', $$select count(*) from app.roles$$),
  pg_temp.scalar($$select count(*) from app.roles$$),
  'roles_select_authenticated: a signed-in actor sees all roles'
);
select is(
  pg_temp.scalar_as('app_definer', '', '', $$select count(*) from app.roles$$),
  pg_temp.scalar($$select count(*) from app.roles$$),
  'roles_definer_select: app_definer sees all roles'
);
select is(
  pg_temp.attempt_as('app_definer', '', '', $$insert into app.roles (name, beheer) values ('probe', false)$$),
  '00000',
  'roles_definer_insert: app_definer adds a role'
);
select is(
  left(pg_temp.attempt_as('app_authenticated', '', '', $$insert into app.roles (name, beheer) values ('probe2', false)$$), 5),
  '42501',
  'roles_definer_insert: app_authenticated never writes directly (no privilege, 42501)'
);
select is(
  pg_temp.scalar_as('app_definer', '', '', $$with u as (update app.roles set beheer = true where name = 'probe' returning 1) select count(*) from u$$),
  '1',
  'roles_definer_update: app_definer changes a role (beheer), the CHECK guards only the base roles'
);
select is(
  left(pg_temp.attempt_as('app_authenticated', '', '', $$update app.roles set beheer = true where name = 'probe'$$), 5),
  '42501',
  'roles_definer_update: app_authenticated never changes directly (42501)'
);
select is(
  pg_temp.scalar_as('app_definer', '', '', $$with d as (delete from app.roles where name in ('user', 'admin') returning 1) select count(*) from d$$),
  '0',
  'roles_definer_delete: app_definer does not touch the base roles user and admin (0 rows)'
);
select is(
  pg_temp.scalar_as('app_definer', '', '', $$with d as (delete from app.roles where name = 'probe' returning 1) select count(*) from d$$),
  '1',
  'roles_definer_delete: app_definer deletes another role'
);
select is(
  left(pg_temp.attempt_as('app_authenticated', '', '', $$delete from app.roles where name = 'planner'$$), 5),
  '42501',
  'roles_definer_delete: app_authenticated never deletes directly (42501)'
);

-- ===== Grants (Data changes 2) =====
select is(
  array(
    select p.privilege from (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p (privilege)
    where pg_catalog.has_table_privilege('app_authenticated', to_regclass('app.roles'), p.privilege)
    order by 1
  ),
  array['select'],
  'app_authenticated has exactly select on app.roles'
);
select is(
  array(
    select r.rolname || ':' || p.privilege
    from (values ('api_user'), ('auth_service')) r (rolname)
    cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p (privilege)
    where pg_catalog.has_table_privilege(r.rolname, to_regclass('app.roles'), p.privilege)
    order by 1
  ),
  '{}'::text[],
  'api_user and auth_service have no privilege on app.roles'
);
select is(
  array(
    select p.privilege from (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p (privilege)
    where pg_catalog.has_table_privilege('public', to_regclass('app.roles'), p.privilege)
  ),
  '{}'::text[],
  'PUBLIC has no privilege on app.roles'
);
select is(
  array(
    select p.privilege from (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p (privilege)
    where pg_catalog.has_table_privilege('app_definer', to_regclass('app.roles'), p.privilege)
    order by 1
  ),
  array['delete', 'insert', 'select', 'update'],
  'app_definer has exactly select, insert, update and delete on app.roles (never truncate, references, trigger)'
);
select is(
  array(
    select p.privilege from (values ('select'), ('insert'), ('update'), ('delete')) p (privilege)
    where pg_catalog.has_table_privilege('app_migrator', to_regclass('app.roles'), p.privilege)
    order by 1
  ),
  array['delete', 'insert', 'select', 'update'],
  'app_migrator inherits select, insert, update and delete on app.roles through app_definer'
);

-- ===== Functions and triggers (Data changes 5, Design: last admin) =====
select results_eq(
  $$select f, p.proowner::regrole::text, p.prosecdef, coalesce(p.proconfig @> array['search_path=""'], false)
    from unnest(array['app.register_role(text, boolean)', 'app.unregister_role(text)', 'app.assert_roles_registered()',
                      'app.has_counted_beheer()', 'app.roles_keep_one_beheer()']) f
    left join pg_catalog.pg_proc p on p.oid = to_regprocedure(f) order by f collate "C"$$,
  $$values ('app.assert_roles_registered()', 'app_definer', true, true), ('app.has_counted_beheer()', 'app_definer', true, true),
           ('app.register_role(text, boolean)', 'app_definer', true, true), ('app.roles_keep_one_beheer()', 'app_definer', true, true),
           ('app.unregister_role(text)', 'app_definer', true, true)$$,
  'the five new functions exist: security definer, owner app_definer, search_path empty'
);
select is(
  array(
    select r.rolname || ':' || f
    from (values ('app_authenticated'), ('api_user'), ('auth_service'), ('public')) r (rolname)
    cross join unnest(array['app.register_role(text, boolean)', 'app.unregister_role(text)', 'app.assert_roles_registered()',
                            'app.has_counted_beheer()', 'app.roles_keep_one_beheer()']) f
    where pg_catalog.has_function_privilege(r.rolname, to_regprocedure(f), 'execute')
    order by 1
  ),
  '{}'::text[],
  'the five new functions are internal: no execute for app_authenticated, api_user, auth_service or PUBLIC'
);
select results_eq(
  $$select pg_catalog.pg_get_triggerdef(t.oid) from pg_catalog.pg_trigger t
    where t.tgrelid = to_regclass('app.roles') and t.tgname = 'roles_keep_one_beheer' and not t.tgisinternal$$,
  $$values ('CREATE TRIGGER roles_keep_one_beheer AFTER DELETE OR UPDATE ON app.roles FOR EACH ROW EXECUTE FUNCTION app.roles_keep_one_beheer()')$$,
  'roles_keep_one_beheer: after update or delete for each row on app.roles, without a WHEN clause'
);
select results_eq(
  $$select pg_catalog.pg_get_triggerdef(t.oid) from pg_catalog.pg_trigger t
    where t.tgrelid = 'public.user_roles'::regclass and t.tgname = 'user_roles_keep_one_admin' and not t.tgisinternal$$,
  $$values ('CREATE TRIGGER user_roles_keep_one_admin AFTER DELETE OR UPDATE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION app.user_roles_keep_one_admin()')$$,
  'user_roles_keep_one_admin: stays after update or delete for each row on public.user_roles'
);
select results_eq(
  $$select c.confrelid::regclass::text, c.confdeltype::text from pg_catalog.pg_constraint c
    where c.conname = 'user_roles_role_fkey' and c.conrelid = 'public.user_roles'::regclass$$,
  $$values ('app.roles', 'r')$$,
  'user_roles_role_fkey: references app.roles, on delete restrict'
);
select is(
  (select count(*)::integer from pg_catalog.pg_constraint where conname = 'user_roles_role_check' and conrelid = 'public.user_roles'::regclass),
  0,
  'user_roles_role_check (the fixed list user, admin) no longer exists'
);

-- ===== Test users =====
-- r-eig (owner, countable), r-blk (admin, blocked), r-dea (supervisor, deactivated), r-inv (owner, invited: no
-- credential account), r-pl (planner), r-usr and r-tgt (user), r-adm (admin, countable later), r-boss (without a role).
insert into better_auth."user" (id, name, email, "emailVerified") values
  ('r-eig', 'Owner', 'r-eig@test.local', true),
  ('r-blk', 'Blocked', 'r-blk@test.local', true),
  ('r-dea', 'Deactivated', 'r-dea@test.local', true),
  ('r-inv', 'Invited', 'r-inv@test.local', false),
  ('r-pl', 'Planner', 'r-pl@test.local', true),
  ('r-usr', 'User', 'r-usr@test.local', true),
  ('r-tgt', 'Target', 'r-tgt@test.local', true),
  ('r-adm', 'Admin', 'r-adm@test.local', true),
  ('r-boss', 'Without a role', 'r-boss@test.local', true);
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values
  ('racc-eig', 'r-eig', 'credential', 'r-eig', 'hash', now(), now()),
  ('racc-blk', 'r-blk', 'credential', 'r-blk', 'hash', now(), now()),
  ('racc-dea', 'r-dea', 'credential', 'r-dea', 'hash', now(), now()),
  ('racc-pl', 'r-pl', 'credential', 'r-pl', 'hash', now(), now()),
  ('racc-usr', 'r-usr', 'credential', 'r-usr', 'hash', now(), now()),
  ('racc-tgt', 'r-tgt', 'credential', 'r-tgt', 'hash', now(), now()),
  ('racc-adm', 'r-adm', 'credential', 'r-adm', 'hash', now(), now());
select is(
  pg_temp.attempt($$select app.assign_role('r-usr', 'user'), app.assign_role('r-tgt', 'user'), app.assign_role('r-pl', 'planner'),
                         app.assign_role('r-blk', 'admin'), app.assign_role('r-dea', 'supervisor'), app.assign_role('r-inv', 'owner'),
                         app.assign_role('r-eig', 'owner')$$),
  '00000',
  'setup: roles assigned, also an admin role of the app (owner, supervisor) and a planner'
);
update better_auth."user" set blocked_at = now() where id = 'r-blk';
update better_auth."user" set deactivated_at = now() where id = 'r-dea';
select results_eq(
  $$select ur.user_id::text from public.user_roles ur
    join app.roles r on r.name = ur.role
    join better_auth."user" u on u.id = ur.user_id
    where r.beheer and u.blocked_at is null and u.deactivated_at is null
      and exists (select 1 from better_auth.account a where a."userId" = u.id and a."providerId" = 'credential')
    order by 1$$,
  $$values ('r-eig')$$,
  'precondition: r-eig (owner) is the only countable admin; blocked, deactivated and invited do not count'
);
select is(
  pg_temp.scalar($$select count(*) from public.user_roles ur join app.roles r on r.name = ur.role where r.beheer$$),
  '4',
  'precondition: four holders of an admin role (r-eig, r-blk, r-dea, r-inv), three of them not countable'
);
select is(pg_temp.scalar($$select app.has_counted_beheer()$$), 'true', 'precondition: app.has_counted_beheer() is true with r-eig');

-- ===== rollenregister/AC-7: the last countable admin (owner) =====
-- The actor is r-inv: an admin role with MFA and not blocked or deactivated (enough for the database), not countable
-- itself: it has no credential account.
select is(
  pg_temp.attempt_as('app_authenticated', 'r-inv', 'mfa', $$select app.set_account_blocked('r-eig', true)$$),
  'P0001|LAST_ADMIN',
  'rollenregister/AC-7: blocking the last countable admin (owner) gives LAST_ADMIN'
);
select is(
  pg_temp.attempt_as('app_authenticated', 'r-inv', 'mfa', $$select app.set_account_deactivated('r-eig', true)$$),
  'P0001|LAST_ADMIN',
  'rollenregister/AC-7: deactivating the last countable admin (owner) gives LAST_ADMIN'
);
select is(
  pg_temp.attempt($$select app.assign_role('r-eig', 'user')$$),
  'P0001|LAST_ADMIN',
  'rollenregister/AC-7: demoting the last countable admin (owner) to user gives LAST_ADMIN'
);
select is(
  pg_temp.attempt($$delete from better_auth."user" where id = 'r-eig'$$),
  'P0001|LAST_ADMIN',
  'rollenregister/AC-7: deleting the last countable admin (owner) gives LAST_ADMIN (cascade to user_roles)'
);
select results_eq(
  $$select u.blocked_at is null, u.deactivated_at is null, ur.role from better_auth."user" u
    join public.user_roles ur on ur.user_id = u.id where u.id = 'r-eig'$$,
  $$values (true, true, 'owner')$$,
  'rollenregister/AC-7: everything rolled back: r-eig still exists, is not blocked or deactivated and stays owner'
);
select is(
  pg_temp.scalar($$select count(*) from app.audit_log where target_id = 'r-eig'$$),
  '1',
  'rollenregister/AC-7: no audit row for the refused actions (only the role assignment of the setup)'
);
select lives_ok(
  $$select app.assign_role('r-eig', 'admin')$$,
  'rollenregister/AC-7: owner to admin succeeds (beheer stays beheer)'
);
select lives_ok(
  $$select app.assign_role('r-eig', 'owner')$$,
  'rollenregister/AC-7: and admin back to owner succeeds too'
);

-- ===== rollenregister/AC-8: register_role when only owner has countable holders =====
select is(
  pg_temp.attempt($$select app.register_role('owner', false)$$),
  'P0001|LAST_ADMIN',
  'rollenregister/AC-8: register_role(owner, false) while only owner has countable holders gives LAST_ADMIN'
);
select results_eq(
  $$select beheer from app.roles where name = 'owner'$$,
  $$values (true)$$,
  'rollenregister/AC-8: beheer of owner stays true'
);
select lives_ok(
  $$select app.register_role('supervisor', false)$$,
  'rollenregister/AC-8: a role without countable holders (supervisor: only a deactivated one) may lose its beheer'
);
select lives_ok($$select app.register_role('supervisor', true)$$, 'setup: supervisor with beheer again');

-- ===== Phase D: a second countable admin (admin) =====
select is(
  pg_temp.attempt($$select app.assign_role('r-adm', 'admin')$$),
  '00000',
  'setup: r-adm is a second countable admin (admin)'
);
select is(
  pg_temp.attempt_as('app_authenticated', 'r-inv', 'mfa', $$select app.set_account_blocked('r-eig', true)$$),
  '00000',
  'rollenregister/AC-7: with a countable admin added blocking owner does succeed'
);
select is(
  pg_temp.attempt_as('app_authenticated', 'r-inv', 'mfa', $$select app.set_account_blocked('r-eig', false)$$),
  '00000',
  'setup: r-eig unblocked again'
);
select lives_ok(
  $$select app.assign_role('r-eig', 'user')$$,
  'rollenregister/AC-7: with a countable admin added demoting owner to user does succeed'
);
select lives_ok($$select app.assign_role('r-eig', 'owner')$$, 'setup: r-eig owner again');
select lives_ok(
  $$select app.register_role('owner', false)$$,
  'rollenregister/AC-8: with a countable admin added register_role(owner, false) succeeds'
);
select results_eq(
  $$select beheer from app.roles where name = 'owner'$$,
  $$values (false)$$,
  'rollenregister/AC-8: beheer of owner is now false'
);

-- ===== rollenregister/AC-16: the beheer flag decides is_mfa_admin and the account functions =====
select is(
  pg_temp.scalar_as('app_authenticated', 'r-eig', 'mfa', $$select app.is_mfa_admin()$$),
  'false',
  'rollenregister/AC-16: owner loses beheer: an mfa session is no longer an admin (is_mfa_admin false)'
);
select is(
  left(pg_temp.attempt_as('app_authenticated', 'r-eig', 'mfa', $$select app.assign_role('r-usr', 'user')$$), 5),
  '42501',
  'rollenregister/AC-16: owner without beheer: app.assign_role gives 42501 even with an mfa session'
);
select is(
  pg_temp.scalar_as('app_authenticated', 'r-eig', 'mfa', $$select count(*) from app.audit_log$$),
  '0',
  'rollenregister/AC-16: owner without beheer: app.audit_log stays empty even with an mfa session'
);
select lives_ok($$select app.register_role('owner', true)$$, 'rollenregister/AC-16: owner gets beheer again');
select is(
  pg_temp.scalar_as('app_authenticated', 'r-eig', 'mfa', $$select app.is_mfa_admin()$$),
  'true',
  'rollenregister/AC-16: owner with beheer and an mfa session is is_mfa_admin'
);
select lives_ok($$select app.register_role('planner', true)$$, 'rollenregister/AC-16: planner gets beheer');
select is(
  pg_temp.scalar_as('app_authenticated', 'r-pl', 'mfa', $$select app.is_mfa_admin()$$),
  'true',
  'rollenregister/AC-16: planner with beheer and an mfa session is is_mfa_admin'
);
select is(
  pg_temp.scalar_as('app_authenticated', 'r-pl', 'password', $$select app.is_mfa_admin()$$),
  'false',
  'rollenregister/AC-16: planner with beheer but without mfa is not is_mfa_admin'
);
select lives_ok($$select app.register_role('planner', false)$$, 'rollenregister/AC-16: planner loses beheer again');

-- ===== rollenregister/AC-3: owner with password =====
select is(
  pg_temp.scalar_as('app_authenticated', 'r-eig', 'password', $$select app.is_mfa_admin()$$),
  'false',
  'rollenregister/AC-3: owner with a password session: app.is_mfa_admin() is false'
);
select is(
  pg_temp.scalar_as('app_authenticated', 'r-eig', 'mfa', $$select app.is_mfa_admin()$$),
  'true',
  'rollenregister/AC-3: owner with an mfa session: app.is_mfa_admin() is true'
);
-- Until here r-dea is deactivated, and a deactivated account is no admin (rollenregister/AC-18).
update better_auth."user" set deactivated_at = null where id = 'r-dea';
select is(
  pg_temp.scalar_as('app_authenticated', 'r-dea', 'mfa', $$select app.is_mfa_admin()$$),
  'true',
  'rollenregister/AC-3: supervisor (beheer) with an mfa session: app.is_mfa_admin() is true'
);
select is(
  pg_temp.scalar_as('app_authenticated', 'r-adm', 'password', $$select app.is_mfa_admin()$$),
  'false',
  'rollenregister/AC-3: admin with a password session: app.is_mfa_admin() is false'
);
select is(
  left(pg_temp.attempt_as('app_authenticated', 'r-eig', 'password', $$select app.assign_role('r-usr', 'user')$$), 5),
  '42501',
  'rollenregister/AC-3: owner with a password session: app.assign_role gives 42501'
);
select is(
  pg_temp.scalar_as('app_authenticated', 'r-eig', 'password', $$select count(*) from app.accounts$$),
  '0',
  'rollenregister/AC-3: owner with a password session sees nothing in app.accounts'
);

-- ===== rollenregister/AC-4: owner with mfa =====
select is(
  pg_temp.attempt_as('app_authenticated', 'r-eig', 'mfa', $$select app.assign_role('r-usr', 'user')$$),
  '00000',
  'rollenregister/AC-4: owner with mfa: app.assign_role succeeds'
);
select is(
  pg_temp.attempt_as('app_authenticated', 'r-eig', 'mfa', $$select app.set_account_blocked('r-tgt', true)$$),
  '00000',
  'rollenregister/AC-4: owner with mfa: app.set_account_blocked succeeds'
);
select is(
  pg_temp.scalar_as('app_authenticated', 'r-eig', 'mfa', $$select count(*) from app.audit_log where action = 'core.account.block' and target_id = 'r-tgt' and actor_id = 'r-eig'$$),
  '1',
  'rollenregister/AC-4: owner with mfa reads app.audit_log: the block is in it with them as actor'
);
select is(
  pg_temp.scalar_as('app_authenticated', 'r-eig', 'mfa', $$select count(*) > 0 from app.accounts$$),
  'true',
  'rollenregister/AC-4: owner with mfa reads app.accounts'
);
select is(
  pg_temp.attempt_as('app_authenticated', 'r-eig', 'mfa', $$select app.set_account_blocked('r-tgt', false)$$),
  '00000',
  'setup: r-tgt unblocked again'
);

-- ===== rollenregister/AC-5: planner with mfa =====
select is(
  left(pg_temp.attempt_as('app_authenticated', 'r-pl', 'mfa', $$select app.assign_role('r-usr', 'user')$$), 5),
  '42501',
  'rollenregister/AC-5: planner with mfa: app.assign_role gives 42501'
);
select is(
  left(pg_temp.attempt_as('app_authenticated', 'r-pl', 'mfa', $$select app.set_account_blocked('r-tgt', true)$$), 5),
  '42501',
  'rollenregister/AC-5: planner with mfa: app.set_account_blocked gives 42501'
);
select is(
  left(pg_temp.attempt_as('app_authenticated', 'r-pl', 'mfa', $$select app.set_account_deactivated('r-tgt', true)$$), 5),
  '42501',
  'rollenregister/AC-5: planner with mfa: app.set_account_deactivated gives 42501'
);
select is(
  pg_temp.scalar_as('app_authenticated', 'r-pl', 'mfa', $$select count(*) from app.accounts$$),
  '0',
  'rollenregister/AC-5: planner with mfa sees nothing in app.accounts'
);
select is(
  pg_temp.scalar_as('app_authenticated', 'r-pl', 'mfa', $$select count(*) from app.audit_log$$),
  '0',
  'rollenregister/AC-5: planner with mfa sees nothing in app.audit_log'
);
select is(
  pg_temp.scalar($$select blocked_at is null and deactivated_at is null from better_auth."user" where id = 'r-tgt'$$),
  'true',
  'rollenregister/AC-5: the refused functions did not touch r-tgt'
);

-- ===== rollenregister/AC-9: planner beside countable admins =====
select lives_ok(
  $$select app.register_role('planner', false)$$,
  'rollenregister/AC-9: register_role(planner, false) succeeds beside countable admins too'
);
select lives_ok(
  $$select app.register_role('extra', false)$$,
  'rollenregister/AC-9: registering a new role without beheer succeeds beside countable admins'
);
select lives_ok($$select app.unregister_role('extra')$$, 'rollenregister/AC-9: and removing it again without holders');

-- ===== rollenregister/AC-11: who may change the registry, and the CHECK =====
select is(
  left(pg_temp.attempt_as('app_authenticated', 'r-adm', 'mfa', $$select app.register_role('probe', false)$$), 5),
  '42501',
  'rollenregister/AC-11: register_role as app_authenticated (admin with MFA) gives 42501'
);
select is(
  left(pg_temp.attempt_as('app_authenticated', 'r-adm', 'mfa', $$select app.unregister_role('planner')$$), 5),
  '42501',
  'rollenregister/AC-11: unregister_role as app_authenticated (admin with MFA) gives 42501'
);
select is(
  left(pg_temp.attempt_as('app_authenticated', 'r-usr', 'password', $$select app.register_role('probe', false)$$), 5),
  '42501',
  'rollenregister/AC-11: register_role as app_authenticated (user) gives 42501'
);
select is(
  left(pg_temp.attempt($$select app.register_role('user', true)$$), 5),
  '22023',
  'rollenregister/AC-11: register_role(user, ...) gives 22023'
);
select is(
  left(pg_temp.attempt($$select app.register_role('admin', false)$$), 5),
  '22023',
  'rollenregister/AC-11: register_role(admin, ...) gives 22023'
);
select is(
  left(pg_temp.attempt($$select app.unregister_role('user')$$), 5),
  '22023',
  'rollenregister/AC-11: unregister_role(user) gives 22023'
);
select is(
  left(pg_temp.attempt($$select app.unregister_role('admin')$$), 5),
  '22023',
  'rollenregister/AC-11: unregister_role(admin) gives 22023'
);
select is(
  left(pg_temp.attempt($$select app.register_role('Baas', false)$$), 5),
  '23514',
  'rollenregister/AC-11: a name with a capital letter (Baas) fails the CHECK (23514)'
);
select is(
  left(pg_temp.attempt($$select app.register_role(repeat('a', 33), false)$$), 5),
  '23514',
  'rollenregister/AC-11: a name of 33 characters fails the CHECK (23514)'
);
select lives_ok(
  $$select app.register_role(repeat('a', 32), false)$$,
  'rollenregister/AC-11: a name of exactly 32 characters is allowed'
);
select lives_ok($$select app.unregister_role(repeat('a', 32))$$, 'setup: the role of 32 characters removed again');
select is(
  left(pg_temp.attempt($$select app.register_role('1boss', false)$$), 5),
  '23514',
  'rollenregister/AC-11: a name that starts with a digit fails the CHECK (23514)'
);
select is(
  left(pg_temp.attempt($$update app.roles set beheer = false where name = 'admin'$$), 5),
  '23514',
  'rollenregister/AC-11: app_migrator cannot make admin without beheer (CHECK)'
);
select is(
  left(pg_temp.attempt($$update app.roles set beheer = true where name = 'user'$$), 5),
  '23514',
  'rollenregister/AC-11: app_migrator cannot give user beheer (CHECK)'
);
select is(
  pg_temp.scalar($$with d as (delete from app.roles where name = 'admin' returning 1) select count(*) from d$$),
  '0',
  'rollenregister/AC-11: a delete of admin by app_migrator touches 0 rows'
);
select results_eq(
  $$select name, beheer from app.roles where name in ('user', 'admin') order by name$$,
  $$values ('admin', true), ('user', false)$$,
  'rollenregister/AC-11: the base roles are unchanged after all these attempts'
);

-- ===== rollenregister/AC-12: the FK =====
select is(
  left(pg_temp.attempt($$select app.assign_role('r-usr', 'boss')$$), 5),
  '23503',
  'rollenregister/AC-12: assign_role with a role that is not in app.roles gives 23503'
);
select is(
  left(pg_temp.attempt($$select app.unregister_role('planner')$$), 5),
  '23503',
  'rollenregister/AC-12: unregister_role of a role with holders (r-pl) gives 23503'
);
select results_eq(
  $$select ur.role from public.user_roles ur where ur.user_id = 'r-pl'$$,
  $$values ('planner')$$,
  'rollenregister/AC-12: the holder of the role is left alone after the refused unregister_role'
);

-- ===== rollenregister/AC-17: assert_roles_registered =====
select is(
  pg_temp.attempt($$select app.assert_roles_registered()$$),
  '00000',
  'rollenregister/AC-17: without a row with an unknown role app.assert_roles_registered() succeeds'
);
select alike(
  pg_temp.assert_with_unregistered_row(),
  'P0001|registreer eerst rol boss%',
  'rollenregister/AC-17: with the FK gone and a row with role boss, assert_roles_registered gives P0001 with the message that names role boss'
);
select results_eq(
  $$select count(*)::integer from pg_catalog.pg_constraint where conname = 'user_roles_role_fkey' and conrelid = 'public.user_roles'::regclass$$,
  $$values (1)$$,
  'rollenregister/AC-17: the test transaction rolled back the FK and the row with role boss'
);
select is(
  pg_temp.scalar($$select count(*) from public.user_roles where role = 'boss'$$),
  '0',
  'rollenregister/AC-17: no row with role boss is left in user_roles'
);

select * from finish();
rollback;
