-- app.mail_outbox and its functions (spec mail-outbox, deel A: outbox/AC-1 to AC-12, AC-35, AC-36 and AC-45; ADR 0050
-- point 4): table, CHECKs, indexes, grants, four policies by name, cleanup through the retention catalogue,
-- app.enqueue_mail (client) and app.claim_mail, app.mark_mail_sent, app.mark_mail_failed (class job). All rolls back.
-- Everything that touches the new objects is text in an assert or in a plpgsql helper that catches errors, so a
-- missing migration shows up as a failing assert and not as an aborted script. The helpers switch role per call
-- (like the test kit); pgTAP itself never runs as app_definer, app_authenticated or app_jobs. Requires app_migrator to
-- SET ROLE app_jobs (db/init/02-test-tools.sql). The owner (app_migrator, in app_definer) inserts rows with own times.
-- Within one transaction now() is fixed: we simulate an expired lease by setting locked_until in the past.
begin;
set search_path = tap, public;
select plan(117);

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

-- Setup: runs SQL as the current role and reports an error only as a warning (the asserts after it then fail).
create procedure pg_temp.prep(p_sql text) language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise warning 'voorbereiding mislukt: % (%)', sqlerrm, sqlstate;
  end;
end $$;

-- Sets the actor as withUser() sets it (set_config with is_local = true).
create procedure pg_temp.act(p_user text, p_strength text) language sql as $$
  select set_config('app.user_id', p_user, true), set_config('app.session_strength', p_strength, true)
$$;

-- app.enqueue_mail as app_authenticated with the set actor.
create function pg_temp.enq(p_user text, p_kind text default 'core.invitation') returns text language sql as $$
  select pg_temp.try_as('app_authenticated', format('select app.enqueue_mail(%L, %L)', p_kind, p_user))
$$;

-- app.claim_mail as app_jobs: 'user:attempts' per claimed row (by id), '-' without a row, 'ERROR sqlstate' on an error.
create function pg_temp.claim(p_limit integer, p_lease integer, p_max integer) returns text language sql as $$
  select pg_temp.query_as('app_jobs', format(
    $q$select coalesce(string_agg(c.user_id || ':' || c.attempts, ',' order by c.id), '-') from app.claim_mail(%s, %s, %s) c$q$,
    p_limit, p_lease, p_max))
$$;

-- The id of a user's newest row, and a snapshot of that row as text.
create function pg_temp.id_of(p_user text) returns bigint language plpgsql as $$
begin
  return (select m.id from app.mail_outbox m where m.user_id = p_user order by m.id desc limit 1);
end $$;
create function pg_temp.snap(p_user text) returns text language plpgsql as $$
begin
  return (select to_jsonb(m)::text from app.mail_outbox m where m.user_id = p_user order by m.id desc limit 1);
end $$;
create temp table snaps (k text primary key, v text);
create procedure pg_temp.keep(p_key text, p_user text) language plpgsql as $$
begin
  insert into snaps values (p_key, pg_temp.snap(p_user));
end $$;

-- Insert a row as owner (core kind without an address, or an app kind with an address), then claim one row.
create procedure pg_temp.seed(p_user text, p_recipient text default null) language plpgsql as $$
begin
  insert into app.mail_outbox (kind, user_id, recipient)
    values (case when p_recipient is null then 'core.invitation' else 'app.note' end, p_user, p_recipient);
exception when others then
  raise warning 'seed mislukt: % (%)', sqlerrm, sqlstate;
end $$;
create procedure pg_temp.seed_claimed(p_user text, p_recipient text default null) language plpgsql as $$
begin
  call pg_temp.seed(p_user, p_recipient);
  -- Claim the seeded row directly (lease 300 s, attempts + 1): claim_mail(1, ...) picks up the first waiting row
  -- (send_after, id) and that can be another row from an earlier case, which left the seeded row unclaimed.
  update app.mail_outbox set locked_until = pg_catalog.now() + interval '300 seconds', attempts = attempts + 1
    where id = pg_temp.id_of(p_user);
end $$;

-- The SQL of app.mark_mail_sent and app.mark_mail_failed for a user's newest row.
create function pg_temp.sent_sql(p_user text, p_attempt integer) returns text language sql as $$
  select format('select app.mark_mail_sent(%s, %s)::text', pg_temp.id_of(p_user), p_attempt)
$$;
create function pg_temp.failed_sql(p_user text, p_attempt integer, p_error text, p_max integer, p_backoff integer)
  returns text language sql as $$
  select format('select app.mark_mail_failed(%s, %s, %L, %s, %s)::text', pg_temp.id_of(p_user), p_attempt, p_error, p_max, p_backoff)
$$;

