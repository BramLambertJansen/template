---
status: goedgekeurd # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: beheer
model: opus
modelreden: nieuwe security definer-functies en views van app_definer (ADR 0046 punt 18), een wijziging aan de runner in src/core/api/jobs (gelijktijdigheid over instanties, advisory lock) en nieuwe permissies voor een beheerrol
---

# Beheeroverzichten: audit log, taakrondes en mail-outbox

Uitwerking van [ADR 0115](../adr/0115-beheeroverzichten-in-de-template.md) (leidend), met [ADR 0050](../adr/0050-achtergrondtaken-en-mail-outbox.md)
punt 1, 2, 4 en 5 en [ADR 0051](../adr/0051-audit-log-en-avg.md) punt 1, 5, 7 en 14; roadmap ST-22. Risicowerk (rollen, RLS, definer-functies):
aparte tester (R-WORK-04). Afgestemd op `main` van 2026-11-30 (`4aef5f5`).

## Doel

Een admin met MFA ziet in het beheerdeel wat er is vastgelegd (audit log), welke achtergrondtaken liepen of faalden en welke mails
in de wachtrij staan, verstuurd of mislukt zijn, en kan een vastgelopen taak of mail opnieuw starten, zonder adres, link, token,
SMTP-tekst of payload te zien.

## Deel-PR's

| Deel | Inhoud | Wacht op | AC's |
|---|---|---|---|
| **A — audit log** | view `app.audit_entries`, index, permissie `audit-log:read`, contract en route `GET /api/audit-log`, scherm `/admin/audit` | — | AC-1 t/m AC-10, AC-47 |
| **B — taakrondes** | tabel `app.job_runs` met rij in `app.retention`, functies van klasse `job` en `client`, vastleggen en verzoeken in de runner, view `app.job_run_entries`, permissies `job-runs:read` en `job-runs:retry`, twee routes, scherm `/admin/taken` | — (los van A) | AC-11 t/m AC-30 |
| **C — mail-outbox** | view `app.mail_entries`, index, functie `app.retry_mail`, permissies `mail-outbox:read` en `mail-outbox:retry`, twee routes, scherm `/admin/mail` | deel B van spec [mail-outbox](mail-outbox.md) (worker en `CORE_JOB_KEYS.mail = 3`) | AC-31 t/m AC-46 |

Elk deel is een eigen PR met spec-review vooraf (deze spec), tester, developer en aparte review (framework §8). Kritiek werk (RLS,
rollen, definer-functies, `src/core/**`; deel B wijzigt ook ADR 0051): elke deel-PR noemt dat en wacht op de eigenaarmerge; in de
template geen aparte besluit-PR (R-WORK-05). Volgorde volgens
ADR 0115 punt 7: A, B, C; A en B mogen parallel.

## Rollen en wie wat ziet

| Rol | Audit log | Taakrondes | Mail-outbox | Opnieuw starten |
|---|---|---|---|---|
| `user` | `FORBIDDEN` | `FORBIDDEN` | `FORBIDDEN` | `FORBIDDEN` |
| admin zonder MFA | `MFA_REQUIRED` | `MFA_REQUIRED` | `MFA_REQUIRED` | `MFA_REQUIRED` |
| admin met MFA | alle regels, met namen | alle rondes | alle rijen, zonder `recipient` | taak en mail (eigen permissie per soort) |
| een app-rol met `beheer: true` | alleen als de app hem de permissie geeft (`src/shared/permissions.ts`); de views eisen `app.is_mfa_admin()` | idem | idem | idem |
| `app_definer` | eigenaar van de views en functies; `select` op de brontabellen via policies `to app_definer` | idem, plus `insert`/`update` op `app.job_runs` | idem (bestaande grants, ongewijzigd) | — |
| `app_jobs` | niets | alleen `execute` op de nieuwe functies van klasse `job` | niets nieuws | — |
| `api_user`, `auth_service` | niets | niets | niets | niets |

Namen (ADR 0051 punt 7): de naam komt bij het lezen uit `better_auth."user"`. Een `actor_id` of doel-ID zonder gebruiker toont
"Verwijderd account"; een regel zonder actor (`actor_id` null: script of taak) toont "Systeem". Een e-mailadres verschijnt nergens.

## Datawijzigingen (met grants)

Eén migratie per deel, nooit een gecommitte wijzigen (R-DB-07); daarna `pnpm db:generate`. Elke nieuwe functie krijgt een regel in
`db/tests/functies.sql` (klasse `client` of `job`); elke nieuwe policy een pgTAP-test op naam.

### Deel A — `…_audit_entries.sql`

- **Index** `audit_log_at_idx on app.audit_log (at, id)` voor de sortering nieuwste/oudste met cursor; de bestaande indexen
  (`audit_log_actor_idx`, `audit_log_target_idx`, `db/schema.snapshot.sql:1398`, `:1405`) dekken die volgorde niet.
- **View `app.audit_entries`** (`security_barrier`, eigenaar `app_definer`, vorm van `app.accounts`, `db/schema.snapshot.sql:928`–`:962`):
  `id`, `at`, `actor_id`, `actor_name` (`u.name` via left join; null als `actor_id` null is of de gebruiker weg is), `actor_deleted`
  (`actor_id is not null and u.id is null`), `action`, `target_type`, `target_id`, `target_name` (alleen bij `target_type = 'account'`,
  left join), `target_deleted`, `request_id`, `details`; `where (select app.is_mfa_admin())`. Geen `db_role` (intern) en geen kolom
  met e-mail.
- **Grants:** `select` op de view aan `app_authenticated`. De view leest als `app_definer` via de bestaande policy
  `audit_log_definer_select` (`db/schema.snapshot.sql:1586`) en de bestaande allowlist van `app_definer` op `better_auth."user"`
  (`id`, `name`); valt `name` buiten die allowlist, dan stopt de developer en vraagt het (ADR 0014).
- **Bestaande policy `audit_log_select_admin`** (`to app_authenticated`, `db/schema.snapshot.sql:1593`) blijft staan (besluit OV-4).

### Deel B — `…_job_runs.sql`

