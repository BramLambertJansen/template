# 0060 — File storage as a port, without default storage

Status: accepted

Revised: 2026-11-12 (#696): by ADR 0089 point 6, in point 1 "ADR (`0100`+)" becomes an app ADR in `docs/adr/` of the app; the number range lapses
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Threshold: A1 (a new contract between core and app: an app registers a storage adapter, [0040](0040-template-app-en-grens-core-app.md))
and A3 (the browser gets contact with an origin outside the app through a short-lived signed URL and a wider `connect-src`; a dev route
outside CSRF and `bodyLimit`). Trigger: lesson #313 ("documentupload wordt per app opnieuw bedacht"); activates the storage part of
roadmap item ST-11. Elaboration: spec [bestandsopslag](../specs/bestandsopslag.md).

## Context

An app that lets users upload documents must today invent its own storage, owner check, limits, signed URLs, metadata, an
upload component and cleanup. Each app does that differently. At the same time the template knows no provider ([0039](0039-stack-provider-neutraal-en-toolchain.md)
points 2 and 4), and `docs/framework.md` §3 rules out a direct data API from a provider to the browser. Bytes in Postgres
(bytea, large objects) would impose a default that the owner does not want.

## Decision

1. **A port without default storage.** Core defines the port `FileStorage` (create an upload URL, create a download URL, look up,
   delete). The template ships no production storage, no provider SDK and no dependency. An app chooses the provider per
   ADR (`0100`+) and ships an adapter in a place that ADR allows (`docs/framework.md` §3). Without an adapter the API registers
   no storage jobs, asks for no extra configuration, and the file routes answer that storage is not available.
2. **One contract test for every adapter, enforced.** Core exports a contract test suite; a check in the gate fails when an
   adapter has no test that runs the suite on it (framework §1 point 2). Among other things the contract demands: creating a URL is local
   signing without a network call; an upload URL writes one object and only if it does not exist yet; a download is an attachment
   with a neutral type.
3. **The browser only through a short-lived signed URL.** Only the API creates a URL, after the permission and owner check, for one
   object and one method, with a validity that core limits. No provider SDK in `src/web`. For storage, the rule in `docs/framework.md` §3 about
   a direct data API of the provider becomes: only such URLs; Storage policies, public buckets and listing stay off,
   and the smoke test proves that a browser session without a URL reads or writes nothing. The `connect-src` of the CSP gets only the
   upload origin that the adapter states.
4. **Metadata in Postgres, owner through RLS.** Every upload has a row with `owner_id`, with RLS like the table pattern. The
   storage key follows from the id of the row; user input (the file name) never goes into the key.
5. **Deleting through a queue.** A deleted metadata row (also through `on delete cascade` on account deletion,
   [0051](0051-audit-log-en-avg.md) points 11–12) puts the key in a queue in the database; a job of the runner
   ([0050](0050-achtergrondtaken-en-mail-outbox.md)) deletes the object and retries on an error. Unfinished uploads expire
   through the catalogue of retention periods.
6. **Locally and in tests an own adapter, never in production.** For development and e2e, core ships an adapter on disk behind a
   dev route, only with `APP_ENV=local` or `test` (like `/api/dev/login-as`, [0043](0043-accounts-uitnodigen-mfa-en-beheer.md));
   elsewhere that route does not exist. The route falls outside `defineRoute`, login, CSRF and the general `bodyLimit`, because the browser sends the
   file without a cookie to a signed URL. Replacing protection: a token with a key that is created at random per process,
   bound to the object key, method and expiry time, for an upload also to the exact size and type, for a download to the file name; its own streaming limit on that size; writing only
   if the object does not exist yet. This is a row in the exception table of `docs/framework.md` §3.
7. **Route kit in two phases.** A route may have a pre-step for calls to the storage without side effects (such as a lookup),
   limited by a timeout. The kit uses two ordinary `withUser()` calls for it: the first only counts the rate limit, then follows
   the pre-step without a transaction or a held connection, then the second with the role and permission check and the handler. The database module
   does not change; the extra empty transaction is a deliberate cost for those routes only. An error from the pre-step is kept and only
   thrown when the handler asks for the outcome, so after the role, permission, MFA, the availability check and the owner check. A route without a pre-step does not change.

## Alternatives

- **Bytes in Postgres** (bytea or large objects): no provider needed, but heavy for backups and the pool, and a default that the
  owner does not want.
- **Upload and download through the API (proxy)**: no extra origin in the CSP, but every byte goes through the API process and clashes with the
  hard `bodyLimit`; host adapters with a small request limit cannot do it.
- **Only a golden path text, no port**: cheaper, but every app chooses the shape of the boundary again; that is the lesson.
- **An S3-compatible service in `compose.yaml`** for local use: closer to production, but an extra service and an SDK or own
  signing in the template.
- **Provider calls in the transaction** or a second transaction per route: simpler in the route kit, but a network call
  then holds a connection, or the route loses one atomic step.
- **A token key derived from an existing secret**: survives a restart, but ties the dev route to the auth secret.

## Consequences

- `docs/framework.md` §3 gets a port row, the adjusted provider rule and the exception for the dev route.
- Every app gets the tables, routes and the screen as starting content; without an adapter they are inert, and an app without files deletes them.
- An app with files chooses the provider, adapter place and region per ADR; CORS, conditional writes and the bucket lifecycle are in a runbook.
- A URL already handed out stays valid until it expires, also after deletion or blocking; that is why the validity is short and limited in core.
- Cleanup only works with the runner (ST-03); until then an app does not use files in production.