-- Test users (better_auth has no RLS; app_migrator is owner). mo-admin is admin, mo-user a regular user.
insert into better_auth."user" (id, name, email, "emailVerified")
select 'mo-' || n, 'Mo ' || n, 'mo-' || n || '@test.local', true
from unnest(array['admin', 'user', 'pol', 'del', 'purge', 'chk', 't1', 't2', 't3', 'd', 'e', 'f', 'cas', 'keep',
                  'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 's2', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6',
                  'v1', 'x1', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7']) n;
do $$ begin
  perform app.assign_role('mo-admin', 'admin');
  perform app.assign_role('mo-user', 'user');
end $$;

select ok(
  pg_catalog.pg_has_role('app_migrator', 'app_jobs', 'set') and pg_catalog.pg_has_role('app_migrator', 'app_definer', 'set')
    and pg_catalog.pg_has_role('app_migrator', 'app_authenticated', 'set'),
  'test environment: app_migrator may SET ROLE app_jobs, app_definer and app_authenticated (db/init/02-test-tools.sql)'
);

-- ===== outbox/AC-1: the table =====
select results_eq(
  $$select c.relrowsecurity, c.relforcerowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('app.mail_outbox')$$,
  $$values (true, true)$$,
  'app.mail_outbox: RLS on and forced (outbox/AC-1)'
);
select results_eq(
  $$select a.attname::text collate "default", pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull,
           a.attidentity::text collate "default"
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('app.mail_outbox') and a.attnum > 0 and not a.attisdropped order by a.attnum$$,
  $$values ('id', 'bigint', true, 'a'), ('kind', 'text', true, ''), ('user_id', 'text', true, ''), ('recipient', 'text', false, ''),
           ('send_after', 'timestamp with time zone', true, ''), ('attempts', 'integer', true, ''),
           ('locked_until', 'timestamp with time zone', false, ''), ('sent_at', 'timestamp with time zone', false, ''),
           ('failed_at', 'timestamp with time zone', false, ''), ('last_error', 'text', false, ''),
           ('created_at', 'timestamp with time zone', true, '')$$,
  'app.mail_outbox: columns and types from the spec (id generated always as identity, user_id not null) (outbox/AC-1)'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
    where k.conrelid = to_regclass('app.mail_outbox') and k.contype = 'p'$$,
  $$values ('id')$$,
  'app.mail_outbox: id is the primary key (outbox/AC-1)'
);
select results_eq(
  $$select a.attname::text collate "default",
           case a.attname::text
             when 'send_after' then e ~* '^(pg_catalog\.)?now\(\)$'
             when 'created_at' then e ~* '^(pg_catalog\.)?now\(\)$'
             when 'attempts' then e = '0'
             else false end
    from (select a.attname, pg_catalog.pg_get_expr(d.adbin, d.adrelid) as e
          from pg_catalog.pg_attrdef d join pg_catalog.pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
          where d.adrelid = to_regclass('app.mail_outbox')) a order by 1$$,
  $$values ('attempts', true), ('created_at', true), ('send_after', true)$$,
  'app.mail_outbox: defaults send_after = now(), attempts = 0, created_at = now() (outbox/AC-1)'
);
select results_eq(
  $$select a.attname::text collate "default", k.confdeltype::text collate "default", k.confrelid::regclass::text collate "default"
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
    where k.conrelid = to_regclass('app.mail_outbox') and k.contype = 'f'$$,
  $$values ('user_id', 'c', 'better_auth."user"')$$,
  'app.mail_outbox: user_id references better_auth."user"(id) with on delete cascade (outbox/AC-1, outbox/AC-12)'
);
select results_eq(
  $$select r.rowtype, left(pg_temp.try_as('app_migrator', r.stmt), 5)
    from (values
      ('kind with capital', $s$insert into app.mail_outbox (kind, user_id) values ('Core.invitation', 'mo-chk')$s$),
      ('kind without dot', $s$insert into app.mail_outbox (kind, user_id) values ('core', 'mo-chk')$s$),
      ('kind ends with dot', $s$insert into app.mail_outbox (kind, user_id) values ('core.', 'mo-chk')$s$),
      ('attempts negative', $s$insert into app.mail_outbox (kind, user_id, attempts) values ('core.invitation', 'mo-chk', -1)$s$),
      ('sent and failed both', $s$insert into app.mail_outbox (kind, user_id, sent_at, failed_at) values ('core.invitation', 'mo-chk', pg_catalog.now(), pg_catalog.now())$s$),
      ('last_error outside the list', $s$insert into app.mail_outbox (kind, user_id, last_error) values ('core.invitation', 'mo-chk', 'BOGUS')$s$),
      ('recipient after sending', $s$insert into app.mail_outbox (kind, user_id, recipient, sent_at) values ('app.note', 'mo-chk', 'a@test.local', pg_catalog.now())$s$),
      ('recipient after failure', $s$insert into app.mail_outbox (kind, user_id, recipient, failed_at) values ('app.note', 'mo-chk', 'a@test.local', pg_catalog.now())$s$)
    ) r (rowtype, stmt) order by r.rowtype collate "C"$$,
  $$values ('attempts negative', '23514'), ('kind ends with dot', '23514'), ('kind with capital', '23514'),
           ('kind without dot', '23514'), ('last_error outside the list', '23514'), ('recipient after failure', '23514'),
           ('recipient after sending', '23514'), ('sent and failed both', '23514')$$,
  'app.mail_outbox: the CHECKs on kind, attempts, sent_at/failed_at, last_error and recipient refuse with 23514 (outbox/AC-1)'
);
select results_eq(
  $$select r.rowtype, pg_temp.try_as('app_migrator', r.stmt)
    from (values
      ('kind core.password_reset', $s$insert into app.mail_outbox (kind, user_id) values ('core.password_reset', 'mo-chk')$s$),
      ('kind with underscore and three parts', $s$insert into app.mail_outbox (kind, user_id) values ('app.note_x.y', 'mo-chk')$s$),
      ('app-kind with address', $s$insert into app.mail_outbox (kind, user_id, recipient) values ('app.note', 'mo-chk', 'a@test.local')$s$),
      ('sent without address', $s$insert into app.mail_outbox (kind, user_id, sent_at, last_error) values ('core.invitation', 'mo-chk', pg_catalog.now(), 'SMTP_ERROR')$s$),
      ('failed without address', $s$insert into app.mail_outbox (kind, user_id, failed_at, last_error, attempts) values ('core.invitation', 'mo-chk', pg_catalog.now(), 'INTERNAL_ERROR', 5)$s$)
    ) r (rowtype, stmt) order by r.rowtype collate "C"$$,
  $$values ('app-kind with address', '00000'), ('failed without address', '00000'), ('kind core.password_reset', '00000'),
           ('kind with underscore and three parts', '00000'), ('sent without address', '00000')$$,
  'app.mail_outbox: valid combinations are not refused (control on the CHECKs, outbox/AC-1)'
);
select is(
  (select count(*)::integer from pg_catalog.pg_indexes
   where schemaname = 'app' and tablename = 'mail_outbox' and indexdef ~ '\(send_after, id\)'
     and indexdef ~ 'sent_at IS NULL' and indexdef ~ 'failed_at IS NULL'),
  1,
  'app.mail_outbox: index (send_after, id) where sent_at is null and failed_at is null (claim) (outbox/AC-1)'
);
select is(
  (select count(*)::integer from pg_catalog.pg_indexes
   where schemaname = 'app' and tablename = 'mail_outbox' and indexdef ~ '\(user_id, kind, created_at\)'),
  1,
  'app.mail_outbox: index (user_id, kind, created_at) (status, duplicate check, export) (outbox/AC-1)'
);
select is(
  (select count(*)::integer from pg_catalog.pg_index i where i.indrelid = to_regclass('app.mail_outbox') and i.indisunique),
  1,
  'app.mail_outbox: no unique index besides the primary key (decision OV-6, outbox/AC-1)'
);
select results_eq(
  $$select coalesce(g.rolname, 'PUBLIC')::text collate "default", a.privilege_type::text collate "default"
    from pg_catalog.pg_class c
    cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
    left join pg_catalog.pg_roles g on g.oid = a.grantee
    where c.oid = to_regclass('app.mail_outbox') and a.grantee <> c.relowner order by 1, 2$$,
  $$values ('app_definer', 'DELETE'), ('app_definer', 'SELECT')$$,
  'app.mail_outbox: the table grants are only select and delete for app_definer (outbox/AC-1)'
);
select results_eq(
  $$select coalesce(g.rolname, 'PUBLIC')::text collate "default", a.privilege_type::text collate "default", att.attname::text collate "default"
    from pg_catalog.pg_attribute att
    cross join lateral pg_catalog.aclexplode(att.attacl) a
    left join pg_catalog.pg_roles g on g.oid = a.grantee
    where att.attrelid = to_regclass('app.mail_outbox') and att.attnum > 0 and not att.attisdropped and att.attacl is not null
    order by 1, 2, 3$$,
  $$values ('app_definer', 'INSERT', 'kind'), ('app_definer', 'INSERT', 'recipient'), ('app_definer', 'INSERT', 'user_id'),
           ('app_definer', 'UPDATE', 'attempts'), ('app_definer', 'UPDATE', 'failed_at'), ('app_definer', 'UPDATE', 'last_error'),
           ('app_definer', 'UPDATE', 'locked_until'), ('app_definer', 'UPDATE', 'recipient'), ('app_definer', 'UPDATE', 'send_after'),
           ('app_definer', 'UPDATE', 'sent_at')$$,
  'app.mail_outbox: the column grants are insert (kind, user_id, recipient) and update (attempts, locked_until, send_after, sent_at, failed_at, last_error, recipient) for app_definer (outbox/AC-1)'
);
select is(
  (select count(*)::integer
   from (values ('app_authenticated'), ('api_user'), ('auth_service'), ('app_jobs'), ('public')) r (rolname)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p (recht)
   where coalesce(pg_catalog.has_table_privilege(r.rolname, to_regclass('app.mail_outbox'), p.recht), true)
      or case when p.recht in ('select', 'insert', 'update', 'references')
              then coalesce(pg_catalog.has_any_column_privilege(r.rolname, to_regclass('app.mail_outbox'), p.recht), true)
              else false end),
  0,
  'app.mail_outbox: app_authenticated, api_user, auth_service, app_jobs and PUBLIC have no privilege at all (outbox/AC-1)'
);
select results_eq(
  $$select p.policyname::text collate "default", p.cmd::text collate "default", p.roles::text collate "default",
           p.permissive::text collate "default",
           case p.policyname::text
             when 'mail_outbox_definer_delete' then p.qual ~ 'created_at < .*retention_cutoff' and p.with_check is null
             when 'mail_outbox_definer_insert' then p.qual is null and p.with_check = 'true'
             else p.qual = 'true' and (p.with_check is null or p.with_check = 'true') end
    from pg_catalog.pg_policies p where p.schemaname = 'app' and p.tablename = 'mail_outbox' order by 1$$,
  $$values ('mail_outbox_definer_delete', 'DELETE', '{app_definer}', 'PERMISSIVE', true),
           ('mail_outbox_definer_insert', 'INSERT', '{app_definer}', 'PERMISSIVE', true),
           ('mail_outbox_definer_select', 'SELECT', '{app_definer}', 'PERMISSIVE', true),
           ('mail_outbox_definer_update', 'UPDATE', '{app_definer}', 'PERMISSIVE', true)$$,
  'app.mail_outbox: exactly four policies to app_definer, one per command, delete with app.retention_cutoff (outbox/AC-1)'
);

-- ===== outbox/AC-2: the policies by name =====
select is(
  pg_temp.try_as('app_definer', $$insert into app.mail_outbox (kind, user_id, recipient) values ('app.note', 'mo-pol', 'pol@test.local')$$),
  '00000',
  'mail_outbox_definer_insert: as app_definer an insert of kind, user_id and recipient succeeds (outbox/AC-2)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$insert into app.mail_outbox (kind, user_id, recipient) values ('app.note', 'mo-pol', 'pol2@test.local')$$), 5),
  '42501',
  'mail_outbox_definer_insert: as app_authenticated insert fails with 42501 (outbox/AC-2)'
);
select is(
  pg_temp.query_as('app_definer', $$select count(*)::text from app.mail_outbox where user_id = 'mo-pol'$$),
  '1',
  'mail_outbox_definer_select: as app_definer the row is visible (outbox/AC-2)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$select count(*) from app.mail_outbox$$), 5),
  '42501',
  'mail_outbox_definer_select: as app_authenticated select fails with 42501 (outbox/AC-2)'
);
select is(
  pg_temp.query_as('app_definer', $$with u as (update app.mail_outbox set attempts = attempts where user_id = 'mo-pol' returning 1) select count(*)::text from u$$),
  '1',
  'mail_outbox_definer_update: as app_definer an update of an allowed column on the row succeeds (outbox/AC-2)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$update app.mail_outbox set attempts = 1 where user_id = 'mo-pol'$$), 5),
  '42501',
  'mail_outbox_definer_update: as app_authenticated update fails with 42501 (outbox/AC-2)'
);
select is(
  (select string_agg(left(pg_temp.try_as('app_definer', t.stmt), 5), ',' order by t.nr)
   from (values
     (1, $s$insert into app.mail_outbox (kind, user_id, attempts) values ('app.note', 'mo-pol', 3)$s$),
     (2, $s$update app.mail_outbox set kind = 'app.ander' where user_id = 'mo-pol'$s$),
     (3, $s$update app.mail_outbox set user_id = 'mo-del' where user_id = 'mo-pol'$s$),
     (4, $s$update app.mail_outbox set created_at = pg_catalog.now() where user_id = 'mo-pol'$s$)
   ) t (nr, stmt)),
  '42501,42501,42501,42501',
  'app.mail_outbox: app_definer may not insert attempts and not update kind, user_id and created_at (column grants, outbox/AC-1, outbox/AC-2)'
);

-- ===== outbox/AC-3: the delete policy and cleanup through the retention catalogue =====
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, created_at) values
  ('core.invitation', 'mo-del', pg_catalog.now() - interval '31 days'),
  ('core.password_reset', 'mo-del', pg_catalog.now() - interval '29 days')$$);
