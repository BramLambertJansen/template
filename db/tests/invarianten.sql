-- RLS and grant invariants (framework §6, ADR 0042): they hold for every table, future ones too. Every invariant is a
-- query that returns the violations; the test requires it to be empty and then proves with a deliberate error that
-- the query catches it. Everything in one transaction that rolls back.
begin;
set search_path = tap, public;
select plan(83);

-- Every table in public and app: RLS on and forced (exception: public.schema_migrations of dbmate).
create function pg_temp.zonder_rls() returns setof text language sql stable as $$
  select format('%I.%I', n.nspname, c.relname)
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and n.nspname in ('public', 'app')
    and not (n.nspname = 'public' and c.relname = 'schema_migrations')
    and not (c.relrowsecurity and c.relforcerowsecurity)
  order by 1
$$;

-- No role besides the owner has TRUNCATE, REFERENCES or TRIGGER on tables in public, app or better_auth.
create function pg_temp.verboden_rechten() returns setof text language sql stable as $$
  select format('%s: %s op %I.%I', r.rolname, p.recht, n.nspname, c.relname)
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  cross join (values ('app_authenticated'), ('api_user'), ('auth_service'), ('app_definer'), ('app_jobs')) r (rolname)
  cross join (values ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
  where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname in ('public', 'app', 'better_auth')
    -- The owner (e.g. app_definer of the view app.accounts) always has them; this is about privileges that were granted.
    and c.relowner <> r.rolname::regrole
    and pg_catalog.has_table_privilege(r.rolname, c.oid, p.recht)
  order by 1
$$;

-- Schema better_auth is closed: privileges on the schema, tables and columns only for auth_service (and the owner).
-- Exception (owner decision, view app.accounts): app_definer may use the schema and read exactly the columns below.
-- Every other grant, also an extra column or another privilege, is a violation.
create temp table better_auth_allowlist (rol text, recht text, object text);
insert into better_auth_allowlist values
  ('app_definer', 'USAGE', 'schema better_auth'),
  ('app_definer', 'SELECT', 'better_auth.user.id'),
  ('app_definer', 'SELECT', 'better_auth.user.name'),
  ('app_definer', 'SELECT', 'better_auth.user.email'),
  ('app_definer', 'SELECT', 'better_auth.user.createdAt'),
  ('app_definer', 'SELECT', 'better_auth.account.userId'),
  ('app_definer', 'SELECT', 'better_auth.account.providerId'),
  ('app_definer', 'SELECT', 'better_auth.user.blocked_at'),
  ('app_definer', 'UPDATE', 'better_auth.user.blocked_at'),
  ('app_definer', 'SELECT', 'better_auth.user.last_login_at'),
  ('app_definer', 'SELECT', 'better_auth.user.deactivated_at'),
  ('app_definer', 'SELECT', 'better_auth.user.session_version'),
  ('app_definer', 'UPDATE', 'better_auth.user.deactivated_at'),
  ('app_definer', 'UPDATE', 'better_auth.user.session_version'),
  -- Export of one's own sessions (spec privacy, deel B, app.export_me; ADR 0051 Consequences).
  ('app_definer', 'SELECT', 'better_auth.session.userId'),
  ('app_definer', 'SELECT', 'better_auth.session.createdAt'),
  ('app_definer', 'SELECT', 'better_auth.session.userAgent'),
  -- Delete an account (spec privacy, deel C, app.delete_account; ADR 0051 Consequences): exactly delete on user and
  -- verification and select on verification.value (never on identifier).
  ('app_definer', 'DELETE', 'better_auth.user'),
  ('app_definer', 'DELETE', 'better_auth.verification'),
  ('app_definer', 'SELECT', 'better_auth.verification.value');

create function pg_temp.better_auth_open() returns setof text language sql stable as $$
  with grants as (
    select coalesce(g.rolname, 'PUBLIC') as rol, a.privilege_type as recht, 'schema better_auth' as object
    from pg_catalog.pg_namespace n
    cross join lateral pg_catalog.aclexplode(coalesce(n.nspacl, pg_catalog.acldefault('n', n.nspowner))) a
    left join pg_catalog.pg_roles g on g.oid = a.grantee
    where n.nspname = 'better_auth' and a.grantee <> n.nspowner
    union all
    select coalesce(g.rolname, 'PUBLIC'), a.privilege_type, n.nspname || '.' || c.relname
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
    left join pg_catalog.pg_roles g on g.oid = a.grantee
    where n.nspname = 'better_auth' and a.grantee <> c.relowner
    union all
    select coalesce(g.rolname, 'PUBLIC'), a.privilege_type, n.nspname || '.' || c.relname || '.' || att.attname
    from pg_catalog.pg_attribute att
    join pg_catalog.pg_class c on c.oid = att.attrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join lateral pg_catalog.aclexplode(att.attacl) a
    left join pg_catalog.pg_roles g on g.oid = a.grantee
    where n.nspname = 'better_auth' and att.attacl is not null and a.grantee <> c.relowner
  )
  select format('%s: %s op %s', rol, recht, object) from grants
  where rol <> 'auth_service'
    and (rol, recht, object) not in (select rol, recht, object from better_auth_allowlist)
  order by 1
$$;

-- PUBLIC gets nothing: no table privileges in public, app and better_auth, no EXECUTE on functions in public and app.
create function pg_temp.rechten_voor_public() returns setof text language sql stable as $$
  select format('PUBLIC: %s op %I.%I', a.privilege_type, n.nspname, c.relname)
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
  where n.nspname in ('public', 'app', 'better_auth') and a.grantee = 0
  union all
  select format('PUBLIC: EXECUTE op %I.%I(%s)', n.nspname, p.proname, pg_catalog.oidvectortypes(p.proargtypes))
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  cross join lateral pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
  where n.nspname in ('public', 'app') and a.grantee = 0
  order by 1
$$;

-- Table pattern with owner_id (docs/reviews/2026-10-10-tabelpatroon.md, B1; ADR 0047), for every table in public with
-- that column: no insert or update privilege for app_authenticated on id, owner_id or created_at (A1/A2: otherwise the
-- client picks the id or the owner itself), a policy for select, insert, update and delete to app_authenticated (A3: a
-- privilege without a policy silently gives 0 rows), and an index with owner_id first (each policy filters on it).
create function pg_temp.eigenaartabellen() returns setof text language sql stable as $$
  with t as (
    select c.oid, format('%I.%I', n.nspname, c.relname) as naam
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'owner_id' and not a.attisdropped
    where c.relkind in ('r', 'p') and n.nspname = 'public'
  )
  select * from (
    select format('%s: app_authenticated heeft %s op %s', t.naam, r.recht, k.kolom)
    from t
    cross join (values ('id'), ('owner_id'), ('created_at')) k (kolom)
    cross join (values ('INSERT'), ('UPDATE')) r (recht)
    where exists (
        select 1 from pg_catalog.pg_attribute a where a.attrelid = t.oid and a.attname = k.kolom and not a.attisdropped
      )
      and pg_catalog.has_column_privilege('app_authenticated', t.oid, k.kolom, r.recht)
    union all
    select format('%s: geen policy voor %s to app_authenticated', t.naam, m.actie)
    from t
    cross join (values ('select', 'r'), ('insert', 'a'), ('update', 'w'), ('delete', 'd')) m (actie, cmd)
    where not exists (
      select 1 from pg_catalog.pg_policy p
      where p.polrelid = t.oid
        and p.polcmd in (m.cmd::"char", '*'::"char")
        and 'app_authenticated'::regrole::oid = any (p.polroles)
    )
    union all
    select format('%s: geen index met owner_id als eerste kolom', t.naam)
    from t
    where not exists (
      select 1 from pg_catalog.pg_index i
      join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
      where i.indrelid = t.oid and a.attname = 'owner_id'
    )
  ) overtredingen (regel)
  order by regel collate "C"
$$;

-- app.audit_log (spec audit-log AC-5, ADR 0051 point 5; spec achtergrondtaken jobs/AC-7): exactly the four policies of
-- ADR 0051 point 5, only select (and insert on columns and delete for app_definer) and the three guard triggers on.
-- The table itself already falls under the general invariants above.
create function pg_temp.audit_log_afwijkingen() returns setof text language sql stable as $$
  with t as (select to_regclass('app.audit_log') as oid)
  select 'app.audit_log ontbreekt' from t where t.oid is null
  union all
  select 'extra policy: ' || p.polname from pg_catalog.pg_policy p join t on p.polrelid = t.oid
  where p.polname not in ('audit_log_definer_insert', 'audit_log_select_admin', 'audit_log_definer_select', 'audit_log_definer_delete')
  union all
  select 'ontbrekende policy: ' || v.naam from t
  cross join (values ('audit_log_definer_insert'), ('audit_log_select_admin'), ('audit_log_definer_select'), ('audit_log_definer_delete')) v (naam)
  where t.oid is not null
    and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = t.oid and p.polname = v.naam)
  union all
  select format('extra grant: %s %s', coalesce(g.rolname, 'PUBLIC'), a.privilege_type)
  from t join pg_catalog.pg_class c on c.oid = t.oid
  cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
  left join pg_catalog.pg_roles g on g.oid = a.grantee
  where a.grantee <> c.relowner
    and (coalesce(g.rolname, 'PUBLIC')::text, a.privilege_type::text)
        not in (('app_authenticated', 'SELECT'), ('app_definer', 'SELECT'), ('app_definer', 'DELETE'))
  union all
  select format('extra kolomgrant: %s %s op %s', g.rolname, a.privilege_type, att.attname)
  from t join pg_catalog.pg_attribute att on att.attrelid = t.oid
  cross join lateral pg_catalog.aclexplode(att.attacl) a
  left join pg_catalog.pg_roles g on g.oid = a.grantee
  where att.attacl is not null
    and not coalesce(g.rolname = 'app_definer' and a.privilege_type = 'INSERT'
                     and att.attname in ('actor_id', 'action', 'target_type', 'target_id', 'request_id', 'details'), false)
  union all
  select format('guard-trigger %s staat niet aan', v.naam) from t
  cross join (values ('audit_log_no_update'), ('audit_log_delete_expired_only'), ('audit_log_no_truncate')) v (naam)
  where t.oid is not null
    and not exists (
      select 1 from pg_catalog.pg_trigger g where g.tgrelid = t.oid and g.tgname = v.naam and g.tgenabled = 'O'
    )
  order by 1