- **Tabel `app.job_runs`**, RLS aan en geforceerd:

  | Kolom | Type | Regel |
  |---|---|---|
  | `id` | `bigint generated always as identity` primary key | |
  | `job_name` | `text not null` | check `^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$` en `length <= 64` |
  | `started_at` | `timestamptz not null` | tijd van de runner bij de start van de ronde |
  | `ended_at` | `timestamptz` | null = loopt (of hing) |
  | `outcome` | `text` | check in (`succeeded`, `skipped`, `failed`); null precies als `ended_at` null is |
  | `processed` | `integer` | check `>= 0`; null als de taak geen aantal geeft |
  | `batches_run`, `batches_skipped` | `integer not null default 0` | check `>= 0` |
  | `error_class` | `text` | check `^[A-Za-z][A-Za-z0-9_]{0,63}(:[0-9A-Z]{5})?$`; alleen bij `outcome = 'failed'`; de runner normaliseert vooraf (deel B, runner) |
  | `stuck_after_seconds` | `integer not null` | check `between 60 and 86400` |
  | `requested` | `boolean not null default false` | de ronde begon op verzoek van een admin |
  | `retry_requested_at`, `retry_taken_at` | `timestamptz` | `retry_taken_at` alleen als `retry_requested_at` gevuld is |

  Indexen: `job_runs_started_idx (started_at, id)`; `job_runs_retry_idx (job_name) where retry_requested_at is not null and retry_taken_at is null`.
- **Grants en policies** (`to app_definer`, geen policy voor `app_authenticated`, ADR 0115 punt 2): `select`, `delete`, `insert` op de
  kolommen `job_name, started_at, processed, batches_run, batches_skipped, stuck_after_seconds, requested`, `update` op
  `ended_at, outcome, processed, batches_run, batches_skipped, error_class, retry_requested_at, retry_taken_at`. Policies
  `job_runs_definer_select`, `job_runs_definer_insert`, `job_runs_definer_update` (`using (true) with check (true)`) en
  `job_runs_definer_delete` met `using (started_at < (select app.retention_cutoff('app.job_runs')))` (ADR 0051 punt 14).
- **Bewaarcatalogus:** `insert into app.retention values ('app.job_runs', 'started_at', interval '30 days', 'app', 'Taakrondes voor het beheeroverzicht (ADR 0115)')`
  (besluit OV-2). `app.purge_expired` ruimt hem dan op zonder codewijziging.
- **Functies van klasse `job`** (security definer, `set search_path = ''`, eigenaar `app_definer`, `execute` alleen aan `app_jobs`; R-DB-09):
  - `app.start_job_run(p_job_name text, p_started_at timestamptz, p_stuck_after_seconds integer, p_requested boolean) returns bigint`.
    Geen taaknummer in de tabel: niets leest het (verzoeken gaan op naam, de view toont het niet).
  - `app.finish_job_run(p_id bigint, p_outcome text, p_processed integer, p_batches_run integer, p_batches_skipped integer, p_error_class text) returns void`:
    zet alleen een rij met `ended_at is null`; anders niets (geen fout).
  - `app.pending_job_retries() returns setof text`: de `job_name`s met een open verzoek (`job_runs_retry_idx`).
  - `app.take_job_retry(p_job_name text) returns boolean`: zet `retry_taken_at = now()` op elke open verzoekrij van die taak; `true` als er
    minstens één was.
- **Functie van klasse `client`** `app.request_job_retry(p_id bigint) returns void` (security definer, `execute` aan `app_authenticated`):
  1. geen `app.is_mfa_admin()` → `raise exception 'FORBIDDEN' using errcode = '42501'`;
  2. `select … for update` op de rij; geen rij → `raise exception 'NOT_FOUND'` (P0001);
  3. niet herstartbaar (zie "Vastgelopen") of al een open verzoek op deze rij → `raise exception 'NOT_RETRYABLE'` (P0001);
  4. `retry_requested_at = now()`;
  5. auditregel `core.job.retry`, doeltype `job_run`, `target_id` = `p_id`, `details` `{"job": <job_name>}` (besluit OV-6).
  Een tweede verzoek voor dezelfde taak via een andere rij mag: de runner pakt alle open verzoeken van een taak in één keer op.
- **View `app.job_run_entries`** (`security_barrier`, eigenaar `app_definer`): alle kolommen, plus `state`
  (`running`, `succeeded`, `skipped`, `failed`, `stuck`) en `retryable` (boolean), `where (select app.is_mfa_admin())`; `select` aan
  `app_authenticated`.

**Vastgelopen** (besluit OV-1): een ronde is `stuck` als `ended_at is null and started_at < now() - stuck_after_seconds * interval '1 second'`.
Herstartbaar = (`outcome = 'failed'` of `stuck`) en `retry_requested_at is null`. Een ronde met `succeeded` of `skipped` of die nog
binnen haar drempel loopt, is niet herstartbaar (ADR 0115 punt 5). Een oude `failed`-ronde blijft herstartbaar, ook als een latere
ronde van dezelfde taak gelukt is: bewust, want een extra ronde van een taak is onschadelijk (de taak is idempotent per batch, ADR 0050
punt 1), anders dan een extra mail.

**Branded IDs** (R-CODE-05, `db/ids.json`): `app.job_runs.id`, `app.job_run_entries.id`, `app.audit_entries.id` en `app.mail_entries.id`
krijgen `null` (een `bigint`-volgnummer, geen eigen brand; de vorm bewaakt `bigintId`); `app.audit_entries.actor_id` en
`app.mail_entries.user_id` krijgen `UserId`; `app.audit_entries.target_id` krijgt `null` (zoals `app.audit_log.target_id`, `db/ids.json:6`).

### Deel B — runner (`src/core/api/jobs`, geen migratie)

- **`JobDefinition`** (`src/core/api/jobs/runner.ts:12`) krijgt `stuckAfterSeconds?: number` (standaard `JOB_RUN_STUCK_SECONDS = 900`,
  `src/core/shared/limits.ts`, naast `JOBS_INTERVAL_SECONDS` `:89`; `validateJobs` eist 60–86400) en `run` mag
  `Promise<void | { processed: number }>` geven. De core-taken geven hun aantal (opgeruimde rijen; mail: verstuurde mails).
  `validateJobs` eist ook de naamvorm van `job_name` (bij opstart, niet pas in de database). Dat is een breuk voor een app-taak met een
  andere naam: `docs/operations/achtergrondtaken.md` en de notitie bij de template-update noemen hem (de core-namen `core.purge` en
  `core.purge_auth` passen).
- **Opties van `startJobs`**: `retryPollSeconds` (standaard `JOB_RETRY_POLL_SECONDS`) en `recordAfterSeconds` (standaard
  `JOB_RUN_RECORD_AFTER_SECONDS`), zodat integratietests korte tijden gebruiken.
- **Taaknummer** `CORE_JOB_KEYS.jobRuns = 4` (`src/core/api/jobs/lock.ts:10`; 3 is `mail` uit spec mail-outbox deel B): de lock voor
  vastleggen en voor het opvragen van verzoeken. Vastleggen gebruikt `withJob({ name: 'core.job_runs', key: 4 }, …, { wait: true })`
  (kleine transacties, wachten begrensd door de `statement_timeout` van `app_jobs`, ADR 0050 punt 2).
