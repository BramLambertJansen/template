-- app.export_me() (spec privacy, deel B: privacy/AC-5 and privacy/AC-9; ADR 0051 point 10): the privileges, the
-- refusal without an actor, the result's shape, the mask on audit rows of another or the system, no rows of others.
-- All in one rolled-back transaction. Everything that touches the new function is in a helper that catches errors, or
-- is text in an assert, so a missing migration shows up as a failing assert and not as an aborted script. The helpers
-- switch role per call (like the test kit); pgTAP itself never runs as app_definer or app_authenticated.
-- The test inserts audit rows of another actor or without an actor as app_definer (policy audit_log_definer_insert).
begin;
set search_path = tap, public;
select plan(29);

-- Runs SQL as a role and returns '00000' (succeeded) or 'sqlstate|message'; the error rolls back only this statement.
create function pg_temp.try_as(p_role text, p_sql text) returns text language plpgsql as $$
declare v_result text;
begin
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
    v_result := '00000';
  exception when others then
    v_result := sqlstate || '|' || sqlerrm;
  end;
  reset role;
  return v_result;
end $$;

-- app.export_me() as app_authenticated with the set actor (p_user = '' is no actor): the result, or on an error
-- {"error": "sqlstate|message"}. The actor is set as set_config with is_local = true, as withUser() sets it.
create function pg_temp.export_as(p_user text, p_strength text default 'password') returns jsonb language plpgsql as $$
declare v_result jsonb;
begin
  perform set_config('app.user_id', p_user, true);
  perform set_config('app.session_strength', p_strength, true);
  set local role app_authenticated;
  begin
    v_result := app.export_me();
  exception when others then
    v_result := jsonb_build_object('error', sqlstate || '|' || sqlerrm);
  end;
  reset role;
  return v_result;
end $$;

-- One audit row of the export as text without the timestamp, looked up by action and target type.
create function pg_temp.audit_item(p_export jsonb, p_actie text, p_doeltype text) returns jsonb language sql as $$
  select coalesce(
    (select e - 'tijd' from jsonb_array_elements(p_export -> 'audit') e where e ->> 'actie' = p_actie and e ->> 'doeltype' = p_doeltype),
    '"missing"'::jsonb)
$$;

-- Test users (better_auth has no RLS; app_migrator is owner). The ID of B is recognisable on purpose: it may appear
-- nowhere in the export of A.
insert into better_auth."user" (id, name, email, "emailVerified", "createdAt", last_login_at) values
  ('exp-a', 'Anna Export', 'exp-a@test.local', true, '2026-01-02 10:00:00+00', '2026-03-04 12:00:00+00'),
  ('exp-b-ID-123', 'Bert Admin', 'exp-b@test.local', true, '2026-01-03 10:00:00+00', null),
  ('exp-c', 'Cor Third', 'exp-c@test.local', true, '2026-01-04 10:00:00+00', null);
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values
  ('expacc-a', 'exp-a', 'credential', 'exp-a', 'HASH-SECRET-A', now(), now()),
  ('expacc-b', 'exp-b-ID-123', 'credential', 'exp-b-ID-123', 'HASH-SECRET-B', now(), now()),
  ('expacc-c', 'exp-c', 'credential', 'exp-c', 'HASH-SECRET-C', now(), now());
insert into better_auth."twoFactor" (id, secret, "backupCodes", "userId", verified) values
  ('exptf-a', 'TOTP-SECRET-A', 'BACKUP-SECRET-A', 'exp-a', true);
do $$ begin
  perform app.assign_role('exp-a', 'user');
  perform app.assign_role('exp-b-ID-123', 'admin');
  perform app.assign_role('exp-c', 'user');
end $$;
-- Sessions: A has two (one expired), B and C one each.
insert into better_auth.session (id, "expiresAt", token, "createdAt", "updatedAt", "userId", "userAgent") values
  ('expses-a1', now() + interval '1 day', 'SESSION-TOKEN-A1', '2026-05-01 08:00:00+00', now(), 'exp-a', 'UA-A-active/1.0'),
  ('expses-a2', now() - interval '30 days', 'SESSION-TOKEN-A2', '2026-01-05 08:00:00+00', now(), 'exp-a', 'UA-A-expired/0.9'),
  ('expses-b1', now() + interval '1 day', 'SESSION-TOKEN-B1', now(), now(), 'exp-b-ID-123', 'UA-B-secret/2.0'),
  ('expses-c1', now() + interval '1 day', 'SESSION-TOKEN-C1', now(), now(), 'exp-c', 'UA-C-secret/3.0');
-- Mails: A two, B one; an app mail can have a different address than the account (recipient).
insert into app.mail_outbox (kind, user_id, recipient) values
  ('core.invitation', 'exp-a', 'other-address-a@test.local'),
  ('core.password_reset', 'exp-a', null),
  ('core.invitation', 'exp-b-ID-123', 'address-of-b@test.local');