$$;

-- app.mail_outbox (spec mail-outbox, deel A, outbox/AC-1 and outbox/AC-14): exactly the four policies to app_definer,
-- table privileges only select and delete for app_definer, column privileges only insert (kind, user_id, recipient) and
-- update of the seven worker columns. The table itself already falls under the general invariants above (RLS forced,
-- no TRUNCATE/REFERENCES/TRIGGER) and under the retention catalogue.
create function pg_temp.mail_outbox_afwijkingen() returns setof text language sql stable as $$
  with t as (select to_regclass('app.mail_outbox') as oid)
  select 'app.mail_outbox ontbreekt' from t where t.oid is null
  union all
  select 'extra policy: ' || p.polname from pg_catalog.pg_policy p join t on p.polrelid = t.oid
  where p.polname not in ('mail_outbox_definer_select', 'mail_outbox_definer_insert', 'mail_outbox_definer_update', 'mail_outbox_definer_delete')
  union all
  select 'ontbrekende policy: ' || v.naam from t
  cross join (values ('mail_outbox_definer_select'), ('mail_outbox_definer_insert'), ('mail_outbox_definer_update'), ('mail_outbox_definer_delete')) v (naam)
  where t.oid is not null
    and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = t.oid and p.polname = v.naam)
  union all
  select format('extra grant: %s %s', coalesce(g.rolname, 'PUBLIC'), a.privilege_type)
  from t join pg_catalog.pg_class c on c.oid = t.oid
  cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
  left join pg_catalog.pg_roles g on g.oid = a.grantee
  where a.grantee <> c.relowner
    and (coalesce(g.rolname, 'PUBLIC')::text, a.privilege_type::text) not in (('app_definer', 'SELECT'), ('app_definer', 'DELETE'))
  union all
  select format('extra kolomgrant: %s %s op %s', coalesce(g.rolname, 'PUBLIC'), a.privilege_type, att.attname)
  from t join pg_catalog.pg_attribute att on att.attrelid = t.oid
  cross join lateral pg_catalog.aclexplode(att.attacl) a
  left join pg_catalog.pg_roles g on g.oid = a.grantee
  where att.attacl is not null
    and not coalesce(
      g.rolname = 'app_definer'
      and ((a.privilege_type = 'INSERT' and att.attname in ('kind', 'user_id', 'recipient'))
        or (a.privilege_type = 'UPDATE'
            and att.attname in ('attempts', 'locked_until', 'send_after', 'sent_at', 'failed_at', 'last_error', 'recipient'))),
      false)
  order by 1