select is(
  pg_temp.query_as('app_definer', $$with d as (delete from app.mail_outbox where user_id = 'mo-del' returning 1) select count(*)::text from d$$),
  '1',
  'mail_outbox_definer_delete: as app_definer delete removes only the row of 31 days (outbox/AC-3)'
);
select is(
  (select string_agg(kind, ',' order by kind) from app.mail_outbox where user_id = 'mo-del'),
  'core.password_reset',
  'mail_outbox_definer_delete: the row of 29 days stays (outbox/AC-3)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$delete from app.mail_outbox where user_id = 'mo-del'$$), 5),
  '42501',
  'mail_outbox_definer_delete: as app_authenticated delete fails with 42501 (outbox/AC-3)'
);
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, created_at) values
  ('core.invitation', 'mo-purge', pg_catalog.now() - interval '31 days'),
  ('core.password_reset', 'mo-purge', pg_catalog.now() - interval '29 days')$$);
select is(
  pg_temp.query_as('app_jobs', $$select app.purge_expired('app.mail_outbox', 1000)::text$$),
  '1',
  'app.purge_expired: as app_jobs it deletes the row of 31 days from app.mail_outbox and gives 1 (outbox/AC-3)'
);
select is(
  (select string_agg(kind, ',' order by kind) from app.mail_outbox where user_id = 'mo-purge'),
  'core.password_reset',
  'app.purge_expired: the row of 29 days in app.mail_outbox stays (outbox/AC-3)'
);
select is(
  pg_temp.query_as('app_jobs', $$select exists (select 1 from app.retention_targets() t where t::text = 'app.mail_outbox')::text$$),
  'true',
  'app.retention_targets: holds app.mail_outbox for app_jobs (outbox/AC-3)'
);

