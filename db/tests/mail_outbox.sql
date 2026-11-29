-- app.mail_outbox en haar functies (spec mail-outbox, deel A: outbox/AC-1 t/m AC-12, AC-35, AC-36 en AC-45; ADR 0050 punt 4):
-- tabel, CHECKs, indexen, grants, vier policies op naam, opruimen via de bewaarcatalogus, app.enqueue_mail (client) en de functies
-- app.claim_mail, app.mark_mail_sent en app.mark_mail_failed (klasse job). Alles in één transactie die terugdraait.
-- Alles wat de nieuwe objecten raakt staat als tekst in een assert of in een hulpfunctie in plpgsql die fouten vangt, zodat een
-- ontbrekende migratie als falende assert verschijnt en niet als afgebroken script. De hulpfuncties wisselen per aanroep van rol
-- (zoals de testkit); pgTAP zelf draait nooit als app_definer, app_authenticated of app_jobs. Vereist dat app_migrator SET ROLE
-- app_jobs mag (db/init/02-test-tools.sql). Rijen met een eigen tijdstip zet de eigenaar (app_migrator, lid van app_definer) erin.
-- Binnen één transactie staat now() vast: een verlopen lease zetten we na door locked_until in het verleden te zetten.
begin;
set search_path = tap, public;
select plan(117);

-- Voert SQL uit als een rol en geeft '00000' (gelukt) of 'sqlstate|melding' terug; de fout draait alleen dit statement terug.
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

-- Idem voor een query met één waarde; een fout geeft 'ERROR sqlstate'.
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

-- Voorbereiding: voert SQL uit als de huidige rol en meldt een fout alleen als waarschuwing (de asserts erna falen dan).
create procedure pg_temp.prep(p_sql text) language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise warning 'voorbereiding mislukt: % (%)', sqlerrm, sqlstate;
  end;
end $$;

-- Zet de actor zoals withUser() hem zet (set_config met is_local = true).
create procedure pg_temp.act(p_user text, p_strength text) language sql as $$
  select set_config('app.user_id', p_user, true), set_config('app.session_strength', p_strength, true)
$$;

-- app.enqueue_mail als app_authenticated met de ingestelde actor.
create function pg_temp.enq(p_user text, p_kind text default 'core.invitation') returns text language sql as $$
  select pg_temp.try_as('app_authenticated', format('select app.enqueue_mail(%L, %L)', p_kind, p_user))
$$;

-- app.claim_mail als app_jobs: 'gebruiker:attempts' per geclaimde rij (op id), '-' zonder rij, 'ERROR sqlstate' bij een fout.
create function pg_temp.claim(p_limit integer, p_lease integer, p_max integer) returns text language sql as $$
  select pg_temp.query_as('app_jobs', format(
    $q$select coalesce(string_agg(c.user_id || ':' || c.attempts, ',' order by c.id), '-') from app.claim_mail(%s, %s, %s) c$q$,
    p_limit, p_lease, p_max))
$$;

-- Het id van de nieuwste rij van een gebruiker, en een momentopname van die rij als tekst.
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

-- Een rij erin zetten als eigenaar (core-soort zonder adres, of een app-soort met adres), en daarna één rij claimen.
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
  -- Direct de geseede rij claimen (lease 300 s, attempts + 1): claim_mail(1, ...) pakt de eerste wachtende rij op
  -- (send_after, id) en dat kan een andere rij uit een eerdere case zijn, waardoor de geseede rij onbeslagen bleef.
  update app.mail_outbox set locked_until = pg_catalog.now() + interval '300 seconds', attempts = attempts + 1
    where id = pg_temp.id_of(p_user);
end $$;

-- De SQL van app.mark_mail_sent en app.mark_mail_failed voor de nieuwste rij van een gebruiker.
create function pg_temp.sent_sql(p_user text, p_attempt integer) returns text language sql as $$
  select format('select app.mark_mail_sent(%s, %s)::text', pg_temp.id_of(p_user), p_attempt)
$$;
create function pg_temp.failed_sql(p_user text, p_attempt integer, p_error text, p_max integer, p_backoff integer)
  returns text language sql as $$
  select format('select app.mark_mail_failed(%s, %s, %L, %s, %s)::text', pg_temp.id_of(p_user), p_attempt, p_error, p_max, p_backoff)
$$;

-- Testgebruikers (better_auth heeft geen RLS; app_migrator is eigenaar). mo-admin is beheerder, mo-user gewone gebruiker.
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
  'testomgeving: app_migrator mag SET ROLE app_jobs, app_definer en app_authenticated (db/init/02-test-tools.sql)'
);