$$;

-- app_jobs (spec achtergrondtaken, deel B, jobs/AC-12): no table, column or sequence privilege in public,
-- app and better_auth, no usage on better_auth, no create on public or app. plpgsql, so a missing role is a row
-- and not an aborted script. (The role attributes are in db/tests/app_jobs.sql.)
create function pg_temp.app_jobs_rechten() returns setof text language plpgsql stable as $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'app_jobs') then
    return next 'rol app_jobs ontbreekt';
    return;
  end if;
  return query
  select v.regel from (
    select format('%s op %I.%I', p.recht, n.nspname, c.relname) as regel
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p (recht)
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname in ('public', 'app', 'better_auth')
      and pg_catalog.has_table_privilege('app_jobs', c.oid, p.recht)
    union all
    select format('kolomrecht %s op %I.%I', p.recht, n.nspname, c.relname)
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) p (recht)
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname in ('public', 'app', 'better_auth')
      and pg_catalog.has_any_column_privilege('app_jobs', c.oid, p.recht)
    union all
    select format('usage op reeks %I.%I', n.nspname, c.relname)
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'S' and n.nspname in ('public', 'app', 'better_auth')
      -- CASE: otherwise the planner may call the function on a non-sequence before the filter on relkind.
      and case when c.relkind = 'S' then pg_catalog.has_sequence_privilege('app_jobs', c.oid, 'USAGE') else false end
    union all
    select 'usage op schema better_auth' where pg_catalog.has_schema_privilege('app_jobs', 'better_auth', 'USAGE')
    union all
    select format('create op schema %s', s.naam) from (values ('public'), ('app')) s (naam)
    where pg_catalog.has_schema_privilege('app_jobs', s.naam, 'CREATE')
  ) v order by v.regel collate "C";
end $$;

