begin;
set search_path = tap, public;
select plan(48);

insert into better_auth."user" (id, name, email, "emailVerified") values
  ('lc-admin', 'Admin', 'lc-admin@test.local', true),
  ('lc-admin2', 'Second admin', 'lc-admin2@test.local', true),
  ('lc-user', 'User', 'lc-user@test.local', true),
  ('lc-invited', 'Invited', 'lc-invited@test.local', false),
  ('lc-invadmin', 'Invited admin', 'lc-invadmin@test.local', false);
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "updatedAt") values
  ('lc-credential1', 'lc-admin', 'credential', 'lc-admin', 'hash', now()),
  ('lc-credential2', 'lc-admin2', 'credential', 'lc-admin2', 'hash', now()),
  ('lc-credential3', 'lc-user', 'credential', 'lc-user', 'hash', now());
select app.assign_role('lc-admin', 'admin');
select app.assign_role('lc-admin2', 'admin');
select app.assign_role('lc-user', 'user');
select app.assign_role('lc-invited', 'user');
select app.assign_role('lc-invadmin', 'admin');

select results_eq(
  $$select last_login_at is null, deactivated_at is null, session_version from better_auth."user" where id = 'lc-user'$$,
  $$values (true, true, 0)$$,
  'account lifecycle: existing and new accounts start without an invented login or deactivation'
);
insert into better_auth.session (id, "expiresAt", token, "updatedAt", "userId")
  values ('lc-session', now() + interval '1 hour', 'lc-token', now(), 'lc-user');
select results_eq(
  $$select session_version from better_auth.session where id = 'lc-session'$$,
  $$values (0)$$,
  'account lifecycle: a session starts at version zero'
);
select results_eq(
  $$select p.proowner::regrole::text, p.prosecdef, p.proconfig @> array['search_path=""'], p.prorettype::regtype::text
    from pg_catalog.pg_proc p where p.oid = 'app.set_account_deactivated(text, boolean)'::regprocedure$$,
  $$values ('app_definer', true, true, 'void')$$,
  'app.set_account_deactivated: security definer with empty search_path and the right owner'
);
select results_eq(
  $$select pg_catalog.has_function_privilege('app_authenticated', 'app.set_account_deactivated(text, boolean)', 'execute'),
           pg_catalog.has_function_privilege('api_user', 'app.set_account_deactivated(text, boolean)', 'execute'),
           pg_catalog.has_function_privilege('auth_service', 'app.set_account_deactivated(text, boolean)', 'execute'),
           pg_catalog.has_function_privilege('public', 'app.set_account_deactivated(text, boolean)', 'execute')$$,
  $$values (true, false, false, false)$$,
  'app.set_account_deactivated: execute exclusively for app_authenticated'
);
select results_eq(
  $$select pg_catalog.has_column_privilege('app_definer', 'better_auth."user"', 'last_login_at', 'select'),
           pg_catalog.has_column_privilege('app_definer', 'better_auth."user"', 'last_login_at', 'update'),
           pg_catalog.has_column_privilege('app_definer', 'better_auth."user"', 'deactivated_at', 'update'),
           pg_catalog.has_column_privilege('app_definer', 'better_auth."user"', 'session_version', 'update'),
           pg_catalog.has_table_privilege('app_definer', 'better_auth.session', 'select, update, delete')$$,
  $$values (true, false, true, true, false)$$,
  'account lifecycle: minimal column rights without login write or session access for app_definer'
);

update better_auth."user" set last_login_at = timestamptz '2026-10-20 10:00:00+00' where id = 'lc-user';
set local role app_authenticated;
do $$ begin
  perform set_config('app.user_id', 'lc-admin', true);
  perform set_config('app.session_strength', 'mfa', true);
  perform set_config('app.request_id', 'lc-request', true);
end $$;

