---
status: goedgekeurd # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet het in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: outbox
model: opus
modelreden: nieuwe security definer-functies en een gewijzigde security definer-view app.accounts (ADR 0046 punt 18), gelijktijdigheid met lease en for update skip locked (punt 18), en de uitnodigingsflow in src/core/api/auth (punt 18)
---

# Mail-outbox zonder token

Geen kop weglaten; "n.v.t. — reden" mag. Ontbreekt een antwoord, dan vraagt de agent het.

Uitwerking van [ADR 0050](../adr/0050-achtergrondtaken-en-mail-outbox.md) (leidend) punt 4 (was ADR 0020 punt 3, sectie Bouwvolgorde stap 9); roadmap ST-03.
De spec [achtergrondtaken](achtergrondtaken.md) is gebouwd en gemerged (deel A bewaarcatalogus, B rol `app_jobs` en klasse `job`, C runner
en `withJob` met de wachtende variant `{ wait: true }`, D `app.purge_expired`; `src/core/api/jobs/`, `src/core/api/db/with-job.ts`,
migraties `20261126120000_app_jobs.sql` en `20261126130000_purge_expired.sql`). Deel A hieronder kan dus beginnen. Afgestemd op de code
van 2026-11-29, ook na de spec [accountbeheer-uitbreiding](accountbeheer-uitbreiding.md) (intrekken, resetlink door een admin, blokkeren).

## Doel

Een uitnodiging zet in de transactie van de admin alleen `{kind, user_id}` in `app.mail_outbox`; een worker in de runner maakt de link pas
bij verzenden, verstuurt at-least-once met lease, begrensde pogingen en een definitieve foutstatus, en de admin ziet in de accountlijst of de
laatste uitnodiging in de rij staat, verstuurd is of mislukt.

## Deel-PR's

| Deel | Inhoud | Wacht op | AC's |
|---|---|---|---|
| **A — database** | migratie `app.mail_outbox`, `app.enqueue_mail` (client), claim/markeer-functies (klasse `job`), rij in `app.retention`, kolom `invitation` in `app.accounts`; pgTAP | — (achtergrondtaken A t/m D staan op `main`) | AC-1 t/m AC-14, AC-35, AC-36, AC-45 |
| **B — worker en uitnodigen omzetten** | mail-taak in `coreJobs`, verzenden via `src/core/api/auth` met zichtbare SMTP-fout, `inviteUser`/`reinviteUser` en de routes enqueuen; bestaande mail-tests wachten op de worker; herstelrunbook | A | AC-15 t/m AC-28, AC-34, AC-37, AC-38, AC-46, AC-47 |
| **C — status voor de admin** | veld `uitnodiging` in het lijstcontract, tekst in de accountlijst, nieuwe meldingstekst | B | AC-29 t/m AC-33 |
| **D — resetlink door een admin via de outbox** | `resetLinkRoute` enqueuet `core.password_reset`, `sendResetLink` wist de tokens vóór de commit, de worker verstuurt alleen bij een actief account; nieuwe meldingstekst; accounts/AC-16 aangepast | C | AC-39 t/m AC-44 |

Deel D volgt uit besluit OV-14 (2026-11-29); de foutcode (OV-15) en de meldingstekst (OV-16) beslist de eigenaar bij de merge van deel D.

## Rollen en wie wat ziet

| Rol | `app.mail_outbox` | `app.enqueue_mail` | claim/markeer |
|---|---|---|---|
| `user` | niets | 42501 (geen admin met MFA) voor core-soorten | — |
| admin zonder MFA | niets | 42501 | — |
| admin met MFA | niets rechtstreeks; status via `app.accounts` | ja, binnen de eigen `withUser`-transactie | — |
| `app_definer` | `select`, `insert` (kolommen), `update` (kolommen), `delete` met termijn, via policies `to app_definer` | eigenaar | eigenaar |
| `app_jobs` | niets rechtstreeks | nee (klasse `client`) | alleen `execute` (klasse `job`) |
| `api_user`, `auth_service` | niets | nee | nee |

Geen policy voor `app_authenticated` (ADR 0050 punt 4). `auth_service` schrijft niets in schema `app`.

## Datawijzigingen (met grants)

### Deel A — migratie `…_mail_outbox.sql`

**Tabel `app.mail_outbox`**, RLS `enable` én `force`:

| Kolom | Type | Regel |
|---|---|---|
| `id` | `bigint generated always as identity primary key` | in `db/ids.json` (brand of `null` met reden) |
| `kind` | `text not null` | CHECK `kind ~ '^[a-z]+(\.[a-z_]+)+$'` |
| `user_id` | `text not null` (OV-4) | `references better_auth."user"(id) on delete cascade` |
| `recipient` | `text` | alleen app-mails naar een adres dat geen account is; core-mails null |
| `send_after` | `timestamptz not null default now()` | |
| `attempts` | `integer not null default 0` | CHECK `attempts >= 0` |
| `locked_until` | `timestamptz` | lease |
| `sent_at`, `failed_at` | `timestamptz` | CHECK niet allebei gevuld |
| `last_error` | `text` | CHECK `last_error in ('SMTP_ERROR', 'ALREADY_ACTIVE', 'NOT_FOUND', 'INTERNAL_ERROR')` (OV-11; geen SMTP-tekst) |
| `created_at` | `timestamptz not null default now()` | |

- CHECK `(sent_at is null and failed_at is null) or recipient is null` (adres weg na verzenden of definitief mislukken).
- Indexen: `(send_after, id) where sent_at is null and failed_at is null` (claim); `(user_id, kind, created_at)` (status, dubbelcontrole, export).
  Geen unieke partiële index (besluit OV-6, 2026-11-29).
- **Grants** (alleen deze): `app_definer` `select`, `insert (kind, user_id, recipient)`, `update (attempts, locked_until, send_after,
  sent_at, failed_at, last_error, recipient)`, `delete`. Niets aan `app_authenticated`, `api_user`, `auth_service`, `app_jobs`, `PUBLIC`.
- **Policies** (zelfde vorm als `app.audit_log`: één policy per commando): `mail_outbox_definer_select` (`for select to app_definer using (true)`),
  `mail_outbox_definer_insert` (`for insert … with check (true)`), `mail_outbox_definer_update` (`for update … using (true) with check (true)`),
  `mail_outbox_definer_delete` (`for delete … using (created_at < (select app.retention_cutoff('app.mail_outbox')))`).
- **Rij in `app.retention`** (`table_name, time_column, keep, purger, reason`): `('app.mail_outbox', 'created_at', '30 days', 'app',
  'mail-outbox (ADR 0051 punt 14)')`. Daarmee geeft `app.retention_targets()` de tabel aan de taak `core.purge` (`purgeAppTables`), die hem
  met `app.purge_expired(p_table regclass, p_batch integer)` in batches van `MAX_PURGE_BATCH` opruimt; geen eigen opruimcode.

**`app.enqueue_mail(p_kind text, p_user_id text) returns void`** — security definer, eigenaar `app_definer`, `set search_path = ''`, geen
overload; `execute` alleen aan `app_authenticated`; klasse `client`. Volgorde:
1. `app.current_user_id()` null → 42501;
2. `p_kind` niet in (`core.invitation`, `core.password_reset`) → 22023 (OV-5);
3. core-soort en niet `app.is_mfa_admin()` → 42501;
4. `pg_catalog.pg_advisory_xact_lock(1835100524, pg_catalog.hashtext(p_user_id))`: de vorm met twee sleutels, met als eerste een eigen
   vaste namespace-int4 voor de outbox (`0x6d61696c`, 'mail' als ASCII; niet `JOB_LOCK_NAMESPACE` `0x6a6f6273`), zodat de lock de
   één-sleutelruimte van de `hashtext(…)`-locks (zoals de laatste-admin-lock) niet deelt (`src/core/api/jobs/lock.ts:1`–`:2`); twee enqueues
   voor dezelfde gebruiker lopen na elkaar, ook als er nog geen rij is;
5. **dubbel** (besluit OV-6, 2026-11-29), in één atomaire opdracht:
   `update app.mail_outbox set send_after = now() where user_id = p_user_id and kind = p_kind and sent_at is null and failed_at is null
   and (locked_until is null or locked_until <= now()) and attempts < 5`, zonder `returning … into` (er kunnen twee wachtende rijen zijn:
   een geclaimde rij die na een herinvite in backoff ging, naast de nieuwe rij; `into` gaf dan P0003, buildreview deel A). Raakt die een of
   meer rijen (`found`), dan is de functie klaar (een rij in backoff gaat bij de volgende ronde; `attempts` blijft); geen rij betekent stap 6. Atomair, omdat Postgres in read committed de WHERE
   na het wachten op een rijlock opnieuw evalueert: een rij die intussen geclaimd werd, valt dan af en er komt een nieuwe rij, in plaats
   van een `send_after` op een rij die al verstuurd wordt. Een rij die nu geclaimd is (`locked_until > now()`) telt niet als wachtend, zie
   het randgeval "opnieuw uitnodigen tijdens verzenden". `attempts < 5`: een rij die al `MAIL_MAX_ATTEMPTS` pogingen had, telt niet als
   wachtend (`app.claim_mail` zet hem op `failed`, zie daar); de 5 is gelijk aan `MAIL_MAX_ATTEMPTS` (gelijkheidstest, zoals bij
   `MAX_PURGE_BATCH`, AC-45); een wijziging van `MAIL_MAX_ATTEMPTS` vraagt dus een nieuwe migratie die deze functie vervangt;
6. insert met `recipient` null (onbekende `p_user_id` → 23503 → `NOT_FOUND`; een null `p_user_id` geeft 23502, geen geplande aanroeper
   geeft null mee).