-- ===== outbox/AC-1: de tabel =====
select results_eq(
  $$select c.relrowsecurity, c.relforcerowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('app.mail_outbox')$$,
  $$values (true, true)$$,
  'app.mail_outbox: RLS aan en geforceerd (outbox/AC-1)'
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
  'app.mail_outbox: kolommen en types uit de spec (id generated always as identity, user_id not null) (outbox/AC-1)'
);
select results_eq(
  $$select a.attname::text collate "default"
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
    where k.conrelid = to_regclass('app.mail_outbox') and k.contype = 'p'$$,
  $$values ('id')$$,
  'app.mail_outbox: id is de primaire sleutel (outbox/AC-1)'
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
  'app.mail_outbox: user_id verwijst naar better_auth."user"(id) met on delete cascade (outbox/AC-1, outbox/AC-12)'
);
select results_eq(
  $$select r.rowtype, left(pg_temp.try_as('app_migrator', r.stmt), 5)
    from (values
      ('kind met hoofdletter', $s$insert into app.mail_outbox (kind, user_id) values ('Core.invitation', 'mo-chk')$s$),
      ('kind zonder punt', $s$insert into app.mail_outbox (kind, user_id) values ('core', 'mo-chk')$s$),
      ('kind eindigt op punt', $s$insert into app.mail_outbox (kind, user_id) values ('core.', 'mo-chk')$s$),
      ('attempts negatief', $s$insert into app.mail_outbox (kind, user_id, attempts) values ('core.invitation', 'mo-chk', -1)$s$),
      ('sent en failed beide', $s$insert into app.mail_outbox (kind, user_id, sent_at, failed_at) values ('core.invitation', 'mo-chk', pg_catalog.now(), pg_catalog.now())$s$),
      ('last_error buiten de lijst', $s$insert into app.mail_outbox (kind, user_id, last_error) values ('core.invitation', 'mo-chk', 'FOUT')$s$),
      ('recipient na verzenden', $s$insert into app.mail_outbox (kind, user_id, recipient, sent_at) values ('app.note', 'mo-chk', 'a@test.local', pg_catalog.now())$s$),
      ('recipient na falen', $s$insert into app.mail_outbox (kind, user_id, recipient, failed_at) values ('app.note', 'mo-chk', 'a@test.local', pg_catalog.now())$s$)
    ) r (rowtype, stmt) order by r.rowtype collate "C"$$,
  $$values ('attempts negatief', '23514'), ('kind eindigt op punt', '23514'), ('kind met hoofdletter', '23514'),
           ('kind zonder punt', '23514'), ('last_error buiten de lijst', '23514'), ('recipient na falen', '23514'),
           ('recipient na verzenden', '23514'), ('sent en failed beide', '23514')$$,
  'app.mail_outbox: de CHECKs op kind, attempts, sent_at/failed_at, last_error en recipient weigeren met 23514 (outbox/AC-1)'
);
select results_eq(
  $$select r.rowtype, pg_temp.try_as('app_migrator', r.stmt)
    from (values
      ('kind core.password_reset', $s$insert into app.mail_outbox (kind, user_id) values ('core.password_reset', 'mo-chk')$s$),
      ('kind met onderstreep en drie delen', $s$insert into app.mail_outbox (kind, user_id) values ('app.note_x.y', 'mo-chk')$s$),
      ('app-soort met adres', $s$insert into app.mail_outbox (kind, user_id, recipient) values ('app.note', 'mo-chk', 'a@test.local')$s$),
      ('verzonden zonder adres', $s$insert into app.mail_outbox (kind, user_id, sent_at, last_error) values ('core.invitation', 'mo-chk', pg_catalog.now(), 'SMTP_ERROR')$s$),
      ('mislukt zonder adres', $s$insert into app.mail_outbox (kind, user_id, failed_at, last_error, attempts) values ('core.invitation', 'mo-chk', pg_catalog.now(), 'INTERNAL_ERROR', 5)$s$)
    ) r (rowtype, stmt) order by r.rowtype collate "C"$$,
  $$values ('app-soort met adres', '00000'), ('kind core.password_reset', '00000'), ('kind met onderstreep en drie delen', '00000'),
           ('mislukt zonder adres', '00000'), ('verzonden zonder adres', '00000')$$,
  'app.mail_outbox: geldige combinaties worden niet geweigerd (controle op de CHECKs, outbox/AC-1)'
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
  'app.mail_outbox: index (user_id, kind, created_at) (status, dubbelcontrole, export) (outbox/AC-1)'
);
select is(
  (select count(*)::integer from pg_catalog.pg_index i where i.indrelid = to_regclass('app.mail_outbox') and i.indisunique),
  1,
  'app.mail_outbox: geen unieke index behalve de primaire sleutel (besluit OV-6, outbox/AC-1)'
);
select results_eq(
  $$select coalesce(g.rolname, 'PUBLIC')::text collate "default", a.privilege_type::text collate "default"
    from pg_catalog.pg_class c
    cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
    left join pg_catalog.pg_roles g on g.oid = a.grantee
    where c.oid = to_regclass('app.mail_outbox') and a.grantee <> c.relowner order by 1, 2$$,
  $$values ('app_definer', 'DELETE'), ('app_definer', 'SELECT')$$,
  'app.mail_outbox: tabelgrants zijn alleen select en delete voor app_definer (outbox/AC-1)'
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
  'app.mail_outbox: kolomgrants zijn insert (kind, user_id, recipient) en update (attempts, locked_until, send_after, sent_at, failed_at, last_error, recipient) voor app_definer (outbox/AC-1)'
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
  'app.mail_outbox: app_authenticated, api_user, auth_service, app_jobs en PUBLIC hebben geen enkel recht (outbox/AC-1)'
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
  'app.mail_outbox: precies vier policies to app_definer, één per commando, delete met app.retention_cutoff (outbox/AC-1)'
);

