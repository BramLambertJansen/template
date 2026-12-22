---
soort: gewijzigd
---

- A change of the second factor, the password or the email address, and every reset or first password, ends what was open
  on the account: other sessions, waiting logins and open reset links (spec eigen-account, AC-16 to AC-30; R-AUTH-02;
  `src/core/api/auth/end-open-access.ts`). `/reset-password` takes its token from the body only, and
  `/two-factor/get-totp-uri` and `/two-factor/disable` require an `mfa` session when TOTP is on.
- A wrong code or password no longer changes the strength of a session that is due for its refresh, and a correct code
  never raises an existing session (`src/core/api/auth/hooks.ts`).

### Bij een update

- A caller of `POST /api/auth/reset-password` that sends the token in the query (`?token=…`) must send it in the body:
  `{ token, newPassword }`. A token only in the query gives 400 `INVALID_TOKEN`.
- A caller of `POST /api/auth/two-factor/get-totp-uri` or `/two-factor/disable` for a user with TOTP on must use a
  session with strength `mfa`; otherwise the response is 403 `MFA_REQUIRED`.
