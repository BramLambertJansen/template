---
status: goedgekeurd # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: privacy
model: opus
modelreden: nieuwe security definer-functies die in better_auth lezen en verwijderen, uitbreiding van de allowlist van app_definer op better_auth (ADR 0014), laatste-beheerder-lock en een nieuwe registratie in createApp (core)
---

# Privacy: inzage, export en verwijderen

Uitwerking van [ADR 0051](../adr/0051-audit-log-en-avg.md) (leidend) punt 10 tot en met 15; roadmap ST-05. De bewaarcatalogus
(`app.retention`, punt 14) en de opruimtaak zijn al gebouwd (spec [achtergrondtaken](achtergrondtaken.md)); deze spec levert de rest:
de invariant op verwijzingen (punt 12), de export (punt 10), het verwijderen (punt 11) en het sjabloon voor het register (punt 15).
Mechanisme in core, inhoud per app. Retentie en verwijderen zijn techniek, geen claim van AVG-conformiteit.

Drie delen: **A** (invariant en registersjabloon) bouwt in dezelfde PR als deze spec (ADR 0062, R-WORK-07); **B** (export) en
**C** (verwijderen) elk in een eigen PR op deze spec, zoals bij spec mail-outbox. B en C mogen parallel na A; elke bouw-PR keurt
de eigenaar goed (kritiek werk).

## Doel

Een gebruiker downloadt zijn eigen gegevens, en een beheerder met MFA verwijdert een account echt en volledig, met de data van de
app erbij, in één transactie.

## Rollen en wie wat ziet

| Rol | Export (`GET /api/me/export`) | Verwijderen (`DELETE /api/accounts/:id`) |
|---|---|---|
| Niet ingelogd | `UNAUTHENTICATED` | `UNAUTHENTICATED` |
| `user` | alleen de eigen gegevens | `FORBIDDEN` |
| `admin` zonder MFA | `MFA_REQUIRED` (elke permissie van een beheerrol eist MFA, ook `app.use`; R-AUTH-03, `src/core/shared/can.ts:56`) | `MFA_REQUIRED` |
| `admin` met MFA | alleen de eigen gegevens | elk ander account; niet het eigen (`OWN_ACCOUNT`), niet de laatste telbare beheerder (`LAST_ADMIN`) |

In de export ziet de gebruiker van een auditregel waarin een ander de actor is alleen dát het een ander was: het ID van die ander
staat er niet in (ADR 0051 punt 10).

## Datawijzigingen (met grants)

Eén migratie per deel; geen gecommitte migratie wijzigen (R-DB-07).

**Deel A — invariant (geen schemawijziging).** Een nieuwe regel in `db/tests/invarianten.sql`: elke foreign key naar
`better_auth."user"` heeft `on delete cascade`, of `on delete set null` op een nullable kolom (ADR 0051 punt 12). Bestaande treffers,
alle `cascade` en dus groen (`db/schema.snapshot.sql:1511`, `:1519`, `:1527`, `:1535`, en de FK's van `public.files` en
`public.user_roles` verderop in dat bestand).

**Deel B — `app.export_me()`** (`returns jsonb`, `security definer`, `set search_path = ''`, eigenaar `app_definer`, R-DB-09).
Leest alleen rijen van `app.current_user_id()`; zonder actor `raise exception 'UNAUTHENTICATED'`. Grants: `revoke all … from public`,
`grant execute … to app_authenticated`. Allowlist van `app_definer` op `better_auth` (ADR 0014, `db/tests/invarianten.sql:35`) groeit
met `select` op `session("userId", "createdAt", "userAgent")`. De vorm van het resultaat:

```json
{
  "account": { "id": "…", "naam": "…", "email": "…", "aangemaakt": "…", "laatsteLogin": "…|null", "rol": "user|admin|…|null" },
  "sessies": [{ "aangemaakt": "…", "userAgent": "…|null" }],
  "mails": [{ "soort": "…", "status": "…", "aangemaakt": "…" }],
  "audit": [{ "tijd": "…", "actie": "…", "doeltype": "…|null", "doelId": "…|null", "actor": "zelf|ander|systeem", "details": {} }]
}
```

