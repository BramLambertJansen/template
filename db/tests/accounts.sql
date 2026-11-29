-- app.accounts (spec accountbeheer): alleen een admin met MFA ziet accounts; status uit het credential-account; app_definer
-- leest uit better_auth alleen de kolommen van de allowlist. Alles in één transactie die terugdraait.
begin;
set search_path = tap, public;
select plan(15);

insert into better_auth."user" (id, name, email, "emailVerified") values
  ('a-admin', 'Admin', 'a-admin@test.local', true),
  ('a-actief', 'Actief', 'a-actief@test.local', true),
  ('a-uitgenodigd', 'Uitgenodigd', 'a-uitgenodigd@test.local', false);
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values
  ('acc-1', 'a-actief', 'credential', 'a-actief', 'hash', now(), now()),
  ('acc-2', 'a-admin', 'credential', 'a-admin', 'hash', now(), now());
-- Als app_migrator zonder actor (zoals de seed); perform, zodat er geen losse resultaatregels in de TAP-uitvoer komen.
do $$ begin
  perform app.assign_role('a-admin', 'admin');
  perform app.assign_role('a-actief', 'user');
  perform app.assign_role('a-uitgenodigd', 'user');
end $$;

set local role app_authenticated;
do $$ begin perform set_config('app.user_id', 'a-admin', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select results_eq(
  $$select id, name, email, role, status from app.accounts where id like 'a-%' order by id$$,
  $$values ('a-actief', 'Actief', 'a-actief@test.local', 'user', 'active'),
           ('a-admin', 'Admin', 'a-admin@test.local', 'admin', 'active'),
           ('a-uitgenodigd', 'Uitgenodigd', 'a-uitgenodigd@test.local', 'user', 'invited')$$,
  'een admin met MFA ziet alle accounts met rol en status (actief = wachtwoord ingesteld)'
);
select ok((select bool_and(created_at is not null) from app.accounts), 'aangemaakt komt uit better_auth');

do $$ begin perform set_config('app.user_id', 'a-admin', true); perform set_config('app.session_strength', 'password', true); end $$;
select is((select count(*)::integer from app.accounts), 0, 'een admin zonder MFA ziet geen accounts');

do $$ begin perform set_config('app.user_id', 'a-actief', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select is((select count(*)::integer from app.accounts), 0, 'een user ziet geen accounts, ook met MFA');
select throws_ok($$select id from better_auth."user"$$, '42501', null, 'app_authenticated leest better_auth niet direct');
reset role;
select is(
  has_table_privilege('app_authenticated', 'app.accounts', 'insert, update, delete'),
  false,
  'app.accounts is alleen-lezen voor de API (alleen select)'
);

select is(has_column_privilege('app_definer', 'better_auth.account', 'password', 'select'), false, 'app_definer leest geen wachtwoord-hash');
select is(has_table_privilege('app_definer', 'better_auth.session', 'select'), false, 'app_definer leest geen sessies');
select is(has_table_privilege('app_definer', 'better_auth."twoFactor"', 'select'), false, 'app_definer leest geen TOTP-geheimen');

-- ===== Spec mail-outbox, deel A: de kolom invitation (outbox/AC-13, outbox/AC-32, outbox/AC-45) =====
-- Fixtures met het voorvoegsel iv-, zodat de asserts hierboven (id like 'a-%') ongemoeid blijven. Voorbereiding in plpgsql die
-- fouten als waarschuwing meldt: zonder migratie falen de asserts hieronder en breekt het script niet af.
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
create procedure pg_temp.prep(p_sql text) language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise warning 'voorbereiding mislukt: % (%)', sqlerrm, sqlstate;
  end;
end $$;

insert into better_auth."user" (id, name, email, "emailVerified")
select 'iv-' || n, 'Iv ' || n, 'iv-' || n || '@test.local', false
from unnest(array['queued', 'sent', 'failed', 'multi', 'tie', 'none', 'active', 'blocked', 'deact', 'reset', 'exh']) n;
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
  values ('iv-acc-1', 'iv-active', 'credential', 'iv-active', 'hash', now(), now());
do $$
declare v_id text;
begin
  perform set_config('app.user_id', '', true);
  perform set_config('app.session_strength', 'none', true);
  for v_id in select 'iv-' || n from unnest(array['queued', 'sent', 'failed', 'multi', 'tie', 'none', 'active', 'blocked', 'deact', 'reset', 'exh']) n loop
    perform app.assign_role(v_id, 'user');
  end loop;
end $$;
update better_auth."user" set blocked_at = now() where id = 'iv-blocked';
update better_auth."user" set deactivated_at = now() where id = 'iv-deact';

call pg_temp.prep($$insert into app.mail_outbox (kind, user_id) values ('core.invitation', 'iv-queued')$$);
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, sent_at) values ('core.invitation', 'iv-sent', pg_catalog.now())$$);
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, failed_at, last_error) values ('core.invitation', 'iv-failed', pg_catalog.now(), 'SMTP_ERROR')$$);
-- De nieuwste rij (op created_at) beslist: eerst een verzonden rij, daarna een rij in de wachtrij.
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, created_at, sent_at) values ('core.invitation', 'iv-multi', pg_catalog.now() - interval '2 hours', pg_catalog.now() - interval '2 hours')$$);
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, created_at) values ('core.invitation', 'iv-multi', pg_catalog.now() - interval '1 hour')$$);
-- Gelijke created_at: het hoogste id beslist (de mislukte rij is later ingevoegd).
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, created_at, sent_at) values ('core.invitation', 'iv-tie', pg_catalog.now() - interval '1 hour', pg_catalog.now())$$);
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, created_at, failed_at, last_error) values ('core.invitation', 'iv-tie', pg_catalog.now() - interval '1 hour', pg_catalog.now(), 'SMTP_ERROR')$$);
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, sent_at) values ('core.invitation', 'iv-active', pg_catalog.now())$$);
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id) values ('core.invitation', 'iv-blocked')$$);
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id) values ('core.invitation', 'iv-deact')$$);
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, sent_at) values ('core.password_reset', 'iv-reset', pg_catalog.now())$$);
call pg_temp.prep($$insert into app.mail_outbox (kind, user_id, attempts, locked_until) values ('core.invitation', 'iv-exh', 5, pg_catalog.now() - interval '1 second')$$);