- **Wat wordt vastgelegd** (besluit OV-2), per ronde in `runRound` (`runner.ts:90`): de runner telt via een omhulsel van `withJob` dat
  hij aan `job.run` geeft, de batches met `ran: true` en `ran: false`. Het oppakken van een verzoek (`take_job_retry`) en het vastleggen
  zelf lopen buiten dat omhulsel en tellen niet mee.
  - Loopt een ronde langer dan `JOB_RUN_RECORD_AFTER_SECONDS = 10`, of begon ze op verzoek, dan schrijft de runner een startrij
    (`app.start_job_run`, `started_at` = begin van de ronde) en bij het einde `app.finish_job_run`. De timer start de startrij als
    belofte; het einde wacht eerst op die belofte en gebruikt haar id (faalde de start, dan schrijft het einde start en finish samen).
  - Een kortere ronde schrijft alleen bij het einde, en alleen als ze werk deed of faalde: `failed`, of `processed > 0`, of (zonder
    aantal) `batches_run > 0`. Dan `app.start_job_run` en `app.finish_job_run` samen in één `withJob` (key 4). Een kortere lege of
    overgeslagen ronde schrijft niets.
  - Uitkomst: een exception → `failed` met `errorClass(error)` (`runner.ts:78`, nooit een melding); anders `skipped` als
    `batches_run = 0 and batches_skipped > 0`; anders `succeeded`.
  - Normaliseren: valt de klassenaam van `errorClass` buiten `^[A-Za-z][A-Za-z0-9_]{0,63}$` (bijv. `_a`, `$e` na minificatie, of langer
    dan 64 tekens), dan schrijft de runner `Error`, met behoud van een `:SQLSTATE`-achtervoegsel. Zo faalt `finish_job_run` niet op de
    CHECK en blijft een lange ronde niet ten onrechte open.
  - Vastleggen faalt nooit de ronde: een fout bij `start_job_run` of `finish_job_run` logt alleen `{ job, outcome: 'record_failed',
    errorClass }` en de ronde gaat door (ADR 0115 punt 4). Het vastleggen draait buiten de transacties van de taak.
- **Verzoeken oppakken** (ADR 0115 punt 5): naast de taaklussen draait één lus die elke `JOB_RETRY_POLL_SECONDS = 10`
  `app.pending_job_retries()` aanroept (key 4, try-lock: een andere instantie die net kijkt, laat deze beurt overslaan). Voor elke
  taak in de uitkomst die in dit proces geregistreerd is, maakt de runner de pauze van die taak korter (`pause` `runner.ts:106`, in `loop` `:124`).
  Aan het begin van de volgende ronde roept de lus van die taak `app.take_job_retry(name)` aan in `withJob({ name, key })` van de
  taak zelf (try-lock, dezelfde lock als de batches); alleen bij `true` geldt de ronde als verzoekronde (`requested = true`). Zo pakt
  één instantie een verzoek op, en loopt een batch van de taak nooit twee keer tegelijk. Een verzoek voor een taaknaam die geen
  instantie kent, blijft open (zichtbaar als "Opnieuw starten aangevraagd").
- **`runJobsOnce`** (`runner.ts:149`) legt ook vast (zelfde regels) en pakt open verzoeken op, zonder pollinglus.
- `stop()` stopt ook de pollinglus; een lopende `finish_job_run` maakt zijn transactie af.

### Deel C — `…_mail_entries.sql`

- **Index** `mail_outbox_created_idx on app.mail_outbox (created_at, id)`.
- **View `app.mail_entries`** (`security_barrier`, eigenaar `app_definer`): `id`, `kind`, `user_id`, `account_name`, `account_deleted`
  (left join; door `on delete cascade`, `db/schema.snapshot.sql:1511`, komt dat in de praktijk niet voor), `state` (`queued` als
  `sent_at` en `failed_at` null zijn, `sent`, `failed`), `attempts`, `last_error`, `created_at`, `send_after`, `sent_at`, `failed_at`,
  `retryable`; **nooit `recipient`** (ook niet zolang de rij wacht) en geen `locked_until`. `where (select app.is_mfa_admin())`;
  `select` aan `app_authenticated`. Geen nieuwe policy op `app.mail_outbox`: de view leest via `mail_outbox_definer_select`
  (`db/schema.snapshot.sql:1660`).
- **Herstartbaar** (besluit OV-1): `failed_at is not null`, de soort is een core-soort (`core.invitation`, `core.password_reset`;
  een app-soort heeft een eigen definer-functie, ADR 0050 punt 4) en er is voor dezelfde `(user_id, kind)` geen andere rij die nieuwer
  is (`id` groter) of nog open (`sent_at` en `failed_at` null, ongeacht `id`). Zo maakt de herstart altijd een nieuwe rij: de dedup van
  `app.enqueue_mail` (`db/schema.snapshot.sql:347`–`:353`) vindt geen wachtende rij om alleen `send_after` te verzetten.
- **Functie van klasse `client`** `app.retry_mail(p_id bigint) returns void` (security definer, `execute` aan `app_authenticated`):
  1. geen `app.is_mfa_admin()` → 42501;
  2. de rij lezen; geen rij → `NOT_FOUND`; dan `pg_advisory_xact_lock(1835100524, hashtext(user_id))`, dezelfde lock als
     `app.enqueue_mail` (`db/migrations/20261129120000_mail_outbox.sql:70`), en `select … for update` op de rij; is de rij intussen weg (retentie of cascade), dan ook `NOT_FOUND`;
  3. niet herstartbaar → `NOT_RETRYABLE` (onder de lock ziet een gelijktijdige tweede poging, of een gelijktijdige herinvite, de
     nieuwe rij);
  4. accountstatus uit `app.accounts` (dezelfde volgorde als `status`, `db/schema.snapshot.sql:950`): `core.invitation` eist `invited`
     (`active` → `ALREADY_ACTIVE`, `blocked` → `ACCOUNT_BLOCKED`, `deactivated` → `ACCOUNT_DEACTIVATED`); `core.password_reset` eist
     `active` (`invited` → `ACCOUNT_INVITED`, `blocked`, `deactivated` als hiervoor). Geeft `app.accounts` geen rij (account zonder
     rol: `app.accounts` joint `user_roles`, `db/schema.snapshot.sql:952`), dan `NOT_FOUND`;
  5. auditregel `core.mail.retry`, doeltype `account`, `target_id` = `user_id`, `details` `{"kind": <kind>, "mail": <p_id>}`;
  6. `perform app.enqueue_mail(kind, user_id)` (`db/schema.snapshot.sql:329`): een nieuwe rij; de oude blijft als geschiedenis
     (ADR 0115 punt 5). De worker maakt de link pas bij verzenden en wist oude tokens (ADR 0050 punt 4).

## Routes en foutcodes

Startcode naast accountbeheer (ADR 0115 punt 7): contracten in `src/shared/contracts/`, routes in `src/api/routes/`, opgenomen in
`src/api/app.ts`. Elke route via `defineRoute`, input `.strict()`.

