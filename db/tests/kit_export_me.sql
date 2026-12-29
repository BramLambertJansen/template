-- app.kit_export_me() (spec privacy, part D: privacy/AC-21 to AC-26; ADR 0051 point 10): format 2 of the export of one's own
-- data, with English names. The users are those of db/tests/export_me.sql, with a few extra rows that make the order of each
-- list and every mail status visible. All in one rolled-back transaction. Every statement that touches the new function is
-- in a helper that catches errors, or is text in an assert, so a missing migration shows up as a failing assert and not as an
-- aborted script. The helpers switch role per call (like the test kit); pgTAP itself never runs as app_definer or
-- app_authenticated. db/tests/export_me.sql stays the test of app.export_me() (format 1).
begin;
set search_path = tap, public;
select plan(33);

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

-- app.kit_export_me() as app_authenticated with the set actor (p_user = '' is no actor): the result, or on an error
-- {"error": "sqlstate|message"}. The actor is set as set_config with is_local = true, as withUser() sets it.
create function pg_temp.export_as(p_user text, p_strength text default 'password') returns jsonb language plpgsql as $$
declare v_result jsonb;
begin
  perform set_config('app.user_id', p_user, true);
  perform set_config('app.session_strength', p_strength, true);
  set local role app_authenticated;
  begin
    v_result := app.kit_export_me();
  exception when others then
    v_result := jsonb_build_object('error', sqlstate || '|' || sqlerrm);
  end;
  reset role;
  return v_result;
end $$;

-- The same for app.export_me() (format 1), the function of the API of before (privacy/AC-25).
create function pg_temp.export_format1_as(p_user text, p_strength text default 'password') returns jsonb language plpgsql as $$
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
create function pg_temp.audit_item(p_export jsonb, p_action text, p_type text) returns jsonb language sql as $$
  select coalesce(
    (select e - 'at' from jsonb_array_elements(p_export -> 'audit') e where e ->> 'action' = p_action and e ->> 'targetType' = p_type),
    '"missing"'::jsonb)
$$;

-- The sorted keys of an object.
create function pg_temp.keys_of(p jsonb) returns text[] language sql as $$
  select array(select k from jsonb_object_keys(p) k order by k)
$$;

-- A format 1 result under the names of format 2, written out by hand from "Data changes" of the spec; every list keeps its
-- order (privacy/AC-25).
create function pg_temp.as_format2(p jsonb) returns jsonb language sql as $$
  select jsonb_build_object(
    'account', jsonb_build_object(
      'id', p -> 'account' -> 'id',
      'name', p -> 'account' -> 'naam',
      'email', p -> 'account' -> 'email',
      'createdAt', p -> 'account' -> 'aangemaakt',
      'lastLoginAt', p -> 'account' -> 'laatsteLogin',
      'role', p -> 'account' -> 'rol'),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object('createdAt', s -> 'aangemaakt', 'userAgent', s -> 'userAgent') order by n)
      from jsonb_array_elements(p -> 'sessies') with ordinality x (s, n)), '[]'::jsonb),
    'mails', coalesce((
      select jsonb_agg(jsonb_build_object('kind', m -> 'soort', 'status', m -> 'status', 'createdAt', m -> 'aangemaakt') order by n)
      from jsonb_array_elements(p -> 'mails') with ordinality x (m, n)), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'at', a -> 'tijd', 'action', a -> 'actie', 'targetType', a -> 'doeltype', 'targetId', a -> 'doelId',
                 'actor', case a ->> 'actor' when 'zelf' then 'self' when 'ander' then 'other' when 'systeem' then 'system' end,
                 'details', a -> 'details')
               order by n)
      from jsonb_array_elements(p -> 'audit') with ordinality x (a, n)), '[]'::jsonb))
$$;

-- ===== The users of db/tests/export_me.sql (better_auth has no RLS; app_migrator is owner) =====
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
-- Sessions: A has two (one expired; the newer one is inserted first, so the order is not the order of insertion).
insert into better_auth.session (id, "expiresAt", token, "createdAt", "updatedAt", "userId", "userAgent") values
  ('expses-a1', now() + interval '1 day', 'SESSION-TOKEN-A1', '2026-05-01 08:00:00+00', now(), 'exp-a', 'UA-A-active/1.0'),
  ('expses-a2', now() - interval '30 days', 'SESSION-TOKEN-A2', '2026-01-05 08:00:00+00', now(), 'exp-a', 'UA-A-expired/0.9'),
  ('expses-b1', now() + interval '1 day', 'SESSION-TOKEN-B1', now(), now(), 'exp-b-ID-123', 'UA-B-secret/2.0'),
  ('expses-c1', now() + interval '1 day', 'SESSION-TOKEN-C1', now(), now(), 'exp-c', 'UA-C-secret/3.0');
