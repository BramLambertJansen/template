# Gouden pad: een feature door alle lagen

Licht alleen voor beperkte fixes binnen bestaand gedrag; anders volledig — framework §8. Dit pad beschrijft het volledige werk.

Voor overige functionele UI-wijzigingen aan bestaande componenten in de template mag de mini-spec met
`scope: functionele-ui`, samen met code, tests en gebruiksdocumentatie in één PR (ADR 0056). De mini-spec verkort het
document, niet de rollen: architect, tester en onafhankelijke review blijven zoals framework §8 ze vraagt. De
[agentdoorloop](operations/agent-doorloop.md#routes-and-mini-spec-adr-0046) beschrijft scope en bouwbewijs.
De bestaande toast-API is `useToast().success/error`, met `ToastProvider` in `src/web/main.tsx`; de provider rendert de meldingen zelf, één keer voor de hele app, ook op
`/login` en `/uitnodiging` en over een schilwissel heen (spec schillen). Een eigen `<Toaster />` bestaat niet meer.
Een succesmelding verdwijnt na vijf seconden actieve tijd, ook als een scherm haar vanuit een mount-effect aanmaakt.
Hover en focus pauzeren de aftellers; een nieuwe melding herstart bestaande aftellers niet. Foutmeldingen blijven tot
sluiten of verdringing door het bestaande maximum. Regressies: `src/core/web/ui/toast-effect-timers.test.tsx`.
Werk dit gebruiksvoorbeeld bij wanneer de plaatsing verandert; daarvoor hoeft de agentinstructie niet mee te wijzigen.

Kopieer van accountbeheer (spec `docs/template/specs/accountbeheer.md`). Volgorde zoals de werkstraat (framework §8): eerst de spec,
dan van database naar scherm. Elke stap verwijst naar het bestand dat het voordoet.

## Begin met `pnpm new:resource <naam>`

Voor een resource met een eigenaar per rij (ADR 0047). Naam: meervoud, kebab-case, Engels (`invoices`). Alleen de hoofdsessie
draait hem; `--dry-run` toont het plan zonder te schrijven, en bestaat een doel al, dan schrijft hij niets.

1. **Zonder spec:** `pnpm new:resource <naam>` maakt `docs/specs/<naam>.md` (status `voorstel`) met de afgeleide routes,
   permissies en policies; rollen, velden, zichtbaarheid voor een admin, verwijderde accounts en teksten staan als open vraag, bewust vooraan, onder een `OV-1 ⚠ open`-regel die `goedgekeurd` blokkeert tot de eigenaar ze beantwoordt; de sectie "Kopieer de vorm van" verwijst naar `src/api/routes/accounts.ts`, voor verwijderen van de eigen rij (en wijzigen naar analogie) naar `src/api/routes/files.ts` (`.returning()`, 0 rijen is `NOT_FOUND`) en voor de lijst naar `src/web/features/files/files-page.tsx`.
2. **Spec `goedgekeurd`:** `pnpm new:resource <naam> --rollen user,admin` maakt werkstraat-stap 2 (contract, handlers die 501
   geven), zonder tests:
   - nieuw: `src/shared/contracts/<naam>.ts`, `db/migrations/<tijdstempel>_<naam>.sql` (tabelpatroon uit
     [de security-review](reviews/2026-10-10-tabelpatroon.md); een naam met `-` wordt `_` in SQL; de migratie registreert de tabel ook in `app.retention`, framework §6), `src/api/routes/<naam>.ts`,
     `src/web/features/<naam>/queries.ts`, `src/web/features/<naam>/<naam>-page.tsx`, `src/web/routes/_app/<naam>.tsx`
     (en `src/web/routeTree.gen.ts` opnieuw);
   - gewijzigd: `src/shared/contracts/index.ts`, `src/shared/ids.ts` (aangemaakt als hij ontbreekt) en `db/ids.json` (brand `<Naam>Id`), `src/shared/limits.ts`
     (paginagrootte), `src/web/copy/ui.ts` (teksten, te vervangen door die uit de spec), `src/web/lib/nav.ts` (menu-item),
     `src/shared/permissions.ts` (`<naam>:read` en `<naam>:write`) en `src/api/app.ts` (de routes); die twee zijn geen
     gate-pad meer (ADR 0046 punt 32), wel een eigenaarpad in de template (de eigenaar merget; in een app de hoofdsessie,
     `node scripts/kit/feiten.mjs pad <pad>`, framework R-REPO-03), de reviewer toetst de nieuwe permissie en routes (R-WORK-09);
     `docs/operations/privacyregister.md` (een regel voor de tabel, gelijk aan zijn rij in `app.retention`; spec privacy, AC-2);
   - bestaande tests, als afgedrukte wijziging die de hoofdsessie met Edit zet: `src/shared/permissions.test.ts` en
     `src/web/routes.test.tsx` (menu per rol). Noem de twee testwijzigingen met reden in de PR;
   - de declaratie voor de securitysuite, als afgedrukte wijziging (`--- test/security/resources.ts`): één regel per route in
     `routeClassificatie` (scope `eigenaar`) en één regel in `resources`, met de samples als `INVULLEN`. `createTweede` is
     verplicht voor de cursorproef: A en B krijgen ieder twee verschillende rijen. `rol` kiest een toegestane testrol
     (`user` indien toegestaan, anders de opgegeven rol); admin-acteurs krijgen echte MFA-sessies. `update` is alleen nodig
     bij een update-route of een update-grant; wijkt de API-veldnaam af van de kolomnaam, dan geeft `updateRij` de kolom. De
     generator schrijft dit bestand niet (`scripts/kit/new-resource.mjs`, `declaratieInhoud`);
   - de regels `'<naam>:read'` en `'<naam>:write'` voor `PERMISSIE_ORACLE`, als afgedrukte wijziging
     (`--- test/security/fixtures.ts`); zonder die regels is security/AC-4 rood (spec `suite-volgt-contract`).
3. Een nieuwe resource volgt altijd de volledige straat uit framework §8: de aparte tester schrijft eerst de tests
   (pgTAP per policy, integratie, e2e), zet de declaratie in
   `test/security/resources.ts` en vult de samples in (tot dan is `pnpm test:db` rood), de developer voegt de velden met
   kolomgrants toe aan de gegenereerde, nog niet gecommitte migratie (een PR bevat hoogstens één nieuwe migratie,
   `docs/operations/agent-doorloop.md`) en bouwt de handlers. De stappen hieronder gelden dan per bestand.

`pnpm check:new-resource` bewijst in een tijdelijke kopie dat de uitvoer `pnpm gate:fast` haalt, in de template na `app:init`
(eigen job in CI, niet in elke `gate:fast`; ADR 0073). De generator voegt geen dependency toe: de route-tree komt van de al geïnstalleerde `@tanstack/router-plugin`
(ADR 0047 punt 8–9).

## Padparameters en foutvolgorde

Leg bij "Routes en foutcodes" voor iedere padparameter (zoals `:id`) de toegestane vorm, het gedeelde zod-schema
in het contract, de foutcode en het validatiemoment vast. Een body-schema alleen dekt een padparameter niet.
De vorm volgt het domein: een UUID voor een UUID-resource, geen UUID-aanname voor bijvoorbeeld een Better Auth-ID.
Een typebrand bewijst geen vormvalidatie: `brandedId` in `src/core/shared/ids.ts` controleert alleen lengte. Noem dus
het schema dat de vereiste vorm werkelijk controleert; alleen de naam van een branded ID is niet voldoende.
`new:resource` doet dat al: het contract valideert `:id` met `z.uuid().pipe(<Naam>Id)` (`scripts/kit/templates/contract.ts.tmpl`).
Beschrijf vóór een externe aanroep hoe de gebruikte padparameters worden gevalideerd; ongeldige invoer mag die
aanroep niet bereiken. Toets ook scheidingstekens en gecodeerde invoer, zoals `..%2F..%2Fx`, tegen de gekozen vorm;
een UUID-parameter hoort zulke waarden af te wijzen.

Toets de foutvolgorde aan de bestaande kit, na de algemene HTTP-middleware: sessie, rate limit, contractvalidatie,
ontbrekende rol, permissie, MFA, handler en outputvalidatie. Bronnen: `routeHandler` in
`src/core/api/http/create-app.ts`, `createWithUser` in `src/core/api/db/with-user.ts` en `check` in
`src/core/shared/can.ts`. Een nieuwe voor-stap mag die zichtbare foutvolgorde niet stilzwijgend veranderen.
Een route met partnerstap (`definePartnerRoute`) volgt de volgorde van spec partnerstap, bron
`src/core/api/http/partner-route.ts`: bestaan en eigenaar van een resource uit de input toetst `load`, dus vóór de aanroep.

Specificeer bij een voor-stap welke validatie eraan voorafgaat, welke externe aanroep zij doet en wanneer haar fout
zichtbaar wordt. Een fout van de externe dienst mag `FORBIDDEN` of `MFA_REQUIRED` niet vervangen. Beschrijf zo nodig
hoe de fout wordt bewaard tot na de rechtencontrole en de route-specifieke beschikbaarheids- en eigenaarcontrole.
Controleer of de kit dat mechanisme al biedt; een ontwerp in een ADR is nog geen beschikbare API.

Neem gecombineerde fouten als acceptatiecriteria op; een losse test per fout bewijst de volgorde niet:

| Samen optredende situaties | Verwachte uitkomst |
|---|---|
| Geen geldige sessie, ongeldige padparameter en externe dienst onbereikbaar | `UNAUTHENTICATED` |
| Geldige sessie, rate limit overschreden en ongeldige padparameter | `RATE_LIMITED` |
| Geldige sessie, binnen rate limit, ongeldige padparameter en externe dienst onbereikbaar | `VALIDATION`; externe aanroep niet uitgevoerd |
| Geldige invoer, ontbrekende of verboden rol en externe dienst onbereikbaar | `FORBIDDEN` |
| Geldige invoer, toegestane adminrol zonder vereiste MFA en externe dienst onbereikbaar | `MFA_REQUIRED` |
| Geldige invoer en vereiste rechten/MFA, externe dienst onbereikbaar | Route-specifieke foutcode en volgorde van beschikbaarheids- en eigenaarcontrole expliciet in de spec |

## Transactiegrens in de spec

Toets het transactieplan aan `routeHandler` in `src/core/api/http/create-app.ts` en de context in
`src/core/api/route/kit.ts`: de handler en outputvalidatie draaien binnen één `withUser`-transactie. De handler krijgt
`ctx.tx`, geen `withUser` om zelf een tweede transactie te openen. Een fout uit de handler of outputvalidatie breekt de
transactie af; wijzigingen en audit worden teruggedraaid. Een wijziging bewaren en daarna een `AppError` gooien werkt dus niet.

Een aanroep via `ctx.services` vanuit de handler gebeurt ook binnen die transactie. Vereist de flow een externe
netwerkaanroep tussen twee databasestappen zonder een open transactie of vastgehouden verbinding, leg dan eerst een
expliciet kitmechanisme vast in de spec. De kit heeft er één: `defineRoute(contract, handler, { prepare })`
(`src/core/api/http/prepare-route.ts`, voorbeeld `complete` in `src/api/routes/files.ts`). `prepare` draait zonder open
transactie en zonder verbinding, ná de rate limit en de inputvalidatie maar vóór rol, permissie en MFA; het krijgt alleen
`input`, `actor` en `services` en mag daarom alleen lezen, zonder bijwerking. Een fout uit `prepare` komt pas bij
`ctx.prepared()` in de handler naar boven: na de rol- en permissiecontrole van de kit, en na de eigen-rijcontrole als de
handler `ctx.prepared()` pas daarna aanroept (zoals `complete`).

Een `GET`-route draait read-only: geen `ctx.audit` (de handlercontext heeft het niet, `HandlerContext` in
`src/core/api/route/context.ts`) en niet schrijven (Postgres weigert, dat wordt een 500); een geaudite lezing is een `POST`.

`ctx.afterCommit` en `ctx.afterRollback` plannen externe gevolgen of compensatie na de transactie; ze splitsen de handler
niet in twee transacties (`src/core/api/http/route-effects.ts`). Een fout na commit draait gecommitteerde data niet terug,
en de client krijgt dan toch een fout (meestal 500, bij een `AppError` diens code): maak een `afterCommit`-effect daarom klein en idempotent, of zet het werk in een
wachtrij die een achtergrondtaak oppakt (zoals de mail-outbox).
Een partner aanroepen kan daarom niet vanuit de handler of `afterCommit`: de uitgaande client (`src/core/api/outbound`) weigert
een aanroep in de `withUser` van een route of via `guardWithUser`, en in `afterCommit` (R-CODE-12, spec [uitgaande-client](template/specs/uitgaande-client.md)).

## Koppeling met een externe dienst

Een koppeling volgt de skill `nieuwe-koppeling`: eerst indelen op zes kenmerken en toetsen aan
`node scripts/kit/feiten.mjs koppelingen` (een waarde zonder bouwsteen: stoppen en melden), dan een app-ADR dat de
partner noemt en een spec met de paragraaf "Koppeling". De bouwstenen:

- Register en schakelaar: [koppelingsregister](template/specs/koppelingsregister.md); aan en uit met `pnpm integration:switch`.
- Uitgaande client met time-out, herhalen en schemacontrole: [uitgaande-client](template/specs/uitgaande-client.md).
- Geheimen in env met `secret()`: [geheimen-in-env](template/specs/geheimen-in-env.md).
- Lintregels tegen netwerk en geheimen buiten de client: [netwerk-en-geheim-rails](template/specs/netwerk-en-geheim-rails.md).
- Partnerstap in de route (`definePartnerRoute`, `rateLimit: 'duur'`): [partnerstap](template/specs/partnerstap.md).
- Vaste vorm per koppeling met contracttest (`describeContract`) en check: [koppelingsvorm](template/specs/koppelingsvorm.md).

## Bestanden

Het voorbeeld is `/bestanden` (spec [bestandsopslag](template/specs/bestandsopslag.md), ADR 0060): uploaden, lijst, downloaden en
verwijderen van eigen documenten. Het wijkt op drie punten af van `new:resource`: de sleutel `storage_key` volgt uit `id`
(nooit invoer), een rij heeft een status (`pending` tot `complete`), en er is geen `PATCH` maar wel `complete` en `download`.

- Migratie en wachtrij: `db/migrations/20261127120000_files.sql` (kolomgrants, policies `files_*`, trigger
  `files_enqueue_deletion` naar `app.file_deletions`); pgTAP in `db/tests/files.sql`.
- Routes: `src/api/routes/files.ts`. Elke handler roept eerst `ctx.services.files.ensureAvailable()` aan (zonder adapter
  `STORAGE_UNAVAILABLE`); type en grootte toetst de handler tegen `FILE_LIMITS` (`src/shared/limits.ts`), niet het contract.
  `complete` gebruikt `prepare` voor `stat` buiten de transactie en vraagt de uitkomst pas na de eigen-rijcontrole op
  (`ctx.prepared()`). Starten telt onder een advisory lock per eigenaar (`FILE_LOCK_NAMESPACE`).
- Wiring: `runServer` stelt de service samen en geeft hem aan `createServices(auth, { files })`, die hem in
  `ctx.services.files` zet (`src/core/api/server/compose.ts`, `src/api/services.ts`); zonder `files` een service zonder
  adapter. `buildApp({ files })` geeft alleen de grenzen en de dev-route (`src/api/app.ts`).
- Scherm: `src/web/features/files/` (upload in één mutatie: starten, `uploadFile` naar de signed URL, `complete`; het
  formulierschema `upload-schema.ts` staat in de feature, want een `File` is geen JSON). Het bestandsveld is `Input` met
  `type="file"` in een `Field` (FormField eist een tekstwaarde).

**Een bestand aan een eigen resource koppelen** (OV-12): geef de tabel van die resource een kolom
`file_id uuid references public.files (id)` (met `on delete set null` of `cascade`, naar wat de spec zegt) en controleer in
de route dat het bestand van dezelfde eigenaar is en `ready` (een `select` op `public.files` onder RLS geeft voor een vreemd
of pending bestand geen rij: `NOT_FOUND`). Een generatoroptie hiervoor komt pas als een tweede app dit patroon nodig heeft (ST-06).

## Eigen data in de export en bij verwijderen

`GET /api/me/export` (spec [privacy](template/specs/privacy.md), deel B; R-PRIV-04) geeft `kern` uit `app.export_me()` en onder
`app` de uitvoer van elke geregistreerde exporter. Een app met een eigen tabel met persoonsgegevens voegt een exporter toe:

- Definieer hem met `defineExporter({ name, output, run })` (`src/core/api/privacy/index.ts`); voorbeeld: `filesExporter` in
  `src/api/privacy.ts`. `run(tx, userId)` krijgt de `tx` van het request en het ID van `ctx.actor`; filter expliciet op
  `userId` (`where owner_id = userId`), niet alleen via RLS. De uitvoer moet door `output` komen, anders `INTERNAL_ERROR`.
- Registreer hem in de lijst `privacy.exporters` in `src/api/privacy.ts`; `buildApp` geeft die aan `createApp({ privacy })`
  (`src/api/app.ts`). De naam is uniek en `[a-z][a-z0-9-]*`, anders weigert `createApp` bij opstart.
- Toets met een integratietest met twee gebruikers dat de export van A geen rij van B bevat (`test/api/me-export.int.test.ts`).

`DELETE /api/accounts/:id` (deel C; R-PRIV-02) draait `app.delete_account` en daarna elke geregistreerde verwijderaar, in
dezelfde tx (`ctx.privacy.deleteAccount`, `src/core/api/privacy/index.ts`). Data met een foreign key naar `better_auth."user"`
verdwijnt al via de cascade (R-DB-14); een verwijderaar is alleen voor data zonder foreign key:

- Definieer hem met `defineEraser({ name, run })` en registreer hem in `privacy.erasers` in `src/api/privacy.ts` (zelfde
  naamregels). `run(tx, userId)` krijgt het ID van het verwijderde account.
- `run` roept een eigen functie aan (`security definer`, eigenaar `app_definer`, R-DB-09) die zelf `app.is_mfa_admin()` eist en
  weigert zolang `better_auth."user"` met dat ID nog bestaat; zo is `ctx.privacy.deleteAccount` de enige weg ernaartoe.
- Gooit een verwijderaar, dan rolt alles terug (ook het account en de auditregel) en antwoordt de route `INTERNAL_ERROR`.
  Voorbeeld met fixture: `test/api/account-delete.int.test.ts` (privacy/AC-16, AC-19).

## Een achtergrondtaak toevoegen

Een periodieke taak van de app (bijvoorbeeld herinneringen versturen) draait in de runner van core, zonder `src/core` te
wijzigen (spec [achtergrondtaken](template/specs/achtergrondtaken.md), "Uitbreidingsplek"; ADR 0050; runbook
`docs/operations/achtergrondtaken.md`).

1. **Definitie**: een `JobDefinition` (`src/core/api/jobs/runner.ts`) met `name` (zonder gegevens, bijvoorbeeld
   `files.delete-blobs`), `key` vanaf 100 (1–99 is core: `core.purge_auth` 1, `core.purge` 2, `core.mail` 3; de template
   gebruikt 100 voor `files.delete-blobs`) en optioneel `intervalSeconds`. Een nummer buiten het bereik of dubbel laat de
   server bij opstart weigeren (`validateJobs`).
2. **Registreren**: voeg hem toe aan `appJobs` in `src/api/jobs/index.ts`; `src/api/server.ts` geeft die als `jobs` aan
   `runServer` (een lijst, of een functie die `{ files }` krijgt).
3. **Data**: `run({ withJob, signal, log })` krijgt per batch een `tx` als `app_jobs`. Die rol heeft geen rechten op
   tabellen, alleen `execute` op functies van klasse `job` (R-DB-01, R-DB-11). Lees of schrijf dus via een
   `security definer`-functie in een nieuwe migratie (R-DB-09), met `grant execute … to app_jobs` en een regel met klasse
   `job` in `db/tests/functies.sql`, plus een pgTAP-test. Een `select` rechtstreeks op een app-tabel geeft `42501`
   (runbook, `errorClass`).
4. **Gedrag**: één batch per `withJob`-aanroep, idempotent (een afgebroken batch rolt terug en komt de volgende ronde
   terug); stop met nieuwe batches als `signal.aborted` is (`drainBatches(batch, { signal, batchSize })` uit
   `src/core/api/jobs` doet dat, maar alleen met `signal`); log alleen via `log`, zonder gegevens, nooit met `console`.
   Geef `signal` door aan elke aanroep van een externe dienst, zodat stoppen niet op een trage verbinding wacht.
   **Mail vanuit een app-taak bestaat nog niet**: de taak `core.mail` verstuurt alleen de core-soorten (`sendCoreMail`,
   `src/core/api/auth/core-mail.ts`; een andere soort mislukt definitief met `INTERNAL_ERROR`). Moet een app-taak mailen,
   vraag dan eerst een besluit van de eigenaar.
5. **Tests**: een unit-test van `run` met een nep-`withJob`, en een integratietest (`*.int.test.ts`) van de functie als
   `app_jobs`. Voorbeeld: `src/api/jobs/files.ts` met `test/jobs/files-delete-blobs.int.test.ts`.

## Een rol toevoegen of weghalen

Een app voegt rollen toe zonder `src/core` te wijzigen (spec [rollenregister](template/specs/rollenregister.md)). `user` en
`admin` liggen vast; `beheer: true` eist een MFA-sessie voor elke permissie van de rol en telt mee voor de laatste beheerder.
Het register staat op twee plekken die gelijk moeten zijn: de code en de tabel `app.roles`.

Toevoegen, in één PR:

1. **Migratie**: `select app.register_role('planner', false);` in een nieuwe migratie (`db/migrations/`), daarna
   `pnpm db:generate`. De naam past op `^[a-z][a-z0-9_]*$` en is hooguit 32 tekens (`ROLE_NAME_MAX_LENGTH`).
2. **Register**: `defineRoles({ planner: { beheer: false } })` in `src/shared/roles.ts`, met dezelfde vlag als de migratie.
3. **Permissies**: de rol bij elke permissie die hij krijgt in `src/shared/permissions.ts`; `app.use` heeft elke rol vanzelf.
   Geef een rol die via de webapp inlogt ook `me:read`.
   Een naam buiten het register weigert `definePermissions` bij het laden.
4. **Seed-account en naam**: een regel in `src/api/dev/seed-accounts.ts` en in `roleLabels` (`src/web/copy/ui.ts`); zonder
   is het een typefout. De dev-rolwisselaar, de rolfilter en het uitnodigformulier tonen de rol dan vanzelf.
5. **Tests**: een test per verboden rol voor elke permissie (`src/shared/permissions.test.ts`); in
   `test/security/fixtures.ts` de rol in `PERMISSIE_ORACLE` bij `app.use` en bij elke permissie die hij krijgt, en een
   beheerrol ook in `MFA_ROLLEN` (de actorsoorten van de securitysuite komen vanzelf uit het register; `appUseVerschil` en
   `beheerVerschil` in `test/security/routes.int.test.ts` zijn rood met de rolnaam tot dat klopt); en `pnpm test:db`:
   `test/auth/roles-register.int.test.ts` faalt zolang code en database verschillen.

Weghalen gaat andersom: eerst de dragers een andere rol geven (`app.assign_role`), dan de rol uit de permissies, het
seed-account, `roleLabels` en `src/shared/roles.ts`, en een migratie met `select app.unregister_role('planner');` (met
dragers weigert de database: `23503`). De vlag wijzigen: `app.register_role` opnieuw aanroepen en `src/shared/roles.ts`
gelijk zetten; de database weigert met `LAST_ADMIN` als daardoor geen telbare beheerder overblijft.

Loopt het uiteen, dan faalt het dicht: een rol alleen in de code is niet toe te kennen (`23503`), een rol alleen in de
database is `FORBIDDEN` op elke route, en accountbeheer blijft achter `app.is_mfa_admin()` (de vlag in de database).
Geeft de permissietabel accountbeheer aan een rol zonder `beheer`, dan weigert de database (`FORBIDDEN`).

## Een tweede schil

Een deel van de app met een eigen indeling (bijvoorbeeld een portaal naast het beheer) krijgt een eigen layoutroute met
een eigen schil (spec [schillen](template/specs/schillen.md), deel B). Skip-link, focus, offlinemelding en afdrukken komen
uit `ShellFrame`; meldingen uit `ToastProvider`. Compleet voorbeeld met twee layoutroutes, guard, navigatie per schil en
`ThemeScope`: `src/web/features/layout/twee-schillen.test.tsx`. `pnpm check:schillen` (in `gate:fast`) bewaakt stap 2 en 3 en dat `ShellFrame` alleen in een schil staat. Hij leest
statisch: een layoutroute met een inline component (`component: () => …`) of een schil die meer dan één laag onder het
layoutcomponent zit, ziet hij niet en meldt hij als fout; geef de route het layoutcomponent zelf.

1. **Kies de schil**: `SidebarShell` of `TopbarShell` (vorm: `src/core/web/ui/sidebar-shell.tsx`,
   `src/core/web/ui/topbar-shell.tsx`), of een eigen schil op `ShellFrame` in `src/web/ui/<naam>-shell.tsx`. Een eigen schil
   is trede vijf van de stijlladder: eerst akkoord van de eigenaar. Render `ShellFrame` nergens anders dan in een schil in
   `src/core/web/ui/` of `src/web/ui/`.
2. **Bij een eigen schil een contracttest**: `shellContract(MijnSchil, { props })` uit `#core/web/ui/testing.tsx` in een
   testbestand naast de schil (vorm: `src/core/web/ui/shell-contract.test.tsx`). Zonder die suite faalt `check:schillen`.
   Een eigen schil geeft `buildInfo` uit `ShellProps` door aan `ShellFrame` (de voet met versie en build, spec
   release-versie); de suite eist dat. Het layoutcomponent haalt hem op met `useBuildInfo(toontBuildInfo(pad))` uit
   `src/web/features/layout/queries.ts` (vorm: `src/web/features/layout/app-layout.tsx`).
3. **De layoutroute** in `src/web/routes/_<naam>.tsx`: een id van één segment dat met `_` begint, `beforeLoad: guard(…)` en
   als `component` het layoutcomponent (vorm: `src/web/routes/_app.tsx`). De guard bewaakt de lintregel `route-guard`; dat
   het component een geregistreerde schil rendert, bewaakt `check:schillen`. Schermen van dat deel zijn kindroutes in
   `src/web/routes/_<naam>/`.
4. **De permissie**: een bestaande, of een nieuwe in `src/shared/permissions.ts` met een test per verboden rol
   (`src/shared/permissions.test.ts`, R-TEST-03).
5. **Het layoutcomponent** in `src/web/features/layout/` dat de schil vult met navigatie, gebruikersnaam en profielmenu,
   desgewenst binnen een `ThemeScope` met een thema uit `src/web/styles/themes.ts` (vorm:
   `src/web/features/layout/app-layout.tsx`).
6. **Een eigen navigatielijst** als export in `src/web/lib/nav.ts` (naast `navItems`), in het layoutcomponent gefilterd met
   `visibleNavItems`. Een link naar het andere deel staat alleen in de lijst als de permissie van dat deel erbij staat.
7. **E2E** met `scanAxe` op 375 en 1280 px in `e2e/<naam>.spec.ts` (vorm: `e2e/shell.spec.ts`). `ui:check` draait de spec
   mee, maar ontdekt een nieuwe layoutroute niet zelf.

## Stappen

1. **Spec** met status `goedgekeurd`: `docs/template/specs/accountbeheer.md` (routes, foutcodes, teksten, ACs, testplan).
2. **Migratie** met RLS, grants en policies, of een view van `app_definer`: `db/migrations/*_user_roles.sql`, `*_accounts_view.sql`; een functie van `app_definer` die in `better_auth` schrijft: `*_account_blocking.sql` (ADR 0043).
   pgTAP per policy: `db/tests/user_roles.sql`, `db/tests/accounts.sql`; nieuwe functie → regel in `db/tests/functies.sql`.
   `db/tests/schrijfbaarheid.sql` bewaakt daarnaast verplichte insertvelden en leeszichtbaarheid bij deletes door
   `app_definer`. Een trigger als insertbron of een nieuwe gedetecteerde delete-tabel vraagt een uitgevoerde probe
   in dat bestand; alleen een registratie of aanwezige policy bewijst geen geslaagde handeling. Leg bij beschermd
   domeinbeleid zowel een verwijderbare als een beschermde rij vast; de deletefilter moet beide selecteren.
3. **Schema genereren**: `pnpm db:generate` (snapshot en `src/api/db/schema.ts`); nieuwe id-kolom → `db/ids.json`.
4. **Permissie** en **foutcode**: `src/shared/permissions.ts`, `src/shared/errors.ts`, tekst in `src/web/copy/errors.ts`.
5. **Contract** (zod, `.strict()`): `src/shared/contracts/accounts.ts`, opgenomen in `src/shared/contracts/index.ts`.
   GET- en DELETE-velden alleen `z.string()`, `z.enum()`, string-`z.literal()`, `z.coerce.number()` of `z.stringbool()`
   (ook achter optional/default, in een union of als invoer van een pipe), en het eerste padsegment is nooit `health`,
   `ready`, `auth`, `dev`, een parameter of `*`; anders gooit `defineContract` of `createApp` (spec `route-valkuilen`).
6. **Integratietests** vóór de handler (verboden rol, beheerrol zonder MFA, ongeldige input, ACs): `test/api/accounts.int.test.ts`
   met de testkit (`beginTestDb`, `asUser`). Bij een nieuwe of verruimde permissie schrijft de aparte tester ze, anders de
   developer eerst zelf (R-WORK-04).
7. **Route** met `defineRoute` en `tx`: `src/api/routes/accounts.ts`, opgenomen in `src/api/app.ts`. Iets buiten de database
   via `ctx.services`: `src/api/services.ts`. Een lijstroute decodeert de cursor met `decodeListCursor` en maakt `q` geschikt voor `ilike`
   met `containsPattern`, beide uit `#core/api/route/list-query.ts`; een eigen kopie weigert de lintregel `lijstquery`.
8. **Queries** (key-factory met de search in de key, hooks, `placeholderData`, mutaties die invalideren): `src/web/features/accounts/queries.ts`.
9. **Scherm** met kitcomponenten uit `src/web/ui` en teksten uit `src/web/copy/ui.ts`: `src/web/features/accounts/accounts-page.tsx`,
   `invite-dialog.tsx`. Een lijst met zoeken en sorteren in de search params (`defineListSearch`, `useListSearch`, `uniqueById`, `ListToolbar`;
   spec [lijstpagina](template/specs/lijstpagina.md)); `new:resource` maakt die uit de sjablonen, met de sorteringen nieuwste en oudste. Elke sortering
   noemt in `cursorKeys` de maximale lengte van haar sleuteldelen; `defineListSearch` weigert bij het laden een te lange sleutel en de route
   maakt de cursor met `search.encodeCursor` (`src/shared/contracts/accounts.ts`).
   Een lijst met "Meer laden" is altijd `DataTable` met `loadMore`, binnen `AsyncView` met `refresh`, zodat een mislukte volgende
   pagina de geladen rijen laat staan (vorm: `src/web/features/files/files-page.tsx`, sjabloon `scripts/kit/templates/page.tsx.tmpl`;
   spec [resource-generator](template/specs/resource-generator.md)). De rijen gaan door `uniqueById`, want `DataTable` weigert dubbele ids. Een losse
   `Table` alleen voor een vaste tabel zonder paginering of laadknop. De accountpagina bouwt haar tabel nog met de hand en is daarvoor geen voorbeeld.
10. **Route** met guard: `src/web/routes/_app/admin/accounts.tsx`; menu-item per rol in `src/web/lib/nav.ts`;
    `src/web/lib/nav-guard.test.tsx` eist per rol dat een zichtbaar item naar een route leidt die de guard doorlaat.
11. **E2E** per AC met axe op 375 en 1280 px: `e2e/accounts.spec.ts`.

Bewijs per PR: `pnpm gate:fast`, `pnpm test:db` en `pnpm ui:check`. De agent voert de veilige runner uit of verzamelt de werkelijke CI-uitslag op de juiste SHA; zie [agentdoorloop](operations/agent-doorloop.md).
