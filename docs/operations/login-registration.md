# Login tracking and MFA enrollment

`src/core/api/auth/account-lifecycle.ts` records only a completed login (ADR 0052).
The before hook tells a TOTP login challenge apart from setting up MFA within an existing session.

- A user with an already valid login who optionally sets up MFA keeps their existing last-login time.
- An administrator who, after the password, still has to set up their mandatory MFA completes their login with it and does get
  a time. The app supplies this MFA requirement through the existing callback; auth reads no app tables.
- A session already authenticated with MFA gets no new login record by verifying again.

`test/auth/enrollment-login.int.test.ts` proves the optional enrollment with real auth, cookies and database.
`test/auth/login-tracking.int.test.ts` guards the mandatory enrollment, new challenges, races and failed logins.