-- ===== outbox/AC-2: de policies op naam =====
select is(
  pg_temp.try_as('app_definer', $$insert into app.mail_outbox (kind, user_id, recipient) values ('app.note', 'mo-pol', 'pol@test.local')$$),
  '00000',
  'mail_outbox_definer_insert: als app_definer slaagt een insert van kind, user_id en recipient (outbox/AC-2)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$insert into app.mail_outbox (kind, user_id, recipient) values ('app.note', 'mo-pol', 'pol2@test.local')$$), 5),
  '42501',
  'mail_outbox_definer_insert: als app_authenticated faalt insert met 42501 (outbox/AC-2)'
);
select is(
  pg_temp.query_as('app_definer', $$select count(*)::text from app.mail_outbox where user_id = 'mo-pol'$$),
  '1',
  'mail_outbox_definer_select: als app_definer is de rij zichtbaar (outbox/AC-2)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$select count(*) from app.mail_outbox$$), 5),
  '42501',
  'mail_outbox_definer_select: als app_authenticated faalt select met 42501 (outbox/AC-2)'
);
select is(
  pg_temp.query_as('app_definer', $$with u as (update app.mail_outbox set attempts = attempts where user_id = 'mo-pol' returning 1) select count(*)::text from u$$),
  '1',
  'mail_outbox_definer_update: als app_definer slaagt een update van een toegestane kolom op de rij (outbox/AC-2)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$update app.mail_outbox set attempts = 1 where user_id = 'mo-pol'$$), 5),
  '42501',
  'mail_outbox_definer_update: als app_authenticated faalt update met 42501 (outbox/AC-2)'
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
  'app.mail_outbox: app_definer mag attempts niet inserten en kind, user_id en created_at niet updaten (kolomgrants, outbox/AC-1, outbox/AC-2)'
);

-- ===== outbox/AC-3: de delete-policy en het opruimen via de bewaarcatalogus =====
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, created_at) values
  ('core.invitation', 'mo-del', pg_catalog.now() - interval '31 days'),
  ('core.password_reset', 'mo-del', pg_catalog.now() - interval '29 days')$$);
select is(
  pg_temp.query_as('app_definer', $$with d as (delete from app.mail_outbox where user_id = 'mo-del' returning 1) select count(*)::text from d$$),
  '1',
  'mail_outbox_definer_delete: als app_definer verwijdert delete alleen de rij van 31 dagen (outbox/AC-3)'
);
select is(
  (select string_agg(kind, ',' order by kind) from app.mail_outbox where user_id = 'mo-del'),
  'core.password_reset',
  'mail_outbox_definer_delete: de rij van 29 dagen blijft staan (outbox/AC-3)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$delete from app.mail_outbox where user_id = 'mo-del'$$), 5),
  '42501',
  'mail_outbox_definer_delete: als app_authenticated faalt delete met 42501 (outbox/AC-3)'
);
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, created_at) values
  ('core.invitation', 'mo-purge', pg_catalog.now() - interval '31 days'),
  ('core.password_reset', 'mo-purge', pg_catalog.now() - interval '29 days')$$);
select is(
  pg_temp.query_as('app_jobs', $$select app.purge_expired('app.mail_outbox', 1000)::text$$),
  '1',
  'app.purge_expired: als app_jobs verwijdert app.mail_outbox de rij van 31 dagen en geeft 1 (outbox/AC-3)'
);
select is(
  (select string_agg(kind, ',' order by kind) from app.mail_outbox where user_id = 'mo-purge'),
  'core.password_reset',
  'app.purge_expired: de rij van 29 dagen in app.mail_outbox blijft staan (outbox/AC-3)'
);
select is(
  pg_temp.query_as('app_jobs', $$select exists (select 1 from app.retention_targets() t where t::text = 'app.mail_outbox')::text$$),
  'true',
  'app.retention_targets: bevat app.mail_outbox voor app_jobs (outbox/AC-3)'
);

-- ===== outbox/AC-11 (kant van de database): de functies =====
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
  'app.enqueue_mail, app.claim_mail, app.mark_mail_sent en app.mark_mail_failed: security definer van app_definer, search_path leeg, geen overload (outbox/AC-1)'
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
  'app.enqueue_mail, app.claim_mail, app.mark_mail_sent en app.mark_mail_failed: parameters en resultaat uit de spec (outbox/AC-4, outbox/AC-8, outbox/AC-9, outbox/AC-10)'
);
select is(
  (select count(*)::integer from pg_catalog.pg_proc p
   where p.oid = to_regprocedure('app.enqueue_mail(text, text)')
     and p.prosrc ~ 'pg_advisory_xact_lock\(\s*(1835100524|0x6d61696c)\s*,\s*pg_catalog\.hashtext\(p_user_id\)\s*\)'),
  1,
  'app.enqueue_mail: neemt pg_advisory_xact_lock(1835100524, hashtext(p_user_id)), de vorm met twee sleutels (outbox/AC-7)'
);

