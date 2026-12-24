-- Security invariants C1 to C3 (spec security-suite, security/AC-12): they hold for every table and policy in the
-- catalog, future ones too. Next to db/tests/invarianten.sql (which stays unchanged): here the more broadly detected
-- owner tables (C1), the predicate of the policies (C2) and an allowlist of grants per table and privilege (C3). Every
-- invariant is a query that returns the violations with the name of the table or policy; the test requires it to be
-- empty and then proves with deliberate errors that the query catches them and lets the good variant through. The
-- exception lists live here (test path, gate path): a developer cannot widen them without a code owner's review
-- (R-REPO-02). An exception without a reason is a violation itself. Everything in one transaction that rolls back.
-- The lists below are the kit part; exceptions for own tables of an app are in db/tests/app/security.psql (spec
-- kit-and-app-parts). A row of the app for a kit table is refused and not added.
begin;
set search_path = tap, public;
select plan(18);

-- Helper: a list of texts sorted like the invariants (byte order), so the expectation does not depend on the order.
create function pg_temp.gs(text[]) returns text[] language sql immutable as $$
  select array(select x from unnest($1) x order by x collate "C")
$$;

\ir kit/tables.psql
create temp table app_owner_uitzonderingen (tabel text not null, reden text not null);
create temp table app_predicaat_uitzonderingen (tabel text not null, policy text not null, reden text not null);
create temp table app_grant_allowlist (tabel text not null, rol text not null, recht text not null, reden text not null);
\ir app/security.psql

-- ---------------------------------------------------------------------------------------------------------------------
-- C1 owner table, detected more broadly. A table in public or app is a candidate when it has a column that references
-- better_auth."user"(id), or an owner-shaped column (owner_id, user_id, any *_user_id), also without a foreign key.
-- An owner table is: schema public, column owner_id with a foreign key to better_auth."user"(id) (the pattern of
-- pnpm new:resource, which invarianten.sql enforces). Every other candidate is on the exception list, with a reason.
-- ---------------------------------------------------------------------------------------------------------------------
create temp table owner_uitzonderingen (tabel text, reden text);
insert into owner_uitzonderingen values
  ('public.user_roles',
   'links a user to their role (user_id is the primary key), no own data of the user: a user reads only their own role, an admin with MFA all roles, writing only through app.assign_role (security definer); behaviour in db/tests/user_roles.sql'),
  ('app.mail_outbox',
   'queue of the worker; users do not see their rows, only app_definer (ADR 0050 point 4)');

select is(
  array(select tabel from app_owner_uitzonderingen where tabel in (select table_name from kit_tables) order by 1),
  '{}'::text[],
  'db/tests/app/security.psql: app_owner_uitzonderingen names no kit table'
);
insert into owner_uitzonderingen select * from app_owner_uitzonderingen where tabel not in (select table_name from kit_tables);

create function pg_temp.c1_eigenaar() returns setof text language sql stable as $$
  with kol as (
    select n.nspname::text as schema_naam,
           format('%I.%I', n.nspname, c.relname) as tabel,
           a.attname::text as kolom,
           exists (
             select 1 from pg_catalog.pg_constraint k
             where k.conrelid = c.oid and k.contype = 'f'
               and k.confrelid = 'better_auth."user"'::regclass and a.attnum = any (k.conkey)
           ) as verwijst_user,
           exists (
             select 1 from pg_catalog.pg_constraint k
             where k.conrelid = c.oid and k.contype = 'f'
               and k.confrelid = 'better_auth."user"'::regclass and a.attnum = any (k.conkey)
               and exists (select 1 from pg_catalog.pg_attribute u where u.attrelid = k.confrelid and u.attname = 'id' and u.attnum = k.confkey[1])
           ) as heeft_fk
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relkind in ('r', 'p') and n.nspname in ('public', 'app')
  ),
  toegestaan as (
    select u.tabel from owner_uitzonderingen u where btrim(coalesce(u.reden, '')) <> ''
  )
  select v.regel from (
    select format('%s.%s: owner-shaped column without a foreign key to better_auth."user"(id)', k.tabel, k.kolom)
    from kol k
    where (k.kolom = 'owner_id' or k.kolom ~ '(^|_)user_id$')
      and not k.heeft_fk
      and k.tabel not in (select tabel from toegestaan)
    union all
    select format('%s.%s: does not reference better_auth."user"(id)', k.tabel, k.kolom)
    from kol k
    where k.verwijst_user and not k.heeft_fk
      and not (k.kolom = 'owner_id' or k.kolom ~ '(^|_)user_id$')
      and k.tabel not in (select tabel from toegestaan)
    union all
    select format('%s: references better_auth."user"(id) but is not an owner table (public, column owner_id)', t.tabel)
    from (select distinct tabel from kol where heeft_fk) t
    where not exists (
        select 1 from kol o
        where o.tabel = t.tabel and o.schema_naam = 'public' and o.kolom = 'owner_id' and o.heeft_fk
      )
      and t.tabel not in (select tabel from toegestaan)
    union all
    select format('%s: exception without a reason', u.tabel)
    from owner_uitzonderingen u
    where btrim(coalesce(u.reden, '')) = ''
    union all
    select format('%s: exception for a table that does not exist', u.tabel)
    from owner_uitzonderingen u
    where to_regclass(u.tabel) is null
  ) v (regel)
  order by v.regel collate "C"