-- Audit rows as app_definer: B blocked A (with an ID and a secret in details), A wrote a row itself and blocked C,
-- the system (no actor) wrote a row about A, and C wrote a row about B (does not belong in the export of A).
set local role app_definer;
insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details) values
  ('exp-b-ID-123', 'core.account.block', 'account', 'exp-a', 'req-1', '{"by": "exp-b-ID-123", "note": "secret-of-b"}'),
  ('exp-a', 'note.write', 'note', 'n1', 'req-2', '{"k": "own"}'),
  ('exp-a', 'core.account.unblock', 'account', 'exp-c', 'req-3', '{"self": "yes"}'),
  (null, 'core.account.reinvite', 'account', 'exp-a', 'req-4', '{"sys": "secret-system"}'),
  ('exp-c', 'note.write', 'account', 'exp-b-ID-123', 'req-5', '{"noise": "noise-of-c"}');
reset role;

-- ===== privacy/AC-9: without an actor an error (first: no actor has been set yet), privileges =====
select is(
  pg_temp.try_as('app_authenticated', 'select app.export_me()'),
  'P0001|UNAUTHENTICATED',
  'app.export_me: without an actor the function gives the error UNAUTHENTICATED (privacy/AC-9)'
);
select is(
  pg_temp.export_as('') ->> 'error',
  'P0001|UNAUTHENTICATED',
  'app.export_me: an empty actor gives the same error (privacy/AC-9)'
);
select ok(to_regprocedure('app.export_me()') is not null, 'app.export_me: the function exists (privacy/AC-9)');
select results_eq(
  $$select p.prosecdef, p.proowner::regrole::text, p.proconfig @> array['search_path=""'], p.prorettype::regtype::text
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.export_me()')$$,
  $$values (true, 'app_definer', true, 'jsonb')$$,
  'app.export_me: security definer, owner app_definer, search_path empty, returns jsonb (R-DB-09)'
);
select ok(
  exists (select 1 from pg_catalog.pg_proc where oid = to_regprocedure('app.export_me()'))
  and not exists (
    select 1 from pg_catalog.pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = to_regprocedure('app.export_me()') and a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ),
  'app.export_me: public has no execute (privacy/AC-9)'
);
select ok(
  coalesce(not has_function_privilege('app_jobs', to_regprocedure('app.export_me()'), 'execute'), false),
  'app.export_me: app_jobs has no execute (privacy/AC-9)'
);
select ok(
  coalesce(not has_function_privilege('api_user', to_regprocedure('app.export_me()'), 'execute'), false)
  and coalesce(not has_function_privilege('auth_service', to_regprocedure('app.export_me()'), 'execute'), false),
  'app.export_me: api_user and auth_service have no execute (only app_authenticated, privacy/AC-9)'
);
select ok(
  coalesce(has_function_privilege('app_authenticated', to_regprocedure('app.export_me()'), 'execute'), false),
  'app.export_me: app_authenticated has execute (privacy/AC-9)'
);

-- ===== The shape of the result for A =====
create temp table export_a as select pg_temp.export_as('exp-a') as e;
select results_eq(
  $$select array(select k from jsonb_object_keys((select e from export_a)) k order by k)$$,
  $$values (array['account', 'audit', 'mails', 'sessies'])$$,
  'app.export_me: the result has exactly the keys account, sessies, mails and audit (privacy/AC-3)'
);
select is(
  (select (e -> 'account') - 'aangemaakt' - 'laatsteLogin' from export_a),
  '{"id": "exp-a", "naam": "Anna Export", "email": "exp-a@test.local", "rol": "user"}'::jsonb,
  'app.export_me: account holds id, name, email and role of the actor (privacy/AC-3)'
);
select is(
  (select (e -> 'account' ->> 'aangemaakt')::timestamptz from export_a),
  '2026-01-02 10:00:00+00'::timestamptz,
  'app.export_me: account.aangemaakt is the creation date of the user (privacy/AC-3)'
);
select results_eq(
  $$select array(select s ->> 'userAgent' from jsonb_array_elements((select e -> 'sessies' from export_a)) s order by 1)$$,
  $$values (array['UA-A-active/1.0', 'UA-A-expired/0.9'])$$,
  'app.export_me: sessies holds every stored row of A, the expired one too, with the raw user agent (privacy/AC-3)'
);
select ok(
  (select bool_and(s ?& array['aangemaakt', 'userAgent'] and (select count(*) from jsonb_object_keys(s)) = 2)
   from jsonb_array_elements((select e -> 'sessies' from export_a)) s),
  'app.export_me: every session has only aangemaakt and userAgent (privacy/AC-3)'
);
select results_eq(
  $$select array(select m ->> 'soort' from jsonb_array_elements((select e -> 'mails' from export_a)) m order by 1)$$,
  $$values (array['core.invitation', 'core.password_reset'])$$,
  'app.export_me: mails holds only the mails of A, with soort (privacy/AC-4)'
);
select ok(
  (select bool_and(m ?& array['soort', 'status', 'aangemaakt'] and (select count(*) from jsonb_object_keys(m)) = 3
                   and m ->> 'status' <> '')
   from jsonb_array_elements((select e -> 'mails' from export_a)) m),
  'app.export_me: every mail has exactly soort, status and aangemaakt, without recipient or error message (privacy/AC-3)'
);