-- ===== outbox/AC-4: een enqueue door een admin met MFA =====
call pg_temp.act('mo-admin', 'mfa');
select is(pg_temp.enq('mo-t1'), '00000', 'app.enqueue_mail: een admin met MFA zet een uitnodiging in de rij (outbox/AC-4)');
select results_eq(
  $$select count(*)::integer, bool_and(recipient is null), bool_and(attempts = 0),
           bool_and(abs(extract(epoch from send_after - pg_catalog.now())) < 5),
           bool_and(locked_until is null and sent_at is null and failed_at is null)
    from app.mail_outbox where user_id = 'mo-t1' and kind = 'core.invitation'$$,
  $$values (1, true, true, true, true)$$,
  'app.enqueue_mail: één rij met recipient null, attempts 0 en send_after rond nu (outbox/AC-4)'
);

-- ===== outbox/AC-5: de weigeringen =====
call pg_temp.act('', '');
select is(left(pg_temp.enq('mo-t2'), 5), '42501', 'app.enqueue_mail: zonder actor faalt met 42501 (outbox/AC-5)');
call pg_temp.act('mo-user', 'mfa');
select is(left(pg_temp.enq('mo-t2'), 5), '42501', 'app.enqueue_mail: een user faalt bij een core-soort met 42501, ook met MFA (outbox/AC-5)');
call pg_temp.act('mo-admin', 'password');
select is(left(pg_temp.enq('mo-t2'), 5), '42501', 'app.enqueue_mail: een admin zonder MFA faalt met 42501 (outbox/AC-5)');
call pg_temp.act('mo-admin', 'mfa');
select is(left(pg_temp.enq('mo-t2', 'app.onbekend'), 5), '22023', 'app.enqueue_mail: soort app.onbekend faalt met 22023 (outbox/AC-5)');
select is(left(pg_temp.enq('mo-t2', 'core.anders'), 5), '22023', 'app.enqueue_mail: een core-soort buiten de allowlist faalt met 22023 (outbox/AC-5)');
select is(left(pg_temp.enq('bestaat-niet'), 5), '23503', 'app.enqueue_mail: een onbekende gebruiker faalt met 23503 (outbox/AC-5)');
call pg_temp.act('mo-user', 'mfa');
select is(left(pg_temp.enq('mo-t2', 'app.onbekend'), 5), '22023', 'app.enqueue_mail: de soort wordt gecontroleerd vóór de rol: een user met app.onbekend krijgt 22023 (outbox/AC-5)');
call pg_temp.act('', '');
select is(left(pg_temp.enq('mo-t2', 'app.onbekend'), 5), '42501', 'app.enqueue_mail: de actor wordt eerst gecontroleerd: zonder actor met app.onbekend krijgt 42501 (outbox/AC-5)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id in ('mo-t2', 'bestaat-niet')),
  0,
  'app.enqueue_mail: een geweigerde enqueue laat geen rij achter (outbox/AC-5)'
);

-- ===== outbox/AC-6: een terugdraaiende transactie laat geen rij achter =====
create function pg_temp.enqueue_then_fail(p_user text) returns text language plpgsql as $$
begin
  begin
    set local role app_authenticated;
    perform app.enqueue_mail('core.invitation', p_user);
    raise exception 'na de enqueue';
  exception when others then
    reset role;
    return sqlerrm;
  end;
end $$;
call pg_temp.act('mo-admin', 'mfa');
select is(pg_temp.enqueue_then_fail('mo-t3'), 'na de enqueue', 'app.enqueue_mail: de enqueue slaagt en daarna faalt de transactie (outbox/AC-6)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-t3'),
  0,
  'app.enqueue_mail: na een fout in dezelfde transactie is er geen rij achtergebleven (outbox/AC-6)'
);