$$;

select is(array(select pg_temp.c1_eigenaar()), '{}'::text[], 'C1: every table with an owner-shaped column or a column referencing the user is an owner table or is on the exception list with a reason');

-- Probe: a good owner table is let through.
create table public.c1_probe_goed (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default app.current_user_id() references better_auth."user" (id) on delete cascade
);
select is(array(select pg_temp.c1_eigenaar()), '{}'::text[], 'C1: an owner table with owner_id and a foreign key to better_auth."user"(id) passes');

-- Probe: deliberate errors are caught, with the name of table and column.
create table app.c1_probe_user (id integer primary key, user_id text);
create table public.c1_probe_owner (id integer primary key, owner_id text);
create table public.c1_probe_invited (id integer primary key, invited_user_id text);
create table public.c1_probe_auteur (id integer primary key, auteur text references better_auth."user" (id));
create table app.c1_probe_app (id integer primary key, owner_id text references better_auth."user" (id));
-- A foreign key counts only when it points to the column id: this is one to email. Another column with a foreign key
-- to another column of the user (auteur_email) also references a user and so is a violation too.
create table public.c1_probe_auteur_email (id integer primary key, auteur_email text references better_auth."user" (email));
create table public.c1_probe_email (id integer primary key, owner_id text references better_auth."user" (email));
select is(
  array(select pg_temp.c1_eigenaar()),
  pg_temp.gs(array[
    'app.c1_probe_user.user_id: owner-shaped column without a foreign key to better_auth."user"(id)',
    'public.c1_probe_owner.owner_id: owner-shaped column without a foreign key to better_auth."user"(id)',
    'public.c1_probe_email.owner_id: owner-shaped column without a foreign key to better_auth."user"(id)',
    'public.c1_probe_auteur_email.auteur_email: does not reference better_auth."user"(id)',
    'public.c1_probe_invited.invited_user_id: owner-shaped column without a foreign key to better_auth."user"(id)',
    'public.c1_probe_auteur: references better_auth."user"(id) but is not an owner table (public, column owner_id)',
    'app.c1_probe_app: references better_auth."user"(id) but is not an owner table (public, column owner_id)'
  ]),
  'C1: user_id in app without a foreign key, owner_id or a name ending in _user_id without a foreign key, another column with a foreign key and an owner_id with a foreign key in app are caught'
);

-- Exceptions: with a reason the table passes, without a reason the violation stays and a second one is added, and an
-- exception for a table that does not exist is a violation itself.
insert into owner_uitzonderingen values
  ('app.c1_probe_user', 'probe: without a foreign key on purpose'),
  ('public.c1_probe_owner', ''),
  ('public.c1_probe_weg', 'probe: table does not exist');
