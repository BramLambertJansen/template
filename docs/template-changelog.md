# Wijzigingen van de template

Hier staan wijzigingen die van belang zijn bij het gebruiken of bijwerken van de template. De nieuwste releasekop is gelijk aan
`TEMPLATE_VERSION` in `src/core/shared/template-version.ts` (`test/scripts/template-version.test.ts`). `CHANGELOG.md` in de
hoofdmap is van de app. Oudere bouwstappen en reviews zijn terug te vinden in Git en de pull requests.

Een release is de eenheid van een update (ADR 0094, spec `template-release`). Een PR schrijft haar wijziging niet hier maar als
fragment in `docs/template-changelog.d/` (vorm en naam: `docs/template-changelog.d/README.md`); `pnpm template:release <x.y.z>`
voegt de fragmenten samen tot een releasesectie onder `## [Unreleased]` en zet `TEMPLATE_VERSION`. Na de merge van de
release-PR tagt de eigenaar de squash-commit op `main` als `template-v<x.y.z>`. Een release-tag verplaatst niet: een fout
herstel je met een nieuwe release. Wat een app bij een update moet doen, staat per release onder `### Bij een update`;
`pnpm template:status` toont in een app welke releases en notities nog openstaan.

## [Unreleased]

Nog niet uitgebrachte wijzigingen staan als fragment in `docs/template-changelog.d/`.

## [0.4.0] - 2026-12-03

### Opgelost

- Bestandsopslag deel C (spec `docs/template/specs/bestandsopslag.md`, AC-32 en AC-33): `files.delete-blobs` wacht nu
  `uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS` (300 s, `src/shared/limits.ts`) voordat hij een sleutel verwijdert, zodat
  een upload die vlak vóór het verlopen begon en nog loopt, of klokverschil, geen object zonder rij achterlaat. De som komt uit
  `deletionMinAgeSeconds` (`src/api/jobs/files.ts`). De lokale adapter weigert een PUT met `FORBIDDEN` als het token verliep
  terwijl de body binnenkwam, en slaat dan niets op (`src/core/api/storage/local.ts`).

### Bij een update

- Neem `FILE_DELETION_MARGIN_SECONDS` over in je `src/shared/limits.ts` en de nieuwe `src/api/jobs/`.
- Een app met `uploadUrlTtlSeconds` boven 600 start niet meer: `appJobs` weigert bij opstart een som boven
  `MAX_FILE_URL_TTL_SECONDS` (900). Verlaag `uploadUrlTtlSeconds` in `src/shared/limits.ts`.

## [0.3.0] - 2026-12-03

### Toegevoegd