-- Retention catalogue (spec achtergrondtaken, deel A, ADR 0051 point 14): every table in public and app has a row in
-- app.retention (except public.schema_migrations), every row a table, the purger fits the schema, and a table that
-- app.purge_expired cleans up (purger app, keep not null) has a timestamptz column, select and delete for app_definer
-- and a delete policy calling app.retention_cutoff (or a restrictive one doing so); the audit log keeps 1 year or more.
-- plpgsql, so a missing app.retention is a row and not an aborted script.
create function pg_temp.bewaarcatalogus() returns setof text language plpgsql stable as $$
begin
  if to_regclass('app.retention') is null then
    return next 'app.retention ontbreekt';
    return;
  end if;
  return query
  select v.regel from (
    -- Rule 1: a table without a row.
    select 'geen rij: ' || format('%I.%I', n.nspname, c.relname) as regel
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname in ('public', 'app')
      and not (n.nspname = 'public' and c.relname = 'schema_migrations')
      and not exists (select 1 from app.retention r where r.table_name = c.oid)
    union all
    -- Rule 2: a row for a table that does not exist (any more).
    select 'rij zonder tabel: ' || r.table_name::oid::text
    from app.retention r
    where not exists (select 1 from pg_catalog.pg_class c where c.oid = r.table_name)
    union all
    -- Rule 3: purger app in public or app, purger auth in better_auth.
    select format('purger %s past niet bij het schema: %I.%I', r.purger, n.nspname, c.relname)
    from app.retention r
    join pg_catalog.pg_class c on c.oid = r.table_name join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where (r.purger = 'app' and n.nspname not in ('public', 'app')) or (r.purger = 'auth' and n.nspname <> 'better_auth')
    union all
    -- Rule 4a: time_column is a column of type timestamptz.
    select 'time_column geen timestamptz: ' || format('%I.%I', n.nspname, c.relname)
    from app.retention r
    join pg_catalog.pg_class c on c.oid = r.table_name join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where r.purger = 'app' and r.keep is not null
      and not exists (
        select 1 from pg_catalog.pg_attribute a
        where a.attrelid = c.oid and a.attname = r.time_column and a.attnum > 0 and not a.attisdropped
          and a.atttypid = 'pg_catalog.timestamptz'::regtype
      )
    union all
    -- Rule 4b: app_definer has select and delete.
    select 'app_definer mist select of delete: ' || format('%I.%I', n.nspname, c.relname)
    from app.retention r
    join pg_catalog.pg_class c on c.oid = r.table_name join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where r.purger = 'app' and r.keep is not null
      and not (pg_catalog.has_table_privilege('app_definer', c.oid, 'SELECT') and pg_catalog.has_table_privilege('app_definer', c.oid, 'DELETE'))
    union all
    -- Rule 4c: every permissive delete policy to app_definer calls app.retention_cutoff, or a restrictive one does.
    select 'delete-policy zonder app.retention_cutoff: ' || format('%I.%I', n.nspname, c.relname)
    from app.retention r
    join pg_catalog.pg_class c on c.oid = r.table_name join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where r.purger = 'app' and r.keep is not null
      and exists (
        select 1 from pg_catalog.pg_policy p
        where p.polrelid = c.oid and p.polpermissive and p.polcmd in ('d'::"char", '*'::"char")
          and ('app_definer'::regrole::oid = any (p.polroles) or 0::oid = any (p.polroles))
          and coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), '') !~ 'retention_cutoff'
      )
      and not exists (
        select 1 from pg_catalog.pg_policy p
        where p.polrelid = c.oid and not p.polpermissive and p.polcmd in ('d'::"char", '*'::"char")
          and ('app_definer'::regrole::oid = any (p.polroles) or 0::oid = any (p.polroles))
          and coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), '') ~ 'retention_cutoff'
      )
    union all
    -- Rule 5: the audit log keeps at least 1 year (null = as long as the account exists, never shorter).
    select 'app.audit_log: keep korter dan 1 jaar'
    from app.retention r
    where r.table_name = to_regclass('app.audit_log') and r.keep is not null and r.keep < interval '1 year'
  ) v order by v.regel collate "C";
end $$;

select is(array(select pg_temp.zonder_rls()), '{}'::text[], 'every table in public and app has RLS on and forced');
select is(array(select pg_temp.verboden_rechten()), '{}'::text[], 'no API role has TRUNCATE, REFERENCES or TRIGGER');
select is(array(select pg_temp.better_auth_open()), '{}'::text[], 'better_auth: only auth_service has privileges, plus the column allowlist of app_definer');
select is(array(select pg_temp.rechten_voor_public()), '{}'::text[], 'PUBLIC has no table privileges and no EXECUTE');
select is(array(select pg_temp.eigenaartabellen()), '{}'::text[], 'every table with owner_id follows the table pattern (column privileges, four policies, index)');
select is(has_schema_privilege('app_authenticated', 'better_auth', 'usage'), false, 'app_authenticated cannot use schema better_auth');
select is(has_schema_privilege('api_user', 'better_auth', 'usage'), false, 'api_user cannot use schema better_auth');

-- Retention catalogue (jobs/AC-4): the invariant is empty, and every rule catches a deliberate error. app.retention is
-- under FORCE RLS with only a select policy, so the owner cannot write to it. For the checks we switch FORCE off
-- (only in this transaction) and back on afterwards. The probe table goes before the checks on the rest of the file.
select is(array(select pg_temp.bewaarcatalogus()), '{}'::text[], 'retention catalogue: every table has a row, every row a table, the purger fits the schema, the period can be purged (AC-4)');
select lives_ok($$alter table app.retention no force row level security$$, 'setup: FORCE RLS on app.retention off, only in this transaction');

