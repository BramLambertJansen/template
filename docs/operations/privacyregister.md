# Privacy register (template)

Template for the record of processing activities of an app (ADR 0051 point 15, spec `privacy`). The template ships the mechanism:
retention list, export (`GET /api/me/export`) and deletion (`DELETE /api/accounts/:id`). The legal content is per app: fill in
the sections with `<…>` and keep the table "Retention periods" equal to `app.retention`. Retention and deletion are technology,
not a claim of GDPR compliance.

## Processing

- Controller and contact for requests: `<naam, adres, e-mail>`
- Purpose and legal basis per processing activity: `<doel>` — `<grondslag (art. 6 AVG)>`
- Categories of data subjects: `<gebruikers, beheerders, …>`
- Categories of personal data: name, email address, sessions (time and user agent), audit rows, `<eigen gegevens van de app>`
- Processors and subprocessors (hosting, database, mail): `<naam, regio, verwerkersovereenkomst>`
- Transfer outside the EEA: `<nee / ja, met grondslag>`
- DPIA needed: `<ja / nee, met reden>`
- Cookies: only the functional session cookie (R-PRIV-03); more cookies need their own ADR.
- Backups: period `<…>`; deleted data stays in backups until that period ends (ST-10a).
- Inactive accounts: `<beleid>`

## Rights of data subjects

- Access and portability: the user downloads their data on `/account` (`Gegevens downloaden`).
- Deletion: an administrator with MFA deletes the account in `/accounts`; audit rows stay until their period ends (ADR 0051 point 13).
- Who answers a request and within which period: `<…>`

## Retention periods

From `app.retention` (set in `db/migrations/`). Period empty: as long as the account exists or as long as the configuration exists.
An app table gets a row through the generator (`pnpm new:resource`) and a line here.

| Table | Time column | Period | Purger | Reason |
|---|---|---|---|---|
| `app.retention` | — | — | app | configuration |
| `public.user_roles` | — | with the account | app | goes with the account |
| `app.audit_log` | `at` | 1 year | app | audit log, at least a year |
| `app.rate_limits` | `window_start` | 60 seconds | app | rate-limit window |
| `public.al_notes` | `created_at` | 1 hour | app | temporary proof |
| `public.al_projects` | — | — | app | temporary proof |
| `public.al_events` | — | — | app | temporary proof |
| `public.al_b` | — | — | app | temporary proof |
| `public.al_a` | — | — | app | temporary proof |
| `better_auth.session` | `createdAt` | 7 days | auth | absolute session duration |
| `better_auth.verification` | `expiresAt` | until it expires | auth | links and codes |
| `better_auth."rateLimit"` | `lastRequest` | 60 seconds | auth | rate-limit window of Better Auth |
| `better_auth."user"` | — | with the account | auth | the account |
| `better_auth.account` | — | with the account | auth | login methods |
| `better_auth."twoFactor"` | — | with the account | auth | two-factor authentication |
| `app.one_time_use` | `expires_at` | until it expires | app | one-time use of codes and links |
| `app.integration_switches` | — | — | app | configuration per integration, no personal data |
| `app.roles` | — | — | app | registry of roles, no personal data |
| `public.files` | `upload_expires_at` | unfinished: until it expires; finished: with the account | app | files |
| `app.file_deletions` | `queued_at` | until the object is gone | app | purging storage |
| `app.mail_outbox` | `created_at` | 30 days | app | mail outbox |
| `<app-tabel>` | `<kolom>` | `<termijn>` | app | `<reden>` |
