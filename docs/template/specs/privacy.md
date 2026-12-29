---
status: approved # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: privacy
model: opus
modelreden: new security definer functions that read and delete in better_auth, extension of the allowlist of app_definer on better_auth (ADR 0014), last-admin lock and a new registration in createApp (core)
---

# Privacy: access, export and deletion

Elaboration of [ADR 0051](../adr/0051-audit-log-en-avg.md) (leading) point 10 to 15; roadmap ST-05. The retention catalog
(`app.retention`, point 14) and the cleanup job are already built (spec [achtergrondtaken](achtergrondtaken.md)); this spec delivers the rest:
the invariant on references (point 12), the export (point 10), the deletion (point 11) and the template for the register (point 15).
Mechanism in core, content per app. Retention and deletion are technique, not a claim of GDPR compliance.

Four parts: **A** (invariant and register template) builds in the same PR as this spec (ADR 0062, R-WORK-07); **B** (export) and
**C** (deletion) each in their own PR on this spec, as with spec mail-outbox. B and C may run in parallel after A; **D** (English names in the
export, format 2) came later, in a PR of its own. The owner approves every build PR (critical work).

## Goal

A user downloads their own data, and an admin with MFA deletes an account truly and completely, together with the data of the
app, in one transaction.

## Roles and who sees what

| Role | Export (`GET /api/me/export`) | Delete (`DELETE /api/accounts/:id`) |
|---|---|---|
| Not logged in | `UNAUTHENTICATED` | `UNAUTHENTICATED` |
| `user` | only their own data | `FORBIDDEN` |
| `admin` without MFA | `MFA_REQUIRED` (every permission of an admin role demands MFA, also `app.use`; R-AUTH-03, `src/core/shared/can.ts:56`) | `MFA_REQUIRED` |
| `admin` with MFA | only their own data | every other account; not their own (`OWN_ACCOUNT`), not the last counted admin (`LAST_ADMIN`) |

In the export, for an audit row in which someone else is the actor, the user sees only that it was someone else: the ID of that
other person is not in it (ADR 0051 point 10).

## Data changes (with grants)

One migration per part; never change a committed migration (R-DB-07).

**Part A — invariant (no schema change).** A new rule in `db/tests/invarianten.sql`: every foreign key to
`better_auth."user"` has `on delete cascade`, or `on delete set null` on a nullable column (ADR 0051 point 12). Existing hits,
all `cascade` and therefore green (`db/schema.snapshot.sql:1511`, `:1519`, `:1527`, `:1535`, and the FKs of `public.files` and
`public.user_roles` further on in that file).

**Part B — `app.export_me()`** (`returns jsonb`, `security definer`, `set search_path = ''`, owner `app_definer`, R-DB-09).
Reads only rows of `app.current_user_id()`; without an actor `raise exception 'UNAUTHENTICATED'`. Grants: `revoke all … from public`,
`grant execute … to app_authenticated`. The allowlist of `app_definer` on `better_auth` (ADR 0014, `db/tests/invarianten.sql:35`) grows
with `select` on `session("userId", "createdAt", "userAgent")`. The shape of the result:

```json
{
  "account": { "id": "…", "naam": "…", "email": "…", "aangemaakt": "…", "laatsteLogin": "…|null", "rol": "user|admin|…|null" },
  "sessies": [{ "aangemaakt": "…", "userAgent": "…|null" }],
  "mails": [{ "soort": "…", "status": "…", "aangemaakt": "…" }],
  "audit": [{ "tijd": "…", "actie": "…", "doeltype": "…|null", "doelId": "…|null", "actor": "zelf|ander|systeem", "details": {} }]
}
```

`audit` holds the rows with the user as actor or as target (`target_type = 'account'`); `actor` is `zelf` (actor = user),
`ander` (another actor; the ID is missing) or `systeem` (actor null). If the user is the actor in a row with another
account as target, `doelId` is included: he did that action himself. With `actor: "ander"` and `"systeem"`, `details` is `{}`,
because app actions may put IDs in `details` (ADR 0051 point 1; OV-8). `mails` comes from `app.mail_outbox` without `recipient` (an
app mail may have another address until it is sent, R-JOB-05; the own address is in `account`) and without an error message. No
token, password hash, TOTP secret or recovery code. `userAgent` is the stored raw value: the export is access to what is stored,
not a session list in the sense of R-AUTH-02 (OV-7).

**Part D — English names, format 2: `app.kit_export_me()`** (ADR 0116; owner: code is always English, the UI is a choice per app). It gives
the same rows, order and masking as `app.export_me()` under English names. Same form: `returns jsonb`, `plpgsql`, `stable`, `security definer`,
`set search_path = ''`, owner `app_definer`, no argument, `UNAUTHENTICATED` without an actor or without a user, `revoke all … from public` and
`grant execute … to app_authenticated`. No new right on a table or column: the one on `better_auth.session` exists since part B.

