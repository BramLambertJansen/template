-- app.export_me() (spec privacy, deel B: privacy/AC-5 en privacy/AC-9; ADR 0051 punt 10): de rechten, de weigering zonder actor,
-- de vorm van het resultaat, het masker op auditregels van een ander of het systeem en de uitsluiting van rijen van anderen.
-- Alles in één transactie die terugdraait. Alles wat de nieuwe functie raakt staat in een hulpfunctie die fouten vangt, of als
-- tekst in een assert, zodat een ontbrekende migratie als falende assert verschijnt en niet als afgebroken script. De hulpfuncties
-- wisselen per aanroep van rol (zoals de testkit); pgTAP zelf draait nooit als app_definer of app_authenticated.
-- Auditregels van een andere actor of zonder actor zet de test als app_definer neer (policy audit_log_definer_insert).
begin;
set search_path = tap, public;
select plan(29);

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

-- app.export_me() als app_authenticated met de ingestelde actor (p_user = '' is geen actor): het resultaat, of bij een fout
-- {"fout": "sqlstate|melding"}. De actor staat als set_config met is_local = true, zoals withUser() hem zet.
create function pg_temp.export_as(p_user text, p_strength text default 'password') returns jsonb language plpgsql as $$
declare v_result jsonb;
begin
  perform set_config('app.user_id', p_user, true);
  perform set_config('app.session_strength', p_strength, true);
  set local role app_authenticated;
  begin
    v_result := app.export_me();
  exception when others then
    v_result := jsonb_build_object('fout', sqlstate || '|' || sqlerrm);
  end;
  reset role;
  return v_result;
end $$;

-- Eén auditregel van de export als tekst zonder het tijdstip, gezocht op actie en doeltype.
create function pg_temp.audit_item(p_export jsonb, p_actie text, p_doeltype text) returns jsonb language sql as $$
  select coalesce(
    (select e - 'tijd' from jsonb_array_elements(p_export -> 'audit') e where e ->> 'actie' = p_actie and e ->> 'doeltype' = p_doeltype),
    '"ontbreekt"'::jsonb)
$$;

-- Testgebruikers (better_auth heeft geen RLS; app_migrator is eigenaar). Het ID van B is bewust herkenbaar: het mag nergens
-- in de export van A staan.
insert into better_auth."user" (id, name, email, "emailVerified", "createdAt", last_login_at) values
  ('exp-a', 'Anna Export', 'exp-a@test.local', true, '2026-01-02 10:00:00+00', '2026-03-04 12:00:00+00'),
  ('exp-b-ID-123', 'Bert Beheer', 'exp-b@test.local', true, '2026-01-03 10:00:00+00', null),
  ('exp-c', 'Cor Derde', 'exp-c@test.local', true, '2026-01-04 10:00:00+00', null);
insert into better_auth.account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values
  ('expacc-a', 'exp-a', 'credential', 'exp-a', 'HASH-SECRET-A', now(), now()),
  ('expacc-b', 'exp-b-ID-123', 'credential', 'exp-b-ID-123', 'HASH-SECRET-B', now(), now()),
  ('expacc-c', 'exp-c', 'credential', 'exp-c', 'HASH-SECRET-C', now(), now());
insert into better_auth."twoFactor" (id, secret, "backupCodes", "userId", verified) values
  ('exptf-a', 'TOTP-SECRET-A', 'BACKUP-SECRET-A', 'exp-a', true);
do $$ begin
  perform app.assign_role('exp-a', 'user');
  perform app.assign_role('exp-b-ID-123', 'admin');
  perform app.assign_role('exp-c', 'user');
