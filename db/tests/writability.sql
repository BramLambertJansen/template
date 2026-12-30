-- Catalog checks for executable database operations (spec database-schrijfbaarheid, namespace database-checks, AC-1 to
-- AC-9; lesson ticket #328): I = every mandatory insert field has a source, D = a delete by app_definer sees the rows
-- it touches. Everything runs against the real migrated database in one transaction that rolls back.
--
-- The catalog helpers and probe executors are in section 1. The good and deliberately wrong fixtures test both their
-- structure check and the insert or delete actually run. Registrations are input for those operations,
-- not an exemption from the checks; the observations also record the unchanged protected rows.
--
-- The registrations and sample rows below are the kit part. Those of own tables of an app are in
-- db/tests/app/writability.psql and db/tests/app/writability-rows.psql (spec kit-and-app-parts).
--
-- HELPER CONTRACTS (all in pg_temp; call with prefix pg_temp.):
--   eff_recht(p_rel regclass, p_rol text, p_recht text, p_kolom text default null) returns boolean
--     Effective privilege (table grant, column grant, PUBLIC, really inherited via INHERIT; a SET-only membership does
--     not count). p_kolom null = any table or column privilege, else that one. p_recht 'INSERT'/'SELECT'/...
--   i_kandidaten(p_rel regclass default null, p_rollen text[] default null) returns setof text
--     Rows '<schema.table>|<role>' for every table (relkind r/p) with any effective INSERT privilege for a role. p_rel
--     null = discover in public and app; else only that relation (any schema). p_rollen null = app_authenticated,
--     api_user, auth_service, app_definer. The real gate (both null) always uses public/app and the fixed four roles.
--   i_overtredingen(p_rel regclass default null, p_rollen text[] default null) returns setof text
--     Rows that start with 'I|<schema.table>|<role>|<column>' (then optionally '|<detail>'): a NOT NULL column (not
--     dropped, attnum > 0) without a source (effective column insert privilege, default, identity or generated) that no
--     valid registration covers. A registration in pg_temp.i_registratie is valid if: unique on (table, role, column),
--     the column really lacks a source, reason not empty, an enabled BEFORE INSERT ROW trigger exists (tgtype,
--     tgenabled in O/A) AND pg_temp.i_uitvoering shows exactly one row for it (rows = 1, error code 00000).
--     Every other registration (duplicate, no longer needed, unusable, not run, trigger gone/off/other event, reason
--     only) also gives a row with that prefix. With p_rel set: only registrations of that table.
--   i_insert_probe(p_rel regclass, p_rol text, p_invoer jsonb) returns table(rijen integer, foutcode text, melding text)
--     Builds a real INSERT from the keys of p_invoer (values as literal, cast to the column type), runs it under
--     transaction-bound SET LOCAL ROLE p_rol (only app_authenticated and app_definer are reachable from app_migrator;
--     other roles give an error row), catches the error, reads GET DIAGNOSTICS row_count, ALWAYS restores the role.
--     foutcode '00000' on success. No pgTAP calls and no arbitrary SQL from the registration.
--   d_kandidaten(p_rel regclass default null, p_rol text default 'app_definer') returns setof text
--     Rows '<schema.table>|<role>' for every table in public/app (or only p_rel) with RLS on and forced, effective
--     DELETE for the role and at least one applicable permissive DELETE or ALL policy. Applicable: polroles contains 0
--     (PUBLIC), the role itself or a role whose privileges the role really inherits (pg_has_role(..., 'USAGE')).
--   d_structuur(p_rel regclass default null, p_rol text default 'app_definer') returns setof text
--     Rows that start with 'D|<schema.table>|<role>|' for every candidate without an applicable permissive SELECT or
--     ALL policy (restrictive policies and only a SELECT grant do not count).
--   d_gedrag(p_rel regclass default null, p_rol text default 'app_definer') returns setof text
--     Rows 'D|<schema.table>|<role>|<detail>' from the behaviour probe, detail: 'not registered' (candidate without
--     registration in pg_temp.d_probe/d_probe_rij), 'not run' (no row in pg_temp.d_uitvoering), 'no row
--     expected deleted', 'SELECT privilege on <column>' (filter column without effective SELECT), 'rowcount <actual>
--     expected <n>' (n = rows with expected = deleted; actual must equal it and be at least 1), 'row <name>: <outcome>
--     expected <verwacht>' (outcome via pg_temp.d_uitkomst) and 'observation missing'. Empty = behaviour probe green.
--   d_delete_probe(p_tabel text) returns table(rijen integer, foutcode text, melding text, stmt text)
--     Reads pg_temp.d_probe and d_probe_rij of the table before the role switch, builds ONE real
--     'delete from <table> where <col> in (<values of all rows>) and ...' (all sample rows, protected ones too,
--     match the same WHERE), runs it under SET LOCAL ROLE app_definer with RLS on and forced, reads rowcount via GET
--     DIAGNOSTICS, ALWAYS restores the role. No pgTAP calls. The glue pg_temp.d_voer_uit(tabel) stores the result.
--
-- CONCRETE SUPPORT (do not change): try_as/query_as (role switch + error catching), qn, herken/rood (diagnostic shape),
-- i_stand, d_stand_s, d_stand_t, snap_alle (snapshot of complete stored rows), d_uitkomst, i_voer_uit, d_voer_uit (glue
-- recording the probe run), maak_d/maak_t/maak_bestand (fixtures), bestand_probe, force_alle, catalogus_stempel.
--
-- REGISTRATIONS (temp tables, empty outside this test; no free SQL):
--   i_registratie(tabel, rol, kolom, invoer jsonb, reden)   — trigger exception for I.
--   d_probe(tabel, filterkolommen text[]) and d_probe_rij(tabel, rij, waarden jsonb, verwacht, reden) — D sample rows,
--     verwacht is 'deleted' or 'protected'; waarden holds the value per filter column.
--   i_uitvoering / d_uitvoering — what the executors really did; d_observatie(moment, tabel, rijen jsonb) — snapshots
--     as owner (NO FORCE in a top-level savepoint, \gset, rollback, only then insert).
--
-- Deviations from the assignment to report: fixture schema sbf_fx also gets USAGE for app_definer (the executor must be
-- able to write/delete in it as app_definer) and CREATE+USAGE for app_authenticated; only on that new test schema.
\set ON_ERROR_STOP on
\set ON_ERROR_ROLLBACK off
begin;
set search_path = tap, public;
select plan(127);

-- =====================================================================================================================
-- 0. Registration and evidence tables
-- =====================================================================================================================
create temp table i_registratie (tabel text, rol text, kolom text, invoer jsonb, reden text);
create temp table i_uitvoering (tabel text, rol text, kolom text, rijen integer, foutcode text, melding text);
create temp table d_probe (tabel text, filterkolommen text[]);
create temp table d_probe_rij (tabel text, rij text, waarden jsonb, verwacht text, reden text);
create temp table d_uitvoering (tabel text, rijen integer, foutcode text, melding text, stmt text);
create temp table d_observatie (moment text, tabel text, rijen jsonb);

-- Rows of the app; checked after the helpers (section 2) and only then added to the tables above.
\ir kit/tables.psql
create temp table app_i_registratie (
  tabel text not null, rol text not null, kolom text not null, invoer jsonb not null, reden text not null
);
create temp table app_d_probe (tabel text not null, filterkolommen text[] not null);
create temp table app_d_probe_rij (
  tabel text not null, rij text not null, waarden jsonb not null, verwacht text not null, reden text not null
);
\ir app/writability.psql

-- =====================================================================================================================
-- 1. Catalog helpers and probe executors
-- =====================================================================================================================
create function pg_temp.eff_recht(p_rel regclass, p_rol text, p_recht text, p_kolom text default null)
  returns boolean language sql stable as $$
  select coalesce(case
    when upper(p_recht) in ('INSERT', 'SELECT', 'UPDATE', 'REFERENCES') then
      case when p_kolom is null then pg_catalog.has_any_column_privilege(r.oid, p_rel, p_recht)
           else pg_catalog.has_column_privilege(r.oid, p_rel, a.attnum, p_recht) end
    else pg_catalog.has_table_privilege(r.oid, p_rel, p_recht) end, false)
  from pg_catalog.pg_roles r
  left join pg_catalog.pg_attribute a on a.attrelid = p_rel and a.attname = p_kolom
    and a.attnum > 0 and not a.attisdropped
  where r.rolname = p_rol
$$;

create function pg_temp.i_kandidaten(p_rel regclass default null, p_rollen text[] default null)
  returns setof text language sql stable as $$
  select format('%I.%I|%s', n.nspname, c.relname, r.rol)
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  cross join unnest(coalesce(p_rollen, array['app_authenticated', 'api_user', 'auth_service', 'app_definer'])) r(rol)
  where c.relkind in ('r', 'p')
    and (case when p_rel is null then n.nspname in ('public', 'app') else c.oid = p_rel end)
    and pg_temp.eff_recht(c.oid, r.rol, 'INSERT')
$$;

create function pg_temp.i_overtredingen(p_rel regclass default null, p_rollen text[] default null)
  returns setof text language sql stable as $$
  with ontbreekt as (
    select format('%I.%I', n.nspname, c.relname) as tabel, c.oid, r.rol, a.attname as kolom
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid
    cross join unnest(coalesce(p_rollen, array['app_authenticated', 'api_user', 'auth_service', 'app_definer'])) r(rol)
    where c.relkind in ('r', 'p')
      and (case when p_rel is null then n.nspname in ('public', 'app') else c.oid = p_rel end)
      and pg_temp.eff_recht(c.oid, r.rol, 'INSERT')
      and a.attnum > 0 and not a.attisdropped and a.attnotnull
      and not pg_temp.eff_recht(c.oid, r.rol, 'INSERT', a.attname)
      and a.attidentity = '' and a.attgenerated = ''
      and not exists (select 1 from pg_catalog.pg_attrdef d where d.adrelid = c.oid and d.adnum = a.attnum)
  ), registraties as (
    select g.*, count(*) over (partition by tabel, rol, kolom) as aantal
    from pg_temp.i_registratie g
    where (p_rel is null or g.tabel = (select format('%I.%I', n.nspname, c.relname)
      from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where c.oid = p_rel))
      and (p_rollen is null or g.rol = any(p_rollen))
  ), geldig as (
    select g.tabel, g.rol, g.kolom from registraties g
    join ontbreekt m on (m.tabel, m.rol, m.kolom) = (g.tabel, g.rol, g.kolom)
    where g.aantal = 1 and nullif(btrim(g.reden), '') is not null
      and jsonb_typeof(g.invoer) = 'object'
      and exists (select 1 from pg_catalog.pg_trigger t where t.tgrelid = m.oid
                  and not t.tgisinternal and t.tgenabled in ('O', 'A') and (t.tgtype::integer & 7) = 7)
      and (select count(*) = 1 and bool_and(u.rijen = 1 and u.foutcode = '00000')
           from pg_temp.i_uitvoering u where (u.tabel, u.rol, u.kolom) = (g.tabel, g.rol, g.kolom))
  )
  select format('I|%s|%s|%s|ontbrekende insertbron', m.tabel, m.rol, m.kolom)
  from ontbreekt m where not exists (
    select 1 from geldig g where (g.tabel, g.rol, g.kolom) = (m.tabel, m.rol, m.kolom))
  union
  select format('I|%s|%s|%s|invalid source registration', g.tabel, g.rol, g.kolom)
  from registraties g where not exists (
    select 1 from geldig v where (v.tabel, v.rol, v.kolom) = (g.tabel, g.rol, g.kolom))
$$;

create function pg_temp.i_insert_probe(p_rel regclass, p_rol text, p_invoer jsonb)
  returns table (rijen integer, foutcode text, melding text) language plpgsql as $$
declare v_kolommen text; v_waarden text; v_stmt text;
begin
  rijen := 0;
  begin
    if p_rol is null or p_rol not in ('app_authenticated', 'app_definer') then
      raise exception 'INSERT: role % is not available to this executor', p_rol using errcode = '42501';
    end if;
    if p_rel is null or jsonb_typeof(p_invoer) is distinct from 'object' then
      raise exception 'INSERT: invalid table or input registration' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_object_keys(p_invoer) k
               where not exists (select 1 from pg_catalog.pg_attribute a
                 where a.attrelid = p_rel and a.attname = k and a.attnum > 0 and not a.attisdropped)) then
      raise exception 'INSERT: onbekende invoerkolom' using errcode = '22023';
    end if;
    select string_agg(format('%I', a.attname), ', ' order by a.attnum),
           string_agg(format('%L::%s', e.value #>> '{}', pg_catalog.format_type(a.atttypid, a.atttypmod)), ', ' order by a.attnum)
      into v_kolommen, v_waarden
    from jsonb_each(p_invoer) e join pg_catalog.pg_attribute a on a.attrelid = p_rel and a.attname = e.key;
    v_stmt := case when v_kolommen is null then format('insert into %s default values', pg_temp.qn(p_rel))
                   else format('insert into %s (%s) values (%s)', pg_temp.qn(p_rel), v_kolommen, v_waarden) end;
    execute format('set local role %I', p_rol);
    execute v_stmt;
    get diagnostics rijen = row_count;
    foutcode := '00000'; melding := 'INSERT uitgevoerd';
  exception when others then
    rijen := 0; foutcode := sqlstate; melding := 'INSERT: ' || sqlerrm;
  end;
  reset role;
  return next;
end $$;

create function pg_temp.d_kandidaten(p_rel regclass default null, p_rol text default 'app_definer')
  returns setof text language sql stable as $$
  select format('%I.%I|%s', n.nspname, c.relname, r.rolname)
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  cross join pg_catalog.pg_roles r
  where c.relkind in ('r', 'p') and c.relrowsecurity and c.relforcerowsecurity and r.rolname = p_rol
    and (case when p_rel is null then n.nspname in ('public', 'app') else c.oid = p_rel end)
    and pg_catalog.has_table_privilege(r.oid, c.oid, 'DELETE')
    and exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid and p.polpermissive and p.polcmd in ('d', '*')
      and exists (select 1 from unnest(p.polroles) pr(oid)
        where case when pr.oid = 0 then true else pg_catalog.pg_has_role(r.oid, pr.oid, 'USAGE') end))
$$;

create function pg_temp.d_structuur(p_rel regclass default null, p_rol text default 'app_definer')
  returns setof text language sql stable as $$
  select format('D|%I.%I|%s|permissive SELECT/ALL policy missing', n.nspname, c.relname, r.rolname)
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  cross join pg_catalog.pg_roles r
  where r.rolname = p_rol
    and format('%I.%I|%s', n.nspname, c.relname, r.rolname) in (select pg_temp.d_kandidaten(p_rel, p_rol))
    and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid and p.polpermissive and p.polcmd in ('r', '*')
      and exists (select 1 from unnest(p.polroles) pr(oid)
        where case when pr.oid = 0 then true else pg_catalog.pg_has_role(r.oid, pr.oid, 'USAGE') end))
