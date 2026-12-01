# Privacyregister (sjabloon)

Sjabloon voor het verwerkingsregister van een app (ADR 0051 punt 15, spec `privacy`). De template levert het mechanisme:
bewaarcatalogus, export (`GET /api/me/export`) en verwijderen (`DELETE /api/accounts/:id`). De juridische inhoud is per app: vul
de secties met `<…>` in en houd de tabel "Bewaartermijnen" gelijk aan `app.retention`. Retentie en verwijderen zijn techniek,
geen claim van AVG-conformiteit.

## Verwerking

- Verwerkingsverantwoordelijke en contact voor verzoeken: `<naam, adres, e-mail>`
- Doel en grondslag per verwerking: `<doel>` — `<grondslag (art. 6 AVG)>`
- Categorieën betrokkenen: `<gebruikers, beheerders, …>`
- Categorieën persoonsgegevens: naam, e-mailadres, sessies (tijd en user-agent), auditregels, `<eigen gegevens van de app>`
- Verwerkers en subverwerkers (hosting, database, mail): `<naam, regio, verwerkersovereenkomst>`
- Doorgifte buiten de EER: `<nee / ja, met grondslag>`
- DPIA nodig: `<ja / nee, met reden>`
- Cookies: alleen de functionele sessiecookie (R-PRIV-03); meer cookies vragen een eigen ADR.
- Back-ups: termijn `<…>`; verwijderde gegevens blijven tot die termijn in back-ups (ST-10a).
- Inactieve accounts: `<beleid>`

## Rechten van betrokkenen

- Inzage en overdraagbaarheid: de gebruiker downloadt zijn gegevens op `/account` (`Gegevens downloaden`).
- Verwijderen: een beheerder met MFA verwijdert het account in `/accounts`; auditregels blijven tot hun termijn (ADR 0051 punt 13).
- Wie een verzoek beantwoordt en binnen welke termijn: `<…>`

## Bewaartermijnen

Uit `app.retention` (gezet in `db/migrations/`). Termijn leeg: zolang het account bestaat of zolang de configuratie bestaat.
Een app-tabel krijgt een rij via de generator (`pnpm new:resource`) en een regel hier.

| Tabel | Tijdkolom | Termijn | Opruimer | Reden |
|---|---|---|---|---|
| `app.retention` | — | — | app | configuratie |
| `public.user_roles` | — | met het account | app | verdwijnt met het account |
| `app.audit_log` | `at` | 1 jaar | app | audit log, minstens een jaar |
| `app.rate_limits` | `window_start` | 60 seconden | app | rate-limitvenster |
| `better_auth.session` | `createdAt` | 7 dagen | auth | absolute sessieduur |
| `better_auth.verification` | `expiresAt` | tot het verloopt | auth | links en codes |
| `better_auth."rateLimit"` | `lastRequest` | 60 seconden | auth | rate-limitvenster van Better Auth |
| `better_auth."user"` | — | met het account | auth | het account |
| `better_auth.account` | — | met het account | auth | inlogmethoden |
| `better_auth."twoFactor"` | — | met het account | auth | tweestapsverificatie |
| `app.one_time_use` | `expires_at` | tot het verloopt | app | eenmalig gebruik van codes en links |
| `app.integration_switches` | — | — | app | configuratie per koppeling, geen persoonsgegevens |
| `app.roles` | — | — | app | register van rollen, geen persoonsgegevens |
| `public.files` | `upload_expires_at` | onvoltooid: tot het verloopt; voltooid: met het account | app | bestanden |
| `app.file_deletions` | `queued_at` | tot het object weg is | app | opruimen van opslag |
| `app.mail_outbox` | `created_at` | 30 dagen | app | mail-outbox |
| `<app-tabel>` | `<kolom>` | `<termijn>` | app | `<reden>` |
