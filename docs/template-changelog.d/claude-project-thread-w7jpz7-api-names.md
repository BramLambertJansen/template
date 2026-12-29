---
soort: gewijzigd
---

- `GET /api/accounts` and `POST /api/accounts/invite` use English names (`src/core/shared/account/contracts.ts`): the
  fields, the filter `role`, the account status and the invitation status. The old names are refused, without an alias.
  What a user reads on the screen does not change.

### Bij een update

- An own caller, test or screen that uses these routes or the type `AccountItem` takes the new names. Fields: `naam` is
  `name`, `rol` is `role`, `aangemaakt` is `createdAt`, `laatstIngelogd` is `lastLoginAt`, `gedeactiveerd` is
  `deactivated`, `geblokkeerd` is `blocked`, `uitnodiging` is `invitation`.
- Status: `actief` is `active`, `uitgenodigd` is `invited`, `geblokkeerd` is `blocked`, `gedeactiveerd` is `deactivated`.
  Invitation: `wachtrij` is `queued`, `verstuurd` is `sent`, `mislukt` is `failed`.
- Own texts for `accounts.statuses` use the new status values as keys; the type check names the ones to change.
- A saved link to the account list with `?rol=`, or with an old value such as `?status=geblokkeerd`, opens the list
  without that filter, so it shows all accounts. The parameters are now `?role=` and `?status=blocked`.
- A browser tab that was open during the update needs a reload before the account list works again.