-- ===== outbox/AC-11 (database side): the functions =====
select results_eq(
  $$select f.sig, p.proowner::regrole::text collate "default", p.prosecdef, coalesce(p.proconfig @> array['search_path=""'], false),
           (select count(*)::integer from pg_catalog.pg_proc o join pg_catalog.pg_namespace n on n.oid = o.pronamespace
            where n.nspname = 'app' and o.proname = f.naam)
    from (values ('app.claim_mail(integer, integer, integer)', 'claim_mail'), ('app.enqueue_mail(text, text)', 'enqueue_mail'),
                 ('app.mark_mail_failed(bigint, integer, text, integer, integer)', 'mark_mail_failed'),
                 ('app.mark_mail_sent(bigint, integer)', 'mark_mail_sent')) f (sig, naam)
    left join pg_catalog.pg_proc p on p.oid = to_regprocedure(f.sig)
    order by f.sig collate "C"$$,
  $$values ('app.claim_mail(integer, integer, integer)', 'app_definer', true, true, 1),
           ('app.enqueue_mail(text, text)', 'app_definer', true, true, 1),
           ('app.mark_mail_failed(bigint, integer, text, integer, integer)', 'app_definer', true, true, 1),
           ('app.mark_mail_sent(bigint, integer)', 'app_definer', true, true, 1)$$,
  'app.enqueue_mail, app.claim_mail, app.mark_mail_sent and app.mark_mail_failed: security definer of app_definer, search_path empty, no overload (outbox/AC-1)'
);
select results_eq(
  $$select f.sig, pg_catalog.pg_get_function_arguments(to_regprocedure(f.sig)), pg_catalog.pg_get_function_result(to_regprocedure(f.sig))
    from (values ('app.claim_mail(integer, integer, integer)'), ('app.enqueue_mail(text, text)'),
                 ('app.mark_mail_failed(bigint, integer, text, integer, integer)'), ('app.mark_mail_sent(bigint, integer)')) f (sig)
    order by f.sig collate "C"$$,
  $$values ('app.claim_mail(integer, integer, integer)', 'p_limit integer, p_lease_seconds integer, p_max_attempts integer',
            'TABLE(id bigint, kind text, user_id text, recipient text, attempts integer)'),
           ('app.enqueue_mail(text, text)', 'p_kind text, p_user_id text', 'void'),
           ('app.mark_mail_failed(bigint, integer, text, integer, integer)',
            'p_id bigint, p_attempt integer, p_error text, p_max_attempts integer, p_backoff_seconds integer', 'boolean'),
           ('app.mark_mail_sent(bigint, integer)', 'p_id bigint, p_attempt integer', 'boolean')$$,
  'app.enqueue_mail, app.claim_mail, app.mark_mail_sent and app.mark_mail_failed: parameters and result from the spec (outbox/AC-4, outbox/AC-8, outbox/AC-9, outbox/AC-10)'
);
select is(
  (select count(*)::integer from pg_catalog.pg_proc p
   where p.oid = to_regprocedure('app.enqueue_mail(text, text)')
     and p.prosrc ~ 'pg_advisory_xact_lock\(\s*(1835100524|0x6d61696c)\s*,\s*pg_catalog\.hashtext\(p_user_id\)\s*\)'),
  1,
  'app.enqueue_mail: takes pg_advisory_xact_lock(1835100524, hashtext(p_user_id)), the form with two keys (outbox/AC-7)'
);

-- ===== outbox/AC-4: an enqueue by an admin with MFA =====
call pg_temp.act('mo-admin', 'mfa');
select is(pg_temp.enq('mo-t1'), '00000', 'app.enqueue_mail: an admin with MFA puts an invitation in the queue (outbox/AC-4)');
select results_eq(
  $$select count(*)::integer, bool_and(recipient is null), bool_and(attempts = 0),
           bool_and(abs(extract(epoch from send_after - pg_catalog.now())) < 5),
           bool_and(locked_until is null and sent_at is null and failed_at is null)
    from app.mail_outbox where user_id = 'mo-t1' and kind = 'core.invitation'$$,
  $$values (1, true, true, true, true)$$,
  'app.enqueue_mail: one row with recipient null, attempts 0 and send_after around now (outbox/AC-4)'
);

