---
soort: gewijzigd
---

- Every endpoint that Better Auth registers is on the open list (`OPEN_ENDPOINTS`) or closed (spec eigen-account, AC-31 and
  AC-32; `src/core/api/auth/options.ts`). The unused endpoints are now closed, and an update of Better Auth that adds,
  renames or removes one makes `src/core/api/auth/endpoints.test.ts` fail.

### Bij een update

- These paths under `/api/auth` now give 404: `/sign-in/social`, `/link-social`, `/unlink-account`, `/list-accounts`,
  `/account-info`, `/refresh-token`, `/get-access-token`, `/verify-password`, `/delete-user/callback`, `/ok`, `/error` and
  everything under `/callback/`. An app that calls one of them must stop doing so; internal calls through `auth.api.*`
  keep working.
- `/api/auth/ok` is no health check: point a probe of the host at `GET /api/health`.