**Functies van klasse `job`** (security definer van `app_definer`, `set search_path = ''`, `execute` alleen aan `app_jobs`; parameters uit
`limits.ts`):
- `app.claim_mail(p_limit integer, p_lease_seconds integer, p_max_attempts integer) returns table (id bigint, kind text, user_id text, recipient text, attempts integer)`
  (specwijziging na de spec-review, zie het besluitblok): eerst, in dezelfde transactie, zet hij elke rij met `sent_at`/`failed_at` null,
  `attempts >= p_max_attempts` en geen geldige lease (`locked_until is null or locked_until <= now()`; ook een rij in backoff, zodat
  een lagere `MAIL_MAX_ATTEMPTS` geen rij laat hangen) op `failed_at = now()`, `last_error = 'INTERNAL_ERROR'` (de
  laatste poging had geen uitkomst), `recipient = null`, `locked_until = null` (`for update skip locked`). Daarna claimt hij rijen met
  `sent_at`/`failed_at` null, `attempts < p_max_attempts`, `send_after <= now()`, `locked_until` null of verstreken; `order by send_after, id`,
  `for update skip locked`, `limit p_limit`; zet `locked_until = now() + lease`, `attempts = attempts + 1`. Ongeldige parameters
  (`p_limit` < 1, `p_lease_seconds` < 1, `p_max_attempts` < 1, of null) → 22023. Zo gaan er per rij hooguit `p_max_attempts` verzendingen uit, ook als
  elke poging zijn lease verliest.
- **Claim-identiteit** (besluit OV-12, 2026-11-29): een claim is `(id, attempts)` zoals `app.claim_mail` die teruggeeft; `attempts`
  stijgt bij elke claim en verandert nergens anders (ook niet in `app.enqueue_mail`, stap 5). Beide markeer-functies krijgen die waarde mee
  als `p_attempt` en wijzigen de rij alleen als de claim nog van de aanroeper is: `id = p_id and attempts = p_attempt and locked_until > now()
  and sent_at is null and failed_at is null`. Anders (lease verlopen, intussen opnieuw geclaimd, al gemarkeerd, rij weg) wijzigen ze niets,
  zonder fout, en geven `false`. Zo kan een trage eerste poging (SMTP-aanroep langer dan de lease) de uitkomst van een nieuwere poging niet
  overschrijven, en telt een verlopen lease als "niet verstuurd" (de rij gaat opnieuw: at-least-once; nooit "verstuurd" bij een link die een
  herinvite intussen ongeldig maakte).
- `app.mark_mail_sent(p_id bigint, p_attempt integer) returns boolean`: met geldige claim `sent_at = now()`, `recipient = null`,
  `locked_until = null` en `true`; anders niets en `false` (dus ook idempotent).
- `app.mark_mail_failed(p_id bigint, p_attempt integer, p_error text, p_max_attempts integer, p_backoff_seconds integer) returns boolean`: met
  geldige claim `last_error = p_error`; `attempts >= p_max_attempts` of `p_error in ('ALREADY_ACTIVE', 'NOT_FOUND')` → `failed_at = now()`,
  `recipient = null`, `locked_until = null`; anders `send_after = now() + p_backoff_seconds`, `locked_until = null`; `true`. Zonder geldige
  claim niets en `false` (ook `last_error` blijft). Volgorde: eerst de parameters, dan pas de claim. Ongeldige parameters (`p_max_attempts` < 1,
  `p_backoff_seconds` < 0, of null) → 22023, en `p_error` buiten de lijst van `last_error` (ook null) → 23514, ook zonder geldige claim (de functie controleert
  `p_error` zelf tegen dezelfde lijst als de CHECK, zodat een fout in de servercode niet stil `false` geeft).

**`app.accounts`** (`create or replace view`, zelfde opties `security_barrier`, eigenaar `app_definer` en actorfilter
`(select app.is_mfa_admin())`; huidige definitie uit `db/migrations/20261021120000_account_lifecycle.sql`, met de status `blocked`,
`deactivated`, `active`, `invited` in die volgorde): nieuwe laatste kolom `invitation` = van de nieuwste `core.invitation`-rij van de
gebruiker (op `created_at`, `id`): `'failed'` als `failed_at`, `'sent'` als `sent_at`, anders `'queued'`; null zonder rij of als
`status <> 'invited'` (OV-9; dus ook null voor een geblokkeerd of gedeactiveerd account zonder wachtwoord). De generator voegt de kolom toe
aan `src/api/db/schema.ts`.

### Deel B — geen migratie

- **`src/core/shared/limits.ts`** (OV-3, OV-10), naast `JOBS_INTERVAL_SECONDS` en `MAX_PURGE_BATCH`: `MAIL_MAX_ATTEMPTS = 5`,
  `MAIL_BACKOFF_SECONDS = [60, 300, 900, 3600]` (na poging 1 t/m 4; de worker kiest `MAIL_BACKOFF_SECONDS[min(attempts, 4) - 1]`, dus
  nooit `undefined`), `MAIL_LEASE_SECONDS = 300`, `MAIL_CLAIM_BATCH = 10` (hooguit zoveel rijen per ronde, elk met een eigen claim, zie de
  mail-taak), `MAIL_JOBS_INTERVAL_SECONDS = 5`.
- **SMTP-fout zichtbaar** (OV-1 a): Better Auth 1.7.7 vangt een fout uit `sendResetPassword` en logt hem alleen
  (`better-auth/dist/api/routes/password.mjs:82`, `context/create-context.mjs:215`). De callback is nu `createSendResetPassword`
  (`src/core/api/auth/reset-password.ts:38`, ingesteld in `src/core/api/auth/options.ts:139`) met twee takken: zonder credential de
  uitnodiging via `sendInvitation`, met credential de resetmail via `mailing.resetPassword` (plus twee fail-closed-fouten met vaste tekst).
  `src/core/api/auth` zet rond elke aanroep van `sendCoreMail` een `AsyncLocalStorage`-context (`node:async_hooks`, geen nieuwe
  dependency); de callback legt een fout uit elke tak daarin vast, en `sendCoreMail` gooit na `requestPasswordReset` een `MailSendError`
  als er een fout ligt.
- **Geen ruwe SMTP-fout in de log van Better Auth** (besluit OV-13, 2026-11-29): `runInBackgroundOrAwait` logt elke fout die de
  callback gooit volledig met `logger.error("Failed to run background task:", e)` (`better-auth/dist/context/create-context.mjs:215`–`:225`,
  logregels `:219` en `:223`; zonder `logger`-optie naar de console). Een SMTP-afwijzing van nodemailer draagt in `message`/`response` vaak
  het ontvangersadres of de envelop. Daarom vangt de callback zelf elke fout af en **gooit niet**: binnen een `AsyncLocalStorage`-context
  legt hij alleen vast dat er een fout was (geen `message`, geen `cause`, geen fout-object) en lost op, zodat Better Auth niets logt; buiten
  een context (de resetlink door een admin tot deel D gebouwd is, of een app die `requestPasswordReset` direct aanroept) gooit hij een nieuwe `MailSendError` zonder `cause` en zonder tekst van de SMTP-server, zodat Better Auth hooguit die vaste
  melding logt. De oorspronkelijke fout verlaat de callback nooit. Plaats: een nieuwe helper `src/core/api/auth/mail-outcome.ts` (nieuw) (de
  `AsyncLocalStorage`-context, `runWithMailOutcome(work)` voor `sendCoreMail` en `captureMailError(send)` die de fout afvangt en vastlegt);
  `createSendResetPassword` in `reset-password.ts` zet zijn body in `captureMailError(…)`. Geen `logger`-optie in
  `src/core/api/auth/options.ts` (alternatief, niet gekozen: een eigen `logger.log` die alle meldingen van Better Auth saneert, grijpt breder
  in dan dit pad; zie "Buiten scope").
- **`src/core/api/auth/invitations.ts`**: `inviteUser(auth, input, setup)` (`:35`) maakt het account, registreert de compensatie via
  `afterRollback` (`:50`, bestaand) en roept `setup.beforeMail(userId)` aan (rol, auditregel en nu ook de enqueue); **geen**
  `requestPasswordReset` meer en geen `afterCommit` voor mail (`:53`–`:55` vervallen). Een rechtstreekse aanroep zonder app-transactie
  verstuurt dus geen mail meer (zie "Raakt ook"). `reinviteUser(auth, userId)` (`:65`) controleert bestaan en niet-actief (`:71`–`:73`) en
  verwijdert dan **direct, vóór de commit van de route** de oude reset-tokens (de `deleteMany` uit `replaceResetToken`, `:82`–`:88`), zonder
  `requestPasswordReset` en zonder `afterCommit`. Reden: na de commit kan de worker de nieuwe rij al geclaimd en een nieuw token gemaakt
  hebben; een token-delete via `afterCommit` zou dat nieuwe token wissen (verstuurd met dode link). Nieuw `sendCoreMail(auth, { kind, userId })`
  (`src/core/api/auth/core-mail.ts` (nieuw), naast het bestaande `mailing.ts` voor de e-mailwijziging) voor de worker: account opzoeken
  (weg → `NOT_FOUND`; actief bij `core.invitation` → `ALREADY_ACTIVE`, OV-7; in beide gevallen geen mail), oude reset-tokens weg,
  `auth.api.requestPasswordReset` binnen `runWithMailOutcome`, `MailSendError` → `SMTP_ERROR`.
- **`src/api/routes/accounts.ts`**: `inviteRoute` (`:125`) roept in de callback ook `select app.enqueue_mail('core.invitation', id)` aan
  en geeft alleen nog `afterRollback` mee; `reinviteRoute` (`:138`) roept na de service `app.enqueue_mail('core.invitation', id)` aan en geeft
  geen `afterCommit` meer mee. `src/api/services.ts` (`invite` `:80`, `reinvite` `:84`, het type `AppServices.invitations`) volgt de nieuwe
  vorm. `revokeInvitationRoute` blijft ongewijzigd; `resetLinkRoute` verandert pas in deel D.
