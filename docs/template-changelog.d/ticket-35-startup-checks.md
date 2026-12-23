---
soort: gewijzigd
---

- The server checks its mail and environment settings at startup (spec create-server, AC-14 to AC-17;
  `src/core/api/env.ts`): outside `local`/`test` `SMTP_URL` must be `smtp:` or `smtps:` with a host and without a query or
  fragment, and mail goes out only over TLS; `NODE_ENV=production` refuses `APP_ENV` `local` and `test`; the new optional
  `MAIL_FROM` sets the sender (default `no-reply@<host of APP_ORIGIN>`).
- `admin:create` uses the same sender and demands TLS to every mail server that is not local (spec accountbeheer,
  accounts/AC-44 to AC-46).

### Bij een update

- Before the deploy: remove a query or fragment from `SMTP_URL` (in a user name or password write `%3F` and `%23`).
- The mail server must offer STARTTLS (or use `smtps:`) with a certificate that matches its host name; otherwise the
  server starts, but no mail goes out and the outbox records `SMTP_ERROR`.
- The production image no longer starts with `APP_ENV=test` or `local`; use `staging` or `production`.
- `createSmtpMailer` has a mandatory third argument `{ requireTls }`; adapt own calls.
- `admin:create` now needs TLS and refuses a query for every mail server that is not local, also with a local target; a
  local mail server may not have `service` in the query. Set `MAIL_FROM` there to the same value as for the API.