-- ===== outbox/AC-7: dubbel =====
select is(pg_temp.enq('mo-d'), '00000', 'app.enqueue_mail: de eerste enqueue voor mo-d slaagt (outbox/AC-7)');
select is(pg_temp.enq('mo-d'), '00000', 'app.enqueue_mail: de tweede enqueue terwijl de eerste rij wacht slaagt (outbox/AC-7)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-d' and kind = 'core.invitation'),
  1,
  'app.enqueue_mail: een tweede enqueue voor dezelfde gebruiker en soort terwijl de eerste rij wacht voegt geen rij toe (outbox/AC-7)'
);
call pg_temp.prep($$update app.mail_outbox set send_after = pg_catalog.now() + interval '60 minutes', attempts = 2 where user_id = 'mo-d'$$);
select is(pg_temp.enq('mo-d'), '00000', 'app.enqueue_mail: een enqueue voor een rij in backoff slaagt (outbox/AC-7)');
select results_eq(
  $$select count(*)::integer, bool_and(send_after = pg_catalog.now()), bool_and(attempts = 2), bool_and(locked_until is null)
    from app.mail_outbox where user_id = 'mo-d' and kind = 'core.invitation'$$,
  $$values (1, true, true, true)$$,
  'app.enqueue_mail: een rij in backoff krijgt send_after now, er komt geen rij bij en attempts blijft (outbox/AC-7)'
);
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() + interval '300 seconds' where user_id = 'mo-d'$$);
select is(pg_temp.enq('mo-d'), '00000', 'app.enqueue_mail: een enqueue voor een geclaimde rij (locked_until in de toekomst) slaagt (outbox/AC-7)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-d' and kind = 'core.invitation'),
  2,
  'app.enqueue_mail: een geclaimde rij telt niet als wachtend: er komt een tweede rij (outbox/AC-7)'
);
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() - interval '1 second' where id = (select min(id) from app.mail_outbox where user_id = 'mo-d' and kind = 'core.invitation')$$);
select is(pg_temp.enq('mo-d'), '00000', 'app.enqueue_mail: een enqueue met twee wachtende rijen (eerste lease verlopen) slaagt zonder too_many_rows (outbox/AC-7)');
select results_eq(
  $$select count(*)::integer, bool_and(send_after = pg_catalog.now())
    from app.mail_outbox where user_id = 'mo-d' and kind = 'core.invitation'$$,
  $$values (2, true)$$,
  'app.enqueue_mail: met twee wachtende rijen komt er geen rij bij en krijgen beide send_after now (outbox/AC-7)'
);
call pg_temp.seed('mo-e');
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() - interval '1 second', attempts = 1 where user_id = 'mo-e'$$);
select is(pg_temp.enq('mo-e'), '00000', 'app.enqueue_mail: een enqueue voor een rij met een verstreken lease slaagt (outbox/AC-7)');
select results_eq(
  $$select count(*)::integer, bool_and(send_after = pg_catalog.now()), bool_and(attempts = 1)
    from app.mail_outbox where user_id = 'mo-e'$$,
  $$values (1, true, true)$$,
  'app.enqueue_mail: een verstreken lease telt als wachtend: geen nieuwe rij, send_after now, attempts blijft (outbox/AC-7)'
);
select is(pg_temp.enq('mo-d', 'core.password_reset'), '00000', 'app.enqueue_mail: de eerste enqueue van een andere soort voor mo-d slaagt (outbox/AC-7)');
select is(pg_temp.enq('mo-d', 'core.password_reset'), '00000', 'app.enqueue_mail: de tweede enqueue van die soort slaagt (outbox/AC-7)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-d' and kind = 'core.password_reset'),
  1,
  'app.enqueue_mail: dubbel geldt per gebruiker en soort (outbox/AC-7)'
);
call pg_temp.seed('mo-f');
call pg_temp.seed('mo-f');
call pg_temp.prep($$update app.mail_outbox set sent_at = pg_catalog.now() where id = (select min(id) from app.mail_outbox where user_id = 'mo-f')$$);
call pg_temp.prep($$update app.mail_outbox set failed_at = pg_catalog.now() where id = (select max(id) from app.mail_outbox where user_id = 'mo-f')$$);
select is(pg_temp.enq('mo-f'), '00000', 'app.enqueue_mail: een enqueue voor een gebruiker met alleen een verzonden en een mislukte rij slaagt (outbox/AC-7)');
select results_eq(
  $$select count(*)::integer, (count(*) filter (where sent_at is null and failed_at is null))::integer
    from app.mail_outbox where user_id = 'mo-f'$$,
  $$values (3, 1)$$,
  'app.enqueue_mail: een verzonden of mislukte rij telt niet als wachtend: er komt een nieuwe rij (outbox/AC-7)'
);

-- ===== outbox/AC-12: cascade bij het verwijderen van de gebruiker =====
call pg_temp.seed('mo-cas');
call pg_temp.seed('mo-cas');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-cas'),
  2,
  'voorbereiding: twee outbox-rijen voor mo-cas'
);
call pg_temp.prep($$delete from better_auth."user" where id = 'mo-cas'$$);
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-cas'),
  0,
  'app.mail_outbox: het verwijderen van better_auth."user" neemt de outbox-rijen van die gebruiker mee (outbox/AC-12)'
);
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-t1'),
  1,
  'app.mail_outbox: de cascade laat de rijen van andere gebruikers staan (outbox/AC-12)'
);
select is(
  left(pg_temp.try_as('app_migrator', $$insert into app.mail_outbox (kind, user_id) values ('core.invitation', 'bestaat-niet')$$), 5),
  '23503',
  'app.mail_outbox: een rij voor een onbekende gebruiker faalt met 23503 (outbox/AC-1, outbox/AC-12)'
);

-- ===== Vanaf hier claimt app.claim_mail: begin met een lege tabel (FORCE RLS alleen in deze transactie uit) =====
call pg_temp.prep($$alter table app.mail_outbox no force row level security$$);
call pg_temp.prep($$delete from app.mail_outbox$$);
call pg_temp.prep($$alter table app.mail_outbox force row level security$$);