- **Mail-taak** `core.mail` in `coreJobs` (`src/core/api/jobs/core-jobs.ts:13`), sleutel `CORE_JOB_KEYS.mail = 3`
  (`src/core/api/jobs/lock.ts:10`, naast `purgeAuth: 1` en `purge: 2`), `intervalSeconds: MAIL_JOBS_INTERVAL_SECONDS` (veld van
  `JobDefinition`, `runner.ts:18`; code in `src/core/api/jobs/mail-job.ts` (nieuw)), per ronde hooguit `MAIL_CLAIM_BATCH` keer de lus
  claimen–versturen–markeren, **één rij per claim** (specwijziging na de spec-review): (1) claimen met
  `app.claim_mail(1, MAIL_LEASE_SECONDS, MAIL_MAX_ATTEMPTS)` via de `withJob` uit `JobDeps` (try-variant: een andere instantie die net
  claimt, laat deze ronde overslaan; geen rij, dan stopt de ronde); (2) die rij met `sendCoreMail` buiten elke transactie; (3) markeren met `withJob(…, { wait: true })`
  (`src/core/api/db/with-job.ts`, OV-2 a), zodat markeren nooit wordt overgeslagen, met de `attempts` uit de claim als `p_attempt` (OV-12);
  faalt markeren toch (timeout, database weg), dan verloopt de lease en gaat de mail opnieuw (at-least-once). Geeft markeren `false` (lease
  verlopen, vervangen of rij weg), dan logt de taak alleen de uitkomst `lease_lost` (geen adres, geen fout) en doet verder niets. Uitkomsten als
  foutcode uit de vaste lijst (OV-11). Waarom één rij per claim en geen marge op de resterende lease (`MAIL_LEASE_MARGIN_SECONDS`): met een
  batch onder één lease verliezen de late rijen van een batch hun lease al door de verzendtijd van de eerdere; per claim begint elke
  verzending met een volle lease van 300 s. Een marge vraagt de worker `locked_until` (klok van de database) te vergelijken met de klok van
  het API-proces, en klokverschil maakt die marge onbetrouwbaar; per rij claimen kost alleen een korte transactie per mail. Eén enkele
  verzending die langer duurt dan de lease (geen SMTP-timeouts, OV-12) kan nog steeds dubbel gaan; de grens daarop is `p_max_attempts` in
  `app.claim_mail`.
- **Deps van de runner**: `CoreJobDeps` (`core-jobs.ts:5`) krijgt `sendCoreMail: (mail: { kind; userId }) => Promise<void>`;
  `composeServer` (`src/core/api/server/compose.ts:185`) geeft `(mail) => sendCoreMail(auth, mail)` mee naast `purgeExpired` en
  `purgeAppTables`. `sendInvitation`/SMTP blijven in de config van `createAuth` (`compose.ts:176`); `src/api/server.ts` blijft ongewijzigd.
- **SMTP-timeouts** (besluit OV-12, 2026-11-29): geen; `createSmtpMailer` (`src/core/api/mail/smtp.ts`) blijft ongewijzigd. Een poging die
  langer duurt dan de lease vangt de claim-identiteit op.
- **Runbook** `docs/operations/mail-outbox.md` (nieuw): mislukte uitnodigingen vinden (accountlijst), herstellen ("Opnieuw uitnodigen" in
  het actiemenu), SMTP-storing, at-least-once (een mail kan twee keer gaan; alleen de nieuwste link werkt).

### Deel C — geen migratie

- `accountItem` (`src/shared/contracts/accounts.ts:26`) krijgt `uitnodiging: z.enum(['wachtrij', 'verstuurd', 'mislukt']).nullable()`
  (OV-9); `accountsListRoute` (`src/api/routes/accounts.ts:64`) leest `invitation` in de select en in `accountRow`.
- Statuskolom (`accountStatusText`, `src/web/features/accounts/account-row.tsx:10`, getoond in `:34`; tekst `copy.accounts` in
  `src/web/copy/ui.ts:107`) en meldingstekst (`copy.inviteDialog.sent`, `src/web/copy/ui.ts:179`, gebruikt na uitnodigen
  `src/web/features/accounts/accounts-page.tsx:228` en opnieuw uitnodigen `src/web/features/accounts/row-actions.tsx:112`) volgens
  "Hergebruik en UX".

### Deel D — resetlink via de outbox (besluit OV-14, 2026-11-29)

Geen migratie, tenzij de eigenaar bij OV-15 een nieuwe foutcode kiest (zie daar).

- **`src/core/api/auth/invitations.ts`**: `sendResetLink(auth, userId)` (`:95`) controleert bestaan (`:101`–`:102`) en wist dan **direct,
  vóór de commit van de route** de oude reset-tokens (dezelfde `deleteMany` als `reinviteUser`), zonder `requestPasswordReset` en zonder
  `afterCommit`; zelfde reden als bij `reinviteUser` (deel B): een token-delete na de commit kan het token wissen dat de worker net maakte.
- **`src/api/routes/accounts.ts`**: `resetLinkRoute` (`:170`) houdt de statuscontrole op `app.accounts` en de auditregel
  `core.account.reset_link` (`:171`–`:179`), roept de service aan zonder `afterCommit` en daarna `select app.enqueue_mail('core.password_reset', id)`
  (al in de allowlist, OV-5; de admin met MFA die `accounts:manage` heeft, slaagt in stap 3). Rate limit `duur` en foutcodes blijven.
  `src/api/services.ts` (`sendResetLink` `:88`, type `AppServices.invitations.sendResetLink`) volgt de nieuwe vorm.
- **`sendCoreMail`** (`src/core/api/auth/core-mail.ts` (nieuw), deel B) voor `core.password_reset`: verstuurt alleen bij een actief account, gelijk aan
  `status = 'active'` in `app.accounts`: de gebruiker bestaat, heeft een credential-account en `blocked_at` en `deactivated_at` zijn null
  (gelezen als `auth_service`, zoals `hasCredential` in `reset-password.ts`). Anders geen mail en geen token, en een definitieve fout:
  account weg → `NOT_FOUND`; bestaat maar niet actief (uitgenodigd, geblokkeerd of gedeactiveerd) → de code uit OV-15. Zo kan een
  `core.password_reset`-rij nooit een uitnodiging versturen (de callback kiest de uitnodiging bij een account zonder credential).
  Daarna: oude reset-tokens weg, `requestPasswordReset` binnen `runWithMailOutcome`; de callback verkort de tokenrij tot
  `RESET_LINK_TTL_SECONDS` vanaf het moment van verzenden (`reset-password.ts:38`, ongewijzigd).
- **Dubbel**: twee resetlinks voor hetzelfde account terwijl de eerste rij wacht, geven één rij (stap 5 van `app.enqueue_mail` geldt per
  `(user_id, kind)`); een `core.password_reset`-rij telt niet mee voor de kolom `invitation` (die leest alleen `core.invitation`).
- **Melding** na "Link sturen": `copy` `resetLinkSent` (`src/web/copy/ui.ts:152`) krijgt de tekst uit OV-16.
- **Runbook** `docs/operations/mail-outbox.md`: een resetlink die niet aankomt, staat niet in de accountlijst; herstel is opnieuw een
  resetlink sturen.

## Routes en foutcodes

Geen nieuwe routes, permissies of foutcodes.

| Methode | Pad | Permissie | Foutcodes | Wijziging |
|---|---|---|---|---|
| POST | `/api/accounts/invite` | `accounts:invite` | ongewijzigd | mail via de outbox; succes = rij staat erin (B) |
| POST | `/api/accounts/:id/reinvite` | `accounts:invite` | ongewijzigd (`NOT_FOUND`, `ALREADY_ACTIVE`) | oude links direct ongeldig, mail via de outbox (B) |
| GET | `/api/accounts` | `accounts:read` | ongewijzigd | veld `uitnodiging` per item (C) |
| POST | `/api/accounts/:id/reset-link` | `accounts:manage` | ongewijzigd (`NOT_FOUND`, `ACCOUNT_INVITED`, `ACCOUNT_BLOCKED`, `ACCOUNT_DEACTIVATED`, `VALIDATION`, `RATE_LIMITED`, `FORBIDDEN`, `MFA_REQUIRED`) | oude links direct ongeldig, mail via de outbox (D) |

Een SMTP-fout bereikt de route niet meer: de route faalt alleen als de transactie faalt. `POST /api/accounts/:id/revoke-invitation`
verandert niet. De foutcode uit OV-15 is alleen een waarde van `last_error`, geen foutcode van een route.

## Koppeling

n.v.t. — geen nieuwe externe dienst; alleen de bestaande SMTP-verbinding (`createSmtpMailer`, `src/core/api/mail/smtp.ts`), ongewijzigd
(besluit OV-12).

## Kopieer de vorm van

- `db/migrations/20261013100000_audit_log.sql` — het policy-patroon `to app_definer` met één policy per commando en een delete-policy op
  `app.retention_cutoff(…)` (vorm van `app.audit_log`), voor `app.mail_outbox`.
- `db/migrations/20261126130000_purge_expired.sql` — een functie van klasse `job`: security definer van `app_definer`,
  `set search_path = ''`, `revoke all … from public`, `execute` alleen aan `app_jobs`, 22023 bij ongeldige parameters; voor `app.claim_mail`,
  `app.mark_mail_sent` en `app.mark_mail_failed`.
- `src/api/routes/accounts.ts` — `inviteRoute` en `reinviteRoute`: rol, auditregel en nu de enqueue in de transactie van de admin.

## Hergebruik en UX

- **Bestaande componenten:** `Table`/`TableCell` en `AsyncView` (accountlijst; statuscel in `src/web/features/accounts/account-row.tsx:34`),
  het menu-item "Opnieuw uitnodigen" in het actiemenu (`src/web/features/accounts/row-actions.tsx`) als herstel, `Notice` voor de melding na
  (opnieuw) uitnodigen (`src/web/features/accounts/accounts-page.tsx:157`, zoals nu). Geen badge, geen nieuw component (besluit OV-8).
- **Hergebruik API/database:** `withUser`-transactie van de route, `withJob` (beide varianten) en `coreJobs`/`startJobs` (spec
  achtergrondtaken), de tokenverwijdering uit `replaceResetToken`, het policy-patroon `to app_definer` van `app.audit_log`, de view
  `app.accounts`, `app.retention`/`app.purge_expired` voor het opruimen, de testharnassen met Mailpit (`waitForMail` in
  `test/api/account-harness.ts:137`, `invitationLink` in `e2e/support/accounts.ts:93`).