```json
{
  "account": { "id": "…", "name": "…", "email": "…", "createdAt": "…", "lastLoginAt": "…|null", "role": "user|admin|…|null" },
  "sessions": [{ "createdAt": "…", "userAgent": "…|null" }],
  "mails": [{ "kind": "…", "status": "…", "createdAt": "…" }],
  "audit": [{ "at": "…", "action": "…", "targetType": "…|null", "targetId": "…|null", "actor": "self|other|system", "details": {} }]
}
```

`status` stays `queued`, `sent` or `failed`. `kind`, `action`, `targetType` and `details` hold what is stored; the values that core writes are
English already. `actor` is `self`, `other` or `system` where format 1 has `zelf`, `ander` and `systeem`.

A **new function** and not a replaced body. The database goes before the code (R-REL-01) and the previous code version keeps working (R-DB-07,
expand/contract). The API of before checks the answer with the strict `exportKern`, so with a replaced body every export would be
`INTERNAL_ERROR` from the migration until the new API runs, and again after a rollback of the API. The name starts with `kit_` and the version
of the migration ends in 60 to 99 (R-DB-07, spec [kit-names](kit-names.md)); the name `app.export_me` with an argument would be an overload (R-DB-09).

1. **Expand (this part):** one new migration makes `app.kit_export_me()`; the API calls it. `app.export_me()` stays as it is, with its grant and test.
2. **Contract (its own PR, in a later release, OV-10):** a migration drops `app.export_me()`. It removes a function and no data. AC-5, AC-9, AC-25,
   the row in `db/tests/functies.sql` and `db/tests/export_me.sql` change there, not here.

**Part C — `app.delete_account(p_user_id text) returns void`** (`security definer`, `set search_path = ''`, owner `app_definer`).
Order, all in the caller's transaction (ADR 0051 point 11, R-PRIV-02):

1. `if not app.is_mfa_admin() then raise exception 'FORBIDDEN' using errcode = '42501'`;
2. `pg_advisory_xact_lock(hashtext('public.user_roles:last_admin'))` (the same lock as `app.set_account_deactivated`,
   `db/schema.snapshot.sql:711`), then `app.is_mfa_admin()` again with the same `FORBIDDEN` (42501): a request that waited
   for the lock while another request deleted its actor or removed its admin role stops here (AC-20). This relies on READ
   COMMITTED in `withUser`: the check after the lock is a new statement in a volatile function and sees the commits made
   while it waited. Since ticket 35 `app.is_mfa_admin()` is also false for a blocked or deactivated actor, so both checks refuse that one
   (spec [rollenregister](rollenregister.md), AC-18 and AC-19); this function itself does not change;
3. the account does not exist: `NOT_FOUND`; it is the actor himself: `OWN_ACCOUNT`;
4. audit row `core.account.delete`, target type `account`, target the ID, `details` `{}`;
5. `delete from better_auth.verification` where `value = p_user_id` (forms `reset-password:*`, `src/core/api/auth/invitations.ts:79`
   and `:80`, and `2fa-*`, `src/core/api/auth/account-lifecycle.ts:84`), or where `value` is a JSON object with `userId = p_user_id`
   (`lifecycle:*`, `src/core/api/auth/account-lifecycle.ts:88` and `:89`). Only on `value`, without `identifier`, so the allowlist
   stays within ADR 0051 (R-DB-14: an extra column needs an ADR). The JSON branch sits in a `case`, so a non-JSON value is never
   converted (Postgres chooses the order of `where` conditions itself):
   `case when pg_catalog.pg_input_is_valid(value, 'jsonb') and pg_catalog.jsonb_typeof(value::jsonb) = 'object' then (value::jsonb ->> 'userId') = p_user_id else false end`;
6. `delete from better_auth."user" where id = p_user_id` (cascades: sessions, accounts, twoFactor, `public.user_roles`,
   `public.files` with its trigger to `app.file_deletions`, `app.mail_outbox`). The cascade to `public.user_roles` starts the trigger
   `user_roles_keep_one_admin` (`db/schema.snapshot.sql:1503`), which for the last admin already gives `LAST_ADMIN` here;
7. `if not app.has_counted_beheer() then raise exception 'LAST_ADMIN'`: safety net for an admin role other than `admin`; do not build a
   second check and do not test this step.