-- Mails: the ones of export_me.sql (queued), for B and C a kind of their own, and for A an older sent and failed one that
-- are inserted last (every status once, and the order is by time, not by insertion).
insert into app.mail_outbox (kind, user_id, recipient) values
  ('core.invitation', 'exp-a', 'other-address-a@test.local'),
  ('core.password_reset', 'exp-a', null),
  ('core.invitation', 'exp-b-ID-123', 'address-of-b@test.local'),
  ('core.only_of_b', 'exp-b-ID-123', null),
  ('core.only_of_c', 'exp-c', null);
insert into app.mail_outbox (kind, user_id, created_at, sent_at) values
  ('core.password_reset', 'exp-a', now() - interval '2 days', now() - interval '2 days');
insert into app.mail_outbox (kind, user_id, created_at, failed_at) values
  ('core.invitation', 'exp-a', now() - interval '1 day', now() - interval '1 day');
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
-- An older row of A, inserted last: the column grant of app_definer has no `at`, so as owner (as in audit_log.sql).
alter table app.audit_log no force row level security;
insert into app.audit_log (at, actor_id, action, target_type, target_id, details) values
  (now() - interval '10 days', 'exp-a', 'note.read', 'note', 'n0', '{}');
alter table app.audit_log force row level security;

-- ===== privacy/AC-24: without an actor an error (first: no actor has been set yet), form and privileges =====
select is(
  pg_temp.try_as('app_authenticated', 'select app.kit_export_me()'),
  'P0001|UNAUTHENTICATED',
  'app.kit_export_me: without an actor the function gives the error UNAUTHENTICATED (privacy/AC-24)'
);
select is(
  pg_temp.export_as('') ->> 'error',
  'P0001|UNAUTHENTICATED',
  'app.kit_export_me: an empty actor gives the same error (privacy/AC-24)'
);
select is(
  pg_temp.export_as('exp-nobody') ->> 'error',
  'P0001|UNAUTHENTICATED',
  'app.kit_export_me: the ID of a user that does not exist gives the same error (privacy/AC-24)'
);
select results_eq(
  $$select p.prosecdef, p.proowner::regrole::text, p.proconfig @> array['search_path=""']
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.kit_export_me()')$$,
  $$values (true, 'app_definer', true)$$,
  'app.kit_export_me: security definer, owner app_definer, search_path empty (privacy/AC-24)'
);
select results_eq(
  $$select p.prorettype::regtype::text, l.lanname::text collate "default", p.provolatile::text
    from pg_catalog.pg_proc p join pg_catalog.pg_language l on l.oid = p.prolang
    where p.oid = to_regprocedure('app.kit_export_me()')$$,
  $$values ('jsonb', 'plpgsql', 's')$$,
  'app.kit_export_me: returns jsonb, plpgsql, stable (part D)'
);
select ok(
  coalesce(has_function_privilege('app_authenticated', to_regprocedure('app.kit_export_me()'), 'execute'), false),
  'app.kit_export_me: app_authenticated has execute (privacy/AC-24)'
);
select ok(
  exists (select 1 from pg_catalog.pg_proc where oid = to_regprocedure('app.kit_export_me()'))
  and not exists (
    select 1 from pg_catalog.pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = to_regprocedure('app.kit_export_me()') and a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ),
  'app.kit_export_me: public has no execute (privacy/AC-24)'
);
select ok(
  coalesce(not has_function_privilege('app_jobs', to_regprocedure('app.kit_export_me()'), 'execute'), false),
  'app.kit_export_me: app_jobs has no execute (privacy/AC-24)'
);
select ok(
  coalesce(not has_function_privilege('api_user', to_regprocedure('app.kit_export_me()'), 'execute'), false),
  'app.kit_export_me: api_user has no execute (privacy/AC-24)'
);
select ok(
  coalesce(not has_function_privilege('auth_service', to_regprocedure('app.kit_export_me()'), 'execute'), false),
  'app.kit_export_me: auth_service has no execute (privacy/AC-24)'
);