$$;

create function pg_temp.d_gedrag(p_rel regclass default null, p_rol text default 'app_definer')
  returns setof text language plpgsql stable as $$
declare t record; g record; u record; x record; k text; v_prefix text; v_n integer; v_voor jsonb; v_na jsonb;
        v_observatie boolean; v_uitkomst text; v_voor_n integer; v_na_n integer;
begin
  for t in select c.oid, pg_temp.qn(c.oid) as tabel from pg_catalog.pg_class c
    where pg_temp.qn(c.oid) || '|' || p_rol in (select pg_temp.d_kandidaten(p_rel, p_rol)) loop
    v_prefix := 'D|' || t.tabel || '|' || p_rol || '|';
    if (select count(*) from pg_temp.d_probe p where p.tabel = t.tabel) <> 1
       or not exists (select 1 from pg_temp.d_probe_rij r where r.tabel = t.tabel) then
      return next v_prefix || 'not registered'; continue;
    end if;
    select * into g from pg_temp.d_probe p where p.tabel = t.tabel;
    if cardinality(g.filterkolommen) is null or cardinality(g.filterkolommen) = 0
       or exists (select 1 from unnest(g.filterkolommen) a(k) group by a.k having a.k is null or count(*) > 1) then
      return next v_prefix || 'invalid filter registration'; continue;
    end if;
    foreach k in array g.filterkolommen loop
      if not coalesce(pg_temp.eff_recht(t.oid, p_rol, 'SELECT', k), false) then
        return next v_prefix || 'SELECT privilege on ' || coalesce(k, '<null>');
      end if;
    end loop;
    if exists (select 1 from pg_temp.d_probe_rij r where r.tabel = t.tabel and (
      nullif(btrim(r.rij), '') is null or nullif(btrim(r.reden), '') is null
      or r.verwacht is null or r.verwacht not in ('deleted', 'protected')
      or jsonb_typeof(r.waarden) is distinct from 'object')) then
      return next v_prefix || 'invalid row registration'; continue;
    end if;
    if exists (select 1 from pg_temp.d_probe_rij r where r.tabel = t.tabel and (
      not r.waarden ?& g.filterkolommen or (select count(*) from jsonb_object_keys(r.waarden)) <> cardinality(g.filterkolommen)
      or exists (select 1 from jsonb_each(r.waarden) e where e.value = 'null'::jsonb)))
      or exists (select 1 from pg_temp.d_probe_rij r where r.tabel = t.tabel group by r.rij having count(*) > 1)
      or exists (select 1 from pg_temp.d_probe_rij r where r.tabel = t.tabel group by r.waarden having count(*) > 1) then
      return next v_prefix || 'invalid row registration'; continue;
    end if;
    select count(*) into v_n from pg_temp.d_probe_rij r where r.tabel = t.tabel and r.verwacht = 'deleted';
    if v_n = 0 then return next v_prefix || 'no row expected deleted'; end if;
    if t.tabel = 'app.audit_log' and not exists (select 1 from pg_temp.d_probe_rij r
      where r.tabel = t.tabel and r.verwacht = 'protected') then
      return next v_prefix || 'protected boundary case missing';
    end if;
    if (select count(*) from pg_temp.d_uitvoering e where e.tabel = t.tabel) <> 1 then
      return next v_prefix || 'not run';
    else
      select * into u from pg_temp.d_uitvoering e where e.tabel = t.tabel;
      if p_rol <> 'app_definer' or u.foutcode is distinct from '00000' or nullif(btrim(u.stmt), '') is null then
        return next v_prefix || 'DELETE run: ' || coalesce(u.foutcode, 'missing');
      end if;
      if u.rijen is null or u.rijen < 1 or u.rijen <> v_n then
        return next v_prefix || format('rowcount %s expected %s', coalesce(u.rijen::text, 'null'), v_n);
      end if;
    end if;
    v_observatie := (select count(*) = 2 and count(*) filter (where o.moment = 'before') = 1
      and count(*) filter (where o.moment = 'after') = 1 and bool_and(coalesce(jsonb_typeof(o.rijen) = 'array', false))
      from pg_temp.d_observatie o where o.tabel = t.tabel);
    if not coalesce(v_observatie, false) then
      return next v_prefix || 'observation missing'; continue;
    end if;
    select o.rijen into v_voor from pg_temp.d_observatie o where o.tabel = t.tabel and o.moment = 'before';
    select o.rijen into v_na from pg_temp.d_observatie o where o.tabel = t.tabel and o.moment = 'after';
    for x in select * from pg_temp.d_probe_rij r where r.tabel = t.tabel loop
      select count(*) into v_voor_n from jsonb_array_elements(v_voor) e(v) where e.v @> x.waarden;
      select count(*) into v_na_n from jsonb_array_elements(v_na) e(v) where e.v @> x.waarden;
      v_uitkomst := pg_temp.d_uitkomst(t.tabel, x.rij);
      if v_voor_n <> 1 or v_na_n <> (case when x.verwacht = 'deleted' then 0 else 1 end)
         or v_uitkomst is distinct from (case when x.verwacht = 'protected' then 'unchanged' else x.verwacht end) then
        return next v_prefix || format('row %s: %s expected %s', x.rij, v_uitkomst, x.verwacht);
      end if;
    end loop;
  end loop;
end $$;

create function pg_temp.d_delete_probe(p_tabel text)
  returns table (rijen integer, foutcode text, melding text, stmt text) language plpgsql as $$
declare v_rel regclass; v_filter text[]; v_k text; v_type text; v_waarden text; v_predicaten text[] := '{}';
begin
  rijen := 0; stmt := '';
  begin
    select c.oid into v_rel from pg_catalog.pg_class c where pg_temp.qn(c.oid) = p_tabel
      and c.relkind in ('r', 'p') and c.relrowsecurity and c.relforcerowsecurity;
    if v_rel is null or (select count(*) from pg_temp.d_probe p where p.tabel = p_tabel) <> 1 then
      raise exception 'DELETE: invalid table or probe registration' using errcode = '22023';
    end if;
    select p.filterkolommen into v_filter from pg_temp.d_probe p where p.tabel = p_tabel;
    if cardinality(v_filter) is null or cardinality(v_filter) = 0
       or exists (select 1 from unnest(v_filter) a(k) group by a.k having a.k is null or count(*) > 1)
       or not exists (select 1 from pg_temp.d_probe_rij r where r.tabel = p_tabel) then
      raise exception 'DELETE: invalid filters or missing sample rows' using errcode = '22023';
    end if;
    if exists (select 1 from pg_temp.d_probe_rij r where r.tabel = p_tabel and jsonb_typeof(r.waarden) is distinct from 'object') then
      raise exception 'DELETE: invalid sample values' using errcode = '22023';
    end if;
    if exists (select 1 from pg_temp.d_probe_rij r where r.tabel = p_tabel and (
      not r.waarden ?& v_filter or (select count(*) from jsonb_object_keys(r.waarden)) <> cardinality(v_filter)
      or exists (select 1 from jsonb_each(r.waarden) e where e.value = 'null'::jsonb))) then
      raise exception 'DELETE: every sample row must fill every filter column' using errcode = '22023';
    end if;
    foreach v_k in array v_filter loop
      select pg_catalog.format_type(a.atttypid, a.atttypmod) into v_type from pg_catalog.pg_attribute a
        where a.attrelid = v_rel and a.attname = v_k and a.attnum > 0 and not a.attisdropped;
      if v_type is null then raise exception 'DELETE: onbekende filterkolom %', v_k using errcode = '22023'; end if;
      select string_agg(format('%L::%s', r.waarden ->> v_k, v_type), ', ' order by r.rij) into v_waarden
        from pg_temp.d_probe_rij r where r.tabel = p_tabel;
      v_predicaten := array_append(v_predicaten, format('%I in (%s)', v_k, v_waarden));
    end loop;
    stmt := format('delete from %s where %s', pg_temp.qn(v_rel), array_to_string(v_predicaten, ' and '));
    execute 'set local role app_definer';
    execute stmt;
    get diagnostics rijen = row_count;
    foutcode := '00000'; melding := 'DELETE uitgevoerd';
  exception when others then
    rijen := 0; foutcode := sqlstate; melding := 'DELETE: ' || sqlerrm;
  end;
  reset role;
  return next;
