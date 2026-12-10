-- app.audit_log and who writes to it (spec audit-log, deel A and B: audit/AC-5 to audit/AC-20; ADR 0051): table,
-- CHECKs, grants, exactly four policies by name, the guard triggers (append-only, except deletion after the term),
-- app.request_id(), app.audit, app.audit_account_action and the rules of app.assign_role and app.set_account_blocked.
-- All in one rolled-back transaction. Everything touching the new objects is text in an assert or in a helper
-- function that catches errors, so a missing migration shows up as a failing assert, not as an aborted script.
-- Test: the helper functions run as app_migrator and switch role per call (like the test kit); pgTAP itself is never
-- called as app_definer or app_authenticated.
begin;
set search_path = tap, public;
select plan(93);

-- Sets the actor as withUser() sets it (set_config with is_local = true), including the requestId of the server.
create procedure pg_temp.act(p_user text, p_strength text, p_request text) language sql as $$
  select set_config('app.user_id', p_user, true),
         set_config('app.session_strength', p_strength, true),
         set_config('app.request_id', p_request, true)
$$;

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

-- Same for a query with one value; an error gives 'ERROR sqlstate'.
create function pg_temp.query_as(p_role text, p_sql text) returns text language plpgsql as $$
declare v_result text;
begin
  execute format('set local role %I', p_role);
  begin
    execute p_sql into v_result;
  exception when others then
    v_result := 'ERROR ' || sqlstate;
  end;
  reset role;
  return v_result;
end $$;

-- A jsonb object of exactly p_bytes bytes in text form (140 keys of 14 bytes, plus one filler value of 9 + m bytes),
-- with only short values without spaces or @ (also if details are later guarded per value).
create function pg_temp.details_of_size(p_bytes integer) returns jsonb language sql as $$
  select (select jsonb_object_agg('k' || lpad(i::text, 4, '0'), 'v') from generate_series(1, 140) i)
         || jsonb_build_object('p', repeat('x', p_bytes - 1969))
$$;

-- Test users (better_auth has no RLS; app_migrator is owner). alog-promote and alog-invited have no
-- credential account and so do not count as admin (ADR 0043 point 16).
insert into better_auth."user" (id, name, email, "emailVerified") values
  ('alog-admin', 'Admin One', 'alog-admin@test.local', true),
  ('alog-admin2', 'Admin Two', 'alog-admin2@test.local', true),
  ('alog-promote', 'Becomes admin', 'alog-promote@test.local', true),
  ('alog-user', 'User', 'alog-user@test.local', true),
  ('alog-victim', 'Victim', 'alog-victim@test.local', true),
  ('alog-invited', 'Invited', 'alog-invited@test.local', false);
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values
  ('alacc-1', 'alog-admin', 'credential', 'alog-admin', 'hash', now(), now()),
  ('alacc-2', 'alog-admin2', 'credential', 'alog-admin2', 'hash', now(), now()),
  ('alacc-3', 'alog-user', 'credential', 'alog-user', 'hash', now(), now()),
  ('alacc-4', 'alog-victim', 'credential', 'alog-victim', 'hash', now(), now());
-- As a script (app_migrator, no actor, no requestId): audit/AC-12.
do $$ begin
  perform app.assign_role('alog-admin', 'admin');
  perform app.assign_role('alog-admin2', 'admin');
  perform app.assign_role('alog-promote', 'user');
  perform app.assign_role('alog-user', 'user');
  perform app.assign_role('alog-victim', 'user');
  perform app.assign_role('alog-invited', 'user');
end $$;

