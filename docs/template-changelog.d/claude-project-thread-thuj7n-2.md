---
soort: gewijzigd
---

- `admin:create` recovers in a safe order (spec accountbeheer, accounts/AC-29 to AC-43; `scripts/admin-create.mjs`):
  with both reset flags the old password is unusable before the second factor is cleared, clearing it leaves an audit row
  `core.account.reset_mfa`, and `--reset-mfa` also ends waiting logins and open reset and invitation links. It refuses a
  target that is not local together with a local mail server (`checkMailTarget`, `scripts/db/database-guard.mjs`).

### Bij een update

- Run the migration `20261210120000_audit_second_factor_reset.sql` before using `admin:create --reset-mfa`.
- `admin:create` now refuses when `APP_ORIGIN` or the database is not local and `SMTP_URL` points to a local mail server,
  and when `APP_ORIGIN` or `SMTP_URL` is missing or unusable. For a relay on the machine or a tunnel, put the full host
  name of the mail server in `SMTP_URL`.
- `admin:create --reset-mfa` now also ends open reset and invitation links; send a new one with `--reset-password`.