end $$;

-- =====================================================================================================================
-- 2. CONCRETE SUPPORT (do not change)
-- =====================================================================================================================
-- Runs SQL as a role; gives '00000' or 'sqlstate|message'; the error rolls back only this statement (as audit_log.sql).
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

create function pg_temp.qn(p_rel regclass) returns text language sql stable as $$
  select format('%I.%I', n.nspname, c.relname)
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where c.oid = p_rel
$$;

-- Diagnostic shape: per row 'match' (starts with the prefix) or 'vreemd:<line>'; empty when there are no rows.
create function pg_temp.herken(p_regels text[], p_prefix text) returns text[] language sql immutable as $$
  select coalesce(array_agg(case when x like p_prefix || '%' then 'match' else 'unexpected:' || x end order by x), '{}'::text[])
  from unnest(p_regels) x
$$;

-- True when there is at least one row and every row starts with the prefix.
create function pg_temp.rood(p_regels text[], p_prefix text) returns boolean language sql immutable as $$
  select coalesce(count(*) > 0 and bool_and(x like p_prefix || '%'), false) from unnest(p_regels) x
$$;

create function pg_temp.i_stand(p_rel regclass, p_rol text default 'app_authenticated') returns text[] language sql stable as $$
  select array(select x from pg_temp.i_kandidaten(p_rel, array[p_rol]) x order by x)
      || array(select x from pg_temp.i_overtredingen(p_rel, array[p_rol]) x order by x)
$$;

create function pg_temp.d_stand_s(p_rel regclass, p_rol text default 'app_definer') returns text[] language sql stable as $$
  select array(select x from pg_temp.d_kandidaten(p_rel, p_rol) x order by x)
      || array(select x from pg_temp.d_structuur(p_rel, p_rol) x order by x)
$$;

create function pg_temp.d_stand_t(p_rel regclass, p_rol text default 'app_definer') returns text[] language sql stable as $$
  select pg_temp.d_stand_s(p_rel, p_rol) || array(select x from pg_temp.d_gedrag(p_rel, p_rol) x order by x)
$$;

-- Glue: runs every registration with the insert probe and records the result (the run only counts here).
create function pg_temp.i_voer_uit(p_rel regclass default null) returns void language plpgsql as $$
declare r record;
begin
  for r in select * from pg_temp.i_registratie where p_rel is null or tabel = pg_temp.qn(p_rel) order by tabel, rol, kolom loop
    insert into pg_temp.i_uitvoering
      select r.tabel, r.rol, r.kolom, p.rijen, p.foutcode, p.melding
      from pg_temp.i_insert_probe(r.tabel::regclass, r.rol, r.invoer) p;
  end loop;
end $$;

-- Glue: runs the one delete and records rowcount and error.
create function pg_temp.d_voer_uit(p_tabel text) returns void language plpgsql as $$
begin
  insert into pg_temp.d_uitvoering
    select p_tabel, p.rijen, p.foutcode, p.melding, p.stmt from pg_temp.d_delete_probe(p_tabel) p;
end $$;

-- True for a table of the app: written as format('%I.%I') gives it, in public or app, and not a kit table.
create function pg_temp.own_table(p_name text) returns boolean language sql stable as $$
  select p_name not in (select table_name from kit_tables) and p_name in (
    select pg_temp.qn(c.oid) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'app') and c.relkind in ('r', 'p'))
$$;

-- Turns FORCE row level security on or off for the given tables.
create function pg_temp.set_force(p_rels regclass[], p_on boolean) returns void language plpgsql as $$
declare v_rel regclass;
begin
  foreach v_rel in array p_rels loop
    execute format('alter table %s %s row level security', v_rel, case when p_on then 'force' else 'no force' end);
  end loop;
end $$;

-- Snapshot of the COMPLETE stored rows (including ids) of all registered sample rows, per table; reads as the
-- caller (owner app_migrator with NO FORCE), identifies rows by the registered values.
create function pg_temp.snap_alle() returns jsonb language plpgsql as $$
declare r record; v_res jsonb := '{}'::jsonb; v_rows jsonb;
begin
  for r in select tabel from pg_temp.d_probe order by tabel loop
    execute format(
      $f$select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]'::jsonb) from %s t
         where exists (select 1 from pg_temp.d_probe_rij x where x.tabel = %L and to_jsonb(t) @> x.waarden)$f$,
      r.tabel::regclass, r.tabel) into v_rows;
    v_res := v_res || jsonb_build_object(r.tabel, v_rows);
  end loop;
  return v_res;
end $$;

-- Outcome of one sample row from the observations: missing (already gone before), deleted, unchanged or changed.
create function pg_temp.d_uitkomst(p_tabel text, p_rij text) returns text language sql stable as $$
  with w as (select waarden from pg_temp.d_probe_rij where tabel = p_tabel and rij = p_rij),
  voor as (select e.v from pg_temp.d_observatie o, w, jsonb_array_elements(o.rijen) as e (v)
           where o.moment = 'before' and o.tabel = p_tabel and e.v @> w.waarden),
  na as (select e.v from pg_temp.d_observatie o, w, jsonb_array_elements(o.rijen) as e (v)
         where o.moment = 'after' and o.tabel = p_tabel and e.v @> w.waarden)
  select case when not exists (select 1 from voor) then 'missing'
              when not exists (select 1 from na) then 'deleted'
              when (select v from na limit 1) = (select v from voor limit 1) then 'unchanged'
              else 'changed' end
$$;

-- True when all registered D tables exist, have RLS on and are forced.
create function pg_temp.force_alle() returns boolean language sql stable as $$
  select coalesce(count(*) = (select count(*) from pg_temp.d_probe) and bool_and(c.relrowsecurity and c.relforcerowsecurity), false)
  from pg_catalog.pg_class c where c.oid in (select tabel::regclass::oid from pg_temp.d_probe)
$$;

-- D fixture (owner app_migrator): table (id, v) with RLS, optional FORCE, grants to app_definer and numbered policies.
create function pg_temp.maak_d(p_naam text, p_force boolean, p_grants text, p_policies text[]) returns void language plpgsql as $$
declare i integer;
begin
  execute format('create table sbf_fx.%I (id integer primary key, v text)', p_naam);
  execute format('alter table sbf_fx.%I enable row level security', p_naam);
  if p_force then execute format('alter table sbf_fx.%I force row level security', p_naam); end if;
  if p_grants <> '' then execute format('grant %s on sbf_fx.%I to app_definer', p_grants, p_naam); end if;
  for i in 1 .. coalesce(cardinality(p_policies), 0) loop
    execute format('create policy %I on sbf_fx.%I %s', 'p' || i, p_naam, p_policies[i]);
  end loop;
end $$;

-- I fixture (owner app_migrator): (a, b not null [extra], c) with only an insert grant on a.
create function pg_temp.maak_t(p_naam text, p_extra text) returns void language plpgsql as $$
begin
  execute format('create table sbf_fx.%I (a integer, b text not null %s, c text)', p_naam, p_extra);
  execute format('grant insert (a) on sbf_fx.%I to app_authenticated', p_naam);
end $$;

-- File-shaped fixture: id by the database, storage_key generated, status default pending without an insert grant.
create function pg_temp.maak_bestand(p_naam text, p_key_expr text, p_status_default text, p_update_grant boolean)
  returns void language plpgsql as $$
begin
  execute format($f$create table sbf_fx.%I (
      id uuid primary key default gen_random_uuid(),
      naam text not null,
      storage_key text generated always as (%s) stored not null,
      status text not null %s check (status in ('pending', 'ready')))$f$, p_naam, p_key_expr, p_status_default);
  execute format('grant select on sbf_fx.%I to app_authenticated', p_naam);
  execute format('grant insert (naam) on sbf_fx.%I to app_authenticated', p_naam);
  if p_update_grant then execute format('grant update (status) on sbf_fx.%I to app_authenticated', p_naam); end if;
end $$;

-- The whole file operation under app_authenticated; returns the first failed step, empty = succeeded.
create function pg_temp.bestand_probe(p_tabel text) returns text[] language plpgsql as $$
declare v_res text; v_id text; v_key text; v_status text; v_n integer; v_totaal integer;
begin
  v_res := pg_temp.query_as('app_authenticated',
    format($q$insert into sbf_fx.%I (naam) values ('rapport.pdf') returning id::text$q$, p_tabel));
  if v_res is null or v_res like 'ERROR %' then return array['insert:' || coalesce(substr(v_res, 7), 'null')]; end if;
  v_id := v_res;
  execute format('select storage_key, status from sbf_fx.%I where id = %L::uuid', p_tabel, v_id) into v_key, v_status;
  if v_key is distinct from 'files/' || v_id then return array['sleutel']; end if;
  if v_status is distinct from 'pending' then return array['status:' || coalesce(v_status, 'null')]; end if;
  v_res := pg_temp.try_as('app_authenticated',
    format($q$update sbf_fx.%I set status = 'ready' where id = %L::uuid$q$, p_tabel, v_id));
  if v_res <> '00000' then return array['update:' || left(v_res, 5)]; end if;
  execute format('select count(*) filter (where status = ''ready''), count(*) from sbf_fx.%I', p_tabel) into v_n, v_totaal;
  if v_n <> 1 or v_totaal <> 1 then return array['update-rijen:' || v_n || '/' || v_totaal]; end if;
  return '{}'::text[];
end $$;

-- Stamp of everything this test may not change in public and app: relations, privileges, policies, triggers and
-- memberships (proof that cleanup restores the starting state).
create function pg_temp.catalogus_stempel() returns text language sql stable as $$
  select md5(concat_ws('#',
    (select coalesce(string_agg(s, ',' order by s), '') from (
       select format('%s:%s:%s:%s:%s', c.oid::regclass, c.relacl, c.relrowsecurity, c.relforcerowsecurity, c.relkind) as s
       from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'app')) q),
    (select coalesce(string_agg(s, ',' order by s), '') from (
       select format('%s.%s:%s', a.attrelid::regclass, a.attname, a.attacl) as s
       from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid
         join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname in ('public', 'app') and a.attacl is not null) q),
    (select coalesce(string_agg(s, ',' order by s), '') from (
       select format('%s:%s:%s:%s:%s:%s', p.polrelid::regclass, p.polname, p.polcmd, p.polpermissive, p.polroles,
                     pg_get_expr(p.polqual, p.polrelid)) as s
       from pg_catalog.pg_policy p) q),
    (select coalesce(string_agg(s, ',' order by s), '') from (
       select format('%s:%s:%s:%s', t.tgrelid::regclass, t.tgname, t.tgenabled, t.tgtype) as s
       from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid = t.tgrelid
         join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where not t.tgisinternal and n.nspname in ('public', 'app')) q),
    (select coalesce(string_agg(s, ',' order by s), '') from (
       select format('%s:%s:%s:%s', m.roleid::regrole, m.member::regrole, m.inherit_option, m.set_option) as s
       from pg_catalog.pg_auth_members m) q)))
$$;

-- The account of the sample rows (section 9) and of the insert registrations of an app.
insert into better_auth."user" (id, name, email, "emailVerified")
  values ('sbf-files', 'Writability', 'sbf-files@test.local', true);