- **Staten per scherm:** accountlijst ongewijzigd (laden, leeg, fout via `AsyncView`); per uitgenodigd account: wachtrij, verstuurd, mislukt;
  verouderd: de lijst ververst niet vanzelf (zoals nu).
- **Alle zichtbare tekst letterlijk** (besluit OV-8, 2026-11-29), platte tekst in de statuskolom:

| Toestand | Tekst |
|---|---|
| uitgenodigd, geen rij (`null`) of `verstuurd` | Uitgenodigd |
| uitgenodigd, `wachtrij` | Uitgenodigd · mail in de wachtrij |
| uitgenodigd, `mislukt` | Uitgenodigd · mail mislukt |
| melding (`Notice`) na uitnodigen en opnieuw uitnodigen; vervangt "Uitnodiging verstuurd naar {email}." | Uitnodiging voor {email} staat klaar om te versturen. |
| melding (`Notice`) na "Link sturen" (deel D); vervangt "Resetlink verstuurd naar {email}." | de tekst uit OV-16 (aanbeveling: "Resetlink voor {email} staat klaar om te versturen.") |

- **Focusvolgorde en toetsenbord:** ongewijzigd; geen nieuw bedienbaar element.

## Acceptatiecriteria

### Deel A — database

- **outbox/AC-1** — `app.mail_outbox` heeft RLS aan en geforceerd, de kolommen, CHECKs en indexen uit deel A en precies de grants en vier policies;
  `app_authenticated`, `api_user`, `auth_service` en `app_jobs` hebben geen recht. Toets: `db/tests/mail_outbox.sql`
- **outbox/AC-2** — `mail_outbox_definer_select: …`, `mail_outbox_definer_insert: …`, `mail_outbox_definer_update: …` — als `app_definer` slagen
  ze; als `app_authenticated` faalt elk met 42501. Toets: `db/tests/mail_outbox.sql`
- **outbox/AC-3** — `mail_outbox_definer_delete: …` — als `app_jobs` verwijdert `app.purge_expired('app.mail_outbox', 1000)` een rij van 31 dagen
  en laat een rij van 29 dagen staan; `app.retention_targets()` bevat `app.mail_outbox`. Toets: `db/tests/mail_outbox.sql`, `db/tests/purge_expired.sql`
- **outbox/AC-4** — `app.enqueue_mail('core.invitation', id)` door een admin met MFA zet één rij met `recipient` null, `attempts` 0 en `send_after` ≈ now. Toets: `db/tests/mail_outbox.sql`, `test/jobs/mail-enqueue.int.test.ts`
- **outbox/AC-5** — `app.enqueue_mail` weigert: lege actor (42501), `user` en admin zonder MFA bij een core-soort (42501), soort `app.onbekend`
  (22023), onbekende gebruiker (23503). Toets: `db/tests/mail_outbox.sql`, `test/jobs/mail-enqueue.int.test.ts`
- **outbox/AC-6** — Een enqueue in een transactie die daarna terugdraait (bijv. door een fout na de auditregel) laat geen rij achter. Toets: `db/tests/mail_outbox.sql`, `test/jobs/mail-enqueue.int.test.ts`
- **outbox/AC-7** — Dubbel: een tweede `app.enqueue_mail` voor dezelfde gebruiker en soort terwijl de eerste rij wacht, voegt geen rij toe;
  staat die rij in backoff (`send_after` 60 min vooruit, `locked_until` null), dan is `send_after` daarna ≈ now en `attempts` ongewijzigd; is de
  eerste rij geclaimd (`locked_until > now()`), dan komt er een tweede rij; is de lease verstreken, dan niet. Twee gelijktijdige enqueues
  (twee verbindingen) geven één rij. Toets: `db/tests/mail_outbox.sql`, `test/jobs/mail-enqueue.int.test.ts`
- **outbox/AC-8** — `app.claim_mail` met twee gelijktijdige verbindingen claimt een rij nooit twee keer (racetest); `attempts` stijgt met 1;
  een geclaimde rij wordt pas na `locked_until` opnieuw geclaimd; een rij met `send_after` in de toekomst niet. Toets: `db/tests/mail_outbox.sql`, `test/jobs/mail-claim.int.test.ts`
- **outbox/AC-9** — `app.mark_mail_sent` zet `sent_at` en maakt `recipient` leeg; twee keer aanroepen verandert niets meer. Toets: `db/tests/mail_outbox.sql`, `test/jobs/mail-claim.int.test.ts`
- **outbox/AC-10** — `app.mark_mail_failed` met `SMTP_ERROR` onder `p_max_attempts` zet `send_after` vooruit met `p_backoff_seconds`; op
  `p_max_attempts`, of met `ALREADY_ACTIVE`/`NOT_FOUND`, zet hij `failed_at` en maakt `recipient` leeg; `p_error` buiten de lijst faalt
  (23514), getoetst met een geldige claim én met een verlopen claim (de parametercontrole gaat vóór de claimcontrole); `p_max_attempts` 0 en
  `p_backoff_seconds` −1 falen (22023), ook zonder geldige claim. Toets: `db/tests/mail_outbox.sql`, `test/jobs/mail-claim.int.test.ts`
- **outbox/AC-11** — Claim/markeer-functies: klasse `job`, alleen uitvoerbaar voor `app_jobs`; `app.enqueue_mail` klasse `client`. Toets: `db/tests/functies.sql`
- **outbox/AC-12** — Verwijderen van `better_auth."user"` neemt de outbox-rijen van die gebruiker mee (cascade). Toets: `db/tests/mail_outbox.sql`
- **outbox/AC-13** — `app.accounts.invitation` is `queued`, `sent` of `failed` volgens de nieuwste `core.invitation`-rij, null voor een actief
  account en zonder rij; de view toont niets aan een `user` of admin zonder MFA (bestaande asserts blijven groen). Toets: `db/tests/accounts.sql`
- **outbox/AC-14** — `pnpm check:secdef`, `pnpm check:snapshot` groen; `check-policies` vindt elke policy op naam; de invariant
  bewaarcatalogus en jobs/AC-3 kennen de nieuwe rij. Toets: `db/tests/invarianten.sql`, `db/tests/purge_expired.sql`
- **outbox/AC-35** — Vervangen claim: rij geclaimd met `attempts` 1, lease kunstmatig verlopen, opnieuw geclaimd (`attempts` 2). Dan geven
  `app.mark_mail_sent(id, 1)` en `app.mark_mail_failed(id, 1, 'SMTP_ERROR', …)` `false` en blijft de rij exact gelijk (`sent_at`, `failed_at`,
  `last_error`, `send_after`, `locked_until`, `recipient`); `app.mark_mail_sent(id, 2)` geeft `true` en zet `sent_at`. Ook met
  `p_max_attempts` 1 zet de oude poging geen `failed_at`. Toets: `db/tests/mail_outbox.sql`
- **outbox/AC-36** — Verlopen claim zonder nieuwe claim: na het verlopen van `locked_until` geven beide markeer-functies met de oude `attempts`
  `false` en wijzigen niets; de volgende `app.claim_mail` claimt de rij opnieuw. Met een geldige claim geven ze `true` (AC-9, AC-10); een
  tweede `app.mark_mail_sent` geeft `false`. Toets: `db/tests/mail_outbox.sql`
- **outbox/AC-45** — Pogingen begrensd: een rij met `attempts` 5 en een verlopen lease wordt door `app.claim_mail(10, 300, 5)` niet geclaimd
  (de functie geeft geen rij terug) en staat daarna op `failed_at` met `last_error = 'INTERNAL_ERROR'`, `recipient` null en `locked_until`
  null, zodat `app.accounts.invitation` `failed` toont; een rij met `attempts` 5 en `locked_until` null (in backoff) gaat ook op
  `failed`; dezelfde rij met `attempts` 4 wordt wél geclaimd (`attempts` 5). Een
  `app.enqueue_mail` voor een rij met `attempts` 5 en verlopen lease voegt een nieuwe rij toe (de oude telt niet als wachtend).
  `p_max_attempts` 0 → 22023. De constante in stap 5 van `app.enqueue_mail` is gelijk aan `MAIL_MAX_ATTEMPTS` (gelijkheidstest).
  Toets: `db/tests/mail_outbox.sql`, `test/jobs/mail-claim.int.test.ts`

### Deel B — worker en uitnodigen

