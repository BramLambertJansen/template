-- app.delete_account(p_user_id text) (spec privacy, deel C: privacy/AC-17; ADR 0051 punt 11): de weigering zonder MFA-beheerder
-- (42501), de rechten, de definer-eisen (R-DB-09), de allowlist van app_definer op better_auth en het gedrag in de database
-- (NOT_FOUND, OWN_ACCOUNT, de verificatierijen van elke vorm, de cascade en precies één auditregel).
-- Alles in één transactie die terugdraait. Alles wat de nieuwe functie raakt staat in een hulpfunctie die fouten vangt, of als
-- tekst in een assert, zodat een ontbrekende migratie als falende assert verschijnt en niet als afgebroken script. De hulpfuncties
-- wisselen per aanroep van rol (zoals de testkit); pgTAP zelf draait nooit als app_definer of app_authenticated.
begin;
set search_path = tap, public;
select plan(21);

-- Voert app.delete_account uit als app_authenticated met de ingestelde actor en sessiesterkte (p_user = '' is geen actor):
-- 'ok' of 'sqlstate|melding'. De actor staat als set_config met is_local = true, zoals withUser() hem zet.
create function pg_temp.delete_as(p_user text, p_strength text, p_target text) returns text language plpgsql as $$
declare v_result text;
begin
  perform set_config('app.user_id', p_user, true);
  perform set_config('app.session_strength', p_strength, true);
  set local role app_authenticated;
  begin
    perform app.delete_account(p_target);
    v_result := 'ok';
  exception when others then
    v_result := sqlstate || '|' || sqlerrm;
  end;
  reset role;
  perform set_config('app.user_id', '', true);
  perform set_config('app.session_strength', '', true);
  return v_result;
end $$;

-- Het aantal auditregels met deze actie en dit doel, als app_definer (policy audit_log_definer_select).
create function pg_temp.audit_count(p_action text, p_target text) returns bigint language plpgsql as $$
declare v_count bigint;
begin
  set local role app_definer;
  select count(*) into v_count from app.audit_log where action = p_action and target_id = p_target;
  reset role;
  return v_count;
end $$;

-- De auditregel van een doel als jsonb (zonder tijd), of 'null'.
create function pg_temp.audit_item(p_action text, p_target text) returns jsonb language plpgsql as $$
declare v_item jsonb;
begin
  set local role app_definer;
  select jsonb_build_object('actor', l.actor_id, 'doeltype', l.target_type, 'details', l.details)
    into v_item from app.audit_log l where l.action = p_action and l.target_id = p_target;
  reset role;
  return coalesce(v_item, 'null'::jsonb);
end $$;

-- Testgebruikers (better_auth heeft geen RLS; app_migrator is eigenaar). De beheerder heeft een credential-account, zodat hij als
-- beheerder telt (app.has_counted_beheer); het doel heeft sessies, TOTP, een mail en verificatierijen van elke vorm uit stap 5.
insert into better_auth."user" (id, name, email, "emailVerified") values
  ('del-admin', 'Beheer Delete', 'del-admin@test.local', true),
  ('del-gewoon', 'Gewone Gebruiker', 'del-gewoon@test.local', true),
  ('del-doel', 'Doel Delete', 'del-doel@test.local', true),
  ('del-ander', 'Ander Account', 'del-ander@test.local', true);
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values
  ('delacc-admin', 'del-admin', 'credential', 'del-admin', 'HASH-A', now(), now()),
  ('delacc-doel', 'del-doel', 'credential', 'del-doel', 'HASH-D', now(), now());
insert into better_auth."twoFactor" (id, secret, "backupCodes", "userId", verified) values
  ('deltf-doel', 'TOTP-D', 'BACKUP-D', 'del-doel', true);
do $$ begin
  perform app.assign_role('del-admin', 'admin');
  perform app.assign_role('del-gewoon', 'user');
  perform app.assign_role('del-doel', 'user');
  perform app.assign_role('del-ander', 'user');