`audit` bevat de regels met de gebruiker als actor of als doel (`target_type = 'account'`); `actor` is `zelf` (actor = gebruiker),
`ander` (een andere actor; het ID ontbreekt) of `systeem` (actor null). Staat de gebruiker als actor in een regel met een ander
account als doel, dan staat `doelId` er wel in: die actie deed hij zelf. Bij `actor: "ander"` en `"systeem"` is `details` `{}`,
omdat app-acties ID's in `details` mogen zetten (ADR 0051 punt 1; OV-8). `mails` komt uit `app.mail_outbox` zonder `recipient` (een
app-mail kan tot het verzenden een ander adres hebben, R-JOB-05; het eigen adres staat in `account`) en zonder foutmelding. Geen
token, wachtwoordhash, TOTP-geheim of herstelcode. `userAgent` is de bewaarde ruwe waarde: de export is inzage in wat bewaard wordt,
geen sessielijst in de zin van R-AUTH-02 (OV-7).

**Deel C — `app.delete_account(p_user_id text) returns void`** (`security definer`, `set search_path = ''`, eigenaar `app_definer`).
Volgorde, alles in de transactie van de aanroeper (ADR 0051 punt 11, R-PRIV-02):

1. `if not app.is_mfa_admin() then raise exception 'FORBIDDEN' using errcode = '42501'`;
2. `pg_advisory_xact_lock(hashtext('public.user_roles:last_admin'))` (dezelfde lock als `app.set_account_deactivated`,
   `db/schema.snapshot.sql:711`);
3. bestaat het account niet: `NOT_FOUND`; is het de actor zelf: `OWN_ACCOUNT`;
4. auditregel `core.account.delete`, doeltype `account`, doel het ID, `details` `{}`;
5. `delete from better_auth.verification` waar `value = p_user_id` (vormen `reset-password:*`, `src/core/api/auth/invitations.ts:79`
   en `:80`, en `2fa-*`, `src/core/api/auth/account-lifecycle.ts:84`), of waar `value` een JSON-object is met `userId = p_user_id`
   (`lifecycle:*`, `src/core/api/auth/account-lifecycle.ts:88` en `:89`). Alleen op `value`, zonder `identifier`, zodat de allowlist
   binnen ADR 0051 blijft (R-DB-14: een extra kolom vraagt een ADR). De JSON-tak staat in een `case`, zodat een niet-JSON-waarde nooit
   wordt omgezet (Postgres kiest zelf de volgorde van `where`-condities):
   `case when pg_catalog.pg_input_is_valid(value, 'jsonb') and pg_catalog.jsonb_typeof(value::jsonb) = 'object' then (value::jsonb ->> 'userId') = p_user_id else false end`;
6. `delete from better_auth."user" where id = p_user_id` (cascades: sessies, accounts, twoFactor, `public.user_roles`,
   `public.files` met zijn trigger naar `app.file_deletions`, `app.mail_outbox`). De cascade naar `public.user_roles` start de trigger
   `user_roles_keep_one_admin` (`db/schema.snapshot.sql:1503`), die bij de laatste admin al hier `LAST_ADMIN` geeft;
7. `if not app.has_counted_beheer() then raise exception 'LAST_ADMIN'`: vangnet voor een beheerrol buiten `admin`; geen tweede
   controle bouwen en niet op deze stap toetsen.

Grants: `revoke all … from public`, `grant execute … to app_authenticated`. Allowlist van `app_definer` groeit met `delete` op
`better_auth."user"` en `better_auth.verification` en `select` op `verification("value")` (precies ADR 0051 Gevolgen; beschermd, akkoord van
de eigenaar in de bouw-PR). Een regel in `db/tests/functies.sql` voor beide nieuwe functies.

## Routes en foutcodes

| Methode | Pad | Permissie | Foutcodes |
|---|---|---|---|
| GET | `/api/me/export` | `app.use` | `UNAUTHENTICATED`, `RATE_LIMITED`, `MFA_REQUIRED` |
| DELETE | `/api/accounts/:id` | `accounts:manage` | `UNAUTHENTICATED`, `CSRF_REJECTED`, `FORBIDDEN`, `MFA_REQUIRED`, `RATE_LIMITED`, `VALIDATION`, `NOT_FOUND`, `OWN_ACCOUNT`, `LAST_ADMIN` |

