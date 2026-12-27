---
soort: opgelost
---

- An account action whose session cannot be read is refused before it does anything (spec
  `accountstatus-en-laatste-login`, AC-11 to AC-28, `src/core/api/auth/session-guard.ts`). The answer is 500
  `FAILED_TO_GET_SESSION`, no longer 401, and the user stays signed in.
