# Roadmap-archief

## Summary (English)

Archive of the ticked roadmap items: first the decisions taken, then the built work per phase and part, each item with
its evidence (PR, ADR or test) and the done-when criteria that closed a part. It is reference only; open work, also from a
finished part, stays in `docs/roadmap.md`. When a phase closes, its recalibration line (date, reading-path size and trend)
is written here under that phase heading, where `check:roadmap` reads it. The Dutch text below is the original, kept
unchanged.

Afgevinkte items uit [de roadmap](roadmap.md), per fase en stuk met hun bewijs en de **Klaar als**-criteria. Alleen naslag: open werk, ook uit een afgerond stuk, staat in de roadmap.

## Besluiten (afgevinkt)

- [x] Provider-neutraal — ADR 0002
- [x] Auth in de API met Better Auth, sessiebeleid en MFA — ADR 0003
- [x] Postgres 17, rollen, dbmate, pgTAP — ADR 0004
- [x] Node 26, pnpm 11, TypeScript 6.0, GitHub App, toon van de regels — ADR 0005
- [x] App uit de template: koppeling, merge-commits voor updates, ADR-nummers, tussentijdse ruleset — ADR 0006
- [x] CSRF-controle en testmatrix — ADR 0007
- [x] Grens tussen core en app — ADR 0008
- [x] Tests buiten de sandbox: runner-container — ADR 0009
- [x] Schema `better_auth` — ADR 0010
- [x] Railwerk: rolhek, geteste hooks, ratchet, gate-register, feiten, vijf rollen, diff-guard — ADR 0011
- [x] Uitnodigen en MFA in Better Auth — ADR 0013
- [x] Datapad: `withUser()` met `pg`, transactie per request, Drizzle als `tx` — ADR 0012
- [x] Werkstraat tot de merge: reviewer vóór push en PR, stap Opleveren — ADR 0025 (WS-02, 03, 04a, 04b, 06 gebouwd, 04b: skill `opleveren`, bewijs `test/rails/opleveren-skill.test.ts`; open:
      WS-05 modelkeuze, zie `docs/reviews/2026-10-12-werkstraat.md`)
