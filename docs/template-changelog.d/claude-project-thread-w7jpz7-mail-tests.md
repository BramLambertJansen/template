---
soort: gewijzigd
---

- The kit test `test/auth/recovery-mail-language.test.ts` checks that `admin:create` and `account:recover` send in the
  language of the app, the invitation included.

### Bij een update

- Without `APP_LANGUAGE` in `src/shared/app.ts` (the step of 0.9.0) both recovery commands stop at the start.