Geen nieuwe foutcode en geen nieuwe permissie: `OWN_ACCOUNT` (`src/shared/errors.ts:11`) en `LAST_ADMIN` (`:9`) bestaan, ADR 0051 noemt
`CANNOT_DELETE_SELF`, deze spec gebruikt de bestaande code (OV-1).

- **Export**: contract in `src/shared/contracts/me.ts` (`exportContract`, input `z.object({}).strict()`, `rateLimit: 'duur'`). Output
  `.strict()`: `{ formaat: 1, gemaakt: <ISO>, kern: <vorm van app.export_me>, app: Record<naam, unknown> }`. Handler in
  `src/api/routes/me.ts`: `app.export_me()` en daarna elke geregistreerde exporter, in dezelfde `tx`.
- **Verwijderen**: contract in `src/shared/contracts/accounts.ts` (`deleteAccountContract`, input `accountIdInput`, de bestaande vorm
  `z.string().min(1).max(MAX_ID_LENGTH)`, `src/shared/contracts/accounts.ts:83`; output `z.null()`). Handler in
  `src/api/routes/accounts.ts`: `ctx.privacy.deleteAccount(id)`, dat `select app.delete_account(id)` en daarna elke geregistreerde
  verwijderaar draait, in dezelfde `tx`.
  Geen externe aanroep; objecten in de opslag verdwijnen via `app.file_deletions` en de taak van bestandsopslag deel C.

Foutvolgorde: die van de kit (`src/core/api/http/create-app.ts:165`, `docs/gouden-pad.md:66`): CSRF (`CSRF_REJECTED`) → sessie
(`UNAUTHENTICATED`) → rate limit (`RATE_LIMITED`) → input (`VALIDATION`) → permissie (`FORBIDDEN`) → MFA (`MFA_REQUIRED`) →
database (`NOT_FOUND`, `OWN_ACCOUNT`, `LAST_ADMIN`). `:id` wordt gevalideerd in `withUser`, na de rate limit, vóór de rolcontrole:
een ongeldig ID geeft voor elke rol `VALIDATION`, een geldig ID van een `user` `FORBIDDEN`.

**Registratie (core).** Nieuw: `src/core/api/privacy/index.ts` (nieuw) met `defineExporter({ name, output, run })` en
`defineEraser({ name, run })`; `run` krijgt `(tx, userId)`. `createApp({ privacy: { exporters, erasers } })` neemt ze aan;
`routeHandler` in `create-app.ts` (waar ook `services` en `audit` in de context komen, `create-app.ts:169`) geeft de handler
`ctx.privacy`, in het gewone pad, niet in het prepare- en partnerpad (geen van beide routes gebruikt ze). Het type staat in
`RouteContext`. Namen zijn uniek en `[a-z][a-z0-9-]*`; anders weigert `createApp` bij opstart. Zonder `privacy` geeft
`ctx.privacy` bij gebruik `INTERNAL_ERROR` (een contract kan niet aangeven dat het privacy vraagt; `buildApp` geeft altijd de
lijst van de app mee). Een exporter-uitvoer die niet door zijn `output`-schema komt, wordt `INTERNAL_ERROR`. Een
exporter filtert expliciet op `userId`, niet alleen via RLS (ADR 0051 punt 10); een verwijderaar is alleen voor data zonder
foreign key naar `better_auth."user"` (punt 11) en roept daarvoor een functie van `app_definer` aan die zelf `app.is_mfa_admin()`
eist en weigert zolang `better_auth."user"` met dat ID nog bestaat (in dezelfde transactie).

Stubs met de definitieve signaturen (de developer zet ze na de spec-review neer, vóór de tests):

```ts
export interface Exporter<T> { readonly name: string; readonly output: z.ZodType<T>; readonly run: (tx: Tx, userId: string) => Promise<T> }
export interface Eraser { readonly name: string; readonly run: (tx: Tx, userId: string) => Promise<void> }
export interface PrivacyConfig { readonly exporters: readonly Exporter<unknown>[]; readonly erasers: readonly Eraser[] }
export interface PrivacyContext {
  readonly exportForActor: () => Promise<Record<string, unknown>>; // gebonden aan ctx.actor.userId, geen argument
  readonly deleteAccount: (userId: string) => Promise<void>; // app.delete_account, daarna de verwijderaars; de enige weg naar een verwijderaar
}
```