do $$ begin perform set_config('app.user_id', 'a-admin', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select is(
  pg_temp.query_as('app_authenticated', $q$select string_agg(id || '=' || coalesce(invitation, 'null'), ',' order by id) from app.accounts where id like 'iv-%'$q$),
  'iv-active=null,iv-blocked=null,iv-deact=null,iv-exh=queued,iv-failed=failed,iv-multi=queued,iv-none=null,iv-queued=queued,iv-reset=null,iv-sent=sent,iv-tie=failed',
  'app.accounts.invitation: queued, sent of failed volgens de nieuwste core.invitation-rij; null zonder rij, voor een actief, geblokkeerd of gedeactiveerd account en voor alleen een core.password_reset-rij (outbox/AC-13)'
);
select results_eq(
  $$select a.attname::text collate "default" from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('app.accounts') and a.attnum > 0 and not a.attisdropped order by a.attnum$$,
  $$values ('id'), ('name'), ('email'), ('role'), ('status'), ('created_at'), ('last_login_at'), ('deactivated_at'), ('blocked_at'), ('invitation')$$,
  'app.accounts: invitation is de nieuwe laatste kolom en de bestaande kolommen houden hun volgorde (outbox/AC-13)'
);
select results_eq(
  $$select c.reloptions::text collate "default", c.relowner::regrole::text collate "default" from pg_catalog.pg_class c where c.oid = to_regclass('app.accounts')$$,
  $$values ('{security_barrier=true}', 'app_definer')$$,
  'app.accounts: blijft een security_barrier-view van app_definer (outbox/AC-13)'
);
do $$ begin perform set_config('app.user_id', 'a-admin', true); perform set_config('app.session_strength', 'password', true); end $$;
select is(
  pg_temp.query_as('app_authenticated', $q$select count(*)::text from app.accounts where id like 'iv-%'$q$),
  '0',
  'app.accounts: een admin zonder MFA ziet de accounts met een uitnodigingsstatus niet (outbox/AC-13, outbox/AC-32)'
);
do $$ begin perform set_config('app.user_id', 'a-actief', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select is(
  pg_temp.query_as('app_authenticated', $q$select count(*)::text from app.accounts where id like 'iv-%'$q$),
  '0',
  'app.accounts: een user ziet de kolom invitation niet, ook met MFA (outbox/AC-13, outbox/AC-32)'
);
-- Uitgeput (outbox/AC-45): de rij met attempts 5 en een verlopen lease staat in de wachtrij tot app.claim_mail hem op failed zet.
do $$ begin perform pg_temp.query_as('app_jobs', $q$select count(*)::text from app.claim_mail(10, 300, 5)$q$); end $$;
do $$ begin perform set_config('app.user_id', 'a-admin', true); perform set_config('app.session_strength', 'mfa', true); end $$;
select is(
  pg_temp.query_as('app_authenticated', $q$select invitation from app.accounts where id = 'iv-exh'$q$),
  'failed',
  'app.accounts.invitation: een rij met attempts 5 en een verlopen lease toont failed nadat app.claim_mail hem op failed_at heeft gezet (outbox/AC-45)'
);

select * from finish();
rollback;