Grants: `revoke all … from public`, `grant execute … to app_authenticated`. The allowlist of `app_definer` grows with `delete` on
`better_auth."user"` and `better_auth.verification` and `select` on `verification("value")` (exactly ADR 0051 Consequences; protected, approval of
the owner in the build PR). A rule in `db/tests/functies.sql` for both new functions.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| GET | `/api/me/export` | `app.use` | `UNAUTHENTICATED`, `RATE_LIMITED`, `MFA_REQUIRED` |
| DELETE | `/api/accounts/:id` | `accounts:manage` | `UNAUTHENTICATED`, `CSRF_REJECTED`, `FORBIDDEN`, `MFA_REQUIRED`, `RATE_LIMITED`, `VALIDATION`, `NOT_FOUND`, `OWN_ACCOUNT`, `LAST_ADMIN` |

No new error code and no new permission: `OWN_ACCOUNT` and `LAST_ADMIN` (`src/core/shared/errors.ts`) exist; ADR 0051 names
`CANNOT_DELETE_SELF`, this spec uses the existing code (OV-1).

- **Export**: contract in `src/core/shared/account/contracts.ts` (`exportContract`, input `z.object({}).strict()`, `rateLimit: 'duur'`). Output
  `.strict()`: `{ format: 2, createdAt: <ISO>, core: <shape of app.kit_export_me>, app: Record<name, unknown> }` (part D). Handler in
  `src/core/api/account/own-account.ts`: `app.kit_export_me()` and then every registered exporter, in the same `tx`.
  - **`format` is 2** because every name of the core part changes: a program that reads the file sees from one number which names to expect. The
    number is about the envelope and `core`; under `app` the names are those of the exporters of the app. Format 1 was
    `{ formaat: 1, gemaakt, kern, app }`. Nothing in the kit reads an export file, so a file saved earlier needs no conversion.
  - No alias and no parameter to ask for format 1, as in eigen-account OV-10 and lijstpagina AC-24.
- **Delete**: contract in `src/core/shared/account/contracts.ts` (`deleteAccountContract`, input `accountIdInput`, the existing shape
  `z.string().min(1).max(MAX_ID_LENGTH)`, `src/core/shared/account/contracts.ts`; output `z.null()`). Handler in
  `src/core/api/account/actions.ts`: `ctx.privacy.deleteAccount(id)`, which runs `select app.delete_account(id)` and then every registered
  eraser, in the same `tx`.
  No external call; objects in storage disappear via `app.file_deletions` and the job of file storage part C.

Error order: that of the kit (`src/core/api/http/create-app.ts:165`, `docs/gouden-pad.md:66`): CSRF (`CSRF_REJECTED`) → session
(`UNAUTHENTICATED`) → rate limit (`RATE_LIMITED`) → input (`VALIDATION`) → permission (`FORBIDDEN`) → MFA (`MFA_REQUIRED`) →
database (`FORBIDDEN` when the actor was deleted or lost its admin role while waiting for the lock, `NOT_FOUND`,
`OWN_ACCOUNT`, `LAST_ADMIN`). `:id` is validated in `withUser`, after the rate limit, before the role check:
an invalid ID gives `VALIDATION` for every role, a valid ID from a `user` gives `FORBIDDEN`.