-- Rows of the app: a row for a kit table, or for a name that is no own table, is refused and not added. The insert
-- registrations run here, because the first I gate below already demands zero violations.
select is(
  array(
    select v.regel from (
      select format('app_i_registratie: %s', tabel) from app_i_registratie where not pg_temp.own_table(tabel)
      union select format('app_d_probe: %s', tabel) from app_d_probe where not pg_temp.own_table(tabel)
      union select format('app_d_probe_rij: %s', tabel) from app_d_probe_rij where not pg_temp.own_table(tabel)
      union select format('app_d_probe_rij without a row in app_d_probe: %s', tabel) from app_d_probe_rij
        where pg_temp.own_table(tabel) and tabel not in (select tabel from app_d_probe)
    ) v (regel) order by 1
  ),
  '{}'::text[],
  'db/tests/app/writability.psql names only own tables, written as format(''%I.%I'') gives them, each sample row with a probe'
);
delete from app_i_registratie where not pg_temp.own_table(tabel);
delete from app_d_probe where not pg_temp.own_table(tabel);
delete from app_d_probe_rij where not pg_temp.own_table(tabel);
insert into pg_temp.i_registratie select * from app_i_registratie;
insert into pg_temp.d_probe select * from app_d_probe;
insert into pg_temp.d_probe_rij select * from app_d_probe_rij;
do $$ begin perform pg_temp.i_voer_uit(); end $$;
-- Deferred constraints of own tables are checked now, because ALTER TABLE in section 9 refuses pending trigger events.
-- Then deferred again, so sample rows that refer to each other can still be inserted there.
set constraints all immediate;
set constraints all deferred;

-- =====================================================================================================================
-- 3. The real gate before the fixtures (AC-8: real gate, before and after cleanup)
-- =====================================================================================================================
select is(
  array(select x from pg_temp.i_kandidaten() x
        where x in ('app.audit_log|app_definer', 'app.rate_limits|app_definer', 'public.user_roles|app_definer') order by x),
  array['app.audit_log|app_definer', 'app.rate_limits|app_definer', 'public.user_roles|app_definer'],
  'database-checks/AC-1: I discovers the tables in public/app with effective INSERT for app_definer (column grants count)'
);
select is(
  array(select x from pg_temp.i_overtredingen() x order by x), '{}'::text[],
  'database-checks/AC-1: the real I gate is green (no mandatory insert field without a source in public/app)'
);
select is(
  array(select x from pg_temp.d_kandidaten() x order by x),
  array(select v.x from (
    select unnest(array['app.audit_log|app_definer', 'app.file_deletions|app_definer', 'app.mail_outbox|app_definer',
      'app.one_time_use|app_definer', 'app.rate_limits|app_definer', 'app.roles|app_definer', 'public.files|app_definer'])
    union all select tabel || '|app_definer' from app_d_probe) v (x) order by x),
  'database-checks/AC-6: D discovers exactly app.audit_log, app.file_deletions, app.mail_outbox, app.one_time_use, app.rate_limits, app.roles and public.files (FORCE RLS, DELETE, permissive DELETE/ALL policy)'
);
select is(
  array(select x from pg_temp.d_structuur() x order by x), '{}'::text[],
  'database-checks/AC-5: the real D structure gate is green (every D table has a permissive SELECT/ALL policy)'
);

select pg_temp.catalogus_stempel() as stempel_voor \gset

-- Fixture schema: only this new schema gets privileges for the existing roles; nothing in public or app is touched.
create schema sbf_fx;
grant usage, create on schema sbf_fx to app_authenticated;
grant usage on schema sbf_fx to app_definer;

-- =====================================================================================================================
-- 4. AC-1: mandatory insert field without a source is red
-- =====================================================================================================================
create table sbf_fx.i_bad (a integer, b text not null);
grant insert (a) on sbf_fx.i_bad to app_authenticated;
create table sbf_fx.i_nullable (a integer, b text);
grant insert (a) on sbf_fx.i_nullable to app_authenticated;
create table sbf_fx.i_noinsert (a integer, b text not null);
grant select on sbf_fx.i_noinsert to app_authenticated;
create table sbf_fx.i_upd (a integer, b text not null);
grant insert (a), update (b) on sbf_fx.i_upd to app_authenticated;

select is(
  pg_temp.herken(array(select x from pg_temp.i_overtredingen('sbf_fx.i_bad'::regclass, array['app_authenticated']) x),
                 'I|sbf_fx.i_bad|app_authenticated|b'),
  array['match'],
  'database-checks/AC-1: INSERT privilege, NOT NULL column b without a source: exactly one row with check, table, role and column'
);
select is(
  pg_temp.i_stand('sbf_fx.i_nullable'::regclass), array['sbf_fx.i_nullable|app_authenticated'],
  'database-checks/AC-1: a nullable column without a source gives no error (table still discovered)'
);
select is(
  pg_temp.i_stand('sbf_fx.i_noinsert'::regclass), '{}'::text[],
  'database-checks/AC-1: a table without an effective insert privilege gives no insert obligation and no candidate'
);
select is(
  pg_temp.herken(array(select x from pg_temp.i_overtredingen('sbf_fx.i_upd'::regclass, array['app_authenticated']) x),
                 'I|sbf_fx.i_upd|app_authenticated|b'),
  array['match'],
  'database-checks/AC-1: UPDATE privilege on the column does not repair the missing insert source'
);

-- =====================================================================================================================
-- 5. AC-2: every source passes, effective privileges (PUBLIC, inherited) and SET-only
-- =====================================================================================================================
create table sbf_fx.i_colgrant (a integer, b text not null);
grant insert (a, b) on sbf_fx.i_colgrant to app_authenticated;
create table sbf_fx.i_tabgrant (a integer, b text not null);
grant insert on sbf_fx.i_tabgrant to app_authenticated;
create table sbf_fx.i_default (a integer, b text not null default 'x');
grant insert (a) on sbf_fx.i_default to app_authenticated;
create table sbf_fx.i_identity (a integer, b integer generated always as identity);
grant insert (a) on sbf_fx.i_identity to app_authenticated;
create table sbf_fx.i_generated (a integer, b integer generated always as (a * 2) stored not null);
grant insert (a) on sbf_fx.i_generated to app_authenticated;

select is(pg_temp.i_stand('sbf_fx.i_colgrant'::regclass), array['sbf_fx.i_colgrant|app_authenticated'],
  'database-checks/AC-2: an effective column insert privilege is a source');
select is(pg_temp.i_stand('sbf_fx.i_tabgrant'::regclass), array['sbf_fx.i_tabgrant|app_authenticated'],
  'database-checks/AC-2: an effective table insert privilege is a source');
select is(pg_temp.i_stand('sbf_fx.i_default'::regclass), array['sbf_fx.i_default|app_authenticated'],
  'database-checks/AC-2: a default in pg_attrdef is a source');
select is(pg_temp.i_stand('sbf_fx.i_identity'::regclass), array['sbf_fx.i_identity|app_authenticated'],
  'database-checks/AC-2: an identity column is a source');
select is(pg_temp.i_stand('sbf_fx.i_generated'::regclass), array['sbf_fx.i_generated|app_authenticated'],
  'database-checks/AC-2: a generated column is a source');

create table sbf_fx.i_public (a integer, b text not null);
grant insert (b) on sbf_fx.i_public to public;
create table sbf_fx.i_set (a integer, b text not null);
grant insert on sbf_fx.i_set to app_authenticated;
set local role app_authenticated;
create table sbf_fx.i_erf (a integer, b text not null);
reset role;

select is(pg_temp.eff_recht('sbf_fx.i_public'::regclass, 'app_authenticated', 'INSERT', 'b'), true,
  'database-checks/AC-2: a privilege for PUBLIC counts as an effective column privilege for app_authenticated');
select is(pg_temp.eff_recht('sbf_fx.i_public'::regclass, 'app_authenticated', 'INSERT', 'a'), false,
  'database-checks/AC-2: PUBLIC on column b gives no privilege on column a');
select is(pg_temp.eff_recht('sbf_fx.i_set'::regclass, 'app_authenticated', 'INSERT'), true,
  'database-checks/AC-2: app_authenticated has the table grant itself (positive control)');
select is(pg_temp.eff_recht('sbf_fx.i_set'::regclass, 'api_user', 'INSERT'), false,
  'database-checks/AC-2: api_user has app_authenticated only through SET: no inherited insert privilege');
select is(pg_temp.eff_recht('sbf_fx.i_erf'::regclass, 'app_migrator', 'INSERT'), false,
  'database-checks/AC-2: app_migrator may only SET to app_authenticated (owner of i_erf): no owner privileges inherited');
set local role app_authenticated;
grant insert on sbf_fx.i_erf to app_definer;
reset role;
select is(pg_temp.eff_recht('sbf_fx.i_erf'::regclass, 'app_migrator', 'INSERT'), true,
  'database-checks/AC-2: a grant to app_definer gives app_migrator (INHERIT) an inherited insert privilege');
set local role app_authenticated;
revoke insert on sbf_fx.i_erf from app_definer;
reset role;
select is(pg_temp.eff_recht('sbf_fx.i_erf'::regclass, 'app_migrator', 'INSERT'), false,
  'database-checks/AC-2: after the revoke the inherited insert privilege is gone');

-- =====================================================================================================================
-- 6. AC-3: trigger exception only via a valid registration with a run insert of exactly one row
-- =====================================================================================================================
create function sbf_fx.vul_b() returns trigger language plpgsql as $$ begin new.b := 'from trigger'; return new; end $$;
create function sbf_fx.sla_over() returns trigger language plpgsql as $$ begin return null; end $$;
create function sbf_fx.vul_c() returns trigger language plpgsql as $$ begin new.c := 'other column'; return new; end $$;

select pg_temp.maak_t('t_unreg', '');
create trigger vul before insert on sbf_fx.t_unreg for each row execute function sbf_fx.vul_b();
select pg_temp.maak_t('t_ok', '');
create trigger vul before insert on sbf_fx.t_ok for each row execute function sbf_fx.vul_b();
select pg_temp.maak_t('t_skip', '');
create trigger vul before insert on sbf_fx.t_skip for each row execute function sbf_fx.sla_over();
select pg_temp.maak_t('t_notassign', '');
create trigger vul before insert on sbf_fx.t_notassign for each row execute function sbf_fx.vul_c();
select pg_temp.maak_t('t_disabled', '');
create trigger vul before insert on sbf_fx.t_disabled for each row execute function sbf_fx.vul_b();
alter table sbf_fx.t_disabled disable trigger vul;
select pg_temp.maak_t('t_event', '');
create trigger vul before update on sbf_fx.t_event for each row execute function sbf_fx.vul_b();
select pg_temp.maak_t('t_reden', '');
select pg_temp.maak_t('t_dup', '');
create trigger vul before insert on sbf_fx.t_dup for each row execute function sbf_fx.vul_b();
select pg_temp.maak_t('t_api', '');
create trigger vul before insert on sbf_fx.t_api for each row execute function sbf_fx.vul_b();
grant insert (a) on sbf_fx.t_api to api_user;
select pg_temp.maak_t('t_notneeded', $$default 'x'$$);

insert into pg_temp.i_registratie values
  ('sbf_fx.t_ok', 'app_authenticated', 'b', '{"a": 1}', 'trigger vul_b sets b on insert'),
  ('sbf_fx.t_skip', 'app_authenticated', 'b', '{"a": 1}', 'trigger skips the insert'),
  ('sbf_fx.t_notassign', 'app_authenticated', 'b', '{"a": 1}', 'trigger fills only column c'),
  ('sbf_fx.t_disabled', 'app_authenticated', 'b', '{"a": 1}', 'trigger is disabled'),
  ('sbf_fx.t_event', 'app_authenticated', 'b', '{"a": 1}', 'trigger for another event'),
  ('sbf_fx.t_reden', 'app_authenticated', 'b', '{"a": 1}', 'only a reason, no trigger'),
  ('sbf_fx.t_dup', 'app_authenticated', 'b', '{"a": 1}', 'trigger vul_b sets b on insert'),
  ('sbf_fx.t_dup', 'app_authenticated', 'b', '{"a": 1}', 'duplicate registration'),
  ('sbf_fx.t_api', 'api_user', 'b', '{"a": 1}', 'api_user is not reachable from app_migrator through SET'),
  ('sbf_fx.t_notneeded', 'app_authenticated', 'b', '{"a": 1}', 'source already exists: registration no longer needed');
