-- Migratiepoorten, deel A (spec migratiepoorten, migratiepoorten/AC-1 t/m AC-3): drie invarianten op de gemigreerde database
-- die een migratie niet kan omzeilen. Schema-allowlist (AC-1), FK-actie naar het account (AC-2, R-DB-14) en unieke
-- policynamen in public en app (AC-3, R-DB-05). Elke invariant is een query die de overtredingen met naam teruggeeft; de test
-- eist dat die leeg is en bewijst daarna met opzettelijke fouten (probes) dat de query ze vangt en de goede variant doorlaat.
-- De probes maken hun objecten in deze teruggedraaide transactie; andere pgTAP-bestanden zien ze niet. Alles in één transactie
-- die terugdraait.
begin;
set search_path = tap, public;
select plan(13);

-- ---------------------------------------------------------------------------------------------------------------------
-- migratiepoorten/AC-1 schema-allowlist. Elk schema behalve pg_catalog, information_schema, pg_toast en tijdelijke schema's
-- (pg_temp_*, pg_toast_temp_*) is public, app, better_auth of tap. De pg_temp-functies hieronder maken in deze sessie zelf al
-- een pg_temp_<n>-schema: de lege uitkomst bewijst dus ook dat tijdelijke schema's buiten de controle vallen.
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.schema_afwijkingen() returns setof text language sql stable as $$
  select n.nspname::text
  from pg_catalog.pg_namespace n
  where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast', 'public', 'app', 'better_auth', 'tap')
    and n.nspname !~ '^pg_temp_'
    and n.nspname !~ '^pg_toast_temp_'
  order by n.nspname::text collate "C"
$$;

select is(
  array(select pg_temp.schema_afwijkingen()),
  '{}'::text[],
  'migratiepoorten/AC-1: elk schema is public, app, better_auth of tap (of een systeem- of tijdelijk schema)'
);

create schema invariant_probe_schema;
select is(
  array(select pg_temp.schema_afwijkingen()),
  array['invariant_probe_schema'],
  'migratiepoorten/AC-1: een extra schema (create schema invariant_probe_schema) wordt gevangen, met de naam van het schema'
);

drop schema invariant_probe_schema;
select is(
  array(select pg_temp.schema_afwijkingen()),
  '{}'::text[],
  'migratiepoorten/AC-1: na het opruimen van de probe is de schema-invariant weer leeg'
);

-- ---------------------------------------------------------------------------------------------------------------------
-- migratiepoorten/AC-2 FK-actie naar het account (R-DB-14). Elke foreign key vanuit public of app naar better_auth."user"
-- heeft on delete cascade (confdeltype c) of set null (n); zonder on delete (a), restrict (r) of set default (d) is het een
-- overtreding, met de naam van tabel en constraint.
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.fk_user_afwijkingen() returns setof text language sql stable as $$
  select format('%I.%I: foreign key %I naar better_auth."user" zonder on delete cascade of set null', n.nspname, c.relname, k.conname)
  from pg_catalog.pg_constraint k
  join pg_catalog.pg_class c on c.oid = k.conrelid
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where k.contype = 'f'
    and k.confrelid = 'better_auth."user"'::regclass
    and n.nspname in ('public', 'app')
    and k.confdeltype not in ('c', 'n')
  order by n.nspname::text collate "C", c.relname::text collate "C", k.conname::text collate "C"
$$;

select is(
  array(select pg_temp.fk_user_afwijkingen()),
  '{}'::text[],
  'migratiepoorten/AC-2: elke foreign key uit public of app naar better_auth."user" heeft on delete cascade of set null'
);

-- Probes: zonder on delete (no action) en met restrict worden gevangen, cascade en set null niet.
create table public.ac2_probe_kaal (
  id integer primary key,
  owner_id text,
  constraint ac2_probe_kaal_fk foreign key (owner_id) references better_auth."user" (id)
);
create table app.ac2_probe_restrict (
  id integer primary key,
  user_ref text,
  constraint ac2_probe_restrict_fk foreign key (user_ref) references better_auth."user" (id) on delete restrict
);
create table public.ac2_probe_cascade (
  id integer primary key,
  owner_id text,
  constraint ac2_probe_cascade_fk foreign key (owner_id) references better_auth."user" (id) on delete cascade
);
create table app.ac2_probe_null (
  id integer primary key,
  owner_id text,
  constraint ac2_probe_null_fk foreign key (owner_id) references better_auth."user" (id) on delete set null
);
select is(
  array(select pg_temp.fk_user_afwijkingen()),
  array[
    'app.ac2_probe_restrict: foreign key ac2_probe_restrict_fk naar better_auth."user" zonder on delete cascade of set null',
    'public.ac2_probe_kaal: foreign key ac2_probe_kaal_fk naar better_auth."user" zonder on delete cascade of set null'
  ],
  'migratiepoorten/AC-2: references better_auth."user" (id) zonder on delete (en met restrict) wordt gevangen; on delete cascade en on delete set null niet'
);