-- ===== outbox/AC-5: the refusals =====
call pg_temp.act('', '');
select is(left(pg_temp.enq('mo-t2'), 5), '42501', 'app.enqueue_mail: without an actor fails with 42501 (outbox/AC-5)');
call pg_temp.act('mo-user', 'mfa');
select is(left(pg_temp.enq('mo-t2'), 5), '42501', 'app.enqueue_mail: a user fails on a core kind with 42501, even with MFA (outbox/AC-5)');
call pg_temp.act('mo-admin', 'password');
select is(left(pg_temp.enq('mo-t2'), 5), '42501', 'app.enqueue_mail: an admin without MFA fails with 42501 (outbox/AC-5)');
call pg_temp.act('mo-admin', 'mfa');
select is(left(pg_temp.enq('mo-t2', 'app.unknown'), 5), '22023', 'app.enqueue_mail: kind app.unknown fails with 22023 (outbox/AC-5)');
select is(left(pg_temp.enq('mo-t2', 'core.other'), 5), '22023', 'app.enqueue_mail: a core kind outside the allowlist fails with 22023 (outbox/AC-5)');
select is(left(pg_temp.enq('does-not-exist'), 5), '23503', 'app.enqueue_mail: an unknown user fails with 23503 (outbox/AC-5)');
call pg_temp.act('mo-user', 'mfa');
select is(left(pg_temp.enq('mo-t2', 'app.unknown'), 5), '22023', 'app.enqueue_mail: the kind is checked before the role: a user with app.unknown gets 22023 (outbox/AC-5)');
call pg_temp.act('', '');
select is(left(pg_temp.enq('mo-t2', 'app.unknown'), 5), '42501', 'app.enqueue_mail: the actor is checked first: without an actor with app.unknown gets 42501 (outbox/AC-5)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id in ('mo-t2', 'does-not-exist')),
  0,
  'app.enqueue_mail: a refused enqueue leaves no row (outbox/AC-5)'
);

-- ===== outbox/AC-6: a rolled-back transaction leaves no row =====
create function pg_temp.enqueue_then_fail(p_user text) returns text language plpgsql as $$
begin
  begin
    set local role app_authenticated;
    perform app.enqueue_mail('core.invitation', p_user);
    raise exception 'after the enqueue';
  exception when others then
    reset role;
    return sqlerrm;
  end;
end $$;
call pg_temp.act('mo-admin', 'mfa');
select is(pg_temp.enqueue_then_fail('mo-t3'), 'after the enqueue', 'app.enqueue_mail: the enqueue succeeds and then the transaction fails (outbox/AC-6)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-t3'),
  0,
  'app.enqueue_mail: after an error in the same transaction no row is left (outbox/AC-6)'
);

-- ===== outbox/AC-7: duplicate =====
select is(pg_temp.enq('mo-d'), '00000', 'app.enqueue_mail: the first enqueue for mo-d succeeds (outbox/AC-7)');
select is(pg_temp.enq('mo-d'), '00000', 'app.enqueue_mail: the second enqueue while the first row waits succeeds (outbox/AC-7)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-d' and kind = 'core.invitation'),
  1,
  'app.enqueue_mail: a second enqueue for the same user and kind while the first row waits adds no row (outbox/AC-7)'
);
call pg_temp.prep($$update app.mail_outbox set send_after = pg_catalog.now() + interval '60 minutes', attempts = 2 where user_id = 'mo-d'$$);
select is(pg_temp.enq('mo-d'), '00000', 'app.enqueue_mail: an enqueue for a row in backoff succeeds (outbox/AC-7)');
select results_eq(
  $$select count(*)::integer, bool_and(send_after = pg_catalog.now()), bool_and(attempts = 2), bool_and(locked_until is null)
    from app.mail_outbox where user_id = 'mo-d' and kind = 'core.invitation'$$,
  $$values (1, true, true, true)$$,
  'app.enqueue_mail: a row in backoff gets send_after now, no row is added and attempts stays (outbox/AC-7)'
);
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() + interval '300 seconds' where user_id = 'mo-d'$$);
select is(pg_temp.enq('mo-d'), '00000', 'app.enqueue_mail: an enqueue for a claimed row (locked_until in the future) succeeds (outbox/AC-7)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-d' and kind = 'core.invitation'),
  2,
  'app.enqueue_mail: a claimed row does not count as waiting: a second row is added (outbox/AC-7)'
);
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() - interval '1 second' where id = (select min(id) from app.mail_outbox where user_id = 'mo-d' and kind = 'core.invitation')$$);
select is(pg_temp.enq('mo-d'), '00000', 'app.enqueue_mail: an enqueue with two waiting rows (first lease expired) succeeds without too_many_rows (outbox/AC-7)');
select results_eq(
  $$select count(*)::integer, bool_and(send_after = pg_catalog.now())
    from app.mail_outbox where user_id = 'mo-d' and kind = 'core.invitation'$$,
  $$values (2, true)$$,
  'app.enqueue_mail: with two waiting rows no row is added and both get send_after now (outbox/AC-7)'
);
call pg_temp.seed('mo-e');
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() - interval '1 second', attempts = 1 where user_id = 'mo-e'$$);
select is(pg_temp.enq('mo-e'), '00000', 'app.enqueue_mail: an enqueue for a row with an expired lease succeeds (outbox/AC-7)');
select results_eq(
  $$select count(*)::integer, bool_and(send_after = pg_catalog.now()), bool_and(attempts = 1)
    from app.mail_outbox where user_id = 'mo-e'$$,
  $$values (1, true, true)$$,
  'app.enqueue_mail: an expired lease counts as waiting: no new row, send_after now, attempts stays (outbox/AC-7)'
);
select is(pg_temp.enq('mo-d', 'core.password_reset'), '00000', 'app.enqueue_mail: the first enqueue of another kind for mo-d succeeds (outbox/AC-7)');
select is(pg_temp.enq('mo-d', 'core.password_reset'), '00000', 'app.enqueue_mail: the second enqueue of that kind succeeds (outbox/AC-7)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-d' and kind = 'core.password_reset'),
  1,
  'app.enqueue_mail: a duplicate counts per user and kind (outbox/AC-7)'
);
call pg_temp.seed('mo-f');
call pg_temp.seed('mo-f');
call pg_temp.prep($$update app.mail_outbox set sent_at = pg_catalog.now() where id = (select min(id) from app.mail_outbox where user_id = 'mo-f')$$);
call pg_temp.prep($$update app.mail_outbox set failed_at = pg_catalog.now() where id = (select max(id) from app.mail_outbox where user_id = 'mo-f')$$);
select is(pg_temp.enq('mo-f'), '00000', 'app.enqueue_mail: an enqueue for a user with only a sent and a failed row succeeds (outbox/AC-7)');
select results_eq(
  $$select count(*)::integer, (count(*) filter (where sent_at is null and failed_at is null))::integer
    from app.mail_outbox where user_id = 'mo-f'$$,
  $$values (3, 1)$$,
  'app.enqueue_mail: a sent or failed row does not count as waiting: a new row is added (outbox/AC-7)'
);