end $$;
insert into better_auth.session (id, "expiresAt", token, "createdAt", "updatedAt", "userId") values
  ('delses-1', now() + interval '1 day', 'DEL-TOKEN-1', now(), now(), 'del-doel'),
  ('delses-2', now() + interval '1 day', 'DEL-TOKEN-2', now(), now(), 'del-doel');
insert into app.mail_outbox (kind, user_id, recipient) values ('core.invitation', 'del-doel', null);
-- De drie vormen van het doel, en drie rijen die moeten blijven: een niet-JSON-waarde, een JSON-array en een lifecycle-rij van een ander.
insert into better_auth.verification (id, identifier, value, "expiresAt") values
  ('delver-1', 'reset-password:tok-del', 'del-doel', now() + interval '1 hour'),
  ('delver-2', '2fa-challenge-del', 'del-doel', now() + interval '1 hour'),
  ('delver-3', 'lifecycle:2fa-challenge-del', '{"userId": "del-doel", "sessionVersion": 1}', now() + interval '1 hour'),
  ('delver-4', 'blijft-niet-json', 'geen json waarde van del-ander', now() + interval '1 hour'),
  ('delver-5', 'blijft-array', '["del-doel", "userId"]', now() + interval '1 hour'),
  ('delver-6', 'lifecycle:2fa-ander-del', '{"userId": "del-ander", "sessionVersion": 1}', now() + interval '1 hour');

-- ===== privacy/AC-17: bestaan, definer-eisen, rechten =====
select ok(to_regprocedure('app.delete_account(text)') is not null, 'app.delete_account: de functie bestaat (privacy/AC-17)');
select results_eq(
  $$select p.prosecdef, p.proowner::regrole::text, p.proconfig @> array['search_path=""'], p.prorettype::regtype::text
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.delete_account(text)')$$,
  $$values (true, 'app_definer', true, 'void')$$,
  'app.delete_account: security definer, eigenaar app_definer, search_path leeg, returns void (R-DB-09)'
);
select ok(
  exists (select 1 from pg_catalog.pg_proc where oid = to_regprocedure('app.delete_account(text)'))
  and not exists (
    select 1 from pg_catalog.pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = to_regprocedure('app.delete_account(text)') and a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ),
  'app.delete_account: public heeft geen execute (privacy/AC-17)'
);
select ok(
  coalesce(not has_function_privilege('app_jobs', to_regprocedure('app.delete_account(text)'), 'execute'), false),
  'app.delete_account: app_jobs heeft geen execute (privacy/AC-17)'
);
select ok(
  coalesce(not has_function_privilege('api_user', to_regprocedure('app.delete_account(text)'), 'execute'), false)
  and coalesce(not has_function_privilege('auth_service', to_regprocedure('app.delete_account(text)'), 'execute'), false),
  'app.delete_account: api_user en auth_service hebben geen execute (privacy/AC-17)'
);
select ok(
  coalesce(has_function_privilege('app_authenticated', to_regprocedure('app.delete_account(text)'), 'execute'), false),
  'app.delete_account: app_authenticated heeft execute (privacy/AC-17)'
);

-- ===== privacy/AC-17: zonder app.is_mfa_admin() geeft de functie 42501 (stap 1, vóór elke andere controle) =====
select is(
  left(pg_temp.delete_as('', 'password', 'del-doel'), 5),
  '42501',
  'app.delete_account: zonder actor geeft sqlstate 42501 (privacy/AC-17)'
);
select is(
  left(pg_temp.delete_as('del-admin', 'password', 'del-doel'), 5),
  '42501',
  'app.delete_account: een admin met een wachtwoordsessie (zonder MFA) geeft sqlstate 42501 (privacy/AC-17)'
);
select is(
  left(pg_temp.delete_as('del-gewoon', 'mfa', 'del-doel'), 5),
  '42501',
  'app.delete_account: een gewone gebruiker, ook met een MFA-sessie, geeft sqlstate 42501 (privacy/AC-17)'
);