select is(
  array(select pg_temp.c1_eigenaar()),
  pg_temp.gs(array[
    'public.c1_probe_owner.owner_id: owner-shaped column without a foreign key to better_auth."user"(id)',
    'public.c1_probe_email.owner_id: owner-shaped column without a foreign key to better_auth."user"(id)',
    'public.c1_probe_auteur_email.auteur_email: does not reference better_auth."user"(id)',
    'public.c1_probe_owner: exception without a reason',
    'public.c1_probe_invited.invited_user_id: owner-shaped column without a foreign key to better_auth."user"(id)',
    'public.c1_probe_auteur: references better_auth."user"(id) but is not an owner table (public, column owner_id)',
    'app.c1_probe_app: references better_auth."user"(id) but is not an owner table (public, column owner_id)',
    'public.c1_probe_weg: exception for a table that does not exist'
  ]),
  'C1: an exception with a reason lets the table pass; without a reason, or for a table that does not exist, it is a violation itself'
);

drop table public.c1_probe_goed, app.c1_probe_user, public.c1_probe_owner, public.c1_probe_invited, public.c1_probe_auteur, app.c1_probe_app, public.c1_probe_email, public.c1_probe_auteur_email;
delete from owner_uitzonderingen where tabel like '%c1_probe%';
select is(array(select pg_temp.c1_eigenaar()), '{}'::text[], 'C1: after cleaning up the probes the invariant is empty again');

-- ---------------------------------------------------------------------------------------------------------------------
-- C2 predicate. A policy for an API role (app_authenticated, api_user, auth_service or PUBLIC) uses
-- app.current_user_id() only as (select app.current_user_id()), has no auth.uid() (a provider function, AGENTS.md) and
-- has no using (true) or with check (true), unless the policy is on the exception list, with a reason.
-- Policies for app_definer (security definer functions) fall outside it.
-- ---------------------------------------------------------------------------------------------------------------------
create temp table predicaat_uitzonderingen (tabel text, policy text, reden text);

select is(
  array(select tabel from app_predicaat_uitzonderingen where tabel in (select table_name from kit_tables) order by 1),
  '{}'::text[],
  'db/tests/app/security.psql: app_predicaat_uitzonderingen names no kit table'
);
insert into predicaat_uitzonderingen select * from app_predicaat_uitzonderingen where tabel not in (select table_name from kit_tables);

create function pg_temp.c2_predicaat() returns setof text language sql stable as $$
  with pol as (
    select format('%I.%I', n.nspname, c.relname) as tabel,
           p.polname::text as policy,
           coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), '') as qual,
           coalesce(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), '') as chk
    from pg_catalog.pg_policy p
    join pg_catalog.pg_class c on c.oid = p.polrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'app')
      and p.polroles && array[0::oid, 'app_authenticated'::regrole::oid, 'api_user'::regrole::oid, 'auth_service'::regrole::oid]
  ),
  toegestaan as (
    select u.tabel, u.policy from predicaat_uitzonderingen u where btrim(coalesce(u.reden, '')) <> ''
  ),
  actief as (
    select * from pol where (tabel, policy) not in (select tabel, policy from toegestaan)
  )
  select v.regel from (
    select format('%s: %s: bare app.current_user_id() (use (select app.current_user_id()))', a.tabel, a.policy)
    from actief a
    where regexp_replace(a.qual || ' ' || a.chk, '\(\s*SELECT\s+app\.current_user_id\(\)(\s+AS\s+\w+)?\s*\)', '', 'gi')
          ~* 'current_user_id\(\)'
    union all
    select format('%s: %s: auth.uid() is a provider function', a.tabel, a.policy)
    from actief a
    where (a.qual || ' ' || a.chk) ~* 'auth\.uid\('
    union all
    select format('%s: %s: using (true) for an API role', a.tabel, a.policy)
    from actief a
    where btrim(a.qual) = 'true'
    union all
    select format('%s: %s: with check (true) for an API role', a.tabel, a.policy)
    from actief a
    where btrim(a.chk) = 'true'
    union all
    select format('%s: %s: exception without a reason', u.tabel, u.policy)
    from predicaat_uitzonderingen u
    where btrim(coalesce(u.reden, '')) = ''
  ) v (regel)
  order by v.regel collate "C"
$$;

select is(array(select pg_temp.c2_predicaat()), '{}'::text[], 'C2: every policy for an API role uses (select app.current_user_id()), no auth.uid() and no using (true) or with check (true)');