| Methode | Pad | Permissie | Rate limit | Foutcodes |
|---|---|---|---|---|
| GET | `/api/audit-log` | `audit-log:read` | `lezen` | `UNAUTHENTICATED`, `RATE_LIMITED`, `VALIDATION`, `FORBIDDEN`, `MFA_REQUIRED` |
| GET | `/api/job-runs` | `job-runs:read` | `lezen` | idem |
| POST | `/api/job-runs/:id/retry` | `job-runs:retry` | `duur` | idem, plus `NOT_FOUND`, `NOT_RETRYABLE` |
| GET | `/api/mail-outbox` | `mail-outbox:read` | `lezen` | idem als GET |
| POST | `/api/mail-outbox/:id/retry` | `mail-outbox:retry` | `duur` | idem, plus `NOT_FOUND`, `NOT_RETRYABLE`, `ALREADY_ACTIVE`, `ACCOUNT_INVITED`, `ACCOUNT_BLOCKED`, `ACCOUNT_DEACTIVATED` |

- **Permissies** in `src/shared/permissions.ts`, alle vijf `{ roles: ['admin'] }`; admin is een beheerrol, dus core eist MFA.
- **Nieuwe foutcode** `NOT_RETRYABLE` in `src/shared/errors.ts` (status 409), tekst in `src/web/copy/errors.ts`:
  "Dit kan niet opnieuw worden gestart. Het is al gelukt, loopt nog of is al opnieuw gestart." De database geeft hem als
  `raise exception 'NOT_RETRYABLE'` (P0001); `translateDatabaseError` (`src/core/api/errors.ts:72`) maakt er de code van. Overige
  codes bestaan al.
- **Padparameter `:id`** (beide retry-routes): een `bigint`-identiteit. Vorm `^[1-9][0-9]{0,18}$` en waarde `<= 9223372036854775807`,
  als gedeeld schema `bigintId` in `src/shared/contracts/beheer.ts` (nieuw); ongeldig → `VALIDATION` vóór de handler, dus vóór elke
  databaseaanroep. `0`, `-1`, `1e3`, `01`, `9223372036854775808` en `..%2F..%2Fx` geven `VALIDATION`.
- **Lijstinvoer** via `defineListSearch` (spec [lijstpagina](lijstpagina.md)), sorteringen `nieuwste` (standaard) en `oudste`, sleutel
  `(tijd, id)` met `cursorKeys` `[MAX_TIMESTAMP_LENGTH, 20]`; paginagrootte `BEHEER_PAGE_SIZE = 50` in `src/shared/limits.ts`
  (≤ `MAX_PAGE_SIZE`). Cursor met `decodeListCursor`, `q` met `containsPattern` (`#core/api/route/list-query.ts`).
  - audit log: `q` (naam van actor of doel), filter `actie` (enum: de core-acties uit `CORE_AUDIT_ACTIONS` (nieuw, `src/core/shared/audit.ts`)
    plus de sleutels van `auditActions` uit `src/shared/audit.ts`);
  - taakrondes: `q` (taaknaam), filter `toestand` (`bezig`, `gelukt`, `overgeslagen`, `mislukt`, `vastgelopen`);
  - mail-outbox: `q` (accountnaam), filter `toestand` (`wachtrij`, `verstuurd`, `mislukt`).
- **Uitvoer** (zod, `.strict()`; tijden ISO 8601 met offset):
  - `auditEntry`: `id`, `tijd`, `actor` (`{ soort: 'account', id, naam } | { soort: 'verwijderd', id } | { soort: 'systeem' }`), `actie`,
    `doeltype` (nullable), `doel` (`{ id, naam }` met `naam` nullable; null als er geen doel is), `doelVerwijderd`, `requestId`
    (nullable), `details` (`z.record(z.string(), z.json())`).
  - `jobRun`: `id`, `taak`, `start`, `einde` (nullable), `toestand`, `verwerkt` (nullable), `batchesGedraaid`, `batchesOvergeslagen`,
    `foutcode` (nullable), `opVerzoek`, `herstartAangevraagd`, `herstartbaar`.
  - `mailEntry`: `id`, `soort`, `account` (`{ id, naam } | { id, verwijderd: true }`), `toestand`, `pogingen`, `foutcode` (nullable),
    `aangemaakt`, `versturenVanaf`, `verstuurd` (nullable), `mislukt` (nullable), `herstartbaar`. Geen veld voor adres, link,
    token of SMTP-tekst.
  - beide retry-routes: `z.null()`.
- **Foutvolgorde** (`routeHandler`, `src/core/api/http/create-app.ts`): sessie → rate limit → contract (`:id`, query) → rol →
  permissie → MFA → handler. De handler doet geen voor-stap buiten de database; de definer-functie toetst bestaan, herstartbaarheid en
  status in die volgorde, ná de rechtencontrole van de route.

| Samen optredende situaties | Uitkomst |
|---|---|
| geen sessie en ongeldige `:id` | `UNAUTHENTICATED` |
| sessie, rate limit `duur` op, ongeldige `:id` | `RATE_LIMITED` |
| `user`, ongeldige `:id` | `VALIDATION` |
| `user`, geldige `:id` van een herstartbare rij | `FORBIDDEN`; geen auditregel, geen verzoek, geen mail |
| admin zonder MFA, geldige `:id` van een herstartbare rij | `MFA_REQUIRED`; idem |
| admin met MFA, onbekende `:id` | `NOT_FOUND` |
| admin met MFA, gelukte rij of ronde | `NOT_RETRYABLE` |
| admin met MFA, mislukte uitnodiging van een inmiddels actief account | `ALREADY_ACTIVE` (herstartbaarheid gaat vóór status) |

## Koppeling

n.v.t. — geen externe dienst; de overzichten lezen eigen tabellen en versturen niets (de mail-outbox zelf staat in spec mail-outbox).

## Kopieer de vorm van

- `src/api/routes/accounts.ts` — lijstroute met cursor, `q` en filters (`accountsListRoute`), en een actie die een definer-functie in
  `ctx.tx` aanroept en de databasefout laat vertalen (`blockRoute`).
- `src/shared/contracts/accounts.ts` — `defineListSearch` met `cursorKeys`, `defineContract` met `rateLimit: 'duur'`.
- `db/migrations/20261009214212_accounts_view.sql` — view van `app_definer` met `security_barrier` en `app.is_mfa_admin()`.
- `db/migrations/20261129120000_mail_outbox.sql` — tabel met kolomgrants, policies `to app_definer`, rij in `app.retention`, functies
  van klasse `job`.
