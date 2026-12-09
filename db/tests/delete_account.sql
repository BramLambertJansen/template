-- app.delete_account(p_user_id text) (spec privacy, deel C: privacy/AC-17; ADR 0051 point 11): the refusal without an
-- MFA admin (42501), the privileges, the definer requirements (R-DB-09), the allowlist of app_definer on better_auth
-- and the behaviour in the database (NOT_FOUND, OWN_ACCOUNT, verification rows of every form, cascade, one audit row).
-- All in one rolled-back transaction. Everything that touches the new function is in a helper that catches errors, or
-- is text in an assert, so a missing migration shows up as a failing assert and not as an aborted script. The helpers
-- switch role per call (like the test kit); pgTAP itself never runs as app_definer or app_authenticated.
begin;
set search_path = tap, public;
select plan(21);

-- Runs app.delete_account as app_authenticated with the set actor and session strength (p_user = '' is no actor):
-- 'ok' or 'sqlstate|message'. The actor is set as set_config with is_local = true, as withUser() sets it.
create function pg_temp.delete_as(p_user text, p_strength text, p_target text) returns text language plpgsql as $$
declare v_result text;
begin
  perform set_config('app.user_id', p_user, true);
  perform set_config('app.session_strength', p_strength, true);
  set local role app_authenticated;
  begin
    perform app.delete_account(p_target);
    v_result := 'ok';
  exception when others then
    v_result := sqlstate || '|' || sqlerrm;
  end;
  reset role;
  perform set_config('app.user_id', '', true);
  perform set_config('app.session_strength', '', true);
  return v_result;
end $$;

-- The number of audit rows with this action and this target, as app_definer (policy audit_log_definer_select).
create function pg_temp.audit_count(p_action text, p_target text) returns bigint language plpgsql as $$
declare v_count bigint;
begin
  set local role app_definer;
  select count(*) into v_count from app.audit_log where action = p_action and target_id = p_target;
  reset role;
  return v_count;
end $$;

-- The audit row of a target as jsonb (without time), or 'null'.
create function pg_temp.audit_item(p_action text, p_target text) returns jsonb language plpgsql as $$
declare v_item jsonb;
begin
  set local role app_definer;
  select jsonb_build_object('actor', l.actor_id, 'targetType', l.target_type, 'details', l.details)
    into v_item from app.audit_log l where l.action = p_action and l.target_id = p_target;
  reset role;
  return coalesce(v_item, 'null'::jsonb);
end $$;

-- Test users (better_auth has no RLS; app_migrator is owner). The admin has a credential account, so it counts as
-- admin (app.has_counted_beheer); the target has sessions, TOTP, a mail and verification rows of every form of step 5.
insert into better_auth."user" (id, name, email, "emailVerified") values
  ('del-admin', 'Admin Delete', 'del-admin@test.local', true),
  ('del-ordinary', 'Ordinary User', 'del-ordinary@test.local', true),
  ('del-target', 'Target Delete', 'del-target@test.local', true),
  ('del-other', 'Other Account', 'del-other@test.local', true);
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values
  ('delacc-admin', 'del-admin', 'credential', 'del-admin', 'HASH-A', now(), now()),
  ('delacc-target', 'del-target', 'credential', 'del-target', 'HASH-D', now(), now());
insert into better_auth."twoFactor" (id, secret, "backupCodes", "userId", verified) values
  ('deltf-target', 'TOTP-D', 'BACKUP-D', 'del-target', true);
do $$ begin
  perform app.assign_role('del-admin', 'admin');
  perform app.assign_role('del-ordinary', 'user');
  perform app.assign_role('del-target', 'user');
  perform app.assign_role('del-other', 'user');
end $$;
insert into better_auth.session (id, "expiresAt", token, "createdAt", "updatedAt", "userId") values
  ('delses-1', now() + interval '1 day', 'DEL-TOKEN-1', now(), now(), 'del-target'),
  ('delses-2', now() + interval '1 day', 'DEL-TOKEN-2', now(), now(), 'del-target');
insert into app.mail_outbox (kind, user_id, recipient) values ('core.invitation', 'del-target', null);
-- The target's three forms, and three rows that must stay: a non-JSON value, a JSON array, another's lifecycle row.
insert into better_auth.verification (id, identifier, value, "expiresAt") values
  ('delver-1', 'reset-password:tok-del', 'del-target', now() + interval '1 hour'),
  ('delver-2', '2fa-challenge-del', 'del-target', now() + interval '1 hour'),
  ('delver-3', 'lifecycle:2fa-challenge-del', '{"userId": "del-target", "sessionVersion": 1}', now() + interval '1 hour'),
  ('delver-4', 'stays-not-json', 'no json value of del-other', now() + interval '1 hour'),
  ('delver-5', 'stays-array', '["del-target", "userId"]', now() + interval '1 hour'),
  ('delver-6', 'lifecycle:2fa-other-del', '{"userId": "del-other", "sessionVersion": 1}', now() + interval '1 hour');