- [x] Account blokkeren: `blocked_at` in `better_auth`, schrijfrecht voor `app_definer`, sessies direct ingetrokken — ADR 0026 (gebouwd in #117)
- [x] Taal: alleen Nederlands, teksten in `src/web/copy` en `src/core/web/copy`; geen meertaligheid in de template (besluit eigenaar 2026-10-10)
- [x] Snellere beslisroute: principes P1–P7, lanes, meten; ADR 0023 vervangen door 0029 — ADR 0029 (#162; meethook en `pnpm meting` #163)
- [x] CI-lus tot groen en opleveren — ADR 0030 (PR 1: skill `opleveren`, #149); PR 2 staat onder Geparkeerd
- [x] Duidelijker diff-guard en `pnpm pr:verify` tijdens de overgang — ADR 0031 (PR 1 #154, PR 3 #155); PR 2 staat onder Volgende
- [x] Volledige UI-catalogus als bron voor agents en `/design-system` — ADR 0028 (`test/rails/catalogus-coverage.test.ts`)
- [x] Herziening van ADR 0018–0022 en 0024 en de specs onder mandaat: bevestigd zoals besloten (eigenaar, 2026-11-23). De ADR's waren al
      samengevoegd in ADR 0043, 0049, 0050 en 0051 ("zelfde besluiten, compact"); de specs `accountbeheer-uitbreiding`, `eigen-account`,
      `rate-limit` en `lijstpagina` dragen de bevestiging, de open vragen van `accountbeheer-uitbreiding` volgens de aanbeveling.
- [x] Ontwikkelplatform: alleen Ubuntu/WSL2 (eigenaar, 2026-11-23)
- [x] Geen allow-regel voor `gh api`-leesaanroepen, zonder meting (eigenaar, 2026-11-23) — spec `cloud-pr-route`, M1
- [x] Zelfinstallatie in de cloud: OV-1 t/m OV-4 volgens de aanbeveling (eigenaar, 2026-11-23) — spec `cloud-zelfinstallatie`

## Gebouwd

Per fase en stuk; het bewijs staat bij elk item. Een **Klaar als** sluit een stuk af.

### Fase 0 — Bewijs

Bewijs: PR #11 (`pnpm test:db` door de eigenaar, 2026-10-09: Vitest 17/17, pgTAP 10/10; `pnpm dev` bij #9).

Eerst door de eigenaar op de eigen machine (de agent gebruikt geen Docker):
- [x] `docker compose --env-file .env.local up -d --build --wait`: image met pgTAP bouwt, `db/init` draait vóór "healthy"
- [x] Baseline-migratie draait als `app_migrator` met dbmate

Daarna (de PR mag het minimum uit stuk 1 meenemen dat hiervoor nodig is: `pg`, Vitest, tsconfig):
- [x] `withUser()` met `pg` in `src/core/api/db`: `SET LOCAL ROLE` + `set_config(…, true)`; lektest over parallelle requests, nul lekken;
      na elke request `current_user = session_user`; `api_user` ziet zonder `withUser()` niets
- [x] Dezelfde test via PgBouncer (transaction mode) als compose-profiel `pooler`
- [x] FORCE RLS: bewijzen dat `app_migrator` (geen superuser) onder RLS valt; `app_definer` ziet alleen rijen via een eigen policy
- [x] Meten: twee verbindingen per request (sessie + `withUser`), latency lokaal
- [x] Contract vastleggen: `Actor`, type van `tx` (pg of Drizzle), `testing.ts` voor geïnjecteerde transacties
      (vastgelegd in ADR 0012: `tx` wordt een Drizzle-transactie; de savepoint-variant van `testing.ts` bouwt stuk 3a)
- [x] Uitkomst in een ADR "Datapad" (volgende vrije nummer in `docs/adr/`)

Verplaatst naar fase 1, stuk 2 (heeft Better Auth nodig): `session_strength` via after-hook op 2FA-verificatie, `cookieCache` uit, intrekken werkt direct.

### Fase 1 — Fundament

Eén branch per stuk; een groot stuk mag in deel-PR's, een spec in een eigen PR ervoor. Een stuk is klaar als elk punt onder **Klaar als** met een
checkuitslag of testuitvoer in de PR staat. Core-onderdelen komen in `src/core/`, app-code en de referentie-feature in `src/{api,web,shared}`
(ADR 0040). Rails en test-infra komen vóór de code die ze bewaken.

- [x] ADR 0027: taakgebonden beschermde broncode, bewijsgebonden ADR/spec-statussen, documentatielabel en automatische runner/CI-opvolging
  (specs taakmandaat-frameworkwerk en taakmandaat-vervolg; #130, #144)

#### 1. Skelet, rails en test-infra

- [x] `mise.toml`, `.gitattributes`, `.editorconfig`, browserslist, `pnpm-workspace.yaml`, `.env.example` (bestanden staan er; nog niet in gebruik)
- [x] `docs/nieuwe-app.md`: setup-playbook voor Claude Code (machine → repo → koppeling → stack → databasebewijs)
- [x] `tsconfig` (flags uit framework §4), TypeScript `~6.0.3`; aliassen via `package.json` `imports`; hoe Node `server.ts` draait, bewezen met `pnpm dev` (#8, #9)
- [x] Vite + React in `src/web`, Hono in `src/api` met `src/api/server.ts`, Vite-proxy `/api`, headers/CSP in Vite; poorten via `WEB_PORT`/`API_PORT` (#8)
- [x] Eén publieke route `GET /api/health` (uitzondering in framework §3) en een pagina die hem toont via de client in `src/core/web/lib/api-client.ts` (#8; de pagina is vervallen in #29 zodra er een ingelogde startpagina was, framework §3)
- [x] ESLint 10 flat config: strictTypeChecked, `consistent-type-assertions: never`, `switch-exhaustiveness-check`; Prettier (#9)
- [x] Rails vooraf: dependency-cruiser (lagen, core → app verboden, geen cycles) en `no-restricted-imports`/`no-restricted-syntax`
      (elementen, `fetch`, env, `SET ROLE`, `set_config`, `hono` buiten core, niet-letterlijke `import()`) — elk met een fixture die bewijst dat hij faalt,
      ook voor bekende omzeilingen (alias, re-export, bracket-notatie) (#9: `test/rails/`)
- [x] Ratchet: `.kit/baseline.json` + `pnpm ratchet:update`, ESLint bulk-suppressions + `lint:prune`; faalt in beide richtingen (#9: `test/rails/ratchet.test.ts`)
- [x] Gate-register `scripts/kit/gates.mjs` en eerste `scripts/kit/feiten.mjs` (gates, ADR-statussen, volgende vrije migratie- en ADR-nummer) (#9)
- [x] Vitest-projecten `unit` en `int`; Playwright in `e2e/`; `pnpm test:db` (integratie + `pg_prove`) en `pnpm ui:check` in de runner-container van ADR 0044 (#9, #11)
- [x] `scripts/bootstrap.sh`, `scripts/doctor.sh` (versies, inotify, sandbox, Docker, jq, bubblewrap; `--quick` voor de SessionStart-hook) (#9)
- [x] dbmate en Betterleaks gepind in `mise.toml`; dbmate via script (#9)
- [x] `pnpm dev`: Docker-check, `.env.local`, `compose --env-file .env.local up --build --wait`, migraties, Hono + Vite (met headers/CSP) (#8, #9)
- [x] lefthook (pre-commit: format, lint op staged, Betterleaks; pre-push: `gate:fast`) (#9)
- [x] `gate:fast` (eerste versie: lint, typecheck, unit, dependency-cruiser) (#9; dependency-cruiser via `pnpm ratchet`)
- [x] `ci.yml` (`ubuntu-24.04`, mise-action, Actions op SHA, `permissions: read-all`, concurrency) met job `gate:fast` — het commit met
      `.github/workflows/` pusht de eigenaar (#12)

**Klaar als:** `pnpm gate:fast` groen (uitvoer); pre-commit houdt een commit met `any` of `as` tegen (uitvoer); elke fixture-test van de
rails groen (ook de omzeilingen); de ratchet-test bewijst beide richtingen; de isolatietest uit ADR 0044 groen; CI-job `gate:fast` groen op de PR;
de eigenaar bevestigt dat `pnpm dev` op een verse machine de pagina met `/api/health` toont.

#### 2. Auth

Spec eerst (migraties en routes).
- [x] Better Auth (gepind) in `src/core/api/auth`, schema `better_auth`: tabellen via `auth generate` → migratie, `__Host-`-cookie, sessiebeleid, rate limit in database (#18)
- [x] `session_strength` als sessieveld (`input: false`, standaard `password`), gezet in een after-hook op 2FA-verificatie, doorgegeven aan `withUser()`; `cookieCache` uit (#18)
- [x] ~~Rolcontrole in auth-hooks (admin: geen magic link) via een `security definer`-functie van `app_definer`, niet via grants~~ — vervallen: geen magic link (ADR 0043, alleen two-factor)
- [x] Inloggen, aanmelden, reset, e-mailverificatie via Mailpit; geen account-enumeratie; GET-links die een sessie maken, bevestigen met een POST — volgens ADR 0043: aanmelden en "wachtwoord vergeten" dicht; uitnodigen via de reset-flow, e-mail geverifieerd bij accepteren (#18, #28, #29)
- [x] MFA met inschrijfscherm; admins zonder magic link en zonder `trustDevice` (#18, #29; geen magic link, ADR 0043)
- [x] CSRF-middleware (testmatrix uit ADR 0041), `bodyLimit`, `secureHeaders()`, `onError` met `{ code, requestId }` (#16)
- [x] Env-schema met `APP_ENV` en de regels uit framework §6 (Secrets) (#16)
- [x] `scripts/seed` via de auth-API: gebruiker per rol, admin met vast lokaal TOTP-geheim (#19; per rol uit `ROLES` sinds #29)

**Klaar als:** één test per rij van de CSRF-matrix groen; een ingetrokken sessie geeft bij de volgende request 401; een admin-sessie zonder MFA
heeft sterkte `password`; de Better Auth-client stuurt bij sign-out `Content-Type: application/json`; per Secrets-regel een env-test die faalt
bij opstart; e2e-inlog per rol tegen de echte stack groen.

#### 3. Secure route en gebruikersbeheer (referentie-feature)

Gebruikersbeheer is het voorbeeld waar agents van kopiëren: een gebruiker beheert eigen profiel en sessies; een admin (MFA verplicht) zoekt
gebruikers met cursor-paginering, kent rollen toe en trekt ze in, blokkeert gebruikers. Elke nieuwe route, permissie of migratie: eerst een spec.

**3a. Backend-kern**
- [x] `defineRoute()` met `ctx.actor`, `createRouteKit`/`createApp` (ADR 0008), getypte client (contracten in `src/shared/contracts`), types per resource
- [x] `withUser()` met foutvertaling; Drizzle-schema uit de catalogus met branded IDs (`pnpm db:generate`)
- [x] Foutcoderegister, `limits.ts`, `assert()`, `unsafeCast()`, `Cents`, cursor-contract — met uitbreiding door de app (ADR 0008)
- [x] `user_roles` (FK naar `better_auth."user"`), `can()` met permissietabel van de app, MFA-eis afgeleid uit de rol in `can()` én RLS-helper, admin-test zonder MFA
- [x] pgTAP-invarianten (RLS geforceerd, geen TRUNCATE/REFERENCES/TRIGGER, `better_auth` dicht), racetest-patroon
- [x] Functiecatalogus in pgTAP (framework §6): elke functie client of intern, grants passend, actorcontrole, `search_path = ''`
- [x] Testkit in `src/core`: `asUser(rol)`, factories, savepoint per test

**3b. Frontend-basis**
- [x] TanStack Router met guards + ErrorBoundary; API-client (401 → inloggen, `ApiError`)
- [x] `AsyncView`, `<Form>`/`<FormField>`, `lib/format.ts`, `lib/env.ts`

**3c. Tokens en UI-kit**
- [x] Tokens in drie lagen, `@custom-variant dark`, basiskit Button, Input, Field, Card, Dialog (codemod vervalt: componenten met de hand op de tokens, geen `shadcn add`)
- [x] Contrasttest over recepten (bewijst ook dat een bekende foute kleur faalt), `scanAxe`, `/design-system` alleen in dev
- [x] Woordenlijsttest op `src/web/copy` en `src/core/web/copy` (`src/web/copy/woordenlijst.test.ts`, met zelftest) (#33)
- [x] `scanAxe`-uitzonderingen: geen, en een lintregel houdt ze tegen (`rails/axe-import`: alleen `e2e/support/axe.ts` gebruikt axe;
      `rails/axe-uitzondering`: geen `disableRules`/`exclude`/`include`/`options` daarin), fixtures in `test/rails/eslint.test.ts`
- [x] `check:catalogus`: AST-index van beide UI-mappen, publieke barrel-exports en bereikbare voorbeelden met eindige stringvarianten;
      dezelfde index voor agents en `/design-system`, zonder uitzonderingen (ADR 0048, `test/rails/catalogus-coverage.test.ts`,
      `src/web/features/design-system/component-index.test.tsx`; `gate:fast`: 1.186 tests groen, `docs/reviews/design-system-coverage.md`)
- [x] Toasts standaard in de basiskit (besluit eigenaar 2026-10-10, zelf gebouwd zonder dependency): `ToastProvider` in `main.tsx`, `Toaster` in de AppShell en
      `useToast().success/error` met `aria-live`, op `/design-system` en in `check:catalogus` (`src/core/web/ui/toast.test.tsx`).
      Bestaande `Notice`-meldingen na een mutatie zijn nog niet omgezet (aparte taak; let daar op toasts onder een open modale `Dialog`, die inert is, en op pauze bij hover/focus, WCAG 2.2.1)
- [x] `/design-system` als echte pagina (besluit eigenaar 2026-10-10): onder `/_app` in de AppShell, met menu-item en `can()`-guard, ook in
      productie; vervangt "alleen in dev" hierboven en in framework §6 en §7. Eerst een spec (#44, ADR 0048, #51)
- [x] UI-kit uitgebreid: native controls en feedbackbasics (#145, spec ui-kit-basics) en een doorzoekbare combobox met collectie-primitieven (#150,
  spec ui-collections); allemaal in `check:catalogus` en op `/design-system` (`src/core/web/ui/`)

**3d. De feature**
- [x] Eerste feature met de hand door alle lagen (uit fase 2: dit is die feature); app-gegevens uit `better_auth."user"` via een `security definer`-view
- [x] `docs/gouden-pad.md` (≤ 1 pagina) met verwijzingen naar de bestanden van deze feature

**3e. Gebruikersbeheer, gebouwd** (open: ST-02 onder Volgende)
- [x] Admin blokkeert en deblokkeert een gebruiker; blokkeren trekt alle sessies direct in (de laatste-admin-regel geldt ook hier)
      (spec `accountbeheer-uitbreiding` AC-11..14 en 22..24, ADR 0043, #117: `db/tests/account_blocking.sql`,
      `test/api/account-blocking.int.test.ts`, `e2e/account-blocking.spec.ts`, `src/core/api/auth/blocked.test.ts`)
- [x] Gebruiker bekijkt en beëindigt de eigen sessies (spec `eigen-account`, deel 2; `test/api/eigen-account-deel2.int.test.ts`,
      `e2e/eigen-account-deel2.spec.ts`, `src/web/features/account/account-deel2.test.tsx`)
- [x] Gebruiker wijzigt het eigen wachtwoord en de eigen naam (spec `eigen-account`, ADR 0043; `test/api/eigen-account.int.test.ts`,
      `e2e/eigen-account.spec.ts`, `src/web/account.test.tsx`)
- [x] Gebruiker wijzigt het e-mailadres, met bevestiging naar het oude en het nieuwe adres (spec `eigen-account`, deel 2, ADR 0024)


**3f. Basis die elke app nodig heeft**
- [x] Lijstpagina-patroon: zoeken, filteren en sorteren in de search params, op het cursor-contract en `Table`; `new:resource` gebruikt het
      (spec `lijstpagina`; AC-8: `test/rails/new-resource-lijst.test.ts`, sjablonen in `scripts/kit/templates/`, voorbeeld `src/web/features/accounts`). Accounts en de generator zijn klaar; `check:new-resource` slaagt (AC-8)
- [x] `ConfirmDialog` in de kit voor destructieve acties (focus op Annuleren, `busy` blokkeert sluiten), op `/design-system` en in
      `check:catalogus` (`src/core/web/ui/confirm-dialog.test.tsx`, `e2e/design-system.spec.ts`)
- [x] Schil toegankelijk: paginatitel per scherm (`useDocumentTitle` via de h1, app-naam uit `src/web/index.html`), skip-link naar de inhoud,
      focus naar de h1 na een routewissel (`src/core/web/ui/app-shell.test.tsx`, `e2e/shell.spec.ts`)
- [x] Rate limit voor app-routes in `defineRoute` (nu alleen in Better Auth), met grenzen uit `limits.ts` en foutcode `RATE_LIMITED`
      (spec `rate-limit`; `app.consume_rate_limit`, `src/core/api/http/rate-limit.test.ts`, `test/api/rate-limit.int.test.ts`, `e2e/rate-limit.spec.ts`)
- [x] Mail-layout in core: één basissjabloon (HTML en platte tekst, afzender, voettekst) met snapshot-test; uitnodiging gebruikt hem
      (`src/core/api/mail/layout.ts`, escaping en alleen http(s)-links getest)
- [x] Generatorlijst met zoeken en sorteren (#111, #113) en lijstpagina-patroon in de kit (#92, #114); de generatorhandlers blijven bewust 501
- [x] `favicon` (`src/web/public/favicon.svg`), `<meta name="robots" content="noindex, nofollow">` met een `robots.txt` die crawlen toestaat (anders ziet een crawler de noindex niet) (`test/ui/public.test.ts`)

**Klaar als:** unit, pgTAP (elke policy op naam plus de invarianten), integratie, racetest "rol toekennen", e2e per rol en axe op 375 en
1280 px groen (uitvoer); een test per verboden rol per route; een test bewijst dat een app een permissie, foutcode en componentvariant
toevoegt zonder `src/core` te wijzigen; een core-test bewijst dat `createApp` geen route buiten `defineRoute` toelaat.

#### 4. Rails afronden

Elke regel uit `AGENTS.md` die een check kan zijn, wordt een check; een check telt pas met een fixture die bewijst dat hij faalt.
- [x] `check-secdef` voor security definer-views (zoals `app.accounts`): barrier, actorfilter, namen met schema, eigenaar; fail-closed bij
      materialized views, opties of naam wijzigen via `alter`, views in dynamische SQL en set-operaties (`test/rails/fixtures/secdef-views/`)
- [x] Roadmap-vinkjes afdwingen: `check:roadmap` (blokkerend, in `gate:fast`; `scripts/kit/check-roadmap.mjs`) meldt een nieuw of gewijzigd `[x]` in
      `docs/roadmap.md` zonder bewijs erachter (PR-nummer, testpad of checknaam) en een spec die naar `gebouwd` gaat zonder bewijs; met fixtures
      (`test/rails/check-roadmap.test.ts`, `test/rails/fixtures/roadmap/`)
- [x] ESLint-regels: functielengte (60 / 120 in `.tsx`, niet in tests), max-params 3, max-depth 3 met fixtures (#35); `useQuery`/`useMutation` alleen in
  `queries.ts`, `useForm` alleen in de wrapper, geen `console.error` in `queries.ts` en de API-client (#36)
- [x] `check-docs` in de ratchet: paden en scripts tussen backticks, links in `docs/`, statussen, "Hergebruik en UX", CODEOWNERS = `ask` (#34)
- [x] `check-policies` (elke policy een pgTAP-assert op naam, in `test:db`) en het bundelbudget (JS 260 kB, grootste chunk 115 kB, CSS 15 kB gzip, in `gate:fast`) (#38)
- [x] `check-secdef`: eigenaar en `search_path` in de database via de functiecatalogus in pgTAP (`db/tests/functies.sql`, #23) en `check:secdef` in `gate:fast` op de
  migraties (`search_path = ''`, namen met schema, eigenaar `app_definer`; fixtures in `test/rails/fixtures/secdef/`) (#60)
- [x] `check:migrations`: geen gecommitte migratie gewijzigd, verwijderd of hernoemd t.o.v. het afsplitspunt met origin/main, namen en versies uniek, in
  `gate:fast`; CI haalt daarvoor de volledige geschiedenis op (`test/rails/check-migrations.test.ts`)
- [x] `gate:slow` = `test:db` (met `check-policies`) + `ui:check` + `check:snapshot` (snapshot en Drizzle-schema zonder verschil) (#38)
- [x] Diff-guard met label `gate-wijziging` en goedkeuring op exact de head-SHA, met tabeltests per geval: gebouwd, nog niet verplicht (ADR 0045 punt 17,
  `scripts/kit/diff-guard.mjs`, `.github/workflows/guard.yml`, #62); verplicht bij de overstap op de GitHub App (ST-01)
- [x] Scripts uit `excludedCommands` (`test:db`, `ui:check`, `gate:slow`, `db:generate`, `check:snapshot`) bestaan in `package.json`, alle vijf in de runner van ADR 0044
      Bewezen door `test/rails/excluded-commands.test.ts` (WS-03)
- [x] CI: `gate:slow`-job, gewijzigde tests als lijst, `guard.yml` (PR-code alleen als data, met de diff-guard), CodeQL, osv-scanner (PR + wekelijks;
      uitzonderingen met reden en `ignoreUntil`), Betterleaks (versie gepind in `mise.toml`), Renovate (gegroepeerd, blokkeert TS 7)
      Eerst, als eigen PR (volgorde punt 1): `gate:slow`-job met de Postgres-image uit `db/docker/`, osv-scanner en Renovate
      Gebouwd: `gate:slow`-job (#59), osv-scanner en Renovate (#61), `guard.yml` met de diff-guard (#62), CodeQL (`codeql.yml`,
      `security-extended`, TypeScript en workflows) en Betterleaks over de hele geschiedenis (job `secrets`, versie gepind in
      `mise.toml` in plaats van een image op digest). Gewijzigde of verwijderde tests als lijst staan in de samenvatting van de
      diff-guard (`scripts/kit/diff-guard.mjs`, "Gewijzigde of verwijderde tests"; op elke PR via `guard.yml`)

**Klaar als:** tabel in de PR met per regel uit `AGENTS.md` de check en de fixture-test die bewijst dat hij faalt (alle fixture-tests groen);
CI weigert `any`, een databaseclient in `src/web`, een route buiten `defineRoute` en een gewijzigde migratie (uitvoer);
de bewaker houdt een afgezwakt check-script tegen; regels zonder check staan met reden als roadmap-item.

#### 5. Agent-opzet

- [x] `AGENTS.md`, `CLAUDE.md`, padregels, spec-sjabloon, DoD (tekst; nog niet afgedwongen)
- [x] Rolhek-hook + `.claude/gates.json` (één lijst voor hook, diff-guard, CODEOWNERS en `ask`), met tabeltest van echte payloads incl. omzeilingen (#40; `check-docs` vergelijkt hem met CODEOWNERS en `ask`)
- [x] "Groen vóór klaar" (SubagentStop developer) en de overige hooks uit framework §8, elk met timeout en tabeltest (#41)
- [x] Vijf subagents (architect, developer, tester sonnet, reviewer opus, docs) met `model`, `maxTurns`, "eerst de feiten" (#42)
- [x] Skills (spec, nieuw-route, nieuw-scherm, nieuw-component, migratie, release, security-review) met `!`-injectie uit `scripts/kit/feiten.mjs`
      (routes, permissies, foutcodes, componenten) (#42; `release` volgt in fase 3)
- [x] `pnpm new:resource <naam>` afgeleid uit het gouden pad (ADR 0047): spec-skelet, daarna werkstraat-stap 2 met 501-handlers; `check:new-resource` als eigen CI-job
- [x] AC→test-check en risico-overzicht in de diff-guard (ADR 0046 P5; #167, #170): `check-docs` controleert dat elk AC-id van een gebouwde spec een test heeft
      (`test/rails/check-docs-ac.test.ts`), de diff-guard toont nieuwe of gewijzigde migraties, permissiesleutels, routes en contractwijzigingen (`test/rails/diff-guard-risico.test.ts`)
- [x] Prompts versoepelen (ADR 0046 punt 27, 28 en 32; #174): lijst `voorReview` in `.claude/gates.json`, Edit-regels in `ask` = `voorReview` (spiegelregel in `check-docs`), het rolhek meldt
      op andere gate-paden alleen "noem het in de PR"; `src/api/app.ts` en `src/shared/permissions.ts` zijn geen gate meer
      (`test/hooks/rolhek-voorreview.test.ts`, `test/rails/check-docs-voorreview.test.ts`)

**Klaar als:** per hook een tabeltest die hem met echte invoer aanroept en de exitcode controleert (blokkeert wat moet, laat door wat mag), groen;
code uit `pnpm new:resource` haalt `gate:fast`; drie testopdrachten door de hele werkstraat met per opdracht: ingegrepen hook of check, aantal beurten, correcties van de eigenaar.

#### 6. GitHub

- [x] `CODEOWNERS`, PR-template (bestanden; nog niet actief)
- [x] `pnpm app:init <slug> "<App-naam>"`: de handstappen uit `docs/nieuwe-app.md` (naam, README, titel) als script met test; de template-sectie verdwijnt
      (`scripts/kit/app-init.mjs`, `test/scripts/app-init.test.ts`)
- [x] `.vscode/extensions.json` en `.vscode/settings.json` (ESLint, Prettier, Tailwind), gelijk aan de gates

**Klaar als:** `check-github` groen; een test-PR van de bot is zonder review van de eigenaar niet te mergen; een push naar `main` wordt geweigerd;
de proef-app neemt een template-update over met conflicten alleen in bestanden die vooraf als verwacht zijn vastgelegd.

#### 7. Draaien buiten `pnpm dev`

Provider-neutraal: wat elke host nodig heeft, hoort in de template; de adapter per host blijft fase 3.
- [x] `startServer` neemt host en poort uit het env-schema: `API_HOST` (standaard `127.0.0.1`; de containerimage zet `0.0.0.0`) en `API_PORT`
- [x] Netjes stoppen: bij SIGTERM/SIGINT geen nieuwe verbindingen, lopende requests afmaken binnen `SHUTDOWN_TIMEOUT_MS` (standaard 10 s),
      daarna de pools sluiten via `onStopped` uit `src/api/server.ts` (`src/core/api/http/serve.test.ts`)
- [x] Request-logging in `src/core/api/obs/` (framework §6): één JSON-regel per request op stdout met `requestId`, routepatroon, status,
      gebruiker-ID, duur en databasetijd (tijd binnen `withUser`); geen body, query of PII. Eigen logger, geen dependency (besluit eigenaar
      2026-10-10); `createApp({ log })`, `server.ts` geeft `writeJsonLine` mee (`src/core/api/obs/request-log.test.ts`)
- [x] Readiness: `GET /api/ready` (200 `{ ok: true }` of 503 `{ ok: false }`) via `pingDatabase()` naast `GET /api/health` (liveness); uitkomst 1 s
      bewaard, hooguit één controle tegelijk, timeout 2 s; eigen verbinding met timeouts; regel in framework §3, ADR 0049 (`src/core/api/http/readiness.test.ts`, `test/datapad/ping.int.test.ts`)
- [x] `pnpm start` (`node src/api/server.ts`, geen buildstap voor de API) en een containerimage (non-root) die SPA en API op één origin serveert
      (ADR 0049, `Dockerfile`, CI-job `image` met `scripts/check-image.sh`; `src/core/api/http/web.test.ts`)

**Klaar als:** de image start met een niet-lokale `APP_ENV` tegen de lokale stack (uitvoer van de eigenaar); per request één logregel
(test); na SIGTERM eindigt een lopend request zonder afgebroken transactie (test); een opruimtaak verwijdert alleen verlopen rijen (test).

**Fase 1 klaar als:** verse machine komt met `bootstrap.sh` + `pnpm dev` tot een ingelogde app zonder extern account;
CI weigert `any`, een databaseclient in `src/web`, een route buiten `defineRoute` en een gewijzigde migratie;
de bewaker houdt een afgezwakt check-script tegen; `check-github` groen; elke rol logt in via e2e;
`gate:slow` draait in CI; de proef-app neemt een template-update over (stuk 6).

Ook gebouwd: rate limiting op app-routes (#87, spec `rate-limit`) met een requestId die de server zelf kiest (#83).

- [x] Audit log van admin-acties in core: migratie, `ctx.audit` en uitnodigen/opnieuw versturen in één transactie met de actie (ADR 0051, #128)

### Zonder fase (uit Volgende)

Afgevinkte items die onder `## Volgende` van de roadmap stonden, letterlijk overgenomen met hun bewijs, op twee verwijzingen
"het item hieronder" na: die noemen nu het roadmap-item bij naam.

- [x] **ST-04 (P0) — audit: vervolg** (ADR 0051, spec audit-log). Gebouwd in #128: migratie, `ctx.audit`, invite/reinvite; de spec
  `audit-log` staat op `gebouwd` sinds de AC-dekking compleet is (ADR 0103, bewijs `db/tests/audit_log.sql`). Audit voor de routes
  revoke en reset-link (met ST-02): bewijs `test/api/account-revoke.int.test.ts` en `test/api/account-reset-link.int.test.ts`
  (regels `core.account.revoke` en `core.account.reset_link`). Het scherm `/admin/audit` valt erbuiten: ADR 0051 punt 7 houdt het buiten
  de template; het staat als vervolgpunt bij ST-17.
  **Werk:** servergegenereerde request-ID, audit in de transactie, append-only-tabel met vaste grants en policies, getypte strict gevalideerde
  details (geen willekeurige payloads, e-mailadressen of vrije tekst), aparte core-auditwriter voor Better Auth-acties.
  **Klaar als:** audit wordt met de actie teruggedraaid; verboden schrijver en lezer geweigerd; auditdetails falen buiten de allowlist;
  een vervalste client-request-ID wordt niet gebruikt.
  aanleiding: #128
- [x] **ADR 0029 bouw: feature-lane en mini-spec** (punt 1–3, 7). Lane-herkenning in `check-document-status`, `docs/specs/_mini.md`, het
  frontmatterveld `sjabloon: mini` in `check-docs`, "Besluit en taakscope voorbereiden" in `docs/operations/agent-doorloop.md`; fixtures in `test/rails/`.
  aanleiding: 0029-snellere-beslisroute (verwijderd met het archief) (punt 1–7). Gebouwd in #199: lane.mjs (verwijderd, #700), `_mini.md`, `sjabloon: mini` in `check-docs`, statuscommit-controle (a)–(c).
- [x] **ADR 0031 PR 2: documentstatus als verplichte check.** `check-document-status` draait als eigen job `document-status`
  (`.github/workflows/guard.yml`) en staat in `requiredChecks` van `.claude/decisions.json`, zodat `pnpm pr:verify` een rode documentstatus ziet
  Gebouwd in #203; `gh api`-verificatie door de eigenaar op #202 (`diff-guard` op de head-SHA, app-id 15368). Dat is een fout in een rail (P2), geen meta-werk. Na PR 2 eist `gebouwd` een extra check (ADR 0031, "Gevolg voor gebouwd").
  aanleiding: `docs/operations/agent-doorloop.md` (besluit 2 van de inventaris)
- [x] **Vertrouwde basis uit het anker, niet uit de lokale origin/main.** Binnen een hook lezen rolhek, register en runnercheck hun
  configuratie uit het anker van de stub-lader (`RAILS_ANKER`, `rails/hooks/lib/objecten.mjs`), met hashcontrole van commit, trees en blob;
  bewijs `test/hooks/vertrouwde-basis-anker.test.ts`. Een omgebogen lokale ref (`movesTrustedBase` laat een fetch met een andere bron door)
  telt daardoor niet meer voor de hooks (met de nieuwe stub-lader; een sessie met een oude stub leest nog de lokale ref); scripts buiten een hook lezen nog de lokale ref, CI blijft de grens.
  aanleiding: `rails/hooks/lib/rolhek.mjs` (review van de PR voor ADR 0033 punt 1)
- [x] **Subagent-stop leest de JSON van vitest niet.** `rails/hooks/lib/werkstraat.mjs` zocht het rapport van `vitest --reporter=json` op stdout;
  vitest 5 schrijft het naar een bestand, dus de tester-stop meldde "geen uitvoer van vitest". Nu krijgt vitest `--outputFile.json=.vitest/json/tester-run.json`
  en leest de hook dat bestand, alleen als vitest meldt dat hij het schreef; bewijs `test/hooks/werkstraat.test.ts`.
  aanleiding: `rails/hooks/lib/werkstraat.mjs` (tester-run in de PR voor ADR 0033 punt 1)
- [x] **Toast: pauze bij hover en focus, fout blijft staan** (WCAG 2.2.1). Besluit eigenaar 2026-10-18 (in de sessie): succes 5 s, een fout
  verdwijnt niet vanzelf maar blijft tot de gebruiker hem sluit (of tot het bestaande maximum van drie toasts hem verdringt); de timer pauzeert zolang de muis op een toast staat of de focus erin.
  Alternatief verworpen: alleen pauze met 8 s voor een fout (een fout kan dan nog wegvallen terwijl iemand hem leest). Bewijs `src/core/web/ui/toast.test.tsx`.
  aanleiding: `docs/reviews/2026-10-15-principes-inventaris.md` (besluit 2)
- [x] **Toast: dubbele aankondiging in NVDA** (`role` binnen een `aria-live`-container). De `aria-live` van de twee containers is weg; de rol
  (`status`, `alert`) zit alleen op de kaart. Keuze eigenaar 2026-10-18 (in de sessie), verworpen: een vaste live-regio met kaarten zonder rol
  (betrouwbaarder voorlezen, maar toasts zijn dan niet meer op rol te vinden: ca. 15 e2e-selectors en 5 unit-testbestanden) en een vaste regio met
  rol (permanent twee lege status/alert-elementen). Bekend gevolg: een `role=status` die met zijn inhoud wordt toegevoegd, lezen sommige
  schermlezers minder betrouwbaar voor; `role=alert` wel. Bewijs `src/core/web/ui/toast.test.tsx`.
  aanleiding: `docs/reviews/2026-10-15-principes-inventaris.md` (besluit 2)
- [x] **ST-16 (P1) — rollen als register van de app** (vóór de proef-app, besluit eigenaar 2026-11-11; gebouwd in #715). Nu staat `ROLES` in
  `src/core/shared/can.ts` en hangen MFA-eis en laatste-admin-trigger aan de naam `admin`; een nieuwe rol wijzigt core (R-ARCH-03), wat in een app dicht is.
  **Werk:** de app levert `src/shared/roles.ts` (standaard `user` en `admin`); `definePermissions`, `withUser` en de dev-login typeren de rol uit dat register.
  MFA-eis en laatste-beheerder hangen aan de vlag `beheer` (besluit eigenaar 2026-11-06), niet aan de naam; een app kan de vlag niet uitzetten voor een rol met
  accountbeheer. Database: `app.roles (name, beheer)` en een foreign key op `user_roles.role` in plaats van het CHECK, via expand/contract; `app.is_mfa_admin()`,
  de trigger, de laatste-admin-controle in `app.set_account_blocked` en `app.set_account_deactivated`, en de policies lezen `beheer`; `app.use` geldt voor
  elke rol uit het register. Seed-accounts komen uit de compositie-root, één per rol, zodat de demoswitcher elke rol toont. Eén rol per account.
  **Afhankelijkheden:** geen; spec `docs/template/specs/rollenregister.md`, ADR 0092 en bouw in één PR (ADR 0090), met ADR 0043 punt 13, 15 en 16, R-ARCH-03, R-AUTH-03, R-AUTH-07 en R-DB-15 herzien.
  **Klaar als:** bestaande negatieve tests groen (gewijzigd alleen wat de spec onder "Raakt ook" noemt); een test faalt als register en `app.roles` verschillen; een nieuwe rol zonder `beheer` krijgt
  alleen expliciete permissies en `app.use`; een beheerrol zonder MFA krijgt `MFA_REQUIRED`; laatste-beheerder-racetest; blokkeren en deactiveren van de
  laatste beheerder met een beheerrol die niet `admin` heet geeft `LAST_ADMIN`; een core-test voegt rollen toe zonder core-wijziging (in de proef-app: één rol toevoegen en ernaartoe wisselen
  in de demoswitcher, meetpunt van ST-09).
  aanleiding: `docs/reviews/2026-11-06-herbouw.md` (§4.3, besluit eigenaar 2026-11-06)
- [x] **`.claude/settings.json` bewezen** (stuk 5): de sandbox start op Ubuntu/WSL2 (bubblewrap, socat) en de deny-regels zijn getest, ook
  `.env.example` via `allowRead` en `cat .env`. Bewijs #239 (`docs/operations/sandbox-bewijs.md`), met twee beperkingen: een bestand dat
  hetzelfde commando aanmaakt is leesbaar, en `~/.ssh`/`~/.aws` bestonden niet op de proefmachine.
  aanleiding: `.claude/settings.json` (onbewezen sinds stuk 5; `test/rails/sandbox-settings.test.ts` dekt de spiegel, niet de sandbox)
- [x] **`check-core`** (stuk 4): een app wijzigt `src/core` niet. Met fixture die bewijst dat hij faalt. Job `check-core` in
  `.github/workflows/guard.yml` met `scripts/kit/check-core.mjs` (regels uit ADR 0040, in de template uit); bewijs `test/rails/check-core.test.ts`.
  aanleiding: `.claude/rules/core.md`
- [x] **`check-core`: geen oudere core via een merge** (ADR 0040, downgrade-gat). Een merge met een oudere vertrouwde commit kan een oudere
  `src/core` terugbrengen of core verwijderen. Aanscherping: core van head is gelijk aan die van base of van een vertrouwde templatecommit die
  niet ouder is dan de core op main. Met fixture die de downgrade laat falen. Bewijs: `test/rails/check-core-downgrade.test.ts`.
  aanleiding: #240 (ADR 0040; eigenaarbesluit: nu aanvaard, aanscherping als vervolg)
- [x] **ADR 0029 stap 7: agent-merge van niet-kritiek werk** (#448; ADR 0069, vervangt ADR 0046 punt 30; onder het account van de eigenaar).
  Nu: `docs/template/specs/agent-samenvoegen.md`: oordeel `agent-merge` in de diff-guard,
  job in `guard.yml`, `pnpm pr:merge`, rolhek en `merge: "niet-kritiek"` in `.claude/gates.json`. Herzien (#456, #460, #464):
  Codex-voorwaarde `"indien-aanwezig"` en omvanggrens `agentMerge.maxRegels`, spec agent-merge-zonder-codex (verwijderd met het archief).
  Herzien (#468, #476, #483): een 👀 of lopende Codex-review laat `pr:merge` wachten, spec agent-merge-codex-wachten (verwijderd met het archief).
  aanleiding: `docs/template/adr/0069-agent-merge-niet-kritiek.md`
- [x] **Volledig pad naar `gh` in het rolhek** (V-13): `/usr/bin/gh pr merge …` viel buiten het rolhek (`program === "gh"`) en de settings-patronen.
  Weigeringen en schrijfdoelen kijken nu naar de naam zonder pad (`programName` in `rails/hooks/lib/shell.mjs`), ook voor `git`, `rm` en `sed`;
  bewijs `test/hooks/rolhek-volledig-pad.test.ts`. De `deny`-patronen in `.claude/settings.json` vangen de vorm met pad niet (gemak, geen grens; framework §8).
  Niet in deze klasse gedicht: omhulsels met opties (`sudo -u x gh …`, `env -i gh …`) en omhulsels buiten de lijst (`timeout`, `xargs`);
  expansie (`$GH`, `bash -c`) ziet alleen de review van de diff (R-ROL-10). Ook open, voor de reviewer: `reviewerMay` negeert voorafgaande variabelen
  (`GIT_PAGER=…`, `PATH=…`) en opties als `git diff --output=<bestand>`.
  aanleiding: `rails/hooks/lib/rolhek.mjs` (Bekende gaten; nu `docs/template/specs/agent-samenvoegen.md`)
- [x] **Schrijven via een programma buiten `fileTargets` omzeilt het rolhek.** `writeTargets` in `rails/hooks/lib/shell.mjs` kent alleen een
  vaste lijst (redirect, `tee`, `sed -i`, `cp`, `git checkout` …). Een script via `python3`, `node -e` of een heredoc naar zo'n interpreter
  (`python3 - <<EOF`), en ook `patch`, `git apply`, `curl -o`, `tar x` of `prettier --write`, schrijft beschermde paden zonder de
  beslissing (ask, deny of melding) die een Edit op hetzelfde pad krijgt; een redirect (`cat > f <<EOF`) ziet het rolhek wel. Eerst kiezen
  tussen weigeren en melden. De toets op effect die dit voor subagents dekte, is vervallen (ADR 0091):
  aanvaard risico; op een beschermd pad weigert de padtoets van het mergescript en voegt de eigenaar samen (vangnet, ADR 0093), elders ziet alleen de review van de diff het.
  aanleiding: #260 (eigenaarbesluit: als item opnemen; de developer schreef `.claude/**`, `.github/**`, `scripts/**` en `rails/**` via een Python-script, de reviewer zag alleen ADR-nummerwijzigingen)
- [x] **Overnameplan golf 1: agents leveren altijd en goedkoop.** Uit [het overnameplan](reviews/2026-11-18-overnameplan-agentic.md) §3:
  YAML-quotes en een frontmatter-parsetest voor agents en skills, een skillrouter in de developer, een budget voor toolcalls met
  skelet eerst, geen geneste Agent-tool voor bouwers, een reviewpakket per range, en weigeringen en tokens per rol in de meting-store.
  Elk punt een eigen PR. **Klaar als:** de parsetest is rood op een niet-gequote description, het reviewpakket bestaat en de meting-store legt weigeringen en tokens per rol vast (tokens: afgesplitst naar het roadmap-item "Tokens per rol in de meting-store", OV-2); de doelcijfers staan in §8 van het plan.
  Gebouwd volgens spec `agents-leveren` in #850 (1a, `test/hooks/agents.test.ts`), #859 (meting per rol,
  `test/rails/meting-per-rol.test.ts`), #861 (1b, `test/hooks/developer-skillrouter.test.ts`), #860 (1c,
  `test/hooks/agent-budget.test.ts`) en de bouw-PR van 1d (`test/scripts/reviewpakket.test.ts`). Tokens per rol zijn door de
  eigenaar afgesplitst (OV-2): zie het roadmap-item "Tokens per rol in de meting-store".
  aanleiding: `docs/reviews/2026-11-18-overnameplan-agentic.md` (§3; leerpunten #792, #676, #664)
- [x] **Cloudsessie: committen, pushen, PR en CI-bewijs.** Bewijs: `test/rails/claude-sandbox-werkstraat.test.ts`,
  `test/docs/cloud-pr-route.test.ts`; meetcommit in #868, uitslag in de vervolg-PR (spec, "Uitslag stap 0"); M1 open,
  afgeleid uit de instellingen. Vier commando's buiten de sandbox, een PR via de MCP-tool in de
  cloud, ADR 0044, 0061, 0078 en 0084 herzien (spec `docs/template/specs/cloud-pr-route.md`). **Klaar als:** de AC's van de
  spec zijn groen en de metingen van stap 0 staan in de PR.
  aanleiding: `docs/template/specs/cloud-pr-route.md` (meting van een cloudsessie, 20 november 2026: 401 op `gh`, commit niet te ondertekenen)
