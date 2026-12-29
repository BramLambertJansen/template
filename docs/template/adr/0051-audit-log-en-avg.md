# 0051 — Audit log and GDPR: access, deletion and retention periods

Status: accepted

Revised: 2026-11-30: changed by [0115](0115-beheeroverzichten-in-de-template.md) points 1 and 2, point 7: there is an
`/admin/audit` screen in the template after all, with its own spec (roadmap ST-22)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Supersedes 0021 and 0022. Threshold: A4. Consolidation with the corrections to 0021 and 0022 from
0036 point 4–5 (owner decision 2026-10-21, 0038 Consequences).

## Context

0021 and 0022 were accepted on 2026-10-11 by the agent under the owner's mandate, subject to revision; the owner chose
"same decisions, compact". 0036 point 4 follows from an owner decision of 2026-10-19, point 5 from what PostgreSQL does.

Admin actions take two paths: through security definer functions in the transaction of `withUser()`, and through Better Auth on a
separate connection as `auth_service`. The request log does not say what happened to whom. `app_migrator` owns every table and
is a member of `app_definer`; within one database without a superuser, "immutable" is never absolute. Personal data is in
`better_auth`, `public.user_roles`, the audit log and the mail outbox. For the GDPR the template ships the mechanism; the content is
per app.

## Decision

**Audit log**

1. **`app.audit_log`, append-only** (was 0021 point 1–2). RLS enabled and forced; time, `actor_id` (null = script or job),
   `db_role`, `action`, `target_type`, `target_id`, `request_id` and `details`. No foreign key to `better_auth."user"`. No
   PII beyond IDs: `details` holds only IDs and enum values (zod per action, a CHECK on object and at most 2 KB), and patterns on action,
   target type and `target_id` keep e-mail and free text out. Core only uses target type `account`.
2. **Writing in the same transaction as the action** (was 0021 point 3). The definer function writes core actions in the database
   itself, also for scripts as `app_migrator`. The route writes actions through Better Auth with `app.audit_account_action` (requires
   `app.is_mfa_admin()`, a fixed allowlist, target type `account`). App actions go through `app.audit`: it enforces an actor, no `core.` prefix,
   no target type `account`, patterns and size, but not the truth of the content; the route guards that through `ctx.audit`.
3. **`requestId` from the server, also in the database** (was 0021 point 4). `withUser()` sets `app.request_id`; an `X-Request-Id` from
   the client is not taken over.
4. **Registering app actions without changing core** (was 0021 point 5): `defineAuditActions` in `src/shared/audit.ts`, typed
   `ctx.audit(action, targetId, details)`; an app function of `app_definer` may also call `app.audit` directly. An
   app action never starts with `core.`.
5. **Enforced with triggers, policies and an invariant** (was 0021 point 6, corrected by 0036 point 5). `update` and
   `truncate` always fail. Policies exactly: insert, select and delete `to app_definer` (delete only for rows older than the
   retention period) and select for an admin with MFA; grants `insert, select, delete` to `app_definer`, `select` to
   `app_authenticated`. Under FORCE RLS the delete policy filters out a row within the retention period: a `delete` by `app_definer` or
   `app_migrator` succeeds with 0 rows; the trigger only refuses whoever bypasses RLS. So a row within the retention period does not disappear.
   Acknowledged: `app_migrator` can insert directly or, as owner, disable triggers; against that, a pgTAP invariant on
   triggers, policies and grants, review of migrations, and `db_role` in every row.
6. **Retention period of at least 1 year** (was 0021 point 7): an app may extend it; shortening it changes a test and needs review.
7. **Reading** only for an admin with MFA (was 0021 point 8); names are resolved when reading, and a deleted account shows "verwijderd
   account". No screen in the template; a later `/admin/audit` gets its own spec (was 0021 OV-6).
8. **Out of scope** (was 0021 point 9): read actions, logins and failed attempts, export to external immutable storage.
9. **Accepted gap** (was 0021 OV-7): when inviting, `auth_service` creates the account before the route's commit; if that
   commit fails, an account exists without a role and without an audit row.

**GDPR**

