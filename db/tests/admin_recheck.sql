-- A blocked or deactivated account is no admin (spec rollenregister, ticket 35: rollenregister/AC-18):
-- app.is_mfa_admin() and every caller of it that the AC names. No new function, policy or grant, so only behaviour is
-- asserted. Every call runs in a subtransaction that is rolled back, so a call that wrongly succeeds shows up in its own
-- assert and does not change what the next one sees. pgTAP runs on a fresh, account-free database and switches to
-- app_authenticated per call only. Everything in one transaction that rolls back.
begin;
set search_path = tap, public;
select plan(29);

-- Runs a statement as app_authenticated with this actor and an mfa session: '00000' (succeeded) or the sqlstate.
create function pg_temp.code_as(p_user text, p_sql text) returns text language plpgsql as $$
declare v_result text;
begin
  begin
    perform set_config('app.user_id', p_user, true);
    perform set_config('app.session_strength', 'mfa', true);
    set local role app_authenticated;
    execute p_sql;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when others then
    v_result := case when sqlstate = 'ZZ001' then '00000' else sqlstate end;
  end;
  return v_result;
end $$;

-- The same for a query with one value; an error gives 'ERROR sqlstate|message'.
create function pg_temp.value_as(p_user text, p_sql text) returns text language plpgsql as $$
declare v_result text;
begin
  begin
    perform set_config('app.user_id', p_user, true);
    perform set_config('app.session_strength', 'mfa', true);
    set local role app_authenticated;
    execute p_sql into v_result;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when others then
    if sqlstate <> 'ZZ001' then v_result := 'ERROR ' || sqlstate || '|' || sqlerrm; end if;
  end;
  return v_result;
end $$;

-- ar-keeper stays a counted admin, so blocking and deactivating the two actors never runs into LAST_ADMIN.
insert into better_auth."user" (id, name, email, "emailVerified") values
  ('ar-keeper', 'Keeper', 'ar-keeper@test.local', true),
  ('ar-blocked', 'Blocked Admin', 'ar-blocked@test.local', true),
  ('ar-deact', 'Deactivated Admin', 'ar-deact@test.local', true),
  ('ar-target', 'Target', 'ar-target@test.local', true),
  ('ar-invited', 'Invited', 'ar-invited@test.local', false);
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values
  ('aracc-1', 'ar-keeper', 'credential', 'ar-keeper', 'hash', now(), now()),
  ('aracc-2', 'ar-blocked', 'credential', 'ar-blocked', 'hash', now(), now()),
  ('aracc-3', 'ar-deact', 'credential', 'ar-deact', 'hash', now(), now()),
  ('aracc-4', 'ar-target', 'credential', 'ar-target', 'hash', now(), now());
do $$ begin
  perform app.assign_role('ar-keeper', 'admin');
  perform app.assign_role('ar-blocked', 'admin');
  perform app.assign_role('ar-deact', 'admin');
  perform app.assign_role('ar-target', 'user');
  perform app.assign_role('ar-invited', 'user');
end $$;

select is(
  pg_temp.value_as('ar-keeper', 'select ((select count(*) from app.accounts) > 0 and (select count(*) from app.audit_log) > 0)::text'),
  'true',
  'rollenregister/AC-18: precondition: a valid admin reads rows from app.accounts and app.audit_log'
);

-- ===== Blocked =====
select is(pg_temp.value_as('ar-blocked', 'select app.is_mfa_admin()::text'), 'true', 'rollenregister/AC-18: before blocking the actor is an admin');
update better_auth."user" set blocked_at = now() where id = 'ar-blocked';