-- ===== Secrets and rows of others are missing =====
select ok(
  (select e::text from export_a) !~ '(SESSION-TOKEN|HASH-SECRET|TOTP-SECRET|BACKUP-SECRET|other-address-a|address-of-b)',
  'app.export_me: no session token, password hash, TOTP secret, backup code or mail address from the outbox (privacy/AC-3)'
);
select ok(
  -- The ID of C may be in it: A unblocked C itself, and an own action keeps its targetId (privacy/AC-5, line 84).
  (select e::text from export_a) !~ '(exp-b-ID-123|UA-B-secret|UA-C-secret|Bert|Cor Third)',
  'app.export_me: no ID of B and no name or row of B or C in the export of A (privacy/AC-4)'
);

-- ===== privacy/AC-5: the mask on audit rows =====
select is(
  -- Five: the four rows above plus core.role.assign from app.assign_role('exp-a', 'user') in the seed (no actor).
  (select jsonb_array_length(e -> 'audit') from export_a),
  5,
  'app.export_me: audit holds the five rows with A as actor or as target account, not the row of C about B (privacy/AC-5)'
);
select is(
  pg_temp.audit_item((select e from export_a), 'core.account.block', 'account'),
  '{"actie": "core.account.block", "doeltype": "account", "doelId": "exp-a", "actor": "ander", "details": {}}'::jsonb,
  'app.export_me: a row of B about A has actor "ander", no ID of B and details {} (privacy/AC-5)'
);
select ok(
  (select e::text from export_a) !~ '(secret-of-b|secret-system|noise-of-c)',
  'app.export_me: details of another or of the system are nowhere in the export, not even when they hold an ID (privacy/AC-5)'
);
select is(
  pg_temp.audit_item((select e from export_a), 'note.write', 'note'),
  '{"actie": "note.write", "doeltype": "note", "doelId": "n1", "actor": "zelf", "details": {"k": "own"}}'::jsonb,
  'app.export_me: a row A wrote itself has actor "zelf" and its details (privacy/AC-5)'
);
select is(
  pg_temp.audit_item((select e from export_a), 'core.account.unblock', 'account'),
  jsonb_build_object('actie', 'core.account.unblock', 'doeltype', 'account', 'doelId', 'exp-c', 'actor', 'zelf', 'details', '{"self": "yes"}'::jsonb),
  'app.export_me: an action of A on another account has its doelId and actor "zelf" (privacy/AC-5)'
);
select is(
  pg_temp.audit_item((select e from export_a), 'core.account.reinvite', 'account'),
  '{"actie": "core.account.reinvite", "doeltype": "account", "doelId": "exp-a", "actor": "systeem", "details": {}}'::jsonb,
  'app.export_me: a row without an actor has actor "systeem" and details {} (privacy/AC-5)'
);
select ok(
  (select bool_and(a ? 'tijd' and (a ->> 'tijd')::timestamptz is not null) from jsonb_array_elements((select e -> 'audit' from export_a)) a),
  'app.export_me: every audit row has a tijd that reads as a timestamp (privacy/AC-5)'
);

-- ===== B sees only its own data (the actor decides the rows, not an argument) =====
create temp table export_b as select pg_temp.export_as('exp-b-ID-123', 'mfa') as e;
select is(
  (select e -> 'account' ->> 'id' from export_b),
  'exp-b-ID-123',
  'app.export_me: the export of B is about B (privacy/AC-4)'
);
select results_eq(
  $$select array(select s ->> 'userAgent' from jsonb_array_elements((select e -> 'sessies' from export_b)) s)$$,
  $$values (array['UA-B-secret/2.0'])$$,
  'app.export_me: the sessies in the export of B are only those of B (privacy/AC-4)'
);
select ok(
  -- The ID of A may be in it: B blocked A itself, and that own action keeps its targetId (privacy/AC-5, assert below).
  (select e::text from export_b) !~ '(UA-A|Anna|SESSION-TOKEN|HASH-SECRET)',
  'app.export_me: no row of A in the export of B (privacy/AC-4)'
);
select is(
  pg_temp.audit_item((select e from export_b), 'core.account.block', 'account'),
  '{"actie": "core.account.block", "doeltype": "account", "doelId": "exp-a", "actor": "zelf", "details": {"by": "exp-b-ID-123", "note": "secret-of-b"}}'::jsonb,
  'app.export_me: the same row has actor "zelf" and its details in the export of B (privacy/AC-5)'
);

-- ===== A user without a role, without sessions and without mails: empty lists, no error =====
insert into better_auth."user" (id, name, email, "emailVerified") values ('exp-empty', 'Empty', 'exp-empty@test.local', true);
select is(
  (select e - 'account' from (select pg_temp.export_as('exp-empty') as e) x),
  '{"sessies": [], "mails": [], "audit": []}'::jsonb,
  'app.export_me: without sessions, mails and audit rows the lists are empty and there is no error (edge case)'
);

select * from finish();
rollback;