**Registration (core).** New: `src/core/api/privacy/index.ts` (new) with `defineExporter({ name, output, run })` and
`defineEraser({ name, run })`; `run` receives `(tx, userId)`. `createApp({ privacy: { exporters, erasers } })` accepts them;
`routeHandler` in `create-app.ts` (where `services` and `audit` also enter the context, `create-app.ts:169`) gives the handler
`ctx.privacy`, in the ordinary path, not in the prepare and partner paths (neither route uses them). The type is in
`RouteContext`. Names are unique and `[a-z][a-z0-9-]*`; otherwise `createApp` refuses at startup. Without `privacy`,
`ctx.privacy` gives `INTERNAL_ERROR` on use (a contract cannot state that it needs privacy; `buildApp` always passes the
app's list). An exporter output that does not pass its `output` schema becomes `INTERNAL_ERROR`. An
exporter filters explicitly on `userId`, not only via RLS (ADR 0051 point 10); an eraser is only for data without a
foreign key to `better_auth."user"` (point 11) and for that calls a function of `app_definer` that itself demands `app.is_mfa_admin()`
and refuses as long as `better_auth."user"` with that ID still exists (in the same transaction).

Stubs with the final signatures (the developer puts them in place after the spec review, before the tests):

```ts
export interface Exporter<T> { readonly name: string; readonly output: z.ZodType<T>; readonly run: (tx: Tx, userId: string) => Promise<T> }
export interface Eraser { readonly name: string; readonly run: (tx: Tx, userId: string) => Promise<void> }
export interface PrivacyConfig { readonly exporters: readonly Exporter<unknown>[]; readonly erasers: readonly Eraser[] }
export interface PrivacyContext {
  readonly exportForActor: () => Promise<Record<string, unknown>>; // gebonden aan ctx.actor.userId, geen argument
  readonly deleteAccount: (userId: string) => Promise<void>; // app.delete_account, daarna de verwijderaars; de enige weg naar een verwijderaar
}
```

The template registers one exporter in `src/api/privacy.ts` (list `privacy.exporters`, via `buildApp` in `src/api/app.ts`): `files` (from `public.files`: `filename`, `contentType`, `sizeBytes`, `status`,
`createdAt`, with `where owner_id = userId`; the names of `GET /api/files`, `src/shared/contracts/files.ts`). Until part D it was `bestanden` with `naam`, `type`, `grootte`, `status`, `aangemaakt`. No eraser: every template table has a foreign key with cascade.

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/api/account/actions.ts` — route with `tx`, database function that gives P0001 codes (deactivate)
- `src/core/shared/account/contracts.ts` — `accountIdInput` and the contract shape of `deactivateContract`
- `db/migrations/20261021120000_account_lifecycle.sql` — security definer function that writes in `better_auth`, with lock and audit
- `src/core/web/account/accounts/revoke-invitation-dialog.tsx` — confirming an action after which the row disappears, with focus afterwards
- `src/core/web/account/own-account/account-page.tsx` — an extra section on the own-account page
- `src/core/web/ui/export-csv-button.tsx` — downloading in the browser without a raw anchor in a feature
- `test/api/account-revoke.int.test.ts` — integration test with forbidden roles and an admin without MFA

## Reuse and UX

- Existing components: `ConfirmDialog` (role `alertdialog`), `Button` (variant `destructive` and `outline`), `Notice`, `Card`,
  `DropdownMenu` in the row actions. One new kit component: `DownloadJsonButton` in `src/core/web/ui/` (skill `new-component`),
  with the download helper from `export-csv-button.tsx` moved to `src/core/web/ui/download.ts` (new) so both share it (OV-3).
- **Own account (`/account`)**, new card at the bottom:
  - title: `Mijn gegevens`
  - description: `Download alles wat deze app over jou bewaart, als JSON-bestand.`
  - button: `Gegevens downloaden`; busy: `Gegevens worden opgehaald…`
  - success (status): `Je gegevens zijn gedownload.`
  - error (alert): the text of the error code via `useErrorText`
  - file name: `mijn-gegevens-<YYYY-MM-DD>.json` (local date)
- **Account management (`/accounts`)**, row action `Verwijderen` (last in the menu, destructive), for every account except the own one:
  - title: `Account van ${naam} verwijderen?`
  - description: `Alle gegevens van dit account worden definitief verwijderd. Dit kan niet ongedaan worden gemaakt. Auditregels blijven tot hun bewaartermijn verloopt.`
  - confirm: `Definitief verwijderen`; cancel: the default text of `ConfirmDialog`
  - success (status line of the list): `${naam} is verwijderd.`
  - error: `Notice` with tone `error` in the dialog, text via `useErrorText`; the dialog stays open
- States: loading and busy via `busy` on the button; empty n/a; stale: after deletion the list invalidates (as with revoking).
- Focus order and keyboard: the dialog opens with the focus on `Annuleren`; after deletion the focus goes to the status line of
  the list (`focusAfterDialog`), after cancelling back to the `Acties` button of the row. The download button is an ordinary button in the
  tab order; the status message is announced (`role="status"`).

## Acceptance criteria

**Part A**

- **privacy/AC-1** — Given a table with a foreign key to `better_auth."user"`, then the invariant reports every reference except
  `on delete cascade` and `on delete set null` on a nullable column: `restrict`, `no action`, `set default` and `set null` on a
  `not null` column are reported. Test: `db/tests/invarianten.sql`
- **privacy/AC-2** — The template `docs/operations/privacyregister.md` exists and names every table for which a migration in
  `db/migrations/` inserts a row into `app.retention`, with period and reason. Test: `test/rails/privacyregister.test.ts`

**Part B**

- **privacy/AC-3** — Given a logged-in `user`, when he requests `GET /api/me/export`, then `core.account` holds his name,
  e-mail, creation date and role, `core.sessions` all his stored session rows (also an expired one) with time and user agent, and no field with a session token,
  password hash, TOTP secret or recovery code. An admin without MFA gets `MFA_REQUIRED`. Test: `test/api/me-export.int.test.ts`
- **privacy/AC-4** — Given two users A and B, each with sessions, mails, files and audit rows, then the export of A holds no
  row of B, not in `app.files` either. Test: `test/api/me-export.int.test.ts`, `test/api/files-export.int.test.ts`
- **privacy/AC-5** — Given an audit row in which admin B blocked account A, then that row is in the result of `app.export_me()` for A (format 1; format 2: AC-22) with
  `actor: "ander"`, without the ID of B and with `details` `{}`, also if the row had an ID in `details`; a row that A wrote himself
  is in it with `actor: "zelf"` and its `details`. Test: `db/tests/export_me.sql`
- **privacy/AC-6** — Given two registered exporters, then every `run` receives the `tx` of the request and the ID of `ctx.actor`
  (never a value from the input), and every output is under its name in `app`; if an exporter throws, the route answers
  `INTERNAL_ERROR`. Test: `src/core/api/privacy/privacy.test.ts`
- **privacy/AC-7** — Given two exporters with the same name, or a name outside `[a-z][a-z0-9-]*`, then `createApp` refuses at
  startup. Test: `src/core/api/privacy/privacy.test.ts`
- **privacy/AC-8** — Given an exporter whose output does not pass its `output` schema, then the route answers
  `INTERNAL_ERROR` without the output in the response or the log. Test: `test/api/me-export.int.test.ts`
- **privacy/AC-9** — `app.export_me()` without an actor gives an error; `public` and `app_jobs` have no `execute` on it. Test:
  `db/tests/export_me.sql`
- **privacy/AC-10** — Given a logged-in user on `/account`, when he chooses `Gegevens downloaden`, then the browser downloads
  `mijn-gegevens-<datum>.json` with the export, `Je gegevens zijn gedownload.` appears and axe finds no violation. Test:
  `e2e/me-export.spec.ts`

**Part C**

- **privacy/AC-11** — Given an admin with MFA and an active account with sessions, verification rows of every form from step 5
  (`reset-password:*`, `2fa-*`, `lifecycle:*`) plus a row with a non-JSON value of another account, TOTP, role, files and mails,
  when he does `DELETE /api/accounts/:id`, then no row of that account exists any more in `better_auth` (not in
  `verification` either), `public.user_roles`, `public.files` and `app.mail_outbox`, the storage keys of his files are in
  `app.file_deletions`, the verification row of the other account stays, and there is one audit row `core.account.delete` with
  the old ID as target. Test:
  `test/api/account-delete.int.test.ts`
- **privacy/AC-12** — Given a deleted account with a still open session, when that session makes a request, then the API answers
  `UNAUTHENTICATED`. Test: `test/api/account-delete.int.test.ts`
- **privacy/AC-13** — Given a `user` with a valid ID, then `DELETE /api/accounts/:id` gives `FORBIDDEN`; given an admin without
  MFA `MFA_REQUIRED`; given an ID longer than `MAX_ID_LENGTH` it gives `VALIDATION` for every role (kit order); in every case
  the account still exists. Test: `test/api/account-delete.int.test.ts`
- **privacy/AC-14** — Given an admin with MFA, then the own ID gives `OWN_ACCOUNT`, an unknown ID `NOT_FOUND` and the last
  counted admin `LAST_ADMIN`; in every case everything stays and no audit row is created. Test:
  `test/api/account-delete.int.test.ts`
- **privacy/AC-15** — Given two admins with MFA who delete each other at the same time while they are the only two counted admins,
  then at most one succeeds and the other gets `LAST_ADMIN`, `UNAUTHENTICATED` or `FORBIDDEN`; a counted admin always remains. In
  the database the losing call gets `FORBIDDEN` (42501) from the check after the lock (step 2, AC-20), no longer `LAST_ADMIN`. Test:
  `test/api/account-delete.int.test.ts`
- **privacy/AC-16** — Given a registered eraser that cleans up a row without a foreign key, then that row is gone after the
  deletion; if the eraser throws an error, the account still exists, with all its rows, and there is no audit row. Test:
  `test/api/account-delete.int.test.ts`
- **privacy/AC-19** — Given an eraser function of the test fixture, then it refuses without `app.is_mfa_admin()` and as long as the
  account still exists, and `ctx.privacy.deleteAccount` is the only way from a route to the erasers (`PrivacyContext` has no
  separate `eraseFor`). Test: `test/api/account-delete.int.test.ts`
- **privacy/AC-20** — In the database: given three admins with MFA A, B and C, where `app.delete_account(C)` of B waits for
  the last-admin lock that A holds while A's `app.delete_account(B)` commits, then B's call gets `FORBIDDEN` (42501) after the
  lock, C still exists and there is no audit row `core.account.delete` with B as actor. Test: `test/api/account-delete.int.test.ts`
- **privacy/AC-17** — `app.delete_account` as a role without `app.is_mfa_admin()` gives `42501`; `public` and `app_jobs` have no
  `execute` on it; the allowlist of `app_definer` on `better_auth` is extended with exactly the rights from "Data changes". Test:
  `db/tests/delete_account.sql`
- **privacy/AC-18** — Given an admin with MFA on `/accounts`, when he chooses `Verwijderen` and then
  `Definitief verwijderen` for another account, then the row disappears, `${naam} is verwijderd.` is in the status line, the focus is there and
  axe finds no violation; for the own account the action is not in the menu. Test: `e2e/account-delete.spec.ts`

**Part D (English names, format 2)**

- **privacy/AC-21** — Given the users of `db/tests/export_me.sql`, when `app.kit_export_me()` runs for A, then the result has exactly the keys and the
  nesting of part D under "Data changes": `account`, `sessions`, `mails` and `audit`, and in each of them exactly the keys listed there, with the values of
  A. Test: `db/tests/kit_export_me.sql` (new)
- **privacy/AC-22** — Given an audit row of B about A, one that A wrote himself and one without an actor about A, then `app.kit_export_me()` for A gives them
  `actor` `other` with `details` `{}` and without the ID of B, `self` with its own `details`, and `system` with `details` `{}`; the export over the API shows `other` and `self` in the same
  way. Test: `db/tests/kit_export_me.sql` (new), `test/api/me-export.int.test.ts`
- **privacy/AC-23** — Given the same users, then the text of the result for A holds no session token, password hash, TOTP secret, backup code or address from
  `app.mail_outbox.recipient`, no name, user agent, mail or `details` of B or C and no ID of B; the ID of C is there only as `targetId` of A's own
  action. The result for B holds none of the sessions and mails of A. Test: `db/tests/kit_export_me.sql` (new)
- **privacy/AC-24** — `app.kit_export_me()` without an actor, with an empty actor and with the ID of a user that does not exist gives `P0001`
  `UNAUTHENTICATED`; it is `security definer` with owner `app_definer` and an empty `search_path`; `app_authenticated` has `execute`, and `public`,
  `app_jobs`, `api_user` and `auth_service` have not. Test: `db/tests/kit_export_me.sql` (new)
- **privacy/AC-25** — After the migration `app.export_me()` still answers `app_authenticated` in format 1, and for the same actor each list has the same
  length, order and values as that of `app.kit_export_me()`, apart from the names and the three values of `actor`. Test: `db/tests/kit_export_me.sql` (new)
- **privacy/AC-26** — Given a user without a role, session, mail or audit row, then `app.kit_export_me()` gives `account.role` `null` and `sessions`, `mails` and
  `audit` as empty lists, without an error. Test: `db/tests/kit_export_me.sql` (new)
- **privacy/AC-27** — Given a logged-in `user` with a session, a mail and an audit row, when he requests `GET /api/me/export`, then the answer has exactly the
  keys `format`, `createdAt`, `core` and `app`, `format` is `2`, and `core` has exactly the keys of part D at every level. Test:
  `test/api/me-english-export.int.test.ts` (new)
- **privacy/AC-28** — The output schema of `exportContract` accepts a complete format 2 answer, and refuses it with `format` `1`, with any one key of the envelope
  or `core` replaced by its name of format 1, and with `actor` `zelf`, `ander` or `systeem` (one case each). Test: `src/core/shared/account/contracts.test.ts`
- **privacy/AC-29** — Given a user with one finished file, when he requests the export, then `app.files` holds one item with exactly the keys `filename`,
  `contentType`, `sizeBytes`, `status` and `createdAt`, and `app` has no key `bestanden`. Test: `test/api/files-export.int.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Delete an account with status invited | allowed, equal to revoking plus audit `core.account.delete` | — |
| Delete a blocked or deactivated account | allowed | — |
| Account that has already been deleted meanwhile (double click) | no change | `NOT_FOUND` |
| Export while there are no audit rows, mails or files | empty lists, no error | — |
| Export of an admin with many audit rows | complete, no pagination; within the period of 1 year | — |
| Audit rows of a deleted account | stay with the old ID until their period ends (ADR 0051 point 13) | — |
| Rate limit rows with the ID as bucket | stay until their period from `app.retention`; no personal data beyond the ID | — |
| `2fa-attempts-*` rows in `verification` | stay until they expire; they hold no ID of the user | — |
| Storage adapter missing | keys are in `app.file_deletions`; cleanup waits for file storage part C | — |
| Actor deleted, no longer admin, blocked or deactivated while waiting for the last-admin lock | refused after the lock, nothing changes (AC-20; blocked or deactivated: rollenregister/AC-19) | `FORBIDDEN` |
| Account with several roles (role register) | known limit: `core.account.role` (`src/core/shared/account/contracts.ts`) holds one role, so only the first by name is exported (`order by r.role limit 1` in `app.kit_export_me`); the template has one role per account. A list `roles` with a new export `format` follows when an app gets several roles per account | — |
| Migration done, the API of before still runs (also some instances during a rolling deploy) | it calls `app.export_me()` and gives a file in format 1, complete and without an error (AC-25) | — |
| The new API runs on a database without the migration (against R-REL-01) | only the export fails, with the text of `INTERNAL_ERROR`; nothing changes or gets lost, and it works after the migration | `INTERNAL_ERROR` |
| The API is rolled back after the migration | as the first of these three: a file in format 1 | — |
| A tab opened before the update asks the new API for the export | the page saves what it gets: a file in format 2 | — |
| An app skips the release with the expand step and gets both migrations in one update | between the contract migration and the new API the export gives an error for the minutes of the deploy; asking again afterwards works | `INTERNAL_ERROR` |
| An existing app keeps its own `src/api/privacy.ts` (seed) | `format` is 2 with `app.bestanden` and its Dutch fields: valid, because the app names its own exporters | — |

## Also affects

- `check:migrations`, `check:secdef` (two new definer functions), `pnpm check:snapshot`, `pnpm test:db` with
  `db/tests/invarianten.sql` (allowlist `better_auth` and the new FK rule) and `db/tests/functies.sql`.
- Permission test per forbidden role for `DELETE /api/accounts/:id` (AC-13); `test/security/resources.ts` gets no new resource
  (no new table).
- Rulebook: the build PR of part B puts the access requirement back as R-PRIV-04 (R-PRIV-01 is deleted and not reused), that of part C the grants of `app_definer` back in
  R-DB-14 (R-DOC-10; now in the roadmap under ST-05). R-PRIV-02 already exists and matches part C.
- Core: `src/core/api/privacy/`, `createApp` and the route kit (`ctx.privacy`); kit component `DownloadJsonButton` with catalog.
- Docs: usage doc in `docs/gouden-pad.md` (registering an exporter and eraser), runbook line in
  `docs/operations/privacyregister.md`, changelog fragment (an app gets `privacy` in `createApp`).
- File storage: `files/AC-28` names `app.delete_account`; with part C that AC is also proven via this route.
- Second check after the lock (AC-20): a new migration with `create or replace function app.delete_account` (`check:migrations`,
  `check:secdef`, `check:snapshot`), a changelog fragment (apps get a core migration), and the AC-15 database test expects
  `FORBIDDEN` instead of `LAST_ADMIN` (AC-15).
- **Part D**, ultra (`security definer`, a kit migration, personal data); the owner lands it. No table, policy, permission, route, error code, UI text or
  dependency. No ADR: ADR 0051 point 10 stays as it is, and neither provider, auth model, money nor an integration changes.
  - Database: the migration, `db/schema.snapshot.sql` (generated), a row `app.kit_export_me()` with class `client` in `db/tests/functies.sql`;
    `check:migrations`, `check:secdef`, `check:snapshot`. `db/tests/invarianten.sql` and `scripts/kit/kit-names.json` stay (that list never grows).
  - Code: `exportKern` and `exportOutput` in `src/core/shared/account/contracts.ts`, `createExportRoute` in `src/core/api/account/own-account.ts`,
    `src/api/privacy.ts`, the comment in `src/api/app.ts`. The web needs no change: `loadExport` saves the answer without reading a field.
  - Docs: R-PRIV-04 in `docs/framework.md`, `.claude/rules/api.md`, `docs/gouden-pad.md` and `starter/docs/gouden-pad.md` ("Own data in the export and
    on deletion") take `core`, `files` and `app.kit_export_me()`; the box of the remaining contract names in `docs/english-conversion.md` is ticked
    for the export, and a new open box "drop `app.export_me()` (spec privacy, OV-10)" stays until the contract PR.
  - Existing tests that change, names and one row more in two lists, no assertion weaker (R-TEST-02): `test/api/me-export.int.test.ts` and `e2e/me-export.spec.ts` (their schema of
    the answer, `format` `2`, the keys and the values of `actor`; the title of the masking test goes from AC-5 to AC-22), `test/api/files-export.int.test.ts` (key `files` and its fields) and
    `db/tests/functies.sql` (one row more) and `test/rails/check-secdef.test.ts` (the exact list of definer functions per migration gets `app.kit_export_me`). `src/core/api/privacy/privacy.test.ts` stays: its exporter `bestanden` is a made-up name.
  - Update of an app: the migration comes with the kit and is green next to newer migrations of the app, because its name and version are the kit's
    ([kit-migrations](kit-migrations.md)). Changelog fragment with "Bij een update": the old and new names, for whoever reads the file with
    a program; `src/api/privacy.ts` and `test/api/files-export.int.test.ts` are seed (`.kit/starter.json`), so an app keeps `bestanden` until it takes the new names
    itself, both files in one PR; an app that calls `app.export_me()` in own SQL goes over to `app.kit_export_me()` before OV-10.

## Out of scope

- The user deletes their own account (ADR 0051 Alternatives: not chosen).
- Content of files in the export (OV-2); export to a format other than JSON.
- More than one role per account in the export (known limit, owner 2026-12-08): `account.rol` holds one role
  (`src/core/shared/account/contracts.ts`), so with several rows in `public.user_roles` only the first by name is exported (`order by r.role limit 1` in
  `app.kit_export_me()`). A list `roles` with a new export `format` (now `2`) follows when an app gets several roles per account.
- Part D: a reader or converter for files in format 1; new or fewer data in the export; the names of the constants `exportKern` and `exportOutput`
  (identifiers, phase 7 of `docs/english-conversion.md`); the texts and the file name on `/account`, which are UI texts.
- Anonymising, soft delete or a recovery period after deletion.
- An audit screen that shows "deleted account": spec beheeroverzichten (ST-22).
- Legal content of the register (legal basis, processors, region, backup periods): per app (ADR 0051 point 15).
- Deleting from backups: ST-10a.

## Test plan

- Part A: pgTAP with negative fixtures in a transaction (probe table with `restrict` and with `set null` on `not null`), like the
  retention catalog in `db/tests/invarianten.sql:329`; rail test for the register template.
- Part B: pgTAP for `app.export_me` (masking, grants), integration tests against the real stack with two users, unit for the
  registration, e2e with axe and a checked download.
- Part D: risk work (`security definer`, personal data): a separate tester writes AC-21 to AC-29 before the build. Every statement of
  `db/tests/kit_export_me.sql` (new) that touches the new function goes through a helper that catches the error, as in `db/tests/export_me.sql`, so a missing
  function is a failing assert and not an aborted script. `db/tests/export_me.sql` stays green without a change: the proof that the
  API of before keeps working. The snapshot and the generated schema files come from CI where there is no runner.
- Part C: risk work (definer function, `better_auth`, last-admin lock): a separate tester writes the tests before the build.
  Race test following `test/api/account-audit-race.int.test.ts`. In the PR: output of `pnpm test:db` and `pnpm ui:check`.

## Open questions

- **OV-1** — Error code for the own account: ADR 0051 point 11 names `CANNOT_DELETE_SELF`. Recommendation: the existing `OWN_ACCOUNT`
  (same meaning as for blocking and deactivating, text `Dit kan niet bij je eigen account.`); no ADR change needed, the
  name in the ADR is an example of the refusal.
- **OV-2** — Files in the export: only metadata, or also the content (zip)? Recommendation: only metadata; the user downloads the
  content via `/bestanden`. A zip needs a dependency or own code and an asynchronous export.
- **OV-3** — Download in the browser: a new kit component `DownloadJsonButton` with a shared `download.ts`, or widen
  `ExportCsvButton`. Recommendation: new component; `ExportCsvButton` builds CSV from rows that are already loaded, the export first fetches asynchronously.
- **OV-4** — Does the export demand a fresh session (`SESSION_NOT_FRESH`, as for changing the password)? Recommendation: no; the session already sees
  most data via `/api/me` and `/api/me/sessions`, and the category `duur` bounds the number of exports.
- **OV-5** — Mails in the export (`app.mail_outbox`: kind, status, created). Recommendation: yes; it is data about the user
  that core stores, and without it a table with his ID is missing.
- **OV-6** — Which sessions: only active ones (needs `select` on `session("expiresAt")` and the session version, outside ADR 0051 Consequences,
  so an ADR change) or every stored session row. Recommendation: every row; that stays within the ADR, and access is about what is stored.
- **OV-7** — User agent in the export: raw, or derived with `describeDevice` like `/api/me/sessions` (R-AUTH-02,
  `src/core/api/auth/profile.ts:54`). Recommendation: raw; art. 15 is about the stored value, and the export is not a session list.
- **OV-8** — `details` of an audit row of someone else: omit (`{}`) or unchanged with a limitation in the spec. Recommendation:
  omit; app actions may put IDs of others in `details`, and the promise "no ID of someone else" must be hard.
- **OV-9** — English names in the export (part D): a new function `app.kit_export_me()` next to the old one, or the body of `app.export_me()` replaced in one step?
  Recommendation: the new function. No user gets an error during a deploy or after a rollback, and it follows R-DB-07 (expand/contract).
  The price is an old function that stays until OV-10. Replacing in one step is one migration less, but breaks the export between the
  migration and the new API, and needs an exception to that rule.
- **OV-10** — When does the contract migration drop `app.export_me()`? Recommendation: in its own PR after the first kit release with part D is out, no date.
  Dropping it cannot be undone by a rollback of the API, only by a new migration; it touches no data.