- `db/tests/accounts.sql` — pgTAP op de view per rol.
- `test/api/accounts.int.test.ts` — integratietests met verboden rol, beheerrol zonder MFA en ongeldige invoer.
- `src/web/features/accounts/accounts-page.tsx` — lijstscherm met `ListToolbar`, filters in de search params en "Meer laden".
- `src/web/routes/_app/admin/accounts.tsx` — route met guard.
- `e2e/accounts.spec.ts` — e2e met axe op 375 en 1280 px.

## Hergebruik en UX

- **Componenten** (bestaand, `node scripts/kit/feiten.mjs componenten`): `PageTitle`, `ListToolbar` (zoeken en filters, spec
  lijstpagina), `DataTable`, `StatusBadge` voor de toestand, `EmptyState`, `AsyncView`, `Notice`, `ConfirmDialog` voor opnieuw starten,
  `Button`, `useToast`, `RelativeTime` (spec relatieve-tijd) met de exacte tijd als titel. Geen nieuw component.
- **Plaats:** schermen in `src/web/features/beheer/` (nieuw: `audit-page.tsx`, `job-runs-page.tsx`, `mail-page.tsx`, `queries.ts`),
  routes `src/web/routes/_app/admin/audit.tsx`, `taken.tsx`, `mail.tsx` met `guard` op de leespermissie en ErrorBoundary. Links op het
  dashboard (`src/web/features/dashboard/dashboard-page.tsx`), elk alleen met zijn permissie; geen nieuwe sidebar-items.
- **Staten per scherm:** laden (skelet van `AsyncView`), leeg (`EmptyState`), fout (`Notice` met `ErrorReference`), bezig (knop
  "Opnieuw starten" uitgeschakeld tijdens de mutatie), gelukt (toast), verouderd (na een retry invalideert de lijst; `NOT_RETRYABLE` toont
  de fouttekst en ververst de lijst).
- **Knop "Opnieuw starten"** alleen bij `herstartbaar` en alleen met de retry-permissie (`can()`); daarna `ConfirmDialog`.
- **Tekst letterlijk** (`src/web/copy/ui.ts`, sleutel `beheer`):
  - dashboard: "Audit log", "Achtergrondtaken", "Mail".
  - titels: "Audit log", "Achtergrondtaken", "Mail".
  - zoekveld: audit "Zoek op naam", taken "Zoek op taak", mail "Zoek op naam".
  - filters: "Actie", "Toestand"; sortering "Nieuwste eerst", "Oudste eerst".
  - kolommen audit: "Tijd", "Door", "Actie", "Doel", "Details". Actor: naam, "Verwijderd account" of "Systeem". Actie: de sleutel
    zelf (bijv. `core.account.block`) tot een app eigen labels toevoegt.
  - kolommen taken: "Taak", "Start", "Einde", "Toestand", "Verwerkt", "Foutcode", "". Toestanden: "Bezig", "Gelukt", "Overgeslagen",
    "Mislukt", "Vastgelopen"; extra label "Op verzoek" en "Opnieuw starten aangevraagd".
  - kolommen mail: "Soort", "Account", "Toestand", "Pogingen", "Foutcode", "Aangemaakt", "Verstuurd of mislukt", "". Soorten:
    `core.invitation` "Uitnodiging", `core.password_reset` "Resetlink", anders de sleutel. Toestanden: "In de wachtrij", "Verstuurd",
    "Mislukt".
  - leeg: "Nog geen regels." / "Nog geen rondes vastgelegd." / "Nog geen mail."
  - knop: "Opnieuw starten"; dialoog taak: titel "Taak opnieuw starten?", tekst "De taak {taak} draait bij de volgende ronde van de
    runner.", bevestigen "Opnieuw starten", annuleren "Annuleren"; dialoog mail: titel "Mail opnieuw versturen?", tekst "Er komt een
    nieuwe mail in de wachtrij; de mislukte blijft in de lijst.", bevestigen "Opnieuw versturen".
  - toast: "Taak staat klaar om opnieuw te starten." / "Mail staat in de wachtrij."
- **Focus en toetsenbord:** zoekveld → filters → sortering → tabel → "Meer laden"; de dialoog zet focus op "Annuleren" en geeft hem bij
  sluiten terug aan de knop (gedrag van `ConfirmDialog`).

## Acceptatiecriteria

### Deel A — audit log

- **beheer/AC-1** — `app.audit_entries` heeft eigenaar `app_definer`, `security_barrier`, `select` alleen voor `app_authenticated` en
  geen kolom `db_role` of e-mail; index `audit_log_at_idx` bestaat. Toets: `db/tests/beheer.sql` (nieuw)
- **beheer/AC-2** — Als `user` en als admin zonder MFA geeft `select` op `app.audit_entries` 0 rijen; als admin met MFA alle rijen.
  Toets: `db/tests/beheer.sql` (nieuw)
- **beheer/AC-3** — `GET /api/audit-log` geeft `FORBIDDEN` voor `user` en `MFA_REQUIRED` voor een admin zonder MFA. Toets:
  `test/api/beheer-audit.int.test.ts` (nieuw)
- **beheer/AC-4** — Een admin met MFA krijgt de regels nieuwste eerst, `BEHEER_PAGE_SIZE` per pagina, en met de cursor de volgende
  pagina zonder dubbele of ontbrekende regel, ook bij gelijke `at`. Toets: `test/api/beheer-audit.int.test.ts` (nieuw)
- **beheer/AC-5** — Een regel van een verwijderd account toont `actor.soort = 'verwijderd'` en `doelVerwijderd = true`; een regel met
  `actor_id` null toont `actor.soort = 'systeem'`. Toets: `test/api/beheer-audit.int.test.ts` (nieuw)
- **beheer/AC-6** — Het antwoord bevat geen e-mailadres van actor of doel (getoetst met een account waarvan naam en e-mail verschillen).
  Toets: `test/api/beheer-audit.int.test.ts` (nieuw)
- **beheer/AC-7** — Filter `actie` en zoeken `q` op naam beperken de regels; een onbekende actie of extra queryveld geeft `VALIDATION`.
  Toets: `test/api/beheer-audit.int.test.ts` (nieuw)
- **beheer/AC-47** — `CORE_AUDIT_ACTIONS` is gelijk aan de verzameling auditacties die de definer-functies in de database schrijven: de
  literals in `pg_proc.prosrc` van schema `app` met precies drie segmenten (`core.<onderwerp>.<actie>`, patroon
  `'core\.[a-z_]+\.[a-z_]+'`); de mailsoorten `core.invitation` en `core.password_reset` hebben er twee en vallen erbuiten, zodat het filter `actie` geen bestaande core-actie weigert. Toets: `test/api/beheer-audit.int.test.ts` (nieuw)