-- ===== outbox/AC-12: cascade on deleting the user =====
call pg_temp.seed('mo-cas');
call pg_temp.seed('mo-cas');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-cas'),
  2,
  'setup: two outbox rows for mo-cas'
);
call pg_temp.prep($$delete from better_auth."user" where id = 'mo-cas'$$);
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-cas'),
  0,
  'app.mail_outbox: deleting better_auth."user" takes the outbox rows of that user with it (outbox/AC-12)'
);
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-t1'),
  1,
  'app.mail_outbox: the cascade leaves the rows of other users alone (outbox/AC-12)'
);
select is(
  left(pg_temp.try_as('app_migrator', $$insert into app.mail_outbox (kind, user_id) values ('core.invitation', 'does-not-exist')$$), 5),
  '23503',
  'app.mail_outbox: a row for an unknown user fails with 23503 (outbox/AC-1, outbox/AC-12)'
);

-- ===== From here app.claim_mail claims: start with an empty table (FORCE RLS off only in this transaction) =====
call pg_temp.prep($$alter table app.mail_outbox no force row level security$$);
call pg_temp.prep($$delete from app.mail_outbox$$);
call pg_temp.prep($$alter table app.mail_outbox force row level security$$);

-- ===== outbox/AC-8: claiming =====
call pg_temp.seed('mo-c1');
call pg_temp.seed('mo-c2');
call pg_temp.seed('mo-c3');
call pg_temp.prep($$update app.mail_outbox set send_after = pg_catalog.now() + interval '1 hour' where user_id = 'mo-c3'$$);
call pg_temp.seed('mo-c6');
call pg_temp.prep($$update app.mail_outbox set sent_at = pg_catalog.now() where user_id = 'mo-c6'$$);
call pg_temp.seed('mo-c7');
call pg_temp.prep($$update app.mail_outbox set failed_at = pg_catalog.now() where user_id = 'mo-c7'$$);
select is(
  pg_temp.claim(10, 300, 5),
  'mo-c1:1,mo-c2:1',
  'app.claim_mail: claims the waiting rows by send_after and id, not the future, sent or failed row; attempts is 1 (outbox/AC-8)'
);
select results_eq(
  $$select user_id, attempts, locked_until = pg_catalog.now() + interval '300 seconds'
    from app.mail_outbox where user_id in ('mo-c1', 'mo-c2') order by user_id$$,
  $$values ('mo-c1', 1, true), ('mo-c2', 1, true)$$,
  'app.claim_mail: sets attempts to 1 and locked_until to now + lease (outbox/AC-8)'
);
select is(
  pg_temp.claim(10, 300, 5),
  '-',
  'app.claim_mail: a claimed row is not claimed again while the lease runs (outbox/AC-8)'
);
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-c1'$$);
select is(
  pg_temp.claim(10, 300, 5),
  'mo-c1:2',
  'app.claim_mail: after locked_until the row is claimed again and attempts rises to 2 (outbox/AC-8)'
);
call pg_temp.prep($$update app.mail_outbox set send_after = pg_catalog.now() where user_id = 'mo-c3'$$);
select is(
  pg_temp.claim(10, 300, 5),
  'mo-c3:1',
  'app.claim_mail: a row with send_after in the future is claimed only once send_after is reached (outbox/AC-8)'
);
call pg_temp.seed('mo-c4');
call pg_temp.seed('mo-c5');
call pg_temp.prep($$update app.mail_outbox set send_after = pg_catalog.now() - interval '1 minute' where user_id = 'mo-c5'$$);
select is(
  pg_temp.claim(1, 300, 5),
  'mo-c5:1',
  'app.claim_mail: with p_limit 1 it claims one row, the oldest send_after first (outbox/AC-8)'
);
select is(
  pg_temp.claim(1, 300, 5),
  'mo-c4:1',
  'app.claim_mail: the next call with p_limit 1 claims the next row (outbox/AC-8)'
);
select is(
  (select string_agg(left(pg_temp.try_as('app_jobs', t.stmt), 5), ',' order by t.nr)
   from (values
     (1, 'select * from app.claim_mail(0, 300, 5)'),
     (2, 'select * from app.claim_mail(1, 0, 5)'),
     (3, 'select * from app.claim_mail(1, 300, 0)')
   ) t (nr, stmt)),
  '22023,22023,22023',
  'app.claim_mail: p_limit 0, p_lease_seconds 0 and p_max_attempts 0 fail with 22023 (outbox/AC-8, outbox/AC-45)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$select * from app.claim_mail(1, 300, 5)$$), 5),
  '42501',
  'app.claim_mail: as app_authenticated fails with 42501 (outbox/AC-8, outbox/AC-11)'
);

-- ===== outbox/AC-9: marking as sent =====
call pg_temp.seed_claimed('mo-s2', 's2@test.local');
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-s2', 1)),
  'true',
  'app.mark_mail_sent: with a valid claim it gives true (outbox/AC-9)'
);
select results_eq(
  $$select sent_at = pg_catalog.now(), recipient is null, locked_until is null, failed_at is null, attempts
    from app.mail_outbox where user_id = 'mo-s2'$$,
  $$values (true, true, true, true, 1)$$,
  'app.mark_mail_sent: sets sent_at, empties recipient and locked_until and leaves attempts (outbox/AC-9)'
);
call pg_temp.keep('s2-sent', 'mo-s2');
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-s2', 1)),
  'false',
  'app.mark_mail_sent: a second call gives false (outbox/AC-9, outbox/AC-36)'
);
select is(
  pg_temp.snap('mo-s2'),
  (select v from snaps where k = 's2-sent'),
  'app.mark_mail_sent: a second call no longer changes the row (outbox/AC-9)'
);
select is(
  pg_temp.query_as('app_jobs', 'select app.mark_mail_sent(-1, 1)::text'),
  'false',
  'app.mark_mail_sent: an unknown row gives false without an error (outbox/AC-9)'
);
select is(
  left(pg_temp.try_as('app_authenticated', 'select app.mark_mail_sent(1, 1)'), 5),
  '42501',
  'app.mark_mail_sent: as app_authenticated fails with 42501 (outbox/AC-11)'
);

