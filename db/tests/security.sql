-- Security invariants C1 to C3 (spec security-suite, security/AC-12): they hold for every table and policy in the
-- catalog, future ones too. Next to db/tests/invarianten.sql (which stays unchanged): here the more broadly detected
-- owner tables (C1), the predicate of the policies (C2) and an allowlist of grants per table and privilege (C3). Every
-- invariant is a query that returns the violations with the name of the table or policy; the test requires it to be
-- empty and then proves with deliberate errors that the query catches them and lets the good variant through. The
-- exception lists live here (test path, gate path): a developer cannot widen them without a code owner's review
-- (R-REPO-02). An exception without a reason is a violation itself. Everything in one transaction that rolls back.
begin;
set search_path = tap, public;
select plan(15);

-- Helper: a list of texts sorted like the invariants (byte order), so the expectation does not depend on the order.
create function pg_temp.gs(text[]) returns text[] language sql immutable as $$
  select array(select x from unnest($1) x order by x collate "C")
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- C1 owner table, detected more broadly. A table in public or app is a candidate when it has a column that references
-- better_auth."user"(id), or an owner-shaped column (owner_id, user_id, any *_user_id), also without a foreign key.
-- An owner table is: schema public, column owner_id with a foreign key to better_auth."user"(id) (the pattern of
-- pnpm new:resource, which invarianten.sql enforces). Every other candidate is on the exception list, with a reason.
-- ---------------------------------------------------------------------------------------------------------------------
create temp table owner_uitzonderingen (tabel text, reden text);
insert into owner_uitzonderingen values
  ('public.user_roles',
   'koppelt een gebruiker aan zijn rol (user_id is de primaire sleutel), geen eigen gegevens van de gebruiker: een gebruiker leest alleen zijn eigen rol, een admin met MFA alle rollen, schrijven alleen via app.assign_role (security definer); gedrag in db/tests/user_roles.sql'),
  ('app.mail_outbox',
   'wachtrij van de worker; gebruikers zien hun rijen niet, alleen app_definer (ADR 0050 punt 4)');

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
    select format('%s.%s: eigenaarvormige kolom zonder foreign key naar better_auth."user"(id)', k.tabel, k.kolom)
    from kol k
    where (k.kolom = 'owner_id' or k.kolom ~ '(^|_)user_id$')
      and not k.heeft_fk
      and k.tabel not in (select tabel from toegestaan)
    union all
    select format('%s.%s: verwijst niet naar better_auth."user"(id)', k.tabel, k.kolom)
    from kol k
    where k.verwijst_user and not k.heeft_fk
      and not (k.kolom = 'owner_id' or k.kolom ~ '(^|_)user_id$')
      and k.tabel not in (select tabel from toegestaan)
    union all
    select format('%s: verwijst naar better_auth."user"(id) maar is geen owner-tabel (public, kolom owner_id)', t.tabel)
    from (select distinct tabel from kol where heeft_fk) t
    where not exists (
        select 1 from kol o
        where o.tabel = t.tabel and o.schema_naam = 'public' and o.kolom = 'owner_id' and o.heeft_fk
      )
      and t.tabel not in (select tabel from toegestaan)
    union all
    select format('%s: uitzondering zonder reden', u.tabel)
    from owner_uitzonderingen u
    where btrim(coalesce(u.reden, '')) = ''
    union all
    select format('%s: uitzondering voor een tabel die niet bestaat', u.tabel)
    from owner_uitzonderingen u
    where to_regclass(u.tabel) is null
  ) v (regel)
  order by v.regel collate "C"
$$;

select is(array(select pg_temp.c1_eigenaar()), '{}'::text[], 'C1: elke tabel met een eigenaarvormige of naar de gebruiker verwijzende kolom is een owner-tabel of staat met reden op de uitzonderingenlijst');

