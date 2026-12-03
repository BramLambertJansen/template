---
paths:
  - "db/**"
  - "src/core/api/db/**"
  - "src/api/db/**"
---

# Regels voor `db/` en de database-toegang (`src/core/api/db`; `src/api/db` is gegenereerd)

Letterlijk uit `docs/framework.md`; bij verschil wint het regelboek.

- **R-DB-12** `db/schema.snapshot.sql` is enige schemabestand; `pnpm db:generate` schrijft het met `src/api/db/schema.ts`, nooit met de hand; lees snapshot, niet alle migraties (0042)
- **R-DB-07** Migratie = nieuw bestand in `db/migrations/` (dbmate, geen down, als `app_migrator`); nooit gecommitte migratie wijzigen; versie later dan elke bestaande migratie (`check:migrations`; in een app is een ongewijzigde templatemigratie uitgezonderd, op main vergelijkt de check achteraf met de vorige commit); expand/contract; nooit handmatig aan productie (0042)
- **R-DB-01** Rollen: `app_migrator` (eigenaar, geen superuser), `app_authenticated` (NOLOGIN), `api_user` (NOINHERIT, alleen `SET LOCAL ROLE app_authenticated`), `auth_service`, `app_definer` (NOLOGIN, eigenaar security definer), `app_jobs` (LOGIN, NOINHERIT, achtergrondtaken: geen tabelrechten, alleen `execute` op functies van klasse `job`, niets op `better_auth`); rollen nooit in migraties maar in `db/init/` en het runbook `docs/operations/rollen.md` (0042, 0050)
- **R-DB-05** Elke tabel in `public` of `app` (behalve `public.schema_migrations`), nooit in `better_auth` of `tap`: RLS aan en `FORCE`, expliciete grants met alleen nodige rechten in dezelfde migratie (nooit TRUNCATE, REFERENCES, TRIGGER; PUBLIC niets), policies met `(select app.current_user_id())`, per policy pgTAP-test op naam (0042)
- **R-DB-17** Bewaarcatalogus `app.retention`: elke tabel in `public` en `app` heeft rij; `app.retention_cutoff()` enige bron voor termijnen in policies en triggers; uitzondering op R-DB-05: migratie die tabel aanmaakt zet `app.retention` `no force`, voegt alleen die rij in, dan `force` (0051)
- **R-JOB-05** `app.mail_outbox`: RLS geforceerd, alleen `app_definer` via policies; geen adres-, link- of tokentekst in een rij (core-mail: `{kind, user_id}`, `recipient` alleen voor een app-mail tot verzenden), `last_error` alleen een code uit de vaste lijst, nooit tekst van de mailserver; erin alleen via `app.enqueue_mail` of een eigen security definer per mailsoort, in de transactie van de aanvrager; verzenden door de taak `core.mail` at-least-once met lease, begrensde pogingen en definitieve foutstatus, de link pas bij verzenden (`sendCoreMail`, `src/core/api/auth`); de log van taak en Better Auth bevat geen adres, link of SMTP-tekst (0050)
- **R-TEST-05** CSRF-wijziging heeft matrix uit ADR 0041 als tests; hooks hebben tabeltests; pgTAP begint (na `begin;` en psql-metaregels) met `set search_path = tap, public`, `select plan(n)` vóór de eerste `set local role`, geen `no_plan()` (strikt in `pnpm ratchet`); screenshot-baselines alleen in gepinde Playwright-image (0041, 0045)
- **R-CODE-10** Files kebab-case, components PascalCase, tables and columns snake_case. Everything in git is English: code, identifiers, comments, tests, docs, this rulebook, agent instructions, hooks, scripts, file names, CI, GitHub text (PRs, issues, lessons, review comments) and everything code prints; the agent replies in the language the user writes in. UI text: English by default with a language per app; it stays Dutch until the UI language sets are built. Transition (`docs/english-conversion.md`): existing Dutch text applies until its phase translates it; new files and every text unit a PR adds or rewrites are English, a small edit inside a Dutch unit may stay Dutch; keywords a parser reads (risk map item 1 of that plan, such as statuses, `Toets:` and `aanleiding:`) stay Dutch until their parser reads both. Fixed exceptions: `docs/reviews/`, `docs/roadmap-archief.md`, `docs/glossary.md`, fixtures that test Dutch on purpose, committed migrations, merged changelog fragments and, once built, the Dutch UI language set (0116)
- **R-CODE-07** Bedragen in gehele centen (`Cents`); tijd `timestamptz`/ISO-string; formatteren alleen via `lib/format.ts`; grenzen alleen uit `limits.ts` (CHECK met zelfde waarde krijgt gelijkheidstest) (0040)
- **R-DB-09** `security definer` alleen met `set search_path = ''`, volledig gekwalificeerde namen, eigenaar `app_definer`, geen overload, nooit `alter function … security definer`, niet in `do`-blok of dynamische SQL (fw)
- **R-DB-10** Views: `security_invoker = true`; anders `security_barrier`, namen met schema, `app.`-functie als actorfilter (heuristiek: pgTAP en review), eigenaar `app_definer`; geen materialized views (fw)
- **R-DB-08** Datamigratie over alle rijen: via gereviewde security definer-functie, nooit RLS uitzetten; tabel krijgt policy `to app_definer` met alleen nodige rechten en pgTAP-test (fw)
- **R-DB-11** Elke functie in `public` en `app` staat in functiecatalogus (`db/tests/functies.sql`) als `client`, `intern`, `job` of `auth` (alleen `auth_service`); client-functie controleert actor (0045, 0050, 0075)
- **R-DB-13** `better_auth`-tabellen uit `node scripts/auth-schema.mjs` in migratie met `set local search_path = better_auth;` en `reset search_path;`, nooit `auth migrate`; rijen zijn van Better Auth: nooit direct uit `src/core/api/db` of app-code, alleen via `app_definer`-functie of -view (R-DB-14) of testkit-`asUser` (terugdraaiend) (0041, 0043)
- **R-DB-14** `app_definer` leest uit `better_auth` alleen kolom-allowlist in `db/tests/invarianten.sql` (extra kolom: ADR), schrijft alleen `blocked_at`, `deactivated_at`, `session_version` en verwijdert alleen via `app.delete_account` (delete op `"user"` en `verification`, select `verification."value"`, 0051); FK naar `better_auth."user"`: `on delete cascade` of `set null` (0043, 0051, 0052)
- **R-PROV-02** Geen provider-functies of -schema's (`auth.uid()`, Data API, `storage.*`, `realtime.*`); provider-data-API voor browser uit, smoketest bewijst dat; voor opslag alleen signed URL's van de API, Storage-policies, publieke buckets en listing blijven uit en de smoketest van de app (app-ADR) bewijst dat een browsersessie zonder signed URL niets leest of schrijft (0039, 0060)
- **R-CODE-08** Geen `SET ROLE` of `set_config(…, false)`; `set_config`/`current_setting` alleen in `src/core/api/db` en schema `app` (0042)
- **R-CODE-05** Branded IDs via zod `.brand()`; kolom `id` of `*_id` krijgt brand via FK of `db/ids.json` (of `null` met reden); types per resource apart geëxporteerd (fw)
- **R-DB-03** `withUser(actor, tx => …)` enige ingang: één transactie per request (GET read only), controleert `current_user = session_user`, zet rol, `app.user_id`, `app.session_strength`, `app.request_id` (server-`requestId`) met `set_config(…, true)` (0042, 0051)
- **R-DB-15** `app.audit_log` append-only, RLS geforceerd, regel in dezelfde transactie, details alleen ID's en enums, termijn minstens 1 jaar, lezen alleen een beheerrol met MFA (`app.is_mfa_admin()`). Bekend gat: faalt route-commit na uitnodigen, dan account zonder rol en zonder auditregel (0051, 0092)
- **R-LAAG-06** `src/core/api/db` exporteert alleen `withUser()`, `withJob()` (batch van een achtergrondtaak), `checkJobsDatabase()` (opstartcontrole), `purgeAppTables()` (de taak `core.purge`), `pingDatabase()` (readiness) en `closeDatabase()` (stoppen); de laatste vijf alleen vanuit `src/core/api/server.ts` (lintregel `no-restricted-imports`), `createAuditFn()` uit audit.ts en `readIntegrationSwitch()` uit integration-switch.ts (enige bestanden naast index, testing, types; alleen `app.audit` in `tx`, resp. alleen de schakelaar lezen), `testing.ts` (alleen tests) (0042)