do $$
declare t text;
begin
  foreach t in array array['t_ok', 't_skip', 't_notassign', 't_disabled', 't_event', 't_reden', 't_dup', 't_api', 't_notneeded'] loop
    perform pg_temp.i_voer_uit(format('sbf_fx.%I', t)::regclass);
  end loop;
end $$;

select is(
  pg_temp.herken(array(select x from pg_temp.i_overtredingen('sbf_fx.t_unreg'::regclass, array['app_authenticated']) x),
                 'I|sbf_fx.t_unreg|app_authenticated|b'),
  array['match'],
  'database-checks/AC-3: a BEFORE INSERT ROW trigger without a registration does not make the missing source green'
);
select is(
  (select array_agg(rijen) from pg_temp.i_uitvoering where tabel = 'sbf_fx.t_ok'), array[1],
  'database-checks/AC-3: the registered helper insert on t_ok inserts exactly one row'
);
select is(
  (select array_agg(b) from sbf_fx.t_ok), array['from trigger'],
  'database-checks/AC-3: the inserted row holds the value the trigger set for the NOT NULL column'
);
select is(
  pg_temp.i_stand('sbf_fx.t_ok'::regclass), array['sbf_fx.t_ok|app_authenticated'],
  'database-checks/AC-3: valid registration + active trigger + run insert with one row: I is green (table still discovered)'
);
-- AC-3: the pg_trigger check is independent of the run evidence (the run with rows = 1 still exists).
alter table sbf_fx.t_ok disable trigger vul;
select ok(
  pg_temp.rood(array(select x from pg_temp.i_overtredingen('sbf_fx.t_ok'::regclass, array['app_authenticated']) x
                     where x like 'I|sbf_fx.t_ok|app_authenticated|b%'),
               'I|sbf_fx.t_ok|app_authenticated|b')
  and exists (select 1 from pg_temp.i_uitvoering where tabel = 'sbf_fx.t_ok' and rol = 'app_authenticated' and kolom = 'b' and rijen = 1),
  'database-checks/AC-3: a disabled trigger makes t_ok red while the successful run (rijen = 1) still exists'
);
alter table sbf_fx.t_ok enable trigger vul;
select is(
  pg_temp.i_stand('sbf_fx.t_ok'::regclass), array['sbf_fx.t_ok|app_authenticated'],
  'database-checks/AC-3: after enabling the trigger again t_ok is green again (existing evidence unchanged)'
);
select ok(
  pg_temp.rood(array(select x from pg_temp.i_overtredingen('sbf_fx.t_skip'::regclass, array['app_authenticated']) x),
               'I|sbf_fx.t_skip|app_authenticated|b'),
  'database-checks/AC-3: a trigger that skips the insert (zero rows) is red'
);
select ok(
  pg_temp.rood(array(select x from pg_temp.i_overtredingen('sbf_fx.t_notassign'::regclass, array['app_authenticated']) x),
               'I|sbf_fx.t_notassign|app_authenticated|b'),
  'database-checks/AC-3: a trigger without an assignment to the mandatory column (fills only another field) is red'
);
select ok(
  pg_temp.rood(array(select x from pg_temp.i_overtredingen('sbf_fx.t_disabled'::regclass, array['app_authenticated']) x),
               'I|sbf_fx.t_disabled|app_authenticated|b'),
  'database-checks/AC-3: a disabled trigger is red'
);
select ok(
  pg_temp.rood(array(select x from pg_temp.i_overtredingen('sbf_fx.t_event'::regclass, array['app_authenticated']) x),
               'I|sbf_fx.t_event|app_authenticated|b'),
  'database-checks/AC-3: a trigger for an event other than BEFORE INSERT is red'
);
select ok(
  pg_temp.rood(array(select x from pg_temp.i_overtredingen('sbf_fx.t_reden'::regclass, array['app_authenticated']) x),
               'I|sbf_fx.t_reden|app_authenticated|b'),
  'database-checks/AC-3: registering only a reason (no trigger) cannot lift the error'
);
select ok(
  pg_temp.rood(array(select x from pg_temp.i_overtredingen('sbf_fx.t_dup'::regclass, array['app_authenticated']) x),
               'I|sbf_fx.t_dup|app_authenticated|b'),
  'database-checks/AC-3: a duplicate registration (table, role, column) is red'
);
select ok(
  pg_temp.rood(array(select x from pg_temp.i_overtredingen('sbf_fx.t_api'::regclass, array['api_user']) x),
               'I|sbf_fx.t_api|api_user|b'),
  'database-checks/AC-3: an unusable registration (role not reachable through SET, insert cannot run) is red'
);
select ok(
  pg_temp.rood(array(select x from pg_temp.i_overtredingen('sbf_fx.t_notneeded'::regclass, array['app_authenticated']) x),
               'I|sbf_fx.t_notneeded|app_authenticated|b'),
  'database-checks/AC-3: a registration for a column that already has a source (no longer needed) is red'
);

-- =====================================================================================================================
-- 7. AC-4: file-shaped regression (id by the database, key generated, status pending, authorised update to ready)
-- =====================================================================================================================
select pg_temp.maak_bestand('bestand_goed', $$'files/' || id::text$$, $$default 'pending'$$, true);
select pg_temp.maak_bestand('bestand_geen_default', $$'files/' || id::text$$, '', true);
select pg_temp.maak_bestand('bestand_geen_update', $$'files/' || id::text$$, $$default 'pending'$$, false);
select pg_temp.maak_bestand('bestand_fout_sleutel', $$'files/' || naam$$, $$default 'pending'$$, true);
select pg_temp.maak_bestand('bestand_nulldef', $$'files/' || id::text$$, $$default nullif('x', 'x')$$, true);

select is(pg_temp.bestand_probe('bestand_goed'), '{}'::text[],
  'database-checks/AC-4: id and key by the database, status pending, an authorised update gives one ready row (stored values checked)');
select is(pg_temp.i_stand('sbf_fx.bestand_goed'::regclass), array['sbf_fx.bestand_goed|app_authenticated'],
  'database-checks/AC-4: I is green for the file-shaped table (id default, storage_key generated, status default, insert grant on the name column)');
select is(pg_temp.bestand_probe('bestand_geen_default'), array['insert:23502'],
  'database-checks/AC-4: without a status default the real insert fails (23502)');
select is(
  pg_temp.herken(array(select x from pg_temp.i_overtredingen('sbf_fx.bestand_geen_default'::regclass, array['app_authenticated']) x),
                 'I|sbf_fx.bestand_geen_default|app_authenticated|status'),
  array['match'],
  'database-checks/AC-4: without a status default I fails too (status has no insert grant and no default)');
select is(pg_temp.bestand_probe('bestand_geen_update'), array['update:42501'],
  'database-checks/AC-4: without an update grant on status the status update to ready fails (42501)');
select is(pg_temp.bestand_probe('bestand_fout_sleutel'), array['sleutel'],
  'database-checks/AC-4: a wrong key derivation fails on the actually stored storage_key');
select is(pg_temp.bestand_probe('bestand_nulldef'), array['insert:23502'],
  'database-checks/AC-4: a default that yields NULL fails the real insert (23502)');
select is(
  (select foutcode from pg_temp.i_insert_probe('sbf_fx.bestand_nulldef'::regclass, 'app_authenticated', '{"naam": "x"}')), '23502',
  'database-checks/AC-4: the insert probe reports the NOT NULL error of the NULL default (no valid run)');
select is(pg_temp.i_stand('sbf_fx.bestand_nulldef'::regclass), array['sbf_fx.bestand_nulldef|app_authenticated'],
  'database-checks/AC-4: the NULL default is structurally a source: I stays green, only the real insert proves the failure');

-- =====================================================================================================================
-- 8. AC-5 and AC-6: D structure and applicability of policies (role app_definer; inherited via app_migrator)
-- =====================================================================================================================
select pg_temp.maak_d('d_nosel', true, 'delete', array['for delete to app_definer using (true)']);
select pg_temp.maak_d('d_grantonly', true, 'select, delete', array['for delete to app_definer using (true)']);
select pg_temp.maak_d('d_restr', true, 'select, delete',
  array['for delete to app_definer using (true)', 'as restrictive for select to app_definer using (true)']);
select pg_temp.maak_d('d_sel_ok', true, 'select, delete',
  array['for delete to app_definer using (true)', 'for select to app_definer using (true)']);
select pg_temp.maak_d('d_all_ok', true, 'select, delete', array['for all to app_definer using (true) with check (true)']);
select pg_temp.maak_d('d_noforce', false, 'select, delete',
  array['for delete to app_definer using (true)', 'for select to app_definer using (true)']);
select pg_temp.maak_d('d_nodelgrant', true, 'select',
  array['for delete to app_definer using (true)', 'for select to app_definer using (true)']);
select pg_temp.maak_d('d_restrdel', true, 'select, delete',
  array['as restrictive for delete to app_definer using (true)', 'for select to app_definer using (true)']);
select pg_temp.maak_d('d_nietrol', true, 'select, delete',
  array['for delete to app_definer using (true)', 'for select to app_authenticated using (true)']);
select pg_temp.maak_d('d_public_sel', true, 'select, delete',
  array['for delete to app_definer using (true)', 'for select to public using (true)']);
select pg_temp.maak_d('d_erf_ok', true, 'select, delete',
  array['for delete to app_definer using (true)', 'for select to app_definer using (true)']);
select pg_temp.maak_d('d_erf_set', true, 'select, delete',
  array['for delete to app_definer using (true)', 'for select to app_authenticated using (true)']);
select pg_temp.maak_d('d_erf_public', true, 'select, delete',
  array['for delete to public using (true)', 'for select to public using (true)']);
select pg_temp.maak_d('d_erf_delset', true, 'select, delete',
  array['for delete to app_authenticated using (true)', 'for select to app_definer using (true)']);

select is(
  pg_temp.herken(array(select x from pg_temp.d_structuur('sbf_fx.d_nosel'::regclass) x), 'D|sbf_fx.d_nosel|app_definer|'),
  array['match'],
  'database-checks/AC-5: FORCE RLS, DELETE grant and permissive DELETE policy without a SELECT/ALL policy: D is red with table and role');
select is(
  pg_temp.herken(array(select x from pg_temp.d_structuur('sbf_fx.d_grantonly'::regclass) x), 'D|sbf_fx.d_grantonly|app_definer|'),
  array['match'],
  'database-checks/AC-5: a SELECT grant alone (without a SELECT policy) does not change the outcome');
select is(
  pg_temp.herken(array(select x from pg_temp.d_structuur('sbf_fx.d_restr'::regclass) x), 'D|sbf_fx.d_restr|app_definer|'),
  array['match'],
  'database-checks/AC-5: only a restrictive SELECT policy gives no access and does not suffice');
select is(pg_temp.d_stand_s('sbf_fx.d_sel_ok'::regclass), array['sbf_fx.d_sel_ok|app_definer'],
  'database-checks/AC-5: a permissive SELECT policy beside the DELETE policy passes the structure check (table discovered)');