-- ===== privacy/AC-17: de allowlist van app_definer op better_auth is precies uitgebreid =====
select ok(
  coalesce(has_table_privilege('app_definer', 'better_auth."user"', 'DELETE'), false),
  'app_definer: delete op better_auth.user (allowlist, ADR 0051 Gevolgen; privacy/AC-17)'
);
select ok(
  coalesce(has_table_privilege('app_definer', 'better_auth.verification', 'DELETE'), false),
  'app_definer: delete op better_auth.verification (allowlist, ADR 0051 Gevolgen; privacy/AC-17)'
);
select ok(
  coalesce(has_column_privilege('app_definer', 'better_auth.verification', 'value', 'SELECT'), false),
  'app_definer: select op better_auth.verification.value (allowlist, ADR 0051 Gevolgen; privacy/AC-17)'
);
select ok(
  coalesce(not has_column_privilege('app_definer', 'better_auth.verification', 'identifier', 'SELECT'), false),
  'app_definer: geen select op better_auth.verification.identifier, ook niet via een tabelrecht (R-DB-14; privacy/AC-17)'
);

-- ===== Weigeringen uit de database: geen wijziging en geen auditregel (privacy/AC-14) =====
select is(
  pg_temp.delete_as('del-admin', 'mfa', 'del-admin'),
  'P0001|OWN_ACCOUNT',
  'app.delete_account: het eigen ID geeft OWN_ACCOUNT (privacy/AC-14)'
);
select is(
  pg_temp.delete_as('del-admin', 'mfa', 'bestaat-niet'),
  'P0001|NOT_FOUND',
  'app.delete_account: een onbekend ID geeft NOT_FOUND (privacy/AC-14)'
);
select is(
  pg_temp.audit_count('core.account.delete', 'del-admin') + pg_temp.audit_count('core.account.delete', 'bestaat-niet'),
  0::bigint,
  'app.delete_account: een geweigerde verwijdering schrijft geen auditregel (privacy/AC-14)'
);

-- ===== Het gedrag: een admin met MFA verwijdert het doel (privacy/AC-11) =====
select is(
  pg_temp.delete_as('del-admin', 'mfa', 'del-doel'),
  'ok',
  'app.delete_account: een admin met MFA verwijdert een ander account (privacy/AC-11)'
);
select results_eq(
  $$select
      (select count(*) from better_auth."user" where id = 'del-doel')
      + (select count(*) from better_auth.session where "userId" = 'del-doel')
      + (select count(*) from better_auth.account where "userId" = 'del-doel')
      + (select count(*) from better_auth."twoFactor" where "userId" = 'del-doel')
      + (select count(*) from public.user_roles where user_id = 'del-doel')
      + (select count(*) from app.mail_outbox where user_id = 'del-doel')$$,
  $$values (0::bigint)$$,
  'app.delete_account: user, sessies, accounts, twoFactor, rol en mails van het doel zijn weg (cascade; privacy/AC-11)'
);
select results_eq(
  $$select count(*) from better_auth.verification where identifier in ('reset-password:tok-del', '2fa-challenge-del', 'lifecycle:2fa-challenge-del')$$,
  $$values (0::bigint)$$,
  'app.delete_account: de verificatierijen reset-password, 2fa en lifecycle van het doel zijn weg (privacy/AC-11)'
);
select results_eq(
  $$select identifier from better_auth.verification where identifier like 'blijft-%' or identifier like 'lifecycle:2fa-ander-%' order by identifier$$,
  $$values ('blijft-array'), ('blijft-niet-json'), ('lifecycle:2fa-ander-del')$$,
  'app.delete_account: een niet-JSON-waarde, een JSON-array en de lifecycle-rij van een ander account blijven staan (privacy/AC-11)'
);
select is(
  pg_temp.audit_item('core.account.delete', 'del-doel'),
  '{"actor": "del-admin", "doeltype": "account", "details": {}}'::jsonb,
  'app.delete_account: precies één auditregel core.account.delete met het oude ID als doel en details {} (privacy/AC-11)'
);

select * from finish();
rollback;
