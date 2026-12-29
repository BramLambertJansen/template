---
soort: gewijzigd
---

- The confirmation of an email change and the dev login use English names (`src/core/shared/account/contracts.ts`,
  `src/core/api/http/create-app.ts`; specs `eigen-account` and `accountbeheer`). The old names are refused, without an
  alias. What a user reads on the screen does not change, and links in mails already sent keep working.

### Bij een update

- An own caller or test of the email confirmation takes the new names: the path `/api/me/email/bevestigen` is
  `/api/me/email/confirm`, and the answer `{ stap: 'oud' | 'nieuw' }` is `{ step: 'old' | 'new' }`.
  `services.profile.confirmEmail` returns `'old' | 'new'` too, so a comparison with `'nieuw'` no longer compiles.
- An own script or test that calls `POST /api/dev/login-as` locally sends `{ role }` instead of `{ rol }`. The route
  does not exist in production.
- A browser tab with the page `/email-bevestigen` that was open during the update needs a reload before "Bevestigen"
  works again. The link is not used up by the failed press.