- Lintregel `rails/bestandskiezer` en helper `armFileChooser` (`e2e/support/file-chooser.ts`, leerpunt uit PR #1054): een
  test wacht op de bestandskiezer alleen via `const chooser = await armFileChooser(page)` vóór de actie, daarna
  `await chooser.opened`. Een kale `waitForEvent('filechooser')` of `on('filechooser')` garandeert niet dat het
  onderscheppen in de pagina actief is vóór de actie; opent de actie de kiezer eerder, dan annuleert headless Chromium hem
  en blijft het event uit (instabiele e2e files/AC-22). `armFileChooser` wacht met een rondgang naar de pagina.
- Bewaking van de toolchain (spec `toolchain-bewaking`, R-PROV-04): `pnpm check:toolchain`
  (`scripts/kit/check-toolchain.mjs`) meldt als Node, pnpm of TypeScript achterloopt op "hoogste binnen de vertrouwde
  major", of als de volgende major klaar is. De workflow `.github/workflows/toolchain.yml` draait hem wekelijks en houdt
  één issue bij; `pnpm template:status` verwijst ernaar. `dependency-achterstand` meldt nu ook een update-PR met rode CI
  op zijn head (`CI rood (<check>)`), ongeacht de leeftijd.
- `pnpm pr:log <nr>` toont per rode CI-job van een PR alleen de regels rond elke `##[error]`, lokaal en in de cloud. Het script
  leest alleen en draait buiten de sandbox onder de ankertoets van het rolhek (alleen de hoofdsessie, alleen precies die vorm,
  scripts, rails en hostbestanden gelijk aan het anker); de permissie staat in `ask` (spec `ci-log`, ADR 0102).
- Receptenkaart `docs/operations/recepten.md` met per git-, gh- en CI-handeling het commando dat lokaal en in de cloud werkt,
  te lezen met `node scripts/kit/feiten.mjs recepten` (`--alle` voor beide kolommen). `pnpm ratchet` toetst nu elk commando
  dat een agentinstructie (`.claude/skills`, `.claude/agents`, `.claude/rules`, `AGENTS.md`, `CLAUDE.md`) of de kaart
  voorschrijft tegen het rolhek en `permissions.deny` (`docs:recept-rolhek`). De skill `opleveren` haalt CI-logs en de
  mergestatus via `gh api` op en dient een leerpunt in bij `template.repository` (spec `agent-recepten`).
- Uitnodiging intrekken (spec `accountbeheer-uitbreiding`, accounts/AC-15): `DELETE /api/accounts/:id/invitation`
  (`accounts:invite`, rate limit `duur`, auditregel `core.account.revoke`). Een uitgenodigde rij in `/admin/accounts` heeft nu
  het menu "Acties voor {naam}" met "Opnieuw uitnodigen" en "Uitnodiging intrekken" (bevestiging in een `ConfirmDialog`); de
  losse knop "Opnieuw uitnodigen" is weg. Intrekken loopt in één transactie op de pool van `auth_service`
  (`src/core/api/auth/revoke-invitation.ts`); een nieuwe `databaseHooks.account.create.before` geeft bij een ingetrokken
  uitnodiging `INVALID_TOKEN` in plaats van een 500.
- `Table` (`src/core/web/ui/table.tsx`) heeft de optionele prop `regionRef` voor de focusbare region-omhulling (naam en
  focusring); wie de focus naar een tabel wil zetten, zet hem daarop. De accountlijst doet dat na intrekken als de rij weg is.
- Resetlink sturen (spec `accountbeheer-uitbreiding`, accounts/AC-16): `POST /api/accounts/:id/reset-link` (`accounts:manage`,
  rate limit `duur`, auditregel `core.account.reset_link`); alleen een actief account, anders `ACCOUNT_INVITED`,
  `ACCOUNT_BLOCKED` of `ACCOUNT_DEACTIVATED`. In `/admin/accounts` staat "Resetlink sturen" vooraan in het menu van een actieve
  rij (niet op de eigen rij), met een niet-rode `ConfirmDialog`. `sendResetPassword` (`src/core/api/auth/reset-password.ts`)
  stuurt een account met wachtwoord de resetmail (`src/core/api/mail/password-reset.ts`, link 1 uur:
  `RESET_LINK_TTL_SECONDS`) naar `/uitnodiging?token=…&soort=reset`; een uitgenodigd account houdt de uitnodiging van 7 dagen.
  Na de reset gaat `session_version` omhoog (after-hook op `/reset-password`). Nieuwe foutcode `RESET_LINK_INVALID`;
  `/login?gewijzigd=true` toont "Je wachtwoord is gewijzigd.". `pnpm admin:create --reset-password` stuurt nu ook de resetmail.
- De lintregel `rails/korte-ref` weigert in `rails/` en `scripts/kit/` de korte naam `origin/main` als git-argument
  (ook `origin/main^{commit}`, `origin/main:pad`, `HEAD..origin/main`) en eist `refs/remotes/origin/main`: een lokale
  branch `origin/main` kan de vertrouwde ref zo niet schaduwen. Tekst in meldingen blijft toegestaan; de scripts van
  `pnpm pr:verify`, `pr:merge`, `pr:resolve`, `pr:log` en de check-* lezen nu de volle naam (leerpunt #934,
  `eslint.config.js`).
- `check-docs` (in `pnpm ratchet`, strikt) faalt als een PR een uitgebrachte sectie `## [x.y.z]` van
  `docs/template-changelog.md` wijzigt of verwijdert tegenover de merge-base met `origin/main`
  (`docs:changelog-behoud:<versie>`, regel 19 in `scripts/kit/check-docs.mjs`, leerpunt #837). Zo'n regel kwam in geen
  enkele release; zet de wijziging als fragment in `docs/template-changelog.d/`.
- `check-docs` (in `pnpm ratchet`) faalt als het regelboek, een geldig ADR, een operationeel document of een agentinstructie
  een commando buiten de sandbox (`sandbox.excludedCommands`) "zonder prompt" noemt dat niet in `permissions.allow` staat,
  of een commando dat in `ask` of `deny` staat (spec `zonder-prompt`, `scripts/kit/zonder-prompt.mjs`, leerpunt #873).
- `pnpm ratchet` weigert een nieuwe regel `GEWIJZIGD (… <ns>/AC-n …)` in een testbestand als dat AC op `main` al gebouwd was
  en zijn lijstitem in de spec gelijk is aan dat op de merge-base met `origin/main` (leerpunt #940, sleutel `docs:ac-tekst:<spec>:<AC-n>`,
  `scripts/kit/check-docs.mjs` regel 20, `scripts/kit/ac-tekst.mjs`): een test die voor een AC verandert, liet zo de
  AC-tekst onwaar staan. Klopt de tekst nog (bijvoorbeeld alleen een nieuwe testnaam), zet dan `AC-tekst klopt` in het
  commentaar.
- App-thema's (spec `docs/template/specs/app-thema.md`, deel C): een register `src/web/styles/themes.ts` met
  `defineThemes`, themablokken `[data-app-theme='<naam>']` in `src/web/styles/theme.css`, `setAppTheme` en
  `applyStoredTheme(themes)` (bewaard onder `app-thema`, los van `thema`) in `src/core/web/lib/theme.ts`, het component
  `ThemeScope` voor een thema op een deel van de app, een contrasttest per thema (licht en donker) en een themakiezer op
  `/design-system`. De template levert twee voorbeeldthema's mee: `strak` en `zacht`.
- `pnpm ratchet` weigert een gewijzigd changelogfragment dat al op de merge-base met `origin/main` staat (leerpunt #877,
  sleutel `docs:fragment-behoud:<bestand>`, `scripts/kit/check-docs.mjs` regel 17): een PR op een hergebruikte branchnaam
  overschreef zo stil het item van een eerdere PR. Verwijderen en toevoegen blijven mogen.
- Versie en build-SHA onderaan in elke schil: `ShellFrame` krijgt de prop `buildInfo` en toont een kleine voet
  `Versie x.y.z · build abc1234` (zonder `BUILD_SHA` alleen de versie, zonder antwoord niets). Nieuw: `buildInfo()` in de
  API-client (`src/core/web/lib/api-client.ts`), `buildInfo` in `ShellProps`, een contractgeval in `shellContract`
  (`src/core/web/ui/testing.tsx`). Spec `release-versie` (addendum, AC-11 tot AC-14).
- Bestandsopslag, deel A (spec `docs/template/specs/bestandsopslag.md`, ADR 0060): de poort `FileStorage` met
  `defineFileStorage` en `createFileService` (enige bron van `STORAGE_UNAVAILABLE`) in `src/core/api/storage/`, de lokale
  adapter achter `/api/dev/files/:token` (alleen `APP_ENV=local` of `test`), de contracttestsuite `fileStorageContract`
  en `pnpm check:storage-adapters` in `gate:fast`. De route kit krijgt een optionele `prepare`-stap (`ctx.prepared()`),
  `createApp` een optie `files` met opstartcontroles op `FileLimits`, de CSP een optionele upload-origin, `format.bytes`
  en `uploadFile` in de API-client. Nog geen tabel, routes of scherm (deel B); bestanden niet in productie tot deel C
  (R-OPSL-04).
- Componenttokens voor de eerste set (spec `app-thema`, deel A): Button, de invoervelden, Card, Dialog, Table,
  StatusBadge, Tabs, Notice en Toast halen vorm en kleur uit `--<component>-<eigenschap>` in
  `src/core/web/styles/components.css` (hooguit zes per component), met klassen als `rounded-button`, `shadow-card` en
  `border-control`. De standaarden geven dezelfde uitstraling als voorheen (`e2e/app-thema.spec.ts` tegen een nulmeting).
  Nieuw semantisch invoertoken `--density-focus-ring` (standaard `2px`); `--focus-ring-width` wordt
  `max(var(--density-focus-ring), 2px)`. De sectie "Componenttokens" op `/design-system` toont elk token met standaard en
  berekende waarde.
- Setupscript bouwstap 2 (spec `nieuwe-app-script`): `node scripts/kit/nieuwe-app.mjs repo-instellingen --repo
  <owner>/<slug> [--beschrijving <tekst>] [--controleer] [--dry-run]` zet de repo-instellingen van playbook 6.2 (merge-methoden,
  workflow-rechten, Actions) na een controle van `origin` en de vorm van `main`. `--controleer` schrijft niets en toetst de
  ruleset `main` tegen de payload van `scripts/github-ruleset.sh` en de instellingen tegen 6.2, met de nieuwe alleen-lezende
  module `scripts/kit/ruleset-controle.mjs` (begin van `check-github`, roadmap ST-01). `docs/nieuwe-app.md` 6.2 noemt het
  deelcommando in plaats van de `gh`-blokken.
- Het rolhek weigert voor elke rol een netwerk- of signeergevoelig commando dat een patroon uit `sandbox.excludedCommands`
  raakt maar er niet in zijn geheel op past (`git commit -F m 2>&1 | tail`, `git push -u origin <branch>`, `pnpm run test:db`),
  met de juiste vorm in de reden. De MCP-schrijftools `push_files`, `create_or_update_file` en `delete_file` geven een vraag
  (hoofdsessie) of een weigering (subagent); `gh api` dat `main` verwijdert of verzet, is voor elke rol verboden. Een
  cloudsessie toont de route bij de start in één regel (spec `cloud-netwerkvorm`, `rails/hooks/lib/rolhek.mjs`).
- Rail op de kit (spec `app-thema`, deel B): de lintregel `rails/klassen-kit` (`rails/eslint/klassen-kit.mjs`) geldt
  voor `src/core/web/ui` en `src/web/ui` en weigert arbitrary values (ook met `var()`), `x-(--y)`, hex- en oklch-kleuren,
  `!`, `dark:` en `style` met een vaste waarde in `className`, `cn(…)`, `cva(…)` en constanten die daarin gelezen worden.
  Dialog en QrCode gebruiken daarvoor nieuwe `@utility`-klassen in `src/core/web/styles/index.css` (zelfde berekende stijl).
  R-UI-04 noemt de kit; `rails/klassen` voor `features/` en `routes/` blijft ongewijzigd.
- `pnpm lint` vangt nu een React-hook na een vroege `return` of in een voorwaarde: `react-hooks/rules-of-hooks` uit
  `eslint-plugin-react-hooks` (7.1.1) staat in `eslint.config.js` voor `src/web` en `src/core/web` (leerpunt #1031; bewijs
  `test/rails/eslint-react-hooks.test.ts`). Alleen die regel, niet de React Compiler-regels van de recommended-set.
- Eigen schillen en meerdere schillen per app (spec `docs/template/specs/schillen.md`, deel B): `pnpm check:schillen` in
  `gate:fast` eist een `shellContract`-suite voor elke schil op `ShellFrame`, een geregistreerde schil onder elke
  layoutroute (`/_<naam>`) en `ShellFrame` alleen in een schil in `src/core/web/ui/` of `src/web/ui/`. Nieuw recept
  "Een tweede schil" in `docs/gouden-pad.md`; `shellContractCases` in `src/core/web/ui/testing.tsx` geeft de gevallen van
  de contracttest los.
- Achtergrondtaken (spec `achtergrondtaken`, deel B–D; ADR 0050): een runner in het API-proces (`startJobs`, `runJobsOnce` in
  `src/core/api/jobs/`) met batches onder een advisory lock, de rol `app_jobs` (`JOBS_DATABASE_URL`, verplicht) met `withJob()`,
  en opruimen van verlopen sessies, verificaties en rate-limit-rijen (`purgeExpired()`, als `auth_service`) en van app-tabellen
  met een termijn uit `app.retention` (`app.purge_expired`). Een app registreert eigen taken met `jobs` in de
  `runServer`-aanroep van `src/api/server.ts` (nummers vanaf 100). De server controleert bij opstart één verbinding als
  `app_jobs` (ADR 0049 punt 3) en start niet als die faalt; readiness blijft één ping als `api_user`. Runbooks:
  `docs/operations/rollen.md` en `docs/operations/achtergrondtaken.md`.
- Kitcomponent `TextLink` (spec `text-link`, `src/core/web/ui/text-link.tsx`): een zelfstandige link binnen de app,
  onderstreept, met focusring en 44 px aanraakdoel, via de router. Voorbeeld op `/design-system` (vak Acties); de
  bevestigingspagina van een nieuw e-mailadres gebruikt hem. NavLink en TextLink delen de klikafhandeling
  (`src/core/web/ui/internal-link.ts`), zonder gedragswijziging van NavLink.
- Strengere databasecontroles zonder omweg (spec `migratiepoorten`). `pnpm check:migrations` weigert SQL na
  `-- migrate:down`, `disable row level security` en `no force row level security` buiten de vorm van R-DB-17.
  `pnpm check:secdef` leest alleen de up-sectie, de hele search_path-lijst, weigert search_path via `alter` en toetst ook
  namen na een komma en na `using`. `check-policies` telt een policynaam alleen in een echte assert. Nieuw pgTAP-bestand
  `db/tests/migratiepoorten.sql`: alleen de schema's `public`, `app`, `better_auth` en `tap`, elke FK naar
  `better_auth."user"` met `on delete cascade` of `set null`, en unieke policynamen.
- Cloud: de toolchain herstelt zichzelf na een pin-bump (spec `cloud-toolchain-zelfherstel`, ADR 0112). Een nieuwe
  SessionStart-hook `werkstraat toolchain-herstel` (matcher `startup`, timeout 600 s,
  `rails/hooks/lib/toolchain-herstel.mjs`) draait alleen met `CLAUDE_CODE_REMOTE=true`: wijken Node, pnpm of
  `node_modules` af van de pins en is de invoer van de installatie gelijk aan `main`, dan draait hij
  `scripts/cloud-setup.sh` met een deadline van 540 s voor de hele procesgroep, met de uitvoer in
  `~/.cache/werkstraat/toolchain-herstel.log` en één regel in de context. De lader ververst daarvoor het anker en wist bij
  parallel uitpakken geen intacte map meer. In de cloud noemt `feiten.mjs` bij een afwijkende versie de omgevingscache als
  oorzaak, met één herstelroute (`scripts/kit/toolchain.mjs`, optie `cloud`). Zie `docs/ENVIRONMENT.md`, Problemen.
- CSV-export (spec `csv-export`): het kitcomponent `ExportCsvButton` en `toCsv` met `CsvColumn` in `src/core/web/ui/`,
  via `src/web/ui/index.ts`. De knop downloadt de meegegeven rijen in de browser als CSV voor Nederlandse Excel (UTF-8
  met BOM, puntkomma, CRLF) en zet een apostrof voor cellen die met `=`, `+`, `-`, `@`, tab of CR beginnen. Voorbeeld in
  de DataTable-sectie op `/design-system`, gebruiksdoc in `docs/ui-data-display.md`. Geen dependency, route of
  permissie; bestaande lijsten krijgen pas een export als een app de knop zelf toevoegt.
- `pnpm ratchet` toetst strikt dat een acceptatiecriterium dat tegenover de merge-base met `origin/main` nieuw of gewijzigd
  is, achter `Toets:` een testbestand noemt (spec `ac-toets`, `scripts/kit/ac-toets.mjs`). Ongewijzigde AC's, vervallen
  AC's en hernoemde specs tellen niet; alleen andere witruimte of een merkteken `(vervallen)`, `(nieuw)` of `(voorbeeld)` is
  geen wijziging.
- `pnpm meting` telt weigeringen en subagent-runs per rol: `weigeringenPerRol` en `subagentsPerRol` (runs, toolcalls,
  zonder telling) per sessie en per branch, twee nieuwe rijen in `--pr-tabel` en velden onder `prTabel` in `--json`. De
  meethook slaat bij een afgeronde `Agent`-run alleen `tc` op, het aantal toolcalls uit `totalToolUseCount`; nooit tokens
  of tekst (spec `agents-leveren`, `rails/hooks/lib/meting.mjs`, `scripts/kit/meting.mjs`).
- `node scripts/kit/reviewpakket.mjs [--basis <ref>] [--sinds <sha>] [--spec <pad>]` schrijft een reviewpakket (spec, log,
  stat en diff tegenover de merge-base, of met `--sinds` alleen de fixcommits) naar `.reviewpakket/` en zet het pad op
  stdout. Gegenereerde bestanden staan alleen in Stat. De hoofdsessie draait het vóór elke review (spec `agents-leveren`,
  `docs/operations/agent-doorloop.md`).
- Schaduwmodus met tijdgrens (ADR 0106, spec `schaduwmodus`, R-PRINC-13): een nieuwe controle mag hoogstens 14 dagen alleen
  loggen en staat dan in `.kit/schaduw.json`. `pnpm ratchet` heeft twee strikte modules, `schaduw-register` (schema,
  `ALTIJD_HARD`, geen verlenging tegenover de merge-base) en `schaduw-termijn` (rood na de einddatum volgens de commitdatum
  van HEAD, of bij een uitvoerder die skipt), plus de meldingen `schaduw-termijn` en `schaduw` (`scripts/kit/schaduw.mjs`,
  map `schaduw` in `scripts/kit/ratchet.mjs`). De groene regel van `pnpm ratchet` noemt ook de strikte modules.
  `pnpm meting --schaduw` telt de meetregels `Schaduw` per controle (`scripts/kit/meting-schaduw.mjs`).
  `pnpm template:release` weigert een gevuld register. In een app doen de checks niets.
- `scripts/cloud-omgeving.sh` (spec `cloud-zelfinstallatie`): de tekst voor het veld "Setup script" van een cloudomgeving.
  Het start in de map boven de clone, draait `scripts/cloud-setup.sh` van elke repo eronder (`→ <pad>` per script) en
  eindigt met de exitcode van het eerste script dat faalt; zonder treffer `✗ scripts/cloud-setup.sh niet gevonden onder
  <map>`. Eén omgeving dient zo elke repo uit de template.
- Foutreferentie (spec `foutreferentie`): bij een serverfout (≥ 500) tonen `RouteError`, `AsyncView` en `Form` onder de
  foutzin "Referentie: <id>" met de knop "Referentie kopiëren"; de id is de `requestId` uit de foutbody. `ApiError` heeft
  daarvoor `requestId` (alleen een veilige korte id, `safeRequestId`, anders `null`), `supportReference()` is de
  beslisregel en `ErrorReference` staat in `src/web/ui/index.ts` voor eigen foutweergaven. Zie
  `docs/ui-error-reference.md`.
- Bestandsopslag deel B (spec `docs/template/specs/bestandsopslag.md`, AC-7 t/m AC-23): migratie
  `db/migrations/20261127120000_files.sql` met `public.files`, de wachtrij `app.file_deletions` en de trigger
  `files_enqueue_deletion`; permissies `files:read` en `files:write`; foutcodes `FILE_TYPE_NOT_ALLOWED`, `FILE_TOO_LARGE`,
  `FILE_UPLOAD_INCOMPLETE` en `FILE_LIMIT_REACHED`; vijf routes onder `/api/files` (`src/api/routes/files.ts`) en het scherm
  `/bestanden` met menu-item "Bestanden"; `Input` kent een variant voor `type="file"`. Zonder opslagadapter geven de routes
  `STORAGE_UNAVAILABLE`; lokaal en in tests gebruikt de API de lokale adapter. Opruimen van objecten volgt in deel C.
- Bestandsopslag deel C (spec `docs/template/specs/bestandsopslag.md`, AC-24 t/m AC-29 en AC-32): de taak `files.delete-blobs`
  (nummer 100, `src/api/jobs/files.ts`) verwijdert de objecten uit de wachtrij `app.file_deletions` via de functies van klasse
  `job` `app.claim_file_deletions` en `app.finish_file_deletion` (`db/migrations/20261202120000_file_deletion_jobs.sql`). Een
  sleutel wacht eerst `uploadUrlTtlSeconds`, zodat een nog geldige upload-URL geen object zonder rij achterlaat. Verlopen
  uploads ruimt `core.purge` op via `app.purge_expired`. `ServerConfig.jobs` mag een functie zijn die `{ files }` krijgt.
- Kitcomponent `Wizard` (stappenformulier) met `wizardStep`: voortgang, validatie per stap via het bestaande `Form`, Vorige
  zonder dataverlies en één verzendactie op de laatste stap; een tweede submit tijdens "Bezig…" roept `onSubmit` niet
  opnieuw aan. Voorbeeld op `/design-system?vak=patronen`, gebruik in `docs/ui-stappenformulier.md` (spec
  `stappenformulier`). Een app hoeft niets te doen; importeer `Wizard` uit `src/web/ui/index.ts` wanneer je meerstaps-invoer
  nodig hebt.
- `pnpm ratchet` (check-docs regel 22) toetst in elke spec die niet `vervallen` is de tabellen met de kolommen `Code` en
  `HTTP`: elke foutcode heeft de status die `statusFor` (`src/core/api/errors.ts`) geeft, dus 409 voor een app-code. Een
  nieuwe core-code in een templatespec is vrijgesteld (`scripts/kit/foutcode-status.mjs`, leerpunt #1037). Het
  spec-sjabloon noemt de tabelvorm (`docs/specs/_template.md`).
- De hoofdsessie mag een leerpunt sluiten als opgelost (`gh issue close --repo <repo> <nr> --reason completed`, ook `-r`)
  na een comment `opgelost: <verwijzing>` (`#<pr>`, commit-SHA of `ADR <nnnn>`); de job `leerpunt` telt die sluiting als
  bewijs als elke genoemde PR gemerged is in de standaardbranch (spec `leerlus-bewijs` AC-16..AC-20, ADR 0109,
  `rails/hooks/lib/rolhek.mjs`, `scripts/kit/leerpunt-check.mjs`).
- Offline-melding en printstijlen in de AppShell (spec `offline-en-print`, `docs/offline-en-print.md`): valt het netwerk weg,
  dan toont de schil onder de topbalk "Je bent offline. …" (`role="status"`) en bij herstel 5 s "Weer online."; nieuw publiek
  component `OfflineNotice` voor schermen zonder AppShell. Bij afdrukken verdwijnen skip-link, sidebar, topbalk, melding en
  toasts, krijgt de inhoud de volle breedte en drukt de app af in het lichte thema. Een app hoeft niets te doen; plaats
  `OfflineNotice` niet zelf binnen de AppShell, want daar staat hij al.
- Account verwijderen (spec `privacy`, deel C; R-PRIV-02): `DELETE /api/accounts/:id` (`src/api/routes/accounts.ts`) via
  `ctx.privacy.deleteAccount(id)`, dat de databasefunctie `app.delete_account` (`db/migrations/20261201130000_delete_account.sql`)
  en daarna de verwijderaars van de app (`createApp({ privacy })`, `defineEraser` in `src/core/api/privacy/index.ts`) in
  dezelfde transactie draait. Alleen een admin met MFA, niet het eigen account, niet de laatste telbare beheerder; auditregel
  `core.account.delete`. `app_definer` krijgt delete op `better_auth."user"` en `verification` en select op
  `verification."value"` (R-DB-14). In `/admin/accounts` staat de rijactie "Verwijderen" (laatste, niet bij het eigen account);
  `Notice` kreeg een optionele `focusRef` om de focus na de actie op de statusregel te zetten.
- Export van de eigen gegevens (spec `privacy`, deel B; R-PRIV-04): `GET /api/me/export` (`src/api/routes/me.ts`) met de
  databasefunctie `app.export_me()` (`db/migrations/20261201120000_export_me.sql`) en de exporters van de app via
  `createApp({ privacy })` (`src/core/api/privacy/index.ts`, `defineExporter`). De template registreert de exporter
  `bestanden` (`src/api/privacy.ts`). Op `/account` staat de kaart "Mijn gegevens" met het nieuwe kitcomponent
  `DownloadJsonButton`; de downloadhulp staat nu in `src/core/web/ui/download.ts`, gedeeld met `ExportCsvButton`.
- Drie lintregels maken R-WEB-01 afdwingbaar: `rails/route-guard` (elke schermroute zet `beforeLoad: guard('…')` uit
  `#web/lib/session.ts`), `rails/router` (alleen bestandsroutes, `defaultErrorComponent` verplicht) en `rails/web-globaal`
  (geen `matchMedia`, `userAgent`, `isMobile` of store-library); de strikte ratchet-check `pgtap-vorm` toetst de vorm van
  pgTAP-tests uit R-TEST-05 (spec `proza-checks`).
- Relatieve tijd (spec `relatieve-tijd`): `format.relative(iso, now)` in `src/core/web/lib/format.ts` ("3 minuten geleden",
  "gisteren", "over 2 weken", via `Intl.RelativeTimeFormat`, vaste grenzen, afkappen richting nul) en het kitcomponent
  `RelativeTime` (`<time>` met de volledige datum als tooltip en voor schermlezers, statisch bij render), met voorbeeld op
  `/design-system?vak=gegevens` en gebruiksdoc `docs/ui-relative-time.md`. Geen dependency; bestaande schermen blijven
  `format.dateTime` gebruiken tot een app ze zelf ombouwt.
- Twee schillen op een gedeeld frame (spec `docs/template/specs/schillen.md`, deel A): `SidebarShell` (de bestaande schil;
  `AppShell` blijft als naam ervoor bestaan) en `TopbarShell` (navigatie in de topbalk, de rest in "Meer"), beide op
  `ShellFrame` met skip-link, één `main`, focus naar de `h1`, offline-melding en afdrukstijl. Schiltokens
  `--shell-sidebar-width`, `--shell-topbar-height`, `--shell-content-max`, `--shell-content-padding`, `--shell-nav-gap` en
  `--shell-border-width`; de contracttest `shellContract` in `src/core/web/ui/testing.tsx`; `NavLink` is ook actief bij een
  `href` met zoekparameters; voorbeelden op `/design-system` (vak "Schillen", `?schil=topbalk&items=9`).
- Na inloggen, of bij een wissel naar een andere schil, staat de focus op de `h1` van het eerste scherm.
- Avatar, Image en StatTile in de UI-kit (spec `ui-weergave-basis`): foto of initialen in drie maten, een losse afbeelding
  met vaste beeldverhouding en fout-fallback, en een KPI-tegel met trend, toelichting en link; voorbeelden op
  `/design-system?vak=gegevens`, gebruik in `docs/ui-weergave-basis.md`. `initials()` woont nu in
  `src/core/web/ui/avatar.tsx`; `topbar.tsx` her-exporteert hem. Een app hoeft niets te doen; importeer de componenten
  uit `src/web/ui/index.ts` wanneer je ze nodig hebt.
- `pnpm ratchet` meldt als "let op", nooit rood, wanneer een PR een testregel toevoegt met een AC-id van een spec die nog
  `goedgekeurd` is, of van een AC die in een gebouwde spec nog `(nog niet gebouwd)` draagt: de bouw-PR vergat dan
  waarschijnlijk `status: gebouwd` of het merkteken weg te halen (spec `gebouwd-zonder-nummer` AC-15,
  `scripts/kit/vergeten-gebouwd.mjs`).

### Gewijzigd

- Een major van Node, pnpm of TypeScript vraagt geen ADR meer, maar de majorchecklist uit `.github/pull_request_template.md`
  (R-PROV-04, ADR 0111), ook als code of configuratie meeverandert. Beleid: hoogste versie
  binnen de vertrouwde major. `AGENTS.md` en ADR 0039 (via 0111) noemen geen vaste versies meer; die staan alleen in
  `mise.toml` en `package.json`.
- Renovate groepeert niet-majors nu in drie PR's per week in plaats van één (`renovate.json`): `runtime` (dependencies),
  `dev-tools` (devDependencies, `engines`, `packageManager` en de tools in `mise.toml`) en `ci-images` (GitHub Actions,
  Dockerfile, `compose.yaml`). Zo houdt een rode devtool de runtime-updates niet meer tegen. De Node uit `mise.toml` en
  het Node-image komen samen in een vierde groep `node`, omdat ze gelijk moeten zijn. lefthook 2.2.2 wordt
  overgeslagen, omdat hij de herkomst van 2.2.1 mist (`trustPolicy`); `test/scripts/renovate-config.test.ts` bewaakt
  dit.
- Node 26.13.0 (LTS) in `mise.toml`, de Dockerfile en `compose.yaml`. Het image van 26.13.1 was nog geen 7 dagen oud.
- pnpm 12 (12.21.0) in plaats van 11.28.2: `packageManager` in `package.json`, de Dockerfile en `pnpm-lock.yaml`, die
  nu ook een document met de eigen pnpm-versie bevat (`packageManagerDependencies`). `mise.toml` leest de versie nog
  steeds uit `packageManager`. `scripts/kit/worktree-install.mjs` zet ook `XDG_RUNTIME_DIR` onder de eigen tijdelijke
  map, omdat pnpm 12 zijn store-vergrendeling anders hard in `/tmp` legt en de Claude Code-sandbox daar niet mag
  schrijven (pnpm#16390).
- `main` bijhalen in een PR-branch gaat met `git merge --no-commit origin/main` en dan `git commit -F <bestand>`: een kale merge
  maakt de commit binnen de sandbox, waar ondertekenen in de cloud faalt. Wijzigt `main` iets onder `.claude/skills`,
  `.claude/agents`, `.claude/hooks` of de settings, dan merget de agent niet maar meldt hij het (skill `opleveren` stap 1,
  `docs/operations/recepten.md`, leerpunt #789).
- Bij weinig geheugen (`scripts/kit/geheugen.mjs`) draait Vitest met hooguit twee workers in plaats van vier
  (`vitestWorkers`, `vitest.config.ts`), zoals Playwright daar al met één worker draait. Dat halveert de geheugendruk
  waardoor web-tests in `gate:fast` op hun limiet van 5 s afliepen (leerpunt #866; het effect is niet apart gemeten). Met
  genoeg geheugen verandert niets.
- Node 26.13.1 (LTS) in `mise.toml`, de Dockerfile en `compose.yaml`. Dit vervangt Renovate-PR #1041, waarin het
  Node-image niet meekwam omdat het toen nog geen 7 dagen oud was.
- Renovate werkt nu ook de pnpm-versie in de `Dockerfile` bij (`npm install --global pnpm@x`), via een custom manager in
  `renovate.json`. Een niet-major komt in de groep `dev-tools`, samen met `packageManager` in `package.json`; een major
  van pnpm komt in een eigen groep `pnpm`. Eerder zag Renovate die regel niet en werd elke pnpm-update rood op
  `test/scripts/dockerfile.test.ts` (PR #1043). `test/scripts/renovate-config.test.ts` bewaakt dit.
- De securitysuite toetst dat de zoekterm de fixture vindt (spec `suite-volgt-contract`, AC-18,
  `test/security/controles.ts`). Een lijst met `q` en een `sample.create` zonder niet-lege tekstwaarde is nu een probleem in
  plaats van een stil overgeslagen zoekvariant. A moet met de zoekterm de eigen rij uit `sample.create` terugvinden.
- De comment van de leerpunt-check noemt bij een onbekende keuzewaarde (Soort, Voorstel voor de plek) de toegestane opties
  en waar toelichting hoort (leerpunt #759, spec `leerlus-bewijs`, `commentOnvolledig` in `scripts/kit/leerpunt.mjs`); de
  toets zelf blijft even streng.
- Rolhek, vervolg op de review van de cloud-netwerkvorm (spec `cloud-netwerkvorm`, AC-14 t/m AC-17): de main-regel voor
  `gh api` decodeert elke procent-escape en weigert ook `…/branches/main/rename`; de MCP-bestandsschrijftools
  (`push_files`, `create_or_update_file`, `delete_file`) vallen onder de lefthook-regel onder elke servernaam; `git push`
  naar `main` geeft één melding; een corpustoets (`test/rails/docs-codeblok-rolhek.test.ts`) toetst de codeblokken in
  `docs/**` en `.claude/skills/**` tegen het rolhek, met `<!-- terminal: eigenaar -->` boven een blok voor de eigenaar.
- `.github/pull_request_template.md` opent met `## In gewone taal`: drie tot zes zinnen zonder jargon over wat er gedaan
  is, waarom en wat het oplevert (spec `gebouwd-zonder-nummer`, AC-14). De skill `opleveren` vraagt die inleiding ook in
  de oplevermelding.
- Skill `opleveren`, opruimstap 6: in een cloudsessie (`CLAUDE_CODE_REMOTE=true`) geen `gh api -X DELETE` op de remote
  branch meer, want de GitHub-proxy weigert die met 403. De repo-instelling `delete_branch_on_merge` ruimt de branch op;
  `git ls-remote --heads origin <branch>` controleert en een achtergebleven branch staat in de eindmelding. Een app die in de
  cloud werkt, zet die instelling dus aan (spec cloud-netwerkvorm OV-13, `docs/operations/recepten.md`, `docs/ENVIRONMENT.md`).
- Uitnodigen via de mail-outbox (spec `mail-outbox`, deel B; ADR 0050 punt 4): `POST /api/accounts/invite` en
  `POST /api/accounts/:id/reinvite` zetten in de transactie van de admin alleen een rij in `app.mail_outbox`
  (`app.enqueue_mail`); de nieuwe core-taak `core.mail` (nummer 3, elke 5 s) maakt pas bij verzenden de link en verstuurt met
  `sendCoreMail` (`src/core/api/auth/core-mail.ts`), at-least-once met lease, 5 pogingen met backoff en een definitieve
  foutcode. Een SMTP-fout lekt niet meer in de log van Better Auth (`src/core/api/auth/mail-outcome.ts`). `inviteUser` en
  `reinviteUser` versturen zelf geen mail meer; `reinviteUser` wist de oude links vóór de commit. Runbook:
  `docs/operations/mail-outbox.md`.
- `.env.example` heeft nu `JOBS_DATABASE_URL` (rol `app_jobs`, spec `achtergrondtaken`), en
  `node scripts/kit/nieuwe-app.mjs poorten --env` en `scripts/doctor.sh` nemen de PG-poort ook in die URL mee. Een nieuwe
  lokale checkout start daardoor zonder handwerk.
- De reviewer leest PR- en CI-gegevens met `gh api` (GET) op een vaste lijst endpoints van de eigen repository, het endpoint
  tussen aanhalingstekens, met alleen `--paginate` en `--jq <filter>`, ook in de cloud (spec rolhek-lezen/AC-21,
  `rails/hooks/lib/rolhek.mjs`, `docs/operations/recepten.md`).
- De hint van het rolhek bij een verwijderpush noemt het endpoint tussen aanhalingstekens:
  `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<branch>"` (spec cloud-netwerkvorm/AC-3).
- De reviewer-SubagentStop (`rails/hooks/lib/werkstraat.mjs`) eist bij een diff in `db/`, `test/security/` of `e2e/` per
  check een regel `Runnerbewijs: <check> groen op <sha van HEAD>`, of "goedgekeurd onder voorbehoud van runnerchecks" met
  de checks in een codeblok (spec ci-bewijs, leerpunt #683).
- `pnpm pr:log <nr>` zet foutmarkeringen van falende tests (vitest, Playwright, TAP) vooraan in het uittreksel, hooguit
  20 (spec ci-bewijs, leerpunt #961).
- De CI-job `secrets` scant buiten een PR alleen de geschiedenis van HEAD, niet meer alle gefetchte refs: een achtergebleven
  branch maakt `main` niet meer rood (spec ci-bewijs/AC-4, leerpunt #758).
- `pnpm pr:verify` verwijst bij rode CI naar `pnpm pr:log <nr>` (spec ci-bewijs/AC-7).
- Accountlijst toont de status van de uitnodigingsmail (spec mail-outbox, deel C): `accountItem` (`src/shared/contracts/accounts.ts`)
  krijgt `uitnodiging` (`wachtrij`, `verstuurd`, `mislukt` of `null`), de statuskolom toont "Uitgenodigd · mail in de wachtrij"
  of "Uitgenodigd · mail mislukt", en de melding na (opnieuw) uitnodigen is "Uitnodiging voor {email} staat klaar om te versturen."
  (`copy.inviteDialog.sent`).
- `pnpm check:snapshot`: de tweede bouw op volgorde van binnenkomst (`scripts/runner.sh gen-volgorde`) start alleen nog
  `gen-snapshot`, niet ook `gen-schema`; de check vergelijkt daarna alleen de SQL-dump. De eerste bouw controleert
  `db/schema.snapshot.sql` en `src/api/db/schema.ts` zoals voorheen (leerpunt #812).
- `gate:fast` zet bij een rode gate de regel `✗ gate:fast rood: …` en het blok `Falende tests:` ook bovenaan de uitvoer,
  vóór de volledige uitvoer van de rode gates; het slot blijft gelijk (leerpunt #1000, `scripts/kit/gate-fast.mjs`). Een
  pre-push waarvan de uitvoer wordt afgekapt, zoals in een cloudsessie, toont zo toch welke gates en tests rood zijn.
- Spec-koppen (besluit B2, spec `spec-koppen`): een nieuwe of gewijzigde spec (nieuw of gewijzigd AC-item, of een andere
  set `## `-koppen) heeft elke kop van haar sjabloon met inhoud; een kop die niet van toepassing is, blijft staan met
  "n.v.t. — reden". `pnpm ratchet` is anders strikt rood (`docs:<spec>:kop-ontbreekt:<kop>`, `docs:<spec>:kop-leeg:<kop>`).
  `docs/specs/_template.md`, `docs/specs/_mini.md`, het `new:resource`-skelet en de skill `spec` zeggen nu hetzelfde.
- Toets-pad (spec `ac-toets`, AC-7 en AC-8): een AC die in de PR gebouwd of gewijzigd wordt, heeft een bestaand
  `Toets:`-pad zonder `(nieuw)` dat het id noemt; anders strikt rood (`docs:ac-toets:<spec>:<AC-n>:nieuw|bestaat-niet|noemt-niet:<pad>`).
- R-WERK-07: "spec <x>" verwijst naar `namespace: <x>`; R-WERK-18 noemt `docs/specs/_mini.md`; de architect onderscheidt bij
  de ADR-status `vervallen` tussen app en template.
- De wachtwoordvelden bij uitnodiging en reset (`src/web/features/invitation/invitation-page.tsx`) en bij wachtwoord wijzigen
  (`src/web/features/account/password-section.tsx`) gebruiken `PasswordInput` met de knop "Wachtwoord tonen", net als
  inloggen. Nieuwe test `src/web/lib/nav-guard.test.tsx`: per rol leidt elk zichtbaar menu-item uit `navItems` naar een
  bestaande route die de guards doorlaten. `docs/ui-kit-basics.md` zegt wanneer `busy` en wanneer `disabled`; verouderde
  zinnen in de ui-docs over DataTable, Gallery, Wizard en bestanden zijn rechtgezet (review 2026-12-01, WP15).
- `runServer` geeft de bestandsservice uit `files` mee aan `createServices(auth, { files })`; `buildApp({ files })` vervangt
  `services.files` niet meer en geeft alleen grenzen en de dev-route (`src/core/api/server/compose.ts`, `src/api/services.ts`,
  `src/api/app.ts`, spec `create-server`, AC-12, AC-13).
- De route-kit weigert drie routevalkuilen vroeg (spec `route-valkuilen`): `createApp` gooit bij het opstarten op een
  dubbele route (zelfde methode en genormaliseerd pad) of een route waarvan het eerste segment `health`, `ready`, `auth`,
  `dev`, een parameter of `*` is (`src/core/api/http/create-app.ts`); `defineContract` gooit bij het laden op een GET- of
  DELETE-veld dat niet als querystring kan (`src/core/shared/contract.ts`); een GET-handler krijgt geen `ctx.audit` meer,
  in het type en bij het uitvoeren (`HandlerContext` in `src/core/api/route/context.ts`).
- Elke weigering van het rolhek voor een kale glob of een kitscriptnaam als pad (vitest, eslint, prettier of tsc) noemt nu
  de route; de regels zelf blijven gelijk. De reviewer mag `node <werkmaproot>/scripts/kit/feiten.mjs …` naast de relatieve
  vorm. De tester-stop blokkeert alleen nog op tsc- en eslint-fouten in bestanden onder `testpaden`; fouten daarbuiten meldt
  hij niet-blokkerend als "buiten je rol" (spec `rolhek-weigerroute`, `rails/hooks/lib/rolhek.mjs`,
  `rails/hooks/lib/werkstraat.mjs`).
- De reviewfixlus is begrensd (ADR 0105): elke reviewbevinding is `blokkerend` of `klein`; kleine bevindingen gaan als
  lijst in de PR en niet in de lus; na een fix toetst de reviewer alleen de fixdiff; daarna krijgt een verse developer de
  open bevindingen, en wat dan nog openstaat, beslist de eigenaar in één vraag. Zie `CLAUDE.md` ("Stoppen en vragen"),
  `docs/framework.md` (R-WERK-11, R-WERK-20), `.claude/agents/reviewer.md`, `.claude/agents/developer.md`,
  `.claude/skills/opleveren/SKILL.md` en `docs/operations/review-checklists.md`.
- Procesbewijs is geen acceptatiecriterium (ADR 0100): een CI- of CodeQL-uitslag, docs in de bouw-PR, een volgorde van
  bouwstappen of uitvoer in een thread hoort in het Testplan of de PR-beschrijving. Acht AC's van gebouwde specs zijn
  daardoor vervallen; de zes die in `.kit/baseline.json` stonden, zijn eruit (leerpunt #828).
- Het spec-sjabloon vraagt per acceptatiecriterium het testbestand (#834, leerpunt #793): elk criterium eindigt met `Toets:`
  en het bestand dat `<namespace>/AC-n` noemt, met `(nieuw)` zolang het niet bestaat (`docs/specs/_template.md`,
  `docs/specs/_mini.md`, `scripts/kit/templates/spec.md.tmpl`, skill `spec` stap 2 en 6). Bewijs dat alleen een CI-uitslag
  is, gaat naar het Testplan. Bestaande specs hoeven niet mee. Deze regel stond eerst ten onrechte in de uitgebrachte
  sectie 0.2.0.
- Eén installatiepad voor pnpm (spec `pnpm-sandbox-installatie`): `scripts/kit/pnpm-installeer.mjs` is de enige plek die
  `pnpm install` start; `worktree-install.mjs` (modus `werkmap`), `cloud-setup.sh` en `bootstrap.sh` (modus `setup`) roepen
  hem aan. De module zet `XDG_RUNTIME_DIR` zelf (ADR 0110) en meldt een mislukte installatie als netwerkfout alleen bij een
  netwerkcode in de uitvoer; een vergrendelfout heet niet meer "waarschijnlijk geen netwerk". `inKooi` heeft een optie
  `streng` (CLI `--streng`): `/tmp`, `/run`, de thuismap en `XDG_RUNTIME_DIR` zijn dan alleen-lezen en `TMPDIR` is
  `<werkmap>/tmp`. Een nieuwe pnpm die buiten de werkmap schrijft, maakt zo `gate:fast` rood.
- Lichte route volgt ADR 0090: buiten risicowerk geen aparte tester, ook niet bij een lichte fix met gedragswijziging; de
  developer schrijft dan eerst zelf de falende test (R-WERK-03, ADR 0058 en 0090 punt 3, `AGENTS.md`, `tester.md`,
  `developer.md`). R-TEST-02 volgt het rolhek: asserties van een foute test past de tester aan na akkoord van de eigenaar;
  verwijderen, skippen of gevallen weghalen doet de hoofdsessie. R-WERK-11, de skill `opleveren` en `reviewer.md` noemen
  het reviewpakket (`node scripts/kit/reviewpakket.mjs [--sinds <sha>]`); een goedkeuring onder voorbehoud van runnerchecks
  betekent dat de eigenaar merget, en na het bijhalen van `main` of een roadmapvinkje volgt een fixdiff-review
  (`docs/operations/agent-doorloop.md`). R-TEST-04 noemt de tester als eigenaar van de securitysuite-declaratie en samples.
- Alleen de agent `reviewer` telt als onafhankelijke review; een ad-hoc subagent is onderzoek, geen review (R-ROL-05,
  `CLAUDE.md`). `CLAUDE.md` en de receptkaart (`docs/operations/recepten.md`, rij "Nieuwe branch") noemen de enige
  uitzondering op één commando per aanroep (`git fetch origin main && git switch --no-track -c <naam> origin/main`), de
  exacte globregel van het rolhek en dat alleen hoofdsessie en developer een eigen `node`-script in `$TMPDIR` draaien.
  `reviewer.md` zegt dat `feiten.mjs` alleen met het relatieve pad mag; `docs/ENVIRONMENT.md` dat een hook
  `.claude/gates.json` uit het anker leest, niet van de branch.
- Developer, tester en docs hebben `disallowedTools: Agent, mcp__*`: alleen de hoofdsessie start subagents. De reviewer
  rapporteert na hooguit 25 toolcalls en de architect schrijft het spec- of ADR-bestand na hooguit 15, beide eerst als
  skelet. `test/hooks/agent-budget.test.ts` toetst dit (overnameplan golf 1c, spec `agents-leveren`).
- `.claude/agents/developer.md` heeft een skillrouter (`## Welke skill je laadt`): per bouwstap de skill die de developer
  laadt (migratie, nieuw-route, nieuw-scherm, nieuw-component, nieuwe-koppeling, ontwerp-overnemen). Punt 5 is geen kopie
  van AGENTS.md meer. `test/hooks/developer-skillrouter.test.ts` wordt rood als een nieuwe skill geen rij krijgt
  (overnameplan golf 1b, spec `agents-leveren`).
- `gebouwd` volgt uit de AC-dekking op `main`: een AC is gebouwd als een testbestand zijn volledige id noemt, een
  `goedgekeurde` spec is gebouwd als elk levend eigen AC dat is, anders `deels <n>/<m>` (`node scripts/kit/feiten.mjs specs`;
  spec `gebouwd-zonder-nummer`, ADR 0104, `rails/hooks/lib/ac-dekking.mjs`). Niemand schrijft nog `status: gebouwd` of het
  merkteken `(nog niet gebouwd)`: het rolhek weigert een nieuwe gebouwd-regel elke rol, en `pnpm ratchet` weigert een nieuwe
  gebouwd-regel, een nieuw merkteken en een gebouwd AC dat zijn test verliest. Een bestaande `status: gebouwd` (ook
  `gebouwd # #<n>`) en een bestaand merkteken blijven geldig: ze lezen als `goedgekeurd` en maken na de update niets rood;
  omzetten naar `goedgekeurd` mag. De "let op"-melding van `scripts/kit/vergeten-gebouwd.mjs` (vervallen) is weg.
- Een leerpunt met trede Skill, Padregel of `AGENTS.md` sluit met een gedragsbaseline (ADR 0107, spec `gedragsbaseline`):
  `bewijs baseline: zonder <a>/3, met 3/3 (<model>)` met een blok `### Scenario #<nr>`, of `bewijs geen baseline: <reden>`.
  De job `leerpunt-bewijs` (`scripts/kit/leerpunt.mjs`) toetst de vorm en weigert bij die treden een testpad of
  `geen test:`. Recept: `docs/operations/gedragsbaseline.md`.
- Een cloudsessie kan committen, pushen, een PR openen en CI-bewijs lezen (spec `cloud-pr-route`): `git commit *`,
  `git push origin HEAD`, `gh api *` en `pnpm pr:verify *` draaien buiten de Bash-sandbox (`.claude/settings.json`,
  ADR 0061 herzien); in de cloud opent de hoofdsessie een PR met `mcp__github__create_pull_request` (ADR 0078 herzien).
  De route en de foutmeldingen staan in `docs/ENVIRONMENT.md`, "Cloud: commit, push, PR en bewijs".
- `scripts/cloud-setup.sh` zet Node en pnpm via drie routes op `PATH` (spec `cloud-zelfinstallatie`): koppelingen in
  `~/.local/bin` naar `mise which`, een regel in `CLAUDE_ENV_FILE` en dezelfde regel in `~/.bashrc`. Een route die niet te
  schrijven is, geeft een `!`-regel; het script stopt daardoor niet meer op een alleen-lezen `~/.bashrc`, en gaat door als
  `apt-get` voor `bubblewrap` en `socat` faalt. Hooks en git-hooks draaien in de cloud daardoor op de gepinde Node in
  plaats van Node 22. `docs/ENVIRONMENT.md` beschrijft de opzet, de routes en de meldingen.
- De resetlink van een admin ("Link sturen") loopt via de mail-outbox (spec mail-outbox, deel D): de route wist de oude
  reset-tokens en zet een `core.password_reset`-rij in de outbox; de worker (`sendCoreMail`) maakt de link en verstuurt de
  mail, alleen bij een actief account. De melding luidt nu "Resetlink voor {e-mail} staat klaar om te versturen."
- Let op in een app: `AppServices.invitations.sendResetLink` heeft geen `lifecycle`-parameter meer (was `(userId, lifecycle?)`, nu
  `(userId)`); een eigen stub of aanroep met `afterCommit` moet mee.
- `pnpm new:resource` (spec `resource-generator`):
  - Het gegenereerde contract valideert `:id` met `z.uuid().pipe(<Naam>Id)`. Een ongeldige id geeft nu `VALIDATION` in plaats van een 500 uit Postgres.
  - Het menu-item en de teksten landen altijd in `navItems` en `copy`, ook als `nav.ts` of `ui.ts` daarna nog een lijst heeft.
  - De lijstpagina gebruikt `DataTable` met `loadMore` binnen `AsyncView` met `refresh`, zodat een mislukte "Meer laden" de geladen rijen laat staan.
  - De spec en de route verwijzen voor verwijderen van de eigen rij (en wijzigen naar analogie) naar `src/api/routes/files.ts`.
- `ToastProvider` rendert de meldingen zelf, één keer voor de hele app; ze overleven een schilwissel en verschijnen nu ook op
  `/login` en `/uitnodiging` (spec `docs/template/specs/schillen.md`). `Toaster` is geen export meer van
  `src/core/web/ui/toast.tsx` en `src/web/ui/index.ts`.
- De generieke securitysuite leidt haar actorsoorten af uit `roles.names` van het rollenregister, met per beheerrol een
  soort met en zonder MFA; de MFA-eis staat met de hand in `MFA_ROLLEN` in `test/security/fixtures.ts` (spec
  `suite-volgt-contract`, ontwerp 7, leerpunt #719).
- De descriptions van `.claude/agents/architect.md` en `docs.md` staan tussen quotes: de niet-gequote `: ` weigerde strikte
  YAML. `test/hooks/agents.test.ts` toetst de frontmatter van alle agents en skills (overnameplan golf 1a).
- Architect stap 6 verwijst naar de afsluitcheck van de skill `spec` (stap 6), die nu ook de checks op padparameters,
  voor-stappen en `Toets:` per AC meebrengt; de docs-agent verwijst naar `schrijfrecht.docs` in `.claude/gates.json`.
- `.claude/agents/tester.md` stap 4 zegt wat de SubagentStop-hook draait: typecheck, lint en Vitest over gewijzigde
  unittests; niet of een test faalt, en geen integratie-, pgTAP- of e2e-tests.
- De gates die met `origin/main` vergelijken (`pnpm ratchet`, `check:roadmap`, `check:migrations`) bepalen hun basis met
  één functie, `scripts/kit/basis.mjs`: de merge-base, of op main met een schone werkmap de eerste ouder van HEAD. Zonder
  basis zijn ze lokaal en in CI rood met de hint `git fetch origin main`; de "let op"-regels zonder merge-base vervallen.
  `check-docs` leest de index met `git ls-files -z` en meldt een met `rm` verwijderd bestand leesbaar
  (`docs:index-zonder-bestand:<pad>`) in plaats van met een stacktrace (spec gate-basis).
- De beperkte planning van `gate:fast`, Vitest en Playwright (lint en tests na elkaar, minder workers) schakelt nu ook in
  bij een hoge CPU-last: een loadavg over 1 minuut van minstens het aantal cores. Bij krap geheugen én zo'n last draait
  Vitest met één worker (`scripts/kit/geheugen.mjs`, leerpunt #1000). Er vervalt geen check en geen time-out wordt
  ruimer. Het vermindert time-outs als een tweede sessie de machine belast, maar garandeert niets: de meting gebeurt één
  keer bij de start en loopt achter, dus last die later ontstaat, verandert de planning niet.
- `pnpm ratchet` en `node scripts/kit/feiten.mjs specs` melden ongetrackte specs, ADR's en testbestanden die voor de
  AC-dekking zouden tellen (`ongetracktMelding` in `scripts/kit/ac-dekking.mjs`, ratchetmelding `ongetrackt`, leerpunt
  #966). De uitkomst verandert niet; een melding wordt nooit rood.
- De padregel `.claude/rules/web.md` geldt ook voor `test/ui/**` en zegt dat een templatetest geen app-inhoud eist die een
  app mag vervangen (copy, navigatie, voorbeeldthema's) (leerpunt #983).
- De securitysuite zoekt afzonderlijk op `%` en `_` in eigenaarslijsten met `q`. Beide zoektermen moeten precies de tweede
  rij opleveren. Zie security/AC-16 in `docs/template/specs/security-suite.md`.
- `node scripts/kit/feiten.mjs gates` noemt na de gates per vereiste check of hij lokaal draait of alleen in CI, met het
  bewijs via `pnpm pr:verify <nr>` op de head-SHA; `pnpm build` en de kooi-proef draaien alleen in CI (spec
  vereiste-checks, `scripts/kit/gates.mjs`). `docs/dod.md` zegt hetzelfde.
- `pnpm ratchet` toetst `pnpm <script>` nu ook in `docs/framework.md`, `docs/dod.md`, `docs/gouden-pad.md` en
  `docs/operations/`; R-CI-01 noemt runner `ubuntu-26.04`.
- `pnpm ui:check` bewaart bij een rode e2e-test een Playwright-trace en een screenshot in `.runner-output/test-results/`
  (`playwright.config.ts`, alleen in de runner); CI uploadt ze met het bestaande artefact `runner-output-<n>`. Een instabiele
  test is daarmee na één rode run te verklaren (uitleg in `docs/operations/recepten.md`, "Waarom deze vormen").
- Twee vaste termen voor de padtabel (framework R-REPO-03): een **gate-pad** (schrijven `gate` of hoger: het rolhek meldt
  of weigert het schrijven) en een **eigenaarpad** (de eigenaar merget, `pnpm pr:merge` weigert). "Beschermd pad" is geen
  term meer in het regelboek, AGENTS.md, de skills, het gouden pad en de agentdoorloop.
- `pnpm pr:merge` weigert een PR die de statusregel van een spec raakt (`docs/specs/**`, `docs/template/specs/**`), ook in
  een app: de specstatus blijft een eigenaarbesluit (spec agent-samenvoegen/AC-12).
- `node scripts/kit/feiten.mjs pad <pad>` zegt ook wie merget: `merge eigenaar` of `merge hoofdsessie`
  (agent-samenvoegen/AC-13).

### Opgelost

- De hint na het bewerken van een migratie (PostToolUse, `rails/hooks/lib/werkstraat.mjs`) noemt naast `pnpm db:generate`
  ook de route zonder docker: `pnpm db:generate --van-pr <nr>` (`docs/operations/agent-doorloop.md`, "Migratie in de cloud";
  leerpunten #1079 en #1047).
- Leerpuntenbundel voor de werkstraat. De pre-push start `gate:fast` via `mise exec --` (`lefthook.yml`), zodat een
  Node- of pnpm-pinbump ook in een cloudsessie door de pre-push komt (#1087). De suite `db` van `scripts/runner.sh` draait
  alle diensten door en faalt aan het eind met een overzicht, zodat één CI-ronde alle pgTAP- en integratiefouten toont
  (#1080). `check:snapshot` drukt in CI bij een verschil de gegenereerde bestanden tussen sha256-markers af, en
  `pnpm db:generate --van-pr <nr>` zet ze terug zonder docker (`scripts/kit/snapshot-van-ci.mjs`, #1079, #1047).
  `feiten.mjs specs` noemt bij een open spec het roadmap-id, zodat het akkoord voor `docs/roadmap.md` vooraf wordt gevraagd
  (#1076). `pnpm template:status` zet notities met "eerst in een eigen PR" apart onder "Vóór de merge (eigen PR)" (#808).
  De spec-skill, tester en reviewer toetsen AC's die samen gelden onderling (#1081); `opleveren` meldt een leerpunt alleen
  met zijn nummer en eindigt met de sessieregel (#560).
- `check:migrations` en de tweede bouw van `check:snapshot` behandelen een herhaalde CI-run van een oudere push op main nu
  als main (leerpunt #809, spec `template-update` AC-8 verruimd): `vergelijkingspunt` in `scripts/kit/check-migrations.mjs`
  kijkt of HEAD al in de base zit (ook een branch zonder eigen commits die achterloopt), niet of HEAD gelijk is aan de
  base. Een oudere toegevoegde migratie wordt bij een rerun dus niet meer overgeslagen; voor branches met eigen commits
  verandert niets (`test/rails/migratie-volgorde-main-rerun.test.ts`).
- Weigert het rolhek `pnpm pr:merge`, `pr:resolve` of `pr:log` alleen omdat het anker achterloopt op origin/main (main kreeg
  na de sessiestart een merge die scripts of rails wijzigt), dan zegt de weigering dat en noemt ze de uitweg: een nieuwe
  sessie, `/clear` of `/compact`. De toets zelf is ongewijzigd (leerpunt #888, `docs/ENVIRONMENT.md`).
- `leerpunt-bewijs` aanvaardt een typetest niet meer als rood bewijs als `tsc` op de basis niet startte, geen
  `error TS`-diagnose gaf of alleen een configuratiefout (TS5058, TS5083, TS18003); dat telt nu als laadfout (leerpunt #814).
  De laadfoutmelding zegt erbij dat een bewijstest alleen importeert wat al op de basis staat en dat een nieuwe helper in het
  testbestand zelf hoort (leerpunt #892). `scripts/kit/leerpunt.mjs`, spec `leerlus-bewijs` (randgevallen).
- `leerpunt-bewijs` is rood bij een regel in `## Leerpunt` voor een issue dat de PR niet sluit (geen sluitwoord of
  koppeling), met de uitweg `Closes #<nr>`. Zonder die fout bleef de job groen zonder proef en sloot het issue niet bij de
  merge (leerpunt #717, `scripts/kit/leerpunt.mjs`, randgeval in spec `leerlus-bewijs`).
- `pnpm meting *` staat in `sandbox.excludedCommands` van `.claude/settings.json`, zodat `pnpm meting --trend` in een
  cloudsessie de PR-lijst en de CI-runs via `gh` kan ophalen in plaats van altijd "trend onbekend" te melden. Zoals bij elke
  netwerkvorm weigert het rolhek `pnpm meting` in een pipe of keten (leerpunt #899, `docs/ENVIRONMENT.md`).
- Het rolhek telt een migratie als gecommit als hij op de tip van origin/main of het anker staat, los van HEAD. Met
  `git checkout --orphan` of `git reset --soft` kon een developer een gecommitte migratie anders toch wijzigen. Zijn
  origin/main en het anker allebei onleesbaar, dan telt elke bestaande migratie als gecommit (leerpunt #927,
  `rails/hooks/lib/rolhek-context.mjs`).
- `check:snapshot` geeft bij een mislukte bouw op volgorde van binnenkomst niet meer het advies van een nieuwe migratie
  achteraan, want dbmate bereikt die niet. Het noemt de eerste fout in de runneruitvoer als vertrekpunt: een eigen migratie die
  nog niet op `main` staat krijgt een nieuwer tijdstempel, een update uit een templaterelease blijft ongemerged tot een
  release het herstelt. Bij twee complete, verschillende schema's blijft het advies van een nieuwe
  migratie. `scripts/check-snapshot.sh`, fouttabel in `docs/nieuwe-app.md` (leerpunt #810).
- Het rolhek behandelt een testbestand pas als bestaande test als het op de tip van origin/main of het anker staat, los
  van HEAD. Een developer mag zijn eigen nieuwe testbestand dus bewerken en verwijderen, ook als het al op de branch is
  gecommit. Zijn origin/main en het anker allebei onleesbaar, dan telt elk testbestand als bestaand. Dat geldt ook voor
  nieuwe fixtures en setup: alleen wat op main staat, is vergrendeld (leerpunt #887, `rails/hooks/lib/rolhek-context.mjs`).
- De hooks lezen origin/main met de volle naam `refs/remotes/origin/main`: de vertrouwde basis zonder anker, de melding
  bij een verouderd anker, de gewijzigde bestanden van de Stop-hook en de achterstandsmelding. Een lokale branch met de
  naam `origin/main` kan de vertrouwde ref zo niet meer schaduwen (leerpunt #932, `rails/hooks/lib/authority-context.mjs`).
- De racetests van AC-10a uit spec `rollenregister` (`test/auth/roles-races.int.test.ts`) waren afhankelijk van timing.
  `app.assign_role` en `app.set_account_blocked` controleren de actor vóór de lock van de laatste-beheerder-regel. Committe
  de ene kant voordat de andere aan die controle toekwam, dan kreeg de verliezer `FORBIDDEN` in plaats van `LAST_ADMIN`.
  De tests houden die lock nu vast tot beide aanroepen erop wachten, zodat de regel zelf beslist. De asserts zijn
  ongewijzigd en de databasecode ook.
- Een bewijstest met `expectAbsent` of `expectNegativeTable` telt in `leerpunt-bewijs` als rood in plaats van als laadfout
  (leerpunt #875): een gevonden match of een rijfout is nu een `AssertionError` (`test/support/absence.ts`,
  `test/support/negative-table.ts`); een fout in de opzet (patroon te smal of te breed, geen voorbeelden, lege tabel,
  onware basis) blijft een gewone `Error`.
- De menuknop "Acties voor {naam}" in de accountlijst is tijdens het verversen van de lijst of een lopende actie bezet
  (`Button busy`, aria-disabled) in plaats van `disabled`, en houdt zo de focus. Een uitgeschakelde knop verloor in de browser
  de focus; viel een refetch (zoekterm na de debounce) samen met het sluiten van een dialoog, dan kwam de focus op body in
  plaats van op de menuknop (spec `accountbeheer-uitbreiding`, focusvolgorde; `src/web/features/accounts/row-actions.tsx`).
- Binnen een schil renderen RouteError, NotFound en CenteredCard een div in plaats van een tweede `<main>`
  (`useInsideFrame()`, spec web-kit-correctheid, `docs/ui-kit-correctheid.md`).
- ConfirmDialog toont een fout zelf via de prop `error` (met foutreferentie, optioneel `errorMessage`) en laat hem na
  sluiten weg. Bestanden verwijderen en sessies beëindigen toonden een oude fout of een fout achter de modal.
- AsyncView laat bij een mislukte volgende pagina van een oneindige lijst de geladen rijen staan, met "Opnieuw proberen"
  voor alleen die pagina.
- De standaardteksten "Geen resultaten.", "Sluiten" en "Filters wissen" van DataTable, Gallery, Dialog en ListToolbar
  komen uit `uiTexts`.
- `pnpm app:init` schrijft onder `## Rollen` in `docs/app.md` nu het register `src/shared/roles.ts` naast de rechten in
  `src/shared/permissions.ts` (R-ARCH-03), en de commit-hint volgt het draaiboek: `git add -A`, daarna `git commit -m`
  (bevinding app-init-kleine-afwijkingen).
- `readEnv` (`src/core/api/env.ts`) behandelt een lege app-variabele (`KEY=` in een .env-bestand) als niet gezet, net als
  het coreschema. Een optionele variabele is dan `undefined` in plaats van een fout op `min(1)`; een verplichte faalt als
  ontbrekend, en `z.coerce.number()` maakt van een lege waarde niet stil `0` (bevinding readenv-empty-string-inconsistent).
- Stoppen duurt hooguit één keer `SHUTDOWN_TIMEOUT_MS` in plaats van twee: drain, runner van achtergrondtaken en het sluiten
  van de pools delen één deadline, en de runner stopt tegelijk met de drain in plaats van erna (spec `achtergrondtaken`, deel C
  "Stoppen"; `src/core/api/http/serve.ts`, `src/core/api/server/compose.ts`). `ServeOptions` krijgt het optionele veld
  `onStopping`.
- `pnpm pr:resolve` stopt in een cloudsessie meteen met de echte oorzaak (GitHub GraphQL is daar geblokkeerd; de eigenaar
  sluit het gesprek), in plaats van de algemene reden "niet te lezen" (`scripts/kit/pr-resolve.mjs`). `pnpm pr:merge` meldt
  een lopende CI op `main` als "loopt nog" en niet als rode `main` (`scripts/kit/pr-merge.mjs`). De skill `opleveren`, de
  receptkaart en de doorloop beschrijven de cloudroute: botgesprekken, leerpunten zoeken en bekijken via `gh api`, en de
  branch in de cloud (start en opruimen).
- `node scripts/kit/bijhalen.mjs main | volg <ref> | terug` haalt `main` in een PR-branch of zet de branch vooruit,
  ook als die stap paden wijzigt die de sandbox niet kan schrijven (`.claude/skills`, `.claude/agents` en meer). Het script
  schrijft alleen de schrijfbare bestanden, zet de merge in de index en noemt de beschermde paden, die de agent met Edit
  bijwerkt vóór `git commit -F`; bij een fout zet het alles terug. De skill `opleveren` stap 1, de receptenkaart en
  `docs/operations/agent-doorloop.md` gebruiken het in plaats van "meld de eigenaar" (leerpunt #789, spec
  `docs/template/specs/bijhalen.md`).
- `runServer` probeert de databasepools en de auth-pool te sluiten als de controle voor `app_jobs` of het openen van de
  luisterpoort mislukt. Fouten bij het sluiten worden apart gelogd. De oorspronkelijke opstartmelding blijft zichtbaar
  (`src/core/api/server/compose.ts`, spec `create-server`, OV-2).
- `scripts/cloud-setup.sh` zet vóór `pnpm install` een eigen `XDG_RUNTIME_DIR` (`mktemp -d`). Met pnpm 12 faalde het
  script binnen de sandbox van een cloudsessie met `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK`, omdat pnpm zijn
  store-vergrendeling anders in `/tmp` legt (ADR 0110).
- In een cloudsessie herstelt `node scripts/kit/worktree-install.mjs` nu ook een achterlopende `node_modules` in de
  hoofdcheckout, met `--config.confirm-modules-purge=false`; lokaal blijft de hoofdcheckout bij de eigenaar (leerpunt #944,
  ADR 0085 herzien). `pnpm pr:verify <nr> --zonder-werkmap` toetst in de cloud CI op de PR-head zonder lokale werkmap, voor
  als die niet mee kan na "Update branch". De receptenkaart noemt hoe de vaste cloudbranch na een merge bijwerkt (deels
  leerpunt #789). Spec: `docs/template/specs/cloud-werkmap-herstel.md`.
- `cross-spawn` (via ESLint) van 7.0.6 naar 7.1.2 voor GHSA-ghv9-86vm-4v8m (kritiek, opgelost vanaf 7.1.0). Omdat 7.1.2
  jonger is dan 7 dagen, staat de exacte versie met reden in `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` (R-SEC-06);
  die uitzondering gaat weg zodra de versie ouder is dan 7 dagen.
- `node scripts/kit/feiten.mjs hoofdstuk <n>` en `feiten.mjs pad <pad>` werken ook als de toolchain-voorcontrole faalt
  (bijvoorbeeld na een nieuwe pnpm-pin die lokaal nog niet geïnstalleerd is). Ze laden geen dependencies; alleen de
  andere secties stoppen nog met `✗ toolchain ontbreekt`. Een agent kan zo het regelboek en de padtabel lezen terwijl de
  eigenaar de toolchain herstelt (test in `test/scripts/feiten-zonder-toolchain.test.ts`).
- `gate:fast` sluit bij een rode `test:unit` af met een blok `Falende tests:` dat alleen de namen van de falende tests noemt,
  zodat ze ook zichtbaar blijven als een tool de lange uitvoer in het midden afkapt (leerpunt #957). De formatterhook meldt
  nu een mislukte Prettier in plaats van niets, en de tester-SubagentStop noemt bij een ontbrekend of onleesbaar
  vitest-rapport ook de oorzaak uit de procesuitvoer (leerpunt #817). Gevolg: zonder toolchain (geen `node_modules`)
  geeft nu ook een bewerking van Markdown, JSON of YAML de melding `Prettier in …: … kon niet starten`, niet alleen van
  lintbare bestanden.
- De hook-lader ruimt zijn cache op: na `werkstraat session-start` wist `.claude/hooks/laden.mjs` elke uitgepakte versie
  in `.claude/hooks/.cache/` die niet bij het anker hoort en langer dan een dag niet gebruikt is, plus achtergebleven
  tijdelijke mappen. Elk hergebruik zet de mtime van de versie op nu. Voorheen groeide de cache met elke wijziging van
  `rails/hooks` op main (in de template 41 versies, 12 MB in vijf weken). Opruimen gebeurt pas na de hook en elke fout
  wordt ingeslikt, dus uitvoer en exitcode van een hook veranderen niet; het anker en symlinks blijven staan (tests in
  `test/hooks/hooks-van-main.test.ts`).
- Alle API-antwoorden en foutantwoorden van de productie-SPA krijgen `Cache-Control: no-store`. Browsers en
  tussenliggende caches bewaren daardoor geen sessiegegevens, verouderde probe-antwoorden of tijdelijke 404's van assets.
  Succesvolle SPA-bestanden behouden het cachebeleid uit ADR 0049 (`src/core/api/http/create-app.ts:263` en
  `src/core/api/http/web.ts:58`).
- De kooi (`scripts/kit/kooi.mjs`) koppelt `~/.local/share/mise-terugval` alleen-lezen terug, net als
  `~/.local/share/mise`. In een cloudsessie wijst `mise link` daarheen (`scripts/cloud-setup.sh`); zonder deze bind faalden
  de kooitests van `test/scripts/pnpm-installeer.test.ts` in de pre-push, zodat een agent daar niet kon pushen.
- `pnpm lint` en `pnpm lint:prune` geven ESLint een heap van 4096 MB (`package.json`, test `test/rails/lint-heap.test.ts`).
  ESLint piekte op 2379 MB tegen de standaardlimiet van 2144 MB en brak in een cloudsessie af met "JavaScript heap out of
  memory"; daardoor faalden ook `pnpm gate:fast` en de pre-push-hook.
- De poortentest van `nieuwe-app` faalt niet meer als de eigen lokale stack draait (leerpunt #856): de testvariabele
  `NIEUWE_APP_BEZETTE_POORTEN` vervangt in `scripts/kit/nieuwe-app.mjs` de echte bind, en de CLI-test "zonder bezette
  poorten" gebruikt die (`test/scripts/nieuwe-app-poorten.test.ts`).
- `scripts/kit/pnpm-installeer.mjs` laat pnpm in een terminal weer stdin, stdout en stderr erven (voortgangsbalk en kleur),
  en geeft SIGINT, SIGTERM en SIGHUP door aan pnpm: de module ruimt daarna de setup-basismap op en stopt met
  `✗ pnpm install gestopt door <SIGNAAL>` en exit 128 plus het signaalnummer (spec `pnpm-sandbox-installatie`, AC-8 en AC-9).
- De overige poorttests hangen niet meer af van wat er op de host draait (vervolg op leerpunt #856): `scripts/dev.mjs`
  gebruikt in zijn poortcontrole ook de testvariabele `NIEUWE_APP_BEZETTE_POORTEN`, zodat de dev-tests niet meer racen
  met andere tests die een standaardpoort even bezetten; de AC-5- en AC-7-tests van `poorten` verwachten +10 zonder een
  echte listener (`test/scripts/dev.test.ts`, `test/scripts/nieuwe-app-poorten.test.ts`).
- Bij `prefers-reduced-motion` start de globale regel in `src/core/web/styles/index.css` geen CSS-overgang meer
  (`transition-duration: 0s`, was 0,01 ms). Door de standaardwaarde `transition-property: all` zette 0,01 ms een overgang
  aan op élk element, ook waar een component er geen declareert; tot het volgende frame gaf `getComputedStyle` dan de
  oude waarde (instabiele e2e app-thema/AC-18, PR #1054). Animaties houden 0,01 ms (Radix Presence wacht op
  `animationend`).
- Een fout in de logschrijver beïnvloedt het antwoord op een request of het verloop van een achtergrondtaak niet meer
  (`src/core/api/obs/request-log.ts:58`, `src/core/api/jobs/runner.ts:100`).
- Waarschuwingen over een weggevallen auth-verbinding of een mislukte melding aan het oude e-mailadres bevatten een
  vast label, de foutklasse en eventueel een veilige foutcode (`src/core/api/auth/auth.ts:34`, `src/core/api/auth/profile.ts:156`).
  Een reeds bevestigde e-mailwijziging blijft geslaagd als de melding faalt. Zie de spec `veilige-runtime-logging`.
- Het rolhek leest `#` zoals bash (spec `rolhek-vangnet-herstel`, `rails/hooks/lib/shell.mjs`): een commentaar begint ook
  direct na een operator (`cat;#<<EOF`), en `#` binnen `${…}`, `$[…]`, backticks en `(( … ))` is geen commentaar meer.
  Zo verdween een commando als `rm -rf .claude/hooks` niet meer uit het zicht van het rolhek (leerpunten #603, #617).
  Waar de nieuwe en de oude lezing kunnen verschillen, neemt `parseCommands` de vereniging van beide, zodat de lezer nooit
  minder ziet dan voorheen.
  Een differentiële test tegen echte bash in de kooi bewaakt dit (`test/hooks/shell-woorden-bash.test.ts`).
- Een zoekopdracht van de reviewer (`gh pr list --search`, `gh issue list --search`, `gh api "search/issues?q=…"`) weigert
  een losse `OR`, `AND` of `NOT` en `repo:`, `org:` of `user:`, via één gedeelde toets `zoekScopeFout` (leerpunt #947).
- Een subagent die een bestaande test wil verwijderen, skippen of inkorten, krijgt in de weigering de route: de
  hoofdsessie doet het als een gemergede spec het akkoord noemt (leerpunt #688, `.claude/agents/tester.md`).
- Schaduwmodus, vervolg (spec `schaduwmodus` B-7 t/m B-11, #918): `schaduw-register` meldt een andere drempel terwijl
  `aangepast` op 0 bleef (een aanpassing hoogt `aangepast` op) en accepteert als `spec` alleen een bestaand, al genormaliseerd
  `.md`-bestand onder `docs/template/specs/` (`..` omzeilt de mapcontrole niet meer). Bij een dubbele naam tellen voor de
  termijn, de meldingen en de uitvoerders alleen de eerste regel (`scripts/kit/schaduw.mjs`). `pnpm template:release` weigert
  ook een register dat geen JSON-lijst is (`scripts/kit/template-release.mjs`). De reviewer mag `pnpm meting --schaduw`
  draaien (`rails/hooks/lib/rolhek.mjs`, spec `rolhek-lezen`).
- De afsluitcheck van de skill `spec` (stap 6 in `.claude/skills/spec/SKILL.md`) heeft twee nieuwe punten. Het eerste:
  een nieuwe module krijgt vóór de tests een stub met de definitieve signaturen, door de developer, zodat een test op een assertie faalt en
  niet op een import- of typefout (leerpunt #677). Het tweede: een verruiming van het rolhek wordt getoetst tegen R-ROL-10 en
  R-ROL-11, en een terugval in zo'n verruiming moet een mechanisme noemen dat het gedrag echt verandert (leerpunt #956).
- De toolchain-voorcontrole wacht 20 s in plaats van 5 s op `pnpm --version` (`PNPM_TIMEOUT_MS` in
  `scripts/kit/toolchain.mjs`, tests in `test/scripts/toolchain-pnpm-runtime.test.ts`). Onder een volle testsuite met veel
  parallelle `feiten.mjs`-processen liep de oude limiet af en meldde de voorcontrole ten onrechte "pnpm ontbreekt of start
  niet"; daardoor faalden wisselende tests in de Stop-hook en pre-push. Een timeout heeft nu een eigen melding
  (`pnpm reageert niet binnen 20 s`) met een eigen herstel in plaats van de bootstrap. `docs/ENVIRONMENT.md` beschrijft
  de vermoedelijke oorzaak: een globale mise-pin voor pnpm die afwijkt van `packageManager`.
- Een crash van `rails/hooks/werkstraat.mjs` in `post-edit`, `stop` of `subagent-stop` (bijvoorbeeld een laadfout vóór de
  eigen foutafhandeling van het script, exit 1) laat de poort niet meer door: `.claude/hooks/laden.mjs` maakt van elke
  exitcode anders dan 0 of 2 een 2, zoals al voor het rolhek gold. `session-start` laat een fout bewust door en blijft
  ongewijzigd (leerpunt #995; tests in `test/hooks/hooks-van-main.test.ts`).

### Verwijderd

- Negen vervallen template-specs en ADR 0066 zijn verwijderd (spec `vervallen-documenten-weg`, R-CI-06). Hun AC's met
  levende code of tests staan nu in de specs `rolhek-vooraf`, `sandbox-plaatshouders`, `agent-samenvoegen` en
  `gebouwd-zonder-nummer`. Een verwijzing naar een verwijderd document noemt de opvolger of is weg. Alleen historie
  (`Herzien:`-regels en deze changelog) houdt de oude naam.

### Documentatie

- In de cloud is ook `.claude/agents/**` alleen-lezen voor de Bash-sandbox (`docs/ENVIRONMENT.md`, "Grens van de
  sandbox"). De controle vóór een branchwissel in `docs/operations/agent-doorloop.md` ("Branchwissels in een sandbox")
  neemt `.claude/agents` mee en noemt het halve wissel-symptoom (leerpunt #895).
- `docs/nieuwe-app.md` (4.1, de `gh`-login, en stap 8 van de updateprocedure) schrijft het pushen van een
  workflowwijziging niet meer toe aan een ontbrekend agentrecht (leerpunt #816): de agent pusht onder de `gh`-login van
  de eigenaar (ADR 0093); de eigenaar voegt zo'n PR samen omdat `.github/**` beschermd is.
- Spec `ui-data-display` is gebouwd volgens de AC-dekking. De tests van DataTable, Tabs, Gallery en ListToolbar noemen hun
  criterium (`ui-data-display/AC-n`). Nieuw zijn een barreltest (`src/web/ui/data-display-barrel.test.tsx`) en een
  e2e-test voor reduced motion en de tabelscrollregio. AC-7 (Carousel) vervalt door ADR 0114.
- Spec `app-init-proef` verwijderd (R-CI-06): ADR 0073 had hem al ingehaald, `check:app-init` bestaat niet meer. Zijn
  criteria die nog gelden, staan nu in spec `een-proefkopie` (AC-2, AC-8, AC-11 t/m AC-13), en de tests in
  `test/scripts/check-app-init.test.ts` en `test/scripts/proef-kopie.test.ts` noemen die ids.
- AGENTS.md, R-WERK-09 (`docs/framework.md`, `.claude/rules/api.md`) en het gouden pad beschrijven de echte route-API:
  `defineRoute(contract, handler[, { prepare }])` met een contract uit `defineContract`, in plaats van een objectvorm die niet
  bestaat. Het gouden pad legt `prepare` uit (geen transactie, vóór rol en permissie, alleen lezen), zegt dat een
  `GET`-route read-only draait (geen `ctx.audit`) en dat een fout in `afterCommit` na de commit een 500 geeft.
- De bouwskills `nieuw-route`, `migratie`, `nieuw-scherm` en `nieuwe-koppeling` volgen de rolverdeling uit framework §8:
  bouwen pas na spec-review, tests vóór de handler (de tester bij een nieuwe of verruimde permissie), de tester zet de
  securitysuite-declaratie en vult de samples, één nieuwe migratie per PR (velden in de gegenereerde migratie), elke
  nieuwe functie in de catalogus en een rij in `app.retention`, en als bewijs tijdens het bouwen gerichte checks; de
  volledige `gate:fast` draait pre-push en CI. Het gouden pad zegt hetzelfde, en de opmerking in de migratie die
  `pnpm new:resource` genereert (`scripts/kit/templates/migratie.sql.tmpl`) zegt nu dat velden en grants in die migratie
  komen, niet in een nieuwe.

### Bij een update

- Een e2e-test van de app met `waitForEvent('filechooser')` of `on('filechooser')` faalt nu op `rails/bestandskiezer`:
  vervang hem door `const chooser = await armFileChooser(page)` uit `e2e/support/file-chooser.ts` vóór de actie die de
  kiezer opent, en `await chooser.opened` erna.
- Na de update vraagt de toolchain-voorcontrole om Node 26.13.0: draai `scripts/bootstrap.sh`, in de cloud
  `bash scripts/cloud-setup.sh`.
- De nieuwe workflow `toolchain` draait wekelijks (dinsdag 06:41 UTC) en mag in de app één issue aanmaken, bijwerken en
  sluiten (`issues: write`, titel `Toolchain: achterstand of volgende major`). Wil de app die bewaking niet, verwijder dan
  `.github/workflows/toolchain.yml`; `pnpm check:toolchain` blijft lokaal werken.
- Na de update vraagt de toolchain-voorcontrole om pnpm 12: draai `scripts/bootstrap.sh`, in de cloud
  `bash scripts/cloud-setup.sh`. Draai je zelf `pnpm install` binnen een sandbox die `/tmp` niet laat schrijven, zet dan
  `XDG_RUNTIME_DIR` op een bestaande, schrijfbare map, of gebruik `node scripts/kit/worktree-install.mjs`.
- Geen.
- Lokaal moet `mise.toml` vertrouwd zijn voor de pre-push, zoals al voor de pre-commit (`mise trust`).
- `.claude/settings.json` krijgt `Bash(pnpm pr:log *)` in `ask` en `pnpm pr:log *` in `sandbox.excludedCommands`; neem ze over als
  de app eigen settings heeft. Het rolhek geeft het script pas vrij als het anker van de sessie deze versie heeft.
- Draai `pnpm ratchet`: een commando in een eigen skill, agentbestand of padregel dat het rolhek weigert, of een `gh api`-endpoint
  met `{owner}` zonder aanhalingstekens, wordt nu rood (`docs:recept-rolhek`). Pas de instructie aan naar de vorm uit de
  receptenkaart.
- `AppServices.invitations` (`src/api/services.ts`) heeft het verplichte veld `revoke(userId)`. Een eigen stub van
  `AppServices` in tests van de app krijgt er `revoke` bij (bijvoorbeeld `revoke: notUsed`).
- `AppServices.invitations` heeft ook het verplichte veld `sendResetLink(userId, lifecycle?)` (bijvoorbeeld
  `sendResetLink: notUsed` in een eigen stub).
- Een eigen `createAuth`-aanroep zonder `sendMail` kan geen resetlink sturen naar een account met wachtwoord meer (fout, geen
  terugval op de uitnodiging); geef `sendMail` (en `appName`) mee, zoals `scripts/admin-create.mjs`.
- Een app die `.claude/settings.json` zelf beheert, neemt `"pnpm meting *"` op in `sandbox.excludedCommands`; anders blijft
  `pnpm meting --trend` in de cloud "onbekend".
- Na de update vraagt de toolchain-voorcontrole om Node 26.13.1 (dit vervangt de stap naar 26.13.0 uit dezelfde
  release): draai `scripts/bootstrap.sh`, in de cloud `bash scripts/cloud-setup.sh`.
- Zet in `test/security/resources.ts` bij elke resource waarvan de lijst `q` kent het doorzochte veld als eerste niet-lege
  tekstwaarde in `sample.create`; anders is `pnpm test:db` rood met een probleem dat `sample.create` noemt.
- `src/web/styles/theme.css` en `src/web/styles/themes.ts` zijn app-zone: had je `theme.css` al aangepast, dan krijg je een
  conflict met de twee voorbeeldthema's. Houd ze, of haal de blokken `[data-app-theme='strak']` en
  `[data-app-theme='zacht']` en hun registratie in `themes.ts` samen weg (`test/ui/themas.test.ts` eist dat register en
  blokken gelijk zijn, niet welke namen). Haal je ze weg, pas dan ook de e2e-tests AC-14 en AC-16 onderaan
  `e2e/app-thema.spec.ts` aan: die tonen de kiezer en `ThemeScope` met `strak` en `zacht`.
- Geef het register door bij het opstarten: `applyStoredTheme(themes)` in `src/web/main.tsx`, met
  `import { themes } from './styles/themes.ts'`, zoals in de template.
- Componentoverrides alleen op `:root` werken voor het hele document, maar binnen een `ThemeScope` pas als ze op
  `:root, [data-app-theme]` staan.
- Niets te doen.
- `src/web/features/layout/app-layout.tsx` en `queries.ts` zijn van de app, dus de voet verschijnt niet vanzelf. Neem
  `useBuildInfo` over uit `src/web/features/layout/queries.ts` van de template, roep het in `AppLayout` aan vóór elke vroege
  `return` (bijvoorbeeld `if (me.data === undefined) return null;`; anders wisselt het aantal hooks per render en gooit React),
  en geef `buildInfo={buildInfo}` aan je schil, met `const buildInfo = useBuildInfo(toontBuildInfo(location.pathname)).data ?? undefined;` (`toontBuildInfo` uit
  `schil-voorbeeld.ts` van de template: op `/design-system` geen aanroep, design-system/AC-10).
- Heeft de app een eigen schil op `ShellFrame`, geef dan `buildInfo` uit `ShellProps` door aan `ShellFrame`; anders faalt het
  nieuwe geval van haar `shellContract`-suite.
- Draai `pnpm check:storage-adapters`. Een eigen opslagadapter via `defineFileStorage` faalt zonder testbestand dat
  `fileStorageContract` (uit `src/core/api/storage/testing.ts`) op die adapter draait; het runbook staat in
  `docs/operations/opslag-adapter.md`.
- `src/shared/limits.ts` heeft `FILE_LIMITS`; `createApp` weigert bij opstart een waarde boven de harde grenzen uit core.
- Nieuw optioneel env `FILES_LOCAL_DIR` (in `src/api/env.ts`), alleen gelezen bij `APP_ENV=local` of `test`.
- Staat in de docs van de app een codeblok met commando's voor de terminal van de eigenaar die het rolhek weigert, zet dan
  de regel `<!-- terminal: eigenaar -->` direct boven dat blok; anders faalt `test/rails/docs-codeblok-rolhek.test.ts`.
- Code of tests van de app die `inviteUser` of `reinviteUser` rechtstreeks aanroepen (zonder route), krijgen geen mail meer:
  roep daarna `sendCoreMail(auth, { kind: 'core.invitation', userId })` aan. Een eigen service rond `invitations.invite` of
  `invitations.reinvite` volgt de nieuwe vorm in `src/api/services.ts` (geen `afterCommit` meer) en een eigen uitnodigroute
  roept in dezelfde transactie `select app.enqueue_mail('core.invitation', id)` aan, zoals `src/api/routes/accounts.ts`.
- `JobDeps` heeft een verplicht veld `log` (de `JobLog` van de runner). Een app-taak gebruikt `deps.log` in plaats van
  `console`; code of tests die `JobDeps` zelf bouwen, geven `log` mee.
- Wil je een component anders laten ogen, overschrijf dan zijn componenttoken in `src/web/styles/theme.css` op de
  selector `:root, [data-app-theme]` (niet alleen `:root`). Een override alleen op `:root` werkt voor het hele document,
  maar binnen een `ThemeScope` (deel C van de spec) rekent hij dan niet mee met het thema van die deelboom.
- Gebruik je in eigen code `cn()` met een eigen klasse die met `border-`, `rounded-`, `shadow-`, `bg-` of `text-` begint,
  controleer dan of hij niet botst met de nieuwe componentklassen (`src/core/web/ui/cn.ts`).
- Niets te doen.
- Niets te doen.
- Niets te doen.
- `GET /api/accounts` geeft in elk item het veld `uitnodiging`; een app die `accountItem` zelf bouwt of de lijst mockt, voegt het veld
  toe (`null` voor een account dat niet uitgenodigd is). Een eigen test of e2e die de tekst "Uitnodiging verstuurd naar" verwacht, volgt
  de nieuwe meldingstekst.
- Het rolhek leest `sandbox.excludedCommands` uit `.claude/settings.json` in het anker. Ontbreekt dat bestand daar, dan
  raakt de regel niets; is het geen geldige JSON, dan weigert het rolhek elk toolgebruik. Push voortaan met `git push origin HEAD` (niet `git push -u`)
  en verwijder een remote branch met `gh api -X DELETE repos/{owner}/{repo}/git/refs/heads/<branch>`.
- Niets te doen.
- Draai `pnpm lint`. Meldt `rails/klassen-kit` iets in `src/web/ui`, maak van die maat of kleur een token met een klasse
  via `@utility` in de app-laag (`src/web/styles/`) of kies een bestaande token-klasse; arbitrary variants zoals
  `data-[state=open]:` mogen blijven.
- `pnpm lint` kan nu falen op app-code in `src/web` die een hook na een vroege `return` of in een voorwaarde aanroept. Zet de
  hook boven de eerste `return` (vorm: `src/web/features/layout/app-layout.tsx`); onderdruk de regel niet.
- Draai `pnpm check:schillen`. Rendert een eigen layoutroute geen `SidebarShell`, `TopbarShell` of eigen schil met een
  `shellContract`-suite, of rendert een feature `ShellFrame` zelf, dan faalt hij met het bestand en een verwijzing naar
  het recept.
- `src/web/features/layout/twee-schillen.test.tsx` gebruikt `navItems` uit `src/web/lib/nav.ts` en `guard` uit
  `src/web/lib/session.ts`, geen vaste itemnamen of thema's; pas hem aan als je die exports hernoemt.
- Maak in elke omgeving de rol `app_jobs` aan vóór de migraties (`docs/operations/rollen.md`, "Een rol toevoegen aan een
  bestaande omgeving") en zet `JOBS_DATABASE_URL` in de geheimen van de host; zonder rol faalt de migratie
  `20261126120000_app_jobs.sql`, zonder variabele of met een verkeerde URL start de server niet. Lokaal: voeg
  `JOBS_DATABASE_URL=postgres://app_jobs:app_jobs@127.0.0.1:54322/app` (met de eigen PG-poort) toe aan `.env.local` en maak het
  databasevolume opnieuw (`docker compose down -v`) of maak de rol met de hand.
- Wijzig je een bestaande spec van de app (een AC of een kop), vul dan de ontbrekende koppen aan met inhoud of
  "n.v.t. — reden"; ongewijzigde specs blijven zoals ze zijn.
- Haal in de bouw-PR `(nieuw)` weg achter het `Toets:`-pad van elk AC dat gebouwd wordt, en laat het pad wijzen naar het
  testbestand dat het id noemt.
- Geeft een eigen ConfirmDialog een fout als `<Notice>` in children door, vervang die door `error={mutation.error}`;
  anders staat de fout er twee keer. Een `reset()` bij sluiten mag blijven, maar is niet meer nodig.
- Een kale router-`<Link>` in een feature van de app kun je vervangen door `TextLink` uit `src/web/ui/index.ts` met
  `href` in plaats van `to`; een hoofdactie blijft `Button asChild`.
- Een menu-item in `src/web/lib/nav.ts` met een andere permissie dan de guard van zijn route, of met een `href` zonder route,
  laat nu `src/web/lib/nav-guard.test.tsx` falen: zet de permissie van het item gelijk aan die van de guard.
- Een app met een eigen `createServices` neemt het tweede argument `deps: { readonly files?: FileService }` over en zet
  `deps.files` in `services.files`. Negeert ze `deps`, dan geeft elke bestandsroute `STORAGE_UNAVAILABLE`, want `buildApp`
  vervangt `services.files` niet meer. Een app met de oude parameter `files: FileService` faalt op de typecheck.
- Leest de app een variabele met `readEnv` waarvan een lege waarde iets betekent (bijv. een lege string als geldige waarde),
  dan komt die nu als `undefined` binnen; geef zo'n variabele een echte waarde of een `.default(…)` in `src/api/env.ts`.
- Draai `pnpm check:migrations` en `pnpm check:secdef` op de eigen migraties en `pnpm test:db`. Een eigen schema, een FK
  naar het account zonder `on delete`, een dubbele policynaam of een policy-assert alleen in commentaar of `pass()` wordt
  nu rood; los het op met een nieuwe migratie of test (R-DB-07), een eigen schema vraagt een app-ADR en een templatewijziging.
- Een app-contract met GET- of DELETE-input buiten `z.string()`, `z.enum()`, string-`z.literal()`, `z.coerce.number()`
  of `z.stringbool()` gooit nu bij het laden: zet het veld om, bijvoorbeeld `z.number()` naar `z.coerce.number()`,
  `z.boolean()` of `z.coerce.boolean()` naar `z.stringbool()`, en laat `.nullable()` weg. Een dubbele of met core botsende
  route gooit nu bij het opstarten: verplaats de route naar een eigen pad. `ctx.audit` in een GET-handler compileert niet
  meer: maak een geaudite lezing een POST-route. Zulke routes werkten al niet.
- Roept een eigen script van de app `pnpm install` aan, laat het dan `node scripts/kit/pnpm-installeer.mjs --modus setup`
  aanroepen (met `--cloud` in een cloudcontainer); de test van AC-5 in `test/scripts/pnpm-installeer.test.ts` staat alleen
  die module toe in `scripts/`.
- Een lichte gedragsfix buiten risicowerk krijgt geen aparte tester meer: laat de developer eerst de falende test schrijven.
- Laat review alleen doen door de agent `reviewer`; een review door een ad-hoc subagent telt niet meer als reviewbewijs.
- Een PR die een AC toevoegt of inhoudelijk wijzigt, eindigt dat item met ``Toets: `<testbestand>` ``; zonder is
  `pnpm ratchet` rood. Bestaande specs hoeven niet mee.
- Een open PR die een leerpunt met trede Skill, Padregel of `AGENTS.md` sluit met `bewijs geen test: <reden>`, wordt rood:
  zet er `bewijs baseline: …` met scenarioblok of `bewijs geen baseline: <reden>` voor in de plaats.
- Neem `.claude/settings.json` over met de vier nieuwe regels in `sandbox.excludedCommands`. Lefthook en `pnpm pr:verify`
  draaien daarna code uit de werkmap buiten de sandbox, zonder vraag vooraf, ook lokaal; het restrisico staat in ADR 0061.
- Wie cloudsessies gebruikt: zet in het veld "Setup script" van de omgeving op claude.ai/code de inhoud van
  `scripts/cloud-omgeving.sh` in plaats van `bash scripts/cloud-setup.sh`, en kies die ene omgeving voor elke repo uit de
  template (`docs/ENVIRONMENT.md`, Opzetten). Zonder cloudsessies hoeft er niets te gebeuren.
- Een eigen test die bij een 5xx-antwoord met `requestId` het exacte aantal knoppen of alerts telt, ziet in `RouteError`,
  `AsyncView` en `Form` één knop ("Referentie kopiëren") en een extra `role="status"`-regio (van `CopyButton`) meer; pas
  het verwachte aantal aan. Verder hoeft een app niets te doen.
- De update brengt een nieuwe migratie mee (`20261127120000_files.sql`): draai je migraties zoals bij elke update en
  regenereer met `pnpm db:generate`. Gebruikt je app geen bestanden, verwijder dan de feature in een eigen migratie
  (`public.files`, `app.file_deletions`, de trigger en hun rijen in `app.retention`) samen met `src/api/routes/files.ts`,
  `src/shared/contracts/files.ts`, `src/web/features/files/`, `src/web/routes/_app/bestanden.tsx`, het menu-item, de
  permissies en de foutcodes. Tot deel C gebouwd is, gebruikt een app bestanden niet in productie (ADR 0060).
- De update brengt een nieuwe migratie mee (`20261202120000_file_deletion_jobs.sql`): draai je migraties en regenereer met
  `pnpm db:generate`.
- `jobs` in je `runServer`-aanroep mag nu ook een functie zijn: `jobs: ({ files }) => appJobs({ files })` (zie
  `src/api/server.ts`). Een lijst blijft werken. Neem `src/api/jobs/` over, of voeg `filesDeleteBlobsJob` aan je eigen lijst toe;
  zonder die taak blijven verwijderde objecten in de opslag staan.
- Zet een app-foutcode in een spec op HTTP 409. Een andere status vraagt een core-wijziging, en core is in een app dicht.
  Bestaat er al een spec met een afwijkende status, dan is `pnpm ratchet` rood: zet de status op 409 of leg de afwijking
  voor aan de eigenaar.
- Een resource die eerder met `pnpm new:resource` is gemaakt, valideert `:id` nog alleen op lengte. Zet de invoer van PATCH
  en DELETE in het contract over op `z.uuid().pipe(<Naam>Id)`, zoals `scripts/kit/templates/contract.ts.tmpl` nu doet.
- Heeft de app data met persoonsgegevens zonder foreign key naar `better_auth."user"`, registreer dan een verwijderaar met
  `defineEraser` in `privacy.erasers` (`src/api/privacy.ts`; `docs/gouden-pad.md`, "Eigen data in de export en bij
  verwijderen"). Data met een foreign key verdwijnt via de cascade en vraagt geen verwijderaar.
- Heeft de app eigen tabellen met persoonsgegevens, registreer dan per tabel een exporter met `defineExporter` die
  expliciet op het gebruikers-ID filtert, en zet hem in de lijst `privacy.exporters` (voorbeeld `src/api/privacy.ts`,
  `docs/gouden-pad.md`, "Eigen data in de export"). Zonder eigen exporter bevat de export alleen de kern en de bestanden.
- Geeft de app een eigen `privacy` mee aan `buildApp` of `createApp`, neem dan de exporter `bestanden` op als de app
  `public.files` gebruikt.
- Draai `pnpm lint` en `pnpm ratchet`: een schermroute zonder `beforeLoad: guard('<permissie>')`, een eigen `createRoute`,
  apparaatdetectie of een store-library in de web-zone, en een pgTAP-test zonder `set search_path = tap, public` of met
  `select plan(n)` na de eerste `set local role` worden nu rood. Pas de code aan; er is geen onderdrukking voor.
- `Toaster` is geen export meer; verwijder een eigen `<Toaster />` (de typecheck wijst hem aan).
- Zet `<ShellSessionProvider>` (uit `#core/web/ui/shell-frame.tsx`) om de `RouterProvider` in `src/web/main.tsx`, zoals in de template; zonder
  provider gaat de focus alleen bij een routewissel binnen één schil naar de `h1`.
- Heeft de app een eigen rol, zet die dan in `PERMISSIE_ORACLE['app.use']` en bij elke permissie die de rol krijgt, en een
  beheerrol ook in `MFA_ROLLEN` (`test/security/fixtures.ts`). Tot dan zijn de tests op `appUseVerschil` en `beheerVerschil`
  rood, en `A(rol)`/`B(rol)` gooien voor een rol buiten het register.
- Neem `pnpm-lock.yaml` en `pnpm-workspace.yaml` over en draai `pnpm install --frozen-lockfile`.
- Draait de app de gates in een kloon zonder `origin/main` of met een ondiepe geschiedenis, dan zijn ze na de update rood:
  haal `origin/main` op (`git fetch origin main`) of gebruik in CI `fetch-depth: 0`.
- Niets te doen. `GATE_WEINIG_GEHEUGEN=0` zet de parallelle planning ook onder last weer aan.
- Niets te doen.
- Neem in `package.json` de scripts `lint` en `lint:prune` over als
  `node --max-old-space-size=4096 node_modules/eslint/bin/eslint.js . …`. De vlag staat op `node` en niet in
  `NODE_OPTIONS`, zodat hij alleen voor ESLint geldt en de `NODE_OPTIONS` van de gebruiker blijft staan.
- Pas voor bestaande eigenaarslijsten met `q` de voorbeelden in `test/security/resources.ts` aan. Zet het doorzochte veld
  als eerste niet-lege tekstwaarde in `sample.create` en `sample.createTweede`. Gebruik in `create` geen `%` of `_` en
  neem in `createTweede` beide tekens op. De rest van elk voorbeeld moet geldig blijven voor de aanmaakroute.
- Noemt `docs/operations/` of een ander bindend document in de app een `pnpm`-script dat niet in `package.json` staat, dan
  is `pnpm ratchet` na de update rood: verbeter de naam of haal `pnpm` voor een vervallen script weg.
- Een app-PR met een nieuwe of gewijzigde specstatus merget voortaan de eigenaar, ook zonder ander eigenaarpad.

## [0.2.0] - 2026-11-18

### Toegevoegd

- Templaterelease als eenheid van een update (spec `template-release`, ADR 0094; herziet ADR 0040 punt 1 en ADR 0059 punt 5):
  een app merget een getagde release `template-v<x.y.z>` in plaats van `template/main` ("Een template-update binnenhalen" in
  `docs/nieuwe-app.md`). `pnpm template:status` (`scripts/kit/template-status.mjs`) leest zonder netwerk en zonder iets te
  schrijven de lokale refs en meldt in een app haar versie, de nieuwste release, elke openstaande release met haar notities,
  een release zonder lokale tag en templatecommits buiten een release; in de template de versie, of de tag er is en hoeveel
  fragmenten wachten. Een template-PR zet haar wijziging als fragment in `docs/template-changelog.d/`; `check-docs` regel 15
  toetst de vorm (`docs:changelog-fragment:<bestand>`), `check:docs-drift` waarschuwt in de template als een wijziging buiten
  `docs/` en `test/` geen fragment heeft, en `pnpm template:release <x.y.z> [--datum JJJJ-MM-DD]`
  (`scripts/kit/template-release.mjs`) voegt de fragmenten samen tot een release (minor bij een "Bij een update"-notitie,
  anders patch) zonder te committen of te taggen. De sectie `[Unreleased]` blijft leeg
  (`test/scripts/template-changelog-unreleased.test.ts`). Wat verandert voor een app: zie "Bij een update" van deze release.
- Setupscript `scripts/kit/nieuwe-app.mjs` (spec `nieuwe-app-script`, bouwstap 1; leerpunten #561 en #571): de
  deelcommando's `preflight`, `koppel`, `poorten [--env]` en `db-bewijs` voeren de deterministische stappen van
  `docs/nieuwe-app.md` uit (4.2, 5.1, 7.1, 8), melden per stap ✓, · of ✗ met herstel en schrijven
  `.template/nieuwe-app-<deelcommando>.json`. `scripts/doctor.sh` controleert ook de samenhang van de poorten in `.env.local`
  en schrijft `.template/doctor-<full|machine>.json`; `scripts/bootstrap.sh` schrijft `.template/bootstrap.json`;
  `pnpm dev` stopt vóór compose als `API_PORT` of `WEB_PORT` bezet is. `.env.example` noemt nu `API_PORT=8787` en
  `WEB_PORT=5173`. De naslagsecties "Naslag: dagelijks werken", "Eigen agentinstructies van de app" en "Een eigen beschermd
  pad" staan in `docs/app-naslag.md`; in het playbook blijft per kop een verwijsregel. `pnpm leespad` meet het playbook als
  soort `playbook` (streefwaarde 35 KB, een meting). `repo-instellingen` volgt in bouwstap 2. Wat verandert voor een app:
  `.template/` is genegeerd door git; een `.env.local` waarin de poort van een URL niet bij zijn poortsleutel past, maakt
  `scripts/doctor.sh` rood. Bij een update: niets verplicht; `API_PORT` en `WEB_PORT` mogen in een bestaande `.env.local`
  ontbreken (dan gelden 8787 en 5173). Bij een conflict op `.env.example` of `.gitignore`: neem de regels van de template over.
- Eigen agentinstructies van een app (spec `app-agentregels`, R-DOC-11): wat elke sessie over de app moet weten, staat als
  feiten in `docs/app.md`, dat `CLAUDE.md` importeert (`@docs/app.md`). In de template is het een vaste stub (`APP_STUB` in
  `scripts/kit/app-init.mjs`); `pnpm app:init` herschrijft hem met een skelet (`appAgentregels()`). `check-docs` regel 13
  (`docs:app-md:<…>`) houdt de stub in de template gelijk en eist het bestand waar `CLAUDE.md` het importeert; `pnpm leespad`
  telt het mee in de scenario's met `CLAUDE.md` en meet het als soort `app`. Wat verandert voor een app: `CLAUDE.md`,
  `AGENTS.md` en `.claude/` blijven van de template, en een wijziging van `docs/app.md` kan de hoofdsessie zelf mergen
  (`docs/**`: schrijven vrij, besluit agent). Bij een update: een bestaande app krijgt de stub; schrijf het skelet uit
  `appAgentregels()` naar `docs/app.md` en vul het (zie "Eigen agentinstructies van de app" in `docs/nieuwe-app.md`). Bij een
  later conflict op `docs/app.md`: houd de versie van de app.
- `pnpm pr:resolve <nummer>` (ADR 0098, spec `botgesprekken-sluiten`): de hoofdsessie sluit vóór `pnpm pr:merge` een
  reviewgesprek dat een bot opende, dat na de laatste botopmerking door een mens met schrijfrecht beantwoord is en dat GitHub
  als verouderd meldt (`gesprekRedenen` en `sluitGesprekken` in `scripts/kit/pr-resolve.mjs`). Dezelfde modus, padtoets en
  ankertoets als het mergescript: op een PR met een beschermd pad sluit het niets. Het rolhek laat alleen precies die vorm
  door, alleen voor de hoofdsessie, en weigert voor elke rol een reviewopmerking wijzigen of wissen via `gh api` en de
  mutatie `minimizeComment` (`rails/hooks/lib/rolhek.mjs`). Wat verandert voor een app: een vrije PR met een verwerkte en
  beantwoorde botbevinding komt zonder klik van de eigenaar op `main`; elk ander gesprek sluit de eigenaar. Wat de eigenaar
  moet doen: niets; `.claude/settings.json` krijgt `Bash(pnpm pr:resolve *)` in `ask` en `pnpm pr:resolve *` in `excludedCommands`, en het rolhek
  kent het commando pas in een sessie waarvan het anker de merge bevat. Bij een conflict in `.claude/settings.json` of
  `.github/CODEOWNERS`: neem de versie van de template en genereer `CODEOWNERS` opnieuw (`node scripts/kit/codeowners.mjs
  --schrijf`).

### Gewijzigd

- De AC-dekking van `check-docs` (regel 6) is streng: een AC van een gebouwde spec is alleen gedekt door een testbestand met
  `<specnaam>/AC-n` of `<namespace>/AC-n` (`dekt` in `scripts/kit/check-docs.mjs`). Een los `AC-n` met de specnaam ergens
  in hetzelfde bestand telt niet meer; dat gaf schijndekking door tests van een andere spec. Besluit eigenaar, 2026-11-19.
  Wat verandert voor een app: zet bij een update in elke test die een AC toetst het voorvoegsel (`accounts/AC-3` in plaats
  van `AC-3`); `pnpm check:docs` noemt elke AC zonder zo'n test (`docs:ac:<spec>:<AC-n>`).
- De herzieningsregel van een herschreven ADR is `Herzien: JJJJ-MM-DD: wat`, zonder PR-nummer (ADR 0097, R-CI-05); een
  nummer `(#NNN)` na de datum mag nog, dus bestaande regels blijven geldig. Het rolhek telt beide vormen als geldige
  herzieningsregel (`HERZIEN` in `rails/hooks/lib/document-state.mjs`, `test/rails/document-state-herzien-zonder-nummer.test.ts`).
  Bij een update: niets om te zetten.
- De agent werkt onder het account van de eigenaar en `pnpm pr:merge` beslist op de padtabel wie samenvoegt (ADR 0093, spec
  `agent-samenvoegen`). Het mergescript leest de bestanden van de PR en de padtabel op de kop van `main` (met
  `.claude/gates.app.json` als dat er is) en weigert met `raakt een beschermd pad (…): de eigenaar voegt samen` of, bij een
  onleesbare lijst of padtabel, `… niet te lezen: de eigenaar voegt samen` (`beschermdPad` en `beoordeelMerge` in
  `scripts/kit/pr-merge.mjs`, `test/scripts/pr-merge-samenvoegen.test.ts`); de grenscontrole op de ruleset en `CODEOWNERS`
  (templateregime AC-14, nooit uitgebracht) is weg. `scripts/github-ruleset.sh` zet `require_code_owner_review` op `false` en
  een lege `bypass_actors`, kent `--bypass-beheerder` niet meer en vraagt geen fouten in `CODEOWNERS` meer op. Het tokenscript
  voor de GitHub App (`scripts/kit/agent-token.mjs`, spec `agent-token`, nooit uitgebracht) is verwijderd. Wat verandert voor
  een app: geen GitHub App of token nodig; draai `scripts/github-ruleset.sh <owner>/<repo>` opnieuw, zodat de review van een
  code-eigenaar en een eventuele bypass uit de ruleset gaan. In een app is beschermd: besluit `besluit-pr`, schrijven
  `voorReview` of hoger, een migratie, `src/core/**` en `docs/template/**`; tests, specs, de roadmap en gewone app-code voegt
  de hoofdsessie samen bij groene checks. Zonder ruleset toetst het script de checks zelf: een vangnet, geen grens.
- "Een template-update binnenhalen" in `docs/nieuwe-app.md` (stap 4 en de rij `check-core`) zet `src/core/` en
  `docs/template/` terug vóór de merge-commit met `git checkout --no-overlay template-v<x.y.z> -- src/core docs/template`, of
  daarna met `git commit --amend` op de merge-commit; de oude herstelstap, een losse commit na de merge, weigert
  `check-core` zelf (`test/scripts/update-herstel-check-core.test.ts`). Wat verandert voor een app: `check-core` niet; wie
  bij een update `check-core` rood krijgt, herstelt in de merge-commit, of maakt de branch opnieuw vanaf stap 3.
- `check-docs` regel 14 (leerpunt #738): een gebouwde spec in `docs/specs/` of `docs/template/specs/` noemt tussen backticks
  geen repopad onder `src/`, `scripts/`, `rails/`, `test/`, `e2e/`, `db/`, `deploy/`, `.claude/` of `.github/` (met extensie)
  dat niet bestaat, tenzij er direct `(vervallen)`, `(nieuw)` of `(voorbeeld)` achter staat; een nieuwe AC met
  `(nog niet gebouwd)` achter het id (R-WERK-07) mag een nieuw pad noemen, en het optionele app-bestand
  `.claude/gates.app.json` (spec `app-padtabel`) telt niet als dood pad (`scripts/kit/check-docs.mjs`). Bestaande treffers
  staan in `.kit/baseline.json`; een nieuwe is rood in de ratchet. Wat verandert voor een app: wie een bestand schrapt of
  hernoemt dat een gebouwde spec noemt, zet `(vervallen)` erachter in dezelfde PR.
- `bewijsPlan` uit `scripts/kit/leerpunt.mjs` geeft geen veld `zonderTest` meer (leerpunt #737): niets buiten de tests las het.
- Unit-tests met git-fixtures hangen niet meer af van de gitconfig van de machine (leerpunt #755): `test/setup/git-env.ts`
  zet `GIT_CONFIG_GLOBAL=/dev/null` en `GIT_CONFIG_NOSYSTEM=1` en een vaste testidentiteit (`GIT_AUTHOR_*`/`GIT_COMMITTER_*`,
  alleen als die nog niet gezet zijn), zodat bv. `commit.gpgsign=true` een fixture-commit niet meer breekt
  (`test/setup/git-global-config.test.ts`). Een test die een eigen globale config nodig heeft, zet `GIT_CONFIG_GLOBAL` zelf.
  Wat verandert voor een app: niets, tenzij een eigen test op de globale gitconfig of de machine-identiteit leunde.
- De meting telt geen bevindingen van een externe reviewdienst meer (spec `agent-merge-niet-kritiek`, OV-1):
  `pnpm meting --pr-tabel` heeft geen rij en geen JSON-veld `codexBevindingen` meer, in `pnpm meting --trend` ontbreekt de
  maat `codex` (tekst en `trend.maten`) en de trend roept geen `gh api …/comments` meer aan (`scripts/kit/meting.mjs`,
  `scripts/kit/meting-trend.mjs`, `test/rails/meting-zonder-externe-review.test.ts`). Wat verandert voor een app: niets,
  tenzij een eigen script die velden leest.
- De productieserver zet de beveiligingsheaders van de SPA (CSP, HSTS, nosniff, Referrer-Policy) nu ook op de 404 van een
  geweigerd pad (verborgen bestand, symlink naar buiten de build); die kreeg ze eerder niet (`src/core/api/http/web.ts`,
  `src/core/api/http/web-weigering-headers.test.ts`). Wat verandert voor een app: niets, behalve meer headers op die 404.
- `node scripts/kit/check-docs.mjs` los gedraaid geeft geen stil groen meer (leerpunt #693): het script vergelijkt niet met
  `.kit/baseline.json` en eindigt nu met exit 1 en een verwijzing naar `pnpm ratchet`, de enige gate voor check-docs
  (`scripts/kit/check-docs.mjs`, `test/scripts/check-docs-los.test.ts`). Wat verandert voor een app: niets, tenzij een eigen
  script `check-docs.mjs` direct aanroept; gebruik dan `pnpm ratchet`.
- `node scripts/kit/conflictmarkers.mjs`, `depcruise.mjs` en `onderdrukkingen.mjs` los gedraaid geven evenmin stil groen
  (leerpunt #752): ze eindigen met exit 1 en een melding met hun naam en een verwijzing naar `pnpm ratchet`; geïmporteerd
  door de ratchet blijven ze stil met dezelfde exports (`test/scripts/ratchet-modules-los.test.ts`). Wat verandert voor een
  app: niets, tenzij een eigen script een van deze bestanden direct aanroept; gebruik dan `pnpm ratchet`.
- Eigen beschermde paden van een app (spec `app-padtabel`): een app zet eigen rijen in het optionele bestand
  `.claude/gates.app.json` (`{ "$comment"?, "paden": { … } }`), niet in `.claude/gates.json`. Rolhek, `check-docs`,
  `scripts/kit/codeowners.mjs` en `feiten.mjs pad` voegen het samen met de padtabel van de template
  (`samengevoegd` in `rails/hooks/lib/padtabel.mjs`): alleen toevoegen of aanscherpen, per kolom de strengste, een onleesbare
  rij telt als het strengste. Het bestand is een achtste vloerpad (altijdVragen, besluit-pr); de kop van `.github/CODEOWNERS`
  noemt het. Wat verandert voor een app: zonder app-bestand niets, behalve dat `.github/CODEOWNERS` na de update een andere
  kop en een regel voor `.claude/gates.app.json` heeft. Bij een update: bij een conflict in `.github/CODEOWNERS` of
  `docs:spiegel:codeowners` genereer je het bestand opnieuw met `node scripts/kit/codeowners.mjs --schrijf`; een eigen rij
  in `.claude/gates.json` verplaats je naar `.claude/gates.app.json` (zie "Een eigen beschermd pad" in `docs/nieuwe-app.md`).

- De template-repo uit de configuratie (spec `template-repo`): welke repository de template is, staat op één plek,
  `"template": { "repository": "<owner>/<repo>" }` in `.claude/gates.json`, in de template en in een app (`pnpm app:init` laat
  die regel staan en haalt alleen de onderhoud-regel met dezelfde repo weg). Daaruit lezen het rolhek (het doel van een
  leerpunt; de parser `templateVan` staat in `rails/hooks/lib/padtabel.mjs`), `check-core` (de fetch-URL, `scripts/kit/check-core.mjs`
  `templateUrl`), `check:migrations` (uit `origin/main:.claude/gates.json`), de UI-akkoordtoets in
  `rails/hooks/lib/built-evidence.mjs` (uit de vertrouwde bron) en `app:init` (herkomstregel in de README). De constanten
  `TEMPLATE_REPOSITORY` en `TEMPLATE_URL` en de ongebruikte `functionalUiReason` vervallen. `check-docs` eist de sleutel en
  dat `onderhoud.repository`, als hij er is, gelijk is (`docs:gates:template`, `docs:gates:template-onderhoud`). Een fork past
  `template.repository` en de leerpunt-allow-regel in `.claude/settings.json` aan. Bij een update: een app van vóór deze versie
  heeft de sleutel nog niet; voeg eerst in een eigen PR `"template": { "repository": "BramLambertJansen/template" }` toe aan
  `.claude/gates.json` (op een eigen regel, niet naast de onderhoud-regel), anders zijn het leerpunt (ask), `check-core` en,
  met een oudere templatemigratie, `check:migrations` rood.

- Securitysuite en generator volgen hetzelfde contract (spec `suite-volgt-contract`, leerpunten #656, #657, #681):
  `defineListSearch` kent een optionele `pageSize` (de API-input krijgt dan `limit` van 1 t/m `pageSize`), en een lijst uit
  `pnpm new:resource` geeft hem mee. De suite stuurt `limit: 1` alleen als het lijstcontract het kent en is anders rood met een
  melding die `pageSize` noemt; `q` alleen als het contract `q` heeft. Op de database leidt de suite de update-proef af uit het
  updaterecht van de app-rol: zonder updaterecht geen `sample.update` nodig (de update moet dan `42501` geven); een afwijkende
  kolomnaam gaat in `sample.updateRij`. AC-5 met MFA accepteert alleen `200` of `404 NOT_FOUND`. `new:resource` drukt ook de
  regels voor `PERMISSIE_ORACLE` (`test/security/fixtures.ts`) af. Bij een update: een eigen lijst zonder `limit` met
  eigenaar-routes krijgt een `pageSize` in `defineListSearch` (of een eigen `limit`) en een handler die `input.limit` gebruikt;
  een hand toegevoegd `limit` in een app-contract mag blijven; een `sample.update` die alleen bestond om de suite te laten
  slagen, kan weg samen met het ongebruikte updaterecht.

- Volgorde van migraties en de procedure voor een template-update (spec `template-update`): `check:migrations` weigert een
  toegevoegde migratie waarvan de versie niet later is dan de nieuwste migratie op het afsplitspunt met `origin/main`; geef de
  eigen, nog niet gemergde migratie dan een nieuw tijdstempel. Op `main` zelf vergelijkt de check elke commit achteraf met zijn
  eerste ouder; het herstel is daar een nieuwe migratie. In een app is een oudere migratie die met dezelfde naam en inhoud in
  de template staat uitgezonderd (lokaal `refs/remotes/template/main`; ontbreekt die, dan haalt de check de template zelf op);
  in de template bestaat de uitzondering niet (`scripts/kit/check-migrations.mjs`). Bij een update: volg de sectie "Een template-update binnenhalen" in `docs/nieuwe-app.md`, de enige
  procedure, met per rode check (`check:migrations`, `check:snapshot`, `check-core`) wat te doen; een open branch met een eigen
  migratie die ouder is dan een migratie op `main`, krijgt een nieuw tijdstempel.
- De volgorde van een oudere templatemigratie wordt nu bewezen (spec `template-update`, AC-7): is een toegevoegde migratie
  niet later dan de nieuwste bestaande, dan bouwt `check:snapshot` het schema een tweede keer op volgorde van binnenkomst
  (`scripts/runner.sh gen-volgorde` zet dan alle toegevoegde migraties in de tijdelijke invoermap, nooit in de werkmap, in
  hun versievolgorde achter de bestaande, zoals productie ze toepast; de namen geeft `scripts/kit/migratie-volgorde.mjs`) en moet die dump gelijk zijn aan de bouw op versievolgorde
  (`scripts/check-snapshot.sh`). Verschilt het schema of faalt de tweede bouw, dan is de check rood met de namen van de
  migraties. Zonder zo'n migratie draait de tweede bouw niet. Wat verandert voor een app: `check:snapshot` leest `origin/main`
  (zoals `check:migrations`) en kan na een template-update rood worden op "volgorde van binnenkomst"; wat dan te doen staat in
  de tabel bij "Een template-update binnenhalen" in `docs/nieuwe-app.md`.
- Templateversie en eigen wijzigingenlijst (spec `release-versie`): de template heeft een versie in code, `TEMPLATE_VERSION` in
  `src/core/shared/template-version.ts`, gelijk aan de nieuwste releasekop in dit bestand. De wijzigingen van de template staan
  voortaan hier, in `docs/template-changelog.md`; `CHANGELOG.md` in de hoofdmap is van de app en bevat in de template alleen een
  kop en een verwijzing. `pnpm app:init` schrijft `CHANGELOG.md` van de app opnieuw met `## [Unreleased]` en de regel
  `- Gestart vanaf template v<versie> (<sha>).` en laat dit bestand ongemoeid; ontbreekt het versiebestand, dan stopt het script
  bij het laden met een fout die het bestand noemt. Bij een update: de eerste update na deze wijziging geeft één keer een conflict op `CHANGELOG.md` (de template
  vervangt het bestand, de app heeft het gewijzigd); houd de versie van de app. Daarna botst het niet meer;
  `docs/template-changelog.md` komt zonder conflict binnen.
- `GET /api/health` geeft `{ ok: true, version }` met de templateversie en, als de image met `--build-arg BUILD_SHA=<sha>` is
  gebouwd, ook `build` (spec `release-versie`); `GET /api/ready` blijft `{ ok }`. Het antwoord is openbaar: een buitenstaander
  ziet welke templateversie en commit een host draait. Nieuwe optionele omgevingsvariabele `BUILD_SHA` (7 tot 40 kleine
  hexadecimale tekens; leeg telt als niet gezet, een andere vorm weigert de server bij opstart); de `Dockerfile` zet hem in de
  runtime-stage uit de build-arg. `scripts/check-image.sh` vergelijkt `version` met `TEMPLATE_VERSION` en eist met
  `EXPECT_BUILD_SHA=<sha>` dezelfde `build`, zonder die variabele dat `build` ontbreekt. Bij een update: een eigen controle die
  het antwoord van `/api/health` letterlijk met `{"ok":true}` vergelijkt, leest voortaan `ok`; een app die in `buildApp`
  (`src/api/app.ts`) haar config uitpakt in plaats van doorgeeft (`...config`), geeft `build` zelf door aan `createApp`.

### Opgelost

- `pnpm pr:merge` las nog de sectie Leerpunt van de beschrijving en weigerde bij `geen test:` of `meting:`, terwijl ADR 0078
  punt 1 en 2 (herzien in #696) en ADR 0089 punt 5 die toets lieten vervallen. Het script leest de beschrijving niet meer;
  `leerpuntMergeRedenen` en `REDEN_ZONDER_TEST` in `scripts/kit/leerpunt.mjs` zijn weg. Dat de eigenaar merget bij een leerpunt
  zonder test, blijft een afspraak.
- Het volgende ADR-nummer van `node scripts/kit/feiten.mjs adr` keek alleen naar de geschiedenis van `HEAD` en `origin/main`,
  zodat twee sessies of een open PR hetzelfde nummer kozen. Het telt nu per map ook de ADR-bestandsnamen op de tip van elke
  `refs/remotes/origin/*` en in de ADR-mappen van elke werkmap uit `git worktree list`, niet-gecommitte bestanden en het
  archief inbegrepen; een werkmap die niet meer bestaat, slaat het over (`gereserveerdeAdrNummers` in
  `scripts/kit/feiten-secties.mjs`, `test/scripts/feiten-per-map.test.ts`). Lokaal en zonder netwerk: het nummer klopt pas na
  `git fetch --prune origin` (`--prune` geeft het nummer van een gesloten PR vrij), en een niet-gepushte sessie op een andere machine blijft onzichtbaar. Wat verandert voor een app: niets
  in te stellen; haal vóór een nieuw ADR alle branches op.

### Verwijderd

- Het blok `agentMerge` (`maxRegels`, `maxBytes`) uit `.claude/gates.json`: sinds 0.1.0 leest geen code het nog (ADR 0089 punt
  5). Wat verandert voor een app: haal het blok ook uit je eigen `.claude/gates.json`; laten staan kan geen kwaad.
- `statusregelOvertreding` in `rails/hooks/lib/document-state.mjs` met de test `test/hooks/adr-statusregel.test.ts`: geen hook
  of check riep de functie nog aan sinds de strikte statusregel een afspraak is die de reviewer toetst (ADR 0045 punt 22, ADR
  0089 punt 8). De regel zelf blijft.
- `pnpm docs:status` en de status-PR (ADR 0095, spec `gebouwd-zonder-nummer`). Een spec gaat naar `gebouwd` met de regel
  `status: gebouwd`, zonder PR-nummer, in een gewone commit van de bouw-PR; hoofdsessie of architect zet hem, de developer
  niet (meldingen in `rails/hooks/lib/rolhek.mjs`). Weg zijn `scripts/kit/document-status.mjs`, `scripts/kit/roadmap-item.mjs`,
  `changeStatus` in `rails/hooks/lib/document-state.mjs`, het bouwbewijs in `rails/hooks/lib/built-evidence.mjs`
  (`canRecordBuilt`, `builtRefusal`, `openRefusal`) en de statushelpers in `scripts/kit/status-git.mjs`; `checkedCommit` en
  `unchangedHead` blijven voor `pnpm pr:verify`. `check:roadmap` eist geen PR-nummer meer in de statusregel (de melding
  `spec:bewijs` is weg); de regel voor een spec die een roadmap-id noemt, blijft. `check-docs` leest het merkteken
  `(vervallen)`, `(nieuw)` of `(voorbeeld)` ook op de volgende regel, en de AC-dekking slaat een AC over die begint met
  `Vervallen door ADR <nummer>` als dat ADR in de ADR-map naast de specmap staat en `geaccepteerd` is. Wat verandert voor een
  app: niets te doen. Bestaande regels `gebouwd # #<n>` blijven geldig (het nummer is commentaar); een eigen script of
  werkwijze die `pnpm docs:status` aanroept, schrijft voortaan de statusregel met de hand.

### Bij een update

- Templaterelease (spec `template-release`): haal de template voortaan op met `git fetch --no-tags template main` en
  `git fetch --no-tags template 'refs/tags/template-v*:refs/tags/template-v*'` en merge een `template-v<x.y.z>`-tag in plaats
  van `template/main`; volg "Een template-update binnenhalen" in `docs/nieuwe-app.md`. Draai `pnpm template:status` (vanaf
  `0.2.0`) om de openstaande releases en hun notities te zien.
- Eigen agentinstructies (spec `app-agentregels`): een bestaande app krijgt in `docs/app.md` de stub van de template. Schrijf
  het skelet uit `appAgentregels()` (`scripts/kit/app-init.mjs`) naar `docs/app.md` en vul het (zie "Eigen agentinstructies
  van de app" in `docs/nieuwe-app.md`). Bij een later conflict op `docs/app.md`: houd de versie van de app.
- Eigen beschermde paden (spec `app-padtabel`): bij een conflict in `.github/CODEOWNERS` of een rode
  `docs:spiegel:codeowners` genereer je het bestand opnieuw met `node scripts/kit/codeowners.mjs --schrijf`. Een eigen rij in
  `.claude/gates.json` verplaats je naar `.claude/gates.app.json` (zie "Een eigen beschermd pad" in `docs/nieuwe-app.md`).
- Template-repo uit de configuratie (spec `template-repo`): een app van vóór deze release heeft de sleutel `template` nog
  niet. Voeg eerst in een eigen PR `"template": { "repository": "BramLambertJansen/template" }` toe aan `.claude/gates.json`
  (op een eigen regel, niet naast de onderhoud-regel), anders zijn het leerpunt (ask), `check-core` en, met een oudere
  templatemigratie, `check:migrations` rood.
- Securitysuite en generator (spec `suite-volgt-contract`): een eigen lijst zonder `limit` met eigenaar-routes krijgt een
  `pageSize` in `defineListSearch` (of een eigen `limit`) en een handler die `input.limit` gebruikt. Een met de hand
  toegevoegd `limit` in een app-contract mag blijven; een `sample.update` in `test/security/resources.ts` die alleen bestond
  om de suite te laten slagen, kan weg samen met het ongebruikte updaterecht.
- Volgorde van migraties (spec `template-update`): volg "Een template-update binnenhalen" in `docs/nieuwe-app.md`, de enige
  procedure, met per rode check (`check:migrations`, `check:snapshot`, `check-core`) wat te doen. Een open branch met een
  eigen migratie die ouder is dan een migratie op `main`, krijgt een nieuw tijdstempel.
- Eigen wijzigingenlijst (spec `release-versie`): de eerste update na `0.1.0` geeft één keer een conflict op `CHANGELOG.md`
  in de hoofdmap (de template vervangt het bestand, de app heeft het gewijzigd); houd de versie van de app. Daarna botst het
  niet meer; `docs/template-changelog.md` komt zonder conflict binnen.
- `GET /api/health` geeft nu ook `version` en soms `build` (spec `release-versie`): een eigen controle die het antwoord
  letterlijk met `{"ok":true}` vergelijkt, leest voortaan het veld `ok`. Een app die in `buildApp` (`src/api/app.ts`) haar
  config uitpakt in plaats van doorgeeft (`...config`), geeft `build` zelf door aan `createApp`.

## [0.1.0] - 2026-11-15

### Gewijzigd

- De serverkoppeling staat in core (spec `create-server`, ADR 0040): `runServer(config)` in `src/core/api/server.ts` leest de
  omgeving en koppelt mail, auth, readiness, de dev-login (alleen `APP_ENV=local`), de SPA (`WEB_DIR`), starten en stoppen
  (`composeServer` in `src/core/api/server/compose.ts`). `src/api/server.ts` bevat alleen nog wat van de app is; het gedrag van de
  draaiende server is gelijk. Een lintregel weigert `pingDatabase` en `closeDatabase` buiten `src/core/api/server.ts` en
  `src/core/api/db/**` (R-LAAG-06). Wat verandert voor een app: na de template-update vervangt de app haar `src/api/server.ts`
  door één aanroep, `await runServer({ appName, devLogin: { roles, seedAccounts }, invitationMail, loginRequiresMfa, createServices, buildApp })`
  (voorbeeld: `src/api/server.ts` van de template), met `runServer` als enige import uit core; eigen koppelcode in dat bestand
  vervalt. `src/api/app.ts`, `kit.ts`, `services.ts` en `login-policy.ts` blijven ongewijzigd.
- Rollen zijn een register van de app (spec `rollenregister`, ST-16): `src/shared/roles.ts` (`defineRoles`) en de tabel `app.roles`
  met de vlag `beheer`. De MFA-eis (`can()`, `app.is_mfa_admin()`, inlogbeleid) en de laatste-beheerder-regel hangen aan `beheer`,
  niet meer aan de naam `admin`; `user` en `admin` blijven vast. `ROLES` is weg uit `src/core/shared/can.ts`,
  `definePermissions(roles, tabel)` en `createDevLogin(steps, { roles, seedAccounts })` krijgen het register als argument,
  `withUser` geeft `role: string | null`, en `homeFor` neemt de actor (`/admin` voor wie `accounts:read` heeft). Een rol toevoegen
  of weghalen: `docs/gouden-pad.md`. Wat verandert voor een app: na de template-update `pnpm db:migrate` en deze app-bestanden
  bijwerken: `src/shared/roles.ts` (nieuw), `src/shared/permissions.ts`, `src/shared/contracts/accounts.ts` en `me.ts`,
  `src/api/kit.ts`, `src/api/app.ts`, `src/api/server.ts`, `src/api/login-policy.ts`, `src/api/routes/accounts.ts`,
  `src/api/dev/seed-accounts.ts` (nieuw: de seed-accounts verhuizen uit core), `src/web/copy/ui.ts`, `src/web/lib/session.ts`,
  `src/web/dev/role-switcher.tsx`, `src/web/dev/switch-role.ts` en `src/web/features/accounts/invite-dialog.tsx`; eigen tests
  met `definePermissions(tabel)`, `ROLES` of `Role` uit core volgen dezelfde vorm. Heeft de app een eigen CHECK op
  `public.user_roles.role` en rijen met een andere rol dan `user` of `admin`, dan stopt de migratie met "registreer eerst rol
  <naam>" en verandert er niets (bestaande rijen in `public.user_roles` blijven ongewijzigd). Nog geen app volgt deze template
  met eigen rollen; een pad om zo'n rol vóór deze migratie te registreren bestaat nog niet.

### Opgelost

- `hono` van 4.13.12 naar 4.13.16: vijf beveiligingsmeldingen (vier medium, één laag) maakten `osv-scanner` rood. De template gebruikt de
  standaardrouter met middleware op `*`, waar GHSA-h7mg-cq63-vhpq over gaat; `csrf()`, `validator('form')`, `mount()` en de
  `css`-helper van hono gebruikt de template niet. Wat verandert voor een app: na de template-update `pnpm install`.
- `@hono/node-server` van 2.1.3 naar 2.1.6: twee beveiligingsmeldingen van niveau medium (GHSA-jpvv-r467-5p4w, GHSA-qv5m-9pm6-hqp3) maakten
  `osv-scanner` rood. Wat verandert voor een app: na de template-update `pnpm install`.
- `pnpm check:snapshot` vergelijkt de twee commentaarregels met de versie van Postgres en pg_dump niet meer; een patchrelease van het
  Postgres-image maakte CI rood terwijl het schema gelijk was. Wat verandert voor een app: niets; de check vergelijkt het schema nog
  volledig.

### Verwijderd

- De effecttoets van het rolhek (ADR 0091): de toets achteraf op wat een Bash-commando van een subagent veranderde, de open
  lijst, de schaduwmodus voor de hoofdsessie, `pnpm rolhek:overnemen` en de controle op die lijst in de Stop-hook,
  `pnpm pr:verify` en `pnpm pr:merge`; ook de effecttellers in `pnpm meting`. De toets vooraf, het schrijfrecht per rol en de
  review van code-eigenaren blijven; `rails/hooks/effect.mjs` blijft als lege huls tot de aanroep uit `.claude/settings.json` is.
  Wat verandert voor een app: `generatoren` en `rolhekEffectHoofdsessie` in `.claude/gates.json` worden niet meer gelezen en
  mogen weg; de map `rolhek-effect` in de git-map heeft geen functie meer en mag weg; een schrijfactie van een subagent buiten
  zijn rol via een interpreter of eigen script valt lokaal niet meer op, alleen in de review van de PR.
- De CI-job `document-status` en de verplichte check met die naam (ADR 0089 punt 5): de review van code-eigenaren op GitHub bewaakt
  besluiten op ADR's, specs en beschermde paden. Wat verandert voor een app: draai na de template-update
  `scripts/github-ruleset.sh <owner>/<repo>`; anders wacht elke PR op een check die niet meer draait.
- De documentbewaking (ADR 0089 punt 5, spec templateregime AC-7): de scripts `check-document-status`, `lane`, `diff-guard`,
  `agent-merge`, `document-status-lokaal`, `functional-ui-status` en `adr-herzien` in `scripts/kit/`, de jobs `diff-guard` en
  `agent-merge` in `guard.yml`, de pre-push-stap `document-status`, en in `check-docs` de herzieningscheck en de archiefnaamregel.
  `pnpm pr:merge` doet geen inhoudstoets meer (omvang, bytes, binaire bestanden, job `agent-merge`, reviewcommentaar, kop van
  main in de PR, leerpuntreden) en houdt de modus `merge`, de head-SHA, de verplichte checks en een groene `main`.
  Wat verandert voor een app: draai na de template-update `pnpm exec lefthook install`; het blok `agentMerge` in
  `.claude/gates.json` wordt niet meer gelezen.

### Toegevoegd

- Gedeelde lijstquery-helpers (leerpunt #662, spec lijstpagina): `containsPattern()` (escape van `%`, `_` en `\` voor `ilike`) en
  `decodeListCursor()` (cursor decoderen, een gemanipuleerde cursor wordt `VALIDATION`, een bug in een sleutelschema niet) in
  `src/core/api/route/list-query.ts`; `src/api/routes/accounts.ts` gebruikt ze. De ESLint-rail `lijstquery` weigert in `src/api` een
  eigen kopie of een directe import van `decodeCursor`/`encodeCursor`; `new:resource` verwijst ernaar. Wat verandert voor een app: een
  lijstroute die deze helpers zelf had gekopieerd, vervangt ze door de import uit `#core/api/route/list-query.ts` (anders faalt `pnpm lint`).

- Agentlaag voor koppelingen (ST-15, spec koppeling-agentlaag): skill `nieuwe-koppeling` (indelen op zes kenmerken, stoppen
  bij een waarde zonder bouwsteen), sectie `koppelingen` in `node scripts/kit/feiten.mjs` (register van de app en per kenmerk
  welke waarden gebouwd zijn), kop "Koppeling" in het spec-template en een hoofdstuk in het gouden pad. Core:
  `integrationTraitCatalog()` en `integrations.defs`; het register bevriest kenmerken nu diep. Wat verandert voor een app: een
  nieuwe spec krijgt de kop "Koppeling" (zonder externe dienst "n.v.t. — reden"); verder niets te doen.

- Voorwaardelijk geregistreerde tests tellen als skip (leerpunt #410, spec voorwaardelijke-tests): krijgt een bestaand
  testbestand meer tests binnen `if`/`else`/`switch`/`catch`, na een vroege `return`/`throw`, na `&&`/`||`/`??` of een
  ternary, of `test` als waarde (`ok ? test : test.skip`), dan geeft `testChangeRisk` `skip` (rolhek en
  `check-document-status`: eigenaarakkoord). Lussen, nieuwe testbestanden en bestaande voorwaardelijke tests blijven vrij.
  Wat verandert voor een app: niets te doen; een suite die je achter een voorwaarde zet, vraagt nu akkoord zoals een skip.

- Bewaking zichtbaar (leerpunt #462, spec bewaking-zichtbaar): `node scripts/kit/feiten.mjs` meldt in een Claude
  Code-sessie op stderr `⚠ bewaking niet actief in deze sessie:` als de projecthooks niet draaien (geen recente meting van de
  meethook) of de Bash-sandbox niet afschermt (de map boven de repository is schrijfbaar), ook vóór een toolchainfout
  (`scripts/kit/bewaking.mjs`). Stdout en exitcode blijven gelijk. Wat verandert voor een app: niets te doen; een cloudsessie
  zonder hooks ziet nu dat rolhek en sandbox ontbreken.

- `document-status` lokaal bij `git push` (leerpunt #520, spec document-status-lokaal): de pre-push-hook draait dezelfde
  `scripts/kit/check-document-status.mjs` als de verplichte CI-check (`scripts/kit/document-status-lokaal.mjs`). Een spec die
  niet in een commit vóór de eerste code of test staat, blokkeert de push met de herstelroute; andere afkeuringen en een spec
  met `voorstel` in de verkeerde volgorde geven een waarschuwing. Alleen een push van de huidige branch op HEAD wordt getoetst;
  ontbrekende invoer (geen `origin/main`, detached HEAD) valt open. Wat verandert voor een app: niets te doen; `git push` toont dezelfde fout die CI anders pas later gaf.

- Check op conflictmarkers (leerpunt #495): `pnpm ratchet` (dus `gate:fast`, pre-push en CI) faalt strikt op een regel in
  een getrackt tekstbestand die in kolom 1 begint met `<<<<<<<` of `>>>>>>>`, of op `=======`/`|||||||` tussen zulke
  markers (`scripts/kit/conflictmarkers.mjs`). Een losse `=======` (setext-kop) en ingesprongen markers tellen niet. Wat
  verandert voor een app: een vergeten marker in Markdown, YAML of JSON wordt rood; wil een document markers tonen, spring
  ze dan in.

- Sleutelbudget per sortering (spec lijstpagina, leerpunt #444): `defineListSearch` vraagt verplicht `cursorKeys`, per
  sortering de maximale lengte van elk sleuteldeel na de sortering (`MAX_TIMESTAMP_LENGTH`, `MAX_ID_LENGTH` of een grens uit
  `limits.ts`), en gooit bij het laden als de cursor langer dan `MAX_CURSOR_LENGTH` kan worden. Routes maken de cursor met
  `search.encodeCursor(sort, parts)`. Wat verandert voor een app: elke eigen `defineListSearch` krijgt `cursorKeys` (typefout
  tot dan) en een eigen lijst-route gebruikt `search.encodeCursor` in plaats van de losse `encodeCursor`.

- Lintregel `rails/negatieve-tabel` en helper `expectNegativeTable` (`test/support/negative-table.ts`, leerpunt #401):
  een tabeltest die per rij onwaar eist (`test.each`/`it.each`/`describe.each`/`test.for`, ook als tagged template, met
  `toBe(false)`, `toBeFalsy()`, `not.toBe(true)` of `not.toBeTruthy()`) loopt via `expectNegativeTable({ base, check, cases })`. Die bewijst eerst dat de basis waar is en
  eist per rij dat de wijziging iets verandert, de uitkomst onwaar maakt en de basis zelf niet wijzigt. Bestaande tabellen
  staan in `eslint-suppressions.json`. Wat verandert voor een app: een nieuwe negatieve tabel wordt rood; geef een geldige
  basis en per rij één gewijzigde voorwaarde.

- Lintregel `rails/afwezigheid` en helper `expectAbsent` (`test/support/absence.ts`, leerpunt #402): een negatieve
  regex-assertie in een test (`.not.toMatch`, `expect.not.stringMatching`, `assert.doesNotMatch`) loopt via
  `expectAbsent(tekst, patroon, { recognizes, allows })`, die eerst bewijst dat het patroon elk voorbeeld herkent en geen
  toegestaan voorbeeld raakt. Bestaande gevallen staan in `eslint-suppressions.json`. Wat verandert voor een app: een
  nieuwe `.not.toMatch` in een test wordt rood; noem in `recognizes` elke vorm en taalvariant die in de bron kan staan.

- Meting die stuurt (ADR 0070, spec `meting-stuurt`): "let op" van `pnpm leespad` komt alleen uit het verschil met de basis
  (`git merge-base origin/main HEAD`; scenario bij 1 KB groei, eenheid nieuw boven of 1 KB erboven gegroeid), het leespad
  telt de voorgeschreven `feiten.mjs`-aanroepen en bij `nieuwe-feature` de padregels, `pnpm meting --trend` meldt alleen een
  echte stap (0,5 en 25 %), `ratchet` en `leespad` schrijven naar de samenvatting van de CI-job, en `check:roadmap` eist een
  herijkingsregel in `docs/roadmap-archief.md` als een PR een fase sluit. Bij een update: `feiten.mjs specs --json` is
  standaard `{ lijst, overig }` met alleen open specs (`--alle` geeft de volledige lijst, zoals vroeger), `adr` toont de tien
  nieuwste geaccepteerde, `fase` vijf items onder "Volgende" plus `overig`; "uit fase N" en `doorlopend` geven geen fase meer.

- `check-docs` regel 12 (leerpunt #393): onder "Hoe (geen norm)" in `.claude/rules/*.md` staat geen normwoord (`nooit`,
  `alleen`, `moet`, `altijd`, `verboden`, `verplicht`, `mag niet` en Engelse tegenhangers; codespans en codeblokken tellen
  niet). Wat verandert voor een app: een eigen rule met zo'n woord onder "Hoe" wordt rood; zet de norm met R-id in het
  regelboek, of beschrijf zonder normwoord.

- `gebouwd` na de merge (spec `docs/specs/gebouwd-na-merge.md`, ADR 0062 punt 4, leerpunt #314): `pnpm docs:status <spec>
  gebouwd --pr <n>` werkt ook als PR n al gemerged is, ook na een squash-merge. Bewijs: PR n ging naar `main` en de mergecommit ligt in main, de spec daarin
  ongewijzigd op `goedgekeurd`, de verplichte checks uit main vlak vóór de merge groen op de head van PR n, en een pad buiten
  `docs/` uit de spec dat PR n wijzigde. Een gemergde PR gaat niet meer via de route voor een open PR.

- Cataloguschecks voor databasehandelingen (`db/tests/schrijfbaarheid.sql`, spec `database-schrijfbaarheid`, leerpunt
  #328): `pnpm test:db` ontdekt verplichte insertvelden zonder beschikbare waarde en ontbrekende leespolicies bij
  deletes door `app_definer`. Uitgevoerde insert- en deleteprobes bewijzen triggerbronnen, rijzichtbaarheid en het
  bewaren van beschermde rijen; de checks wijzigen geen productierechten of migraties.

- Spec en bouw in één PR (ADR 0062, spec `docs/specs/spec-en-bouw-in-een-pr.md`): de feature-lane is de standaard voor
  volledig werk, met een of meer specs, code, tests en docs. Alleen kritiek werk (ADR's, auth en gegevensisolatie, de
  bewaking zelf, ook `rails/hooks/**`; `kritiekPad` in `scripts/kit/lane.mjs`) gaat eerst in een besluit-PR. Elke spec krijgt een spec-review en
  staat in een commit vóór de eerste code. `status: gebouwd # #<deze PR>` mag in de PR zelf, zonder statuscommit achteraf
  (leerpunt #314). `document-status` wordt een verplichte check in `scripts/github-ruleset.sh`: de eigenaar past de
  ruleset na de merge toe.

- `pnpm check:app-init` (spec `docs/specs/app-init-proef.md`, leerpunt #334; sinds ADR 0073 opgegaan in
  `check:new-resource`, zie "Gewijzigd"): draait `app:init` op een tijdelijke kopie en daarna de
  snelle suite; verplichte CI-check (`requiredChecks`, `scripts/github-ruleset.sh`: de eigenaar past de ruleset na de merge toe). De
  kopie-, opruim- en git-env-logica van `check:new-resource` staat nu in `scripts/kit/proef-kopie.mjs`.
  
- Ubuntu 26.04 is naast 24.04 ondersteund (#318). `scripts/doctor.sh` controleert de versie uit `/etc/os-release`
  en faalt bij een andere; het playbook (`docs/nieuwe-app.md`) zegt dan: stoppen en de eigenaar vragen.

- Reviewer in Modus UX (spec `docs/specs/ontwerp-overnemen.md`, deel 5b): bij een diff in de UI of `docs/ontwerp/`
  bekijkt de reviewer, nog steeds alleen lezend, de UX-screenshots op 375 en 1280 px en toetst hij hiërarchie, ritme,
  consistentie, staten, 44 px, focus, tekst en de referentie uit `docs/ontwerp/<bron>.md`. Screenshots maakt een e2e met
  `uxScreenshot(page, testInfo, naam)` uit `e2e/support/ux.ts` (skill `nieuw-scherm`, stap 5).

- Ontwerp overnemen (spec `docs/specs/ontwerp-overnemen.md`, deel 5a): skill `ontwerp-overnemen` vertaalt een
  referentie (HTML-bestand, URL, afbeelding of niets) naar semantische tokens in `theme.css`, een mappingdocument
  `docs/ontwerp/<bron>.md` (sjabloon `docs/ontwerp/_template.md`) en variantvoorstellen. Het meetscript
  `node scripts/kit/ontwerp-meten.mjs <bron> --naam <naam> [--js] [--uit <map>]` maakt screenshots op 375 en 1280 px
  en `stijlen.json` (kleuren in `oklch`, maten in `rem`) in een door git genegeerde map; JavaScript staat standaard uit en
  externe verzoeken worden geblokkeerd. Lettertypen worden zelf gehost als woff2 met licentie (`docs/ui-kit-basics.md`).

- Tokens vindbaar (deel 3c): `node scripts/kit/feiten.mjs tokens` (ook `--json`) toont per groep (kleur, typografie,
  dichtheid, lagen, beweging) klasse, standaard, app-waarde uit `theme.css` en `bestand:regel`; onbekende namen in
  `theme.css` staan onder `onbekend`. Op `/design-system` staat de sectie "Tokens" met de nieuwe catalogus-componenten
  `TokenSwatch` en `TypeSample` (`src/web/ui`, alleen voor de catalogus).

- Semantische tokens voor typografie en dichtheid (spec `docs/specs/semantische-tokens.md`, deel 3a): lettertype,
  tekstschaal, gewicht, `--density-space` en `--density-control` in `semantic.css`, te overschrijven in `theme.css`
  (`docs/ui-kit-basics.md`, "Thema en tokens"). `--control-h` blijft minstens 44 px. Bij een update: `text-xs`,
  `text-3xl` en groter, `font-bold`, `font-light`, `font-thin` en `font-serif` bestaan niet meer; vervang eigen gebruik.

- Semantische tokens voor status, lagen en beweging (deel 3b): `--success`/`--warning` met voorgrond, `--layer-*`
  (`z-sticky` … `z-toast`) en `--motion-*` (`duration-fast`/`-normal`, `ease-standard`/`-out`); `StatusBadge` en
  `Notice` krijgen de tonen `success` en `warning` (`docs/ui-kit-basics.md`, "Thema en tokens"). Bij een update:
  `ease-in` en `ease-in-out` bestaan niet meer; vervang kale `z-<getal>`/`duration-<getal>` door de tokens.

- Rail `rails/klassen` (spec `docs/specs/klassenrail.md`): in `src/web/features` en `src/web/routes` is `className` een
  gewone string met alleen layout-utilities; kleur, typografie, arbitrary values, `!`, `dark:` en `style` geven een
  lintfout die naar `Text`/`Heading`/`Stack`/`Inline` verwijst. Bij een update: verplaats eigen stijlklassen uit
  schermen naar een component of variant in `src/web/ui`.

- Typografie- en layoutcomponenten `Text`, `Heading`, `Stack` en `Inline` in de kit (spec
  `docs/specs/typografie-en-layout.md`, gebruik in `docs/ui-kit-basics.md`). `Section` gebruikt `Heading`; de sessietabel
  en de accountlijst halen hun typografie nu uit `Text` in plaats van utility-klassen.

- Ontwikkelgemakken in de werkstraat: SessionStart toont op een featurebranch de open PR met checks en reviewstatus;
  de Stop-hook herinnert één keer aan docs-drift; na een bewerkte migratie volgt de hint `pnpm db:generate`; pre-push
  waarschuwt bij een achterstand op `origin/main`; een commit-msg-hook dwingt conventional commits af; Claude Code geeft een
  melding als het wacht (Notification-hook; WSL2 via `powershell.exe`, anders `notify-send`; uit met `KIT_MELDING=uit`) en
  krijgt een statusregel (framework §8, `rails/hooks/lib/{werkstraat,melding,statusregel}.mjs`). Bij een update: draai
  `pnpm exec lefthook install` voor de commit-msg-hook.
- Leerlus van app naar template (ADR 0059, spec `docs/specs/leerlus.md`): een generieke les uit een app gaat als issue met
  label `leerpunt` naar de template-repo, via het formulier `.github/ISSUE_TEMPLATE/leerpunt.yml` en de leerpuntstap in de
  skill `opleveren` (Opruimen stap 8). De reviewer markeert per blokkerende bevinding `Leerpunt: ja (<soort>)` of `nee`.
  Het rolhek laat de hoofdsessie `gh issue create` zonder vraag alleen doen naar `onderhoud.repository` met precies één
  `--label leerpunt` (anders ask); subagents krijgen deny op schrijvende `gh issue`-opdrachten. De eigenaar maakt het
  label aan en triageert. Het rolhek leest het gh-subcommando zoals gh zelf (optiewaarden overgeslagen): `gh issue new`
  telt als `create`, en leesopdrachten als `gh issue list --search create` krijgen geen deny meer.

- Browser-smoke van de productie-SPA: de CI-job `image` opent `/` en `/admin/accounts` uit de gebouwde image in Chromium,
  zonder database. Dat bewijst dat de bundel laadt en dat router en foutscherm renderen; de smoke faalt op een
  CSP-schending, een ongevangen JS-fout, een mislukte asset of een `console.error` buiten mislukte `/api/`-requests en
  de door de ErrorBoundary gevangen serverfout (`ApiError` met status ≥ 500).
  Een crash in een specifiek scherm (bv. login) valt erbuiten (`e2e/prod-spa.smoke.spec.ts`,
  `playwright.smoke.config.ts`). Lokaal met `SMOKE_BROWSER=1 scripts/check-image.sh <image>` na `pnpm install`; zonder die
  variabele doet het script hetzelfde als voorheen. De gewone e2e (`playwright.config.ts`) slaat `*.smoke.spec.ts` over.
  De smoke-container leest alleen een tijdelijke projectie van smokebronnen en configuratie, met dependencies apart
  alleen-lezen. Privébestanden en Git-metadata blijven erbuiten; symlinkbronnen worden geweigerd en de projectie wordt
  ook bij fouten opgeruimd (`docs/operations/runner-invoer.md`).

- DateInput behoudt de native kalender als `showPicker` ontbreekt of wordt geweigerd. De extra kalenderknop verschijnt
  bij een beschikbare showPicker-functie; een geweigerde aanroep herstelt de native indicator en behoudt waarde en focus.

- De snelle gate laat lint en tests bij weinig geheugen na elkaar draaien. Alle bestaande controles en
  faalvoorwaarden blijven gelden; met voldoende geheugen blijven de drie parallelle banen beschikbaar.
  Weinig is minder dan 6 GiB beschikbaar, op macOS een host met hooguit 8 GiB;
  `GATE_WEINIG_GEHEUGEN=1|0` beslist voor de host (`scripts/kit/geheugen.mjs`).
- Dezelfde geheugengrens begrenst browserworkers tot één bij weinig ruimte; anders de helft van de CPU's, hooguit vier.
  Een runner met 4 vCPU draait daardoor twee in plaats van vier workers.
  De volledige e2e-suite, toegankelijkheidscontroles en time-outs blijven gelden.

- De Stop-feedback van de developer controleert ook code die de branch al heeft gecommit (schone werkmap), respecteert
  `stop_hook_active` en toont per rode controle een eigen deel van de uitvoer (`rails/hooks/lib/werkstraat.mjs`).
- `check-docs` vangt een open vraag ook met `⚠️`, in hoofdletters en zonder opsommingsteken, en weigert een
  `.md`-bestand in `docs/adr/` dat niet `NNNN-slug.md` heet (README.md en `_`-sjablonen uitgezonderd). Bij een update:
  hernoem een afwijkend ADR-bestand.

- De feitenopdracht laadt de UI-catalogus alleen wanneer componentinformatie wordt gevraagd. Gerichte vragen over
  gates, ADR's, specs, migraties, routes, permissies, foutcodes en fase starten zonder de TypeScript-compiler te laden.

- De SQL-feature-lane laat alleen één migratie met één owner-tabel volgens het generatorpatroon toe. Owner-policies,
  ENABLE/FORCE RLS en grants worden expliciet gecontroleerd; quoted objectnamen, brede schrijfgrants, meerdere tabellen
  en ongeldige retentionvolgordes gaan naar de framework-lane. Afwijkende SQL blijft mogelijk via de bestaande zwaardere
  reviewroute (`scripts/kit/lane.mjs`, `docs/operations/agent-doorloop.md`).

- `check-core` weigert een oudere core via een vertrouwde template- of app-main-merge, ook bij omgedraaide ouders.
  Git-geschiedenis bepaalt welke templateversies al geïmporteerd zijn; er komt geen extra versieregister bij.
  Een geldige nieuwere update en een merge zonder core-wijziging blijven toegestaan (`scripts/kit/check-core.mjs`).

- Het rolhek weigert PR-creatie en schrijvende GitHub-API-opdrachten door subagents. Brede formattering vraagt
  expliciet eigenaarakkoord via de hoofdsessie; de automatische toestemming voor `pnpm format` is verwijderd.
  De Git-padcontrole herkent `--target-directory` en weigert ondoorzichtige refmutaties via `git update-ref --stdin`.
  Voor elke rol zijn ook `env -S`, git-aliassen met `!` of via `--config-env`, xargs/find `-exec` met `gh` en
  `pr merge` zonder herkenbaar `gh` dicht (`rails/hooks/lib/rolhek.mjs:516`, `:589`, `:779`, `:985`). Gebruik
  `git commit -F <bestand>` en `gh pr create --body-file <bestand>` in plaats van `$(…)`/heredoc in het bericht.
  Ook dicht: `env -S` na optiewaarden (`-u NAAM`, `-C MAP`) of in een cluster (`-vS`), `pr review … --approve` zonder
  herkenbaar `gh`, en xargs/find `-exec` met een omhulsel (`env`, `nice`, `timeout` …), een shell of `git`. Een argument
  met `pr merge` (ook `grep 'pr merge'`) weigert het rolhek nu ook voor de hoofdsessie; gebruik `-F`/`--body-file`.
  Met een los `gh` in de tekst is `pr review` voor elke rol dicht, ook zonder `--approve` en achter een omhulsel
  (`env -i gh pr review …`, `setsid`, `timeout`); `-a` telt ook vooraan een cluster (`-ab`, `-aF`). Nog open voor de
  hoofdsessie: omhulsels met opties vóór gh (label, `@file`, `gh alias`) en xargs-optiewaarden (`docs/roadmap.md`).
  Een leeg woord vóór de gh-groep (`gh "" api …`) verbergt het subcommando niet meer (`rails/hooks/lib/rolhek.mjs:1269`).

- Het roadmaparchief valt onder de beschermde gate-paden en CODEOWNERS, ook bij verwijderen of weg-hernoemen.

- Documentcontroles bewaken ADR-nummers in actieve bestanden, archief en verwijdergeschiedenis, ook als main sinds het
  aftakken verderging. De historische dubbele 0039 geeft geen vrijstelling voor nieuwe dubbelen. Vervangingsketens mogen
  geen cycli bevatten; de besluit-lane valideert het volledige besluitregister. Genummerde open vragen en onjuiste
  bronvoorbeelden blokkeren nu eveneens een goedgekeurde spec.

- De initialisatietests controleren ook de echte README, CHANGELOG, appnamen, CODEOWNERS en gateconfiguratie. De proef
  blijft werken na initialisatie van de checkout en detecteert incompatibele wijzigingen aan de template-invoer.

- De resourcegenerator vraagt ook een tweede create-sample voor echte cursorpaginering. De securitysuite weigert een
  ontbrekend sample en gelijke create-ID's. Resourcemetadata kiest de toegestane rol voor A en B, inclusief admin met MFA.
  Bij een update: geef elke regel in `test/security/resources.ts` een `sample.createTweede` (anders is `pnpm test:db`
  rood) en een `rol` als de resource niet voor `user` is (standaard `user`).

- De componentskill verwijst naar de verplichte catalogusdekking voor alle componenten en eindige varianten. De oude
  aanwijzing om een uitzondering in het controlescript te maken is verwijderd; die mogelijkheid bestaat niet.

- De testrunner ziet een tijdelijke selectie van bronbestanden in plaats van de hele werkmap. Privébestanden en
  Git-metadata blijven erbuiten; symlinkomwegen worden geweigerd. Worktrees krijgen ieder een eigen testprojectnaam.

- `withUser()` onderscheidt bevestigde commit, bevestigde rollback en onbekende uitkomst via de optionele
  `onTransactionOutcome`. Bij een verloren COMMIT-bevestiging wordt de verbinding vernietigd en draait route-cleanup
  geen gecommitteerde gegevens terug. Alleen bevestigde rollback staat compensatie toe, ook voor laat geregistreerde
  acties. Herstel en de gevolgen voor eigen `WithUser`-implementaties staan in `docs/operations/transactie-uitkomsten.md`.

- Ook idle database- en readiness-poolfouten gebruiken de veilige logmetadata. SQL, persoonsgegevens, detail en cause
  worden niet meer uit het foutbericht overgenomen; SQLSTATE en de vaste waarschuwing blijven bruikbaar. Een logfout
  beëindigt het proces niet.

- Optionele MFA-inschrijving binnen een bestaande sessie ververst de laatste-loginhistorie niet. De eerste verplichte
  MFA-inschrijving van een beheerder blijft zijn login voltooien.

- Het spec-skelet van `pnpm new:resource` volgt `docs/specs/_template.md`: sectie "Kopieer de vorm van" (verwijzing naar `src/api/routes/accounts.ts`) en een `OV-1 ⚠ open`-regel onder "Open vragen", zodat een gegenereerd voorstel niet ongemerkt als besluit kan doorgaan (`scripts/kit/templates/spec.md.tmpl`). De status blijft `voorstel`.

- Het rolhek berekent het runnervertrouwen (`trustedRunner`, enkele git-aanroepen) alleen nog wanneer een Bash-opdracht een automatische runner is, en hoogstens eens per hookaanroep; de beslissing blijft fail-closed (`rails/hooks/rolhek.mjs`, `rails/hooks/lib/rolhek.mjs`).

- De skill `security-review` draait als aparte, read-only `reviewer`-subagent (`context: fork`, `agent: reviewer`; read-only via de toolslijst van de agent en het rolhek) en heeft extra controlepunten voor MFA en sessiesterkte, IDOR, auditregels, rate limits en tokenflows (`.claude/skills/security-review/SKILL.md`, `test/rails/security-review-skill.test.ts`).

- Onverwachte fouten in `createApp` en de route-cleanup worden gelogd via `logUnexpectedError()` (`src/core/api/http/safe-error-log.ts`) met alleen requestId, route, errorClass, code en label.
  Het foutobject zelf (message, SQL, parameters, detail, stack, cause) gaat niet meer naar de log; zie framework §6.
  Voor een app: de logregel op stderr heeft een nieuwe vorm, wie op het foutbericht zocht vindt dat niet meer; zoek op requestId.
  Niet gedekt: de eigen foutlog van Better Auth onder `/api/auth/*`.

- CI-bewijs controleert bij CodeQL ook de afzonderlijke resultaatcheck van GitHub Advanced Security op dezelfde commit.
  Een geslaagde analysejob met een bevinding, of een nog ontbrekend resultaat, wordt niet meer als groen oplever- of bouwbewijs geaccepteerd.

- Functionele UI-wijzigingen aan bestaande componenten in de template kunnen met `scope: functionele-ui` in hun
  mini-spec, code, tests en gebruiksdocs in één PR (ADR 0056). Geen voorafgaand broncodemandaat; groene checks en
  eigenaarreview blijven vereist. Andere core, auth, dependencies, agentinstructies en bewaking houden hun bestaande route.

- Spec-discipline: `check-docs` weigert een lijstitem met `⚠ open` in "Open vragen" (ook een kop als "Open vragen voor de eigenaar") van een goedgekeurde of gebouwde spec (`docs:<spec>:open-vraag`) en een niet-bestaand pad (een `:regel` of `:van-tot` erachter telt niet mee) in "Kopieer de vorm van" bij voorstel of goedgekeurd (`docs:<spec>:vorm`; `scripts/kit/check-docs.mjs`). Beide secties staan in `_template.md` en `_mini.md` (geen verplichte mini-kop); de architect en de spec-skill hebben een afsluitcheck, de reviewer een spec-review-modus vóór de besluit-PR, of bij een mini-spec vóór het bouwen (framework §8 stap 1); de afsluitcheck draait `pnpm ratchet`, en `opleveren` sluit af met de vraag wat sjabloon, gouden pad of een check moet leren. Bij een update: vervang in eigen specs `⚠ open` door een besluit of aanbeveling vóór `goedgekeurd`.

- Laatste volledig geslaagde login in de accountlijst en afzonderlijk deactiveren/activeren naast blokkeren/deblokkeren
  (ADR 0052). Beide maatregelen behouden gegevens, trekken toegang direct in en zijn onafhankelijk omkeerbaar.
  Herstel maakt oude sessies en MFA-challenges niet opnieuw geldig; de laatste bruikbare beheerder blijft beschermd.

- Generieke securitysuite (spec `docs/specs/security-suite.md`): `test/security/` controleert elke route uit het register (rechten per rol, foutvorm) en elke owner-tabel uit `test/security/resources.ts` (A-tegen-B, spoof), en `db/tests/security.sql` legt C1–C3 vast voor elke tabel en policy; draait in `pnpm test:db`. `pnpm new:resource` drukt voortaan de declaratie voor `test/security/resources.ts` af, met de samples als `INVULLEN` (`scripts/kit/new-resource.mjs`). Bij een update: declareer elke eigen route en owner-tabel in `test/security/resources.ts`, anders is `pnpm test:db` rood.
- Op het inlogscherm kan de gebruiker het wachtwoord tonen en weer afschermen met een toegankelijke toggle. De ingevoerde waarde blijft behouden; na opnieuw laden is het veld weer afgeschermd (`src/web/features/login/login-page.tsx`, `docs/ui-input-utilities.md`).
- Bewaarcatalogus `app.retention` met `app.retention_cutoff()` (migratie `20261019120000_retention.sql`): elke tabel in `public` en `app` krijgt een termijn, een invariant bewaakt dat. Verlopen regels in `app.audit_log` (ouder dan 1 jaar) en `app.rate_limits` mogen door `app_definer` worden verwijderd; update en truncate op de audit log blijven geweigerd. Bij een update: een nieuwe eigen tabel heeft een rij in `app.retention` nodig.
- `pnpm new:resource` registreert voortaan de nieuwe tabel in de bewaarcatalogus `app.retention` (migratie-template); de feature-lane laat die rij en de tijdelijke FORCE-toggle toe (de laatste toggle moet `force` zijn). Bij een update: bestaande eigen migraties van nieuwe tabellen hebben een rij in `app.retention` nodig (zie `scripts/kit/templates/migratie.sql.tmpl`).
- De schemagenerator (`pnpm db:generate`) ondersteunt nu ook de kolomtypes `regclass` (als `text`) en `interval`; andere onbekende types blijven falen (`scripts/db/schema-source.mjs`).
- **Eigen job `document-status` in `guard.yml` (ADR 0031 PR 2, besluit 1).** `check-document-status` draait niet meer als stap van `diff-guard` maar als aparte job met een eigen naam in de checklijst en een `::error title=document-status::`-annotatie; `NIET_VERPLICHT` in `test/scripts/github-ruleset.test.ts` bevat de nieuwe job en `test/scripts/guard-workflow.test.ts` bewaakt de veiligheidsstappen van beide jobs. `document-status` staat in `requiredChecks` (`.claude/decisions.json`), zodat `pnpm pr:verify` een rode documentstatus ziet; de eigenaar toonde met `gh api` aan dat de check-run van `pull_request_target` op de head-SHA van de PR staat met app-id 15368 (PR #202: `2f4388b`). Het bouwbewijs eist daardoor ook `document-status` op de bron-SHA (ADR 0031, "Gevolg voor gebouwd").
- **Feature-lane en mini-spec (ADR 0029 punt 1–3, 5 en 7).** `docs/specs/_mini.md` is het korte sjabloon voor een route, permissie of nieuwe tabel (`sjabloon: mini`); `check-docs` eist de vaste koppen (`docs:<spec>:sjabloon`). `check-document-status` accepteert een statusovergang in de PR zelf alleen in een herkende lane (`scripts/kit/lane.mjs`: mini-spec zonder `src/core`, `voorReview`-paden, ADR of gewijzigde bestaande test/migratie (bereik ruimer dan de letter van punt 6: docs, CHANGELOG en het schema-snapshot mogen meewijzigen), of een besluit met hooguit zijn record) en als de statuscommit alleen statusregels wijzigt, er geen inhoud na de status komt en de committer GitHub web-flow is. Een nieuwe migratie moet een nieuwe tabel zijn (`migratieOvertreding`), een hernoemde spec met een eigenaarstatus op main telt niet als nieuw, en het record in de framework-lane mag alleen het eigen record zijn. Elk ander geval blijft de strenge route (record op main). Uitleg in `docs/operations/agent-doorloop.md`.
- **Onderhoudsmodus voor templatewerk (ADR 0033 punt 2–4).** `.claude/gates.json` krijgt `onderhoud: { "repository": "BramLambertJansen/template" }` en `altijdVragen`. Is `origin` die repository (hoofdletterongevoelig) en komt de configuratie uit de vertrouwde basis, dan is een `voorReview`-pad voor hoofdsessie en developer alleen een melding ("noem het in de PR"), behalve `altijdVragen` (`.github/**`, `.claude/hooks/**`, `.claude/settings.json`, `.claude/gates.json`, `.claude/decisions.json`, `package.json`, `pnpm-lock.yaml`). De Edit-regels in `ask` van `.claude/settings.json` zijn nu precies `altijdVragen` (`check-docs` bewaakt dat, en de vorm van `onderhoud`); buiten de modus vraagt het rolhek zelf op `voorReview`. **Vertrouwde basis uit het anker:** binnen een hook lezen het rolhek, het register en de runnercheck hun configuratie uit het anker van de stub-lader (`RAILS_ANKER`), met hashcontrole van commit, trees en blob (`rails/hooks/lib/objecten.mjs`); een omgebogen lokale `origin/main` telt niet meer, en zonder gecontroleerde `.claude/gates.json` faalt het rolhek dicht. Wat verandert voor een app: niets aan de strengheid (andere `origin`, dus geen onderhoudsmodus); zonder prompt-regels op de meeste `voorReview`-paden vraagt het rolhek daar zelf. **Nieuw voor elke rol:** Schrijven in een `.git`-map (remote-URL, refs, objecten) met Edit/Write of met Bash (`sed -i`, redirect, `cp`, `tee`, `dd`, `mv`, `rm`, `ln`) is altijd een deny, ook in de onderhoudsmodus (`test/hooks/rolhek-git-map.test.ts`). `pnpm app:init` haalt `onderhoud` uit `.claude/gates.json` van een nieuwe app en weigert als die regel niet meer te vinden is. De vormcheck van `onderhoud` staat op één plek (`onderhoudVan` in `rails/hooks/lib/rolhek.mjs`, ook gebruikt door `check-docs`). Wat de eigenaar moet doen: niets.

- Gedeelde Claude Code-instellingen: `acceptEdits` als standaardmodus en vooraf toegestane snelle checks, featurebranch-pushes en GitHub-commando's (`.claude/settings.json:4`, ADR 0034). Overgenomen uit eigenaarcommit `4d6c0ab` op de actuele `main`.

- **Hooks draaien van `main` (ADR 0033 punt 1).** De hookbroncode verhuist van `.claude/hooks/` naar `rails/hooks/` (entry's en `lib/`); `.claude/hooks/{rolhek,werkstraat,meting}.mjs` zijn stubs die via `.claude/hooks/laden.mjs` de versie van `main` op de remote draaien. Het anker (`git ls-remote origin refs/heads/main`, ververst bij de start van een sessie) en de cache per tree-oid staan in `.claude/hooks/.cache/` (genegeerd door git, onschrijfbaar voor de sandbox); de cache wordt vóór elke run tegen de blob-hashes gecontroleerd en git draait zonder replace-objecten. Een hookwijziging op een branch werkt pas na de merge; een omgebogen lokale `origin/main` telt niet. Rolhek en werkstraat falen dicht, de meethook open. `rails/**` is een gate- en `voorReview`-pad (CODEOWNERS, `ask`, `*secret*`-leesweigering); scripts en tests importeren uit `rails/hooks/lib/`. Wat verandert voor een app: na de template-merge draait de app de hooks van zijn eigen remote `main`; eigen aanpassingen in `.claude/hooks/lib/` verhuizen mee naar `rails/hooks/lib/`. Wat de eigenaar moet doen: niets; de eerste sessie na de merge legt het anker vast (netwerk nodig).

- Minder prompts op gate-paden (ADR 0029 punt 8, 9 en 18): `.claude/gates.json` kent `voorReview`, de gates met effect vóór review (scripts, CI, hooks, instructies, dependencies, omgeving, check-configs). Alleen daar vraagt het rolhek de hoofdsessie en weigert het de developer; op een ander gate-pad (`docs/adr/`, `docs/roadmap.md`, `src/core/` in de template, `src/api/{kit,server,env}.ts`, `deploy/`, …) meldt het "noem het in de PR". De Edit-regels in `ask` zijn gelijk aan `voorReview` (`check-docs`); CODEOWNERS blijft `gates` + `jsonGates`. `src/api/app.ts` en `src/shared/permissions.ts` zijn geen gate meer; `pnpm new:resource` schrijft ze zelf. Het rolhek leest de lijst uit origin/main, dus de versoepeling werkt pas na de merge. Wat verandert voor een app: minder prompts; een nieuwe permissie of route ziet de eigenaar in het risico-overzicht van de diff-guard.
- Leesbare preflight voor een sessie zonder toolchain: `node scripts/kit/feiten.mjs` (en daarmee de SessionStart-hook) meldt één regel `✗ toolchain ontbreekt: …` als Node buiten de versie uit `mise.toml` valt of de install onvolledig is (`node_modules/.modules.yaml` of `typescript` ontbreekt), in plaats van een stacktrace (`scripts/kit/toolchain.mjs`). `scripts/cloud-setup.sh` geeft bij een mislukte netwerkstap (curl van mise, `mise install`, `pnpm install`) een diagnose (netwerktoegang Trusted, proxy). `docs/ENVIRONMENT.md` beschrijft de vereisten aan het begin van een sessie, de schrijfgrens van de Bash-sandbox op `.claude/` en de opgelegde branchnaam. Wat verandert voor een app: niets.
- Omgeving vastgelegd in code: `scripts/cloud-setup.sh` installeert nu ook `bubblewrap` en `socat` (idempotent, nodig voor de Bash-sandbox) en `docs/ENVIRONMENT.md` beschrijft de opzet. Het omgevingsscript hoeft alleen `bash scripts/cloud-setup.sh` te zijn. Wat verandert voor een app: niets. Wat de eigenaar moet doen: het setup-script van de omgeving vervangen door die ene regel.
- Snellere beslisroute (ADR 0029, geaccepteerd; vervangt ADR 0023): principes P1–P7 (ADR 0029; P1, P3, P4 en P6 kort in `docs/framework.md` §1), ADR-drempel A1–A4, mini-spec en feature-lane als besluit; de roadmap heeft de structuur Nu/Volgende/Geparkeerd, afgedwongen door `check:roadmap` (#162, #164). Inventaris tegen de principes: `docs/reviews/2026-10-15-principes-inventaris.md` (#158–#161).
- `check:roadmap` blokkeert vinkjes en gebouwde specs zonder bewijs (#127).
- Auditlog van beheeracties (ADR 0021, spec `audit-log`): tabel `app.audit_log` met guard-trigger, schrijvers `app.audit` en `app.audit_account_action`, `ctx.audit` en de `requestId` van de server in `withUser()`; uitnodigen, opnieuw uitnodigen, rolwijziging en blokkeren schrijven een regel (#128).
- UI-kit: Checkbox, RadioGroup, Textarea, StatusBadge, EmptyState, `busy` op Button en DropdownMenu en bijbehorende formuliervelden (#145); catalogusvoorbeelden die vindbaar en inspecteerbaar zijn, met staatvoorbeelden (#146); doorzoekbare Combobox, Accordion, List en DescriptionList (#150).

- Risico-overzicht in `diff-guard` (nieuwe, gewijzigde of hernoemde migraties, permissiesleutels, nieuwe dependencies, nieuwe routes op method en path of contract en elke tekstwijziging in een contractbestand onder `src/shared/contracts/**` (elk bestandstype, ook alleen commentaar, opmaak of witruimte; alleen een byte-identiek bestand geeft niets) met de `permission:`-regels uit de ruwe tekst, oud → nieuw waar eenduidig, anders "controleer permissie met de hand"; grenzen: verwijderde bestanden, hernoeming uit `contracts/` (een hernoeming naar `contracts/` telt als nieuw), `*.spec.*`-bestanden en permissiewaarden uit een bestand buiten `src/shared/contracts/**`; puur tekstueel); `check-docs` controleert AC-traceerbaarheid van gebouwde specs; de meethook slaat de modus op en `pnpm meting` toont prompts per modus; `check:roadmap` R1 telt ook ingesprongen open items.

- Meten per sessie en branch (ADR 0029 punt 12): meethook `.claude/hooks/meting.mjs` (observe-only, fail-open, alleen tellingen en sleutels in `<git common dir>/agent-meting/` of `METING_DIR`; buiten een repo niets) op de permissie-, tool-, prompt- en stop-events in `.claude/settings.json` (rij in `docs/framework.md` §8), en `pnpm meting` (`scripts/kit/meting.mjs`, `--json`, `--sessie`, `--branch`) met prompts per pad of commandoprefix, weigeringen, beurten, eigenaarberichten, pushes en CI-rondes (`gh run list` per branch, `METING_GH`/`METING_GH_TIMEOUT_MS`; bij een fout `onbekend`).

- Strikte ADR-statusregel (ADR 0031 besluit 4): `document-status` faalt als een nieuwe of gewijzigde ADR-statusregel achter de statuswaarde iets anders draagt dan `(JJJJ-MM-DD)`, `#<nr>` of een link `[NNNN]` met doel `NNNN-<slug>.md` naar een bestaand ADR (`statusregelOvertreding` in `.claude/hooks/lib/document-state.mjs`). Ongewijzigde regels op main blijven geldig; specs vallen erbuiten. Wat verandert voor een app: een eigen ADR met vrije tekst op een nieuwe statusregel wordt rood; zet die tekst in de body.
- Overgangstekst in `diff-guard` (ADR 0031, PR 1): de samenvatting bij uitslag `overgang` legt uit dat label en review niet gevraagd worden en de eigenaar zelf merget; nieuwe sectie "Gate-PR in de overgang" in `docs/operations/agent-doorloop.md`.

- Skill `opleveren` (ADR 0030, PR 1): CI-lus tot groen met `pnpm pr:verify <nr> --watch` en vaste stopgronden, en opruimen na de merge (`main` fast-forward, lokale en remote branch weg). Het rolhek weigert `git branch -d/-D` van `main`. De merge blijft bij de eigenaar; een agent-modus volgt in PR 2.

- Taakmandaat-vervolg (spec `taakmandaat-vervolg`): binnen een taakmandaat mag alleen het vinkje van het roadmap-item van de eigen spec meewijzigen, `pnpm docs:status <spec> gebouwd --pr <nummer> --roadmap` zet status en vinkje samen, een spec naar `gebouwd` heeft één bewijsvorm (`status: gebouwd # #<PR>; gevalideerd: <sha>`) en `scripts/runner.sh` weigert genegeerde en onveilige hostpaden.

- Taakgebonden frameworkontwikkeling en bewijsgebonden ADR/spec-statusadministratie (ADR 0027), met controle vanuit main. De agent verzorgt veilige runnerchecks, verzamelt CI-bewijs en kan documentatie-PR's administratief markeren; inhoudelijke besluiten en merge blijven van de eigenaar.

- `check-docs` weigert twee ADR's met hetzelfde nummer. De ADR over de volledige UI-catalogus is hernummerd naar 0028 (ADR 0027 is het taakmandaat). `PageHeader` heeft een eigen `preview`-prop naast `documentTitle`.

- Een React-webapp en Hono-API met een aparte core- en app-laag.
- Inloggen, uitnodigingen en tweestapsverificatie met Better Auth. Beheerders kunnen accounts bekijken, rollen wijzigen en uitnodigingen opnieuw versturen.
- Postgres-migraties, row-level security en tests voor datatoegang.
- Een UI-kit met componentcatalogus, formulieren, bevestigingsdialogen en toegankelijke navigatie.
- Een lokale omgeving met Postgres en Mailpit, installatie- en diagnosecommando's en demoaccounts.
- Een resourcegenerator die eerst een featurespec maakt en na goedkeuring een implementatieskelet. De handlers moeten nog worden ingevuld. De gegenereerde lijst heeft zoeken en sorteren in de URL.
- Een setup-playbook en hernoemscript voor nieuwe apps. Template-updates gebruiken merge-commits om de geschiedenis te behouden.
- Requestlogging, health- en readinessroutes, gecontroleerd stoppen en een containerimage voor de webapp en API.
- Controles voor codekwaliteit, architectuur, migraties, database- en schermgedrag, kwetsbaarheden en secrets, lokaal en in GitHub Actions.
- Accounts blokkeren en deblokkeren (ADR 0026): een geblokkeerd account is direct overal uitgelogd en kan niet inloggen; de laatste telbare beheerder kan niet geblokkeerd worden.
- Toasts in de basiskit: `useToast().success/error` met een `Toaster` in de AppShell, beleefd voorgelezen bij succes en direct bij een fout. `ToastProvider` staat in `src/web/main.tsx`; zonder provider gooit `useToast`. Een toast verschijnt alleen waar een `Toaster` staat (de AppShell), dus niet op schermen in `CenteredCard`.
- Uitgewerkte roadmaptaken voor de verdere ontwikkeling van de starter.

### Gewijzigd

- GitHub bewaakt wie beslist, stap 2a (ADR 0089, spec templateregime AC-2, AC-3, AC-8, AC-10): `scripts/github-ruleset.sh` eist
  review van een code-eigenaar met 0 goedkeuringen en leest de verplichte checks uit `requiredChecks` in
  `.claude/decisions.json`; de optie `--bypass-beheerder` geeft de beheerdersrol een bypass alleen via pull requests.
  `.github/CODEOWNERS` is gegenereerd uit de padtabel (`node scripts/kit/codeowners.mjs --schrijf`): alles van de eigenaar,
  behalve de paden met besluit `agent`; `check-docs` eist dat het bestand gelijk is aan de afleiding voor de eerste handle uit
  `goedkeurders` (sleutel `docs:spiegel:codeowners`). `check-core` bewaakt naast `src/core/` ook `docs/template/` en noemt de
  zone in elke melding. `pnpm app:init --owner <handle>` zet de handle in `goedkeurders` en genereert `CODEOWNERS` daaruit
  (geen tekstvervanging meer). Wat verandert voor een app: een PR die een pad met een code-eigenaar raakt, vraagt de
  goedkeuring van de eigenaar, en een app-PR die `docs/template/` wijzigt buiten een template-merge is rood. Wat de eigenaar
  moet doen: een nieuwe app niets extra (`app:init` regelt de handle); een bestaande app zet na de template-update
  `goedkeurders` in `.claude/gates.json` op de eigen handle en draait `node scripts/kit/codeowners.mjs --schrijf`; daarna
  `scripts/github-ruleset.sh <owner>/<repo>` opnieuw, met `--bypass-beheerder` pas als het token van de eigenaar uit de
  agentomgeving is. Het script vraagt daarna zelf bij GitHub de fouten in `CODEOWNERS` op; weigert het, zet dan in
  `goedkeurders` een account met schrijfrecht, genereer `CODEOWNERS` opnieuw, merge dat en draai het script nogmaals.

- Tests naar vermogen (leerpunt #607, ADR 0088, spec tests-naar-vermogen): een test die de kooi start, slaat over waar de
  kooi niet kan starten (bijvoorbeeld in de Claude Code-sandbox) en nergens anders. De globale setup `test/setup/vermogen.ts`
  draait de proef één keer per run; lokaal drukt `test/setup/skip-reporter.ts` één regel `⚠ overgeslagen: <n> tests, …` af,
  die `gate:fast` ook onder een groene gate toont. In CI is elke overgeslagen of todo-test in `unit` en `web` rood, en faalt
  de setup als de kooi ontbreekt. Gemeten in de sandbox: `pnpm test:unit` exit 0 met 381 van 10.688 tests overgeslagen, waar
  eerder 382 tests faalden en de pre-push-hook elke push van een agent weigerde. Wat verandert voor een app: lokaal groen
  met de `⚠`-regel is geen bewijs voor de kooi-, rolhek- en effecttests (alleen CI); een nieuwe test die de kooi nodig heeft,
  krijgt de skip-regel uit `docs/operations/testuitvoering.md`, en een eigen `test.skip`/`test.todo` maakt CI rood.

- Specarchief en één vorm voor `gebouwd` (ADR 0080, spec specarchief-en-bouwvorm): een vervallen spec verhuist byte-gelijk
  naar `docs/specs/archief/` (onwijzigbaar, zoals het ADR-archief; rolhek, toets op effect en `check-document-status`); links
  lossen op zoals bij ADR's en een naam uit het archief komt niet terug (`check-docs`). Een gebouwde spec blijft levend: een
  besluit-PR voegt een AC toe als `- **<ns>/AC-n** (nog niet gebouwd)` en de bouw-PR haalt de markering weg; een AC-id van een
  spec met eigenaarstatus verdwijnt niet, en zo'n spec verlaat `docs/specs/` alleen via `vervallen` naar het archief.
  `gebouwd` heeft één vorm, `gebouwd # #<PR>`: `pnpm docs:status` schrijft die ook na de merge (de guard haalt de head bij
  GitHub) en voor een open PR zonder check-runs. Wat verandert voor een app: `check-docs` weigert een statusregel met
  `; gevalideerd: <sha>` in `docs/specs/`; haal dat deel weg (één regel per spec, zonder GitHub-aanroep groen).

- Eén padtabel (ADR 0079, spec padtabel): `.claude/gates.json` beschrijft per glob in `paden` het schrijfniveau (`gate`,
  `voorReview`, `altijdVragen`) en het besluit (`agent`, `eigenaar`, `besluit-pr`); per kolom wint de strengste passende rij.
  Rolhek, diff-guard, lane, agent-merge, `pnpm pr:merge` en check-docs leiden er de oude lijsten uit af
  (`rails/hooks/lib/padtabel.mjs`); `KRITIEK` in `scripts/kit/lane.mjs` vervalt. `node scripts/kit/feiten.mjs pad <pad>` toont
  het niveau met de globs die het leveren. check-docs eist samenhang (altijdVragen ⇒ besluit-pr, schrijven ≥ gate ⇒ niet
  agent), geen dubbele, `!`- of lege rij en een vloer (`.github/**`, `.claude/hooks/**`, `.claude/settings.json`,
  `.claude/gates.json`, `.claude/decisions.json`, `package.json`, `pnpm-lock.yaml`: altijdVragen en besluit-pr).
  `.claude/decisions.json` houdt alleen `version` en `requiredChecks`. Wat verandert voor een app: zet bij de template-merge
  `gates`, `voorReview`, `altijdVragen`, `agentMerge.toegestaan` en `agentMerge.kritiek` om naar rijen in `paden` (de oude
  vorm is rood in check-docs, hooks en scripts lezen hem nog), voeg CODEOWNERS-regels toe voor de vloerpaden die nu eigen
  gates zijn, en haal de records uit `decisions.json`.

- CI draait `gate:fast`, `check:new-resource` en `gate:slow (ui:check)` in delen naast elkaar (ADR 0076, spec
  `ci-in-delen`): de snelle suite in `checks`, `test-1` en `test-2`, de e2e-suite in twee helften. Samenvattende jobs houden
  de verplichte namen, dus de ruleset verandert niet. Nieuw: `pnpm gate:fast --deel <naam>`, `pnpm check:new-resource --deel
  <naam>` en `UI_DEEL` voor `ui:check`; zonder deelkeuze draait alles. Wat verandert voor een app: niets aan de ruleset; een
  rode uitslag staat in het deel waar hij optrad.

- Agent-merge kent naast de regelgrens een bytegrens (ADR 0069 punt 3, spec `docs/specs/agent-merge-bytegrens.md`):
  boven `agentMerge.maxBytes` gewijzigde bytes (40000) is het oordeel `nee`, zodat een paar zeer lange regels de
  omvanggrens niet omzeilen. De diff-guard telt met `git diff -U0`, `pnpm pr:merge` op de REST-patch; beide vallen dicht
  bij een onleesbare of afgekapte telling. Een app zonder `agentMerge.maxBytes` krijgt geen agent-merge (zie Bij een update).

- Eén proefkopie per PR (ADR 0073, spec `een-proefkopie`): `check:new-resource` draait in de template in één kopie eerst
  `app:init`, dan `new:resource` en één keer de snelle suite; in een app alleen de generator en de suite. `check:app-init`
  is geen verplichte check meer (`requiredChecks`, `scripts/github-ruleset.sh`), en de job en het script
  `pnpm check:app-init` zijn weg; `scripts/kit/check-app-init.mjs` levert alleen nog `draaiProef`. Wat verandert voor een app: `check:new-resource` faalt nu ook bij een ontbrekende `node_modules`
  of `.claude/gates.json`, in plaats van stil te slagen. Zie "Bij een update".

- Het rolhek valt dicht bij elke storing (ADR 0045 punt 3, spec `rolhek-dicht-bij-storing`): `onFailure: "block"` op zijn
  PreToolUse-hook in `.claude/settings.json`, dus ook een crash, een timeout of ongeldige uitvoer houdt de aanroep tegen.
  Vereist Claude Code 2.1.295 of nieuwer; `scripts/doctor.sh` en `werkstraat session-start` melden een oudere versie. Wat
  verandert voor een app: werk Claude Code bij; hapert het rolhek, dan staan schrijven, Bash en MCP stil tot het weer werkt
  (`docs/operations/agent-doorloop.md`).

- Tijdelijke testmappen (leerpunt #396): elke Vitest-run krijgt één hoofdmap `vitest-run-*` onder de tmpdir van de
  aanroeper (`test/setup/tmp-root.ts`); `os.tmpdir()` in tests en kindprocessen wijst daarheen en de map gaat na de run
  weg. Een test die zijn eigen map vergeet op te ruimen laat `/tmp` niet meer vollopen.

- Het taakmandaat vervalt (ADR 0063 punt 5, spec `docs/specs/compacte-kennisbasis-rails.md` AC-14/15/18): een record in
  `.claude/decisions.json` geeft geen schrijfrecht en geen status meer. `pnpm docs:decision` en
  `scripts/kit/document-decision.mjs` zijn weg; `pnpm docs:status` zet alleen nog `gebouwd`; een eigenaarstatus komt via
  een besluit-PR (zonder `.claude/decisions.json`) of de feature-lane. Beschermde paden geven per rol dezelfde uitslag als
  vroeger zonder record; `check-document-status` kent geen mandaatscope meer.
- Het gate-label `gate-wijziging` vervalt (ADR 0063 punt 6, spec `docs/specs/compacte-kennisbasis-rails.md` AC-16/17):
  de diff-guard vraagt alleen een goedkeuring van een niet-auteur op de head-SHA (of geeft `overgang`), `pnpm pr:label-gate`
  en `scripts/kit/pr-gate-label.mjs` zijn weg, guard draait niet meer bij `labeled`/`unlabeled` (na een goedkeuring: Re-run),
  en het rolhek weigert voor elke rol elk label op `gh pr create`/`new`/`edit` en `gh issue edit`, ook met de optie vóór de actie (R-ROL-08). Leesfilters als
  `gh pr list --label x` en de leerpuntvorm van `gh issue create` blijven.
- Nieuw werk begint vanaf een verse main: het rolhek weigert voor elke rol een nieuwe branch (`git switch -c`,
  `checkout -b`, `git branch <naam>`, `worktree add -b`) tenzij het commando de vorm
  `git fetch origin main && git switch -c <naam> origin/main` heeft (`rails/hooks/lib/verse-main.mjs`,
  `docs/operations/agent-doorloop.md`). Geldt ook in elke app; een bestaande app krijgt het bij de volgende template-update.
  De SessionStart-melding op `main` noemt die startvorm, en de template-update-instructie in `docs/nieuwe-app.md` volgt hem.

- Nieuwe app starten is ook te volgen zonder technische kennis: `START-NIEUWE-APP.md` heeft een sectie Begeleiding
  (één eigenaarstaak tegelijk, met wat je ziet en hoe je meldt dat het gelukt is) en eenmalige Windows-stappen om
  Ubuntu en Claude Code te installeren. Het playbook (`docs/nieuwe-app.md`) maakt nieuwe app-repo's standaard public
  (voorlopig; private vraagt Pro/Team en betaalde code scanning) en sluit af met een openingsopdracht voor de nieuwe
  sessie in de app-map in plaats van featurewerk in de setupsessie.

- Subagents verliezen GraphQL en elke schrijvende gh-aanroep. Het rolhek laat hen bij GitHub alleen lezen:
  `gh pr view/diff/checks/list/status`, `gh run view/list/watch`, `gh issue view/list`, `gh repo view` en `gh api`
  REST-GET met alleen `--jq`, `--paginate`, `--include`, `--silent` of een Accept-header. Ook `git credential`,
  curl/wget met een token, configbestand, headerbestand of `$`-argument, `pnpm lint --fix`, brede
  prettier/eslint-schrijfacties, `eval`, `source`/`.` en een shell zonder scriptbestand weigert het hun. Een grove regel
  op de ruwe commandotekst (heredocs inbegrepen) laat bij tekst met `gh`, `api.github.com` of `git credential` alleen
  één direct gh-leescommando zonder shell-trucs toe (`$(`, backtick, `eval`, `source`, brace-expansie, pipe naar een
  shell, heredoc). Bewust vals positief: `grep gh x`.
- De regel op de ruwe tekst werkt op een genormaliseerde tekst zonder `\`, `'` en `"`, zodat `g\h`, `g""h` en `mer''ge`
  meetellen, en kijkt nu ook naar `api.github.com` en `graphql` (ook `mergePullRequest`, `enablePullRequestAutoMerge`
  en `mergeBranch` via curl). Een commandowoord dat niet letterlijk is (`$CMD …`, `${x}h …`, `$(echo ls)`, een glob als
  `g[h]`, `{…}` of een `~` vooraan, na een sleutelwoord als `!`/`if`/`while` of een omhulsel als `env`/`nice`/`time`/`sudo`
  moet elk woord van het segment letterlijk zijn (bewust vals positief: `time ls *.md`), en achter xargs of find `-exec`). Een glob op welke
  positie ook die naar `gh` of `gh.exe` kan wijzen (`/usr/bin/g[h]`, `g?`), brace-expansie (`g{h..h}`, `{g,x}h`) en POSIX-klassen
  (`[[:alpha:]]`, `[[=h=]]`) zijn los van elke lijst omhulsels dicht (bewust vals positief: `echo {a,b}`, `echo {1..3}`,
  een `--jq`- of JS-object met een komma), een variabel woord na het commandowoord (`${G}h`, `$G`) in een opdracht met
  een gh-subcommandowoord als `pr`, `api`, `run` of `merge` (bewust vals positief: `echo $HOME run`); met een geëxpandeerd argument (`$X`, `$(…)`) mag alleen een programma uit een
  vaste lijst (`echo`, `cat`, `ls`, `cp`, `rm`, `grep`, …; niet `sed`/`awk`, die zelf een commando kunnen uitvoeren), anders deny voor subagents en ask voor de hoofdsessie (`git diff
  $BASE`); en `eval`/`bash -c`
  met expansie zijn voor elke
  rol dicht; subagents gebruiken geen xargs met een commando en geen find `-exec`. Bewuste valse melding: een PR-titel of -body met het woord `merge ` als argument; gebruik `--body-file` en
  een titel zonder dat woord. De inhoud van `$(…)` en backticks wordt recursief gecontroleerd; `gh` telt alleen als los
  woord (niet in `gh-notes` of een testpad). Bewuste valse melding: een commitbericht met `merge` naast `gh`, `graphql`
  of `/pulls/`; gebruik `git commit -F <bestand>`. Scripts in de repo en interpreters blijven open; de harde grens is GitHub zelf (ruleset en
  eigenaarmerge).
- De hoofdsessie mag nog: PR's maken, lezende GraphQL-queries (ook met variabelen als `query($n:Int!)` binnen enkele
  aanhalingstekens), REST-aanroepen, `gh pr view --json state,mergedAt,mergeCommit` en `git merge` zonder gh. Ze mag
  niet meer: `gh -R/--repo` gebruiken om de merge- en reviewregels te omzeilen, `gh alias set/import` of een onbekende
  gh-groep (mogelijk een alias) gebruiken, `gh api` aanroepen met een niet-letterlijke GraphQL-query (`$(`,
  shell-variabele, `@file`, `--input`) of met een schrijvende methode naar een onleesbaar endpoint (ook via `-iX PUT`,
  `/graphql` of een volledige URL), en in tekst met `gh` of `/pulls/` `merge` als commando- of endpointwoord,
  `review --approve` of `/reviews` met `APPROVE` gebruiken, ook in `{ …; }`, `if` of `$(…)`. `pnpm format` vraagt ook na
  pnpm-opties akkoord. Het rolhek is een vangnet: `node -e` en andere interpreters blijven open; de harde grens blijven
  CI, de diff-guard en de GitHub-ruleset (`rails/hooks/lib/rolhek.mjs`, `rails/hooks/lib/shell.mjs`,
  `test/hooks/rolhek-gh-allowlist.test.ts`).
- De vertraagde zoekactie van `ListToolbar` gebruikt de actuele callback. Een ouderwijziging tijdens de wachttijd
  laat de zoekactie geen verouderde filter- of sorteertoestand meer terugschrijven; de bestaande 300 ms blijven gelijk.

- Een laat sluitende `EditableSection` trekt focus niet meer weg uit een ander veld of een andere knop. Het gewone
  focusherstel naar Bewerken en het opruimen van de uitgestelde focustimer blijven behouden.

- Succes-toasts uit een mount-effect krijgen ook tijdens de eerste render en in StrictMode een werkende afteller.
  Bestaande aftellers blijven doorlopen wanneer er een melding bijkomt; hover-/focuspauze, blijvende fouten en de
  bestaande termijn van vijf seconden veranderen niet.

- Uitgeschakelde `Button asChild`-links blokkeren nu ook activering en geven `aria-disabled` door. De middelste
  muisknop kan niet meer langs de blokkering van een disabled of busy linkknop gaan. Link, label en normale bediening
  na herstel blijven behouden; de bestaande component-API verandert niet.

- De web-ingang zet zod vóór schema-initialisatie op `jitless` (`src/core/web/lib/zod-config.ts`, als eerste import in
  `src/web/main.tsx`). `package.json` bewaart die module als `sideEffects`, zodat de productiebuild de configuratie niet
  wegoptimaliseert. Een echte geminificeerde bundeltest controleert schema-validatie zonder poging tot codegeneratie;
  de bestaande CSP blijft gelden. Gevonden door de browser-smoke van de productie-SPA (PR #289).

- De lichte werkstraat geldt alleen voor beperkte bugs en heel kleine aanpassingen binnen bestaande functionaliteit
  en interactie, zonder nieuwe ADR/spec/mini-spec. Gedragsverandering of -herstel krijgt eerst een aparte tester en
  daarna een aparte reviewagent; zuivere tekst/opmaak zonder gedrag geen vaste tester. Nieuwe features, pagina's,
  interacties en risicowerk behouden de volledige straat. Volledige pre-push en CI blijven verplicht (ADR 0058).
- Developer-stop geeft gerichte type-, lint- en testfeedback. De volledige lokale gate blijft in pre-push en
  volledige CI blijft op iedere PR; geen oude groene uitslagen of testcache als vervanging.
- Taakgerichte feiten en compacte overdracht in agentprofielen en skills. Activering volgt na de afzonderlijke
  eigenaarmerge van ADR 0057; GitHub App, ruleset en build-proof zijn nog vervolgwerk.

- ADR's geconsolideerd: 0001–0038 zijn `vervangen door` de geldende 0039–0051 (#249–#253, #255; verwijzingen in code, docs en tests bijgewerkt in #258–#260). Afgesloten ADR's mogen ongewijzigd naar `docs/adr/archief/` (ADR 0053, #269). Bij een update: verwijs in eigen code en docs naar de nieuwe nummers; `node scripts/kit/feiten.mjs adr` toont welke gelden.
- Sandbox: de root-weigering op `*secret*` is `Read(/*secret*)` in plaats van `Read(./*secret*)` (`.claude/settings.json`).
  `./*secret*` matcht als kale bestandsnaam op elke diepte en maskeerde daardoor nog steeds `node_modules` (better-auth
  `secret-utils.mjs`): typed lint en de pre-push-hook faalden alleen in de sandbox. `.claude` is voortaan per getrackte
  submap gedekt (`agents`, `hooks`, `rules`, `skills`) plus `Read(./.claude/*secret*)`, zodat de node_modules in
  `.claude/worktrees/` niet meer gemaskeerd worden. Ongetrackte `.claude`-inhoud (de worktrees) valt daardoor alleen
  nog onder de `.env*`-weigering. De overige regels per getrackte map blijven.
- `docs/roadmap.md` is afgeslankt (55 → 31 KB): de afgevinkte items van de sectie Gebouwd en van Besluiten staan ongewijzigd in `docs/roadmap-archief.md`; open items, ook uit een afgerond stuk, blijven in de roadmap. Geldende ADR-besluiten komen uit `node scripts/kit/feiten.mjs adr`. De vereiste koppen van `check:roadmap` blijven.
- `pnpm gate:fast` draait de snelle gates uit het register in drie banen (`test:unit`, `lint`, de rest na elkaar) via `scripts/kit/gate-fast.mjs`, in plaats van een &&-keten: gemeten 92 → 61 s op 16 cores. Eerst de uitvoer van de rode gates, dan de lijst in registervolgorde; een rode gate stopt de andere niet meer, zodat één ronde alle fouten toont. Bij een update: `gate:fast` in `package.json` is nu `node scripts/kit/gate-fast.mjs`; een eigen snelle gate komt in `scripts/kit/gates.mjs`.
- A4 (ADR 0046 punt 2): een geaccepteerd ADR mag in een besluit-PR worden herschreven (met een herzieningsregel
  `Herzien: JJJJ-MM-DD (#NNN): wat`) en een ADR met een eigenaarstatus mag in een besluit-PR worden verwijderd; lokaal mogen alleen
  architect en hoofdsessie dat (`check-document-status`, rolhek). De tekst van ADR 0046 punt 2 volgt in een besluit-PR. Bij een update:
  een eigen ADR herschrijven of opruimen gaat voortaan via een besluit-PR in plaats van een vervangend ADR.
- `tsc -b` werkt incrementeel (`incremental` in `tsconfig.base.json`, buildinfo in `node_modules/.tmp/`): een tweede typecheck zonder wijziging duurt ~0,2 s in plaats van ~9 s, na een bronwijziging ~5 s. Dat geldt voor `pnpm typecheck`, `gate:fast`, `build` en de Stop- en SubagentStop-hooks. `tsc -b` ziet een gewijzigde `.d.ts` in `node_modules` niet als reden om opnieuw te controleren; na een dependency-update leeg je de cache met `rm -rf node_modules/.tmp` (CI begint altijd vers).
- `"sideEffects": ["**/*.css"]` in `package.json`: Rolldown behandelt de barrel `src/web/ui/index.ts` als vrij van bijwerkingen, zodat een scherm alleen de componenten laadt die het gebruikt. Gemeten bovenop de entry (kB gzip): `/login` 72 → 36, `/` 58 → 2, `/admin` 75 → 19; de catalogus (`/design-system`, alleen admins) draagt nu zelf de componenten die alleen daar voorkomen. Totaal JS 243 → 248 kB door meer kleine chunks. Het bundelbudget meet daarom per scherm in plaats van de som van alle JS (die groeit met elk scherm, ~15 kB per resource): entry ≤ 190, zwaarste route ≤ 285, `/design-system` ≤ 310, `/login` boven de entry ≤ 45 (legt de winst vast), grootste chunk 115 en CSS 15 (kB gzip). De getallen staan in `src/web/bundle-budget.ts`, van de app; `test/ui/bundle-budget.test.ts` leest ze. Bij een update: een app die het oude totaalbudget had opgehoogd in de test, zet zijn getallen voortaan in `src/web/bundle-budget.ts`; een eigen module met een bijwerking op importniveau (geen CSS) moet je expliciet in `sideEffects` opnemen. `/design-system` gebruikt geen `lazyRouteComponent` meer: `autoCodeSplitting` splitst al.
- CI draait de drie delen van `gate:slow` (`test:db`, `ui:check`, `check:snapshot`) als parallelle jobs, elk met een eigen verse stack; de job `gate:slow` blijft de verplichte check en is alleen groen als elk deel geslaagd is (`.github/workflows/ci.yml`). Verwacht: ~6 naar ~3,5 min wachttijd per PR, tegen drie keer installeren.
- `node scripts/kit/feiten.mjs` per rol en zuiniger: componenten leesbaar (`variant=a|b`, label `publiek`/`intern`, catalogus-URL één keer in de kop), `adr` toont standaard alleen geldende en voorgestelde ADR's (`--alle` voor alles; het volgende nummer telt alles), nieuwe sectie `fase` met de open roadmap-items en hun fase voor de reviewer (`docs/dod.md`). Elke agent vraagt in stap 1 alleen zijn secties (`.claude/agents/*.md`); de reviewer mag het script draaien (`rails/hooks/lib/rolhek.mjs`). Bij een update: `--json` van `componenten` is nu `{ catalogus, lijst }` en `adr --json` is standaard gefilterd met een veld `overig` (`--alle` voor de volledige lijst); `.claude/settings.json` staat `node scripts/kit/feiten.mjs` met secties toe.
- Unittests draaien parallel per bestand en Vitest gebruikt hooguit vier workers (`vitest.config.ts`); de integratietests (`int`) blijven serieel. Bij een update: eigen unittests (`src/**/*.test.ts`) mogen geen gedeelde state hebben (vaste poorten, vaste paden, de echte database); zie `docs/operations/testuitvoering.md`.
- Beslisroute (ADR 0038): de merge door de eigenaar is de acceptatie. Architect en hoofdsessie schrijven de eigenaarstatus in het voorstel; `check-document-status` laat zonder record en zonder web-flow een besluit-PR met meerdere ADR's en specs toe, en guard en rolhek weigeren een ADR met eigenaarstatus terug naar `voorgesteld` of met nieuwe inhoud (`rails/hooks/lib/document-state.mjs`, `scripts/kit/lane.mjs`).


### Opgelost

- `scripts/cloud-setup.sh` werkt in een cloudsessie (review 3 november, P6): `mise install` faalde daar op pnpm, dbmate,
  betterleaks en osv-scanner, omdat de proxy de GitHub-API weigert. Een terugval haalt elke ontbrekende tool op exact de versie
  uit `mise.toml` (node van nodejs.org met `SHASUMS256.txt`, pnpm en dbmate via npm, betterleaks en osv-scanner als
  release-download met het checksumbestand van de release) en registreert hem met `mise link`; de setup eindigt met de
  voorcontrole uit `scripts/kit/toolchain.mjs`. Zie `docs/ENVIRONMENT.md`, Terugval. Wat verandert voor een app: niets lokaal of
  in CI. Wat de eigenaar moet doen: niets; een bestaande cloudomgeving pakt het op bij de volgende setup.

- Een lijst geeft geen cursor meer terug die haar eigen invoer weigert (leerpunt #411, spec `lijstpagina` AC-9 t/m AC-12). Een naam
  van 100 tekens met stuurtekens gaf bij naamsortering een cursor van 852 tekens, terwijl de invoer er 500 toeliet: "Meer laden" liep
  vast. Eén grens `MAX_CURSOR_LENGTH` (4096, `src/core/shared/limits.ts`) geldt nu voor `pageQuery`, `defineListSearch` en
  `encodeCursor`; `encodeCursor` gooit een `AssertionError` (→ `INTERNAL_ERROR`) bij een langere cursor. `maxCursorLength(maxLengths)`
  rekent de langst mogelijke cursor van een sleutel uit; ook nieuw: `MAX_ID_LENGTH` (200, gebruikt door `brandedId`).

- `check:new-resource` is niet langer rood op een verse app (leerpunt #363): de tijdelijke kopie uit
  `scripts/kit/proef-kopie.mjs` zet `basis` op de HEAD van de bron (objecten via alternates, shallow-grens mee), zodat
  `test/scripts/app-init-template.test.ts` de templatestand in de geschiedenis vindt. De CI-jobs `check:new-resource` en `check:app-init` checken daarvoor met
  `fetch-depth: 0` uit. Bij een update: een app krijgt dit met de volgende template-merge.

- `scripts/kit/ontwerp-meten.mjs` meet na een redirect binnen de origin (bijv. `/docs` → `/docs/`) de juiste pagina:
  het script volgt de keten eerst zelf en navigeert direct naar de eind-URL (`startUrl`), zodat relatieve stylesheets
  en afbeeldingen van het goede pad komen. Verlaat de keten de origin, dan stopt het meten (exitcode 1). Een
  redirectlus van meer dan 20 stappen staat nu onder `geblokkeerd`, en WebRTC-UDP buiten de route om staat uit
  (`--force-webrtc-ip-handling-policy`).

- `scripts/runner.sh` vergelijkt de host-bestanden met de merge-base van `main` zoals de remote die meldt
  (`git ls-remote origin refs/heads/main`), niet met de lokale ref `origin/main`; een omgebogen lokale ref opent de runner
  niet meer. Ontbreekt die commit lokaal, dan weigert het script met `git fetch origin main`. In CI blijft de controle
  tegen `HEAD`. Het rolhek weigert daarnaast `GIT_CONFIG_*`, `GIT_DIR` en `GIT_WORK_TREE` vóór git en een fetch van
  `origin` naar `refs/remotes/origin/main` (`rails/hooks/lib/rolhek.mjs`). Een niet-getrackt invoerbestand met meer dan
  één hardlink gaat niet meer mee naar de runner. De runner verdedigt zich ook zelf: hij wist elke `GIT_*`-variabele en `XDG_CONFIG_HOME`,
  zet `HOME` op de home uit de gebruikersdatabase (`getent`/`dscl`; onleesbaar → stoppen),
  negeert replace-objecten, leest de sha bij exact `refs/heads/main` en stopt als `remote.origin.url` niet precies één
  keer uit de repo-config komt of als `git ls-remote --get-url origin` ervan afwijkt (een `insteadOf` die origin omlegt). Het rolhek weigert die `GIT_*`-variabelen nu voor elk programma
  (ook `export`/`declare -x`), `git replace` behalve `--list`, en config op `include.*`/`includeIf.*`. Tijdelijke mappen van runner en browser-smoke volgen `TMPDIR`.
- `test-pgtap` faalt als `db/tests` geen tests bevat, in plaats van groen te melden.
- Een Combobox die bij het mounten focus krijgt, houdt zijn keuzelijst open. `autoFocus` wordt niet meer direct
  ongedaan gemaakt door het synchroniseren van de beginwaarde; een latere waarde- of formulierreset sluit nog steeds.

- Het foutenoverzicht focust ook bij later ontvangen serverveldfouten na clientvalidatie. Gewone veldcorrecties houden
  hun focus; de bestaande uitgestelde focus na een mislukte verzendpoging blijft behouden.

- De teruglink en het kruimelpad in de componentencatalogus openen nu `/admin/accounts`. Hun eerdere doel `/accounts`
  bestond niet en toonde de foutpagina; de bestaande bevestiging bij onopgeslagen wijzigingen blijft gelden.

- Opnieuw uitnodigen verwijdert de oude reset-tokens en mailt pas na commit van de route-transactie (`reinviteUser(auth, userId, lifecycle?)`), en SMTP heeft time-outs (`SMTP_TIMEOUTS`), zodat een hangende mailserver geen transactie vasthoudt. Een app die `services.invitations.reinvite` aanroept: nieuwe signatuur `reinvite(userId, lifecycle?)`, geef `{ afterCommit }` uit de route-ctx mee.

- Nieuwe-app-start: bootstrap controleert de machine met `doctor --machine`, zonder nog niet gestarte appdiensten als
  installatiefout te melden. De volledige doctor blijft verplicht na het starten. De poortpreflight neemt ook API en web
  mee en houdt beide origins gelijk aan de gekozen webpoort (`docs/nieuwe-app.md`, fase 7).
- Hernoemen met `app:init` breekt de initialisatie-, onderhouds- en core-bewakingstests niet meer; uitnodigingstests volgen `APP_NAME`.
  De setup stopt bij ontbrekende of onbekende CodeQL-beschikbaarheid vóór de eerste push: alleen de rulesetvlag is geen
  compleet CI-profiel (`docs/nieuwe-app.md`, fase 6).
- Vite bijgewerkt van 8.3.2 naar 8.3.3 voor GHSA-587h-7wmj-h5pm, GHSA-698v-4r3x-3vcv en GHSA-r825-w8mm-5pxw. De exacte versie staat in `package.json`; `pnpm-lock.yaml` legt de bijbehorende dependencyboom vast.
- Directe authenticatieroutes weigeren nu ook geblokkeerde accounts en sessies ouder dan zeven dagen. Sessie-opvragingen geven dan geen gegevens terug en de browsercookie wordt gewist, ook als het opruimen van de sessierijen faalt. Geldige sessies en opnieuw inloggen blijven werken (`src/core/api/auth/hooks.ts`, `test/auth/session-policy.int.test.ts`).
- Verbindingsverlies tijdens een API-handler stopt de request gecontroleerd in plaats van het hele proces. Geblokkeerde accounts blijven geblokkeerd als sessie-opruiming faalt; uitnodigingsmail volgt pas na commit en een half auth-account wordt na rollback opgeruimd (`src/core/api/db/with-user.ts`, `src/core/api/http/route-effects.ts`, `src/core/api/auth/invitations.ts`).
- Gelijktijdig hetzelfde account blokkeren of deblokkeren schrijft slechts één auditregel per statusovergang (migratie `20261019070000_account_audit_idempotency.sql`).
- De sessielijst verbergt ook sessies waarvan de idle-termijn verstreken is. Een 401 wist gecachete accountgegevens voordat de app naar inloggen navigeert (`src/core/api/auth/profile.ts`, `src/web/lib/session.ts`).
- Browser-terugnavigatie tijdens het zoeken annuleert achterhaalde invoer; een `readOnly` Combobox laat geen wijzigingen toe. Ongeldige datumcursors geven een validatiefout met behoud van microseconden in geldige cursors (`src/core/web/ui/list-toolbar.tsx`, `src/core/web/ui/combobox.tsx`, `src/api/routes/accounts.ts`).
- Formulieren sturen onbekende foutcodes zoals `constructor` niet meer ten onrechte naar een veld; ze tonen de algemene formuliermelding (`src/core/web/ui/form.tsx`).
- De bestandsserver weigert ook directory-indexen die via een symlink buiten de buildmap wijzen. Een onveilige hoofdindex wordt bij opstart geweigerd; symlinks binnen de buildmap blijven werken (`src/core/api/http/web.ts`).
- De server ruimt de shutdowntimer ook op als het sluiten van bronnen synchroon of asynchroon faalt (`src/core/api/http/serve.ts`).
- Navigatielinks respecteren `target` en `download`: openen in een ander venster of downloaden wordt niet meer vervangen door navigatie in het huidige tabblad (`src/core/web/ui/nav-link.tsx`).
- Oude retrytimers van bevestigingsdialogen kunnen de dubbelklikbeveiliging na heropenen of snel opnieuw proberen niet meer voortijdig opheffen. De timer wordt bij verwijderen van de dialoog opgeruimd (`src/core/web/ui/confirm-dialog.tsx`).
- Onbekende permissienamen zoals `constructor` en `__proto__` worden geweigerd zonder een fout te veroorzaken (`src/core/shared/can.ts`).
- Profielinitialen knippen Unicode-letters niet meer doormidden (`src/core/web/ui/topbar.tsx`).
- Gedeelde lijstlinks behouden ook filters en sorteringen waarvan de toegestane tekstwaarden op getallen of booleans lijken, zoals `jaar=2026` of `actief=false`. De API blijft echte getallen en booleans weigeren (`src/core/shared/list-search.ts`).
- Dialogen slaan verborgen, uitgeschakelde en inerte velden over bij het kiezen van de eerste focus. Een bruikbaar `data-autofocus`-doel houdt voorrang (`src/core/web/ui/dialog.tsx`).
- Een synchrone fout bij het starten van een readiness-controle geeft nu “niet klaar” en blokkeert latere controles niet blijvend (`src/core/api/http/readiness.ts`).
- Cursors met ongeldige UTF-8 worden geweigerd in plaats van stilzwijgend naar een andere sorteersleutel te worden omgezet (`src/core/shared/cursor.ts`).
- Onbekende foutcodes zoals `constructor`, `toString` en `__proto__` tonen de algemene fouttekst. Ze werden ten onrechte als geregistreerde teksten gelezen, wat een lege melding of renderfout kon veroorzaken (`src/core/web/ui/error-texts.tsx`).
- De sessielijst herkent Firefox op iOS als Firefox in plaats van Safari (`src/core/api/auth/user-agent.ts`).
- Gedeelde zoeklinks met `?q=true` of `?q=false` behouden hun letterlijke zoekterm. De router las die als booleans, waarna het zoekschema de term wegliet (`src/core/shared/list-search.ts`).
- De accountformulieren geven bij een te lang inlogwachtwoord, huidig wachtwoord of nieuw e-mailadres een Nederlandse lengtemelding met het maximum. De bestaande grenzen blijven gelijk (`src/shared/schemas/auth.ts`).
- De API-client laat optionele queryvelden met waarde `undefined` weg bij GET en DELETE. Ze kwamen als de tekst `"undefined"` bij de server terecht, waardoor een weggelaten filter onbedoeld een validatiefout kon geven. Lege tekst, `0`, `false` en de letterlijke zoekterm `"undefined"` blijven behouden (`src/core/web/lib/api-client.ts`).
- Het inlogformulier hanteert nu ook de bestaande `MAX_EMAIL_LENGTH` uit `src/shared/limits.ts`, met een Nederlandse melding bij een te lang adres; dezelfde grens geldt al bij uitnodigen en e-mail wijzigen (`src/shared/schemas/login-email-length.test.ts`).
- **Toast: geen dubbele aankondiging meer in NVDA.** In `src/core/web/ui/toast.tsx` stond een `role="status"`/`"alert"` binnen een `aria-live`-container; de rol is zelf al een live-regio, dus NVDA las de melding twee keer voor. De containers hebben geen `aria-live` meer; de rol blijft op de kaart. Wat verandert voor een app: niets in de API; schermlezers lezen een toast één keer voor. Een `role=status` die met zijn inhoud wordt toegevoegd, lezen sommige schermlezers minder betrouwbaar voor dan een bestaande live-regio. Wat de eigenaar moet doen: niets.
- **Toast: pauze bij hover en focus, een fout blijft staan (WCAG 2.2.1).** In `src/core/web/ui/toast.tsx` loopt de timer van een succes-toast (5 s) niet door zolang de muis op een toast staat of de focus erin; daarna loopt hij verder met de resterende tijd. Een fout-toast verdwijnt niet meer vanzelf (was 8 s) en blijft tot de gebruiker hem sluit (of tot het maximum van drie toasts tegelijk hem verdringt). Wat verandert voor een app: een `toast.error(…)` blijft staan tot sluiten; wie dat niet wil, laat de aanroep weg of gebruikt `toast.success`. Wat de eigenaar moet doen: niets.
- De tester-stop (`subagent-stop`) leest het JSON-rapport van vitest 5 weer: vitest krijgt een vast uitvoerbestand (`.vitest/json/tester-run.json`) en de hook leest dat, in plaats van "geen uitvoer van vitest" te melden. Wat verandert voor een app: niets behalve dat de tester-stop weer werkt. Wat de eigenaar moet doen: niets.
- De terugweg na inloggen wordt na URL-normalisatie gecontroleerd. Externe doelen met backslashes of tabs/regeleinden en genormaliseerde paden naar de inlogpagina worden geweigerd; gewone interne paden behouden hun zoekparameters en fragment (`src/web/lib/session.ts`, `src/web/lib/session-redirect.test.ts`).
- Tabs zonder expliciete waarde tonen weer het eerste beschikbare paneel wanneer de items later binnenkomen of na een lege/volledig uitgeschakelde tussenstand terugkeren. De selectie blijft bij herschikken behouden; expliciete waarden en focus buiten de tabs worden gerespecteerd (`src/core/web/ui/tabs.tsx`).

### Documentatie

- Het setup-playbook (`docs/nieuwe-app.md`) kent geen varianten meer voor een andere runtime of agent (leerpunt #575): één alinea zegt dat alleen Claude Code wordt ondersteund en dat een andere runtime een stop en een eigenaarbesluit is. Een app hoeft niets te doen.
- De README beschrijft de huidige basis, lokale installatie en beschikbare controles.
- Een leeswijzer maakt onderscheid tussen gebruiksdocumentatie, ontwikkelafspraken en agentinstructies.
- De lichte en volledige route staan alleen nog in `docs/framework.md` §8; instructies, agents en skills verwijzen ernaar.
- Het setup-playbook (`docs/nieuwe-app.md`) is gelaagd voor niet-technische eigenaren: stap 0 (voortgang eerst, lees in blokken), de Begeleiding staat nu in het bestand zelf, per fase een blokje *Zeg tegen de gebruiker*, een tabel met uitleg in gewone woorden en een korte samenvatting boven de technische bijlage in de klaar-melding. De eigenaar hoeft bij de eerste push de git-geschiedenis niet meer te beoordelen. `START-NIEUWE-APP.md` verwijst voor de Begeleiding naar het playbook. Een app hoeft niets te doen: het bestand komt mee met een template-update en blijft in een app onaangepast.
- Nieuwe app starten heeft één route (leerpunt #572): `START-NIEUWE-APP.md` met het curl-blok en de opdracht. De README en de kop van `docs/nieuwe-app.md` verwijzen er alleen naar. Een app hoeft niets te doen.

### Bij een update

Agent-merge vraagt nu ook `agentMerge.maxBytes` in `.claude/gates.json` (gewijzigde bytes, geheel getal ≥ 1; de template
gebruikt 40000), naast `maxRegels`. Een app zonder `maxBytes` valt dicht: geen agent-merge, de diff-guard meldt
"agentMerge ontbreekt of is onleesbaar" en `check-docs` is rood tot de sleutel er staat
(spec agent-merge-bytegrens (vervallen)).

Account-lifecycle vereist de nieuwe migratie vóór de nieuwe API-code. Bestaande accounts krijgen geen verzonnen
loginhistorie: de lijst toont "Onbekend" tot de volgende volledig geslaagde login. Zie
[de spec](template/specs/accountstatus-en-laatste-login.md) voor gedrag en tests.

Een app met een eigen lijst die op een lang tekstveld sorteert: toets met `maxCursorLength` dat de sleutel binnen
`MAX_CURSOR_LENGTH` past (zie `src/shared/contracts/accounts-cursor.test.ts`); anders geeft die sortering `INTERNAL_ERROR`.

De template heeft nog geen releaseversies. Controleer bij een update de gewijzigde migraties, architectuurbesluiten en instellingen. Een volledige upgradecontrole staat op de roadmap.

- **`check:app-init` niet meer verplicht (ADR 0073).** Wat de eigenaar moet doen: draai na deze update
  `scripts/github-ruleset.sh <owner>/<slug>` opnieuw (`docs/nieuwe-app.md`), anders blijft de ruleset `check:app-init`
  eisen; die job bestaat niet meer, dus dan blokkeert elke PR. Conflicten: alleen als de app `requiredChecks` in
  `.claude/decisions.json` zelf aanpaste.
- **Taakmandaat weg.** Records in `.claude/decisions.json` worden genegeerd; de eigenaar maakt `decisions` leeg (`[]`)
  en haalt de bewerkweigering op dat bestand in `.claude/settings.json` weg als hij wil. De stap in `guard.yml` heet nu
  `Documentstatus`; de job `document-status` (en dus de verplichte check) houdt zijn naam.
- **Gate-label weg.** `gateMarker` in `.claude/gates.json` en de labelregel in `.claude/settings.json` worden niet meer
  gelezen; de eigenaar haalt ze weg. Zet geen `gate-wijziging`-label meer; de diff-guard kijkt er niet naar.
- **Compose-testservices zonder runner falen dicht.** De invoermounts in `compose.yaml` zijn lange bind-mounts met `create_host_path: false`; zonder `scripts/runner.sh` wijst de bron naar het niet-bestaande `./.runner-output/geen-invoer-start-via-runner` in plaats van de oude `./.runner-output/empty-input`. Wat verandert voor een app: een testservice (bv. `test-pgtap`) direct starten faalt op de ontbrekende invoermap; gebruik `pnpm test:db`, `pnpm ui:check` of `pnpm db:generate`. De dev-stack (`pnpm dev`, postgres en mailpit) werkt ongewijzigd. `test-pgtap` faalt nu bij een lege `db/tests`. De runner vergelijkt met `main` bij de remote: draai vóór een lokale run `git fetch origin main` als de remote verder is. Alleen een `insteadOf` of extra `remote.origin.url` die de origin-url zelf omlegt, laat de runner lokaal stoppen. Wat de eigenaar moet doen: niets. Conflicten: alleen als de app `compose.yaml` of `scripts/runner.sh` zelf aanpaste.
- **Sandbox: `*secret*`-weigering per map, `.env.example` leesbaar.** `.claude/settings.json`: `Read(./**/*secret*)` wordt `Read(./*secret*)` plus één regel per getrackte map (`Read(./src/**/*secret*)` enz.), zodat de sandbox bestanden in `node_modules` (better-auth `secret-utils.mjs`, jose `generate_secret.js`) niet meer maskeert; daardoor faalden typed lint, één unit-test en de pre-push-hook alleen in de sandbox. `sandbox.filesystem.allowRead` heropent alleen `./.env.example` (git faalde erop). `test/rails/sandbox-settings.test.ts` faalt als een getrackte map niet gedekt is. Wat verandert voor een app: niets aan de bescherming van getrackte bestanden; een nieuwe map in de repo vraagt een eigen regel (de test meldt het). Wat de eigenaar moet doen: na de merge een nieuwe sessie starten. Conflicten: alleen als de app `permissions.deny` of `sandbox` in `.claude/settings.json` zelf aanpaste.
- **SessionStart haalt `origin/main` op en meldt een achterstand.** `.claude/hooks/lib/werkstraat.mjs` (`mainLag`): `git fetch origin +refs/heads/main:refs/remotes/origin/main` met een harde timeout van 5 s en `GIT_TERMINAL_PROMPT=0` (het SSH-commando van de gebruiker blijft ongemoeid); daarna meldt de hook hoeveel commits de branch achterloopt. Een mislukte fetch wordt gemeld en blokkeert niets; zonder bekende `origin/main` blijft de melding weg. Wat verandert voor een app: elke sessiestart doet één korte netwerkaanroep naar `origin`. Wat de eigenaar moet doen: niets. Conflicten: alleen als de app `.claude/hooks/` zelf aanpaste.
- **CI-job `secrets` scant op een PR alleen de eigen commits.** `.github/workflows/ci.yml`: op een `pull_request` `betterleaks git --log-opts origin/main..HEAD`, bij `push` naar `main` (en elk ander event) alle gefetchte refs, in beide gevallen met `scripts/kit/betterleaks.toml` en zonder inline allows; de check heet nog `secrets`. Eén valse melding op een andere branch maakte eerder elke open PR rood, en force-push is verboden (#97, #99). Wat verandert voor een app: een geheim op een branch zonder PR blokkeert andere PR's niet meer, maar komt pas aan het licht bij de scan op `main`; een geheim in een PR-commit blijft ook na een herstelcommit zichtbaar. Wat de eigenaar moet doen: niets. Conflicten: alleen als de app de job `secrets` in `.github/workflows/ci.yml` zelf aanpaste.
- **Audit log: `withUser()` eist `requestId`; `createRouteKit` eist `audit` (spec `audit-log`).** `withUser`-aanroepen buiten de template (eigen scripts, tests) geven nu `requestId` mee in de opties (`WithUserOptions`); `createRouteKit({ permissions, audit })` krijgt de acties uit `src/shared/audit.ts` (`defineAuditActions({})` is genoeg). Nieuwe migratie `audit_log` met `app.request_id()` (`db/migrations/`); draai `pnpm db:generate`. Wat verandert voor een app: admin-acties laten een onwijzigbare regel achter in `app.audit_log`; `ctx.audit` is beschikbaar voor eigen acties.
- **Roadmap-vinkjes afgedwongen (`check:roadmap`).** `pnpm check:roadmap` (ook in `gate:fast` en dus in pre-push en CI) meldt ten opzichte van het afsplitspunt met `origin/main` een nieuw of gewijzigd `[x]` in `docs/roadmap.md` zonder PR-nummer, testpad of checknaam erachter, een genoemd bestand dat niet bestaat, en een spec die naar `gebouwd` gaat zonder bewijs (`scripts/kit/check-roadmap.mjs`, spec `docs/specs/roadmap-vinkjes.md`). Bestaande vinkjes blijven ongemoeid. Wat verandert voor een app: een app met een roadmap vult bij elk nieuw vinkje bewijs in, en zet bewijs achter `status: gebouwd # …` in een spec; zonder leesbare `origin/main` faalt de check zoals `check:migrations` (`git fetch origin main`). Wat de eigenaar moet doen: niets. Conflicten: alleen als de app `scripts/kit/gates.mjs`, `scripts/kit/check-docs.mjs` (nu met exports) of de `gate:fast`-regel in `package.json` zelf aanpaste.
- **Mergen en force-push dicht voor elke rol; runner en migraties tegen `origin/main` (WS-04a).** Het rolhek weigert nu ook voor de hoofdsessie `gh pr merge` (ook `--auto`), `gh api` naar `…/merge`, `…/merges` of `…/auto-merge` met elke methode (ook GET op `…/pulls/<n>/merge`; lees de status met `gh pr view --json merged`) en de GraphQL-mutaties `mergePullRequest`, `enablePullRequestAutoMerge` en `mergeBranch` (`ghForbidden`), en elke force-push: `--force` (ook afgekort vanaf `--forc`), `-f` (ook `-fu`/`-uf`), `--force-with-lease[=…]`, `--force-if-includes` en een refspec met `+` (`gitForbidden` in `.claude/hooks/lib/rolhek.mjs`). Een migratie telt als gecommit als hij in de merge-base met `origin/main` staat, zoals `check:migrations`; een eigen, nog niet gemergde migratie mag de agent dus wijzigen of hernoemen. Zonder leesbare `origin/main` valt het rolhek terug op `HEAD` en noemt de weigering `git fetch origin` (`committedIn` in `.claude/hooks/rolhek.mjs`). `scripts/runner.sh` (`pnpm test:db`, `pnpm ui:check`, `pnpm db:generate`) weigert lokaal ook gecommitte wijzigingen aan host-bestanden t.o.v. de merge-base met `origin/main`, en weigert als `origin/main` onleesbaar is; in CI (`CI=true`) blijft het de controle tegen `HEAD` (ADR 0025 punt 4, regel in ADR 0009). Wat verandert voor een app: mergen doet alleen de eigenaar, ook vanuit de hoofdsessie; een branch die `scripts/`, `package.json` of een ander host-bestand wijzigt, draait de runner lokaal pas met `--sta-wijzigingen-toe`. Wat de eigenaar moet doen: vóór `pnpm test:db` of `pnpm ui:check` `git fetch origin`; bij een eigen PR op host-bestanden de wijziging lezen en de vlag gebruiken. Conflicten: alleen als de app `.claude/hooks/`, `scripts/runner.sh` of `docs/adr/0009-…` zelf aanpaste.
- **Railgaten: testpaden, configs en de docs-rol (WS-02).** `test/**` en de configs die checks bepalen (`vitest.config.ts`, `playwright.config.ts`, `vite.config.ts`, `.prettierrc.json`, `.prettierignore`, `Dockerfile`, `.dockerignore`, `db/test.env`, `docs/nieuwe-app.md`) zijn gate-paden (`.claude/gates.json`, gespiegeld in CODEOWNERS en `ask`). Het rolhek behandelt bestaande hulpbestanden in testpaden apart: fixtures (`test/rails/fixtures/`) en `test/setup/` wijzigen of verwijderen is een gate, andere hulpbestanden verwijderen ook, wijzigen geeft een melding (`existingTest` in `.claude/hooks/lib/rolhek.mjs`). Een fixture of setupbestand dat als testbestand heet (`*.test.*`) is net zo vergrendeld. De docs-rol schrijft alleen nog `docs/reviews/`, `docs/operations/`, `docs/README.md`, `docs/gouden-pad.md`, `README.md` en `CHANGELOG.md`; `check-docs` faalt als `schrijfrecht` van een rol overlapt met `gates` (`schrijfrechtViolations` in `scripts/kit/check-docs.mjs`); alleen de bestandsnaam-gates uit `testpaden` (`**/*.test.*`, `**/*.spec.*`) tellen daarbij niet, map-gates als `test/**` en `e2e/**` wel, met de tester als uitzondering. Wat verandert voor een app: deze configs, fixtures en setup wijzigen vraagt in de hoofdsessie akkoord en is voor subagents dicht; in CI vraagt de diff-guard het label `gate-wijziging`. Wat de eigenaar moet doen: niets, tenzij de app eigen rollen of `schrijfrecht` heeft: draai `pnpm ratchet` en los een overlap op. Conflicten: alleen als de app `.claude/gates.json`, `.claude/settings.json`, `.github/CODEOWNERS`, `.claude/hooks/` of `.claude/agents/docs.md` zelf aanpaste.
- **MCP-tools onder het rolhek (WS-06).** De rolhek-matcher vangt nu ook `mcp__.*` (`.claude/settings.json:129`). Een MCP-tool die niet exact in de nieuwe lijst `mcpLezen` in `.claude/gates.json` staat, vraagt in de hoofdsessie goedkeuring en wordt voor elke subagent geweigerd (`.claude/hooks/lib/rolhek.mjs:115`); ontbreekt de sleutel, dan faalt het rolhek dicht. Architect, tester en docs hebben daarnaast `disallowedTools: mcp__*`. Wat verandert voor een app: connectors (bijv. Supabase, Vercel) zijn voor subagents dicht en vragen in de hoofdsessie elke keer akkoord. Wat de eigenaar moet doen: read-only tools die vrij mogen, met exacte naam in `mcpLezen` zetten (gate-wijziging). Conflicten: alleen als de app `.claude/gates.json`, `.claude/settings.json`, `.claude/hooks/` of `.claude/agents/` zelf aanpaste.
- **Werkstraat-hooks in de juiste map; uitgesloten commando's kloppen met `package.json` (WS-03).** De werkstraat-hooks nemen hun root, net als het rolhek, uit de git-root van `cwd` in de payload (terugval `CLAUDE_PROJECT_DIR`), dus in een worktree draaien Stop en "groen vóór klaar" op de gewijzigde code (`.claude/hooks/lib/root.mjs`). `excludedCommands` en `ask`: `db:reset` en `db:types` (bestonden niet) weg, `db:generate` en `check:snapshot` erbij; `test/rails/excluded-commands.test.ts` bewaakt dat. Reviewer en security-review diffen tegen `origin/main`. Wat verandert voor een app: `pnpm db:generate` en `pnpm check:snapshot` vragen nu goedkeuring en draaien buiten de sandbox. Wat de eigenaar moet doen: vóór een review `git fetch origin`. Conflicten: alleen als de app `.claude/settings.json`, `.claude/hooks/` of `.claude/agents/reviewer.md` zelf aanpaste.
- **`.claude/settings.json`: dode deny-regels `Read(!.env.example)` en `Edit(!.env.example)` weg.** Claude Code las de `!` als letterlijke padnaam, niet als uitzondering. Wat verandert voor een app: niets in gedrag; `.env.example` was en blijft voor agents onleesbaar via `.env.*` (permissieregel én sandbox). Wat de eigenaar moet doen: niets. Conflicten: alleen als de app deze regels in `.claude/settings.json` zelf aanpaste.
- **ADR 0026 en drift-correcties in docs en rules.** Wat verandert voor een app: niets aan de code; ADR 0010, 0013, 0014, framework §6 en §11a, `.claude/rules/database.md` en `web.md` volgen de gebouwde stand. Conflicten: alleen als een app deze teksten zelf wijzigde. Wat de eigenaar moet doen: niets.
- **ADR 0025 (geaccepteerd): werkstraat tot de merge en modelkeuze per spec.** Wat verandert voor een app: nog niets. Alleen besluittekst; rails, hooks, settings en skills volgen in aparte PR's, elk met een eigen notitie. Wat de eigenaar moet doen: niets bij deze update. Conflicten: geen bij app-ADR's vanaf `0100` (ADR 0006); `docs/adr/0009-…` kreeg één regel, en die geeft alleen een conflict als de app die ADR zelf wijzigde.
- **`docs/nieuwe-app.md` bij de repo: bootstrap, `pnpm dev`, `pnpm db:migrate` en een ruleset met verplichte checks.** Wat verandert voor een app: niets aan de code; alleen het playbook. Wat de eigenaar moet doen: een app die vóór deze versie is opgezet, heeft mogelijk geen git-hooks (`scripts/doctor.sh` meldt dat; dan `scripts/bootstrap.sh`) en een ruleset zonder verplichte checks (vergelijk met fase 6.2). Conflicten: geen, de app wijzigt `docs/nieuwe-app.md` niet.
- **`scripts/cloud-setup.sh` en README-sectie Cloud.** Setup-script voor een cloudomgeving van Claude Code: mise (gepind, van github.com), `mise install`, `pnpm install --frozen-lockfile`, `lefthook install`. Wat verandert voor een app: niets lokaal. Wat de eigenaar moet doen: alleen voor cloudsessies de omgeving instellen (README, Cloud). Conflicten: alleen als de app de README-sectie **Controles** direct erboven wijzigde.
- **`scripts/github-ruleset.sh`: ruleset `main` voor een app-repo.** Zet via `gh api` PR-plicht, geen force push of delete, opgeloste gesprekken, merge en squash, en de verplichte checks uit `.github/workflows/` (`--zonder-codeql` voor een private repo zonder GHAS). Wat verandert voor een app: niets vanzelf. Wat de eigenaar moet doen: een bestaande app kan het script één keer draaien (`scripts/github-ruleset.sh <owner>/<repo>`); opnieuw draaien werkt de ruleset bij. Conflicten: geen.
- **`scripts/runner.sh`: images eerst binnenhalen, met time-out en herkansing.** `pnpm test:db`, `pnpm ui:check` en `pnpm db:generate` doen eerst `docker compose pull` (300 s per poging, drie pogingen) en stoppen met een duidelijke fout als de registry blijft hangen, in plaats van de 30 minuten van `gate:slow` op te maken. Wat verandert voor een app: niets aan het testgedrag. Wat de eigenaar moet doen: niets. Conflicten: alleen als de app `scripts/runner.sh` zelf wijzigde.
- **`pnpm pr:verify` negeert ongetrackte lokale `.claude/`-bestanden (`werkmapNegeer`, ADR 0031 besluit 5).** `.claude/gates.json` krijgt `werkmapNegeer` (`.claude/launch.json`, `loop.md`, `output-styles/`, `routines/`, `scheduled_tasks.json`, `workflows/`), gelezen uit `origin/main`; alleen ongetrackte bestanden eronder tellen niet als vuile werkmap (`scripts/kit/pr-verify.mjs`). `check-docs` faalt als een pad in de lijst getrackt is of niet onder `.claude/` valt. `.vitest/` staat nu in `.gitignore`. Wat verandert voor een app: een app die `.claude/routines/`, `workflows/` e.d. in git heeft, krijgt een rode `check-docs`; commit die bestanden niet, of haal het pad uit `werkmapNegeer`. `.mcp.json` kan niet in de lijst: committen of in `.gitignore`; `.claude/commands/` mag er wel in. Wat de eigenaar moet doen: niets. Conflicten: alleen als de app `.claude/gates.json` of `.gitignore` zelf aanpaste.
