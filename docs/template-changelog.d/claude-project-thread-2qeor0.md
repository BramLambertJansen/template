---
soort: opgelost
---

- When a mail of an email change cannot be sent, the request and the confirmation of the first link answer 500
  `INTERNAL_ERROR` and nothing about the account changes (spec `eigen-account`, `src/core/api/auth/mail-outcome.ts`). A
  first link that got this answer is used up; the user requests the change again.

### Bij een update

- An app that calls `/api/auth/change-email` itself handles a 500 `INTERNAL_ERROR`.
