---
soort: opgelost
---

- Concurrent invitation acceptances can now finish even when all auth connections are occupied by those requests
  (`src/core/api/auth/auth.ts`, spec accountbeheer-uitbreiding, accounts/AC-28). A busy guard returns HTTP 503
  with `AUTH_BUSY` and keeps the link valid.

### Bij een update

- Allow up to two additional PostgreSQL connections per API process for invitation checks.
