---
soort: gewijzigd
---

- Uitnodigen via de mail-outbox (spec `mail-outbox`, deel B; ADR 0050 punt 4): `POST /api/accounts/invite` en
  `POST /api/accounts/:id/reinvite` zetten in de transactie van de admin alleen een rij in `app.mail_outbox`
  (`app.enqueue_mail`); de nieuwe core-taak `core.mail` (nummer 3, elke 5 s) maakt pas bij verzenden de link en verstuurt met
  `sendCoreMail` (`src/core/api/auth/core-mail.ts`), at-least-once met lease, 5 pogingen met backoff en een definitieve
  foutcode. Een SMTP-fout lekt niet meer in de log van Better Auth (`src/core/api/auth/mail-outcome.ts`). `inviteUser` en
  `reinviteUser` versturen zelf geen mail meer; `reinviteUser` wist de oude links vóór de commit. Runbook:
  `docs/operations/mail-outbox.md`.

### Bij een update

- Code of tests van de app die `inviteUser` of `reinviteUser` rechtstreeks aanroepen (zonder route), krijgen geen mail meer:
  roep daarna `sendCoreMail(auth, { kind: 'core.invitation', userId })` aan. Een eigen service rond `invitations.invite` of
  `invitations.reinvite` volgt de nieuwe vorm in `src/api/services.ts` (geen `afterCommit` meer) en een eigen uitnodigroute
  roept in dezelfde transactie `select app.enqueue_mail('core.invitation', id)` aan, zoals `src/api/routes/accounts.ts`.
- `JobDeps` heeft een verplicht veld `log` (de `JobLog` van de runner). Een app-taak gebruikt `deps.log` in plaats van
  `console`; code of tests die `JobDeps` zelf bouwen, geven `log` mee.