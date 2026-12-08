-- Migration gates, deel A (spec migratiepoorten, migratiepoorten/AC-1 to AC-3): three invariants on the migrated
-- database that a migration cannot bypass. Schema allowlist (AC-1), FK action to the account (AC-2, R-DB-14) and unique
-- policy names in public and app (AC-3, R-DB-05). Every invariant is a query that returns the violations by name; the
-- test requires it to be empty and then proves with deliberate errors (probes) that the query catches them and lets the
-- good variant through. The probes create their objects in this rolled-back transaction; other pgTAP files do not see
-- them. Everything in one transaction that rolls back.
begin;
set search_path = tap, public;
select plan(13);

-- ---------------------------------------------------------------------------------------------------------------------
-- migratiepoorten/AC-1 schema allowlist. Every schema except pg_catalog, information_schema, pg_toast and temporary
-- schemas (pg_temp_*, pg_toast_temp_*) is public, app, better_auth or tap. The pg_temp functions below already create a
-- pg_temp_<n> schema in this session: so the empty result also proves that temporary schemas fall outside the check.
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
-- migratiepoorten/AC-2 FK action to the account (R-DB-14). Every foreign key from public or app to better_auth."user"
-- has on delete cascade (confdeltype c) or set null (n); without on delete (a), restrict (r) or set default (d) it is a
-- violation, with the name of table and constraint.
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

-- Probes: without on delete (no action) and with restrict are caught, cascade and set null are not.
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
-- migratiepoorten/AC-3 unique policy names. A policy name occurs at most once across public and app, so one
-- assert by name (R-DB-05) covers exactly one policy. Policies in better_auth fall outside the check.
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

-- Probe 1: a second table with a policy of the same name as an existing one (user_roles_select_own) is caught.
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

-- Probe 2: the same name across the schemas public and app also counts as a duplicate.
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

-- A policy with an existing name in better_auth falls outside the check (edge case of the spec).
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

-- End: after all probes the schema invariant is still empty too, so the probes left nothing behind.
select is(
  array(select pg_temp.schema_afwijkingen()),
  '{}'::text[],
  'migratiepoorten/AC-1: na alle probes is er geen extra schema over'
);

select * from finish();
rollback;
