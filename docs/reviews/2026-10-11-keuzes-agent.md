# Keuzes van de agent onder mandaat (2026-10-10/11)

## Summary (English)

Log of the choices the agent made under a mandate from the owner on 2026-10-10 and 2026-10-11: the owner let the agent
make choices, approve specs, accept ADRs and merge on green checks, to be walked through together afterwards. A table of
27 rows gives each choice, the main alternative and where it landed (PRs #65 to #88, ADR 0018 to 0024): readiness, one
production image, pools, accessibility, mail, CI scans, background jobs, audit log, GDPR, rate limits and the specs
approved under the mandate. Still open then: the `security.txt` contact, the owner in `LICENSE`, showing version and
build SHA, and required checks in the ruleset. The mandate ended with `2026-10-12-werkstraat.md` and these choices went to
owner review, confirmed as decided on 2026-11-23 (see `docs/roadmap-archief.md`). The Dutch text below is the original,
kept unchanged.

De eigenaar gaf de agent mandaat om keuzes te maken, specs goed te keuren, ADR's te accepteren en te mergen bij groene checks,
met de afspraak dat de keuzes achteraf samen worden doorgelopen. Elke rij: wat gekozen is, het belangrijkste alternatief, en waar.
Elke PR had een onafhankelijke read-only reviewer (subagent); fixes uit de review staan in dezelfde PR.

| # | Onderwerp | Keuze | Alternatief | Waar |
|---|---|---|---|---|
| 1 | Taal | Alleen Nederlands, geen meertaligheid (besluit eigenaar) | i18n voorbereiden | #65, roadmap |
| 2 | Readiness | `GET /api/ready` met een eigen ping-verbinding (max 1, timeouts 900 ms), cache 1 s, hooguit één controle | Ping via de pool van `withUser()` | ADR 0018, #66 |
| 3 | Productie | Eén image serveert SPA en `/api` op één origin; geen buildstap voor de API (Node type stripping) | SPA op een statische host/CDN; reverse proxy in de image | ADR 0019, #67 |
| 4 | Headers | CSP en andere SPA-headers uit één bron (`security-headers.ts`) voor Vite en de server | Per host apart | #67 |
| 5 | Pools | `error`-listener, `keepAlive` (10 s), connect-timeout 10 s, `application_name` op alle pools | Alleen de listener | #68 |
| 6 | Toegankelijkheid | Paginatitel via de h1, skip-link, focus naar de h1 na navigeren; lazy route nog open | Router-`head` per route | #70, roadmap 3f |
| 7 | Bevestigen | `ConfirmDialog`: focus op Annuleren, `alertdialog`, tijdens busy niet te sluiten, `onConfirm` één keer | Gewone `Dialog` per feature | #71 |
| 8 | Mail | Eén layout (tekst + HTML); teksten "Wachtwoord instellen" en "Werkt de knop niet? Open dan deze link:" | Alleen tekstmails | #72 |
| 9 | Zoekmachines | `noindex` via meta-tag, `robots.txt` laat crawlen toe | `Disallow: /` | #74 |
| 10 | Bestaande test | e2e van het menu-sheet pollt tot de animatie klaar is (alleen timing) | Animatie uit in e2e | #73 |
| 11 | Hernoemen | `pnpm app:init` (alleen Node, vóór `pnpm install` te draaien) | Handwerk uit `nieuwe-app.md` | #75 |
| 12 | CI | CodeQL (`security-extended`, TypeScript en workflows); Betterleaks gepind in `mise.toml` i.p.v. image op digest | Image op digest | #76 |
| 13 | Definer-views | `check:secdef` eist barrier, actorfilter (heuristiek), namen met schema en eigenaar; fail-closed bij twijfel; recursieve definer-view kan niet | Alleen pgTAP | #78 |
| 14 | Achtergrondtaken | Runner in het API-proces met advisory locks, eigen rol `app_jobs`, mail-outbox | Queue-bibliotheek; cron van de host | ADR 0020 |
| 15 | Audit log | In core, append-only, alleen ID's, in dezelfde transactie; lezen alleen admin met MFA | Op aanleiding; generieke triggers | ADR 0021 |
| 16 | AVG | Export door de gebruiker, verwijderen door admin met MFA, bewaarcatalogus per tabel, register-sjabloon | Alleen documentatie | ADR 0022 |
| 17 | Specs | `eigen-account`, `accountbeheer-uitbreiding`, `rate-limit`, `lijstpagina` goedgekeurd met de aanbeveling per open vraag, na verwerking van een securityreview | Laten wachten op de eigenaar | #77 |
| 18 | Specs, detail | Blokkeren telt in `authGateway.getSession` (ook bij een race); een geblokkeerd account ziet de gewone inlogfout (geen wachtwoord-orakel); resetlink 1 uur | Aparte melding "geblokkeerd"; resetlink 7 dagen | #77 |
| 19 | Specs, detail | MFA-sterkte én `createdAt` blijven na een wachtwoordwijziging; `revokeOtherSessions` altijd waar; bevestiging e-mail via eigen POST-route | Better Auth-standaard | #77 |
| 20 | Rate limit | Venster 60 s; lezen 300, schrijven 60, duur 10; `unlogged`-tabel; telling vóór inputvalidatie | Better Auth-limiet ook voor app-routes | #77 |
| 21 | ADR-correcties | Verwijderen in één transactie door `app_definer` (geen deadlock); outbox zonder token, `auth_service` blijft in `better_auth`; `withJob()` en `purgeExpired()` als nieuwe exports | Zoals eerst voorgesteld | #80 |
| 22 | Audit log | Minimum bewaartermijn 1 jaar (een app kan verlengen, niet verkorten zonder review); `app.retention` krijgt kolom `purger` (`app`/`auth`) | Termijn vrij per app | #80 |
| 23 | Request-ID | Altijd door de server gemaakt; een `X-Request-Id` van de client wordt genegeerd | Hono-standaard (overnemen) | #83 |
| 24 | axe | Geen uitzonderingen in `scanAxe`, lintregels tegen omzeilingen; de scan zelf (tags) bewaakt `e2e/**` als gate-pad | Uitzonderingen in de ratchet | #82 |
| 25 | Eigen account | ADR "eigen account in Better Auth" geaccepteerd onder mandaat, als 0024: 0023 was intussen door #88 bezet | Nummer 0023 houden en #88 hernummeren | ADR 0024, `eigen-account` deel 1 |
| 26 | Eigen account | `PATCH /api/me` zonder eigen `rateLimit`: de standaard `schrijven` (geen mail, niet duur) | Categorie `duur` | `src/shared/contracts/me.ts` |
| 27 | Secrets-scan | Code herschreven waar Betterleaks (`generic-password`) een foutcode-sleutel met tekst als wachtwoord las (Map in `auth.ts`, losse constante in `copy/errors.ts`) | Regel in de allowlist (beschermd pad, zwakt de check af) | `eigen-account` deel 1 |

Nog niet besloten (vraagt de eigenaar): contactadres voor `security.txt`, eigenaar in `LICENSE`, versie en build-SHA zichtbaar maken,
verplichte checks in de ruleset (`image`, `secrets`, `codeql`).