-- audit/AC-5: the table, RLS, columns, CHECKs, indexes.
select is(to_regclass('app.audit_log')::text, 'app.audit_log', 'app.audit_log: the table exists in schema app');
select results_eq(
  $$select c.relrowsecurity, c.relforcerowsecurity, c.relowner::regrole::text
    from pg_catalog.pg_class c where c.oid = to_regclass('app.audit_log')$$,
  $$values (true, true, 'app_migrator')$$,
  'app.audit_log: RLS on and forced, owner app_migrator (audit/AC-5)'
);
select results_eq(
  $$select a.attname::text collate "default", pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull,
           a.attidentity::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('app.audit_log') and a.attnum > 0 and not a.attisdropped order by a.attnum$$,
  $$values ('id', 'bigint', true, 'a'), ('at', 'timestamp with time zone', true, ''), ('actor_id', 'text', false, ''),
           ('db_role', 'text', true, ''), ('action', 'text', true, ''), ('target_type', 'text', false, ''),
           ('target_id', 'text', false, ''), ('request_id', 'text', false, ''), ('details', 'jsonb', true, '')$$,
  'app.audit_log: columns and types from the spec (id generated always as identity, actor_id without a foreign key)'
);
select results_eq(
  $$select a.attname::text collate "default",
           case a.attname::text
             when 'at' then e ~* '^(pg_catalog\.)?now\(\)$'
             when 'db_role' then e ~* '^session_user$'
             when 'details' then e ~ '^''\{\}''::jsonb$'
             else false end
    from (select a.attname, pg_catalog.pg_get_expr(d.adbin, d.adrelid) as e
          from pg_catalog.pg_attrdef d join pg_catalog.pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
          where d.adrelid = to_regclass('app.audit_log')) a order by 1$$,
  $$values ('at', true), ('db_role', true), ('details', true)$$,
  'app.audit_log: defaults at = now(), db_role = session_user, details = {}'
);
select results_eq(
  $$select count(*)::integer from pg_catalog.pg_constraint
    where conrelid = to_regclass('app.audit_log') and contype = 'f'$$,
  $$values (0)$$,
  'app.audit_log: no foreign keys (ADR 0051)'
);
select results_eq(
  $$select (select count(*)::integer from pg_catalog.pg_indexes
            where schemaname = 'app' and tablename = 'audit_log' and indexdef ~ '\(target_type, target_id, at\)'),
          (select count(*)::integer from pg_catalog.pg_indexes
            where schemaname = 'app' and tablename = 'audit_log' and indexdef ~ '\(actor_id, at\)')$$,
  $$values (1, 1)$$,
  'app.audit_log: indexes on (target_type, target_id, at) and (actor_id, at)'
);
select results_eq(
  $$select r.rowtype, left(pg_temp.try_as('app_definer', r.stmt), 5)
    from (values
      ('action capital', $s$insert into app.audit_log (action) values ('Bad.x')$s$),
      ('action without dot', $s$insert into app.audit_log (action) values ('nodot')$s$),
      ('action with digit', $s$insert into app.audit_log (action) values ('note.archive2')$s$),
      ('target_type capital', $s$insert into app.audit_log (action, target_type) values ('a.b', 'Acc')$s$),
      ('target_id with @', $s$insert into app.audit_log (action, target_id) values ('a.b', 'a@b')$s$),
      ('target_id with space', $s$insert into app.audit_log (action, target_id) values ('a.b', 'a b')$s$),
      ('target_id of 129 characters', $s$insert into app.audit_log (action, target_id) values ('a.b', repeat('a', 129))$s$),
      ('details an array', $s$insert into app.audit_log (action, details) values ('a.b', '[]'::jsonb)$s$),
      ('details of 2049 bytes', format($s$insert into app.audit_log (action, details) values ('a.b', %L::jsonb)$s$, pg_temp.details_of_size(2049)))
    ) r (rowtype, stmt) order by r.rowtype collate "C"$$,
  $$values ('action capital', '23514'), ('action with digit', '23514'), ('action without dot', '23514'),
           ('details an array', '23514'), ('details of 2049 bytes', '23514'), ('target_id of 129 characters', '23514'),
           ('target_id with @', '23514'), ('target_id with space', '23514'), ('target_type capital', '23514')$$,
  'app.audit_log: the CHECKs on action, target_type, target_id and details refuse with 23514 (audit/AC-5)'
);
select is(octet_length(pg_temp.details_of_size(2048)::text), 2048, 'setup: details_of_size(2048) is 2048 bytes in text form');
select results_eq(
  $$select left(pg_temp.try_as('app_definer', format($s$insert into app.audit_log (action, details) values ('a.b', %L::jsonb)$s$, pg_temp.details_of_size(2048))), 5),
          left(pg_temp.try_as('app_definer', $s$insert into app.audit_log (action, target_id) values ('a.b', repeat('a', 128))$s$), 5)$$,
  $$values ('00000', '00000')$$,
  'app.audit_log: details of exactly 2048 bytes and a target_id of exactly 128 characters succeed (audit/AC-5, audit/AC-16)'
);
select results_eq(
  $$select coalesce(g.rolname, 'PUBLIC')::text collate "default", a.privilege_type::text
    from pg_catalog.pg_class c
    cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
    left join pg_catalog.pg_roles g on g.oid = a.grantee
    where c.oid = to_regclass('app.audit_log') and a.grantee <> c.relowner order by 1, 2$$,
  $$values ('app_authenticated', 'SELECT'), ('app_definer', 'DELETE'), ('app_definer', 'SELECT')$$,
  'app.audit_log: the table grants are select for app_authenticated and select and delete for app_definer (audit/AC-5, jobs/AC-7)'
);
select results_eq(
  $$select g.rolname::text collate "default", a.privilege_type::text, att.attname::text collate "default"
    from pg_catalog.pg_attribute att
    cross join lateral pg_catalog.aclexplode(att.attacl) a
    left join pg_catalog.pg_roles g on g.oid = a.grantee
    where att.attrelid = to_regclass('app.audit_log') and att.attacl is not null
    order by att.attname::text collate "C"$$,
  $$values ('app_definer', 'INSERT', 'action'), ('app_definer', 'INSERT', 'actor_id'), ('app_definer', 'INSERT', 'details'),
           ('app_definer', 'INSERT', 'request_id'), ('app_definer', 'INSERT', 'target_id'), ('app_definer', 'INSERT', 'target_type')$$,
  'app.audit_log: app_definer may insert only the columns actor_id, action, target_type, target_id, request_id and details (OV-B2)'
);
select results_eq(
  $$select p.policyname::text collate "default", p.cmd::text collate "default", p.roles::text collate "default"
    from pg_catalog.pg_policies p where p.schemaname = 'app' and p.tablename = 'audit_log' order by 1$$,
  $$values ('audit_log_definer_delete', 'DELETE', '{app_definer}'), ('audit_log_definer_insert', 'INSERT', '{app_definer}'),
           ('audit_log_definer_select', 'SELECT', '{app_definer}'), ('audit_log_select_admin', 'SELECT', '{app_authenticated}')$$,
  'app.audit_log: exactly four policies (audit_log_definer_delete, audit_log_definer_insert, audit_log_definer_select, audit_log_select_admin; jobs/AC-7)'
);
select results_eq(
  $$select t.tgname::text collate "default", t.tgtype::integer, t.tgenabled::text collate "default",
           t.tgfoid::regproc::text collate "default"
    from pg_catalog.pg_trigger t where t.tgrelid = to_regclass('app.audit_log') and not t.tgisinternal order by 1$$,
  $$values ('audit_log_delete_expired_only', 11, 'O', 'app.audit_log_guard_delete'), ('audit_log_no_truncate', 34, 'O', 'app.audit_log_guard'),
           ('audit_log_no_update', 18, 'O', 'app.audit_log_guard')$$,
  'app.audit_log: guard triggers before update and truncate at statement level (app.audit_log_guard) and before delete per row (app.audit_log_guard_delete), enabled (jobs/AC-7)'
);
select results_eq(
  $$select p.proowner::regrole::text, p.prosecdef, p.proconfig @> array['search_path=""'], p.prorettype::regtype::text
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.audit_log_guard()')$$,
  $$values ('app_definer', false, true, 'trigger')$$,
  'app.audit_log_guard: owner app_definer, no security definer, search_path empty, returns trigger'
);
select results_eq(
  $$select (select count(*)::integer from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = 'audit'),
          p.proowner::regrole::text, p.prosecdef, p.proconfig @> array['search_path=""'], p.prorettype::regtype::text,
          pg_catalog.pg_get_function_arguments(p.oid)
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.audit(text, text, text, jsonb)')$$,
  $$values (1, 'app_definer', true, true, 'void', 'p_action text, p_target_type text, p_target_id text, p_details jsonb')$$,
  'app.audit: one function, security definer, owner app_definer, search_path empty, no parameter for the actor'
);
select results_eq(
  $$select (select count(*)::integer from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = 'audit_account_action'),
          p.proowner::regrole::text, p.prosecdef, p.proconfig @> array['search_path=""'], p.prorettype::regtype::text,
          pg_catalog.pg_get_function_arguments(p.oid)
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.audit_account_action(text, text)')$$,
  $$values (1, 'app_definer', true, true, 'void', 'p_action text, p_target_id text')$$,
  'app.audit_account_action: one function, security definer, owner app_definer, search_path empty'
);
select results_eq(
  $$select f.functie, r.rolname,
           pg_catalog.has_function_privilege(r.rolname, to_regprocedure(f.functie), 'execute')
    from (values ('app.audit(text, text, text, jsonb)'), ('app.audit_account_action(text, text)'), ('app.request_id()')) f (functie)
    cross join (values ('app_authenticated'), ('app_definer'), ('api_user'), ('auth_service'), ('public')) r (rolname)
    order by f.functie collate "C", r.rolname collate "C"$$,
  $$values ('app.audit(text, text, text, jsonb)', 'api_user', false),
           ('app.audit(text, text, text, jsonb)', 'app_authenticated', true),
           ('app.audit(text, text, text, jsonb)', 'app_definer', true),
           ('app.audit(text, text, text, jsonb)', 'auth_service', false),
           ('app.audit(text, text, text, jsonb)', 'public', false),
           ('app.audit_account_action(text, text)', 'api_user', false),
           ('app.audit_account_action(text, text)', 'app_authenticated', true),
           ('app.audit_account_action(text, text)', 'app_definer', true),
           ('app.audit_account_action(text, text)', 'auth_service', false),
           ('app.audit_account_action(text, text)', 'public', false),
           ('app.request_id()', 'api_user', false),
           ('app.request_id()', 'app_authenticated', false),
           ('app.request_id()', 'app_definer', true),
           ('app.request_id()', 'auth_service', false),
           ('app.request_id()', 'public', false)$$,
  'app.audit, app.audit_account_action and app.request_id: execute only for the intended roles, never PUBLIC'
);
select results_eq(
  $$select l.lanname::text collate "default", p.provolatile::text collate "default", p.prosecdef, p.proowner::regrole::text, p.prorettype::regtype::text
    from pg_catalog.pg_proc p join pg_catalog.pg_language l on l.oid = p.prolang
    where p.oid = to_regprocedure('app.request_id()')$$,
  $$values ('sql', 's', false, 'app_migrator', 'text')$$,
  'app.request_id: language sql, stable, no security definer, owner app_migrator (audit/AC-1)'
);