De template registreert één exporter in `src/api/privacy.ts` (lijst `privacy.exporters`, via `buildApp` in `src/api/app.ts`): `bestanden` (uit `public.files`: `naam`, `type`, `grootte`, `status`,
`aangemaakt`, met `where owner_id = userId`). Geen verwijderaar: elke template-tabel heeft een foreign key met cascade.

## Koppeling

n.v.t. — geen externe dienst.

## Kopieer de vorm van

- `src/api/routes/accounts.ts` — route met `tx`, databasefunctie die P0001-codes geeft (deactivate, regel 207)
- `src/shared/contracts/accounts.ts` — `accountIdInput` en de contractvorm van `deactivateContract`
- `db/migrations/20261021120000_account_lifecycle.sql` — security definer-functie die in `better_auth` schrijft, met lock en audit
- `src/web/features/accounts/revoke-invitation-dialog.tsx` — bevestigen van een actie waarna de rij verdwijnt, met focus erna
- `src/web/features/account/account-page.tsx` — een extra sectie op de eigen-accountpagina
- `src/core/web/ui/export-csv-button.tsx` — downloaden in de browser zonder rauw anker in een feature
- `test/api/account-revoke.int.test.ts` — integratietest met verboden rollen en beheerder zonder MFA

## Hergebruik en UX

- Bestaande componenten: `ConfirmDialog` (rol `alertdialog`), `Button` (variant `destructive` en `outline`), `Notice`, `Card`,
  `DropdownMenu` in de rijacties. Eén nieuw kitcomponent: `DownloadJsonButton` in `src/core/web/ui/` (skill `nieuw-component`),
  met de downloadhulp uit `export-csv-button.tsx` verplaatst naar `src/core/web/ui/download.ts` (nieuw) zodat beide hem delen (OV-3).
- **Eigen account (`/account`)**, nieuwe kaart onderaan:
  - titel: `Mijn gegevens`
  - beschrijving: `Download alles wat deze app over jou bewaart, als JSON-bestand.`
  - knop: `Gegevens downloaden`; bezig: `Gegevens worden opgehaald…`
  - gelukt (status): `Je gegevens zijn gedownload.`
  - fout (alert): de tekst van de foutcode via `useErrorText`
  - bestandsnaam: `mijn-gegevens-<YYYY-MM-DD>.json` (lokale datum)
- **Accountbeheer (`/accounts`)**, rijactie `Verwijderen` (laatste in het menu, destructief), voor elk account behalve het eigen:
  - titel: `Account van ${naam} verwijderen?`
  - beschrijving: `Alle gegevens van dit account worden definitief verwijderd. Dit kan niet ongedaan worden gemaakt. Auditregels blijven tot hun bewaartermijn verloopt.`
  - bevestigen: `Definitief verwijderen`; annuleren: de standaardtekst van `ConfirmDialog`
  - gelukt (statusregel van de lijst): `${naam} is verwijderd.`
  - fout: `Notice` met toon `error` in de dialoog, tekst via `useErrorText`; de dialoog blijft open
- Staten: laden en bezig via `busy` op de knop; leeg n.v.t.; verouderd: na verwijderen invalideert de lijst (zoals bij intrekken).
- Focusvolgorde en toetsenbord: de dialoog opent met de focus op `Annuleren`; na verwijderen gaat de focus naar de statusregel van
  de lijst (`focusAfterDialog`), na annuleren terug naar de knop `Acties` van de rij. De downloadknop is een gewone knop in de
  tabvolgorde; de statusmelding wordt voorgelezen (`role="status"`).

## Acceptatiecriteria

**Deel A**

- **privacy/AC-1** — Gegeven een tabel met een foreign key naar `better_auth."user"`, dan meldt de invariant elke verwijzing behalve
  `on delete cascade` en `on delete set null` op een nullable kolom: `restrict`, `no action`, `set default` en `set null` op een
  `not null`-kolom worden gemeld. Toets: `db/tests/invarianten.sql`
- **privacy/AC-2** — Het sjabloon `docs/operations/privacyregister.md` bestaat en noemt elke tabel waarvoor een migratie in
  `db/migrations/` een rij in `app.retention` invoegt, met termijn en reden. Toets: `test/rails/privacyregister.test.ts`