create table app.retention_probe (id integer, d date, t timestamptz);
select is(array(select pg_temp.bewaarcatalogus()), array['geen rij: app.retention_probe'], 'check rule 1: a new table in app without a row is caught (AC-4)');
select lives_ok($$insert into app.retention values ('app.retention_probe', null, null, 'app', 'probe')$$, 'setup: a row for the probe table (keep null)');
select is(array(select pg_temp.bewaarcatalogus()), '{}'::text[], 'check rule 1: with a row the table is fine');

select lives_ok($$update app.retention set purger = 'auth' where table_name = 'app.retention_probe'::regclass$$, 'setup: purger auth on a table in app');
select is(array(select pg_temp.bewaarcatalogus()), array['purger auth past niet bij het schema: app.retention_probe'], 'check rule 3: purger auth on a table in app is caught (AC-4)');
select lives_ok($$update app.retention set purger = 'app' where table_name = 'app.retention_probe'::regclass$$, 'setup: purger app again');

grant select, delete on app.retention_probe to app_definer;
select lives_ok($$update app.retention set time_column = 'd', keep = interval '1 year' where table_name = 'app.retention_probe'::regclass$$, 'setup: time_column of type date');
select is(array(select pg_temp.bewaarcatalogus()), array['time_column geen timestamptz: app.retention_probe'], 'check rule 4: purger app with a time_column of type date is caught (AC-4)');

select lives_ok($$update app.retention set time_column = 't' where table_name = 'app.retention_probe'::regclass$$, 'setup: time_column of type timestamptz');
alter table app.retention_probe enable row level security;
create policy retention_probe_delete on app.retention_probe for delete to app_definer using (true);
select is(array(select pg_temp.bewaarcatalogus()), array['delete-policy zonder app.retention_cutoff: app.retention_probe'], 'check rule 4: a permissive delete policy to app_definer without app.retention_cutoff is caught (AC-4)');
create policy retention_probe_cutoff on app.retention_probe as restrictive for delete to app_definer
  using (t < (select app.retention_cutoff('app.retention_probe')));
select is(array(select pg_temp.bewaarcatalogus()), '{}'::text[], 'check rule 4: a restrictive delete policy with app.retention_cutoff makes it right');
revoke delete on app.retention_probe from app_definer;
select is(array(select pg_temp.bewaarcatalogus()), array['app_definer mist select of delete: app.retention_probe'], 'check rule 4: a missing delete privilege for app_definer is caught');

drop table app.retention_probe;
select ok(
  (select count(*) = 1 and bool_and(r ~ '^rij zonder tabel: [0-9]+$') from pg_temp.bewaarcatalogus() r),
  'check rule 2: a row for a dropped table is caught (AC-4)'
);
select lives_ok($$delete from app.retention where not exists (select 1 from pg_catalog.pg_class c where c.oid = table_name)$$, 'setup: the row of the dropped table removed again');
select is(array(select pg_temp.bewaarcatalogus()), '{}'::text[], 'check: after cleaning up the probe the invariant is empty again');

select lives_ok($$update app.retention set keep = interval '11 months' where table_name = 'app.audit_log'::regclass$$, 'setup: the audit log with keep 11 months');
select is(array(select pg_temp.bewaarcatalogus()), array['app.audit_log: keep korter dan 1 jaar'], 'check rule 5: app.audit_log with keep 11 months is caught (AC-4)');
select lives_ok($$update app.retention set keep = interval '1 year' where table_name = 'app.audit_log'::regclass$$, 'setup: the audit log back to 1 year');
select lives_ok($$alter table app.retention force row level security$$, 'setup: FORCE RLS on app.retention on again');

-- References to an account (spec privacy, deel A, ADR 0051 point 12, R-DB-14): every foreign key to
-- better_auth."user" is on delete cascade, or on delete set null on columns that may all be null. Otherwise the
-- reference blocks deleting an account (restrict, no action), or sets a default value (set default) that can point to
-- another account.
create function pg_temp.verwijzing_naar_account() returns setof text language sql stable as $$
  select format('%s: %I.%I.%I', case
      when k.confdeltype = 'n' then 'on delete set null op een not null-kolom'
      else 'on delete ' || case k.confdeltype when 'a' then 'no action' when 'r' then 'restrict' when 'd' then 'set default' end
    end, n.nspname, c.relname, k.conname)
  from pg_catalog.pg_constraint k
  join pg_catalog.pg_class c on c.oid = k.conrelid
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where k.contype = 'f' and k.confrelid = 'better_auth."user"'::regclass
    and not (
      k.confdeltype = 'c'
      or (k.confdeltype = 'n' and not exists (
        select 1 from pg_catalog.pg_attribute a
        where a.attrelid = k.conrelid and a.attnum = any (k.conkey) and a.attnotnull
      ))
    )
  order by 1
$$;