-- Probe: a good owner table is let through.
create table public.c1_probe_goed (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default app.current_user_id() references better_auth."user" (id) on delete cascade
);
select is(array(select pg_temp.c1_eigenaar()), '{}'::text[], 'C1: een owner-tabel met owner_id en foreign key naar better_auth."user"(id) wordt doorgelaten');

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
    'app.c1_probe_user.user_id: eigenaarvormige kolom zonder foreign key naar better_auth."user"(id)',
    'public.c1_probe_owner.owner_id: eigenaarvormige kolom zonder foreign key naar better_auth."user"(id)',
    'public.c1_probe_email.owner_id: eigenaarvormige kolom zonder foreign key naar better_auth."user"(id)',
    'public.c1_probe_auteur_email.auteur_email: verwijst niet naar better_auth."user"(id)',
    'public.c1_probe_invited.invited_user_id: eigenaarvormige kolom zonder foreign key naar better_auth."user"(id)',
    'public.c1_probe_auteur: verwijst naar better_auth."user"(id) maar is geen owner-tabel (public, kolom owner_id)',
    'app.c1_probe_app: verwijst naar better_auth."user"(id) maar is geen owner-tabel (public, kolom owner_id)'
  ]),
  'C1: user_id in app zonder foreign key, owner_id of een naam op _user_id zonder foreign key, een andere kolom met foreign key en een owner_id met foreign key in app worden gevangen'
);

-- Exceptions: with a reason the table passes, without a reason the violation stays and a second one is added, and an
-- exception for a table that does not exist is a violation itself.
insert into owner_uitzonderingen values
  ('app.c1_probe_user', 'probe: bewust zonder foreign key'),
  ('public.c1_probe_owner', ''),
  ('public.c1_probe_weg', 'probe: tabel bestaat niet');
select is(
  array(select pg_temp.c1_eigenaar()),
  pg_temp.gs(array[
    'public.c1_probe_owner.owner_id: eigenaarvormige kolom zonder foreign key naar better_auth."user"(id)',
    'public.c1_probe_email.owner_id: eigenaarvormige kolom zonder foreign key naar better_auth."user"(id)',
    'public.c1_probe_auteur_email.auteur_email: verwijst niet naar better_auth."user"(id)',
    'public.c1_probe_owner: uitzondering zonder reden',
    'public.c1_probe_invited.invited_user_id: eigenaarvormige kolom zonder foreign key naar better_auth."user"(id)',
    'public.c1_probe_auteur: verwijst naar better_auth."user"(id) maar is geen owner-tabel (public, kolom owner_id)',
    'app.c1_probe_app: verwijst naar better_auth."user"(id) maar is geen owner-tabel (public, kolom owner_id)',
    'public.c1_probe_weg: uitzondering voor een tabel die niet bestaat'
  ]),
  'C1: een uitzondering met reden laat de tabel door; zonder reden, of voor een tabel die niet bestaat, is ze zelf een overtreding'
);

drop table public.c1_probe_goed, app.c1_probe_user, public.c1_probe_owner, public.c1_probe_invited, public.c1_probe_auteur, app.c1_probe_app, public.c1_probe_email, public.c1_probe_auteur_email;
delete from owner_uitzonderingen where tabel like '%c1_probe%';
select is(array(select pg_temp.c1_eigenaar()), '{}'::text[], 'C1: na het opruimen van de probes is de invariant weer leeg');

-- ---------------------------------------------------------------------------------------------------------------------
-- C2 predicate. A policy for an API role (app_authenticated, api_user, auth_service or PUBLIC) uses
-- app.current_user_id() only as (select app.current_user_id()), has no auth.uid() (a provider function, AGENTS.md) and
-- has no using (true) or with check (true), unless the policy is on the exception list, with a reason.
-- Policies for app_definer (security definer functions) fall outside it.
-- ---------------------------------------------------------------------------------------------------------------------
create temp table predicaat_uitzonderingen (tabel text, policy text, reden text);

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
    select format('%s: %s: kale app.current_user_id() (gebruik (select app.current_user_id()))', a.tabel, a.policy)
    from actief a
    where regexp_replace(a.qual || ' ' || a.chk, '\(\s*SELECT\s+app\.current_user_id\(\)(\s+AS\s+\w+)?\s*\)', '', 'gi')
          ~* 'current_user_id\(\)'
    union all
    select format('%s: %s: auth.uid() is een provider-functie', a.tabel, a.policy)
    from actief a
    where (a.qual || ' ' || a.chk) ~* 'auth\.uid\('
    union all
    select format('%s: %s: using (true) voor een API-rol', a.tabel, a.policy)
    from actief a
    where btrim(a.qual) = 'true'
    union all
    select format('%s: %s: with check (true) voor een API-rol', a.tabel, a.policy)
    from actief a
    where btrim(a.chk) = 'true'
    union all
    select format('%s: %s: uitzondering zonder reden', u.tabel, u.policy)
    from predicaat_uitzonderingen u
    where btrim(coalesce(u.reden, '')) = ''
  ) v (regel)
  order by v.regel collate "C"
$$;