**Deel B**

- **privacy/AC-3** — Gegeven een ingelogde `user`, wanneer hij `GET /api/me/export` vraagt, dan bevat `kern.account` zijn naam,
  e-mail, aanmaakdatum en rol, `kern.sessies` al zijn bewaarde sessierijen (ook een verlopen) met tijd en user-agent, en geen veld met een sessietoken,
  wachtwoordhash, TOTP-geheim of herstelcode. Een admin zonder MFA krijgt `MFA_REQUIRED`. Toets: `test/api/me-export.int.test.ts`
- **privacy/AC-4** — Gegeven twee gebruikers A en B met elk sessies, mails, bestanden en auditregels, dan bevat de export van A geen
  rij van B, ook niet in `app.bestanden`. Toets: `test/api/me-export.int.test.ts`
- **privacy/AC-5** — Gegeven een auditregel waarin admin B account A blokkeerde, dan staat die regel in de export van A met
  `actor: "ander"`, zonder het ID van B en met `details` `{}`, ook als de regel in `details` een ID had; een regel die A zelf schreef
  staat er met `actor: "zelf"` en zijn `details`. Toets: `db/tests/export_me.sql`
- **privacy/AC-6** — Gegeven twee geregistreerde exporters, dan krijgt elke `run` de `tx` van het request en het ID van `ctx.actor`
  (nooit een waarde uit de invoer), en staat elke uitvoer onder zijn naam in `app`; gooit een exporter, dan antwoordt de route
  `INTERNAL_ERROR`. Toets: `src/core/api/privacy/privacy.test.ts`
- **privacy/AC-7** — Gegeven twee exporters met dezelfde naam, of een naam buiten `[a-z][a-z0-9-]*`, dan weigert `createApp` bij
  opstart. Toets: `src/core/api/privacy/privacy.test.ts`
- **privacy/AC-8** — Gegeven een exporter waarvan de uitvoer niet door zijn `output`-schema komt, dan antwoordt de route
  `INTERNAL_ERROR` zonder de uitvoer in het antwoord of de log. Toets: `test/api/me-export.int.test.ts`
- **privacy/AC-9** — `app.export_me()` zonder actor geeft een fout; `public` en `app_jobs` hebben geen `execute` erop. Toets:
  `db/tests/export_me.sql`
- **privacy/AC-10** — Gegeven een ingelogde gebruiker op `/account`, wanneer hij `Gegevens downloaden` kiest, dan downloadt de browser
  `mijn-gegevens-<datum>.json` met de export, verschijnt `Je gegevens zijn gedownload.` en vindt axe geen schending. Toets:
  `e2e/me-export.spec.ts`

**Deel C**

- **privacy/AC-11** — Gegeven een admin met MFA en een actief account met sessies, verificatierijen van elke vorm uit stap 5
  (`reset-password:*`, `2fa-*`, `lifecycle:*`) plus een rij met een niet-JSON-waarde van een ander account, TOTP, rol, bestanden en mails,
  wanneer hij `DELETE /api/accounts/:id` doet, dan bestaat geen rij van dat account meer in `better_auth` (ook niet in
  `verification`), `public.user_roles`, `public.files` en `app.mail_outbox`, staan de opslagsleutels van zijn bestanden in
  `app.file_deletions`, blijft de verificatierij van het andere account staan, en staat er één auditregel `core.account.delete` met
  het oude ID als doel. Toets:
  `test/api/account-delete.int.test.ts` (nieuw)
- **privacy/AC-12** — Gegeven een verwijderd account met een nog open sessie, wanneer die sessie een request doet, dan antwoordt de API
  `UNAUTHENTICATED`. Toets: `test/api/account-delete.int.test.ts` (nieuw)
- **privacy/AC-13** — Gegeven een `user` met een geldig ID, dan geeft `DELETE /api/accounts/:id` `FORBIDDEN`; gegeven een admin zonder
  MFA `MFA_REQUIRED`; gegeven een ID langer dan `MAX_ID_LENGTH` geeft het voor elke rol `VALIDATION` (kitvolgorde); in elk geval
  bestaat het account nog. Toets: `test/api/account-delete.int.test.ts` (nieuw)