select is(pg_temp.value_as('ar-blocked', 'select app.is_mfa_admin()::text'), 'false', 'rollenregister/AC-18: blocked: app.is_mfa_admin() is false');
select is(pg_temp.code_as('ar-blocked', $$select app.assign_role('ar-target', 'admin')$$), '42501', 'rollenregister/AC-18: blocked: app.assign_role gives 42501');
select is(pg_temp.code_as('ar-blocked', $$select app.set_account_blocked('ar-target', true)$$), '42501', 'rollenregister/AC-18: blocked: app.set_account_blocked gives 42501');
select is(pg_temp.code_as('ar-blocked', $$select app.set_account_blocked('ar-blocked', false)$$), '42501', 'rollenregister/AC-18: blocked: unblocking themself gives 42501');
select is(pg_temp.code_as('ar-blocked', $$select app.set_account_deactivated('ar-target', true)$$), '42501', 'rollenregister/AC-18: blocked: app.set_account_deactivated gives 42501');
select is(pg_temp.code_as('ar-blocked', $$select app.delete_account('ar-target')$$), '42501', 'rollenregister/AC-18: blocked: app.delete_account gives 42501');
select is(pg_temp.code_as('ar-blocked', $$select app.audit_account_action('core.account.invite', 'ar-target')$$), '42501', 'rollenregister/AC-18: blocked: app.audit_account_action gives 42501');
select is(pg_temp.code_as('ar-blocked', $$select app.enqueue_mail('core.invitation', 'ar-invited')$$), '42501', 'rollenregister/AC-18: blocked: app.enqueue_mail(core.invitation) gives 42501');
select is(pg_temp.code_as('ar-blocked', $$select app.set_integration_enabled('ar-switch', true)$$), '42501', 'rollenregister/AC-18: blocked: app.set_integration_enabled gives 42501');
select is(pg_temp.value_as('ar-blocked', 'select count(*)::text from app.accounts'), '0', 'rollenregister/AC-18: blocked: no rows from app.accounts');
select is(pg_temp.value_as('ar-blocked', 'select count(*)::text from app.audit_log'), '0', 'rollenregister/AC-18: blocked: no rows from app.audit_log');
select is(pg_temp.value_as('ar-blocked', $$select string_agg(user_id, ',' order by user_id) from public.user_roles$$), 'ar-blocked', 'rollenregister/AC-18: blocked: in public.user_roles only the own row');

update better_auth."user" set blocked_at = null where id = 'ar-blocked';
select is(pg_temp.value_as('ar-blocked', 'select app.is_mfa_admin()::text'), 'true', 'rollenregister/AC-18: after unblocking app.is_mfa_admin() is true again');

-- ===== Deactivated =====
select is(pg_temp.value_as('ar-deact', 'select app.is_mfa_admin()::text'), 'true', 'rollenregister/AC-18: before deactivating the actor is an admin');
update better_auth."user" set deactivated_at = now() where id = 'ar-deact';

select is(pg_temp.value_as('ar-deact', 'select app.is_mfa_admin()::text'), 'false', 'rollenregister/AC-18: deactivated: app.is_mfa_admin() is false');
select is(pg_temp.code_as('ar-deact', $$select app.assign_role('ar-target', 'admin')$$), '42501', 'rollenregister/AC-18: deactivated: app.assign_role gives 42501');
select is(pg_temp.code_as('ar-deact', $$select app.set_account_blocked('ar-target', true)$$), '42501', 'rollenregister/AC-18: deactivated: app.set_account_blocked gives 42501');
select is(pg_temp.code_as('ar-deact', $$select app.set_account_blocked('ar-deact', false)$$), '42501', 'rollenregister/AC-18: deactivated: unblocking themself gives 42501');
select is(pg_temp.code_as('ar-deact', $$select app.set_account_deactivated('ar-target', true)$$), '42501', 'rollenregister/AC-18: deactivated: app.set_account_deactivated gives 42501');
select is(pg_temp.code_as('ar-deact', $$select app.delete_account('ar-target')$$), '42501', 'rollenregister/AC-18: deactivated: app.delete_account gives 42501');
select is(pg_temp.code_as('ar-deact', $$select app.audit_account_action('core.account.invite', 'ar-target')$$), '42501', 'rollenregister/AC-18: deactivated: app.audit_account_action gives 42501');
select is(pg_temp.code_as('ar-deact', $$select app.enqueue_mail('core.invitation', 'ar-invited')$$), '42501', 'rollenregister/AC-18: deactivated: app.enqueue_mail(core.invitation) gives 42501');
select is(pg_temp.code_as('ar-deact', $$select app.set_integration_enabled('ar-switch', true)$$), '42501', 'rollenregister/AC-18: deactivated: app.set_integration_enabled gives 42501');
select is(pg_temp.value_as('ar-deact', 'select count(*)::text from app.accounts'), '0', 'rollenregister/AC-18: deactivated: no rows from app.accounts');
select is(pg_temp.value_as('ar-deact', 'select count(*)::text from app.audit_log'), '0', 'rollenregister/AC-18: deactivated: no rows from app.audit_log');
select is(pg_temp.value_as('ar-deact', $$select string_agg(user_id, ',' order by user_id) from public.user_roles$$), 'ar-deact', 'rollenregister/AC-18: deactivated: in public.user_roles only the own row');

update better_auth."user" set deactivated_at = null where id = 'ar-deact';
select is(pg_temp.value_as('ar-deact', 'select app.is_mfa_admin()::text'), 'true', 'rollenregister/AC-18: after reactivating app.is_mfa_admin() is true again');

select * from finish();
rollback;