drop table public.ac2_probe_kaal, app.ac2_probe_restrict, public.ac2_probe_cascade, app.ac2_probe_null;
select is(
  array(select pg_temp.fk_user_afwijkingen()),
  '{}'::text[],
  'migratiepoorten/AC-2: na het opruimen van de probes is de FK-invariant weer leeg'
);

-- ---------------------------------------------------------------------------------------------------------------------
-- migratiepoorten/AC-3 unieke policynamen. Een policynaam komt in public en app samen hoogstens één keer voor, zodat één
-- assert op naam (R-DB-05) precies één policy dekt. Policies in better_auth vallen buiten de controle.
-- ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.policy_dubbel() returns setof text language sql stable as $$
  select p.polname::text
  from pg_catalog.pg_policy p
  join pg_catalog.pg_class c on c.oid = p.polrelid
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'app')
  group by p.polname
  having count(*) > 1
  order by p.polname::text collate "C"
$$;

select is(
  array(select pg_temp.policy_dubbel()),
  '{}'::text[],
  'migratiepoorten/AC-3: elke policynaam in public en app komt hoogstens één keer voor'
);

-- Probe 1: een tweede tabel met een policy met dezelfde naam als een bestaande (user_roles_select_own) wordt gevangen.
select is(
  (select count(*)::integer from pg_catalog.pg_policy where polname = 'user_roles_select_own'),
  1,
  'migratiepoorten/AC-3: de probe hieronder kopieert de naam van precies één bestaande policy (user_roles_select_own)'
);
create table public.ac3_probe_a (id integer primary key);
alter table public.ac3_probe_a enable row level security;
create policy user_roles_select_own on public.ac3_probe_a for select to app_authenticated using (true);
select is(
  array(select pg_temp.policy_dubbel()),
  array['user_roles_select_own'],
  'migratiepoorten/AC-3: een tweede tabel met een policy met dezelfde naam als een bestaande wordt gevangen'
);

-- Probe 2: dezelfde naam over de schema's public en app heen telt ook als dubbel.
drop table public.ac3_probe_a;
create table public.ac3_probe_b (id integer primary key);
create table app.ac3_probe_c (id integer primary key);
alter table public.ac3_probe_b enable row level security;
alter table app.ac3_probe_c enable row level security;
create policy ac3_probe_dubbel on public.ac3_probe_b for select to app_authenticated using (true);
create policy ac3_probe_dubbel on app.ac3_probe_c for select to app_authenticated using (true);
select is(
  array(select pg_temp.policy_dubbel()),
  array['ac3_probe_dubbel'],
  'migratiepoorten/AC-3: dezelfde policynaam in public en in app wordt gevangen'
);

-- Een policy met een bestaande naam in better_auth valt buiten de controle (randgeval van de spec).
drop table public.ac3_probe_b, app.ac3_probe_c;
create table better_auth.ac3_probe_d (id integer primary key);
alter table better_auth.ac3_probe_d enable row level security;
create policy user_roles_select_own on better_auth.ac3_probe_d for select to app_authenticated using (true);
select is(
  array(select pg_temp.policy_dubbel()),
  '{}'::text[],
  'migratiepoorten/AC-3: een policy met een bestaande naam in better_auth telt niet mee'
);

drop table better_auth.ac3_probe_d;
select is(
  array(select pg_temp.policy_dubbel()),
  '{}'::text[],
  'migratiepoorten/AC-3: na het opruimen van de probes is de policy-invariant weer leeg'
);

-- Slot: na alle probes is ook de schema-invariant nog leeg, dus de probes hebben niets laten liggen.
select is(
  array(select pg_temp.schema_afwijkingen()),
  '{}'::text[],
  'migratiepoorten/AC-1: na alle probes is er geen extra schema over'
);

select * from finish();
rollback;