-- Probe: good policies are let through, also a using (true) for app_definer.
create table public.c2_probe (id integer primary key, owner_id text);
alter table public.c2_probe enable row level security;
create policy c2_ok_select on public.c2_probe for select to app_authenticated using (owner_id = (select app.current_user_id()));
create policy c2_ok_all on public.c2_probe for all to api_user
  using (owner_id = (select app.current_user_id())) with check (owner_id = (select app.current_user_id()));
create policy c2_definer on public.c2_probe for select to app_definer using (true);
select is(array(select pg_temp.c2_predicaat()), '{}'::text[], 'C2: (select app.current_user_id()) in using and with check, and using (true) for app_definer pass');

-- Probe: deliberate errors are caught, with table and policy. auth.uid() does not exist here; a local function with
-- that name makes the error possible, inside the transaction that rolls back.
create schema if not exists auth;
create or replace function auth.uid() returns text language sql return 'x';
create policy c2_bare on public.c2_probe for select to app_authenticated using (owner_id = app.current_user_id());
create policy c2_auth on public.c2_probe for update to app_authenticated using (owner_id = auth.uid());
create policy c2_true_select on public.c2_probe for select to app_authenticated using (true);
create policy c2_true_insert on public.c2_probe for insert to app_authenticated with check (true);
create policy c2_public_true on public.c2_probe for delete to public using (true);
select is(
  array(select pg_temp.c2_predicaat()),
  pg_temp.gs(array[
    'public.c2_probe: c2_bare: bare app.current_user_id() (use (select app.current_user_id()))',
    'public.c2_probe: c2_auth: auth.uid() is a provider function',
    'public.c2_probe: c2_true_select: using (true) for an API role',
    'public.c2_probe: c2_true_insert: with check (true) for an API role',
    'public.c2_probe: c2_public_true: using (true) for an API role'
  ]),
  'C2: a bare app.current_user_id(), auth.uid(), using (true), with check (true) and a policy to public with using (true) are caught'
);

insert into predicaat_uitzonderingen values
  ('public.c2_probe', 'c2_true_select', 'probe: readable for everyone on purpose'),
  ('public.c2_probe', 'c2_bare', '');
select is(
  array(select pg_temp.c2_predicaat()),
  pg_temp.gs(array[
    'public.c2_probe: c2_bare: bare app.current_user_id() (use (select app.current_user_id()))',
    'public.c2_probe: c2_bare: exception without a reason',
    'public.c2_probe: c2_auth: auth.uid() is a provider function',
    'public.c2_probe: c2_true_insert: with check (true) for an API role',
    'public.c2_probe: c2_public_true: using (true) for an API role'
  ]),
  'C2: an exception with a reason lets the policy pass; without a reason the violation stays and the exception itself is one'
);

drop table public.c2_probe;
drop function auth.uid();
drop schema auth;
delete from predicaat_uitzonderingen where tabel = 'public.c2_probe';
select is(array(select pg_temp.c2_predicaat()), '{}'::text[], 'C2: after cleaning up the probes the invariant is empty again');

-- ---------------------------------------------------------------------------------------------------------------------
-- C3 grants. Every grant (table or column privilege, direct) to app_authenticated, api_user or auth_service on a
-- table or view in public or app is on the allowlist per table and privilege. On an owner table (C1) table-wide select
-- and delete and column privileges for insert and update are the rule: no need to list that per table; a table-wide
-- insert or update is a violation, as is any other privilege. The exemption is only for app_authenticated; api_user and
-- auth_service are under the allowlist everywhere. (PUBLIC, TRUNCATE/REFERENCES/TRIGGER, better_auth: invarianten.sql.)
-- ---------------------------------------------------------------------------------------------------------------------
create temp table grant_allowlist (tabel text, rol text, recht text, reden text);
insert into grant_allowlist values
  ('public.user_roles', 'app_authenticated', 'SELECT',
   'a user reads their own role (policy user_roles_select_own), an admin with MFA all roles (user_roles_select_admin); writing only through app.assign_role'),
  ('app.accounts', 'app_authenticated', 'SELECT',
   'view for the account list of an admin (owner app_definer reads better_auth); the view itself filters on admin with MFA (spec accountbeheer, ADR 0043)'),
  ('app.audit_log', 'app_authenticated', 'SELECT',
   'an admin with MFA reads the audit log (policy audit_log_select_admin, ADR 0051); writing only through app.audit (security definer)'),
  ('app.roles', 'app_authenticated', 'SELECT',
   'a signed-in actor reads the role names and the beheer flag (policy roles_select_authenticated, ADR 0092); writing only through app.register_role and app.unregister_role (security definer, only in a migration)');