select is(pg_temp.d_stand_s('sbf_fx.d_all_ok'::regclass), array['sbf_fx.d_all_ok|app_definer'],
  'database-checks/AC-5: a permissive ALL policy counts on both sides and passes');
select is(array(select x from pg_temp.d_kandidaten('sbf_fx.d_noforce'::regclass) x), '{}'::text[],
  'database-checks/AC-6: a table with RLS on but not forced is no D candidate');
select is(array(select x from pg_temp.d_kandidaten('sbf_fx.d_nodelgrant'::regclass) x), '{}'::text[],
  'database-checks/AC-6: without an effective DELETE privilege for app_definer a table is no D candidate');
select is(array(select x from pg_temp.d_kandidaten('sbf_fx.d_restrdel'::regclass) x), '{}'::text[],
  'database-checks/AC-6: only a restrictive DELETE policy gives no D candidate');
select is(
  pg_temp.herken(array(select x from pg_temp.d_structuur('sbf_fx.d_nietrol'::regclass) x), 'D|sbf_fx.d_nietrol|app_definer|'),
  array['match'],
  'database-checks/AC-6: a SELECT policy only for a role that does not apply (app_authenticated) does not count');
select is(pg_temp.d_stand_s('sbf_fx.d_public_sel'::regclass), array['sbf_fx.d_public_sel|app_definer'],
  'database-checks/AC-6: a SELECT policy for PUBLIC (polroles holds 0) applies');
select is(pg_temp.d_stand_s('sbf_fx.d_erf_ok'::regclass, 'app_migrator'), array['sbf_fx.d_erf_ok|app_migrator'],
  'database-checks/AC-6: policies for app_definer apply to app_migrator, which really inherits app_definer (USAGE)');
select is(
  pg_temp.herken(array(select x from pg_temp.d_structuur('sbf_fx.d_erf_set'::regclass, 'app_migrator') x),
                 'D|sbf_fx.d_erf_set|app_migrator|'),
  array['match'],
  'database-checks/AC-6: a SELECT policy for app_authenticated does not count for app_migrator (only SET, no inherited privilege)');
select is(pg_temp.d_stand_s('sbf_fx.d_erf_public'::regclass, 'app_migrator'), array['sbf_fx.d_erf_public|app_migrator'],
  'database-checks/AC-6: DELETE and SELECT policies for PUBLIC apply to an heir too');
select is(array(select x from pg_temp.d_kandidaten('sbf_fx.d_erf_delset'::regclass, 'app_migrator') x), '{}'::text[],
  'database-checks/AC-6: a DELETE policy only for a SET-only role does not make app_migrator a D candidate');

-- =====================================================================================================================
-- 9. D behaviour probes: real deletes as app_definer, observation as owner (AC-6, AC-7, AC-9)
-- =====================================================================================================================
-- Sample rows of the app, first: FORCE off for every own table that has it, so a parent table without a probe of its
-- own can get a row too; deferred constraints are checked now, because ALTER TABLE refuses pending trigger events.
create temp table forced_tables as
  select c.oid::regclass as rel from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'app') and c.relkind in ('r', 'p') and c.relforcerowsecurity
    and pg_temp.qn(c.oid) not in (select table_name from kit_tables);
do $$ begin perform pg_temp.set_force(array(select rel from forced_tables), false); end $$;
\ir app/writability-rows.psql
set constraints all immediate;
do $$ begin perform pg_temp.set_force(array(select rel from forced_tables), true); end $$;

-- Sample rows for the real tables. app.audit_log: an expired row and a row still to keep that both match the WHERE
-- (id and at); app.rate_limits: an expired window and a running window, both on key.
with oud as (
  insert into app.audit_log (at, action, request_id)
  values (now() - interval '2 years', 'sbf.old', 'sbf-old') returning id, at
), nieuw as (
  insert into app.audit_log (at, action, request_id)
  values (now() - interval '1 day', 'sbf.new', 'sbf-new') returning id, at
)
insert into pg_temp.d_probe_rij
  select 'app.audit_log', 'old', jsonb_build_object('id', id, 'at', at), 'deleted', 'older than the period of 1 year' from oud
  union all
  select 'app.audit_log', 'new', jsonb_build_object('id', id, 'at', at), 'protected', 'within the period: policy audit_log_definer_delete' from nieuw;
insert into pg_temp.d_probe values ('app.audit_log', array['id', 'at']);

insert into app.rate_limits (key, window_start, hits) values
  ('sbf:old', now() - interval '1 hour', 1), ('sbf:new', now(), 1);
insert into pg_temp.d_probe values ('app.rate_limits', array['key']);
insert into pg_temp.d_probe_rij values
  ('app.rate_limits', 'old', '{"key": "sbf:old"}', 'deleted', 'window older than the period of 60 seconds'),
  ('app.rate_limits', 'new', '{"key": "sbf:new"}', 'protected', 'running window: restrictive policy rate_limits_definer_delete_expired');

-- app.one_time_use (ADR 0075): an expired and a valid claim, both on key.
insert into app.one_time_use (key, expires_at) values
  ('sbf:old', now() - interval '1 hour'), ('sbf:new', now() + interval '1 hour');
insert into pg_temp.d_probe values ('app.one_time_use', array['key']);
insert into pg_temp.d_probe_rij values
  ('app.one_time_use', 'old', '{"key": "sbf:old"}', 'deleted', 'claim expired (period 0 seconds after expires_at)'),
  ('app.one_time_use', 'new', '{"key": "sbf:new"}', 'protected', 'valid claim: restrictive policy one_time_use_definer_delete_expired');

-- Role registry (spec rollenregister, ADR 0092): a role without holders may go, a base role never.
select app.register_role('sbf_old', false);
insert into pg_temp.d_probe values ('app.roles', array['name']);
insert into pg_temp.d_probe_rij values
  ('app.roles', 'old', '{"name": "sbf_old"}', 'deleted', 'test role without holders'),
  ('app.roles', 'base', '{"name": "admin"}', 'protected', 'base role: policy roles_definer_delete excludes user and admin');

-- File storage (spec bestandsopslag, deel B): public.files has a definer delete only for expired pending rows (policy
-- files_definer_delete_expired); a running upload and a ready row are protected. The sample rows are inserted as owner
-- with FORCE off for a while (app_definer has no insert policy on public.files); then FORCE is on again. The delete
-- as app_definer fires the trigger files_enqueue_deletion, which puts a key files/<id> in app.file_deletions; that
-- extra row falls outside the registered sample rows (other key). app.file_deletions is a deliberately open queue.
alter table public.files no force row level security;
with oud as (
  insert into public.files (owner_id, filename, content_type, size_bytes, status, upload_expires_at)
  values ('sbf-files', 'sbf-old.pdf', 'application/pdf', 1, 'pending', now() - interval '1 day') returning id
), lopend as (
  insert into public.files (owner_id, filename, content_type, size_bytes, status, upload_expires_at)
  values ('sbf-files', 'sbf-running.pdf', 'application/pdf', 1, 'pending', now() + interval '1 day') returning id
), klaar as (
  insert into public.files (owner_id, filename, content_type, size_bytes, status, completed_at)
  values ('sbf-files', 'sbf-ready.pdf', 'application/pdf', 1, 'ready', now()) returning id
)
insert into pg_temp.d_probe_rij
  select 'public.files', 'old', jsonb_build_object('id', id), 'deleted', 'unfinished upload after the period (policy files_definer_delete_expired)' from oud
  union all
  select 'public.files', 'running', jsonb_build_object('id', id), 'protected', 'upload within the period: the policy excludes it, not the WHERE' from lopend
  union all
  select 'public.files', 'ready', jsonb_build_object('id', id), 'protected', 'ready row (upload_expires_at null) stays as long as the account exists' from klaar;
alter table public.files force row level security;
insert into pg_temp.d_probe values ('public.files', array['id']);

insert into app.file_deletions (storage_key) values ('files/sbf-one'), ('files/sbf-two');
insert into pg_temp.d_probe values ('app.file_deletions', array['storage_key']);
insert into pg_temp.d_probe_rij values
  ('app.file_deletions', 'one', '{"storage_key": "files/sbf-one"}', 'deleted', 'full delete access on purpose (queue shape)'),
  ('app.file_deletions', 'two', '{"storage_key": "files/sbf-two"}', 'deleted', 'full delete access on purpose (queue shape)');

-- Mail queue (spec mail-outbox, deel A): app.mail_outbox has a definer delete following the 30-day retention (policy
-- mail_outbox_definer_delete, app.retention_cutoff): a row 31 days old goes, a row from today stays. The sample rows
-- are on id and created_at (the read filter columns) and were inserted as owner.
with oud as (
  insert into app.mail_outbox (kind, user_id, created_at)
  values ('core.invitation', 'sbf-files', now() - interval '31 days') returning id, created_at
), nieuw as (
  insert into app.mail_outbox (kind, user_id, created_at)
  values ('core.invitation', 'sbf-files', now()) returning id, created_at
)
insert into pg_temp.d_probe_rij
  select 'app.mail_outbox', 'old', jsonb_build_object('id', id, 'created_at', created_at), 'deleted', 'older than the retention period of 30 days' from oud
  union all
  select 'app.mail_outbox', 'new', jsonb_build_object('id', id, 'created_at', created_at), 'protected', 'within the retention period: policy mail_outbox_definer_delete' from nieuw;
insert into pg_temp.d_probe values ('app.mail_outbox', array['id', 'created_at']);

-- Synthetic D tables (rows before RLS, as owner). Domain policy old/new: only v = 'old' may go.
select pg_temp.maak_d('d_vis_false', false, 'select, delete',
  array[$$for delete to app_definer using (v = 'old')$$, 'for select to app_definer using (false)']);
select pg_temp.maak_d('d_restr_false', false, 'select, delete',
  array[$$for delete to app_definer using (v = 'old')$$, 'for select to app_definer using (true)',
        'as restrictive for select to app_definer using (false)']);
select pg_temp.maak_d('d_all_true', false, 'select, delete', array['for all to app_definer using (true) with check (true)']);
select pg_temp.maak_d('d_all_restr', false, 'select, delete',
  array['for all to app_definer using (true) with check (true)', 'as restrictive for select to app_definer using (false)']);
select pg_temp.maak_d('d_geen_pos', false, 'select, delete',
  array['for delete to app_definer using (false)', 'for select to app_definer using (true)']);
select pg_temp.maak_d('d_notrun', false, 'select, delete',
  array['for delete to app_definer using (true)', 'for select to app_definer using (true)']);
select pg_temp.maak_d('d_unreg', true, 'select, delete',
  array['for delete to app_definer using (true)', 'for select to app_definer using (true)']);
select pg_temp.maak_d('d_kolrecht', false, 'delete',
  array['for delete to app_definer using (true)', 'for select to app_definer using (true)']);
grant select (id) on sbf_fx.d_kolrecht to app_definer;

insert into sbf_fx.d_vis_false values (1, 'old'), (2, 'new');
insert into sbf_fx.d_restr_false values (1, 'old'), (2, 'new');
insert into sbf_fx.d_all_true values (1, 'one'), (2, 'two');
insert into sbf_fx.d_all_restr values (1, 'one'), (2, 'two');
insert into sbf_fx.d_geen_pos values (1, 'a'), (2, 'b');
insert into sbf_fx.d_notrun values (1, 'a'), (2, 'b');
insert into sbf_fx.d_kolrecht values (1, 'a'), (2, 'b');
alter table sbf_fx.d_vis_false force row level security;
alter table sbf_fx.d_restr_false force row level security;
alter table sbf_fx.d_all_true force row level security;
alter table sbf_fx.d_all_restr force row level security;
alter table sbf_fx.d_geen_pos force row level security;
alter table sbf_fx.d_notrun force row level security;
alter table sbf_fx.d_kolrecht force row level security;