- **privacy/AC-14** — Gegeven een admin met MFA, dan geeft het eigen ID `OWN_ACCOUNT`, een onbekend ID `NOT_FOUND` en de laatste
  telbare beheerder `LAST_ADMIN`; in elk geval blijft alles staan en ontstaat geen auditregel. Toets:
  `test/api/account-delete.int.test.ts` (nieuw)
- **privacy/AC-15** — Gegeven twee admins met MFA die elkaar tegelijk verwijderen terwijl zij de enige twee telbare beheerders zijn,
  dan slaagt hooguit één en krijgt de ander `LAST_ADMIN`, `UNAUTHENTICATED` of `FORBIDDEN`; er blijft altijd een telbare beheerder. Toets:
  `test/api/account-delete.int.test.ts` (nieuw)
- **privacy/AC-16** — Gegeven een geregistreerde verwijderaar die een rij zonder foreign key opruimt, dan is die rij weg na het
  verwijderen; gooit de verwijderaar een fout, dan bestaat het account nog, met al zijn rijen, en is er geen auditregel. Toets:
  `test/api/account-delete.int.test.ts` (nieuw)
- **privacy/AC-19** — Gegeven een verwijderaarfunctie van de testfixture, dan weigert die zonder `app.is_mfa_admin()` en zolang het
  account nog bestaat, en is `ctx.privacy.deleteAccount` de enige weg van een route naar de verwijderaars (`PrivacyContext` heeft geen
  aparte `eraseFor`). Toets: `test/api/account-delete.int.test.ts` (nieuw)
- **privacy/AC-17** — `app.delete_account` als een rol zonder `app.is_mfa_admin()` geeft `42501`; `public` en `app_jobs` hebben geen
  `execute` erop; de allowlist van `app_definer` op `better_auth` is precies uitgebreid met de rechten uit "Datawijzigingen". Toets:
  `db/tests/delete_account.sql` (nieuw)
- **privacy/AC-18** — Gegeven een admin met MFA op `/accounts`, wanneer hij bij een ander account `Verwijderen` en daarna
  `Definitief verwijderen` kiest, dan verdwijnt de rij, staat `${naam} is verwijderd.` in de statusregel, staat de focus daar en vindt
  axe geen schending; bij het eigen account staat de actie niet in het menu. Toets: `e2e/account-delete.spec.ts` (nieuw)

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| Account met status uitgenodigd verwijderen | toegestaan, gelijk aan intrekken plus audit `core.account.delete` | — |
| Geblokkeerd of gedeactiveerd account verwijderen | toegestaan | — |
| Account dat intussen al verwijderd is (dubbele klik) | geen wijziging | `NOT_FOUND` |
| Export terwijl er geen auditregels, mails of bestanden zijn | lege lijsten, geen fout | — |
| Export van een admin met veel auditregels | volledig, geen paginering; binnen de termijn van 1 jaar | — |
| Auditregels van een verwijderd account | blijven met het oude ID tot hun termijn (ADR 0051 punt 13) | — |
| Rate-limit-rijen met het ID als bucket | blijven tot hun termijn uit `app.retention`; geen persoonsgegeven buiten het ID | — |
| `2fa-attempts-*`-rijen in `verification` | blijven tot ze verlopen; ze bevatten geen ID van de gebruiker | — |
| Opslagadapter ontbreekt | sleutels staan in `app.file_deletions`; opruimen wacht op bestandsopslag deel C | — |

## Raakt ook

- `check:migrations`, `check:secdef` (twee nieuwe definer-functies), `pnpm check:snapshot`, `pnpm test:db` met
  `db/tests/invarianten.sql` (allowlist `better_auth` en de nieuwe FK-regel) en `db/tests/functies.sql`.
- Permissietest per verboden rol voor `DELETE /api/accounts/:id` (AC-13); `test/security/resources.ts` krijgt geen nieuwe resource
  (geen nieuwe tabel).
- Regelboek: de bouw-PR van deel B zet de inzage-eis terug als R-PRIV-04 (R-PRIV-01 is geschrapt en wordt niet hergebruikt), die van deel C de grants van `app_definer` terug in
  R-DB-14 (R-DOC-10; nu in de roadmap onder ST-05). R-PRIV-02 bestaat al en klopt met deel C.