end $$;
-- Sessies: A heeft er twee (één verlopen), B en C elk één.
insert into better_auth.session (id, "expiresAt", token, "createdAt", "updatedAt", "userId", "userAgent") values
  ('expses-a1', now() + interval '1 day', 'SESSION-TOKEN-A1', '2026-05-01 08:00:00+00', now(), 'exp-a', 'UA-A-actief/1.0'),
  ('expses-a2', now() - interval '30 days', 'SESSION-TOKEN-A2', '2026-01-05 08:00:00+00', now(), 'exp-a', 'UA-A-verlopen/0.9'),
  ('expses-b1', now() + interval '1 day', 'SESSION-TOKEN-B1', now(), now(), 'exp-b-ID-123', 'UA-B-geheim/2.0'),
  ('expses-c1', now() + interval '1 day', 'SESSION-TOKEN-C1', now(), now(), 'exp-c', 'UA-C-geheim/3.0');
-- Mails: A twee, B een; een app-mail kan een ander adres hebben dan het account (recipient).
insert into app.mail_outbox (kind, user_id, recipient) values
  ('core.invitation', 'exp-a', 'ander-adres-a@test.local'),
  ('core.password_reset', 'exp-a', null),
  ('core.invitation', 'exp-b-ID-123', 'adres-van-b@test.local');
-- Auditregels als app_definer: B blokkeerde A (met een ID en een geheim in details), A schreef zelf een regel en blokkeerde C,
-- het systeem (geen actor) schreef een regel over A, en C schreef een regel over B (hoort niet in de export van A).
set local role app_definer;
insert into app.audit_log (actor_id, action, target_type, target_id, request_id, details) values
  ('exp-b-ID-123', 'core.account.block', 'account', 'exp-a', 'req-1', '{"door": "exp-b-ID-123", "notitie": "geheim-van-b"}'),
  ('exp-a', 'note.write', 'note', 'n1', 'req-2', '{"k": "eigen"}'),
  ('exp-a', 'core.account.unblock', 'account', 'exp-c', 'req-3', '{"zelf": "ja"}'),
  (null, 'core.account.reinvite', 'account', 'exp-a', 'req-4', '{"sys": "geheim-systeem"}'),
  ('exp-c', 'note.write', 'account', 'exp-b-ID-123', 'req-5', '{"ruis": "ruis-van-c"}');
reset role;

-- ===== privacy/AC-9: zonder actor een fout (eerst: er is nog geen actor gezet), rechten =====
select is(
  pg_temp.try_as('app_authenticated', 'select app.export_me()'),
  'P0001|UNAUTHENTICATED',
  'app.export_me: zonder actor geeft de functie de fout UNAUTHENTICATED (privacy/AC-9)'
);
select is(
  pg_temp.export_as('') ->> 'fout',
  'P0001|UNAUTHENTICATED',
  'app.export_me: een lege actor geeft dezelfde fout (privacy/AC-9)'
);
select ok(to_regprocedure('app.export_me()') is not null, 'app.export_me: de functie bestaat (privacy/AC-9)');
select results_eq(
  $$select p.prosecdef, p.proowner::regrole::text, p.proconfig @> array['search_path=""'], p.prorettype::regtype::text
    from pg_catalog.pg_proc p where p.oid = to_regprocedure('app.export_me()')$$,
  $$values (true, 'app_definer', true, 'jsonb')$$,
  'app.export_me: security definer, eigenaar app_definer, search_path leeg, returns jsonb (R-DB-09)'
);
select ok(
  exists (select 1 from pg_catalog.pg_proc where oid = to_regprocedure('app.export_me()'))
  and not exists (
    select 1 from pg_catalog.pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = to_regprocedure('app.export_me()') and a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ),
  'app.export_me: public heeft geen execute (privacy/AC-9)'
);
select ok(
  coalesce(not has_function_privilege('app_jobs', to_regprocedure('app.export_me()'), 'execute'), false),
  'app.export_me: app_jobs heeft geen execute (privacy/AC-9)'
);
select ok(
  coalesce(not has_function_privilege('api_user', to_regprocedure('app.export_me()'), 'execute'), false)
  and coalesce(not has_function_privilege('auth_service', to_regprocedure('app.export_me()'), 'execute'), false),
  'app.export_me: api_user en auth_service hebben geen execute (alleen app_authenticated, privacy/AC-9)'
);
select ok(
  coalesce(has_function_privilege('app_authenticated', to_regprocedure('app.export_me()'), 'execute'), false),
  'app.export_me: app_authenticated heeft execute (privacy/AC-9)'
);