select is(array(select pg_temp.c2_predicaat()), '{}'::text[], 'C2: elke policy voor een API-rol gebruikt (select app.current_user_id()), geen auth.uid() en geen using (true) of with check (true)');

-- Probe: good policies are let through, also a using (true) for app_definer.
create table public.c2_probe (id integer primary key, owner_id text);
alter table public.c2_probe enable row level security;
create policy c2_ok_select on public.c2_probe for select to app_authenticated using (owner_id = (select app.current_user_id()));
create policy c2_ok_all on public.c2_probe for all to api_user
  using (owner_id = (select app.current_user_id())) with check (owner_id = (select app.current_user_id()));
create policy c2_definer on public.c2_probe for select to app_definer using (true);
select is(array(select pg_temp.c2_predicaat()), '{}'::text[], 'C2: (select app.current_user_id()) in using en with check, en using (true) voor app_definer worden doorgelaten');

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
    'public.c2_probe: c2_bare: kale app.current_user_id() (gebruik (select app.current_user_id()))',
    'public.c2_probe: c2_auth: auth.uid() is een provider-functie',
    'public.c2_probe: c2_true_select: using (true) voor een API-rol',
    'public.c2_probe: c2_true_insert: with check (true) voor een API-rol',
    'public.c2_probe: c2_public_true: using (true) voor een API-rol'
  ]),
  'C2: een kale app.current_user_id(), auth.uid(), using (true), with check (true) en een policy to public met using (true) worden gevangen'
);

insert into predicaat_uitzonderingen values
  ('public.c2_probe', 'c2_true_select', 'probe: bewust voor iedereen leesbaar'),
  ('public.c2_probe', 'c2_bare', '');
select is(
  array(select pg_temp.c2_predicaat()),
  pg_temp.gs(array[
    'public.c2_probe: c2_bare: kale app.current_user_id() (gebruik (select app.current_user_id()))',
    'public.c2_probe: c2_bare: uitzondering zonder reden',
    'public.c2_probe: c2_auth: auth.uid() is een provider-functie',
    'public.c2_probe: c2_true_insert: with check (true) voor een API-rol',
    'public.c2_probe: c2_public_true: using (true) voor een API-rol'
  ]),
  'C2: een uitzondering met reden laat de policy door; zonder reden blijft de overtreding en is de uitzondering zelf er een'
);

drop table public.c2_probe;
drop function auth.uid();
drop schema auth;
delete from predicaat_uitzonderingen where tabel = 'public.c2_probe';
select is(array(select pg_temp.c2_predicaat()), '{}'::text[], 'C2: na het opruimen van de probes is de invariant weer leeg');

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
   'een gebruiker leest zijn eigen rol (policy user_roles_select_own), een admin met MFA alle rollen (user_roles_select_admin); schrijven alleen via app.assign_role'),
  ('app.accounts', 'app_authenticated', 'SELECT',
   'view voor de accountlijst van een admin (owner app_definer leest better_auth); de view zelf filtert op admin met MFA (spec accountbeheer, ADR 0043)'),
  ('app.audit_log', 'app_authenticated', 'SELECT',
   'een admin met MFA leest de audit log (policy audit_log_select_admin, ADR 0051); schrijven alleen via app.audit (security definer)'),
  ('app.roles', 'app_authenticated', 'SELECT',
   'een ingelogde actor leest de rolnamen en de beheervlag (policy roles_select_authenticated, ADR 0092); schrijven alleen via app.register_role en app.unregister_role (security definer, alleen in een migratie)');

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
    select format('%s: %s heeft %s, niet op de allowlist', x.tabel, x.rol, x.recht)
    from rechten x
    where not x.is_owner and x.kolom is null
      and (x.tabel, x.rol, x.recht) not in (select tabel, rol, recht from toegestaan)
    union all
    select format('%s: %s heeft %s op kolom %s, niet op de allowlist', x.tabel, x.rol, x.recht, x.kolom)
    from rechten x
    where not x.is_owner and x.kolom is not null
    union all
    select format('%s: %s heeft tabelbrede %s op een owner-tabel (alleen kolomrechten)', x.tabel, x.rol, x.recht)
    from rechten x
    where x.is_owner and x.kolom is null and x.recht in ('INSERT', 'UPDATE')
    union all
    select format('%s: %s heeft %s op een owner-tabel, niet toegestaan', x.tabel, x.rol, x.recht)
    from rechten x
    where x.is_owner and x.kolom is null and x.recht not in ('SELECT', 'DELETE', 'INSERT', 'UPDATE')
    union all
    select format('%s: %s heeft %s op kolom %s van een owner-tabel, niet toegestaan', x.tabel, x.rol, x.recht, x.kolom)
    from rechten x
    where x.is_owner and x.kolom is not null and x.recht not in ('INSERT', 'UPDATE')
    union all
    select format('%s: allowlist-regel zonder reden (%s %s)', l.tabel, l.rol, l.recht)
    from grant_allowlist l
    where btrim(coalesce(l.reden, '')) = ''
  ) v (regel)
  order by v.regel collate "C"