-- ===== outbox/AC-8: claimen =====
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
  'app.claim_mail: claimt de wachtende rijen op send_after en id, niet de toekomstige, verzonden of mislukte rij; attempts is 1 (outbox/AC-8)'
);
select results_eq(
  $$select user_id, attempts, locked_until = pg_catalog.now() + interval '300 seconds'
    from app.mail_outbox where user_id in ('mo-c1', 'mo-c2') order by user_id$$,
  $$values ('mo-c1', 1, true), ('mo-c2', 1, true)$$,
  'app.claim_mail: zet attempts op 1 en locked_until op now + lease (outbox/AC-8)'
);
select is(
  pg_temp.claim(10, 300, 5),
  '-',
  'app.claim_mail: een geclaimde rij wordt niet opnieuw geclaimd zolang de lease loopt (outbox/AC-8)'
);
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-c1'$$);
select is(
  pg_temp.claim(10, 300, 5),
  'mo-c1:2',
  'app.claim_mail: na locked_until wordt de rij opnieuw geclaimd en stijgt attempts naar 2 (outbox/AC-8)'
);
call pg_temp.prep($$update app.mail_outbox set send_after = pg_catalog.now() where user_id = 'mo-c3'$$);
select is(
  pg_temp.claim(10, 300, 5),
  'mo-c3:1',
  'app.claim_mail: een rij met send_after in de toekomst wordt pas geclaimd als send_after is bereikt (outbox/AC-8)'
);
call pg_temp.seed('mo-c4');
call pg_temp.seed('mo-c5');
call pg_temp.prep($$update app.mail_outbox set send_after = pg_catalog.now() - interval '1 minute' where user_id = 'mo-c5'$$);
select is(
  pg_temp.claim(1, 300, 5),
  'mo-c5:1',
  'app.claim_mail: met p_limit 1 claimt hij één rij, de oudste send_after eerst (outbox/AC-8)'
);
select is(
  pg_temp.claim(1, 300, 5),
  'mo-c4:1',
  'app.claim_mail: de volgende aanroep met p_limit 1 claimt de volgende rij (outbox/AC-8)'
);
select is(
  (select string_agg(left(pg_temp.try_as('app_jobs', t.stmt), 5), ',' order by t.nr)
   from (values
     (1, 'select * from app.claim_mail(0, 300, 5)'),
     (2, 'select * from app.claim_mail(1, 0, 5)'),
     (3, 'select * from app.claim_mail(1, 300, 0)')
   ) t (nr, stmt)),
  '22023,22023,22023',
  'app.claim_mail: p_limit 0, p_lease_seconds 0 en p_max_attempts 0 falen met 22023 (outbox/AC-8, outbox/AC-45)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$select * from app.claim_mail(1, 300, 5)$$), 5),
  '42501',
  'app.claim_mail: als app_authenticated faalt met 42501 (outbox/AC-8, outbox/AC-11)'
);

-- ===== outbox/AC-9: als verzonden markeren =====
call pg_temp.seed_claimed('mo-s2', 's2@test.local');
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-s2', 1)),
  'true',
  'app.mark_mail_sent: met een geldige claim geeft hij true (outbox/AC-9)'
);
select results_eq(
  $$select sent_at = pg_catalog.now(), recipient is null, locked_until is null, failed_at is null, attempts
    from app.mail_outbox where user_id = 'mo-s2'$$,
  $$values (true, true, true, true, 1)$$,
  'app.mark_mail_sent: zet sent_at, maakt recipient en locked_until leeg en laat attempts staan (outbox/AC-9)'
);
call pg_temp.keep('s2-verzonden', 'mo-s2');
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-s2', 1)),
  'false',
  'app.mark_mail_sent: een tweede aanroep geeft false (outbox/AC-9, outbox/AC-36)'
);
select is(
  pg_temp.snap('mo-s2'),
  (select v from snaps where k = 's2-verzonden'),
  'app.mark_mail_sent: een tweede aanroep verandert de rij niet meer (outbox/AC-9)'
);
select is(
  pg_temp.query_as('app_jobs', 'select app.mark_mail_sent(-1, 1)::text'),
  'false',
  'app.mark_mail_sent: een onbekende rij geeft false zonder fout (outbox/AC-9)'
);
select is(
  left(pg_temp.try_as('app_authenticated', 'select app.mark_mail_sent(1, 1)'), 5),
  '42501',
  'app.mark_mail_sent: als app_authenticated faalt met 42501 (outbox/AC-11)'
);