-- ===== De vorm van het resultaat voor A =====
create temp table export_a as select pg_temp.export_as('exp-a') as e;
select results_eq(
  $$select array(select k from jsonb_object_keys((select e from export_a)) k order by k)$$,
  $$values (array['account', 'audit', 'mails', 'sessies'])$$,
  'app.export_me: het resultaat heeft precies de sleutels account, sessies, mails en audit (privacy/AC-3)'
);
select is(
  (select (e -> 'account') - 'aangemaakt' - 'laatsteLogin' from export_a),
  '{"id": "exp-a", "naam": "Anna Export", "email": "exp-a@test.local", "rol": "user"}'::jsonb,
  'app.export_me: account bevat id, naam, e-mail en rol van de actor (privacy/AC-3)'
);
select is(
  (select (e -> 'account' ->> 'aangemaakt')::timestamptz from export_a),
  '2026-01-02 10:00:00+00'::timestamptz,
  'app.export_me: account.aangemaakt is de aanmaakdatum van de gebruiker (privacy/AC-3)'
);
select results_eq(
  $$select array(select s ->> 'userAgent' from jsonb_array_elements((select e -> 'sessies' from export_a)) s order by 1)$$,
  $$values (array['UA-A-actief/1.0', 'UA-A-verlopen/0.9'])$$,
  'app.export_me: sessies bevat elke bewaarde rij van A, ook de verlopen, met de ruwe user-agent (privacy/AC-3)'
);
select ok(
  (select bool_and(s ?& array['aangemaakt', 'userAgent'] and (select count(*) from jsonb_object_keys(s)) = 2)
   from jsonb_array_elements((select e -> 'sessies' from export_a)) s),
  'app.export_me: elke sessie heeft alleen aangemaakt en userAgent (privacy/AC-3)'
);
select results_eq(
  $$select array(select m ->> 'soort' from jsonb_array_elements((select e -> 'mails' from export_a)) m order by 1)$$,
  $$values (array['core.invitation', 'core.password_reset'])$$,
  'app.export_me: mails bevat alleen de mails van A, met soort (privacy/AC-4)'
);
select ok(
  (select bool_and(m ?& array['soort', 'status', 'aangemaakt'] and (select count(*) from jsonb_object_keys(m)) = 3
                   and m ->> 'status' <> '')
   from jsonb_array_elements((select e -> 'mails' from export_a)) m),
  'app.export_me: elke mail heeft precies soort, status en aangemaakt, zonder recipient of foutmelding (privacy/AC-3)'
);

-- ===== Geheimen en rijen van anderen ontbreken =====
select ok(
  (select e::text from export_a) !~ '(SESSION-TOKEN|HASH-SECRET|TOTP-SECRET|BACKUP-SECRET|ander-adres-a|adres-van-b)',
  'app.export_me: geen sessietoken, wachtwoordhash, TOTP-geheim, herstelcode of mailadres uit de outbox (privacy/AC-3)'
);
select ok(
  -- Het ID van C mag er wel in: A deblokkeerde C zelf, en een eigen actie houdt zijn doelId (privacy/AC-5, regel 84).
  (select e::text from export_a) !~ '(exp-b-ID-123|UA-B-geheim|UA-C-geheim|Bert|Cor Derde)',
  'app.export_me: geen ID van B en geen naam of rij van B of C in de export van A (privacy/AC-4)'
);