select throws_ok($$select app.set_account_deactivated('onbekend', true)$$, 'P0001', 'NOT_FOUND', 'deactivate: unknown account');
select throws_ok($$select app.set_account_deactivated('onbekend', false)$$, 'P0001', 'NOT_FOUND', 'activate: unknown account');
select throws_ok($$select app.set_account_deactivated('lc-admin', true)$$, 'P0001', 'OWN_ACCOUNT', 'deactivate: own account forbidden');
select throws_ok($$select app.set_account_deactivated('lc-invited', true)$$, 'P0001', 'ACCOUNT_INVITED', 'deactivate: an invitation stays with invitation management');
select throws_ok($$select app.set_account_deactivated('lc-invited', false)$$, 'P0001', 'ACCOUNT_INVITED', 'activate: an invitation stays with invitation management');
select lives_ok($$select app.set_account_deactivated('lc-user', true)$$, 'deactivate: an admin with MFA disables another account');
select results_eq(
  $$select status, deactivated_at is not null, blocked_at is null, last_login_at
    from app.accounts where id = 'lc-user'$$,
  $$values ('deactivated', true, true, timestamptz '2026-10-20 10:00:00+00')$$,
  'app.accounts: deactivation visible and the last login is kept'
);
select lives_ok($$select app.set_account_deactivated('lc-user', true)$$, 'deactivate: a repeat is idempotent');
select results_eq(
  $$select count(*)::integer from app.audit_log where target_id = 'lc-user' and action = 'core.account.deactivate'$$,
  $$values (1)$$,
  'deactivate: a repeat writes no second audit row'
);
select results_eq(
  $$select actor_id, target_type, request_id from app.audit_log
    where target_id = 'lc-user' and action = 'core.account.deactivate'$$,
  $$values ('lc-admin', 'account', 'lc-request')$$,
  'deactivate: the audit holds actor, target and request in the same transaction'
);
reset role;
select results_eq(
  $$select session_version from better_auth."user" where id = 'lc-user'$$,
  $$values (1)$$,
  'deactivate: the version rises exactly once, also on a repeat'
);
update better_auth."user" set deactivated_at = timestamptz '2020-01-01 00:00:00+00' where id = 'lc-user';
set local role app_authenticated;
select lives_ok($$select app.set_account_deactivated('lc-user', true)$$, 'deactivate: once more stays a no-op');
select results_eq(
  $$select deactivated_at from app.accounts where id = 'lc-user'$$,
  $$values (timestamptz '2020-01-01 00:00:00+00')$$,
  'deactivate: the original deactivation time is kept'
);
select lives_ok($$select app.set_account_blocked('lc-user', true)$$, 'block: possible beside deactivation');
select results_eq(
  $$select status, deactivated_at is not null, blocked_at is not null from app.accounts where id = 'lc-user'$$,
  $$values ('blocked', true, true)$$,
  'app.accounts: block and deactivation are both visible, the block has status priority'
);
select lives_ok($$select app.set_account_blocked('lc-user', true)$$, 'block: a repeat stays idempotent');
select lives_ok($$select app.set_account_deactivated('lc-user', false)$$, 'activate: lift the deactivation separately');
select results_eq(
  $$select status, deactivated_at is null, blocked_at is not null from app.accounts where id = 'lc-user'$$,
  $$values ('blocked', true, true)$$,
  'activate: the block stays'
);
select lives_ok($$select app.set_account_deactivated('lc-user', false)$$, 'activate: a repeat is idempotent');
select results_eq(
  $$select count(*)::integer from app.audit_log where target_id = 'lc-user' and action = 'core.account.activate'$$,
  $$values (1)$$,
  'activate: only a real change gets an audit row'
);
reset role;
select results_eq(
  $$select session_version from better_auth."user" where id = 'lc-user'$$,
  $$values (2)$$,
  'activate: the session version stays at two after blocking and restoring'
);
set local role app_authenticated;
select lives_ok($$select app.set_account_deactivated('lc-user', true)$$, 'deactivate: again beside a block');
select lives_ok($$select app.set_account_blocked('lc-user', false)$$, 'unblock: lift the block separately');
select results_eq(
  $$select status, deactivated_at is not null, blocked_at is null from app.accounts where id = 'lc-user'$$,
  $$values ('deactivated', true, true)$$,
  'unblock: the deactivation stays'
);
select lives_ok($$select app.set_account_deactivated('lc-user', false)$$, 'activate: both measures are now lifted');
select results_eq(
  $$select status, last_login_at from app.accounts where id = 'lc-user'$$,
  $$values ('active', timestamptz '2026-10-20 10:00:00+00')$$,
  'restore: account active, last login kept'
);
reset role;
select results_eq(
  $$select u.session_version, s.session_version from better_auth."user" u
    join better_auth.session s on s."userId" = u.id where s.id = 'lc-session'$$,
  $$values (3, 0)$$,
  'restore: an old session version is never brought level with the restored account'
);
set local role app_authenticated;
do $$ begin perform set_config('app.user_id', 'lc-user', true); end $$;
select throws_ok($$select app.set_account_deactivated('lc-admin2', true)$$, '42501', null, 'deactivate: an ordinary user refused');
select throws_ok($$select app.set_account_deactivated('lc-user', false)$$, '42501', null, 'activate: an ordinary user refused');
select throws_ok($$select app.set_account_deactivated('onbekend', true)$$, '42501', null, 'deactivate: permissions before existence');
select is((select count(*)::integer from app.accounts), 0, 'app.accounts: an ordinary user does not see the new fields either');
do $$ begin perform set_config('app.user_id', 'lc-admin', true); perform set_config('app.session_strength', 'password', true); end $$;
select throws_ok($$select app.set_account_deactivated('lc-user', true)$$, '42501', null, 'deactivate: an admin without MFA refused');
select throws_ok($$select app.set_account_deactivated('lc-user', false)$$, '42501', null, 'activate: an admin without MFA refused');
do $$ begin perform set_config('app.user_id', '', true); perform set_config('app.session_strength', 'none', true); end $$;
select throws_ok($$select app.set_account_deactivated('lc-user', true)$$, '42501', null, 'deactivate: refused without an actor');
do $$ begin perform set_config('app.user_id', 'lc-admin', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select lives_ok($$select app.set_account_deactivated('lc-admin2', true)$$, 'last admin: deactivating the second admin is allowed');
do $$ begin perform set_config('app.user_id', 'lc-invadmin', true); end $$;
select throws_ok($$select app.set_account_deactivated('lc-admin', true)$$, 'P0001', 'LAST_ADMIN', 'deactivate: deactivated and invited admins do not count');
select throws_ok($$select app.set_account_blocked('lc-admin', true)$$, 'P0001', 'LAST_ADMIN', 'block: deactivated and invited admins do not count');
reset role;
select throws_ok($$select app.assign_role('lc-admin', 'user')$$, 'P0001', 'LAST_ADMIN', 'demote: a deactivated admin does not count');
select throws_ok($$delete from better_auth."user" where id = 'lc-admin'$$, 'P0001', 'LAST_ADMIN', 'delete: a deactivated admin does not count');
select results_eq(
  $$select deactivated_at is null, blocked_at is null, session_version from better_auth."user" where id = 'lc-admin'$$,
  $$values (true, true, 0)$$,
  'LAST_ADMIN: the measure and the version increase roll back together'
);
select results_eq(
  $$select count(*)::integer from app.audit_log where target_id = 'lc-admin'
    and action in ('core.account.deactivate', 'core.account.block')$$,
  $$values (0)$$,
  'LAST_ADMIN: a refused mutation leaves no audit row'
);
set local role app_authenticated;
do $$ begin perform set_config('app.user_id', 'lc-admin', true); end $$;
select lives_ok($$select app.set_account_deactivated('lc-admin2', false)$$, 'last admin: restore the other admin');
reset role;
select lives_ok($$select app.assign_role('lc-admin', 'user')$$, 'last admin: the restored admin counts again');

select * from finish();
rollback;
