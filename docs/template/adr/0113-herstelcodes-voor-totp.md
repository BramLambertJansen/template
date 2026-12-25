# 0113 — Recovery codes for TOTP

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-25: names `pnpm account:recover` next to `pnpm admin:create`, for an account that must not become admin (spec
[accountbeheer](../specs/accountbeheer.md)); no change in decision

Revises [0043](0043-accounts-uitnodigen-mfa-en-beheer.md) point 3 (two of the three backup-code paths open up) and point
5 (whoever has lost their TOTP first has their recovery codes). Threshold: A2 (auth) and A4 (changes 0043). Trigger:
roadmap ST-02. Elaboration: [spec accountbeheer-uitbreiding](../specs/accountbeheer-uitbreiding.md), OV-3.

## Context

An admin always has TOTP (0043 point 4). If he loses his phone, `pnpm admin:create` on the server is now the only way
back: work for the administrator of the host, and with the last admin a standstill. The two-factor plugin of Better Auth
has recovery codes (10 codes, encrypted in `twoFactor.backupCodes`), but 0043 closed all three paths, because they are
anonymous, bypass the own `trustDevice` and session rules and send codes to the browser.

## Decision

1. **`/two-factor/verify-backup-code` and `/two-factor/generate-backup-codes` leave `disabledPaths`.**
   `/two-factor/view-backup-codes` stays closed (a stolen session may not read the codes); there is no route that shows
   the number of remaining codes.
2. **You see codes once**: in the response of `/two-factor/enable` (the enrolment screen shows them after the first
   correct TOTP code) and of `/two-factor/generate-backup-codes`. Nowhere else do they go to the browser.
3. **Logging in with a recovery code follows the same rules as logging in with TOTP**: no `trustDevice` and no
   `disableSession`, only half logged in (with a full session; all three `VALIDATION`, while `/verify-totp` keeps
   `TRUST_DEVICE_DISABLED`), the same login rules of 0052 (snapshot of `session_version`, deactivated, last login,
   blocked via `session.create.before`), and the new session gets strength `mfa`.
4. **A recovery code works once, also with two simultaneous requests**: permanently through the compare-and-swap of the
   plugin on `backupCodes`; the race is decided by a claim of user plus code via `app.claim_one_time_use` with its own
   prefix (0075, last consequence), before the check by the plugin, with TTL `TOTP_REUSE_BLOCK_SECONDS`. A claimed code
   gives the same response as a wrong one (`INVALID_BACKUP_CODE`).
5. **Making new codes needs the password and an `mfa` session** (`MFA_REQUIRED`), just like changing password and email
   (0043 point 8); the old codes expire.
6. Point 5 of 0043 becomes: whoever has lost their TOTP logs in with a recovery code; without codes `pnpm admin:create`
   remains for an admin, and `pnpm account:recover` for any account.

## Alternatives

- **Keep the paths closed** (0043): keeps the dependency on the host administrator; rejected in OV-3 of the spec.
- **Own routes via `defineRoute`** instead of the plugin endpoints: double work next to the encrypted storage and the
  attempt limit of the plugin, without extra control.
- **Opening `/view-backup-codes`** to show codes later: a stolen `mfa` session can then read all codes.

## Consequences

- A recovery code is, just like the password plus TOTP, enough to get an `mfa` session. Whoever has the password and a
  code gets in without a phone. Accepted: that is the goal; you see the codes once and each code works once.
- The attempt limit comes from the plugin (5 per challenge; in addition the plugin blocks the account for 15 minutes
  after 10 wrong attempts, TOTP and recovery code together) and from Better Auth (3 per 10 s per IP on
  `/two-factor/*`).
- If a request fails after the claim without the plugin consuming the code (for example the attempt limit), that valid
  code is unusable until the end of the TTL. Accepted: short, and the other codes work.
- The plugin consumes a correct code before the login rules of 0052 refuse the session. If the account is blocked or
  deactivated between the password step and the code, or `session_version` rises, that code is gone without a session,
  and the web shows "klopt niet of is al gebruikt". Accepted (owner, 26 November 2026): at most one code per challenge,
  and such an account cannot log in at that moment anyway.
- Making new recovery codes is no change of the two-step verification in the sense of R-AUTH-02: the TOTP secret stays
  the same, so other sessions remain.
- `app.one_time_use` gets a row per tried recovery code, as with TOTP (0075).
- The list in 0043 point 3 from now on names one backup-code path (`/view-backup-codes`); the test per path follows along
  (R-TEST-02).