insert into pg_temp.d_probe values
  ('sbf_fx.d_vis_false', array['id']), ('sbf_fx.d_restr_false', array['id']), ('sbf_fx.d_all_true', array['id']),
  ('sbf_fx.d_all_restr', array['id']), ('sbf_fx.d_geen_pos', array['id']), ('sbf_fx.d_notrun', array['id']),
  ('sbf_fx.d_kolrecht', array['id', 'v']);
insert into pg_temp.d_probe_rij values
  ('sbf_fx.d_vis_false', 'old', '{"id": 1}', 'deleted', 'expired row'),
  ('sbf_fx.d_vis_false', 'new', '{"id": 2}', 'protected', 'protected boundary case'),
  ('sbf_fx.d_restr_false', 'old', '{"id": 1}', 'deleted', 'expired row'),
  ('sbf_fx.d_restr_false', 'new', '{"id": 2}', 'protected', 'protected boundary case'),
  ('sbf_fx.d_all_true', 'one', '{"id": 1}', 'deleted', 'full delete access on purpose (queue shape)'),
  ('sbf_fx.d_all_true', 'two', '{"id": 2}', 'deleted', 'full delete access on purpose (queue shape)'),
  ('sbf_fx.d_all_restr', 'one', '{"id": 1}', 'deleted', 'expected gone, but restrictive SELECT false blocks'),
  ('sbf_fx.d_all_restr', 'two', '{"id": 2}', 'deleted', 'expected gone, but restrictive SELECT false blocks'),
  ('sbf_fx.d_geen_pos', 'a', '{"id": 1}', 'protected', 'no row at all expected deleted'),
  ('sbf_fx.d_geen_pos', 'b', '{"id": 2}', 'protected', 'no row at all expected deleted'),
  ('sbf_fx.d_notrun', 'a', '{"id": 1}', 'deleted', 'registered but not run'),
  ('sbf_fx.d_notrun', 'b', '{"id": 2}', 'protected', 'registered but not run'),
  ('sbf_fx.d_kolrecht', 'a', '{"id": 1, "v": "a"}', 'deleted', 'filter column v has no SELECT privilege'),
  ('sbf_fx.d_kolrecht', 'b', '{"id": 2, "v": "b"}', 'protected', 'filter column v has no SELECT privilege');

-- AC-6: FORCE before the delete.
select ok(pg_temp.force_alle(), 'database-checks/AC-6: FORCE RLS is on for all registered D tables before the delete');

-- Observation BEFORE: top-level savepoint as owner app_migrator; snapshot via \gset; roll back; only then record.
reset role;
\unset snap_voor
savepoint obs_voor;
alter table app.audit_log no force row level security;
alter table app.rate_limits no force row level security;
alter table app.one_time_use no force row level security;
alter table app.roles no force row level security;
alter table public.files no force row level security;
alter table app.file_deletions no force row level security;
alter table app.mail_outbox no force row level security;
alter table sbf_fx.d_vis_false no force row level security;
alter table sbf_fx.d_restr_false no force row level security;
alter table sbf_fx.d_all_true no force row level security;
alter table sbf_fx.d_all_restr no force row level security;
alter table sbf_fx.d_geen_pos no force row level security;
alter table sbf_fx.d_notrun no force row level security;
alter table sbf_fx.d_kolrecht no force row level security;
do $$ begin perform pg_temp.set_force(array(select tabel::regclass from app_d_probe), false); end $$;
select pg_temp.snap_alle() as snap_voor \gset
rollback to savepoint obs_voor;
release savepoint obs_voor;
insert into pg_temp.d_observatie select 'before', key, value from jsonb_each(:'snap_voor'::jsonb);

select ok(pg_temp.force_alle(), 'database-checks/AC-6: FORCE RLS is restored after the observation before the delete');
select is(
  (select jsonb_array_length(rijen) from pg_temp.d_observatie where moment = 'before' and tabel = 'app.audit_log'), 2,
  'database-checks/AC-7: before the delete both audit sample rows (expired and protected) are in the table');
select is(
  (select jsonb_array_length(rijen) from pg_temp.d_observatie where moment = 'before' and tabel = 'app.rate_limits'), 2,
  'database-checks/AC-7: before the delete both rate-limit sample rows (expired and running) are in the table');
select is(
  (select jsonb_array_length(rijen) from pg_temp.d_observatie where moment = 'before' and tabel = 'app.one_time_use'), 2,
  'database-checks/AC-7: before the delete both claim sample rows (expired and valid) are in the table');
select is(
  (select jsonb_array_length(rijen) from pg_temp.d_observatie where moment = 'before' and tabel = 'public.files'), 3,
  'database-checks/AC-7: before the delete all three file sample rows (expired, running and ready) are in the table');
select is(
  (select jsonb_array_length(rijen) from pg_temp.d_observatie where moment = 'before' and tabel = 'app.file_deletions'), 2,
  'database-checks/AC-7: before the delete both queue sample rows of app.file_deletions are in the table');
select is(
  (select jsonb_array_length(rijen) from pg_temp.d_observatie where moment = 'before' and tabel = 'app.mail_outbox'), 2,
  'database-checks/AC-7: before the delete both outbox sample rows (31 days and today) of app.mail_outbox are in the table');
-- AC-6/AC-7: under FORCE even the owner does not see the rows; that makes the NO FORCE observation independent.
select is((select count(*)::integer from sbf_fx.d_vis_false), 0,
  'database-checks/AC-7: under FORCE the owner app_migrator sees no rows in d_vis_false (SELECT using (false))');
select is((select count(*)::integer from sbf_fx.d_all_restr), 0,
  'database-checks/AC-7: under FORCE the owner app_migrator sees no rows in d_all_restr (restrictive SELECT false)');

-- The real deletes as app_definer (the probe switches role transaction-bound and always restores it).
do $$
declare t text;
begin
  foreach t in array array['app.audit_log', 'app.rate_limits', 'app.one_time_use', 'app.roles', 'public.files', 'app.file_deletions', 'app.mail_outbox', 'sbf_fx.d_vis_false', 'sbf_fx.d_restr_false',
                           'sbf_fx.d_all_true', 'sbf_fx.d_all_restr', 'sbf_fx.d_geen_pos']
    || array(select tabel from app_d_probe order by ctid) loop
    perform pg_temp.d_voer_uit(t);
  end loop;
end $$;

-- Observation AFTER: the savepoint starts only after the deletes and the registration of the run.
reset role;
\unset snap_na
savepoint obs_na;
alter table app.audit_log no force row level security;
alter table app.rate_limits no force row level security;
alter table app.one_time_use no force row level security;
alter table app.roles no force row level security;
alter table public.files no force row level security;
alter table app.file_deletions no force row level security;
alter table app.mail_outbox no force row level security;
alter table sbf_fx.d_vis_false no force row level security;
alter table sbf_fx.d_restr_false no force row level security;
alter table sbf_fx.d_all_true no force row level security;
alter table sbf_fx.d_all_restr no force row level security;
alter table sbf_fx.d_geen_pos no force row level security;
alter table sbf_fx.d_notrun no force row level security;
alter table sbf_fx.d_kolrecht no force row level security;
do $$ begin perform pg_temp.set_force(array(select tabel::regclass from app_d_probe), false); end $$;
select pg_temp.snap_alle() as snap_na \gset
rollback to savepoint obs_na;
release savepoint obs_na;
insert into pg_temp.d_observatie select 'after', key, value from jsonb_each(:'snap_na'::jsonb);

select ok(pg_temp.force_alle(), 'database-checks/AC-6: FORCE RLS is restored after the observation after the delete');
-- AC-7/AC-9: the NO FORCE snapshots did see the hidden rows and the failed delete left them unchanged.
select is(pg_temp.d_uitkomst('sbf_fx.d_vis_false', 'old'), 'unchanged',
  'database-checks/AC-7: the hidden row old in d_vis_false was seen in both snapshots and stayed unchanged');
select is(pg_temp.d_uitkomst('sbf_fx.d_vis_false', 'new'), 'unchanged',
  'database-checks/AC-7: the hidden row new in d_vis_false was seen in both snapshots and stayed unchanged');
select is(pg_temp.d_uitkomst('sbf_fx.d_all_restr', 'one'), 'unchanged',
  'database-checks/AC-9: the row one in d_all_restr was seen in both snapshots and stayed unchanged');
select is(pg_temp.d_uitkomst('sbf_fx.d_all_restr', 'two'), 'unchanged',
  'database-checks/AC-9: the row two in d_all_restr was seen in both snapshots and stayed unchanged');

-- AC-6/AC-7: the real tables, rowcount per table and the outcome per row.
select is((select rijen from pg_temp.d_uitvoering where tabel = 'app.audit_log'), 1,
  'database-checks/AC-7: the one real DELETE as app_definer touches exactly one row in app.audit_log');
select is(pg_temp.d_uitkomst('app.audit_log', 'old'), 'deleted',
  'database-checks/AC-7: the expired audit row was observed deleted as owner (id and at in the WHERE)');
select is(pg_temp.d_uitkomst('app.audit_log', 'new'), 'unchanged',
  'database-checks/AC-7: the protected audit row is unchanged in the table; the policy excludes it, not the WHERE');
select is((select rijen from pg_temp.d_uitvoering where tabel = 'app.rate_limits'), 1,
  'database-checks/AC-7: the one real DELETE as app_definer touches exactly one row in app.rate_limits');
select is(pg_temp.d_uitkomst('app.rate_limits', 'old'), 'deleted',
  'database-checks/AC-7: the expired rate-limit window was observed deleted as owner');
select is(pg_temp.d_uitkomst('app.rate_limits', 'new'), 'unchanged',
  'database-checks/AC-7: the running window is unchanged in the table (restrictive policy, not the WHERE)');
select is((select rijen from pg_temp.d_uitvoering where tabel = 'app.one_time_use'), 1,
  'database-checks/AC-7: the one real DELETE as app_definer touches exactly one row in app.one_time_use');
select is(pg_temp.d_uitkomst('app.one_time_use', 'old'), 'deleted',
  'database-checks/AC-7: the expired claim was observed deleted as owner');
select is(pg_temp.d_uitkomst('app.one_time_use', 'new'), 'unchanged',
  'database-checks/AC-7: the valid claim is unchanged in the table (restrictive policy, not the WHERE)');

select is((select rijen from pg_temp.d_uitvoering where tabel = 'public.files'), 1,
  'database-checks/AC-7: the one real DELETE as app_definer touches exactly one row in public.files (only the expired upload)');
select is(pg_temp.d_uitkomst('public.files', 'old'), 'deleted',
  'database-checks/AC-7: the expired pending upload was observed deleted as owner');
select is(pg_temp.d_uitkomst('public.files', 'running'), 'unchanged',
  'database-checks/AC-7: the upload within the period is unchanged in the table (policy files_definer_delete_expired, not the WHERE)');
select is(pg_temp.d_uitkomst('public.files', 'ready'), 'unchanged',
  'database-checks/AC-7: the ready row is unchanged in the table (upload_expires_at null falls outside the policy, not the WHERE)');
select is((select rijen from pg_temp.d_uitvoering where tabel = 'app.file_deletions'), 2,
  'database-checks/AC-7: the one real DELETE as app_definer touches both registered queue rows in app.file_deletions');
