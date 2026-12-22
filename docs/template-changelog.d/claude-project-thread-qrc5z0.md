---
kind: changed
---

- The floor list has two more outcomes, `agent-boundaries` and `data-access`, and `pnpm check:floor` accepts a base
  with only the first eight (specs `floor-list`, `floor-gate`; `.kit/floor.json`, `scripts/kit/floor.mjs`,
  `scripts/kit/floor-gate.mjs`).
- The database scripts refuse a database that is not local or test: `seed` and `dev` accept only a local one;
  `admin:create`, `integration:switch` and `scripts/db-migrate.sh` (`up`, `migrate`, `status`) accept another one after
  a person types the host name in their own terminal (spec `production-database-guard`;
  `scripts/db/database-guard.mjs`, `scripts/db/migrate.mjs`).

### Bij een update

- `.kit/floor.json` needs all ten outcomes: on a conflict keep `agent-boundaries` and `data-access`. A branch or worktree
  with the old scripts refuses the new list until `main` is merged into it.
- `admin:create` and `integration:switch` against a database that is not local or test now need a terminal of your own,
  outside an agent session (`ssh -t` over ssh), and migrations there too. A deploy job or script without a terminal is
  refused.
- A database URL there takes only the parameters `sslmode`, `sslrootcert`, `channel_binding`, `connect_timeout` and
  `application_name`, and a host name instead of a remote IPv6 address.
- `scripts/db-migrate.sh` now calls `scripts/db/migrate.mjs`: take `scripts/db/` along with it.