-- Deel A: app.request_id() gives the requestId of the server, an empty value as null.
call pg_temp.act('alog-user', 'password', 'R-fn-1');
select is(pg_temp.query_as('app_definer', 'select app.request_id()'), 'R-fn-1', 'app.request_id: gives app.request_id from the transaction (audit/AC-1)');
call pg_temp.act('alog-user', 'password', '');
select is(pg_temp.query_as('app_definer', 'select app.request_id()'), null, 'app.request_id: an empty value is null (a script without a request)');

-- audit/AC-12 (script): the setup above ran as app_migrator without an actor and without a requestId.
select is(
  pg_temp.query_as('app_definer', $$select count(*)::text from app.audit_log where action = 'core.role.assign' and target_id = 'alog-victim'$$),
  '1',
  'app.assign_role: a new account with a role writes one core.role.assign row (audit/AC-12)'
);
select is(
  pg_temp.query_as('app_definer', $$select (to_jsonb(a) - 'id' - 'at')::text from app.audit_log a
    where a.action = 'core.role.assign' and a.target_id = 'alog-victim'$$)::jsonb,
  '{"actor_id": null, "db_role": "app_migrator", "action": "core.role.assign", "target_type": "account", "target_id": "alog-victim", "request_id": null, "details": {"role": "user"}}'::jsonb,
  'app.assign_role: as app_migrator without an actor: actor_id null, db_role app_migrator, previous left out for a new account (audit/AC-12, OV-B3)'
);
call pg_temp.act('', 'none', 'req-nochange');
select is(pg_temp.try_as('app_migrator', $$select app.assign_role('alog-user', 'user')$$), '00000', 'setup: assigning the same role is no error');
select is(
  pg_temp.query_as('app_definer', $$select count(*)::text from app.audit_log where request_id = 'req-nochange'$$),
  '0',
  'app.assign_role: a role equal to the current one writes no row (OV-B3)'
);