- **beheer/AC-8** — `audit-log:read` is alleen voor `admin` (test per verboden rol). Toets: `src/shared/permissions.test.ts`
- **beheer/AC-9** — `/admin/audit` toont de tabel met de kolommen en teksten uit "Hergebruik en UX", zonder axe-fouten op 375 en
  1280 px; een `user` komt niet op het scherm. Toets: `e2e/beheer-audit.spec.ts` (nieuw)
- **beheer/AC-10** — Het dashboard toont de link "Audit log" alleen met `audit-log:read`. Toets: `src/web/features/dashboard/dashboard-page.test.tsx` (nieuw)

### Deel B — taakrondes

- **beheer/AC-11** — `app.job_runs` heeft RLS aan en geforceerd, precies de vier policies `job_runs_definer_*` `to app_definer`, de
  kolomgrants uit deel B en geen grant of policy voor `app_authenticated`, `app_jobs`, `api_user` of `auth_service`. Toets: `db/tests/job_runs.sql` (nieuw)
- **beheer/AC-12** — `app.retention` heeft de rij voor `app.job_runs` (30 dagen, opruimer `app`); `app.purge_expired` verwijdert een
  ronde ouder dan 30 dagen en laat een jongere staan, ook als `app_definer` direct `delete` probeert. Toets: `db/tests/job_runs.sql` (nieuw)
- **beheer/AC-13** — De CHECK's weigeren: `outcome` zonder `ended_at`, `error_class` bij `succeeded`, een `error_class` met spatie of
  meer dan 70 tekens, `stuck_after_seconds` 59, `retry_taken_at` zonder `retry_requested_at`. Toets: `db/tests/job_runs.sql` (nieuw)
- **beheer/AC-14** — `start_job_run`, `finish_job_run`, `pending_job_retries`, `take_job_retry` zijn klasse `job` (alleen `app_jobs`);
  `request_job_retry` is klasse `client`. Toets: `db/tests/functies.sql`
- **beheer/AC-15** — `app.request_job_retry` als `user` of admin zonder MFA geeft 42501 en verandert niets; als admin met MFA op een
  `failed`-ronde zet hij `retry_requested_at` en schrijft precies één auditregel `core.job.retry` met doeltype `job_run`. Toets: `db/tests/job_runs.sql` (nieuw)
- **beheer/AC-16** — `app.request_job_retry` geeft `NOT_RETRYABLE` voor een `succeeded`-ronde, een `skipped`-ronde, een lopende ronde
  binnen haar drempel en een ronde met een open verzoek; `NOT_FOUND` voor een onbekend id; telkens zonder auditregel. Toets: `db/tests/job_runs.sql` (nieuw)
- **beheer/AC-17** — Een ronde zonder einde met `started_at` ouder dan `stuck_after_seconds` heeft in `app.job_run_entries` `state = 'stuck'`
  en `retryable = true`. Toets: `db/tests/job_runs.sql` (nieuw)
- **beheer/AC-18** — Een ronde die langer duurt dan `JOB_RUN_RECORD_AFTER_SECONDS` heeft tijdens het lopen een rij zonder einde en na
  afloop één rij met uitkomst, aantallen en `ended_at`. Toets: `test/jobs/job-runs.int.test.ts` (nieuw)
- **beheer/AC-19** — Een korte ronde zonder werk (taak geeft `processed: 0`) en een korte overgeslagen ronde schrijven geen rij; een
  korte ronde met `processed > 0` schrijft één rij `succeeded`; een verzoekronde waarin de taak zelf geen batch draait, krijgt
  `batches_run = 0` (het oppakken van het verzoek telt niet als batch). Toets: `test/jobs/job-runs.int.test.ts` (nieuw)
- **beheer/AC-20** — Een ronde die gooit, schrijft één rij `failed` met `error_class` gelijk aan `errorClass(error)` en zonder de
  melding van de fout; een fout met klassenaam `_a` of van 80 tekens geeft `Error` (met behoud van `:SQLSTATE`) en een afgesloten rij. Toets: `test/jobs/job-runs.int.test.ts` (nieuw)
- **beheer/AC-21** — Faalt het vastleggen (functie gooit), dan loopt de ronde gewoon af en logt de runner alleen `record_failed` met de
  foutklasse; eindigt een ronde terwijl de startrij nog geschreven wordt (nep-tijd rond `recordAfterSeconds`), dan is er precies één
  afgesloten rij. Toets: `src/core/api/jobs/runner.test.ts`
- **beheer/AC-22** — Na een verzoek begint de taak binnen `retryPollSeconds` plus de duur van één ronde een nieuwe ronde met
  `requested = true`, ook als haar interval veel langer is; `retry_taken_at` is gezet. Toets: `test/jobs/job-runs.int.test.ts` (nieuw)
- **beheer/AC-23** — Twee runners (twee pools als `app_jobs`) met één open verzoek: precies één verzoekronde, en geen batch van de taak
  loopt in beide tegelijk. Toets: `test/jobs/job-runs.int.test.ts` (nieuw)
- **beheer/AC-24** — `validateJobs` weigert een `stuckAfterSeconds` buiten 60–86400 en een taaknaam buiten de naamvorm. Toets: `src/core/api/jobs/runner.test.ts`
- **beheer/AC-25** — `GET /api/job-runs` geeft `FORBIDDEN` voor `user` en `MFA_REQUIRED` voor een admin zonder MFA; een admin met MFA
  krijgt de rondes nieuwste eerst met cursor, filter `toestand` en zoeken op taaknaam. Toets: `test/api/beheer-taken.int.test.ts` (nieuw)
- **beheer/AC-26** — `POST /api/job-runs/:id/retry` volgt de tabel met gecombineerde fouten (de eerste zeven regels; de regel
  `ALREADY_ACTIVE` geldt alleen voor mail) en geeft bij een `RATE_LIMITED` en `VALIDATION` geen verzoek en geen auditregel. Toets: `test/api/beheer-taken.int.test.ts` (nieuw)
- **beheer/AC-27** — `:id` gelijk aan `0`, `-1`, `1e3`, `01`, `9223372036854775808` of `..%2F..%2Fx` geeft `VALIDATION`. Toets: `src/shared/contracts/beheer.test.ts` (nieuw)
- **beheer/AC-28** — `job-runs:read` en `job-runs:retry` zijn alleen voor `admin` (test per verboden rol). Toets: `src/shared/permissions.test.ts`
- **beheer/AC-29** — `/admin/taken` toont toestand, "Op verzoek" en "Opnieuw starten aangevraagd"; "Opnieuw starten" staat alleen bij
  een herstartbare ronde, vraagt bevestiging en toont daarna de toast; geen axe-fouten op 375 en 1280 px. Toets: `e2e/beheer-taken.spec.ts` (nieuw)
- **beheer/AC-30** — Het antwoord van `GET /api/job-runs` bevat geen veld buiten `jobRun` (geen payload, geen `job_key`). Toets: `test/api/beheer-taken.int.test.ts` (nieuw)