-- ===== outbox/AC-10: marking as failed =====
call pg_temp.seed_claimed('mo-f1');
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-f1', 1, 'SMTP_ERROR', 5, 60)),
  'true',
  'app.mark_mail_failed: SMTP_ERROR below p_max_attempts with a valid claim gives true (outbox/AC-10)'
);
select results_eq(
  $$select send_after = pg_catalog.now() + interval '60 seconds', locked_until is null, failed_at is null, sent_at is null,
           last_error, attempts
    from app.mail_outbox where user_id = 'mo-f1'$$,
  $$values (true, true, true, true, 'SMTP_ERROR', 1)$$,
  'app.mark_mail_failed: moves send_after forward by p_backoff_seconds, empties the lease and sets last_error (outbox/AC-10)'
);
call pg_temp.seed_claimed('mo-f2', 'f2@test.local');
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-f2', 1, 'SMTP_ERROR', 1, 60)),
  'true',
  'app.mark_mail_failed: at p_max_attempts it gives true (outbox/AC-10)'
);
select results_eq(
  $$select failed_at = pg_catalog.now(), recipient is null, last_error, sent_at is null
    from app.mail_outbox where user_id = 'mo-f2'$$,
  $$values (true, true, 'SMTP_ERROR', true)$$,
  'app.mark_mail_failed: at p_max_attempts it sets failed_at and empties recipient (outbox/AC-10)'
);
call pg_temp.seed_claimed('mo-f3', 'f3@test.local');
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-f3', 1, 'ALREADY_ACTIVE', 5, 60)),
  'true',
  'app.mark_mail_failed: ALREADY_ACTIVE gives true (outbox/AC-10)'
);
select results_eq(
  $$select failed_at = pg_catalog.now(), recipient is null, last_error from app.mail_outbox where user_id = 'mo-f3'$$,
  $$values (true, true, 'ALREADY_ACTIVE')$$,
  'app.mark_mail_failed: ALREADY_ACTIVE is final even below p_max_attempts: failed_at set, recipient empty (outbox/AC-10)'
);
call pg_temp.seed_claimed('mo-f4', 'f4@test.local');
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-f4', 1, 'NOT_FOUND', 5, 60)),
  'true',
  'app.mark_mail_failed: NOT_FOUND gives true (outbox/AC-10)'
);
select results_eq(
  $$select failed_at = pg_catalog.now(), recipient is null, last_error from app.mail_outbox where user_id = 'mo-f4'$$,
  $$values (true, true, 'NOT_FOUND')$$,
  'app.mark_mail_failed: NOT_FOUND is final even below p_max_attempts: failed_at set, recipient empty (outbox/AC-10)'
);
call pg_temp.seed_claimed('mo-f5');
call pg_temp.keep('f5-claimed', 'mo-f5');
select is(
  left(pg_temp.try_as('app_jobs', pg_temp.failed_sql('mo-f5', 1, 'EXPLODED', 5, 60)), 5),
  '23514',
  'app.mark_mail_failed: p_error outside the list fails with 23514 on a valid claim (outbox/AC-10)'
);
select is(
  pg_temp.snap('mo-f5'),
  (select v from snaps where k = 'f5-claimed'),
  'app.mark_mail_failed: a p_error outside the list leaves the row unchanged (outbox/AC-10)'
);
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-f5'$$);
select is(
  left(pg_temp.try_as('app_jobs', pg_temp.failed_sql('mo-f5', 1, 'EXPLODED', 5, 60)), 5),
  '23514',
  'app.mark_mail_failed: p_error outside the list fails with an expired claim too (the parameter check goes before the claim check) (outbox/AC-10)'
);
call pg_temp.seed_claimed('mo-f6');
select is(
  (select string_agg(left(pg_temp.try_as('app_jobs', t.stmt), 5), ',' order by t.nr)
   from (values
     (1, pg_temp.failed_sql('mo-f6', 1, 'SMTP_ERROR', 0, 60)),
     (2, pg_temp.failed_sql('mo-f6', 1, 'SMTP_ERROR', 5, -1)),
     (3, pg_temp.failed_sql('mo-f5', 1, 'SMTP_ERROR', 0, 60)),
     (4, pg_temp.failed_sql('mo-f5', 1, 'SMTP_ERROR', 5, -1))
   ) t (nr, stmt)),
  '22023,22023,22023,22023',
  'app.mark_mail_failed: p_max_attempts 0 and p_backoff_seconds -1 fail with 22023, with and without a valid claim (outbox/AC-10)'
);
-- mo-f5 has an expired lease and would come along again in the next claims: now failed for good.
call pg_temp.prep($$update app.mail_outbox set failed_at = pg_catalog.now() where user_id = 'mo-f5'$$);
select is(
  pg_temp.query_as('app_jobs', 'select app.mark_mail_failed(-1, 1, ''SMTP_ERROR'', 5, 60)::text'),
  'false',
  'app.mark_mail_failed: an unknown row gives false without an error (outbox/AC-10)'
);
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-f6', 1, 'INTERNAL_ERROR', 5, 60)),
  'true',
  'app.mark_mail_failed: INTERNAL_ERROR is in the list of last_error and is accepted (outbox/AC-10)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$select app.mark_mail_failed(1, 1, 'SMTP_ERROR', 5, 60)$$), 5),
  '42501',
  'app.mark_mail_failed: as app_authenticated fails with 42501 (outbox/AC-11)'
);