-- ===== privacy/AC-5: het masker op auditregels =====
select is(
  -- Vijf: de vier regels hierboven plus core.role.assign uit app.assign_role('exp-a', 'user') in de seed (zonder actor).
  (select jsonb_array_length(e -> 'audit') from export_a),
  5,
  'app.export_me: audit bevat de vijf regels met A als actor of als doelaccount, niet de regel van C over B (privacy/AC-5)'
);
select is(
  pg_temp.audit_item((select e from export_a), 'core.account.block', 'account'),
  '{"actie": "core.account.block", "doeltype": "account", "doelId": "exp-a", "actor": "ander", "details": {}}'::jsonb,
  'app.export_me: een regel van B over A heeft actor "ander", geen ID van B en details {} (privacy/AC-5)'
);
select ok(
  (select e::text from export_a) !~ '(geheim-van-b|geheim-systeem|ruis-van-c)',
  'app.export_me: details van een ander of het systeem staan nergens in de export, ook niet als ze een ID bevatten (privacy/AC-5)'
);
select is(
  pg_temp.audit_item((select e from export_a), 'note.write', 'note'),
  '{"actie": "note.write", "doeltype": "note", "doelId": "n1", "actor": "zelf", "details": {"k": "eigen"}}'::jsonb,
  'app.export_me: een regel die A zelf schreef heeft actor "zelf" en zijn details (privacy/AC-5)'
);
select is(
  pg_temp.audit_item((select e from export_a), 'core.account.unblock', 'account'),
  '{"actie": "core.account.unblock", "doeltype": "account", "doelId": "exp-c", "actor": "zelf", "details": {"zelf": "ja"}}'::jsonb,
  'app.export_me: een actie van A op een ander account heeft zijn doelId en actor "zelf" (privacy/AC-5)'
);
select is(
  pg_temp.audit_item((select e from export_a), 'core.account.reinvite', 'account'),
  '{"actie": "core.account.reinvite", "doeltype": "account", "doelId": "exp-a", "actor": "systeem", "details": {}}'::jsonb,
  'app.export_me: een regel zonder actor heeft actor "systeem" en details {} (privacy/AC-5)'
);
select ok(
  (select bool_and(a ? 'tijd' and (a ->> 'tijd')::timestamptz is not null) from jsonb_array_elements((select e -> 'audit' from export_a)) a),
  'app.export_me: elke auditregel heeft een tijd die als tijdstip te lezen is (privacy/AC-5)'
);

-- ===== B ziet alleen zijn eigen gegevens (de actor bepaalt de rijen, geen argument) =====
create temp table export_b as select pg_temp.export_as('exp-b-ID-123', 'mfa') as e;
select is(
  (select e -> 'account' ->> 'id' from export_b),
  'exp-b-ID-123',
  'app.export_me: de export van B gaat over B (privacy/AC-4)'
);
select results_eq(
  $$select array(select s ->> 'userAgent' from jsonb_array_elements((select e -> 'sessies' from export_b)) s)$$,
  $$values (array['UA-B-geheim/2.0'])$$,
  'app.export_me: de sessies in de export van B zijn alleen die van B (privacy/AC-4)'
);
select ok(
  -- Het ID van A mag er wel in: B blokkeerde A zelf, en die eigen actie houdt zijn doelId (privacy/AC-5, de assert hieronder).
  (select e::text from export_b) !~ '(UA-A|Anna|SESSION-TOKEN|HASH-SECRET)',
  'app.export_me: geen rij van A in de export van B (privacy/AC-4)'
);
select is(
  pg_temp.audit_item((select e from export_b), 'core.account.block', 'account'),
  '{"actie": "core.account.block", "doeltype": "account", "doelId": "exp-a", "actor": "zelf", "details": {"door": "exp-b-ID-123", "notitie": "geheim-van-b"}}'::jsonb,
  'app.export_me: dezelfde regel heeft in de export van B actor "zelf" en zijn details (privacy/AC-5)'
);

-- ===== Een gebruiker zonder rol, zonder sessies en zonder mails: lege lijsten, geen fout =====
insert into better_auth."user" (id, name, email, "emailVerified") values ('exp-leeg', 'Leeg', 'exp-leeg@test.local', true);
select is(
  (select e - 'account' from (select pg_temp.export_as('exp-leeg') as e) x),
  '{"sessies": [], "mails": [], "audit": []}'::jsonb,
  'app.export_me: zonder sessies, mails en auditregels zijn de lijsten leeg en is er geen fout (randgeval)'
);

select * from finish();
rollback;