-- ===== privacy/AC-17: existence, definer requirements, privileges =====
select ok(to_regprocedure('app.delete_account(text)') is not null, 'app.delete_account: the function exists (privacy/AC-17)');
select results_eq(
  $$select p.prosecdef, p.proowner::regrole::text, p.proconfig @> array['search_path=""'], p.prorettype::regtype::text
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.delete_account(text)')$$,
  $$values (true, 'app_definer', true, 'void')$$,
  'app.delete_account: security definer, owner app_definer, search_path empty, returns void (R-DB-09)'
);
select ok(
  exists (select 1 from pg_catalog.pg_proc where oid = to_regprocedure('app.delete_account(text)'))
  and not exists (
    select 1 from pg_catalog.pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = to_regprocedure('app.delete_account(text)') and a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ),
  'app.delete_account: public has no execute (privacy/AC-17)'
);
select ok(
  coalesce(not has_function_privilege('app_jobs', to_regprocedure('app.delete_account(text)'), 'execute'), false),
  'app.delete_account: app_jobs has no execute (privacy/AC-17)'
);
select ok(
  coalesce(not has_function_privilege('api_user', to_regprocedure('app.delete_account(text)'), 'execute'), false)
  and coalesce(not has_function_privilege('auth_service', to_regprocedure('app.delete_account(text)'), 'execute'), false),
  'app.delete_account: api_user and auth_service have no execute (privacy/AC-17)'
);
select ok(
  coalesce(has_function_privilege('app_authenticated', to_regprocedure('app.delete_account(text)'), 'execute'), false),
  'app.delete_account: app_authenticated has execute (privacy/AC-17)'
);

-- ===== privacy/AC-17: without app.is_mfa_admin() the function gives 42501 (step 1, before any other check) =====
select is(
  left(pg_temp.delete_as('', 'password', 'del-target'), 5),
  '42501',
  'app.delete_account: without an actor gives sqlstate 42501 (privacy/AC-17)'
);
select is(
  left(pg_temp.delete_as('del-admin', 'password', 'del-target'), 5),
  '42501',
  'app.delete_account: an admin with a password session (without MFA) gives sqlstate 42501 (privacy/AC-17)'
);
select is(
  left(pg_temp.delete_as('del-ordinary', 'mfa', 'del-target'), 5),
  '42501',
  'app.delete_account: an ordinary user, even with an MFA session, gives sqlstate 42501 (privacy/AC-17)'
);

-- ===== privacy/AC-17: the allowlist of app_definer on better_auth is extended exactly =====
select ok(
  coalesce(has_table_privilege('app_definer', 'better_auth."user"', 'DELETE'), false),
  'app_definer: delete on better_auth.user (allowlist, ADR 0051 Consequences; privacy/AC-17)'
);
select ok(
  coalesce(has_table_privilege('app_definer', 'better_auth.verification', 'DELETE'), false),
  'app_definer: delete on better_auth.verification (allowlist, ADR 0051 Consequences; privacy/AC-17)'
);
select ok(
  coalesce(has_column_privilege('app_definer', 'better_auth.verification', 'value', 'SELECT'), false),
  'app_definer: select on better_auth.verification.value (allowlist, ADR 0051 Consequences; privacy/AC-17)'
);
select ok(
  coalesce(not has_column_privilege('app_definer', 'better_auth.verification', 'identifier', 'SELECT'), false),
  'app_definer: no select on better_auth.verification.identifier, not through a table privilege either (R-DB-14; privacy/AC-17)'
);

-- ===== Refusals from the database: no change and no audit row (privacy/AC-14) =====
select is(
  pg_temp.delete_as('del-admin', 'mfa', 'del-admin'),
  'P0001|OWN_ACCOUNT',
  'app.delete_account: the own ID gives OWN_ACCOUNT (privacy/AC-14)'
);
select is(
  pg_temp.delete_as('del-admin', 'mfa', 'does-not-exist'),
  'P0001|NOT_FOUND',
  'app.delete_account: an unknown ID gives NOT_FOUND (privacy/AC-14)'
);
select is(
  pg_temp.audit_count('core.account.delete', 'del-admin') + pg_temp.audit_count('core.account.delete', 'does-not-exist'),
  0::bigint,
  'app.delete_account: a refused deletion writes no audit row (privacy/AC-14)'
);

-- ===== The behaviour: an admin with MFA deletes the target (privacy/AC-11) =====
select is(
  pg_temp.delete_as('del-admin', 'mfa', 'del-target'),
  'ok',
  'app.delete_account: an admin with MFA deletes another account (privacy/AC-11)'
);
select results_eq(
  $$select
      (select count(*) from better_auth."user" where id = 'del-target')
      + (select count(*) from better_auth.session where "userId" = 'del-target')
      + (select count(*) from better_auth.account where "userId" = 'del-target')
      + (select count(*) from better_auth."twoFactor" where "userId" = 'del-target')
      + (select count(*) from public.user_roles where user_id = 'del-target')
      + (select count(*) from app.mail_outbox where user_id = 'del-target')$$,
  $$values (0::bigint)$$,
  'app.delete_account: user, sessions, accounts, twoFactor, role and mails of the target are gone (cascade; privacy/AC-11)'
);
select results_eq(
  $$select count(*) from better_auth.verification where identifier in ('reset-password:tok-del', '2fa-challenge-del', 'lifecycle:2fa-challenge-del')$$,
  $$values (0::bigint)$$,
  'app.delete_account: the verification rows reset-password, 2fa and lifecycle of the target are gone (privacy/AC-11)'
);
select results_eq(
  $$select identifier from better_auth.verification where identifier like 'stays-%' or identifier like 'lifecycle:2fa-other-%' order by identifier$$,
  $$values ('lifecycle:2fa-other-del'), ('stays-array'), ('stays-not-json')$$,
  'app.delete_account: a non-JSON value, a JSON array and the lifecycle row of another account stay (privacy/AC-11)'
);
select is(
  pg_temp.audit_item('core.account.delete', 'del-target'),
  '{"actor": "del-admin", "targetType": "account", "details": {}}'::jsonb,
  'app.delete_account: exactly one core.account.delete audit row with the old ID as target and details {} (privacy/AC-11)'
);

select * from finish();
rollback;
