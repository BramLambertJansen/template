-- rate_limits (spec rate-limit): the policy by name, the grants, and app.consume_rate_limit (actor, count per user,
-- exact limit, window, remaining time, invalid parameters). All in one rolled-back transaction; pg_catalog.now()
-- stands still in it, so we expire the window by shifting window_start as app_migrator (member of app_definer).
begin;
set search_path = tap, public;
select plan(27);

-- Query with one value as a role (like the test kit); an error gives 'ERROR sqlstate'. pgTAP never runs as that role.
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

select is(
  (select relpersistence::text from pg_catalog.pg_class where oid = 'app.rate_limits'::regclass),
  'u',
  'app.rate_limits is unlogged (OV-3)'
);
select is(
  array(
    select privilege from (values ('select'), ('insert'), ('update'), ('delete')) p (privilege)
    where pg_catalog.has_table_privilege('app_authenticated', 'app.rate_limits', privilege)
  ),
  '{}'::text[],
  'app_authenticated heeft geen rechten op app.rate_limits'
);
select is(
  pg_catalog.has_function_privilege('app_authenticated', 'app.consume_rate_limit(text, integer, integer)', 'execute'),
  true,
  'app_authenticated mag app.consume_rate_limit uitvoeren'
);

set local role app_authenticated;

-- Without an actor (outside withUser): refused.
do $$ begin perform set_config('app.user_id', '', true); perform set_config('app.session_strength', 'none', true); end $$;
select throws_ok($$select app.consume_rate_limit('t', 60, 2)$$, '42501', null, 'zonder actor: 42501');

do $$ begin perform set_config('app.user_id', 'u-een', true); perform set_config('app.session_strength', 'password', true); end $$;
select throws_ok($$select key from app.rate_limits$$, '42501', null, 'app_authenticated leest app.rate_limits niet direct');
select throws_ok(
  $$insert into app.rate_limits (key, window_start, hits) values ('t:u-een', pg_catalog.now(), 1)$$,
  '42501', null, 'app_authenticated schrijft app.rate_limits niet direct'
);

-- Exact limit: max (2) allowed, max + 1 not; remaining time is the whole window (now() is fixed in the transaction).
select is(app.consume_rate_limit('t', 60, 2), 0, 'rate_limits_definer_all: de functie schrijft de teller van de actor (1e verzoek)');
select is(app.consume_rate_limit('t', 60, 2), 0, 'het maximum zelf is toegestaan');
select is(app.consume_rate_limit('t', 60, 2), 60, 'max + 1: geweigerd, met de seconden tot het venster afloopt');

-- A separate counter per user and per bucket.
do $$ begin perform set_config('app.user_id', 'u-twee', true); end $$;
select is(app.consume_rate_limit('t', 60, 2), 0, 'een andere gebruiker heeft een eigen teller');
do $$ begin perform set_config('app.user_id', 'u-een', true); end $$;
select is(app.consume_rate_limit('ander', 60, 2), 0, 'een andere bucket van dezelfde gebruiker heeft een eigen teller');

-- Invalid parameters.
select throws_ok($$select app.consume_rate_limit('t', 0, 2)$$, '22023', null, 'venster 0: 22023');
select throws_ok($$select app.consume_rate_limit('t', -1, 2)$$, '22023', null, 'negatief venster: 22023');
select throws_ok($$select app.consume_rate_limit('t', 60, 0)$$, '22023', null, 'maximum 0: 22023');
select throws_ok($$select app.consume_rate_limit('t', 60, -5)$$, '22023', null, 'negatief maximum: 22023');
select throws_ok($$select app.consume_rate_limit('a:b', 60, 2)$$, '22023', null, 'een bucket met : is ongeldig (de sleutel is bucket:actor)');

reset role;
select results_eq(
  $$select key, hits from app.rate_limits where key like '%:u-%' order by key$$,
  $$values ('ander:u-een', 1), ('t:u-een', 3), ('t:u-twee', 1)$$,
  'rate_limits_definer_all: app_definer ziet de tellers; de sleutel is bucket:actor'
);

-- Almost expired: still refused, the remaining time (0,5 s) is rounded up to 1.
update app.rate_limits set window_start = pg_catalog.now() - interval '59.5 seconds' where key = 't:u-een';
set local role app_authenticated;
select is(app.consume_rate_limit('t', 60, 2), 1, 'restduur naar boven afgerond en minstens 1');
reset role;

-- Expired: the window starts again and the count at 1.
update app.rate_limits set window_start = pg_catalog.now() - interval '60 seconds' where key = 't:u-een';
set local role app_authenticated;
select is(app.consume_rate_limit('t', 60, 2), 0, 'na het venster is een verzoek weer toegestaan');
reset role;
select results_eq(
  $$select hits, window_start = pg_catalog.now() from app.rate_limits where key = 't:u-een'$$,
  $$values (1, true)$$,
  'na het venster begint de telling op 1 met een nieuw venster'
);
select throws_ok(
  $$update app.rate_limits set hits = 0 where key = 't:u-een'$$,
  '23514', null, 'hits is altijd groter dan 0'
);
-- jobs/AC-8 (spec achtergrondtaken, deel A): rate_limits_definer_delete_expired, restrictive next to
-- rate_limits_definer_all.
select results_eq(
  $$select p.policyname::text collate "default", p.permissive::text collate "default", p.cmd::text collate "default",
           p.roles::text collate "default"
    from pg_catalog.pg_policies p
    where p.schemaname = 'app' and p.tablename = 'rate_limits' and p.policyname = 'rate_limits_definer_delete_expired'$$,
  $$values ('rate_limits_definer_delete_expired', 'RESTRICTIVE', 'DELETE', '{app_definer}')$$,
  'rate_limits_definer_delete_expired: een restrictieve delete-policy to app_definer'
);
select lives_ok(
  $$insert into app.rate_limits (key, window_start, hits) values
      ('ret:oud', pg_catalog.now() - interval '61 seconds', 1),
      ('ret:nieuw', pg_catalog.now() - interval '30 seconds', 1)$$,
  'voorbereiding: een rij van 61 s en een van 30 s geleden'
);
select is(
  pg_temp.query_as('app_definer', $$with d as (delete from app.rate_limits where key = 'ret:nieuw' returning 1) select count(*)::text from d$$),
  '0',
  'rate_limits_definer_delete_expired: een rij van 30 s geleden blijft staan'
);
select is(
  pg_temp.query_as('app_definer', $$with d as (delete from app.rate_limits where key = 'ret:oud' returning 1) select count(*)::text from d$$),
  '1',
  'rate_limits_definer_delete_expired: als app_definer verwijdert delete een rij van 61 s geleden'
);
select results_eq(
  $$select key from app.rate_limits where key like 'ret:%'$$,
  $$values ('ret:nieuw')$$,
  'rate_limits_definer_delete_expired: alleen de rij van 30 s geleden is over'
);
select is(
  (select count(*)::integer from pg_catalog.pg_policies where schemaname = 'app' and tablename = 'rate_limits'),
  2,
  'app.rate_limits heeft precies de policies rate_limits_definer_all en rate_limits_definer_delete_expired'
);

select * from finish();
rollback;
