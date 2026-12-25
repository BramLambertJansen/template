---
soort: documentatie
---

- Runbooks for incidents (`docs/operations/incidents.md`) and for rotating `AUTH_SECRET` (`docs/operations/auth-secret.md`).
  A new `AUTH_SECRET` alone locks out everyone with a second factor; the runbook uses the versioned secrets of Better Auth
  (`BETTER_AUTH_SECRETS`), pinned in `test/auth/secret-rotation.int.test.ts`.