-- ===== privacy/AC-21: exactly the keys and the nesting of part D, with the values of A =====
create temp table export_a as select pg_temp.export_as('exp-a') as e;
select is(
  (select pg_temp.keys_of(e) from export_a),
  array['account', 'audit', 'mails', 'sessions'],
  'app.kit_export_me: the result has exactly the keys account, sessions, mails and audit (privacy/AC-21)'
);
select is(
  (select pg_temp.keys_of(e -> 'account') from export_a),
  array['createdAt', 'email', 'id', 'lastLoginAt', 'name', 'role'],
  'app.kit_export_me: account has exactly id, name, email, createdAt, lastLoginAt and role (privacy/AC-21)'
);
select is(
  (select (e -> 'account') - 'createdAt' - 'lastLoginAt' from export_a),
  '{"id": "exp-a", "name": "Anna Export", "email": "exp-a@test.local", "role": "user"}'::jsonb,
  'app.kit_export_me: account holds id, name, email and role of the actor (privacy/AC-21)'
);
select results_eq(
  $$select (e -> 'account' ->> 'createdAt')::timestamptz, (e -> 'account' ->> 'lastLoginAt')::timestamptz from export_a$$,
  $$values ('2026-01-02 10:00:00+00'::timestamptz, '2026-03-04 12:00:00+00'::timestamptz)$$,
  'app.kit_export_me: account.createdAt and account.lastLoginAt are those of the user (privacy/AC-21)'
);
select results_eq(
  $$select s.value ->> 'userAgent', (s.value ->> 'createdAt')::timestamptz, pg_temp.keys_of(s.value)
    from export_a, jsonb_array_elements(export_a.e -> 'sessions') with ordinality s (value, n) order by s.n$$,
  $$values ('UA-A-expired/0.9', '2026-01-05 08:00:00+00'::timestamptz, array['createdAt', 'userAgent']),
           ('UA-A-active/1.0', '2026-05-01 08:00:00+00'::timestamptz, array['createdAt', 'userAgent'])$$,
  'app.kit_export_me: sessions holds every stored row of A by creation time, with createdAt and userAgent only (privacy/AC-21)'
);
select results_eq(
  $$select m.value ->> 'kind', m.value ->> 'status', pg_temp.keys_of(m.value)
    from export_a, jsonb_array_elements(export_a.e -> 'mails') with ordinality m (value, n) order by m.n$$,
  $$values ('core.password_reset', 'sent', array['createdAt', 'kind', 'status']),
           ('core.invitation', 'failed', array['createdAt', 'kind', 'status']),
           ('core.invitation', 'queued', array['createdAt', 'kind', 'status']),
           ('core.password_reset', 'queued', array['createdAt', 'kind', 'status'])$$,
  'app.kit_export_me: mails holds the mails of A by creation time, with kind, status and createdAt only (privacy/AC-21)'
);
select results_eq(
  $$select a.value ->> 'action', pg_temp.keys_of(a.value), (a.value ->> 'at')::timestamptz is not null
    from export_a, jsonb_array_elements(export_a.e -> 'audit') with ordinality a (value, n) order by a.n$$,
  $$values ('note.read', array['action', 'actor', 'at', 'details', 'targetId', 'targetType'], true),
           ('core.role.assign', array['action', 'actor', 'at', 'details', 'targetId', 'targetType'], true),
           ('core.account.block', array['action', 'actor', 'at', 'details', 'targetId', 'targetType'], true),
           ('note.write', array['action', 'actor', 'at', 'details', 'targetId', 'targetType'], true),
           ('core.account.unblock', array['action', 'actor', 'at', 'details', 'targetId', 'targetType'], true),
           ('core.account.reinvite', array['action', 'actor', 'at', 'details', 'targetId', 'targetType'], true)$$,
  'app.kit_export_me: audit holds the rows of A by time, each with exactly the keys of part D, not the row of C about B (privacy/AC-21)'
);

-- ===== privacy/AC-22: the mask on audit rows =====
select is(
  pg_temp.audit_item((select e from export_a), 'core.account.block', 'account'),
  '{"action": "core.account.block", "targetType": "account", "targetId": "exp-a", "actor": "other", "details": {}}'::jsonb,
  'app.kit_export_me: a row of B about A has actor "other", no ID of B and details {} (privacy/AC-22)'
);
select is(
  pg_temp.audit_item((select e from export_a), 'note.write', 'note'),
  '{"action": "note.write", "targetType": "note", "targetId": "n1", "actor": "self", "details": {"k": "own"}}'::jsonb,
  'app.kit_export_me: a row A wrote itself has actor "self" and its details (privacy/AC-22)'
);
select is(
  pg_temp.audit_item((select e from export_a), 'core.account.unblock', 'account'),
  '{"action": "core.account.unblock", "targetType": "account", "targetId": "exp-c", "actor": "self", "details": {"self": "yes"}}'::jsonb,
  'app.kit_export_me: an action of A on another account has its targetId and actor "self" (privacy/AC-22)'
);
select is(
  pg_temp.audit_item((select e from export_a), 'core.account.reinvite', 'account'),
  '{"action": "core.account.reinvite", "targetType": "account", "targetId": "exp-a", "actor": "system", "details": {}}'::jsonb,
  'app.kit_export_me: a row without an actor has actor "system" and details {} (privacy/AC-22)'
);