### Deel C — mail-outbox

- **beheer/AC-31** — `app.mail_entries` heeft eigenaar `app_definer`, `security_barrier`, `select` alleen voor `app_authenticated` en
  geen kolom `recipient` of `locked_until`; er is geen nieuwe policy op `app.mail_outbox`. Toets: `db/tests/beheer.sql` (nieuw)
- **beheer/AC-32** — Als `user` en als admin zonder MFA geeft `app.mail_entries` 0 rijen. Toets: `db/tests/beheer.sql` (nieuw)
- **beheer/AC-33** — `app.retry_mail` is klasse `client`. Toets: `db/tests/functies.sql`
- **beheer/AC-34** — `app.retry_mail` als `user` of admin zonder MFA geeft 42501 en verandert niets. Toets: `db/tests/mail_outbox.sql`
- **beheer/AC-35** — Op een mislukte uitnodiging van een uitgenodigd account maakt `app.retry_mail` precies één nieuwe rij (zelfde soort
  en gebruiker, `attempts = 0`), laat de oude rij ongewijzigd en schrijft één auditregel `core.mail.retry` met doeltype `account`.
  Toets: `db/tests/mail_outbox.sql`
- **beheer/AC-36** — `app.retry_mail` geeft `NOT_RETRYABLE` voor een verstuurde rij, een wachtende rij, een mislukte rij met een
  nieuwere rij voor dezelfde gebruiker en soort, een mislukte rij naast een oudere wachtende rij voor dezelfde gebruiker en soort, en
  een rij met een app-soort; telkens zonder nieuwe rij of auditregel. Toets: `db/tests/mail_outbox.sql`
- **beheer/AC-37** — `app.retry_mail` geeft de statuscodes uit deel C stap 4 voor beide soorten (uitnodiging aan een actief, geblokkeerd
  of gedeactiveerd account; resetlink aan een uitgenodigd, geblokkeerd of gedeactiveerd account), zonder nieuwe rij. Toets: `db/tests/mail_outbox.sql`
- **beheer/AC-38** — Twee gelijktijdige `app.retry_mail` op dezelfde rij: één slaagt, de ander geeft `NOT_RETRYABLE`. Een `app.retry_mail`
  gelijktijdig met een herinvite voor hetzelfde account: herinvite eerst → de herstart geeft `NOT_RETRYABLE`; herstart eerst → beide
  slagen (de herinvite verzet via de dedup alleen `send_after`). In alle gevallen is er daarna precies één open rij. Toets: `test/api/beheer-mail.int.test.ts` (nieuw)
- **beheer/AC-39** — Na een retry verstuurt de worker één mail met een nieuwe link; de oude link werkt niet. Toets: `test/api/beheer-mail.int.test.ts` (nieuw)
- **beheer/AC-40** — `GET /api/mail-outbox` geeft `FORBIDDEN` voor `user` en `MFA_REQUIRED` voor een admin zonder MFA; een admin met
  MFA krijgt de rijen nieuwste eerst met cursor, filter `toestand` en zoeken op accountnaam. Toets: `test/api/beheer-mail.int.test.ts` (nieuw)
- **beheer/AC-41** — Het antwoord van `GET /api/mail-outbox` bevat geen adres, link, token of SMTP-tekst, ook niet voor een wachtende rij
  met `recipient`: geen veld buiten `mailEntry`, en de JSON bevat het adres van de ontvanger nergens. Toets: `test/api/beheer-mail.int.test.ts` (nieuw)
- **beheer/AC-42** — `POST /api/mail-outbox/:id/retry` volgt de tabel met gecombineerde fouten (alle acht regels) en maakt bij een
  fout geen rij en geen auditregel. Toets: `test/api/beheer-mail.int.test.ts` (nieuw)
- **beheer/AC-43** — `mail-outbox:read` en `mail-outbox:retry` zijn alleen voor `admin` (test per verboden rol). Toets: `src/shared/permissions.test.ts`
- **beheer/AC-44** — `/admin/mail` toont soort, account, toestand, pogingen en foutcode met de teksten uit "Hergebruik en UX";
  "Opnieuw starten" staat alleen bij een herstartbare rij en zet na bevestigen een nieuwe rij "In de wachtrij" bovenaan; geen
  axe-fouten op 375 en 1280 px. Toets: `e2e/beheer-mail.spec.ts` (nieuw)
- **beheer/AC-45** — `NOT_RETRYABLE` heeft een tekst in `src/web/copy/errors.ts` en status 409. Toets: `src/shared/errors.test.ts`
- **beheer/AC-46** — De securitysuite kent de vijf nieuwe routes (klasse `beheer`, admin met MFA) en de vijf permissies in
  `PERMISSIE_ORACLE`. Toets: `test/security/routes.int.test.ts`

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| API-proces valt weg midden in een lange ronde | de rij blijft zonder einde en wordt na `stuck_after_seconds` "Vastgelopen"; opnieuw starten mag | — |
| Ronde hangt in een levend proces (belofte lost nooit op) | idem; een verzoek blijft open tot de lus van die taak weer vrij is (de runner start geen tweede ronde naast een hangende) | — |
| Verzoek voor een taak die geen instantie meer kent (app-taak verwijderd) | verzoek blijft open, toont "Opnieuw starten aangevraagd"; verdwijnt met de termijn | — |
| Twee admins vragen tegelijk een herstart van dezelfde ronde | rijlock: één slaagt, de ander `NOT_RETRYABLE` | `NOT_RETRYABLE` |
| Retry van een mislukte mail terwijl het account intussen geblokkeerd is | geen rij | `ACCOUNT_BLOCKED` |
| Retry van een mislukte mail van een account zonder rol (aanvaard gat, ADR 0051 punt 9) | geen rij, geen auditregel | `NOT_FOUND` |
| Account verwijderd na een mislukte mail | de rijen verdwijnen mee (`on delete cascade`); de auditregels blijven met het oude ID en tonen "Verwijderd account" | — |
| Admin verliest MFA tijdens het scherm | volgende aanroep `MFA_REQUIRED` | `MFA_REQUIRED` |
| `q` met `%` of `_` | letterlijk gezocht (`containsPattern`) | — |
| Taak geeft geen aantal (`run` geeft `void`) | `processed` null, tonen als "—"; vastleggen op `batches_run` | — |

## Raakt ook

- **Checks:** `check:migrations`, `check:secdef` (nieuwe definer-functies en views), `pnpm test:db` met policies, `db/tests/functies.sql`,
  `db/tests/invarianten.sql` (retentierij), `db/tests/schrijfbaarheid.sql` (insert- en deletepad van `app.job_runs` door `app_definer`).
