-- app.audit_second_factor_reset (spec accountbeheer, accounts/AC-37): the audit row that the emergency commands
-- admin:create and account:recover write when they clear the second factor. Only app_migrator without an actor. Another session_user cannot
-- be tested here (no superuser); the missing execute rights cover it. All in one rolled-back transaction. A missing
-- function shows up as failing asserts, not as an aborted script.
begin;
set search_path = tap, public;
select plan(10);

-- Sets the actor as withUser() sets it (set_config with is_local = true); empty values are a script.
create procedure pg_temp.act(p_user text, p_strength text, p_request text) language sql as $$
  select set_config('app.user_id', p_user, true),
         set_config('app.session_strength', p_strength, true),
         set_config('app.request_id', p_request, true)
$$;

-- Calls the function as app_migrator for p_user_id and returns '00000' or 'sqlstate|message'.
create function pg_temp.reset_for(p_user_id text) returns text language plpgsql as $$
begin
  execute 'select app.audit_second_factor_reset($1)' using p_user_id;
  return '00000';
exception when others then
  return sqlstate || '|' || sqlerrm;
end $$;

create function pg_temp.reset_rows() returns integer language sql as $$
  select count(*)::integer from app.audit_log where action = 'core.account.reset_mfa'
$$;

insert into better_auth."user" (id, name, email, "emailVerified") values
  ('sfr-admin', 'Admin', 'sfr-admin@test.local', true),
  ('sfr-user', 'User', 'sfr-user@test.local', true),
  ('sfr-target', 'Target', 'sfr-target@test.local', true);
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values
  ('sfracc-1', 'sfr-admin', 'credential', 'sfr-admin', 'hash', now(), now());
do $$ begin
  perform app.assign_role('sfr-admin', 'admin');
  perform app.assign_role('sfr-user', 'user');
end $$;

select results_eq(
  $$select p.proowner::regrole::text, p.prosecdef, p.proconfig @> array['search_path=""'], p.prorettype::regtype::text
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.audit_second_factor_reset(text)')$$,
  $$values ('app_definer', true, true, 'void')$$,
  'accounts/AC-37: app.audit_second_factor_reset is security definer of app_definer with an empty search_path'
);

create temp table before_call as select pg_temp.reset_rows() as n;
call pg_temp.act('', '', '');
select is(pg_temp.reset_for('sfr-target'), '00000', 'accounts/AC-37: app_migrator without an actor may call it');
select results_eq(
  $$select actor_id, db_role, action, target_type, target_id, request_id, details::text
    from app.audit_log where target_id = 'sfr-target'$$,
  $$values (null::text, 'app_migrator', 'core.account.reset_mfa', 'account', 'sfr-target', null::text, '{}')$$,
  'accounts/AC-37: it writes exactly one row, without actor and request id and with empty details'
);
select is(pg_temp.reset_rows() - (select n from before_call), 1, 'accounts/AC-37: and no other row');

call pg_temp.act('sfr-user', 'password', 'req-sfr-1');
select is(pg_temp.reset_for('sfr-target'), '42501|FORBIDDEN', 'accounts/AC-37: with a user as actor it fails with 42501');
call pg_temp.act('sfr-admin', 'mfa', 'req-sfr-2');
select is(pg_temp.reset_for('sfr-target'), '42501|FORBIDDEN', 'accounts/AC-37: with an admin with MFA as actor too');
select is(pg_temp.reset_for('sfr-nobody'), '42501|FORBIDDEN', 'accounts/AC-37: the actor is checked before the account');

call pg_temp.act('', '', '');
select results_eq(
  $$select split_part(pg_temp.reset_for('sfr-nobody'), '|', 2), split_part(pg_temp.reset_for(null), '|', 2)$$,
  $$values ('NOT_FOUND', 'NOT_FOUND')$$,
  'accounts/AC-37: an unknown or null ID fails with NOT_FOUND'
);
select is(pg_temp.reset_rows() - (select n from before_call), 1, 'accounts/AC-37: no refused call wrote a row');

select results_eq(
  $$select r.rolname, pg_catalog.has_function_privilege(r.rolname, to_regprocedure('app.audit_second_factor_reset(text)'), 'execute')
    from (values ('api_user'), ('app_authenticated'), ('app_jobs'), ('auth_service'), ('public')) r (rolname)
    order by r.rolname collate "C"$$,
  $$values ('api_user', false), ('app_authenticated', false), ('app_jobs', false), ('auth_service', false), ('public', false)$$,
  'accounts/AC-37: no API role, app_jobs or PUBLIC may execute it'
);

select * from finish();
rollback;
