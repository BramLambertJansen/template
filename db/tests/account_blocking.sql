-- app.set_account_blocked and what hangs on it (spec accountbeheer-uitbreiding accounts/AC-11, accounts/AC-12,
-- accounts/AC-13, accounts/AC-14 and accounts/AC-24, ADR 0043): the rules of decision 3
-- in order, the countable-admin definition of user_roles_keep_one_admin (decision 4), the status 'blocked' in
-- app.accounts (decision 5) and the grants (decision 2). Everything in one transaction that rolls back.
-- Everything that touches the new column or function is text in a pgTAP assert (or in a do block with a caught
-- error), so a missing migration shows up as a failing assert and not as an aborted script.
begin;
set search_path = tap, public;
select plan(47);

insert into better_auth."user" (id, name, email, "emailVerified") values
  ('b-admin', 'Admin One', 'b-admin@test.local', true),
  ('b-admin2', 'Admin Two', 'b-admin2@test.local', true),
  ('b-user', 'User', 'b-user@test.local', true),
  ('b-invited', 'Invited', 'b-invited@test.local', false),
  ('b-invadmin', 'Invited admin', 'b-invadmin@test.local', false);
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values
  ('bacc-1', 'b-admin', 'credential', 'b-admin', 'hash', now(), now()),
  ('bacc-2', 'b-admin2', 'credential', 'b-admin2', 'hash', now(), now()),
  ('bacc-3', 'b-user', 'credential', 'b-user', 'hash', now(), now());
do $$ begin
  perform app.assign_role('b-admin', 'admin');
  perform app.assign_role('b-admin2', 'admin');
  perform app.assign_role('b-invadmin', 'admin');
  perform app.assign_role('b-user', 'user');
  perform app.assign_role('b-invited', 'user');
end $$;

-- Grants and catalog (decisions 2 and 3).
select results_eq(
  $$select count(*)::integer from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.proname = 'set_account_blocked'$$,
  $$values (1)$$,
  'app.set_account_blocked: exists exactly once (no overload)'
);
select results_eq(
  $$select p.proowner::regrole::text, p.prosecdef, p.proconfig @> array['search_path=""'], p.prorettype::regtype::text
    from pg_catalog.pg_proc p where p.oid = 'app.set_account_blocked(text, boolean)'::regprocedure$$,
  $$values ('app_definer', true, true, 'void')$$,
  'app.set_account_blocked: security definer, owner app_definer, search_path empty, returns void'
);
select results_eq(
  $$select r.rolname::text,
           pg_catalog.has_function_privilege(r.rolname, 'app.set_account_blocked(text, boolean)'::regprocedure, 'execute')
    from (values ('app_authenticated'), ('api_user'), ('auth_service')) r (rolname) order by 1$$,
  $$values ('api_user', false), ('app_authenticated', true), ('auth_service', false)$$,
  'app.set_account_blocked: execute only for app_authenticated'
);
select results_eq(
  $$select pg_catalog.has_function_privilege('public', 'app.set_account_blocked(text, boolean)'::regprocedure, 'execute')$$,
  $$values (false)$$,
  'app.set_account_blocked: PUBLIC has no execute'
);
select results_eq(
  $$select pg_catalog.has_column_privilege('app_definer', 'better_auth."user"', 'blocked_at', 'select'),
           pg_catalog.has_column_privilege('app_definer', 'better_auth."user"', 'blocked_at', 'update')$$,
  $$values (true, true)$$,
  'app_definer: select and update on better_auth."user".blocked_at (ADR 0043)'
);
select results_eq(
  $$select pg_catalog.has_column_privilege('app_definer', 'better_auth."user"', 'name', 'update'),
           pg_catalog.has_column_privilege('app_definer', 'better_auth."user"', 'email', 'update'),
           pg_catalog.has_table_privilege('app_definer', 'better_auth.session', 'select, update, delete'),
           pg_catalog.has_table_privilege('app_definer', 'better_auth.account', 'update, delete')$$,
  $$values (false, false, false, false)$$,
  'app_definer: writes only blocked_at; no update on other columns, no rights on sessions or accounts'
);
select results_eq(
  $$select pg_catalog.has_column_privilege('app_authenticated', 'better_auth."user"', 'blocked_at', 'select'),
           pg_catalog.has_column_privilege('app_authenticated', 'better_auth."user"', 'blocked_at', 'update')$$,
  $$values (false, false)$$,
  'app_authenticated: never reads or writes blocked_at directly'
);
select results_eq(
  $$select c.reloptions::text[] @> array['security_barrier=true'], c.relowner::regrole::text
    from pg_catalog.pg_class c where c.oid = 'app.accounts'::regclass$$,
  $$values (true, 'app_definer')$$,
  'app.accounts: stays security_barrier with owner app_definer'
);