- **outbox/AC-15** — `POST /api/accounts/invite` geeft 200 zonder dat er een mail weg is; daarna staat er één `core.invitation`-rij en de
  auditregel uit dezelfde commit; na één ronde van `core.mail` staat er één uitnodiging in Mailpit en is de link geldig. Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-16** — Met SMTP onbereikbaar slaagt uitnodigen (200); na een ronde heeft de rij `last_error = 'SMTP_ERROR'`, `sent_at` null en
  `send_after` 60 s later (de SMTP-fout komt dus door Better Auth heen); na herstel van SMTP wordt hij verstuurd (ST-03: SMTP-uitval). Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-17** — Na 5 mislukte pogingen staat `failed_at`, is `recipient` leeg en toont `app.accounts` `failed`; "Opnieuw uitnodigen" zet
  een nieuwe rij die wel verstuurd wordt (herstelbaar). Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-18** — Crash na claimen (worker stopt tussen claim en markeren): na het verlopen van de lease claimt een volgende ronde de rij
  opnieuw en verstuurt hem; de mail kan dan twee keer zijn gegaan, nooit nul keer (at-least-once). Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-19** — Bij een dubbele verzending werkt alleen de link uit de nieuwste mail; de oudere geeft `INVITATION_INVALID`. Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-20** — Twee runners tegelijk (twee `startJobs` op dezelfde database): elke rij wordt één keer geclaimd per lease, en elke
  geclaimde rij wordt gemarkeerd (ook als de andere runner op dat moment claimt: wachtende variant). Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-21** — `POST /api/accounts/:id/reinvite` maakt de vorige link direct ongeldig en zet een rij (of hergebruikt een wachtende,
  AC-7); `NOT_FOUND` en `ALREADY_ACTIVE` laten geen rij en geen auditregel achter. Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-22** — Opnieuw uitnodigen tijdens verzenden: de worker heeft rij R geclaimd en de link gemaakt; een reinvite verwijdert die link
  en zet een nieuwe rij R2 (R is geclaimd); R wordt `sent`, R2 wordt daarna verstuurd, de lijst toont eerst `wachtrij` en daarna `verstuurd`,
  en de link uit de mail van R2 werkt. Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-34** — Opnieuw uitnodigen tijdens backoff (eerste poging faalde met `SMTP_ERROR`, SMTP weer bereikbaar): er komt geen tweede
  rij, de bestaande rij wordt bij de eerstvolgende ronde verstuurd (niet pas na de backoff), en de link uit die mail werkt. Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-23** — Faalt de transactie van de route na het aanmaken van het account (bijv. de auditregel), dan is er geen rij, geen mail en
  geen account (bestaand: `inviteUser` verwijdert het). Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-24** — Een rij voor een account dat intussen actief is of niet meer bestaat: geen mail, `failed_at` met `ALREADY_ACTIVE` resp.
  `NOT_FOUND`, geen nieuwe poging. Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-25** — Geen enkele rij of logregel van de worker of van Better Auth bevat een e-mailadres, link of token (controle op tabel en
  log na AC-15 t/m AC-17; de SMTP-tekst zelf: AC-38). Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-26** — `user` en admin zonder MFA op invite en reinvite: `FORBIDDEN` resp. `MFA_REQUIRED`, geen rij. Toets: `test/api/mail-outbox.int.test.ts` (nieuw)
- **outbox/AC-27** — E2E: uitnodigen → mail komt binnen enkele seconden (interval 5 s) → wachtwoord instellen werkt (bestaande flow in
  `e2e/accounts.spec.ts`). Toets: `e2e/accounts.spec.ts` (nieuw)
- **outbox/AC-28** — `docs/operations/mail-outbox.md` beschrijft vinden, herstellen en at-least-once, en het verschil tussen de twee
  eindcodes: `SMTP_ERROR` (server weigerde of onbereikbaar) en `INTERNAL_ERROR` (geen uitkomst, de mail kan wel zijn aangekomen; eerst de
  mailbox laten nakijken, dan opnieuw uitnodigen). Toets: `test/docs/mail-outbox-runbook.test.ts` (nieuw)
- **outbox/AC-37** — Race met verlopen lease (twee runners, nep-mailer met instelbare vertraging en uitkomst; de lease verloopt in de test door een korte `p_lease_seconds` of door `locked_until` in het verleden te zetten): runner A
  claimt, zijn verzending duurt langer dan de lease; runner B claimt dezelfde rij en verstuurt met succes; daarna faalt A met `SMTP_ERROR`.
  De rij blijft `sent` (B), zonder `last_error` en zonder backoff; A logt `lease_lost`. Omgekeerd (B faalt, A slaagt laat) blijft de
  uitkomst van B staan (backoff op basis van `attempts` 2), en de rij wordt daarna opnieuw verstuurd. Toets: `test/jobs/mail-lease-race.int.test.ts` (nieuw)
- **outbox/AC-38** — Een SMTP-afwijzing waarvan de tekst het ontvangersadres bevat (nep-mailer die gooit met `550 <adres>: rejected`) leidt
  tot `last_error = 'SMTP_ERROR'` (AC-16), en noch de log van Better Auth (`console` en `logger`, opgevangen in de test) noch die van de worker
  bevat het adres, de link, het token of de tekst van de SMTP-server; Better Auth logt geen "Failed to run background task" voor deze
  aanroep. Unit naast de helper (`src/core/api/auth/mail-outcome.test.ts` (nieuw)): binnen een context lost `captureMailError` op en is de fout
  vastgelegd zonder tekst; buiten een context gooit hij een `MailSendError` zonder `cause` en zonder de SMTP-tekst. Toets: `test/api/mail-outbox.int.test.ts` (nieuw), `src/core/api/auth/mail-outcome.test.ts` (nieuw)
- **outbox/AC-46** — Trage SMTP die wel accepteert (nep-mailer waarvan elke verzending langer duurt dan een korte lease, zodat elke markering
  `false` geeft): voor één rij gaan er over alle rondes samen hooguit `MAIL_MAX_ATTEMPTS` verzendingen uit; daarna staat de rij op
  `failed_at` en volgt er geen verzending meer, ook niet na nog drie rondes. Toets: `test/jobs/mail-lease-race.int.test.ts` (nieuw)
- **outbox/AC-47** — Eén rij per claim: een ronde met 3 wachtende rijen en een nep-mailer roept `app.claim_mail` aan met `p_limit` 1 en
  `p_max_attempts` `MAIL_MAX_ATTEMPTS`, claimt pas na het markeren van de vorige rij de volgende, en stopt na `MAIL_CLAIM_BATCH` claims of bij
  de eerste claim zonder rij; de backoff na poging 5 of hoger is `MAIL_BACKOFF_SECONDS[3]` (nooit `undefined`). Toets: `src/core/api/jobs/mail-job.test.ts` (nieuw)

### Deel C — status voor de admin

- **outbox/AC-29** — `GET /api/accounts` geeft `uitnodiging` `wachtrij`, `verstuurd` of `mislukt` voor een uitgenodigd account en `null` voor
  een actief of geblokkeerd account; de response is strict (contracttest). Toets: `test/api/accounts.int.test.ts` (nieuw)
- **outbox/AC-30** — De accountlijst toont bij een uitgenodigd account letterlijk de tekst uit de teksttabel per toestand; bij "mislukt" staat
  "Opnieuw uitnodigen" in het actiemenu van de rij (zoals bij elk uitgenodigd account). Toets: `e2e/mail-outbox.spec.ts` (nieuw)
- **outbox/AC-31** — Na uitnodigen en opnieuw uitnodigen toont de `Notice` "Uitnodiging voor {email} staat klaar om te versturen."; de tekst
  "Uitnodiging verstuurd naar" komt niet meer voor. Toets: `e2e/mail-outbox.spec.ts` (nieuw)
- **outbox/AC-32** — Een `user` ziet de lijst niet (bestaand); de nieuwe kolom lekt niets via de view. Toets: `db/tests/accounts.sql` (nieuw), `test/api/accounts.int.test.ts` (nieuw)
- **outbox/AC-33** — Axe zonder fouten op de accountlijst met de drie toestanden (e2e met CSP aan). Toets: `e2e/mail-outbox.spec.ts` (nieuw)

### Deel D — resetlink via de outbox

- **outbox/AC-39** — `POST /api/accounts/:id/reset-link` voor een actieve `user` geeft 200 zonder dat er een mail weg is; daarna staat er één
  `core.password_reset`-rij en de auditregel `core.account.reset_link` uit dezelfde commit, en werkt een eerdere resetlink al niet meer; na één
  ronde van `core.mail` staat de resetmail (soort `reset`) in Mailpit en werkt de link. Toets: `test/api/mail-outbox-reset.int.test.ts` (nieuw)
- **outbox/AC-40** — De weigeringen van de route (`NOT_FOUND`, `ACCOUNT_INVITED`, `ACCOUNT_BLOCKED`, `ACCOUNT_DEACTIVATED`, `FORBIDDEN`,
  `MFA_REQUIRED`, `VALIDATION`) laten geen rij en geen auditregel achter, en wissen geen tokens. Toets: `test/api/mail-outbox-reset.int.test.ts` (nieuw)
- **outbox/AC-41** — Een `core.password_reset`-rij voor een account dat tussen aanvraag en verzending geblokkeerd, gedeactiveerd of verwijderd
  is: geen mail en geen nieuwe tokenrij, `failed_at` met `NOT_FOUND` (verwijderd) resp. de code uit OV-15 (niet actief), geen nieuwe poging;
  er gaat nooit een uitnodiging uit voor deze soort. Toets: `test/api/mail-outbox-reset.int.test.ts` (nieuw)
- **outbox/AC-42** — De tokenrij uit een resetmail via de outbox verloopt uiterlijk `RESET_LINK_TTL_SECONDS` na het verzenden; twee
  resetlinks terwijl de eerste rij wacht, geven één rij en één mail (AC-7 voor `core.password_reset`). Toets: `test/api/mail-outbox-reset.int.test.ts` (nieuw)
- **outbox/AC-43** — Met SMTP onbereikbaar slaagt de route (200); de rij krijgt `last_error = 'SMTP_ERROR'` en backoff, zonder adres, link of
  tekst van de SMTP-server in rij of log; na herstel van SMTP wordt de resetmail verstuurd. Toets: `test/api/mail-outbox-reset.int.test.ts` (nieuw)