- Core: `src/core/api/privacy/`, `createApp` en de route kit (`ctx.privacy`); kitcomponent `DownloadJsonButton` met catalogus.
- Docs: gebruiksdoc in `docs/gouden-pad.md` (exporter en verwijderaar registreren), runbook-regel in
  `docs/operations/privacyregister.md`, changelogfragment (een app krijgt `privacy` in `createApp`).
- Bestandsopslag: `files/AC-28` noemt `app.delete_account`; dat AC wordt met deel C ook via deze route bewezen.

## Buiten scope

- De gebruiker verwijdert zijn eigen account (ADR 0051 Alternatieven: niet gekozen).
- Inhoud van bestanden in de export (OV-2); export naar een ander formaat dan JSON.
- Anonimiseren, soft delete of een herstelperiode na verwijderen.
- Een auditscherm dat "verwijderd account" toont: spec beheeroverzichten (ST-22).
- Juridische inhoud van het register (grondslag, verwerkers, regio, back-uptermijnen): per app (ADR 0051 punt 15).
- Verwijderen uit back-ups: ST-10a.

## Testplan

- Deel A: pgTAP met negatieve fixtures in een transactie (probe-tabel met `restrict` en met `set null` op `not null`), zoals de
  bewaarcatalogus in `db/tests/invarianten.sql:329`; railtest voor het registersjabloon.
- Deel B: pgTAP voor `app.export_me` (masking, grants), integratietests tegen de echte stack met twee gebruikers, unit voor de
  registratie, e2e met axe en een gecontroleerde download.
- Deel C: risicowerk (definer-functie, `better_auth`, laatste-beheerder-lock): een aparte tester schrijft de tests vóór de bouw.
  Racetest volgens `test/api/account-audit-race.int.test.ts`. In de PR: uitvoer van `pnpm test:db` en `pnpm ui:check`.

## Open vragen

- **OV-1** — Foutcode bij het eigen account: ADR 0051 punt 11 noemt `CANNOT_DELETE_SELF`. Aanbeveling: de bestaande `OWN_ACCOUNT`
  (zelfde betekenis als bij blokkeren en deactiveren, tekst `Dit kan niet bij je eigen account.`); geen ADR-wijziging nodig, de
  naam in de ADR is een voorbeeld van de weigering.
- **OV-2** — Bestanden in de export: alleen metadata, of ook de inhoud (zip)? Aanbeveling: alleen metadata; de gebruiker downloadt de
  inhoud via `/bestanden`. Een zip vraagt een dependency of eigen code en een asynchrone export.
- **OV-3** — Download in de browser: een nieuw kitcomponent `DownloadJsonButton` met gedeelde `download.ts`, of `ExportCsvButton`
  verbreden. Aanbeveling: nieuw component; `ExportCsvButton` bouwt CSV uit rijen die al geladen zijn, de export haalt eerst asynchroon op.
- **OV-4** — Vraagt de export een verse sessie (`SESSION_NOT_FRESH`, zoals wachtwoord wijzigen)? Aanbeveling: nee; de sessie ziet de
  meeste gegevens al via `/api/me` en `/api/me/sessions`, en de categorie `duur` begrenst het aantal exports.
- **OV-5** — Mails in de export (`app.mail_outbox`: soort, status, aangemaakt). Aanbeveling: ja; het zijn gegevens over de gebruiker
  die core bewaart, en zonder ontbreekt een tabel met zijn ID.
- **OV-6** — Welke sessies: alleen actieve (vraagt `select` op `session("expiresAt")` en de sessieversie, buiten ADR 0051 Gevolgen,
  dus een ADR-wijziging) of elke bewaarde sessierij. Aanbeveling: elke rij; dat blijft binnen de ADR, en inzage gaat over wat bewaard wordt.
- **OV-7** — User-agent in de export: ruw, of herleid met `describeDevice` zoals `/api/me/sessions` (R-AUTH-02,
  `src/core/api/auth/profile.ts:54`). Aanbeveling: ruw; art. 15 gaat over de bewaarde waarde, en de export is geen sessielijst.
- **OV-8** — `details` van een auditregel van een ander: weglaten (`{}`) of ongewijzigd met een beperking in de spec. Aanbeveling:
  weglaten; app-acties mogen ID's van anderen in `details` zetten, en de belofte "geen ID van een ander" moet hard zijn.