-- Errors in the order of decision 3, as admin with MFA.
set local role app_authenticated;
do $$ begin perform set_config('app.user_id', 'b-admin', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select throws_ok($$select app.set_account_blocked('does-not-exist', true)$$, 'P0001', 'NOT_FOUND', 'app.set_account_blocked: unknown id when blocking is NOT_FOUND');
select throws_ok($$select app.set_account_blocked('does-not-exist', false)$$, 'P0001', 'NOT_FOUND', 'app.set_account_blocked: unknown id when unblocking is NOT_FOUND');
select throws_ok($$select app.set_account_blocked('b-admin', true)$$, 'P0001', 'OWN_ACCOUNT', 'app.set_account_blocked: blocking yourself is OWN_ACCOUNT (AC-14)');
select throws_ok($$select app.set_account_blocked('b-invited', true)$$, 'P0001', 'ACCOUNT_INVITED', 'app.set_account_blocked: blocking an account without a credential is ACCOUNT_INVITED');

-- Blocking (AC-11): blocked_at set, status blocked in app.accounts.
select lives_ok($$select app.set_account_blocked('b-user', true)$$, 'app.set_account_blocked: an admin with MFA blocks an active user');
select results_eq(
  $$select id, status from app.accounts where id like 'b-%' order by id$$,
  $$values ('b-admin', 'active'), ('b-admin2', 'active'), ('b-invadmin', 'invited'), ('b-invited', 'invited'), ('b-user', 'blocked')$$,
  'app.accounts: status blocked for the blocked account, the other statuses stay'
);
reset role;
select results_eq(
  $$select id from better_auth."user" where id like 'b-%' and blocked_at is not null order by id$$,
  $$values ('b-user')$$,
  'app.set_account_blocked: sets blocked_at only on the chosen account'
);

-- Idempotent: already blocked keeps the first timestamp.
do $$ begin
  update better_auth."user" set blocked_at = timestamptz '2020-01-01 00:00:00+00' where id = 'b-user';
exception when undefined_column then null;
end $$;
set local role app_authenticated;
select lives_ok($$select app.set_account_blocked('b-user', true)$$, 'app.set_account_blocked: blocking again is no error (idempotent)');
reset role;
select results_eq(
  $$select blocked_at = timestamptz '2020-01-01 00:00:00+00' from better_auth."user" where id = 'b-user'$$,
  $$values (true)$$,
  'app.set_account_blocked: blocking again leaves blocked_at at the first timestamp'
);

-- Unblocking (AC-12), idempotent and without further checks (decision 3, step 3).
set local role app_authenticated;
select lives_ok($$select app.set_account_blocked('b-user', false)$$, 'app.set_account_blocked: an admin with MFA unblocks');
select results_eq(
  $$select status from app.accounts where id = 'b-user'$$,
  $$values ('active')$$,
  'app.accounts: after unblocking the status is active again (AC-12)'
);
reset role;
select results_eq(
  $$select blocked_at is null from better_auth."user" where id = 'b-user'$$,
  $$values (true)$$,
  'app.set_account_blocked: unblocking sets blocked_at back to null'
);
set local role app_authenticated;
select lives_ok($$select app.set_account_blocked('b-user', false)$$, 'app.set_account_blocked: unblocking an active account is no error (idempotent)');
select lives_ok($$select app.set_account_blocked('b-invited', false)$$, 'app.set_account_blocked: unblocking an invited account or your own account has no extra checks');
select lives_ok($$select app.set_account_blocked('b-admin', false)$$, 'app.set_account_blocked: unblocking your own account is no OWN_ACCOUNT');

-- app.accounts: blocked goes before active and invited.
reset role;
do $$ begin
  update better_auth."user" set blocked_at = now() where id = 'b-invited';
exception when undefined_column then null;
end $$;
set local role app_authenticated;
select results_eq(
  $$select status from app.accounts where id = 'b-invited'$$,
  $$values ('blocked')$$,
  'app.accounts: blocked_at set wins over invited'
);
reset role;
do $$ begin
  update better_auth."user" set blocked_at = null where id = 'b-invited';
exception when undefined_column then null;
end $$;

-- Permissions: only an admin with MFA, also for an unknown id (42501 goes before NOT_FOUND).
set local role app_authenticated;
select lives_ok($$select app.set_account_blocked('b-user', true)$$, 'setup: the admin blocks b-user again');

do $$ begin perform set_config('app.user_id', 'b-user', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select throws_ok($$select app.set_account_blocked('b-admin2', true)$$, '42501', null, 'app.set_account_blocked: a user (even with MFA) does not block');
select throws_ok($$select app.set_account_blocked('b-user', false)$$, '42501', null, 'app.set_account_blocked: a user does not unblock');
select throws_ok($$select app.set_account_blocked('does-not-exist', true)$$, '42501', null, 'app.set_account_blocked: a user gets 42501, not NOT_FOUND (permissions before existence)');
select is((select count(*)::integer from app.accounts), 0, 'app.accounts: a user does not see blocked accounts either');

do $$ begin perform set_config('app.user_id', 'b-admin', true); perform set_config('app.session_strength', 'password', true); end $$;
select throws_ok($$select app.set_account_blocked('b-admin2', true)$$, '42501', null, 'app.set_account_blocked: an admin without MFA does not block');
select throws_ok($$select app.set_account_blocked('b-user', false)$$, '42501', null, 'app.set_account_blocked: an admin without MFA does not unblock');
select is((select count(*)::integer from app.accounts), 0, 'app.accounts: an admin without MFA sees no accounts, blocked ones neither');

do $$ begin perform set_config('app.user_id', '', true); perform set_config('app.session_strength', 'none', true); end $$;
select throws_ok($$select app.set_account_blocked('b-admin2', true)$$, '42501', null, 'app.set_account_blocked: without an actor 42501');

-- Last-admin rule with the countable-admin definition (AC-13, AC-24).
do $$ begin perform set_config('app.user_id', 'b-admin', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select lives_ok($$select app.set_account_blocked('b-admin2', true)$$, 'app.set_account_blocked: blocking one of two countable admins is allowed');

do $$ begin perform set_config('app.user_id', 'b-invadmin', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select throws_ok($$select app.set_account_blocked('b-admin', true)$$, 'P0001', 'LAST_ADMIN', 'app.set_account_blocked: blocking the other one when one admin is already blocked: LAST_ADMIN (AC-13)');
reset role;
select results_eq(
  $$select blocked_at is null from better_auth."user" where id = 'b-admin'$$,
  $$values (true)$$,
  'app.set_account_blocked: on LAST_ADMIN the change rolls back (blocked_at stays null)'
);
select throws_ok($$select app.assign_role('b-admin', 'user')$$, 'P0001', 'LAST_ADMIN', 'user_roles_keep_one_admin: demoting the other one when one admin is blocked: LAST_ADMIN (AC-13)');
select throws_ok($$delete from better_auth."user" where id = 'b-admin'$$, 'P0001', 'LAST_ADMIN', 'user_roles_keep_one_admin: deleting the other one (cascade) when one admin is blocked: LAST_ADMIN');

set local role app_authenticated;
do $$ begin perform set_config('app.user_id', 'b-admin', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select lives_ok($$select app.set_account_blocked('b-admin2', false)$$, 'setup: b-admin2 unblocked');
reset role;
select lives_ok($$select app.assign_role('b-admin', 'user')$$, 'user_roles_keep_one_admin: an unblocked admin counts again, so demoting the other one is allowed');

-- Now b-admin2 is the only active admin besides the invited admin b-invadmin (AC-24).
-- The set_config below applies only to the set_account_blocked calls after 'set local role app_authenticated'.
-- The assign_role and delete asserts run after 'reset role' as app_migrator, without an actor check: they test
-- exclusively the trigger. b-admin was demoted above; b-admin2 is the actor for the calls after that.
do $$ begin perform set_config('app.user_id', 'b-admin2', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select throws_ok($$select app.assign_role('b-admin2', 'user')$$, 'P0001', 'LAST_ADMIN', 'user_roles_keep_one_admin: demoting the only active admin beside an invited admin: LAST_ADMIN (AC-24)');
select throws_ok($$delete from better_auth."user" where id = 'b-admin2'$$, 'P0001', 'LAST_ADMIN', 'user_roles_keep_one_admin: deleting the only active admin beside an invited admin: LAST_ADMIN (AC-24)');
set local role app_authenticated;
do $$ begin perform set_config('app.user_id', 'b-invadmin', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select throws_ok($$select app.set_account_blocked('b-admin2', true)$$, 'P0001', 'LAST_ADMIN', 'app.set_account_blocked: blocking the only active admin beside an invited admin: LAST_ADMIN (AC-24)');
reset role;
select results_eq(
  $$select count(*)::integer from public.user_roles where role = 'admin'$$,
  $$values (2)$$,
  'user_roles_keep_one_admin: after the refused changes there are still two admin rows (b-admin2 and b-invadmin)'
);

-- Regression (B2): an upsert admin -> admin changes nothing and so may never give LAST_ADMIN, not even when there is no
-- countable admin (like scripts/admin-create.mjs on a second 'pnpm admin:create' for an invited admin).
select lives_ok($$select app.assign_role('b-admin2', 'admin')$$, 'user_roles_keep_one_admin: admin -> admin for the only countable admin is allowed (no change)');
update better_auth."user" set blocked_at = now() where id = 'b-admin2';
select lives_ok($$select app.assign_role('b-invadmin', 'admin')$$, 'user_roles_keep_one_admin: admin -> admin for an invited admin is allowed even when there is no countable admin (B2)');
select results_eq(
  $$select role::text from public.user_roles where user_id = 'b-invadmin'$$,
  $$values ('admin')$$,
  'user_roles_keep_one_admin: after admin -> admin the role is still admin'
);
update better_auth."user" set blocked_at = null where id = 'b-admin2';
-- Real demotion and deleting the only countable admin keep giving LAST_ADMIN: see the AC-24 asserts above.

select * from finish();
rollback;