Hoe (geen norm):

- Migratie in dbmate-formaat (`-- migrate:up`); expand/contract: de vorige codeversie blijft werken. Grants en schema's: R-DB-05. De policynaam staat letterlijk in de pgTAP-test (`app_authenticated` heeft geen TEMP). Geld in `bigint`/`integer` centen.
- Security definer: `alter function … owner to app_definer` (`pnpm check:secdef`, R-DB-09). Een view zonder `security_invoker` eist van `check:secdef` een `where` met de actorfilter.
- pgTAP-valkuilen (#1075): toets `proconfig` met `p.proconfig @> array['search_path=""']`, niet als `text[]` in `results_eq` (geen collatie); `-` bindt sterker dan `->`, dus `(e -> 'x') - 'y'`; `app.assign_role` in een seed schrijft zelf een auditregel `core.role.assign`.
- Voorbeeld van R-DB-13: `app.accounts` is een view van `app_definer` op `better_auth."user"`; `app.set_account_blocked` schrijft `blocked_at`. dbmate schrijft `schema_migrations` in dezelfde transactie.
- `pnpm db:generate` draait in de runner op een verse test-database; commit snapshot en `src/api/db/schema.ts` met de migratie. ID's in `db/ids.json` met `brandedId()` uit `src/core/shared/ids.ts`. Een onbekend kolomtype (of `timestamp` zonder tijdzone) laat de generator falen.
- `app.request_id()` leest `app.request_id`, gezet door `withUser()` (R-DB-03). `app.audit_log`: verwijderen na de termijn via `app.retention_cutoff` (R-DB-17); schrijven via `app.audit`/`app.audit_account_action` en door `app.assign_role` en `app.set_account_blocked`.
- `audit.ts` levert `createAuditFn` voor `ctx.audit` (R-LAAG-06). `app.session_strength` is `password` of `mfa` (anders weigert `withUser()`); daarbuiten geeft `app.session_strength()` `none`.

## Gebouwd: waar alles staat

`withUser()` met Drizzle-`tx` en foutvertaling; pgTAP-invarianten (`db/tests/invarianten.sql`: RLS
geforceerd, geen TRUNCATE/REFERENCES/TRIGGER, `better_auth` dicht, niets voor PUBLIC) en de functiecatalogus
(`db/tests/functies.sql`: een nieuwe functie krijgt daar een regel, in dezelfde PR als de migratie); de testkit in
`testing.ts` (`beginTestDb(pool)`: `asUser(rol)`, `withUser` met een savepoint per aanroep, `rollback()`; de pool verbindt
als `app_migrator` en wordt alleen in `test/` gemaakt).
`pnpm db:generate` met `db/schema.snapshot.sql` en `src/api/db/schema.ts` (eigen generator in `scripts/db/`, geen drizzle-kit).
`pnpm check:secdef` (statisch op de migraties, in `gate:fast`; de functiecatalogus is de runtime-kant in `gate:slow`).
`pnpm check:migrations` toetst ook de vorm: geen SQL na `-- migrate:down`, geen `disable row level security` en `no force`
alleen in de vorm van R-DB-17. `db/tests/migratiepoorten.sql`: alleen de schema's `public`, `app`, `better_auth` en `tap`, elke
FK naar `better_auth."user"` met `on delete cascade` of `set null`, unieke policynamen (spec migratiepoorten).
`pnpm check:snapshot` (snapshot-vergelijking, in `gate:slow`) en `check-policies` (elke policy een pgTAP-assert op naam, in `pnpm test:db`).
ST-05 deel C: `app.delete_account` (klasse `client`, `db/migrations/20261201130000_delete_account.sql`;
R-PRIV-02, R-DB-14). ST-03: rol `app_jobs`
(runbook `docs/operations/rollen.md`), `withJob()` en `checkJobsDatabase()`, `app.retention_targets()` en `app.purge_expired`
(klasse `job`), en de mail-outbox `app.mail_outbox` met `app.enqueue_mail` (klasse `client`) en `app.claim_mail`,
`app.mark_mail_sent`, `app.mark_mail_failed` (klasse `job`; R-JOB-05, runbook `docs/operations/mail-outbox.md`).

## Besloten, nog niet gebouwd

ST-22 beheeroverzichten (spec `beheeroverzichten`, goedgekeurd); de eisen staan bij dat roadmap-item (R-DOC-10).