-- audit/AC-6: audit_log_definer_insert.
select is(
  left(pg_temp.try_as('app_definer', $$insert into app.audit_log (actor_id, action, target_type, target_id) values ('alog-user', 'note.archive', 'note', 'n1')$$), 5),
  '00000',
  'audit_log_definer_insert: app_definer may insert a row'
);
select is(
  left(pg_temp.try_as('app_definer', $$insert into app.audit_log (actor_id, action, target_type, target_id) values ('alog-admin', 'core.role.assign', 'account', 'alog-user')$$), 5),
  '00000',
  'setup: second row, with the user as target'
);
call pg_temp.act('alog-admin', 'mfa', 'req-6');
select is(
  left(pg_temp.try_as('app_authenticated', $$insert into app.audit_log (action) values ('a.b')$$), 5),
  '42501',
  'audit_log_definer_insert: app_authenticated (even an admin with MFA) cannot insert (42501)'
);
select is(
  left(pg_temp.try_as('app_definer', $$insert into app.audit_log (id, action) overriding system value values (999999, 'a.b')$$), 5),
  '42501',
  'audit_log_definer_insert: app_definer does not choose id itself (column grant, OV-B2)'
);
select is(
  left(pg_temp.try_as('app_definer', $$insert into app.audit_log (at, action) values ('2020-01-01', 'a.b')$$), 5),
  '42501',
  'audit_log_definer_insert: app_definer does not choose at itself (column grant, OV-B2)'
);
select is(
  left(pg_temp.try_as('app_definer', $$insert into app.audit_log (db_role, action) values ('app_migrator', 'a.b')$$), 5),
  '42501',
  'audit_log_definer_insert: app_definer does not choose db_role itself (column grant, OV-B2)'
);

-- audit/AC-7: audit_log_select_admin.
call pg_temp.act('alog-admin', 'mfa', 'req-7');
select ok(
  (select case when v ~ '^[0-9]+$' then v::integer > 2 else false end
   from (select pg_temp.query_as('app_authenticated', 'select count(*)::text from app.audit_log') as v) s),
  'audit_log_select_admin: an admin with MFA sees the rows'
);
select is(
  pg_temp.query_as('app_authenticated', 'select count(*)::text from app.audit_log'),
  pg_temp.query_as('app_definer', 'select count(*)::text from app.audit_log'),
  'audit_log_select_admin: an admin with MFA sees all rows'
);
call pg_temp.act('alog-admin', 'password', 'req-7');
select is(
  pg_temp.query_as('app_authenticated', 'select count(*)::text from app.audit_log'),
  '0',
  'audit_log_select_admin: an admin with session password sees 0 rows'
);
call pg_temp.act('alog-user', 'password', 'req-7');
select is(
  pg_temp.query_as('app_authenticated', 'select count(*)::text from app.audit_log'),
  '0',
  'audit_log_select_admin: a user sees 0 rows, not even those with themselves as actor or target'
);
call pg_temp.act('alog-user', 'mfa', 'req-7');
select is(
  pg_temp.query_as('app_authenticated', 'select count(*)::text from app.audit_log'),
  '0',
  'audit_log_select_admin: a user with session mfa also sees 0 rows'
);
call pg_temp.act('', 'none', 'req-7');
select is(
  pg_temp.query_as('app_authenticated', 'select count(*)::text from app.audit_log'),
  '0',
  'audit_log_select_admin: without an actor 0 rows'
);

-- audit/AC-8: audit_log_definer_select.
select ok(
  (select case when v ~ '^[0-9]+$' then v::integer > 2 else false end
   from (select pg_temp.query_as('app_definer', 'select count(*)::text from app.audit_log') as v) s),
  'audit_log_definer_select: app_definer sees all rows'
);