- **outbox/AC-44** — Na "Link sturen" toont de `Notice` de tekst uit OV-16; de tekst "Resetlink verstuurd naar" komt niet meer voor; e2e:
  resetlink sturen → mail komt binnen enkele seconden → nieuw wachtwoord instellen werkt. Toets: `src/web/features/accounts/account-reset-link.test.tsx` (nieuw),
  `e2e/account-reset-link.spec.ts` (nieuw)

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| SMTP onbereikbaar bij uitnodigen | route slaagt; worker probeert opnieuw na 1, 5, 15, 60 min; na 5 pogingen `failed` | — (200) |
| Worker crasht tussen versturen en markeren | lease (5 min) verloopt, opnieuw verstuurd; alleen de nieuwste link werkt | — |
| SMTP-aanroep duurt langer dan de lease; een andere runner claimt de rij opnieuw | de markering van de trage poging wijzigt niets (`false`, `lease_lost` gelogd); de uitkomst van de nieuwere poging blijft (AC-35, AC-37); geen SMTP-timeouts (OV-12) | — |
| Lease verlopen, nog niet opnieuw geclaimd, trage poging slaagt | markeren geeft `false`; de rij wordt opnieuw geclaimd en verstuurd (at-least-once, AC-36) | — |
| SMTP accepteert, maar elke verzending duurt langer dan de lease | elke poging verliest zijn lease (`lease_lost`); na `MAIL_MAX_ATTEMPTS` claims zet `app.claim_mail` de rij op `failed` met `INTERNAL_ERROR`; hooguit 5 verzendingen (AC-45, AC-46) | — |
| Account geblokkeerd tussen de controle op "actief" en `requestPasswordReset` in `sendCoreMail` | de mail gaat nog (de controle is geen lock); wachtwoord instellen lukt, inloggen blijft geblokkeerd (`ACCOUNT_BLOCKED`), zoals bij accountbeheer-uitbreiding | — |
| SMTP-server weigert met een tekst die het adres bevat | `SMTP_ERROR`; de tekst komt in geen enkele log, ook niet die van Better Auth (AC-38) | — |
| Twee keer opnieuw uitnodigen terwijl de rij wacht | tweede enqueue voegt geen rij toe; één mail | — |
| Opnieuw uitnodigen terwijl de rij in backoff staat (`send_after` tot 60 min vooruit) | geen nieuwe rij; `send_after` wordt now, de mail gaat bij de volgende ronde (≤ 5 s), zodat "staat klaar om te versturen" klopt (AC-34) | — |
| Opnieuw uitnodigen terwijl de worker die rij verstuurt | de lopende link wordt ongeldig, er komt een nieuwe rij (de geclaimde rij telt niet als wachtend); de admin ziet `wachtrij` tot die verstuurd is (AC-22) | — |
| Opnieuw uitnodigen: tokens gewist, daarna faalt de transactie van de route | de oude link werkt niet meer en er is geen nieuwe rij; de route geeft de fout, de admin nodigt opnieuw uit (tokens gaan bewust vóór de commit weg, zie deel B) | die van de fout |
| Markeren faalt (database even weg) | lease verloopt, mail gaat opnieuw (at-least-once) | — |
| Account verwijderd of uitnodiging ingetrokken terwijl een rij in de rij staat | cascade verwijdert de rij (ADR 0051 punt 11); al geclaimd: `sendCoreMail` geeft `NOT_FOUND` of er gaat nog een mail met een dode link, en markeren geeft `false` (`lease_lost`) | — |
| Account intussen actief (eerdere link gebruikt) | geen mail, `failed_at` met `ALREADY_ACTIVE`; lijst toont geen uitnodigingsstatus (actief) | — |
| Uitgenodigd account geblokkeerd of gedeactiveerd | de rij blijft en kan nog verstuurd worden (wachtwoord instellen lukt, inloggen niet, zoals bij accountbeheer-uitbreiding); de lijst toont geen uitnodigingsstatus (`status <> 'invited'`) | — |
| Commit van de route faalt na `createUser` | account zonder rol; geen rij (bestaand gat, ADR 0051 punt 9) | `INTERNAL_ERROR` |
| Better Auth vangt de SMTP-fout zelf af | de callback vangt hem eerder en gooit niet; de `AsyncLocalStorage`-context legt vast dat er een fout was; worker markeert `SMTP_ERROR` (AC-16, AC-38) | — |
| Rij ouder dan 30 dagen | opgeruimd door `core.purge`; status in de lijst wordt null ("Uitgenodigd") | — |
| Uitnodigingslink na 7 dagen verlopen | ongewijzigd: `INVITATION_INVALID`; herstel via opnieuw uitnodigen | `INVITATION_INVALID` |
| Host die naar nul schaalt | mail gaat pas bij de volgende `runJobsOnce()` (adapter, buiten scope) | — |
| Resetlink: account geblokkeerd, gedeactiveerd of verwijderd tussen aanvraag en verzending (D) | geen mail, `failed_at` met de code uit OV-15 resp. `NOT_FOUND` (AC-41) | — |
| Resetlink: tokens gewist, daarna faalt de transactie van de route (D) | de oude resetlink werkt niet meer, het huidige wachtwoord blijft werken, geen rij; de admin stuurt opnieuw | die van de fout |
| Resetlink: SMTP onbereikbaar (D) | route slaagt; de melding zegt "staat klaar", niet "verstuurd"; worker probeert opnieuw zoals bij een uitnodiging (AC-43); de status staat niet in de lijst, herstel is opnieuw sturen | — (200) |

Alternatieven voor het randgeval "opnieuw uitnodigen tijdens verzenden", niet gekozen (besluit OV-6, 2026-11-29): (b) een unieke partiële
index op wachtende rijen (de letter van OV-6 a): dan doet de enqueue niets terwijl de link van de geclaimde rij al weg is, en ziet de admin
"verstuurd" bij een dode link; (c) `reinviteUser` verwijdert geen tokens meer (de worker doet het bij verzenden): wijkt af van ADR 0020
Gevolgen ("oude tokens weg en enqueue"); (d) markeren alleen als het token nog bestaat: vraagt tokenkennis in de outbox, wat ADR 0050 punt 4
uitsluit.

## Raakt ook

Beschermde paden (eigenaarakkoord apart, per deel; deze spec geeft dat akkoord niet):
- **Deel A:** `db/tests/functies.sql` (`app.enqueue_mail` `client`; `app.claim_mail(integer, integer, integer)`, `app.mark_mail_sent(bigint, integer)`,
  `app.mark_mail_failed(bigint, integer, text, integer, integer)` `job`), nieuw `db/tests/mail_outbox.sql`, `db/tests/accounts.sql` (kolom
  erbij: bestaande test met reden in de PR), `db/tests/retention.sql` en de invariant bewaarcatalogus in `db/tests/invarianten.sql`
  (jobs/AC-3 "precies de rijen" krijgt `app.mail_outbox`; bestaande test, met reden), en de test van `app.retention_targets()` (jobs/AC-30,
  `db/tests/purge_expired.sql`) die `app.mail_outbox` erbij krijgt.
- **Deel B:** `src/core/api/auth/{invitations,reset-password,index}.ts` en nieuw `core-mail.ts`, `mail-outcome.ts` en `mail-outcome.test.ts`;
  `src/core/api/jobs/{core-jobs,lock}.ts` en nieuw `mail-job.ts` en `mail-job.test.ts`; `src/core/api/server/compose.ts`; `src/core/shared/limits.ts`. De wachtende variant van `withJob`
  bestaat al; de exportlijst van `src/core/api/db` verandert niet.
  Unit-tests met gewijzigd gedrag (met reden in de PR): `src/core/api/auth/invitations-lifecycle.test.ts` en
  `src/core/api/auth/invitations-reinvite.test.ts` (geen mail meer na commit; tokens weg vóór de commit), `src/core/api/auth/options-reset.test.ts`
  (de fail-closed-tests `:108` en `:117` verwachten een fout: buiten een context blijft dat een `MailSendError` zonder `cause`; binnen een
  context lost de callback op en ligt de fout in de context), `src/core/api/jobs/runner.test.ts` als die het aantal core-taken vastlegt.
  Integratie en e2e die direct na uitnodigen een mail verwachten (gewijzigd gedrag, met reden in de PR). Wie `inviteUser` of `reinviteUser`
  rechtstreeks aanroept (geen route, geen app-transactie, dus geen rij) roept daarna `sendCoreMail` aan, bij voorkeur via één helper in de
  harnassen: `test/api/account-harness.ts`, `test/security/fixtures.ts`, `e2e/support/rate-limit.ts`, en
  `test/auth/auth.int.test.ts`, `test/auth/cookie-attributen.int.test.ts`, `test/auth/login-tracking.int.test.ts`,
  `test/api/accounts.int.test.ts`, `test/api/me.int.test.ts`, `test/api/me-tweestap.int.test.ts`, `test/api/eigen-account.int.test.ts`,
  `test/api/eigen-account-deel2.int.test.ts`, `test/api/account-blocking.int.test.ts`, `test/api/account-lifecycle.int.test.ts`,
  `test/api/rate-limit.int.test.ts`, `test/integrations/partner-step.int.test.ts` (volledige lijst bij de bouw:
  `git grep -n -e 'inviteUser(' -e 'reinviteUser(' -- test e2e`). Wie via de route uitnodigt (`test/api/accounts.int.test.ts`,
  `test/api/accounts-audit.int.test.ts`, `test/api/review-transactions.int.test.ts`, `test/api/account-revoke.int.test.ts`,
  `e2e/accounts.spec.ts` met `invitationLink` uit `e2e/support/accounts.ts`) draait eerst een ronde van de worker (`runJobsOnce()`) of
  wacht op hem. `docs/framework.md` §6 (outbox, at-least-once, geen token; de eisen uit ST-03 "Eisen uit het regelboek" terug naar het
  regelboek, R-DOC-10); `.claude/rules/api.md` (uitnodigen via de outbox).
