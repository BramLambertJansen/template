---
soort: opgelost
---

- A second sign-in step that started with a session creates no other session when that session is gone or cannot be read
  halfway (spec `accountstatus-en-laatste-login`, AC-29 to AC-38, `src/core/api/auth/account-lifecycle.ts`). The answer is
  401 `UNAUTHENTICATED`; the user signs in again.