-- privacy/AC-1: the invariant is empty, and catches restrict, no action, set default and set null on a not null column.
select is(array(select pg_temp.verwijzing_naar_account()), '{}'::text[], 'reference to an account: every foreign key to better_auth.user is cascade or set null on a nullable column (privacy/AC-1)');
create table app.verwijzing_probe (user_id text constraint verwijzing_probe_fk references better_auth."user" (id) on delete restrict);
select is(array(select pg_temp.verwijzing_naar_account()), array['on delete restrict: app.verwijzing_probe.verwijzing_probe_fk'], 'check: on delete restrict is caught (privacy/AC-1)');
alter table app.verwijzing_probe drop constraint verwijzing_probe_fk,
  add constraint verwijzing_probe_fk foreign key (user_id) references better_auth."user" (id);
select is(array(select pg_temp.verwijzing_naar_account()), array['on delete no action: app.verwijzing_probe.verwijzing_probe_fk'], 'check: on delete no action is caught (privacy/AC-1)');
alter table app.verwijzing_probe drop constraint verwijzing_probe_fk,
  add constraint verwijzing_probe_fk foreign key (user_id) references better_auth."user" (id) on delete set default;
select is(array(select pg_temp.verwijzing_naar_account()), array['on delete set default: app.verwijzing_probe.verwijzing_probe_fk'], 'check: on delete set default is caught (privacy/AC-1)');
alter table app.verwijzing_probe drop constraint verwijzing_probe_fk,
  add constraint verwijzing_probe_fk foreign key (user_id) references better_auth."user" (id) on delete set null;
select is(array(select pg_temp.verwijzing_naar_account()), '{}'::text[], 'check: on delete set null on a nullable column is fine (privacy/AC-1)');
alter table app.verwijzing_probe alter column user_id set not null;
select is(array(select pg_temp.verwijzing_naar_account()), array['on delete set null op een not null-kolom: app.verwijzing_probe.verwijzing_probe_fk'], 'check: on delete set null on a not null column is caught (privacy/AC-1)');
alter table app.verwijzing_probe drop constraint verwijzing_probe_fk,
  add constraint verwijzing_probe_fk foreign key (user_id) references better_auth."user" (id) on delete cascade;
select is(array(select pg_temp.verwijzing_naar_account()), '{}'::text[], 'check: on delete cascade is fine (privacy/AC-1)');
drop table app.verwijzing_probe;

-- Check: every invariant catches a deliberate error.
create table app.invariant_probe (id integer primary key);
alter table app.invariant_probe enable row level security;
select is(array(select pg_temp.zonder_rls()), array['app.invariant_probe'], 'check: RLS on but not forced is caught');

grant select, truncate on app.invariant_probe to app_authenticated;
select is(array(select pg_temp.verboden_rechten()), array['app_authenticated: TRUNCATE op app.invariant_probe'], 'check: TRUNCATE for app_authenticated is caught');

create table better_auth.invariant_probe (id integer primary key);
grant select on better_auth.invariant_probe to app_authenticated;
select is(
  array(select pg_temp.better_auth_open()),
  array['app_authenticated: SELECT op better_auth.invariant_probe'],
  'check: a grant on better_auth to another role is caught'
);

grant select (password) on better_auth.account to app_definer;
select is(
  array(select pg_temp.better_auth_open()),
  array['app_authenticated: SELECT op better_auth.invariant_probe', 'app_definer: SELECT op better_auth.account.password'],
  'check: a column outside the allowlist (password) is caught'
);
select is(
  (select count(*)::integer from better_auth_allowlist a
   where not exists (
     select 1 from pg_catalog.pg_attribute att join pg_catalog.pg_class c on c.oid = att.attrelid
     where a.object = 'better_auth.' || c.relname || '.' || att.attname
       -- has_column_privilege knows only column privileges; a case so a table privilege like DELETE never gets in.
       and case when a.recht in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
             then pg_catalog.has_column_privilege(a.rol, c.oid, att.attnum, a.recht) else false end
   ) and not exists (
     -- A table-level privilege (DELETE on user and verification, spec privacy deel C) appears as better_auth.<tabel>.
     select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'better_auth' and a.object = 'better_auth.' || c.relname
       and pg_catalog.has_table_privilege(a.rol, c.oid, a.recht)
   ) and a.object <> 'schema better_auth'),
  0,
  'the allowlist describes exactly what app_definer may access now (no outdated rows)'
);

create function app.invariant_probe_fn() returns integer language sql return 1;
grant execute on function app.invariant_probe_fn() to public;
select is(
  array(select pg_temp.rechten_voor_public()),
  array['PUBLIC: EXECUTE op app.invariant_probe_fn()'],
  'check: EXECUTE for PUBLIC is caught'
);