-- ===== outbox/AC-35: a replaced claim =====
call pg_temp.seed_claimed('mo-v1', 'v1@test.local');
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-v1'$$);
select is(pg_temp.claim(10, 300, 5), 'mo-v1:2', 'setup: the expired row is claimed again with attempts 2 (outbox/AC-35)');
call pg_temp.keep('v1-attempts-2', 'mo-v1');
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-v1', 1)),
  'false',
  'app.mark_mail_sent: with the replaced claim (attempts 1) gives false (outbox/AC-35)'
);
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-v1', 1, 'SMTP_ERROR', 5, 60)),
  'false',
  'app.mark_mail_failed: with the replaced claim (attempts 1) gives false (outbox/AC-35)'
);
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-v1', 1, 'SMTP_ERROR', 1, 60)),
  'false',
  'app.mark_mail_failed: even with p_max_attempts 1 the old attempt sets no failed_at (outbox/AC-35)'
);
select is(
  pg_temp.snap('mo-v1'),
  (select v from snaps where k = 'v1-attempts-2'),
  'the row stays exactly equal (sent_at, failed_at, last_error, send_after, locked_until, recipient) after the old marks (outbox/AC-35)'
);
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-v1', 2)),
  'true',
  'app.mark_mail_sent: with the new claim (attempts 2) gives true (outbox/AC-35)'
);
select results_eq(
  $$select sent_at = pg_catalog.now(), recipient is null, attempts from app.mail_outbox where user_id = 'mo-v1'$$,
  $$values (true, true, 2)$$,
  'app.mark_mail_sent: the new claim sets sent_at and empties recipient (outbox/AC-35)'
);

-- ===== outbox/AC-36: an expired claim without a new claim =====
call pg_temp.seed_claimed('mo-x1');
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-x1'$$);
call pg_temp.keep('x1-expired', 'mo-x1');
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-x1', 1)),
  'false',
  'app.mark_mail_sent: after locked_until expired the old attempts gives false (outbox/AC-36)'
);
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-x1', 1, 'SMTP_ERROR', 5, 60)),
  'false',
  'app.mark_mail_failed: after locked_until expired the old attempts gives false (outbox/AC-36)'
);
select is(
  pg_temp.snap('mo-x1'),
  (select v from snaps where k = 'x1-expired'),
  'both mark functions change nothing on an expired claim (outbox/AC-36)'
);
select is(pg_temp.claim(10, 300, 5), 'mo-x1:2', 'app.claim_mail: the next claim takes the row with the expired lease again (outbox/AC-36)');
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-x1', 2)),
  'true',
  'app.mark_mail_sent: with a valid claim it gives true (outbox/AC-36)'
);
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-x1', 2)),
  'false',
  'app.mark_mail_sent: a second call gives false (outbox/AC-36)'
);

-- ===== outbox/AC-45: bounded attempts =====
call pg_temp.seed('mo-m1', 'm1@test.local');
call pg_temp.prep($$update app.mail_outbox set attempts = 5, locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-m1'$$);
call pg_temp.seed('mo-m2');
call pg_temp.prep($$update app.mail_outbox set attempts = 5, send_after = pg_catalog.now() + interval '1 hour' where user_id = 'mo-m2'$$);
call pg_temp.seed('mo-m4');
call pg_temp.prep($$update app.mail_outbox set attempts = 5, locked_until = pg_catalog.now() + interval '300 seconds' where user_id = 'mo-m4'$$);
select is(
  pg_temp.claim(10, 300, 5),
  '-',
  'app.claim_mail: a row with attempts 5 (expired lease or in backoff) is not claimed (outbox/AC-45)'
);
select results_eq(
  $$select user_id, failed_at = pg_catalog.now(), last_error, recipient is null, locked_until is null, attempts, sent_at is null
    from app.mail_outbox where user_id in ('mo-m1', 'mo-m2') order by user_id$$,
  $$values ('mo-m1', true, 'INTERNAL_ERROR', true, true, 5, true), ('mo-m2', true, 'INTERNAL_ERROR', true, true, 5, true)$$,
  'app.claim_mail: sets those rows to failed_at with INTERNAL_ERROR, recipient and locked_until empty, the row in backoff too (outbox/AC-45)'
);
select results_eq(
  $$select failed_at is null, locked_until > pg_catalog.now() from app.mail_outbox where user_id = 'mo-m4'$$,
  $$values (true, true)$$,
  'app.claim_mail: a row at the bound with a valid lease (attempt still running) is left alone (outbox/AC-45)'
);
call pg_temp.seed('mo-m3');
call pg_temp.prep($$update app.mail_outbox set attempts = 4, locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-m3'$$);
select is(
  pg_temp.claim(10, 300, 5),
  'mo-m3:5',
  'app.claim_mail: the same row with attempts 4 is claimed, attempts becomes 5 (outbox/AC-45)'
);
call pg_temp.seed('mo-m5');
call pg_temp.prep($$update app.mail_outbox set attempts = 3, locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-m5'$$);
select is(
  pg_temp.claim(10, 300, 3),
  '-',
  'app.claim_mail: with a lower p_max_attempts (3) it does not claim a row with attempts 3 (outbox/AC-45)'
);
select results_eq(
  $$select failed_at = pg_catalog.now(), last_error, locked_until is null from app.mail_outbox where user_id = 'mo-m5'$$,
  $$values (true, 'INTERNAL_ERROR', true)$$,
  'app.claim_mail: a lower p_max_attempts leaves no row hanging: failed_at with INTERNAL_ERROR (outbox/AC-45)'
);
call pg_temp.seed('mo-m6');
call pg_temp.prep($$update app.mail_outbox set attempts = 5, locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-m6'$$);
call pg_temp.seed('mo-m7');
call pg_temp.prep($$update app.mail_outbox set attempts = 4, locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-m7'$$);
call pg_temp.act('mo-admin', 'mfa');
select is(pg_temp.enq('mo-m6'), '00000', 'app.enqueue_mail: an enqueue for a row with attempts 5 and an expired lease succeeds (outbox/AC-45)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-m6'),
  2,
  'app.enqueue_mail: a row with attempts 5 does not count as waiting: a new row is added (outbox/AC-45)'
);
select is(pg_temp.enq('mo-m7'), '00000', 'app.enqueue_mail: an enqueue for a row with attempts 4 and an expired lease succeeds (outbox/AC-45)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-m7'),
  1,
  'app.enqueue_mail: a row with attempts 4 does count as waiting: no new row (bound of step 5, outbox/AC-45)'
);

select * from finish();
rollback;
