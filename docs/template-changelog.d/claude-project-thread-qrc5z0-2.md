---
kind: changed
---

- The database scripts refuse a database that is not local or test: `seed` and `dev` accept only a local one;
  `admin:create`, `integration:switch` and `scripts/db-migrate.sh` (`up`, `migrate`, `status`) accept another one after
  a person types the host name in their own terminal (spec `production-database-guard`;
  `scripts/db/database-guard.mjs`, `scripts/db/migrate.mjs`).
- R-DB-07: a person may migrate production with `scripts/db-migrate.sh` as a step of an approved release (R-REL-01); every
  other migration by hand there stays forbidden.

### Bij een update

- `admin:create` and `integration:switch` against a database that is not local or test now need a terminal of your own,
  outside an agent session (`ssh -t` over ssh), and migrations there too. A deploy job or script without a terminal is
  refused.
- A database URL there takes only the parameters `sslmode`, `sslrootcert`, `channel_binding`, `connect_timeout` and
  `application_name`, and a host name instead of a remote IPv6 address.
- `scripts/db-migrate.sh` now calls `scripts/db/migrate.mjs`: take `scripts/db/` along with it.