-- audit/AC-9: app_authenticated never writes; api_user and auth_service have no privilege at all.
call pg_temp.act('alog-admin', 'mfa', 'req-9');
select results_eq(
  $$select p.stmt, left(pg_temp.try_as('app_authenticated', p.stmt), 5)
    from (values
      ($s$insert into app.audit_log (action) values ('a.b')$s$),
      ($s$update app.audit_log set action = 'a.b'$s$),
      ($s$delete from app.audit_log$s$),
      ($s$truncate app.audit_log$s$)
    ) p (stmt) order by 1$$,
  $$values ('delete from app.audit_log', '42501'), ('insert into app.audit_log (action) values (''a.b'')', '42501'),
           ('truncate app.audit_log', '42501'), ('update app.audit_log set action = ''a.b''', '42501')$$,
  'app_authenticated: insert, update, delete and truncate on app.audit_log fail with 42501, also as an admin with MFA (audit/AC-9)'
);
select is(
  (select count(*)::integer
   from (values ('api_user'), ('auth_service')) r (rolname)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p (recht)
   where coalesce(pg_catalog.has_table_privilege(r.rolname, to_regclass('app.audit_log'), p.recht), true)
      or case when p.recht in ('select', 'insert', 'update', 'references')
              then coalesce(pg_catalog.has_any_column_privilege(r.rolname, to_regclass('app.audit_log'), p.recht), true)
              else false end),
  0,
  'api_user and auth_service: no privilege at all on app.audit_log (audit/AC-9)'
);
select is(
  (select count(*)::integer
   from (values ('app_authenticated'), ('app_definer')) r (rolname)
   cross join (values ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p (recht)
   where not (r.rolname = 'app_definer' and p.recht = 'delete') -- since jobs/AC-6 app_definer may delete (within the period policy)
     and coalesce(pg_catalog.has_table_privilege(r.rolname, to_regclass('app.audit_log'), p.recht), true)
      or (p.recht = 'update' and coalesce(pg_catalog.has_any_column_privilege(r.rolname, to_regclass('app.audit_log'), 'update'), true))),
  0,
  'app_authenticated and app_definer: no update, delete, truncate, references or trigger on app.audit_log (audit/AC-9)'
);

-- audit/AC-10 (changed by ADR 0103): nobody updates; delete only after retention (jobs/AC-6), even when 0 rows match.
select results_eq(
  $$select r.rol, p.stmt, left(pg_temp.try_as(r.rol, p.stmt), 5)
    from (values ('app_definer')) r (rol)
    cross join (values
      ($s$update app.audit_log set action = 'a.b'$s$), ($s$update app.audit_log set action = 'a.b' where false$s$),
      ($s$delete from app.audit_log$s$), ($s$delete from app.audit_log where false$s$), ($s$truncate app.audit_log$s$)
    ) p (stmt) order by 2$$,
  $$values ('app_definer', 'delete from app.audit_log', '00000'), ('app_definer', 'delete from app.audit_log where false', '00000'),
           ('app_definer', 'truncate app.audit_log', '42501'), ('app_definer', 'update app.audit_log set action = ''a.b''', '42501'),
           ('app_definer', 'update app.audit_log set action = ''a.b'' where false', '42501')$$,
  'app_definer: update and truncate on app.audit_log fail with 42501, also with where false; delete touches 0 rows as long as no row has expired (audit/AC-10, jobs/AC-6)'
);
select results_eq(
  $$select p.stmt, pg_temp.try_as('app_migrator', p.stmt)
    from (values
      ($s$update app.audit_log set action = 'a.b'$s$), ($s$update app.audit_log set action = 'a.b' where false$s$),
      ($s$delete from app.audit_log$s$), ($s$delete from app.audit_log where false$s$), ($s$truncate app.audit_log$s$)
    ) p (stmt) order by 1$$,
  $$values ('delete from app.audit_log', '00000'),
           ('delete from app.audit_log where false', '00000'),
           ('truncate app.audit_log', '42501|audit log is append-only'),
           ('update app.audit_log set action = ''a.b''', '42501|audit log is append-only'),
           ('update app.audit_log set action = ''a.b'' where false', '42501|audit log is append-only')$$,
  'app_migrator (owner): update and truncate fail with 42501 through the guard trigger, also with where false; delete touches 0 rows under FORCE RLS (audit/AC-10, jobs/AC-6)'
);

-- audit/AC-11: app.assign_role by an admin with MFA, user -> admin.
call pg_temp.act('alog-admin', 'mfa', 'req-11');
select is(pg_temp.try_as('app_authenticated', $$select app.assign_role('alog-promote', 'admin')$$), '00000', 'setup: the admin makes alog-promote admin');
select is(
  pg_temp.query_as('app_definer', $$select jsonb_build_object('n', count(*),
      'rows', jsonb_agg(jsonb_build_object('actor_id', actor_id, 'db_role_is_session_user', db_role = session_user,
        'action', action, 'target_type', target_type, 'target_id', target_id, 'details', details, 'request_id', request_id)))::text
    from app.audit_log where request_id = 'req-11'$$)::jsonb,
  '{"n": 1, "rows": [{"actor_id": "alog-admin", "db_role_is_session_user": true, "action": "core.role.assign", "target_type": "account", "target_id": "alog-promote", "details": {"role": "admin", "previous": "user"}, "request_id": "req-11"}]}'::jsonb,
  'app.assign_role: writes exactly one row with actor, db_role, target, details and request_id (audit/AC-11)'
);

-- audit/AC-14: blocking and unblocking write only on a real change.
call pg_temp.act('alog-admin', 'mfa', 'req-14a');
select is(pg_temp.try_as('app_authenticated', $$select app.set_account_blocked('alog-victim', true)$$), '00000', 'setup: block');
select is(
  pg_temp.query_as('app_definer', $$select jsonb_build_object('n', count(*), 'actions', jsonb_agg(action), 'actors', jsonb_agg(actor_id),
      'types', jsonb_agg(target_type), 'targets', jsonb_agg(target_id), 'details', jsonb_agg(details))::text
    from app.audit_log where request_id = 'req-14a'$$)::jsonb,
  '{"n": 1, "actions": ["core.account.block"], "actors": ["alog-admin"], "types": ["account"], "targets": ["alog-victim"], "details": [{}]}'::jsonb,
  'app.set_account_blocked: blocking writes one core.account.block row with details {} (audit/AC-14)'
);
call pg_temp.act('alog-admin', 'mfa', 'req-14b');
select is(pg_temp.try_as('app_authenticated', $$select app.set_account_blocked('alog-victim', true)$$), '00000', 'setup: blocking again is no error');
select is(
  pg_temp.query_as('app_definer', $$select count(*)::text from app.audit_log where request_id = 'req-14b'$$),
  '0',
  'app.set_account_blocked: blocking a blocked account again writes no second row (audit/AC-14)'
);
call pg_temp.act('alog-admin', 'mfa', 'req-14c');
select is(pg_temp.try_as('app_authenticated', $$select app.set_account_blocked('alog-victim', false)$$), '00000', 'setup: unblock');
select is(
  pg_temp.query_as('app_definer', $$select jsonb_build_object('n', count(*), 'actions', jsonb_agg(action), 'details', jsonb_agg(details))::text
    from app.audit_log where request_id = 'req-14c'$$)::jsonb,
  '{"n": 1, "actions": ["core.account.unblock"], "details": [{}]}'::jsonb,
  'app.set_account_blocked: unblocking writes one core.account.unblock row (audit/AC-14)'
);
call pg_temp.act('alog-admin', 'mfa', 'req-14d');
select is(pg_temp.try_as('app_authenticated', $$select app.set_account_blocked('alog-victim', false)$$), '00000', 'setup: unblocking again is no error');
select is(pg_temp.try_as('app_authenticated', $$select app.set_account_blocked('alog-user', false)$$), '00000', 'setup: unblocking an account that is not blocked is no error');
select is(
  pg_temp.query_as('app_definer', $$select count(*)::text from app.audit_log where request_id = 'req-14d'$$),
  '0',
  'app.set_account_blocked: unblocking an account that is not blocked writes nothing (audit/AC-14)'
);

-- audit/AC-16: app.audit refuses and succeeds at the limits.
call pg_temp.act('', 'none', 'req-16');
select is(
  left(pg_temp.try_as('app_authenticated', $$select app.audit('note.archive', 'note', 'n16', '{}'::jsonb)$$), 5),
  '42501',
  'app.audit: without an actor 42501 (audit/AC-16)'
);
call pg_temp.act('alog-user', 'password', 'req-16');
select results_eq(
  $$select r.omschrijving, left(pg_temp.try_as('app_authenticated', r.stmt), 5)
    from (values
      ('action with core. prefix', $s$select app.audit('core.x.y', 'note', 'n16', '{}'::jsonb)$s$),
      ('target_type account', $s$select app.audit('note.archive', 'account', 'n16', '{}'::jsonb)$s$),
      ('target_id with @', $s$select app.audit('note.archive', 'note', 'a@b', '{}'::jsonb)$s$),
      ('target_id with space', $s$select app.audit('note.archive', 'note', 'a b', '{}'::jsonb)$s$),
      ('target_id of 129 characters', $s$select app.audit('note.archive', 'note', repeat('a', 129), '{}'::jsonb)$s$),
      ('details not an object', $s$select app.audit('note.archive', 'note', 'n16', '[]'::jsonb)$s$),
      ('details of 2049 bytes', format($s$select app.audit('note.archive', 'note', 'n16', %L::jsonb)$s$, pg_temp.details_of_size(2049)))
    ) r (omschrijving, stmt) order by r.omschrijving collate "C"$$,
  $$values ('action with core. prefix', '22023'), ('details not an object', '23514'), ('details of 2049 bytes', '23514'),
           ('target_id of 129 characters', '23514'), ('target_id with @', '23514'), ('target_id with space', '23514'),
           ('target_type account', '22023')$$,
  'app.audit: a core. action and target_type account give 22023; an invalid target_id or details give 23514 (audit/AC-16)'
);
select results_eq(
  $$select left(pg_temp.try_as('app_authenticated', format($s$select app.audit('note.archive', 'note', 'n16', %L::jsonb)$s$, pg_temp.details_of_size(2048))), 5),
          left(pg_temp.try_as('app_authenticated', $s$select app.audit('note.archive', 'note', repeat('a', 128), '{}'::jsonb)$s$), 5)$$,
  $$values ('00000', '00000')$$,
  'app.audit: details of exactly 2048 bytes and a target_id of 128 characters succeed (audit/AC-16)'
);
select is(
  pg_temp.query_as('app_definer', $$select count(*)::text from app.audit_log where request_id = 'req-16'$$),
  '2',
  'app.audit: only the two valid calls left a row (audit/AC-16)'
);

-- audit/AC-17: the actor is always app.current_user_id().
call pg_temp.act('alog-user', 'password', 'req-17');
select is(
  pg_temp.try_as('app_authenticated', $$select app.audit('note.archive', 'note', 'n17', '{"actor_id": "alog-admin"}'::jsonb)$$),
  '00000',
  'setup: app.audit with an actor_id in details'
);
select is(
  pg_temp.query_as('app_definer', $$select jsonb_build_object('n', count(*), 'actors', jsonb_agg(actor_id), 'requests', jsonb_agg(request_id),
      'types', jsonb_agg(target_type))::text from app.audit_log where request_id = 'req-17'$$)::jsonb,
  '{"n": 1, "actors": ["alog-user"], "requests": ["req-17"], "types": ["note"]}'::jsonb,
  'app.audit: actor_id is the actor of the session and request_id comes from app.request_id(); no parameter chooses the actor (audit/AC-17)'
);

-- audit/AC-18: app.audit_account_action.
call pg_temp.act('alog-user', 'mfa', 'req-18');
select is(left(pg_temp.try_as('app_authenticated', $$select app.audit_account_action('core.account.invite', 'alog-victim')$$), 5), '42501', 'app.audit_account_action: a user (even with MFA) gets 42501 (audit/AC-18)');
call pg_temp.act('alog-admin', 'password', 'req-18');
select is(left(pg_temp.try_as('app_authenticated', $$select app.audit_account_action('core.account.invite', 'alog-victim')$$), 5), '42501', 'app.audit_account_action: an admin without MFA gets 42501 (audit/AC-18)');
call pg_temp.act('alog-admin', 'mfa', 'req-18');
select results_eq(
  $$select r.actie, left(pg_temp.try_as('app_authenticated', format($s$select app.audit_account_action(%L, 'alog-victim')$s$, r.actie)), 5)
    from (values ('core.account.block'), ('core.account.unblock'), ('core.role.assign'), ('note.archive'), ('core.account.delete')) r (actie)
    order by 1$$,
  $$values ('core.account.block', '22023'), ('core.account.delete', '22023'), ('core.account.unblock', '22023'),
           ('core.role.assign', '22023'), ('note.archive', '22023')$$,
  'app.audit_account_action: an action outside invite, reinvite, revoke and reset_link gives 22023 (audit/AC-18)'
);
select results_eq(
  $$select r.actie, left(pg_temp.try_as('app_authenticated', format($s$select app.audit_account_action(%L, 'alog-victim')$s$, r.actie)), 5)
    from (values ('core.account.invite'), ('core.account.reinvite'), ('core.account.revoke'), ('core.account.reset_link')) r (actie)
    order by 1$$,
  $$values ('core.account.invite', '00000'), ('core.account.reinvite', '00000'), ('core.account.reset_link', '00000'),
           ('core.account.revoke', '00000')$$,
  'app.audit_account_action: an admin with MFA may record the four actions (audit/AC-18)'
);
select is(
  pg_temp.query_as('app_definer', $$select jsonb_build_object('n', count(*), 'types', jsonb_agg(distinct target_type), 'targets', jsonb_agg(distinct target_id),
      'details', jsonb_agg(distinct details), 'actors', jsonb_agg(distinct actor_id), 'requests', jsonb_agg(distinct request_id))::text
    from app.audit_log where request_id = 'req-18'$$)::jsonb,
  '{"n": 4, "types": ["account"], "targets": ["alog-victim"], "details": [{}], "actors": ["alog-admin"], "requests": ["req-18"]}'::jsonb,
  'app.audit_account_action: writes target_type account, details {} and the actor and request_id of the session (audit/AC-18)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$select app.audit_account_action('core.account.invite', 'a@b')$$), 5),
  '23514',
  'app.audit_account_action: an invalid target_id gives 23514'
);

-- audit/AC-20: a row of an action that fails afterwards rolls back with it.
call pg_temp.act('alog-user', 'password', 'req-20a');
select is(
  left(pg_temp.try_as('app_authenticated', $sql$do $x$ begin
    perform app.audit('note.archive', 'note', 'n20', '{}'::jsonb);
    raise exception 'boom';
  end $x$$sql$), 5),
  'P0001',
  'setup: app.audit followed by an error in the same transaction'
);
select is(
  pg_temp.query_as('app_definer', $$select count(*)::text from app.audit_log where request_id = 'req-20a'$$),
  '0',
  'app.audit: after an error after the write the row rolls back with it (audit/AC-20)'
);
call pg_temp.act('alog-user', 'password', 'req-20b');
select is(
  pg_temp.try_as('app_authenticated', $$select app.audit('note.archive', 'note', 'n20', '{}'::jsonb)$$),
  '00000',
  'setup: control without an error'
);
select is(
  pg_temp.query_as('app_definer', $$select count(*)::text from app.audit_log where request_id = 'req-20b'$$),
  '1',
  'control: without an error the row stays'
);

-- Last-admin rule (audit/AC-13, audit/AC-15). First demote alog-admin2: alog-admin is then the only countable admin
-- (alog-promote is admin without a credential account).
call pg_temp.act('alog-admin', 'mfa', 'req-13a');
select is(pg_temp.try_as('app_authenticated', $$select app.assign_role('alog-admin2', 'user')$$), '00000', 'setup: demote one of two countable admins');
select is(
  pg_temp.query_as('app_definer', $$select (to_jsonb(a) - 'id' - 'at' - 'db_role')::text from app.audit_log a where a.request_id = 'req-13a'$$)::jsonb,
  '{"actor_id": "alog-admin", "action": "core.role.assign", "target_type": "account", "target_id": "alog-admin2", "request_id": "req-13a", "details": {"role": "user", "previous": "admin"}}'::jsonb,
  'app.assign_role: a demotion writes role and previous (audit/AC-11)'
);
call pg_temp.act('alog-promote', 'mfa', 'req-13b');
select is(
  pg_temp.try_as('app_authenticated', $$select app.assign_role('alog-admin', 'user')$$),
  'P0001|LAST_ADMIN',
  'app.assign_role: demoting the only countable admin fails with LAST_ADMIN (audit/AC-13)'
);
select is(
  pg_temp.query_as('app_definer', $$select count(*)::text from app.audit_log where request_id = 'req-13b'$$),
  '0',
  'app.assign_role: a failed action leaves no row (audit/AC-13)'
);
call pg_temp.act('alog-promote', 'mfa', 'req-15');
select is(pg_temp.try_as('app_authenticated', $$select app.set_account_blocked('alog-admin', true)$$), 'P0001|LAST_ADMIN', 'app.set_account_blocked: blocking the only countable admin fails with LAST_ADMIN (audit/AC-15)');
call pg_temp.act('alog-admin', 'mfa', 'req-15');
select is(pg_temp.try_as('app_authenticated', $$select app.set_account_blocked('alog-admin', true)$$), 'P0001|OWN_ACCOUNT', 'app.set_account_blocked: blocking yourself fails with OWN_ACCOUNT (audit/AC-15)');
select is(pg_temp.try_as('app_authenticated', $$select app.set_account_blocked('alog-invited', true)$$), 'P0001|ACCOUNT_INVITED', 'app.set_account_blocked: blocking an invited account fails with ACCOUNT_INVITED (audit/AC-15)');
select is(pg_temp.try_as('app_authenticated', $$select app.set_account_blocked('alog-does-not-exist', true)$$), 'P0001|NOT_FOUND', 'app.set_account_blocked: blocking an unknown account fails with NOT_FOUND (audit/AC-15)');
call pg_temp.act('alog-user', 'password', 'req-15');
select is(left(pg_temp.try_as('app_authenticated', $$select app.set_account_blocked('alog-victim', true)$$), 5), '42501', 'app.set_account_blocked: a user gets 42501 (audit/AC-15)');
call pg_temp.act('alog-admin', 'password', 'req-15');
select is(left(pg_temp.try_as('app_authenticated', $$select app.set_account_blocked('alog-victim', true)$$), 5), '42501', 'app.set_account_blocked: an admin without MFA gets 42501 (audit/AC-15)');
select is(
  pg_temp.query_as('app_definer', $$select count(*)::text from app.audit_log where request_id = 'req-15'$$),
  '0',
  'app.set_account_blocked: a failed block leaves no row (audit/AC-15)'
);


-- jobs/AC-6 (spec achtergrondtaken, deel A): audit_log_definer_delete. The owner inserts rows with their own timestamp;
-- app_definer may not insert column at; app_migrator, a member of app_definer, falls under the same policy (FORCE RLS).
select lives_ok(
  $$insert into app.audit_log (at, action, request_id) values
      (pg_catalog.now() - interval '2 years', 'ret.old', 'ret-old'),
      (pg_catalog.now() - interval '364 days', 'ret.nearly', 'ret-364'),
      (pg_catalog.now(), 'ret.new', 'ret-new')$$,
  'setup: a row of 2 years, one of 364 days and one of today'
);
select is(
  pg_temp.query_as('app_migrator', $$with d as (delete from app.audit_log where request_id = 'ret-new' returning 1) select count(*)::text from d$$),
  '0',
  'audit_log_definer_delete: as app_migrator (member of app_definer, under FORCE RLS) delete of a row of today touches 0 rows'
);
select is(
  pg_temp.query_as('app_definer', $$with d as (delete from app.audit_log where request_id = 'ret-new' returning 1) select count(*)::text from d$$),
  '0',
  'audit_log_definer_delete: as app_definer delete of a row of today touches 0 rows'
);
select is(
  pg_temp.query_as('app_definer', $$with d as (delete from app.audit_log where request_id = 'ret-364' returning 1) select count(*)::text from d$$),
  '0',
  'audit_log_definer_delete: as app_definer a row 364 days old stays'
);
select is(
  pg_temp.query_as('app_definer', $$with d as (delete from app.audit_log where request_id = 'ret-old' returning 1) select count(*)::text from d$$),
  '1',
  'audit_log_definer_delete: as app_definer delete removes a row with at older than 1 year'
);
select is(
  pg_temp.query_as('app_definer', $$select count(*)::text from app.audit_log where request_id like 'ret-%'$$),
  '2',
  'audit_log_definer_delete: after the deletes only the row of 364 days and the one of today are still in the table'
);

-- jobs/AC-7: audit_log_delete_expired_only. Whoever bypasses RLS (the owner after no force) hits the row trigger.
-- Everything inside this rolled-back transaction.
select lives_ok($$alter table app.audit_log no force row level security$$, 'setup: FORCE RLS off as owner, only in this transaction');
select is(
  pg_temp.try_as('app_migrator', $$delete from app.audit_log where request_id = 'ret-new'$$) ~ '^42501\|',
  true,
  'audit_log_delete_expired_only: without FORCE the row trigger refuses deleting a row of today with 42501'
);
select is(
  pg_temp.try_as('app_migrator', $$delete from app.audit_log where request_id = 'ret-364'$$) ~ '^42501\|',
  true,
  'audit_log_delete_expired_only: a row of 364 days (within the period) is refused too'
);
select lives_ok(
  $$insert into app.audit_log (at, action, request_id) values (pg_catalog.now() - interval '366 days', 'ret.expired', 'ret-366')$$,
  'setup: a row of 366 days'
);
select is(
  pg_temp.query_as('app_migrator', $$with d as (delete from app.audit_log where request_id = 'ret-366' returning 1) select count(*)::text from d$$),
  '1',
  'audit_log_delete_expired_only: a row of 366 days may go (without FORCE, through the trigger)'
);
select results_eq(
  $$select p.stmt, pg_temp.try_as('app_migrator', p.stmt)
    from (values ($s$update app.audit_log set action = 'a.b'$s$), ($s$truncate app.audit_log$s$)) p (stmt) order by 1$$,
  $$values ('truncate app.audit_log', '42501|audit log is append-only'),
           ('update app.audit_log set action = ''a.b''', '42501|audit log is append-only')$$,
  'audit_log_delete_expired_only: update and truncate stay refused for the owner without FORCE too (42501)'
);
select is(
  pg_temp.query_as('app_migrator', $$select count(*)::text from app.audit_log where request_id in ('ret-364', 'ret-new')$$),
  '2',
  'audit_log_delete_expired_only: the refused rows are still there'
);

select * from finish();
rollback;