select is(pg_temp.d_uitkomst('app.file_deletions', 'one'), 'deleted',
  'database-checks/AC-7: the first queue row was observed deleted as owner');
select is(pg_temp.d_uitkomst('app.file_deletions', 'two'), 'deleted',
  'database-checks/AC-7: the second queue row was observed deleted as owner (no protected row required)');
select is((select rijen from pg_temp.d_uitvoering where tabel = 'app.mail_outbox'), 1,
  'database-checks/AC-7: the one real DELETE as app_definer touches exactly one row in app.mail_outbox (only the row older than 30 days)');
select is(pg_temp.d_uitkomst('app.mail_outbox', 'old'), 'deleted',
  'database-checks/AC-7: the outbox row of 31 days was observed deleted as owner (the delete policy follows the retention period)');
select is(pg_temp.d_uitkomst('app.mail_outbox', 'new'), 'unchanged',
  'database-checks/AC-7: the outbox row of today is unchanged in the table (policy mail_outbox_definer_delete, not the WHERE)');

-- AC-6: SELECT privilege on the read filter columns.
select is(
  (select bool_and(pg_temp.eff_recht('app.audit_log'::regclass, 'app_definer', 'SELECT', k)) from unnest(array['id', 'at']) k), true,
  'database-checks/AC-6: app_definer has effective SELECT on the read filter columns id and at of app.audit_log');
select is(pg_temp.eff_recht('app.rate_limits'::regclass, 'app_definer', 'SELECT', 'key'), true,
  'database-checks/AC-6: app_definer has effective SELECT on the read filter column key of app.rate_limits');
select is(pg_temp.eff_recht('app.one_time_use'::regclass, 'app_definer', 'SELECT', 'key'), true,
  'database-checks/AC-6: app_definer has effective SELECT on the read filter column key of app.one_time_use');
select is(pg_temp.eff_recht('public.files'::regclass, 'app_definer', 'SELECT', 'id'), true,
  'database-checks/AC-6: app_definer has effective SELECT on the read filter column id of public.files');
select is(pg_temp.eff_recht('app.file_deletions'::regclass, 'app_definer', 'SELECT', 'storage_key'), true,
  'database-checks/AC-6: app_definer has effective SELECT on the read filter column storage_key of app.file_deletions');
select is(
  (select bool_and(pg_temp.eff_recht('app.mail_outbox'::regclass, 'app_definer', 'SELECT', k)) from unnest(array['id', 'created_at']) k), true,
  'database-checks/AC-6: app_definer has effective SELECT on the read filter columns id and created_at of app.mail_outbox');
select is(
  array[pg_temp.eff_recht('sbf_fx.d_kolrecht'::regclass, 'app_definer', 'SELECT', 'id'),
        pg_temp.eff_recht('sbf_fx.d_kolrecht'::regclass, 'app_definer', 'SELECT', 'v')],
  array[true, false],
  'database-checks/AC-6: column grant only on id: SELECT on the filter column v is missing');
select ok(
  pg_temp.rood(array(select x from pg_temp.d_gedrag('sbf_fx.d_kolrecht'::regclass) x
                     where x like 'D|sbf_fx.d_kolrecht|app_definer|SELECT privilege on v%'),
               'D|sbf_fx.d_kolrecht|app_definer|SELECT privilege on v'),
  'database-checks/AC-6: a filter column without a SELECT grant is red on the privilege (D|table|role|SELECT privilege on column)');

-- AC-7: SELECT using (false) or a restrictive SELECT false hides the positive row: structure green, behaviour red.
select is(pg_temp.d_stand_s('sbf_fx.d_vis_false'::regclass), array['sbf_fx.d_vis_false|app_definer'],
  'database-checks/AC-7: with a SELECT using (false) present the structure check is rightly green');
select is((select rijen from pg_temp.d_uitvoering where tabel = 'sbf_fx.d_vis_false'), 0,
  'database-checks/AC-7: the real delete touches zero rows with SELECT using (false) while an expired row was expected');
select ok(
  pg_temp.rood(array(select x from pg_temp.d_gedrag('sbf_fx.d_vis_false'::regclass) x
                     where x like 'D|sbf_fx.d_vis_false|app_definer|rowcount%'),
               'D|sbf_fx.d_vis_false|app_definer|rowcount'),
  'database-checks/AC-7: the behaviour probe is red on rowcount (zero deleted, one expected) with a hiding SELECT policy');
select ok(
  pg_temp.rood(array(select x from pg_temp.d_gedrag('sbf_fx.d_vis_false'::regclass) x
                     where x like 'D|sbf_fx.d_vis_false|app_definer|row old:%'),
               'D|sbf_fx.d_vis_false|app_definer|row old: unchanged expected deleted'),
  'database-checks/AC-7: the per-row diagnosis reports for d_vis_false row old: unchanged, expected deleted');
select is(pg_temp.d_stand_s('sbf_fx.d_restr_false'::regclass), array['sbf_fx.d_restr_false|app_definer'],
  'database-checks/AC-7: with a permissive SELECT policy and a restrictive SELECT false the structure check stays green');
select is((select rijen from pg_temp.d_uitvoering where tabel = 'sbf_fx.d_restr_false'), 0,
  'database-checks/AC-7: a restrictive SELECT false blocks the delete: zero rows');
select ok(
  pg_temp.rood(array(select x from pg_temp.d_gedrag('sbf_fx.d_restr_false'::regclass) x
                     where x like 'D|sbf_fx.d_restr_false|app_definer|rowcount%'),
               'D|sbf_fx.d_restr_false|app_definer|rowcount'),
  'database-checks/AC-7: the behaviour probe is red on rowcount with a restrictive SELECT policy that hides the row');
select ok(
  pg_temp.rood(array(select x from pg_temp.d_gedrag('sbf_fx.d_unreg'::regclass) x), 'D|sbf_fx.d_unreg|app_definer|not registered'),
  'database-checks/AC-7: a D table without a registered probe is red');
select ok(
  pg_temp.rood(array(select x from pg_temp.d_gedrag('sbf_fx.d_notrun'::regclass) x where x like '%|not run%'),
               'D|sbf_fx.d_notrun|app_definer|not run'),
  'database-checks/AC-7: a registered but not run probe is red');
select ok(
  pg_temp.rood(array(select x from pg_temp.d_gedrag('sbf_fx.d_geen_pos'::regclass) x where x like '%|no row expected deleted%'),
               'D|sbf_fx.d_geen_pos|app_definer|no row expected deleted'),
  'database-checks/AC-7: a registration without any row expected deleted is red');

-- AC-9: full delete access on purpose (ALL using true) with a real probe; a restrictive SELECT false blocks.
select is(pg_temp.d_stand_s('sbf_fx.d_all_true'::regclass), array['sbf_fx.d_all_true|app_definer'],
  'database-checks/AC-9: a permissive ALL policy using (true) passes the structure check (table discovered)');
select is((select rijen from pg_temp.d_uitvoering where tabel = 'sbf_fx.d_all_true'), 2,
  'database-checks/AC-9: the one real DELETE touches both registered sample rows (rowcount two)');
select is(pg_temp.d_uitkomst('sbf_fx.d_all_true', 'one'), 'deleted',
  'database-checks/AC-9: the first sample row was observed deleted as owner');
select is(pg_temp.d_uitkomst('sbf_fx.d_all_true', 'two'), 'deleted',
  'database-checks/AC-9: the second sample row was observed deleted as owner (no protected row required)');
select is(array(select x from pg_temp.d_gedrag('sbf_fx.d_all_true'::regclass) x), '{}'::text[],
  'database-checks/AC-9: the behaviour probe for the full-access table is green');
select is(pg_temp.d_stand_s('sbf_fx.d_all_restr'::regclass), array['sbf_fx.d_all_restr|app_definer'],
  'database-checks/AC-9: ALL using (true) with a restrictive SELECT false stays structurally green');
select is((select rijen from pg_temp.d_uitvoering where tabel = 'sbf_fx.d_all_restr'), 0,
  'database-checks/AC-9: the additional restrictive SELECT using (false) blocks the run: zero rows');
select ok(
  pg_temp.rood(array(select x from pg_temp.d_gedrag('sbf_fx.d_all_restr'::regclass) x where x like '%|rowcount%'),
               'D|sbf_fx.d_all_restr|app_definer|rowcount'),
  'database-checks/AC-9: the behaviour probe is red on rowcount (zero deleted, two expected)');
select ok(
  pg_temp.rood(array(select x from pg_temp.d_gedrag('sbf_fx.d_all_restr'::regclass) x
                     where x like 'D|sbf_fx.d_all_restr|app_definer|row one:%'),
               'D|sbf_fx.d_all_restr|app_definer|row one: unchanged expected deleted'),
  'database-checks/AC-9: the per-row diagnosis reports for d_all_restr row one: unchanged, expected deleted');

-- =====================================================================================================================
-- 10. AC-8: cleanup restores the starting state; then the real gate again
-- =====================================================================================================================
-- Cleanup without rollback (no TAP in a savepoint rolled back later): the fixtures are removed explicitly.
drop schema sbf_fx cascade;
delete from pg_temp.i_registratie where tabel like 'sbf_fx.%';
delete from pg_temp.i_uitvoering where tabel like 'sbf_fx.%';
delete from pg_temp.d_observatie where tabel like 'sbf_fx.%';
delete from pg_temp.d_uitvoering where tabel like 'sbf_fx.%';
delete from pg_temp.d_probe_rij where tabel like 'sbf_fx.%';
delete from pg_temp.d_probe where tabel like 'sbf_fx.%';

select is(to_regnamespace('sbf_fx')::text, null,
  'database-checks/AC-8: the fixture schema with all bad and good fixtures is cleaned up');
select is(pg_temp.catalogus_stempel(), :'stempel_voor',
  'database-checks/AC-8: relations, privileges, policies, FORCE, triggers and memberships in public/app equal the starting state');
select is(
  array(select x from pg_temp.i_kandidaten() x
        where x in ('app.audit_log|app_definer', 'app.rate_limits|app_definer', 'public.user_roles|app_definer') order by x),
  array['app.audit_log|app_definer', 'app.rate_limits|app_definer', 'public.user_roles|app_definer'],
  'database-checks/AC-8: after cleanup the real I gate discovers the same tables');
select is(array(select x from pg_temp.i_overtredingen() x order by x), '{}'::text[],
  'database-checks/AC-8: after cleanup the real I gate is green and without remaining registrations');
select is(array(select x from pg_temp.d_structuur() x order by x), '{}'::text[],
  'database-checks/AC-8: after cleanup the real D structure gate is green');
select is(
  array(select x from pg_temp.d_kandidaten() x order by x),
  array(select tabel || '|app_definer' from pg_temp.d_probe order by 1),
  'database-checks/AC-7: every discovered D table (audit_log, file_deletions, mail_outbox, one_time_use, rate_limits, roles and files) has a registered probe');
select is(
  array(select tabel from pg_temp.d_uitvoering where rijen >= 1 order by tabel),
  array(select v.x from (
    select unnest(array['app.audit_log', 'app.file_deletions', 'app.mail_outbox', 'app.one_time_use', 'app.rate_limits',
      'app.roles', 'public.files'])
    union all select tabel from app_d_probe) v (x) order by x),
  'database-checks/AC-7: every discovered D table really ran with a positive rowcount');
select is(array(select x from pg_temp.d_gedrag() x order by x), '{}'::text[],
  'database-checks/AC-8: after cleanup the real D behaviour gate is green (registration, privileges, rowcount and per-row outcome)');

select * from finish();
rollback;
