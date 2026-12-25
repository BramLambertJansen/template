---
soort: opgelost
---

- The local and CI database runs exactly the Postgres patch that `db/docker/Dockerfile` names, now 17.12 (R-DB-18). Installing pgTAP used to
  upgrade the server silently. The same patch is the minimum for staging and production (R-PROV-05, `docs/operations/rollen.md`).

### Bij een update

- Rebuild the local database image once: `docker compose --env-file .env.local up -d --build --wait`. An old image can still run Postgres 17.11, without the
  security fixes of November 2026.
- Check the Postgres version of staging and production with `show server_version;`: it is at least 17.12.