-- Check table pattern: a table with table-wide insert and update, without policies and without an index is caught; with
-- column privileges on one field only, the four policies and the index (the pattern of pnpm new:resource) it passes.
create table public.invariant_owner_probe (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  created_at timestamptz not null default now(),
  notitie text
);
alter table public.invariant_owner_probe enable row level security;
alter table public.invariant_owner_probe force row level security;
grant select, insert, update, delete on public.invariant_owner_probe to app_authenticated;
select is(
  array(select pg_temp.eigenaartabellen()),
  array[
    'public.invariant_owner_probe: app_authenticated heeft INSERT op created_at',
    'public.invariant_owner_probe: app_authenticated heeft INSERT op id',
    'public.invariant_owner_probe: app_authenticated heeft INSERT op owner_id',
    'public.invariant_owner_probe: app_authenticated heeft UPDATE op created_at',
    'public.invariant_owner_probe: app_authenticated heeft UPDATE op id',
    'public.invariant_owner_probe: app_authenticated heeft UPDATE op owner_id',
    'public.invariant_owner_probe: geen index met owner_id als eerste kolom',
    'public.invariant_owner_probe: geen policy voor delete to app_authenticated',
    'public.invariant_owner_probe: geen policy voor insert to app_authenticated',
    'public.invariant_owner_probe: geen policy voor select to app_authenticated',
    'public.invariant_owner_probe: geen policy voor update to app_authenticated'
  ],
  'check: table-wide insert and update, missing policies and index are caught'
);

revoke insert, update on public.invariant_owner_probe from app_authenticated;
grant insert (notitie), update (notitie) on public.invariant_owner_probe to app_authenticated;
create policy invariant_owner_probe_select_own on public.invariant_owner_probe
  for select to app_authenticated using (owner_id = (select app.current_user_id()));
create policy invariant_owner_probe_insert_own on public.invariant_owner_probe
  for insert to public with check (owner_id = (select app.current_user_id()));
select is(
  array(select pg_temp.eigenaartabellen()),
  array[
    'public.invariant_owner_probe: geen index met owner_id als eerste kolom',
    'public.invariant_owner_probe: geen policy voor delete to app_authenticated',
    'public.invariant_owner_probe: geen policy voor insert to app_authenticated',
    'public.invariant_owner_probe: geen policy voor update to app_authenticated'
  ],
  'check: column privileges on one field are fine; a policy to public does not count as a policy to app_authenticated'
);

drop policy invariant_owner_probe_insert_own on public.invariant_owner_probe;
create policy invariant_owner_probe_insert_own on public.invariant_owner_probe
  for insert to app_authenticated with check (owner_id = (select app.current_user_id()));
create policy invariant_owner_probe_update_own on public.invariant_owner_probe
  for update to app_authenticated
  using (owner_id = (select app.current_user_id())) with check (owner_id = (select app.current_user_id()));
create policy invariant_owner_probe_delete_own on public.invariant_owner_probe
  for delete to app_authenticated using (owner_id = (select app.current_user_id()));
create index invariant_owner_probe_owner_id_idx on public.invariant_owner_probe (owner_id);
select is(array(select pg_temp.eigenaartabellen()), '{}'::text[], 'check: the table pattern of pnpm new:resource passes');

-- Check app.audit_log: an extra policy, an extra grant and a disabled guard trigger are caught.
select is(array(select pg_temp.audit_log_afwijkingen()), '{}'::text[], 'app.audit_log: exactly four policies, only the allowed grants and the guard triggers on (AC-5, jobs/AC-7)');
select lives_ok($$create policy audit_log_probe on app.audit_log for select to app_authenticated using (true)$$, 'setup: an extra policy on app.audit_log');
select is(array(select pg_temp.audit_log_afwijkingen()), array['extra policy: audit_log_probe'], 'check: an extra policy on app.audit_log is caught');
select lives_ok($$drop policy audit_log_probe on app.audit_log$$, 'setup: the extra policy removed again');
select lives_ok($$grant update on app.audit_log to app_definer$$, 'setup: an extra grant on app.audit_log');
select is(array(select pg_temp.audit_log_afwijkingen()), array['extra grant: app_definer UPDATE'], 'check: an extra grant (update to app_definer) on app.audit_log is caught');
select lives_ok($$revoke update on app.audit_log from app_definer$$, 'setup: the extra grant removed again');
select lives_ok($$alter table app.audit_log disable trigger audit_log_no_update$$, 'setup: disable the guard trigger');
select is(array(select pg_temp.audit_log_afwijkingen()), array['guard-trigger audit_log_no_update staat niet aan'], 'check: a disabled guard trigger is caught');
select lives_ok($$alter table app.audit_log enable trigger audit_log_no_update$$, 'setup: the guard trigger on again');
select lives_ok($$grant delete on app.audit_log to app_authenticated$$, 'setup: a delete grant to a role other than app_definer');
select is(array(select pg_temp.audit_log_afwijkingen()), array['extra grant: app_authenticated DELETE'], 'check: a delete grant to a role other than app_definer is caught (jobs/AC-7)');
select lives_ok($$revoke delete on app.audit_log from app_authenticated$$, 'setup: the extra grant removed again');
select lives_ok($$alter table app.audit_log disable trigger audit_log_delete_expired_only$$, 'setup: disable the row trigger');
select is(array(select pg_temp.audit_log_afwijkingen()), array['guard-trigger audit_log_delete_expired_only staat niet aan'], 'check: a disabled row trigger audit_log_delete_expired_only is caught (jobs/AC-7)');
select lives_ok($$alter table app.audit_log enable trigger audit_log_delete_expired_only$$, 'setup: the row trigger on again');