- **Security:** `test/security/resources.ts` (vijf routes in `routeClassificatie`; geen resource met eigenaar per rij) en
  `test/security/fixtures.ts` (`PERMISSIE_ORACLE`); test per verboden rol in `src/shared/permissions.test.ts` (R-TEST-03).
- **Core (beschermd, akkoord van de eigenaar in de PR van deel B):** `src/core/api/jobs/{runner,lock,core-jobs}.ts`,
  `src/core/shared/limits.ts` (`JOB_RUN_STUCK_SECONDS`, `JOB_RUN_RECORD_AFTER_SECONDS`, `JOB_RETRY_POLL_SECONDS`),
  `src/core/shared/audit.ts` (`CORE_AUDIT_ACTIONS`, deel A); `core.purge` haalt zijn aantal uit de bestaande teruggave van `purgeAppTables` (`src/core/api/db/purge-app.ts:16`).
- **ADR's:** ADR 0051 punt 1 ("core gebruikt alleen doeltype `account`") krijgt in de PR van deel B een Herzien-regel naar ADR 0115
  punt 5 voor doeltype `job_run` (besluit OV-6).
- **Docs:** `docs/operations/achtergrondtaken.md` (vastleggen, vastgelopen, opnieuw starten), `docs/operations/mail-outbox.md` (komt met mail-outbox deel B)
  (deel C: herstel via `/admin/mail`), `docs/gouden-pad.md` alleen als de vorm afwijkt; het verwerkingsregister-sjabloon noemt
  `app.job_runs` (30 dagen).
- **Mail-outbox deel B:** `CORE_JOB_KEYS.mail = 3` staat daar; deze spec neemt 4. Wordt mail-outbox B later gebouwd dan deel B hiervan,
  dan houdt deel B nummer 3 vrij.

## Buiten scope

- Applicatielogs van API en runner (ADR 0115 punt 6).
- Export van de audit log (ADR 0115 punt 1, ADR 0051 punt 8).
- Een detailscherm per regel; labels per auditactie (een app kan ze later toevoegen).
- Opnieuw starten van een app-mailsoort (eigen definer-functie per app-soort, ADR 0050 punt 4).
- Een taak afbreken of uitzetten vanuit het scherm.
- Opname in de core-module (ST-17).

## Testplan

- Per deel eerst de tester (pgTAP, integratie, e2e, stub met definitieve signaturen voor `src/shared/contracts/beheer.ts` en de nieuwe
  runner-opties), dan de developer.
- Bewijs per deel-PR: `pnpm gate:fast`, `pnpm test:db`, `pnpm ui:check`; deel B ook `src/core/api/jobs/runner.test.ts` met nep-tijd voor
  de drempels.
- Prestatie (deel A en C): `explain` in de PR-beschrijving van de eerste pagina en een cursorpagina op 100.000 rijen gebruikt
  `audit_log_at_idx` respectievelijk `mail_outbox_created_idx` (geen seq scan).

## Open vragen

De eigenaar liet op 2026-11-30 de keuze bij OV-1 tot en met OV-4 aan de hoofdsessie ("de meest geschikte optie voor de template,
ook als het meerwerk is; kwalitatief sterk en performant"). De besluiten hieronder volgen dat; de eigenaarmerge is het besluit.

- **OV-1 ✅ besloten** — Wat is "vastgelopen"? Taak: uitkomst `failed`, of geen einde na `stuck_after_seconds` (per taak instelbaar,
  standaard 900 s), vastgelegd per ronde zodat een lange app-taak geen valse melding geeft. Mail: `failed_at` gezet, core-soort en geen
  nieuwere rij voor dezelfde gebruiker en soort. Niet gekozen: één vaste drempel voor alle taken (te kort voor lange app-taken of te
  lang voor de mailtaak), of alleen `failed` (een weggevallen proces laat dan een ronde voor altijd "bezig").
- **OV-2 ✅ besloten** — Welke rondes en hoe lang? Rondes met werk of een fout, plus elke ronde die langer loopt dan 10 s of op verzoek
  begon; bewaartermijn 30 dagen (gelijk aan de mail-outbox). Een korte lege of overgeslagen ronde schrijft niets: de mailtaak (elke 5 s
  per instantie) zou anders ~17.000 rijen per dag per instantie geven zonder informatie. De startrij na 10 s is nodig om een hangende
  ronde te kunnen zien. Niet gekozen: alle rondes (veel schrijfwerk en ruis), alleen fouten (geen bewijs dat een taak liep).
- **OV-3 ✅ besloten** — Rate limit van opnieuw starten: categorie `duur` (`RATE_LIMITS.duur`, `src/shared/limits.ts:18`, 10 per
  minuut), gelijk aan uitnodigen en resetlink; lezen valt onder `lezen`. Een dubbele mail of ronde voorkomt de database (rijlock, open
  verzoek), niet de rate limit. Niet gekozen: `schrijven` (60 per minuut is ruim voor een actie die mail of werk veroorzaakt).
- **OV-4 ✅ besloten** — De bestaande policy `audit_log_select_admin` blijft. Hij geeft hetzelfde als de view (`app.is_mfa_admin()`,
  alleen ID's), ADR 0051 punt 5 noemt hem "exact", en weghalen wijzigt de gebouwde AC's audit/AC-5 (`db/tests/audit_log.sql:155`,
  `:173`) en rollenregister/AC-4 (`test/auth/roles-routes.int.test.ts:279`) zonder winst. ADR 0115 punt 2 geldt zo voor de nieuwe
  bronnen (`app.job_runs`) en voor `app.mail_outbox`, die geen policy voor `app_authenticated` heeft. Niet gekozen: weghalen (dan ook
  een herziening van ADR 0051 punt 5 en twee gebouwde specs).
- **OV-5** — Opnieuw starten van een app-mailsoort? Aanbeveling: niet in de template; de rij toont geen knop (`NOT_RETRYABLE` via de
  API). Een app-soort heeft een eigen definer-functie met eigen actorcontrole (ADR 0050 punt 4); een app die herstart wil, breidt
  `app.retry_mail` in een eigen migratie uit.
- **OV-6** — Doeltype van de auditregel bij een taakherstart. Aanbeveling: `job_run` met het ronde-ID; ADR 0051 punt 1 beperkt core tot
  `account`, maar ADR 0115 punt 5 eist een auditregel per herstart en een taakronde is geen account. De PR van deel B zet de
  Herzien-regel in ADR 0051.
- **OV-7** — Een herstart van een mislukte uitnodiging naast "Opnieuw uitnodigen" in de accountlijst? Aanbeveling: beide houden.
  "Opnieuw uitnodigen" maakt oude links direct ongeldig; de herstart in `/admin/mail` maakt alleen een nieuwe rij (de worker wist de oude
  tokens bij verzenden) en werkt ook voor de resetlink.