- **Deel C:** `e2e/` (nieuwe of gewijzigde spec).
- **Deel D:** `src/core/api/auth/invitations.ts` (`sendResetLink`) en `core-mail.ts` (tak `core.password_reset`); kiest de eigenaar bij OV-15
  een nieuwe code, dan ook een migratie (CHECK op `last_error` en de lijst in `app.mark_mail_failed`, expand: alleen een waarde erbij) met
  `db/tests/mail_outbox.sql`, `pnpm check:migrations`, `pnpm check:secdef` en `pnpm test:db`. Bestaande tests met gewijzigd gedrag (met reden
  in de PR): `test/api/account-reset-link.int.test.ts` en `e2e/account-reset-link.spec.ts` (de resetmail komt pas na een ronde van de
  worker: `runJobsOnce()` of wachten), `src/web/features/accounts/account-reset-link.test.tsx:134`–`:146` (meldingstekst, OV-16). Geen nieuwe
  route, permissie of resource, dus geen wijziging in `test/security/resources.ts`; de permissietest per verboden rol voor de route blijft
  zoals hij is (AC-40).
  **Wijziging van accounts/AC-16** (`docs/template/specs/accountbeheer-uitbreiding.md`, accounts/AC-16 en het randgeval "Resetmail kan niet
  uit"): "dan staat de resetmail in Mailpit" wordt "dan staat er een `core.password_reset`-rij in `app.mail_outbox` en na een ronde van de
  worker de resetmail in Mailpit"; "de tokenrij verloopt uiterlijk na `RESET_LINK_TTL_SECONDS`, ook direct nadat de mail binnen is" blijft,
  gerekend vanaf het verzenden; het randgeval "Resetmail kan niet uit" (route 200, UI meldt "verstuurd") vervalt voor SMTP-fouten (die worden
  `SMTP_ERROR` met nieuwe pogingen, AC-43). Reden: besluit OV-14 haalt de resetmail uit het synchrone pad (roadmap ST-02: "kopieer geen
  synchroon mailpad als de outbox de geldende route wordt"); de AC beschrijft anders gedrag dat niet meer bestaat. De wijziging gaat in de PR
  van deel D, met de Toets-paden van accounts/AC-16 ongewijzigd.

Niet beschermd, wel mee: `src/api/routes/accounts.ts`, `src/api/services.ts`, `src/shared/contracts/accounts.ts`, `src/web/features/accounts/`
(`account-row.tsx`, `accounts-page.tsx`, `row-actions.tsx`), `src/web/copy/ui.ts`, `db/ids.json`, gegenereerde `db/schema.snapshot.sql` en
`src/api/db/schema.ts`, `docs/operations/mail-outbox.md`, `docs/template/specs/audit-log.md` (randgevallen over de mail in de tabel
Randgevallen, "mail versturen faalt na `beforeMail`" en "service slaagt, commit faalt", vervallen), `CHANGELOG.md`, `docs/roadmap.md` ST-03.

## Buiten scope

- App-soorten met `recipient` en een eigen definer-functie (ADR 0050 punt 4): mechanisme staat klaar, geen voorbeeld in de template.
- Uitnodiging intrekken (`revoke-invitation.ts`): verstuurt geen mail en maakt geen token; het wist tokens en het account, en de cascade
  neemt de outbox-rijen mee. Geen wijziging.
- De resetlink door een admin valt erbinnen, als deel D (besluit OV-14). Tot deel D gebouwd is, blijft hij synchroon na commit; de
  callback lekt dan geen SMTP-tekst (buiten een context alleen `MailSendError` zonder `cause`).
- Een verzendstatus voor resetlinks in de accountlijst: de kolom `invitation` blijft alleen voor uitnodigingen.
- E-mailwijziging via de outbox (`src/core/api/auth/mailing.ts`) en het lek van de ruwe SMTP-fout bij een e-mailwijziging
  (`better-auth/dist/api/routes/update-user.mjs:484`), en een sanerende `logger`-optie voor heel Better Auth: blijven synchroon resp.
  ongebouwd; een eigen spec later (besluit OV-13, 2026-11-29).
- SMTP-timeouts in `createSmtpMailer` (besluit OV-12, 2026-11-29).
- Filteren op uitnodigingsstatus in de lijst (OV-9).
- Adapter voor hosts die naar nul schalen; dashboards en alarmering (ST-10).

## Open vragen voor de eigenaar

### Besluiten van de eigenaar

**2026-10-19 (in de sessie, herkomst: opdracht "neem aanbevelingen over"):** OV-1 t/m OV-5, OV-7, OV-9, OV-10 en OV-11 zijn beantwoord met
de aanbeveling of, waar een vraag alleen een voorstel noemt (OV-3, OV-7, OV-9), met dat voorstel. Voor OV-7 is dat `failed_at` met een
foutcode (geen aparte eindstatus).

**2026-11-29 (in de sessie):** de vier open punten zijn beslist, alle vier volgens het advies:
- **OV-6:** de controle in `app.enqueue_mail` (stap 5, agentvoorstel), géén unieke partiële index. AC-7 en AC-22 blijven zoals ze zijn.
- **OV-8:** platte tekst in de statuskolom, geen badge; de teksttabel en de `Notice`-tekst zoals in "Hergebruik en UX".
- **OV-12:** de claim-identiteit `(id, attempts)` volstaat; geen SMTP-timeouts, `createSmtpMailer` (`src/core/api/mail/smtp.ts`) blijft
  ongewijzigd.
- **OV-13:** de callback gooit de fout niet door (deel B, `mail-outcome.ts`). Het lek bij een e-mailwijziging (`src/core/api/auth/mailing.ts`)
  en een sanerende `logger`-optie blijven buiten scope en krijgen later een eigen spec.

**2026-11-29 (in de sessie, later):** OV-14 is beslist:
- **OV-14:** optie (b): de resetlink door een admin gaat via de outbox, als apart deel D na C (`core.password_reset`); deel A–C wachten er
  niet op. De foutcode (OV-15) en de meldingstekst (OV-16) beslist de eigenaar bij de merge van deel D.

**Wijziging van de hoofdsessie na de spec-review (2026-11-29), geen eigenaarbesluit; ter beoordeling door de eigenaar bij de merge:**
- **Begrensde pogingen** (blokkerende reviewbevinding: een batch onder één lease met trage SMTP gaf eindeloos dubbele mails en nooit
  `failed_at`): `app.claim_mail` krijgt `p_max_attempts`, claimt alleen `attempts < p_max_attempts` en zet een rij met een verlopen lease op
  of boven de grens in dezelfde transactie op `failed` (`INTERNAL_ERROR`); de worker claimt één rij per claim in plaats van een batch (geen
  marge op de resterende lease, vanwege klokverschil); stap 5 van `app.enqueue_mail` telt een rij op de grens niet als wachtend en is één
  atomaire `update … returning`; de advisory lock gebruikt de vorm met twee sleutels en een eigen namespace. Nieuw: AC-45 t/m AC-47. De
  besluiten OV-12 (geen SMTP-timeouts, `createSmtpMailer` ongewijzigd) blijven staan.

Geen van deze besluiten geeft akkoord op de beschermde paden uit "Raakt ook"; dat volgt apart, per deel. De status `goedgekeurd` staat in het
voorstel; de merge door de eigenaar is het besluit (ADR 0046). De alternatieven hieronder blijven staan als herkomst van de keuze.

### Open (deel D)

Beide vragen horen bij deel D; de eigenaar beslist ze bij de merge van deel D. Tot dan geldt de aanbeveling niet als besluit.

- **OV-15 — Foutcode voor "account niet meer actief" (deel D).** Een `core.password_reset`-rij voor een account dat bestaat maar niet meer
  actief is (uitgenodigd, geblokkeerd of gedeactiveerd) wordt definitief niet verstuurd (AC-41). Welke waarde krijgt `last_error`?
  (a) hergebruik van `NOT_FOUND` ("geen actief account gevonden"): geen migratie, deel D blijft zonder schemawijziging; (b) een nieuwe code
  `ACCOUNT_NOT_ACTIVE`: duidelijker in log en runbook, maar deel D krijgt een migratie (CHECK op `last_error` en de lijst in
  `app.mark_mail_failed` uitbreiden) en `mark_mail_failed` moet hem als definitief behandelen. Aanbeveling: (a). De admin ziet de status van
  een resetlink nergens (de kolom `invitation` leest alleen `core.invitation`), en het herstel is in beide gevallen hetzelfde: de status van
  het account controleren en opnieuw sturen.
- **OV-16 — Meldingstekst na "Link sturen" (deel D).** De huidige `Notice` "Resetlink verstuurd naar {email}." klopt niet meer als de mail nog
  in de rij staat. Aanbeveling: "Resetlink voor {email} staat klaar om te versturen." (zelfde vorm als na uitnodigen, besluit OV-8). De
  bevestigingsdialoog ("Resetlink sturen?", "Link sturen") blijft ongewijzigd.

### Herkomst van de keuzes

- **OV-14 — Resetlink door een admin via de outbox?** Gesteld op 2026-11-29, beslist op 2026-11-29: (b). `POST /api/accounts/:id/reset-link` (`resetLinkRoute`,
  `src/api/routes/accounts.ts:170`) verstuurt nu synchroon na commit: `sendResetLink` (`src/core/api/auth/invitations.ts:95`) wist via
  `afterCommit` de tokens en roept `requestPasswordReset` aan; een SMTP-fout blijft onzichtbaar (route 200, melding "Resetlink verstuurd naar
  {email}.", aanvaard in accountbeheer-uitbreiding, randgeval "Resetmail kan niet uit"). Roadmap ST-02 zegt "kopieer geen synchroon mailpad
  als de outbox de geldende route wordt"; geen ADR of spec beslist of dit pad onder deze spec valt (de vorige versie van deze spec schoof het
  door naar accountbeheer-uitbreiding, die het synchroon bouwde). Intrekken verstuurt geen mail en valt er niet onder.
  - (a) In deze spec, deel B: `resetLinkRoute` roept `app.enqueue_mail('core.password_reset', id)` aan (al in de allowlist, OV-5);
    `sendResetLink` wist de tokens vóór de commit, zoals `reinviteUser`; `sendCoreMail` verstuurt voor `core.password_reset` alleen bij een
    actief account. Vraagt nog: een foutcode voor "account niet meer actief" in `last_error` (of hergebruik van `NOT_FOUND`), een nieuwe
    `Notice`-tekst in plaats van "Resetlink verstuurd naar {email}.", en nieuwe AC's (vanaf AC-39) met wijziging van accounts/AC-16.
  - (b) In deze spec als apart deel D na C, met dezelfde inhoud als (a); deel A–C wachten er niet op.
  - (c) Buiten scope; de resetlink blijft synchroon (zonder lek dankzij `captureMailError`), een eigen spec later.
  - Gekozen: (b). Het volgt ST-02 zonder deel A–C op te houden; niet gekozen: (a) en (c).

**Specwijziging 2026-10-19 na Codex-review op #209:** OV-12 (claim-identiteit in de markeer-functies, AC-35 t/m AC-37) en OV-13 (geen ruwe
SMTP-fout in de log van Better Auth, AC-38, AC-25 aangescherpt) zijn aanpassingen van de architect/hoofdsessie; de eigenaar besliste ze op
2026-11-29 (zie boven).

- **OV-12 — Markeren na een verlopen lease.** Codex-review: duurt een SMTP-aanroep langer dan de lease, dan claimt een andere runner de rij
  (`attempts` + 1), en een markering op alleen `p_id` laat de trage poging de uitkomst van de nieuwere overschrijven. Gekozen: claim =
  `(id, attempts)`; markeren alleen met een geldige, eigen claim (`locked_until > now()`), anders `false` zonder fout (deel A). Alternatieven,
  niet gekozen: een apart claim-token (uuid-kolom; meer schema, zelfde effect) of alleen `attempts` zonder leasecontrole (dan kan een
  verlopen poging "verstuurd" zetten na een herinvite die de link al ongeldig maakte). Ook niet gekozen: SMTP-timeouts onder
  `MAIL_LEASE_SECONDS` (nodemailer heeft standaard een `socketTimeout` van 10 minuten, `src/core/api/mail/smtp.ts` zet geen timeouts; een
  wijziging zou ook de mails van een e-mailwijziging raken).
- **OV-13 — Ruwe SMTP-fout in de log van Better Auth.** Codex-review: `runInBackgroundOrAwait` logt de fout van de callback volledig, dus
  AC-25 werd geschonden ook al logt de worker alleen `SMTP_ERROR`. Gekozen: de callback gooit de oorspronkelijke fout nooit door (deel B).
  Niet gekozen: een sanerende `logger`-optie voor heel Better Auth. Buiten deze spec: de mails van een e-mailwijziging
  (`src/core/api/auth/mailing.ts`; de bevestiging via `better-auth/dist/api/routes/update-user.mjs:484`) hebben hetzelfde lek.
- **OV-1 — Better Auth slikt een SMTP-fout.** `requestPasswordReset` roept `sendResetPassword` aan via `runInBackgroundOrAwait`, dat elke fout
  vangt en alleen logt (`better-auth/dist/api/routes/password.mjs:82`, `context/create-context.mjs:215`). De worker ziet een SMTP-fout dus niet,
  en ADR 0050 punt 4 (opnieuw proberen, `failed_at`) werkt dan niet; ook het huidige synchrone pad faalt niet bij een SMTP-fout. (a) de mailfunctie
  legt per aanroep de uitkomst vast (bijv. `AsyncLocalStorage` in `src/core/api/auth`), `sendCoreMail` gooit als die een fout bevat; (b) de worker
  maakt het token zelf (`internalAdapter.createVerificationValue` met `reset-password:`-prefix en `INVITATION_TTL_SECONDS`) en mailt zelf, zonder
  `requestPasswordReset`. Gekozen: (a), blijft het pad van de ADR. (b) wijkt af van ADR 0050 punt 4 en vraagt een correctie.
- **OV-2 — Markeren achter een try-lock.** Loopt markeren via `withJob` met `pg_try_advisory_xact_lock`, dan kan het overgeslagen worden terwijl
  een andere instantie claimt; de rij wordt dan na de lease opnieuw verstuurd. (a) `withJob` krijgt een wachtende variant (`pg_advisory_xact_lock`,
  begrensd door `statement_timeout`) voor markeren; (b) markeren onder een eigen taaknummer met try-lock en opnieuw proberen. Gekozen: (a); de
  variant `{ wait: true }` is gebouwd met de spec achtergrondtaken (`src/core/api/db/with-job.ts`).
- **OV-3 — Getallen.** Gekozen: `MAIL_MAX_ATTEMPTS = 5`, backoff 1, 5, 15 en 60 minuten, lease 5 minuten, 10 rijen per claim.
- **OV-4 — `user_id` verplicht.** ADR 0020 laat `not null` open. Gekozen: `not null`; ook een app-mail naar een nieuw adres hoort bij een account.
- **OV-5 — `core.password_reset` nu al in de allowlist.** Geen route gebruikte het nog; deel D gebruikt het voor de resetlink (OV-14). Gekozen: ja (ADR noemt het), met dezelfde
  verzendweg.
- **OV-6 — Dubbel in de rij.** Opnieuw uitnodigen terwijl er nog een rij wacht: (a) unieke partiële index, de tweede enqueue doet niets (de
  auditregel blijft); (b) twee rijen, twee mails. Oorspronkelijke aanbeveling (a); gekozen is de controle in `app.enqueue_mail` (stap 5), omdat
  de admin met de index "verstuurd" ziet bij een dode link (alternatieven onder Randgevallen).
- **OV-7 — Uitnodiging voor een account dat intussen actief is of weg.** Gekozen: niet versturen; markeren als `failed_at` met
  `ALREADY_ACTIVE` resp. `NOT_FOUND` (de lijst toont de status alleen bij uitgenodigde accounts). Niet gekozen: een eigen eindstatus
  "overgeslagen".
- **OV-8 — Teksten.** De statusteksten en de nieuwe meldingstekst na uitnodigen en opnieuw uitnodigen ("Hergebruik en UX"); niet gekozen: een
  badge (`StatusBadge` `destructive`) voor "mislukt".
- **OV-9 — Vorm van de status.** Veld `uitnodiging` (`wachtrij` | `verstuurd` | `mislukt` | null) alleen voor uitgenodigde accounts; geen filter
  op deze status (spec lijstpagina), niet nu.
- **OV-10 — Interval van de mail-taak.** Bij 60 s (`JOBS_INTERVAL_SECONDS`) wacht een uitnodiging tot een minuut, en wachten e2e en
  integratietests mee. Gekozen: eigen interval van 5 s voor `core.mail` in `limits.ts`; integratietests roepen `runJobsOnce()` aan.
- **OV-11 — Foutcodes in `last_error`.** Gekozen: een vaste lijst in core (`SMTP_ERROR`, `ALREADY_ACTIVE`, `NOT_FOUND`, `INTERNAL_ERROR`),
  geen tekst van de SMTP-server.

## Testplan

| Bewijs | Soort | Plaats | AC |
|---|---|---|---|
| tabel, grants, policies op naam, cascade, retention en purge | pgTAP + `check-policies` | `db/tests/mail_outbox.sql` | AC-1 t/m AC-3, AC-12 |
| `app.enqueue_mail`: allowlist, actor, MFA, rollback, dubbel (ook gelijktijdig) | pgTAP + integratie (twee verbindingen) | idem, `test/jobs/mail-enqueue.int.test.ts` | AC-4 t/m AC-7 |
| claim-race, lease, backoff, failed, idempotent markeren | pgTAP + integratie (twee verbindingen) | idem, `test/jobs/mail-claim.int.test.ts` | AC-8 t/m AC-10, AC-45 |
| begrensde pogingen bij trage SMTP; één rij per claim, backoff-index | integratie (nep-mailer met vertraging, korte lease) + unit | `test/jobs/mail-lease-race.int.test.ts` (nieuw), `src/core/api/jobs/mail-job.test.ts` (nieuw) | AC-46, AC-47 |
| markeren met vervangen of verlopen claim: `false`, rij ongewijzigd | pgTAP (lease verlopen door `locked_until` in het verleden te zetten, in een teruggedraaide transactie) | `db/tests/mail_outbox.sql` | AC-35, AC-36 |
| functiecatalogus | pgTAP | `db/tests/functies.sql` | AC-11 |
| view-kolom en filter | pgTAP | `db/tests/accounts.sql` | AC-13 |
| secdef, snapshot, catalogus | `pnpm check:secdef`, `pnpm check:snapshot`, `pnpm test:db` | `db/tests/invarianten.sql`, `db/tests/purge_expired.sql` | AC-14 |
| invite/reinvite via outbox, Mailpit, link geldig/ongeldig | integratie (echte stack) | `test/api/mail-outbox.int.test.ts` (nieuw) | AC-15, AC-19, AC-21, AC-23, AC-26 |
| SMTP-uitval (onbereikbare SMTP-URL), 5 pogingen, herstel | integratie | idem | AC-16, AC-17 |
| crash na claim, twee runners, herinvite tijdens verzenden | integratie | idem | AC-18, AC-20, AC-22, AC-34 |
| actief/verwijderd account, geen PII in rij of log | integratie | idem | AC-24, AC-25 |
| race met verlopen lease (trage runner A, runner B slaagt of faalt) | integratie (twee runners, nep-mailer met vertraging, verlopen lease) | `test/jobs/mail-lease-race.int.test.ts` (nieuw) | AC-37 |
| SMTP-afwijzing met adres: geen tekst in de log van Better Auth of worker; callback binnen en buiten context | integratie + unit | `test/api/mail-outbox.int.test.ts` (nieuw), `src/core/api/auth/mail-outcome.test.ts` (nieuw) | AC-38 |
| e2e uitnodigen tot wachtwoord | e2e | `e2e/accounts.spec.ts` | AC-27 |
| runbook: koppen vinden, herstellen, at-least-once | unit (leest het bestand) + review | `test/docs/mail-outbox-runbook.test.ts` (nieuw) | AC-28 |
| contract, scherm met drie toestanden, melding, axe | integratie + e2e | `test/api/accounts.int.test.ts`, `e2e/mail-outbox.spec.ts` (nieuw) | AC-29 t/m AC-33 |
| resetlink via de outbox: rij, tokens vóór de commit, weigeringen, niet-actief account, TTL vanaf verzenden, dubbel, SMTP-uitval | integratie (echte stack, Mailpit, onbereikbare SMTP-URL) | `test/api/mail-outbox-reset.int.test.ts` (nieuw) | AC-39 t/m AC-43 |
| meldingstekst en e2e resetlink tot nieuw wachtwoord | unit + e2e | `src/web/features/accounts/account-reset-link.test.tsx`, `e2e/account-reset-link.spec.ts` | AC-44 |

Gates per deel: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm ratchet`, `pnpm test:unit`, `pnpm check:migrations` en
`pnpm check:secdef` (A), `pnpm test:db` en `pnpm check:snapshot` (alle delen), `pnpm ui:check` (B, C, D); bij een migratie in D (OV-15) ook `pnpm check:migrations` en `pnpm check:secdef`.