-- ===== outbox/AC-10: als mislukt markeren =====
call pg_temp.seed_claimed('mo-f1');
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-f1', 1, 'SMTP_ERROR', 5, 60)),
  'true',
  'app.mark_mail_failed: SMTP_ERROR onder p_max_attempts met een geldige claim geeft true (outbox/AC-10)'
);
select results_eq(
  $$select send_after = pg_catalog.now() + interval '60 seconds', locked_until is null, failed_at is null, sent_at is null,
           last_error, attempts
    from app.mail_outbox where user_id = 'mo-f1'$$,
  $$values (true, true, true, true, 'SMTP_ERROR', 1)$$,
  'app.mark_mail_failed: zet send_after vooruit met p_backoff_seconds, maakt de lease leeg en zet last_error (outbox/AC-10)'
);
call pg_temp.seed_claimed('mo-f2', 'f2@test.local');
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-f2', 1, 'SMTP_ERROR', 1, 60)),
  'true',
  'app.mark_mail_failed: op p_max_attempts geeft hij true (outbox/AC-10)'
);
select results_eq(
  $$select failed_at = pg_catalog.now(), recipient is null, last_error, sent_at is null
    from app.mail_outbox where user_id = 'mo-f2'$$,
  $$values (true, true, 'SMTP_ERROR', true)$$,
  'app.mark_mail_failed: op p_max_attempts zet hij failed_at en maakt recipient leeg (outbox/AC-10)'
);
call pg_temp.seed_claimed('mo-f3', 'f3@test.local');
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-f3', 1, 'ALREADY_ACTIVE', 5, 60)),
  'true',
  'app.mark_mail_failed: ALREADY_ACTIVE geeft true (outbox/AC-10)'
);
select results_eq(
  $$select failed_at = pg_catalog.now(), recipient is null, last_error from app.mail_outbox where user_id = 'mo-f3'$$,
  $$values (true, true, 'ALREADY_ACTIVE')$$,
  'app.mark_mail_failed: ALREADY_ACTIVE is definitief ook onder p_max_attempts: failed_at gezet, recipient leeg (outbox/AC-10)'
);
call pg_temp.seed_claimed('mo-f4', 'f4@test.local');
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-f4', 1, 'NOT_FOUND', 5, 60)),
  'true',
  'app.mark_mail_failed: NOT_FOUND geeft true (outbox/AC-10)'
);
select results_eq(
  $$select failed_at = pg_catalog.now(), recipient is null, last_error from app.mail_outbox where user_id = 'mo-f4'$$,
  $$values (true, true, 'NOT_FOUND')$$,
  'app.mark_mail_failed: NOT_FOUND is definitief ook onder p_max_attempts: failed_at gezet, recipient leeg (outbox/AC-10)'
);
call pg_temp.seed_claimed('mo-f5');
call pg_temp.keep('f5-geclaimd', 'mo-f5');
select is(
  left(pg_temp.try_as('app_jobs', pg_temp.failed_sql('mo-f5', 1, 'EXPLODED', 5, 60)), 5),
  '23514',
  'app.mark_mail_failed: p_error buiten de lijst faalt met 23514 bij een geldige claim (outbox/AC-10)'
);
select is(
  pg_temp.snap('mo-f5'),
  (select v from snaps where k = 'f5-geclaimd'),
  'app.mark_mail_failed: een p_error buiten de lijst laat de rij ongewijzigd (outbox/AC-10)'
);
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-f5'$$);
select is(
  left(pg_temp.try_as('app_jobs', pg_temp.failed_sql('mo-f5', 1, 'EXPLODED', 5, 60)), 5),
  '23514',
  'app.mark_mail_failed: p_error buiten de lijst faalt ook met een verlopen claim (de parametercontrole gaat vóór de claimcontrole) (outbox/AC-10)'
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
  'app.mark_mail_failed: p_max_attempts 0 en p_backoff_seconds -1 falen met 22023, met en zonder geldige claim (outbox/AC-10)'
);
-- mo-f5 heeft een verlopen lease en zou in de volgende claims weer meekomen: nu definitief mislukt.
call pg_temp.prep($$update app.mail_outbox set failed_at = pg_catalog.now() where user_id = 'mo-f5'$$);
select is(
  pg_temp.query_as('app_jobs', 'select app.mark_mail_failed(-1, 1, ''SMTP_ERROR'', 5, 60)::text'),
  'false',
  'app.mark_mail_failed: een onbekende rij geeft false zonder fout (outbox/AC-10)'
);
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-f6', 1, 'INTERNAL_ERROR', 5, 60)),
  'true',
  'app.mark_mail_failed: INTERNAL_ERROR staat in de lijst van last_error en wordt geaccepteerd (outbox/AC-10)'
);
select is(
  left(pg_temp.try_as('app_authenticated', $$select app.mark_mail_failed(1, 1, 'SMTP_ERROR', 5, 60)$$), 5),
  '42501',
  'app.mark_mail_failed: als app_authenticated faalt met 42501 (outbox/AC-11)'
);

-- ===== outbox/AC-35: een vervangen claim =====
call pg_temp.seed_claimed('mo-v1', 'v1@test.local');
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-v1'$$);
select is(pg_temp.claim(10, 300, 5), 'mo-v1:2', 'voorbereiding: de verlopen rij wordt opnieuw geclaimd met attempts 2 (outbox/AC-35)');
call pg_temp.keep('v1-attempts-2', 'mo-v1');
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-v1', 1)),
  'false',
  'app.mark_mail_sent: met de vervangen claim (attempts 1) geeft false (outbox/AC-35)'
);
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-v1', 1, 'SMTP_ERROR', 5, 60)),
  'false',
  'app.mark_mail_failed: met de vervangen claim (attempts 1) geeft false (outbox/AC-35)'
);
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-v1', 1, 'SMTP_ERROR', 1, 60)),
  'false',
  'app.mark_mail_failed: ook met p_max_attempts 1 zet de oude poging geen failed_at (outbox/AC-35)'
);
select is(
  pg_temp.snap('mo-v1'),
  (select v from snaps where k = 'v1-attempts-2'),
  'de rij blijft exact gelijk (sent_at, failed_at, last_error, send_after, locked_until, recipient) na de oude markeringen (outbox/AC-35)'
);
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-v1', 2)),
  'true',
  'app.mark_mail_sent: met de nieuwe claim (attempts 2) geeft true (outbox/AC-35)'
);
select results_eq(
  $$select sent_at = pg_catalog.now(), recipient is null, attempts from app.mail_outbox where user_id = 'mo-v1'$$,
  $$values (true, true, 2)$$,
  'app.mark_mail_sent: de nieuwe claim zet sent_at en maakt recipient leeg (outbox/AC-35)'
);