-- ===== privacy/AC-23: no secrets and nothing of B or C =====
-- The first term proves that this is the export of A; without it an error would pass.
select ok(
  (select e -> 'account' ->> 'id' = 'exp-a'
     and e::text !~ '(SESSION-TOKEN|HASH-SECRET|TOTP-SECRET|BACKUP-SECRET|other-address-a|address-of-b)' from export_a),
  'app.kit_export_me: no session token, password hash, TOTP secret, backup code or address from the outbox (privacy/AC-23)'
);
select ok(
  (select e -> 'account' ->> 'id' = 'exp-a'
     and e::text !~ '(exp-b-ID-123|Bert|Cor Third|UA-B|UA-C|exp-b@|exp-c@|only_of_b|only_of_c|secret-of-b|noise-of-c)' from export_a),
  'app.kit_export_me: no ID of B and no name, user agent, mail or details of B or C in the export of A (privacy/AC-23)'
);
select results_eq(
  $$select (length(e::text) - length(replace(e::text, 'exp-c', ''))) / length('exp-c'),
           pg_temp.audit_item(e, 'core.account.unblock', 'account') ->> 'targetId'
    from export_a$$,
  $$values (1, 'exp-c')$$,
  'app.kit_export_me: the ID of C is there only as targetId of the own action of A (privacy/AC-23)'
);
create temp table export_b as select pg_temp.export_as('exp-b-ID-123', 'mfa') as e;
select results_eq(
  $$select array(select s ->> 'userAgent' from jsonb_array_elements(e -> 'sessions') s),
           array(select m ->> 'kind' from jsonb_array_elements(e -> 'mails') m order by 1)
    from export_b$$,
  $$values (array['UA-B-secret/2.0'], array['core.invitation', 'core.only_of_b'])$$,
  'app.kit_export_me: the result for B holds the own sessions and mails and none of those of A (privacy/AC-23)'
);

-- ===== privacy/AC-25: app.export_me() keeps answering in format 1, with the same lists =====
create temp table old_a as select pg_temp.export_format1_as('exp-a') as e;
create temp table old_b as select pg_temp.export_format1_as('exp-b-ID-123', 'mfa') as e;
select is(
  (select pg_temp.keys_of(e) from old_a),
  array['account', 'audit', 'mails', 'sessies'],
  'app.export_me: still answers app_authenticated in format 1 (privacy/AC-25)'
);
select is(
  (select e -> 'account' from export_a),
  (select pg_temp.as_format2(e) -> 'account' from old_a),
  'app.kit_export_me: account has the values of app.export_me (privacy/AC-25)'
);
select is(
  (select e -> 'sessions' from export_a),
  (select pg_temp.as_format2(e) -> 'sessions' from old_a),
  'app.kit_export_me: sessions has the length, order and values of app.export_me (privacy/AC-25)'
);
select is(
  (select e -> 'mails' from export_a),
  (select pg_temp.as_format2(e) -> 'mails' from old_a),
  'app.kit_export_me: mails has the length, order and values of app.export_me (privacy/AC-25)'
);
select is(
  (select e -> 'audit' from export_a),
  (select pg_temp.as_format2(e) -> 'audit' from old_a),
  'app.kit_export_me: audit has the length, order and values of app.export_me, actor translated (privacy/AC-25)'
);
select is(
  (select e from export_b),
  (select pg_temp.as_format2(e) from old_b),
  'app.kit_export_me: for B too the result is that of app.export_me under the names of format 2 (privacy/AC-25)'
);

-- ===== privacy/AC-26: a user without a role, session, mail or audit row =====
insert into better_auth."user" (id, name, email, "emailVerified") values ('exp-empty', 'Empty', 'exp-empty@test.local', true);
create temp table export_empty as select pg_temp.export_as('exp-empty') as e;
select results_eq(
  $$select e -> 'account' -> 'role', e -> 'account' -> 'lastLoginAt' from export_empty$$,
  $$values ('null'::jsonb, 'null'::jsonb)$$,
  'app.kit_export_me: without a role account.role is null, and lastLoginAt without a login too (privacy/AC-26)'
);
select is(
  (select e - 'account' from export_empty),
  '{"sessions": [], "mails": [], "audit": []}'::jsonb,
  'app.kit_export_me: without sessions, mails and audit rows the lists are empty and there is no error (privacy/AC-26)'
);

select * from finish();
rollback;