select is(
  array(select tabel from app_grant_allowlist where tabel in (select table_name from kit_tables) order by 1),
  '{}'::text[],
  'db/tests/app/security.psql: app_grant_allowlist names no kit table'
);
insert into grant_allowlist select * from app_grant_allowlist where tabel not in (select table_name from kit_tables);

create function pg_temp.c3_grants() returns setof text language sql stable as $$
  with rel as (
    select c.oid, c.relacl, c.relowner,
           format('%I.%I', n.nspname, c.relname) as tabel,
           (n.nspname = 'public' and exists (
             select 1 from pg_catalog.pg_attribute a
             join pg_catalog.pg_constraint k on k.conrelid = c.oid and k.contype = 'f'
               and k.confrelid = 'better_auth."user"'::regclass and a.attnum = any (k.conkey)
               and exists (select 1 from pg_catalog.pg_attribute u where u.attrelid = k.confrelid and u.attname = 'id' and u.attnum = k.confkey[1])
             where a.attrelid = c.oid and a.attname = 'owner_id' and not a.attisdropped
           )) as is_owner
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname in ('public', 'app')
  ),
  rechten as (
    select r.tabel, (r.is_owner and g.rolname = 'app_authenticated') as is_owner, g.rolname::text as rol, a.privilege_type::text as recht, null::text as kolom
    from rel r
    cross join lateral pg_catalog.aclexplode(coalesce(r.relacl, pg_catalog.acldefault('r', r.relowner))) a
    join pg_catalog.pg_roles g on g.oid = a.grantee
    where g.rolname in ('app_authenticated', 'api_user', 'auth_service')
    union all
    select r.tabel, (r.is_owner and g.rolname = 'app_authenticated'), g.rolname::text, a.privilege_type::text, att.attname::text
    from rel r
    join pg_catalog.pg_attribute att on att.attrelid = r.oid and att.attacl is not null and not att.attisdropped
    cross join lateral pg_catalog.aclexplode(att.attacl) a
    join pg_catalog.pg_roles g on g.oid = a.grantee
    where g.rolname in ('app_authenticated', 'api_user', 'auth_service')
  ),
  toegestaan as (
    select l.tabel, l.rol, l.recht from grant_allowlist l where btrim(coalesce(l.reden, '')) <> ''
  )
  select v.regel from (
    select format('%s: %s has %s, not on the allowlist', x.tabel, x.rol, x.recht)
    from rechten x
    where not x.is_owner and x.kolom is null
      and (x.tabel, x.rol, x.recht) not in (select tabel, rol, recht from toegestaan)
    union all
    select format('%s: %s has %s on column %s, not on the allowlist', x.tabel, x.rol, x.recht, x.kolom)
    from rechten x
    where not x.is_owner and x.kolom is not null
    union all
    select format('%s: %s has table-wide %s on an owner table (column privileges only)', x.tabel, x.rol, x.recht)
    from rechten x
    where x.is_owner and x.kolom is null and x.recht in ('INSERT', 'UPDATE')
    union all
    select format('%s: %s has %s on an owner table, not allowed', x.tabel, x.rol, x.recht)
    from rechten x
    where x.is_owner and x.kolom is null and x.recht not in ('SELECT', 'DELETE', 'INSERT', 'UPDATE')
    union all
    select format('%s: %s has %s on column %s of an owner table, not allowed', x.tabel, x.rol, x.recht, x.kolom)
    from rechten x
    where x.is_owner and x.kolom is not null and x.recht not in ('INSERT', 'UPDATE')
    union all
    select format('%s: allowlist row without a reason (%s %s)', l.tabel, l.rol, l.recht)
    from grant_allowlist l
    where btrim(coalesce(l.reden, '')) = ''
  ) v (regel)
  order by v.regel collate "C"
$$;

select is(array(select pg_temp.c3_grants()), '{}'::text[], 'C3: every grant to app_authenticated, api_user and auth_service on a table in public or app is on the allowlist (or is the column pattern of an owner table)');