10. **Access and portability** (was 0022 point 1 and OV-1). The user themselves requests `GET /api/me/export` (permission
    `app.use`) and gets, in their own `withUser()`, the data from core: name, e-mail, created, role, active sessions (time and
    user agent, no token) and the audit rows with them as actor or target. Core reads `better_auth` and the audit log through
    definer functions that only return rows of `app.current_user_id()`, with the column allowlist (ADR 0014, extended with
    `session("userId", "createdAt", "userAgent")`); the ID of another actor is masked. An app registers exporters
    through `createApp({ privacy })`; an exporter filters explicitly on owner, not only through RLS.
11. **Deletion** (was 0022 point 2 and OV-2). An admin with MFA deletes an account with `app.delete_account(id)` in one
    `withUser()` transaction: not their own account (`CANNOT_DELETE_SELF`), last admin lock, audit row, the links in
    `verification`, then `better_auth."user"` with its cascades, then the app's deleters (only for data without a foreign
    key). For that, `app_definer` gets `delete` on `better_auth."user"` and `better_auth.verification` and `select ("value")` on
    `verification`. Real deletion, no anonymising in `better_auth` (was 0022 OV-3).
12. **Every reference chooses** (was 0022 point 3): an invariant requires `on delete cascade` or `set null` (on a nullable column) for
    every foreign key to `better_auth."user"`.
13. **Audit log after deletion** (was 0022 point 4): rows stay with the old ID until their retention period ends; they are not rewritten.
14. **Catalogue of retention periods `app.retention`** (was 0022 point 5, corrected by 0036 point 4). Per table a time column, retention period (null =
    as long as the account exists), cleaner (`app` or `auth`) and reason. An invariant requires a row for every table in `public` and
    `app` (except `public.schema_migrations`). Only `app_definer` reads the table; `app_jobs` gets the tables it must clean up through
    `app.retention_targets()` (class `job`). `app.retention_cutoff(regclass)` gives the cutoff
    for policies and triggers; `app.purge_expired` (class `job`) only deletes expired rows of tables with cleaner
    `app`. Every table it cleans up grants `select` and `delete` to `app_definer` with policies `to app_definer`, the
    delete policy with `using (<tijdkolom> < app.retention_cutoff('<tabel>'))`, so that the function cannot touch anything newer.
    `better_auth` is in it with cleaner `auth` ([0050](0050-achtergrondtaken-en-mail-outbox.md)); an integration test proves
    that those rows are equal to `limits.ts`. Defaults: audit log 1 year, mail outbox 30 days, `user_roles` with the account.
15. **Register and documentation per app** (was 0022 point 6–8). The template ships a template for the record of processing; the
    retention periods come from `app.retention`. Logging stays free of PII. Legal basis, privacy statement, DPIA, processors, region,
    backup retention period, own retention periods, inactive accounts and who answers a request are per app. Only the functional
    session cookie; more cookies need their own ADR.

## Alternatives

- **Generic triggers on the changed tables** (was 0021): logs PII, does not know the intent, misses actions through `auth_service`.
- **Only extending the request log** or **leaving it until a need arises** (was 0021): not in the transaction, or every app builds it again.
- **Core actions through `app.audit` with an exception** (was 0021): then any route can write a core action.
- **Everything per app** (was 0022): every app forgets a table; the catalogue catches that.
- **The user deletes their own account** (was 0022 OV-2 (b)): not chosen; accounts come into being by invitation.
- **Soft delete** (was 0022): no deletion in the sense of art. 17.
- **Retention period as a comment or in docs** (was 0022): cannot be enforced.
- **Deleting through the service as `auth_service`** (was 0022): deadlock on the last admin lock, and not atomic.
- **`select` on `app.retention` for `app_jobs`** (was 0036): `app_jobs` would then keep a table permission.

## Consequences

- The generator template adds a row to `app.retention`; every app table gets one (was 0022).
- The allowlist of `app_definer` on `better_auth` (ADR 0014, `db/tests/invarianten.sql`) grows with
  `session("userId", "createdAt", "userAgent")` (export), `delete` on `"user"` and `verification`, and `verification("value")`
  (deletion). ADR 0010 and framework §6 name that: protected, with the owner's approval in the PR that builds it (was 0022).
- Without the runner of 0050 the catalogue exists, but cleans up nothing.
