---
status: approved # #513
namespace: e-maillengte
template: mini
model: opus
---

# Maximum length of the new email address on an email change

Light fixes go without a mini spec; this one touches `src/core/api/auth/` and is therefore critical (R-WORK-05): first this decision, then the build.

## Goal

`POST /api/auth/change-email` refuses a new email address longer than `MAX_EMAIL_LENGTH` (254 characters, RFC 5321), as the
form already does. Now only the SPA checks the length; a direct caller can get a longer address stored
(lesson #487 point 1, Codex finding from PR #93).

Out of scope: point 2 of #487 (race on simultaneous blocking/unblocking). That is already fixed on `main`:
`db/migrations/20261019070000_account_audit_idempotency.sql` takes the advisory lock before reading `blocked_at`, and
`test/api/account-audit-race.int.test.ts` proves that two simultaneous requests together write one audit row.

## Roles and who sees what

Unchanged: every signed-in user may change their own email address (spec eigen-account). Only the input limit is added.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| POST | `/api/auth/change-email` | own session (Better Auth) | existing, plus 400 `VALIDATION` for an address that is too long |

Order in the before hook (`createHooks` in `src/core/api/auth/hooks.ts`): a rejected session or one that cannot be read (`dropRejectedSession`, 401 or 500) and
the lifecycle rules (`lifecycle.beforeEndpoint`, blocked or deactivated) go first; then no session (401 from the
endpoint), MFA requirement (403 `MFA_REQUIRED`), fresh session (403 `SESSION_NOT_FRESH`), then the length (400 `VALIDATION`), then the
taken-address answer (OV-9 of eigen-account). The hook refuses only when `newEmail` is a string longer than
`MAX_EMAIL_LENGTH`, measured on the raw input; a missing, non-string or invalid `newEmail` passes on to the endpoint,
which gives 400 itself. The hook uses `safeParse` or a type check, never `parse` (a ZodError would become a 500).
No new error code or text: the SPA already turns every 400 into `VALIDATION` (`changeEmailCode` in `src/core/web/lib/auth.ts`).

## Copy the shape of

- `src/core/api/auth/hooks.ts` — `requireFreshSession` and `fail()` for a refusal in the before hook.
- `src/shared/limits.ts` — passing on `MAX_PAGE_SIZE` from core, for `MAX_EMAIL_LENGTH`.

## Acceptance criteria

A "too long address" in these criteria is a valid address of 255 characters: a local part of at most 64 characters and domain labels of
at most 63, so that only the total length exceeds the limit and Better Auth's `z.email()` otherwise accepts it. "No mail"
is measured by the test like `test/api/own-account-part2.int.test.ts` (`mailCountNow`/`countMails`, old and new address).

- **e-maillengte/AC-1** — Given a signed-in user with a fresh session, when they call `/api/auth/change-email` with
  a too long address, then the server answers 400 with code `VALIDATION`, no mail goes out (not to the old and not to
  the new address) and their email address stays unchanged. Test: `test/api/e-mail-length.int.test.ts`
- **e-maillengte/AC-2** — Given the same user, when the new address, built the same way, counts exactly 254 characters, then
  the behavior is the same as now: 200 and the confirmation mail to the old address (eigen-account).
  Test: `test/api/e-mail-length.int.test.ts`
- **e-maillengte/AC-3** — A too long address that already belongs to another account gives 400 `VALIDATION` and no neutral mail
  (OV-9 of eigen-account): the length goes before the taken-address answer. Test: `test/api/e-mail-length.int.test.ts`
- **e-maillengte/AC-4** — A too long address with a session that is not fresh gives 403 `SESSION_NOT_FRESH`; with TOTP and a
  session of strength `password` 403 `MFA_REQUIRED`; without a session 401. The length comes after the session requirements.
  Test: `test/api/e-mail-length.int.test.ts`
- **e-maillengte/AC-5** — `MAX_EMAIL_LENGTH` (254) is a hard limit in `src/core/shared/limits.ts`; `src/shared/limits.ts`
  passes that value on and defines no number of its own. Hook and `changeEmailInput` (`src/core/shared/account/schemas.ts`) set the same
  limit: 254 characters pass, 255 are refused (unit test on the schema, integration test on the hook).
  Test: `src/shared/email-length.test.ts`

## Out of scope

- `scripts/admin-create.mjs` has no length limit; only an operator runs it.
- `better_auth."user".email` is `text` without a CHECK. A CHECK requires a migration on existing rows (A2) and its own decision.
- Other write paths are already closed or limited: `/update-user` and `/sign-up/email` are off (`src/core/api/auth/options.ts`),
  inviting has `.max` in the contract.
- Docs in the build PR: the comment at `answerTakenAddress` in `hooks.ts` and the route table and OV-9 in `docs/template/specs/eigen-account.md`.

## Reuse and UX

n/a — no UI change; the form (`changeEmailInput` in `src/core/shared/account/schemas.ts`) already refuses client-side with
"Hooguit 254 tekens.".

## Data changes (with grants)

n/a — no table, migration or constraint; a CHECK on `better_auth."user".email` is outside this spec (Out of scope).

## Open questions

- **OV-1 ✅ decided** — Where does the limit live? In core (`src/core/shared/limits.ts`), because the hook is in core and core imports
  no app code (R-LAYER-02); RFC 5321 is a template limit. The app passes it on, so that existing importers keep working.