-- ===== outbox/AC-36: een verlopen claim zonder nieuwe claim =====
call pg_temp.seed_claimed('mo-x1');
call pg_temp.prep($$update app.mail_outbox set locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-x1'$$);
call pg_temp.keep('x1-verlopen', 'mo-x1');
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-x1', 1)),
  'false',
  'app.mark_mail_sent: na het verlopen van locked_until geeft de oude attempts false (outbox/AC-36)'
);
select is(
  pg_temp.query_as('app_jobs', pg_temp.failed_sql('mo-x1', 1, 'SMTP_ERROR', 5, 60)),
  'false',
  'app.mark_mail_failed: na het verlopen van locked_until geeft de oude attempts false (outbox/AC-36)'
);
select is(
  pg_temp.snap('mo-x1'),
  (select v from snaps where k = 'x1-verlopen'),
  'beide markeer-functies wijzigen niets bij een verlopen claim (outbox/AC-36)'
);
select is(pg_temp.claim(10, 300, 5), 'mo-x1:2', 'app.claim_mail: de volgende claim neemt de rij met de verlopen lease opnieuw (outbox/AC-36)');
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-x1', 2)),
  'true',
  'app.mark_mail_sent: met een geldige claim geeft hij true (outbox/AC-36)'
);
select is(
  pg_temp.query_as('app_jobs', pg_temp.sent_sql('mo-x1', 2)),
  'false',
  'app.mark_mail_sent: een tweede aanroep geeft false (outbox/AC-36)'
);

-- ===== outbox/AC-45: begrensde pogingen =====
call pg_temp.seed('mo-m1', 'm1@test.local');
call pg_temp.prep($$update app.mail_outbox set attempts = 5, locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-m1'$$);
call pg_temp.seed('mo-m2');
call pg_temp.prep($$update app.mail_outbox set attempts = 5, send_after = pg_catalog.now() + interval '1 hour' where user_id = 'mo-m2'$$);
call pg_temp.seed('mo-m4');
call pg_temp.prep($$update app.mail_outbox set attempts = 5, locked_until = pg_catalog.now() + interval '300 seconds' where user_id = 'mo-m4'$$);
select is(
  pg_temp.claim(10, 300, 5),
  '-',
  'app.claim_mail: een rij met attempts 5 (verlopen lease of in backoff) wordt niet geclaimd (outbox/AC-45)'
);
select results_eq(
  $$select user_id, failed_at = pg_catalog.now(), last_error, recipient is null, locked_until is null, attempts, sent_at is null
    from app.mail_outbox where user_id in ('mo-m1', 'mo-m2') order by user_id$$,
  $$values ('mo-m1', true, 'INTERNAL_ERROR', true, true, 5, true), ('mo-m2', true, 'INTERNAL_ERROR', true, true, 5, true)$$,
  'app.claim_mail: zet die rijen op failed_at met INTERNAL_ERROR, recipient en locked_until leeg, ook de rij in backoff (outbox/AC-45)'
);
select results_eq(
  $$select failed_at is null, locked_until > pg_catalog.now() from app.mail_outbox where user_id = 'mo-m4'$$,
  $$values (true, true)$$,
  'app.claim_mail: een rij op de grens met een geldige lease (poging loopt nog) blijft ongemoeid (outbox/AC-45)'
);
call pg_temp.seed('mo-m3');
call pg_temp.prep($$update app.mail_outbox set attempts = 4, locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-m3'$$);
select is(
  pg_temp.claim(10, 300, 5),
  'mo-m3:5',
  'app.claim_mail: dezelfde rij met attempts 4 wordt wel geclaimd, attempts wordt 5 (outbox/AC-45)'
);
call pg_temp.seed('mo-m5');
call pg_temp.prep($$update app.mail_outbox set attempts = 3, locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-m5'$$);
select is(
  pg_temp.claim(10, 300, 3),
  '-',
  'app.claim_mail: met een lagere p_max_attempts (3) claimt hij een rij met attempts 3 niet (outbox/AC-45)'
);
select results_eq(
  $$select failed_at = pg_catalog.now(), last_error, locked_until is null from app.mail_outbox where user_id = 'mo-m5'$$,
  $$values (true, 'INTERNAL_ERROR', true)$$,
  'app.claim_mail: een lagere p_max_attempts laat geen rij hangen: failed_at met INTERNAL_ERROR (outbox/AC-45)'
);
call pg_temp.seed('mo-m6');
call pg_temp.prep($$update app.mail_outbox set attempts = 5, locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-m6'$$);
call pg_temp.seed('mo-m7');
call pg_temp.prep($$update app.mail_outbox set attempts = 4, locked_until = pg_catalog.now() - interval '1 second' where user_id = 'mo-m7'$$);
call pg_temp.act('mo-admin', 'mfa');
select is(pg_temp.enq('mo-m6'), '00000', 'app.enqueue_mail: een enqueue voor een rij met attempts 5 en een verlopen lease slaagt (outbox/AC-45)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-m6'),
  2,
  'app.enqueue_mail: een rij met attempts 5 telt niet als wachtend: er komt een nieuwe rij (outbox/AC-45)'
);
select is(pg_temp.enq('mo-m7'), '00000', 'app.enqueue_mail: een enqueue voor een rij met attempts 4 en een verlopen lease slaagt (outbox/AC-45)');
select is(
  (select count(*)::integer from app.mail_outbox where user_id = 'mo-m7'),
  1,
  'app.enqueue_mail: een rij met attempts 4 telt wel als wachtend: geen nieuwe rij (grens van stap 5, outbox/AC-45)'
);

select * from finish();
rollback;