$$;

select is(array(select pg_temp.c3_grants()), '{}'::text[], 'C3: elke grant aan app_authenticated, api_user en auth_service op een tabel in public of app staat op de allowlist (of is het kolompatroon van een owner-tabel)');

-- Probe: the pattern of pnpm new:resource (select and delete table-wide, insert and update on a column) is let through.
create table public.c3_owner_probe (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default app.current_user_id() references better_auth."user" (id) on delete cascade,
  created_at timestamptz not null default now(),
  notitie text
);
grant select, delete on public.c3_owner_probe to app_authenticated;
grant insert (notitie), update (notitie) on public.c3_owner_probe to app_authenticated;
select is(array(select pg_temp.c3_grants()), '{}'::text[], 'C3: tabelbreed select en delete plus kolomrechten voor insert en update op een owner-tabel worden doorgelaten');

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
    'public.c3_owner_probe: app_authenticated heeft tabelbrede INSERT op een owner-tabel (alleen kolomrechten)',
    'public.c3_owner_probe: app_authenticated heeft tabelbrede UPDATE op een owner-tabel (alleen kolomrechten)',
    'public.c3_owner_probe: app_authenticated heeft TRUNCATE op een owner-tabel, niet toegestaan',
    'public.c3_owner_probe: auth_service heeft REFERENCES op kolom notitie, niet op de allowlist',
    'public.c3_probe: app_authenticated heeft SELECT, niet op de allowlist',
    'public.c3_probe: app_authenticated heeft INSERT, niet op de allowlist',
    'public.c3_email_probe: app_authenticated heeft SELECT, niet op de allowlist',
    'public.c3_email_probe: app_authenticated heeft DELETE, niet op de allowlist',
    'public.c3_email_probe: app_authenticated heeft INSERT op kolom owner_id, niet op de allowlist',
    'public.c3_probe: api_user heeft UPDATE op kolom notitie, niet op de allowlist'
  ]),
  'C3: een tabelbrede insert of update en een ander recht op een owner-tabel, en een grant op een andere tabel buiten de allowlist (tabel- en kolomrecht) worden gevangen'
);

-- Allowlist: with a reason the privilege passes, without a reason the violation stays and the row itself is one.
insert into grant_allowlist values
  ('public.c3_probe', 'app_authenticated', 'SELECT', 'probe: bewust leesbaar'),
  ('public.c3_probe', 'app_authenticated', 'INSERT', '');
select is(
  array(select pg_temp.c3_grants()),
  pg_temp.gs(array[
    'public.c3_owner_probe: app_authenticated heeft tabelbrede INSERT op een owner-tabel (alleen kolomrechten)',
    'public.c3_owner_probe: app_authenticated heeft tabelbrede UPDATE op een owner-tabel (alleen kolomrechten)',
    'public.c3_owner_probe: app_authenticated heeft TRUNCATE op een owner-tabel, niet toegestaan',
    'public.c3_owner_probe: auth_service heeft REFERENCES op kolom notitie, niet op de allowlist',
    'public.c3_probe: app_authenticated heeft INSERT, niet op de allowlist',
    'public.c3_email_probe: app_authenticated heeft SELECT, niet op de allowlist',
    'public.c3_email_probe: app_authenticated heeft DELETE, niet op de allowlist',
    'public.c3_email_probe: app_authenticated heeft INSERT op kolom owner_id, niet op de allowlist',
    'public.c3_probe: api_user heeft UPDATE op kolom notitie, niet op de allowlist',
    'public.c3_probe: allowlist-regel zonder reden (app_authenticated INSERT)'
  ]),
  'C3: een allowlist-regel met reden laat het recht door; zonder reden blijft de overtreding en is de regel zelf er een'
);

drop table public.c3_owner_probe, public.c3_probe, public.c3_email_probe;
delete from grant_allowlist where tabel like '%c3_%probe%';
select is(array(select pg_temp.c3_grants()), '{}'::text[], 'C3: na het opruimen van de probes is de invariant weer leeg');

select * from finish();
rollback;