-- Check app_jobs (jobs/AC-12): no privilege at all; a deliberate grant on app.audit_log, a TRUNCATE and usage on
-- better_auth are caught.
select is(array(select pg_temp.app_jobs_rechten()), '{}'::text[], 'app_jobs: no table or column privilege in public, app and better_auth and no usage on better_auth (jobs/AC-12)');
grant select on app.audit_log to app_jobs;
select is(array(select pg_temp.app_jobs_rechten()), array['SELECT op app.audit_log', 'kolomrecht SELECT op app.audit_log'], 'check: grant select on app.audit_log to app_jobs is caught by the app_jobs invariant (jobs/AC-12)');
select is(array(select pg_temp.audit_log_afwijkingen()), array['extra grant: app_jobs SELECT'], 'check: grant select on app.audit_log to app_jobs is caught by the audit invariant (jobs/AC-12)');
revoke select on app.audit_log from app_jobs;
grant truncate on app.invariant_probe to app_jobs;
select is(
  array(select r from pg_temp.verboden_rechten() r where r like 'app_jobs:%'),
  array['app_jobs: TRUNCATE op app.invariant_probe'],
  'check: TRUNCATE for app_jobs is caught (jobs/AC-12)'
);
revoke truncate on app.invariant_probe from app_jobs;
grant usage on schema better_auth to app_jobs;
select is(array(select pg_temp.app_jobs_rechten()), array['usage op schema better_auth'], 'check: usage on better_auth for app_jobs is caught (jobs/AC-12)');
revoke usage on schema better_auth from app_jobs;
select is(array(select pg_temp.app_jobs_rechten()), '{}'::text[], 'check: after the revoke the app_jobs invariant is empty again');

-- Check app.mail_outbox (outbox/AC-1, outbox/AC-14): an extra policy, table grant or column grant is caught.
select is(array(select pg_temp.mail_outbox_afwijkingen()), '{}'::text[], 'app.mail_outbox: exactly four policies and only the allowed table and column grants (outbox/AC-1, outbox/AC-14)');
select is(
  array(select r from pg_temp.app_jobs_rechten() r where r like '%app.mail_outbox%'),
  '{}'::text[],
  'app_jobs: no privilege at all on app.mail_outbox, only execute on the functions of class job (outbox/AC-1)'
);
select lives_ok($$create policy mail_outbox_probe on app.mail_outbox for select to app_authenticated using (true)$$, 'setup: an extra policy on app.mail_outbox');
select is(array(select pg_temp.mail_outbox_afwijkingen()), array['extra policy: mail_outbox_probe'], 'check: an extra policy on app.mail_outbox is caught (outbox/AC-14)');
select lives_ok($$drop policy mail_outbox_probe on app.mail_outbox$$, 'setup: the extra policy removed again');
select lives_ok($$grant select on app.mail_outbox to app_jobs$$, 'setup: an extra grant on app.mail_outbox');
select is(array(select pg_temp.mail_outbox_afwijkingen()), array['extra grant: app_jobs SELECT'], 'check: grant select on app.mail_outbox to app_jobs is caught by the outbox invariant (outbox/AC-14)');
select is(
  array(select r from pg_temp.app_jobs_rechten() r where r like '%app.mail_outbox%'),
  array['SELECT op app.mail_outbox', 'kolomrecht SELECT op app.mail_outbox'],
  'check: grant select on app.mail_outbox to app_jobs is caught by the app_jobs invariant (outbox/AC-14)'
);
select lives_ok($$revoke select on app.mail_outbox from app_jobs$$, 'setup: the extra grant removed again');
select lives_ok($$grant update (kind) on app.mail_outbox to app_definer$$, 'setup: an extra column grant on app.mail_outbox');
select is(array(select pg_temp.mail_outbox_afwijkingen()), array['extra kolomgrant: app_definer UPDATE op kind'], 'check: an extra column grant (update on kind) for app_definer is caught (outbox/AC-14)');
select lives_ok($$revoke update (kind) on app.mail_outbox from app_definer$$, 'setup: the extra column grant removed again');

-- Check retention catalogue (outbox/AC-14): app.mail_outbox has a row with purger app and 30 days; without that row
-- the invariant catches it.
select is(
  (select count(*)::integer from app.retention r
   where r.table_name = to_regclass('app.mail_outbox') and r.purger = 'app' and r.keep = interval '30 days' and r.time_column = 'created_at'),
  1,
  'retention catalogue: app.mail_outbox is in it with time_column created_at, 30 days and purger app (outbox/AC-14)'
);
select is(array(select r from pg_temp.bewaarcatalogus() r where r like '%app.mail_outbox%'), '{}'::text[], 'retention catalogue: with app.mail_outbox too the invariant is empty (outbox/AC-14)');
select lives_ok($$alter table app.retention no force row level security$$, 'setup: FORCE RLS on app.retention off, only in this transaction');
select lives_ok($$delete from app.retention where table_name = to_regclass('app.mail_outbox')$$, 'setup: the row of app.mail_outbox removed');
select is(array(select r from pg_temp.bewaarcatalogus() r where r like '%app.mail_outbox%'), array['geen rij: app.mail_outbox'], 'check rule 1: app.mail_outbox without a row in app.retention is caught (outbox/AC-14)');

select * from finish();
rollback;