-- Probe: the pattern of pnpm new:resource (select and delete table-wide, insert and update on a column) is let through.
create table public.c3_owner_probe (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default app.current_user_id() references better_auth."user" (id) on delete cascade,
  created_at timestamptz not null default now(),
  notitie text
);
grant select, delete on public.c3_owner_probe to app_authenticated;
grant insert (notitie), update (notitie) on public.c3_owner_probe to app_authenticated;
select is(array(select pg_temp.c3_grants()), '{}'::text[], 'C3: table-wide select and delete plus column privileges for insert and update on an owner table pass');

-- Probe: deliberate errors are caught, with table, role and privilege.
grant insert, update, truncate on public.c3_owner_probe to app_authenticated;
grant references (notitie) on public.c3_owner_probe to auth_service;
create table public.c3_probe (id integer primary key, notitie text);
grant select, insert on public.c3_probe to app_authenticated;
grant update (notitie) on public.c3_probe to api_user;
-- A foreign key to email is no owner table (only to id counts): the grants must then be on the allowlist.
create table public.c3_email_probe (id integer primary key, owner_id text references better_auth."user" (email));
grant select, delete on public.c3_email_probe to app_authenticated;
grant insert (owner_id) on public.c3_email_probe to app_authenticated;
select is(
  array(select pg_temp.c3_grants()),
  pg_temp.gs(array[
    'public.c3_owner_probe: app_authenticated has table-wide INSERT on an owner table (column privileges only)',
    'public.c3_owner_probe: app_authenticated has table-wide UPDATE on an owner table (column privileges only)',
    'public.c3_owner_probe: app_authenticated has TRUNCATE on an owner table, not allowed',
    'public.c3_owner_probe: auth_service has REFERENCES on column notitie, not on the allowlist',
    'public.c3_probe: app_authenticated has SELECT, not on the allowlist',
    'public.c3_probe: app_authenticated has INSERT, not on the allowlist',
    'public.c3_email_probe: app_authenticated has SELECT, not on the allowlist',
    'public.c3_email_probe: app_authenticated has DELETE, not on the allowlist',
    'public.c3_email_probe: app_authenticated has INSERT on column owner_id, not on the allowlist',
    'public.c3_probe: api_user has UPDATE on column notitie, not on the allowlist'
  ]),
  'C3: a table-wide insert or update and another privilege on an owner table, and a grant on another table outside the allowlist (table and column privilege) are caught'
);

-- Allowlist: with a reason the privilege passes, without a reason the violation stays and the row itself is one.
insert into grant_allowlist values
  ('public.c3_probe', 'app_authenticated', 'SELECT', 'probe: readable on purpose'),
  ('public.c3_probe', 'app_authenticated', 'INSERT', '');
select is(
  array(select pg_temp.c3_grants()),
  pg_temp.gs(array[
    'public.c3_owner_probe: app_authenticated has table-wide INSERT on an owner table (column privileges only)',
    'public.c3_owner_probe: app_authenticated has table-wide UPDATE on an owner table (column privileges only)',
    'public.c3_owner_probe: app_authenticated has TRUNCATE on an owner table, not allowed',
    'public.c3_owner_probe: auth_service has REFERENCES on column notitie, not on the allowlist',
    'public.c3_probe: app_authenticated has INSERT, not on the allowlist',
    'public.c3_email_probe: app_authenticated has SELECT, not on the allowlist',
    'public.c3_email_probe: app_authenticated has DELETE, not on the allowlist',
    'public.c3_email_probe: app_authenticated has INSERT on column owner_id, not on the allowlist',
    'public.c3_probe: api_user has UPDATE on column notitie, not on the allowlist',
    'public.c3_probe: allowlist row without a reason (app_authenticated INSERT)'
  ]),
  'C3: an allowlist row with a reason lets the privilege pass; without a reason the violation stays and the row itself is one'
);

drop table public.c3_owner_probe, public.c3_probe, public.c3_email_probe;
delete from grant_allowlist where tabel like '%c3_%probe%';
select is(array(select pg_temp.c3_grants()), '{}'::text[], 'C3: after cleaning up the probes the invariant is empty again');

select * from finish();
rollback;
