# Golden path: a feature through every layer

Lite only for limited fixes within existing behavior; otherwise full or ultra — framework §8. This path describes full and ultra work.

For other functional UI changes to existing components in the template, the brief,
code, tests and user documentation go in one PR (ADR 0056, ADR 0128). The brief shortens the
document, not the roles: they stay as framework §8 requires them. The
[agent procedure](operations/agent-walkthrough.md#routes-and-mini-spec-adr-0046) describes scope and build evidence.
The existing toast API is `useToast().success/error/clear`, with `ToastProvider` in `src/web/main.tsx`; the provider renders the messages itself, once for the whole app, also on
`/login` and `/uitnodiging` and across a shell switch (spec schillen), except when the signed-in layout goes away: it then calls `clear`, as when another user turns out to be signed in, so a message shown just before or on leaving it does not stay. A separate `<Toaster />` no longer exists.
A success message disappears after five seconds of active time, even when a screen creates it from a mount effect.
Hover and focus pause the countdowns; a new message does not restart existing countdowns, and a line in the message shows
how much is left (`src/core/web/lib/toast-countdowns.ts`). Messages slide in and out (`toast-motion`,
`src/core/web/styles/index.css`). An error message stays until it is closed, with one exception: a fourth error pushes
out the oldest. A success never pushes out an error, so four messages can show (`withinMaximum`,
`src/core/web/ui/toast.tsx`). After a close with the keyboard the focus goes back to where it was
(`src/core/web/lib/toast-focus.ts`). Regressions: `src/core/web/ui/toast-effect-timers.test.tsx`.
Update this usage example when the placement changes; the agent instruction does not need to change with it.

Copy from account management (spec `docs/template/specs/accountbeheer.md`). Order as in the workflow (framework §8): first the brief (full) or the spec (ultra),
then from database to screen. Each step points to the file that demonstrates it.

## Start with `pnpm new:resource <name>`

For a resource with an owner per row (ADR 0047). Name: plural, kebab-case, English (`invoices`). Only the main session
runs it; `--dry-run` shows the plan without writing, and if a target already exists, it writes nothing.

1. **Without a spec:** `pnpm new:resource <name>` creates `docs/specs/<name>.md` (status `proposed`) with the derived routes,
   permissions and policies; roles, fields, visibility for an admin, deleted accounts and texts are open questions, deliberately at the top, under an `OV-1 ⚠ open` line that blocks `approved` until the owner answers them; the section "Copy the shape of" points to `src/api/routes/files.ts`, also for deleting your own row (and, by analogy, changing it: `.returning()`, 0 rows is `NOT_FOUND`), and for the table to `src/web/features/design-system/paged-view-example.tsx` (`PagedView` around `DataTable`). The generated list is a table with page numbers, with an index `(owner_id, created_at desc, id desc)` in its migration.
2. **Spec `approved`:** `pnpm new:resource <name> --roles user,admin` creates workflow step 2 (contract, handlers that return
   501), without tests:
   - new: `src/shared/contracts/<name>.ts`, `db/migrations/<timestamp>_<name>.sql` (table pattern from
     the security review in ADR 0047; a name with `-` becomes `_` in SQL; the migration also registers the table in `app.retention`, framework §6), `src/api/routes/<name>.ts`,
     `src/web/features/<name>/queries.ts`, `src/web/features/<name>/<name>-page.tsx`, `src/web/routes/_app/<name>.tsx`
     (and `src/web/routeTree.gen.ts` regenerated);
   - changed: `src/shared/contracts/index.ts`, `src/shared/ids.ts` (created if it is missing) and `db/ids.json` (brand `<Naam>Id`), `src/shared/limits.ts`
     (page size), `src/web/copy/ui.ts` (texts in the language of `APP_LANGUAGE` in `src/shared/app.ts`, Dutch without it; it stops
     when that constant is there with anything but a written `'en'` or `'nl'`;
     to be replaced by the ones from the spec), `src/web/lib/nav.ts` (menu item),
     `src/shared/permissions.ts` (`<name>:read` and `<name>:write`) and `src/api/app.ts` (the routes); those two are no longer a
     gate path (ADR 0046 point 32), but they are an owner path in the template (the owner merges; in an app the main session,
     `node scripts/kit/facts.mjs path <path>`, framework R-REPO-03), and the reviewer checks the new permission and routes (R-WORK-09);
     `docs/operations/privacyregister.md` (a line for the table, equal to its row in `app.retention`; spec privacy, AC-2);
   - existing tests, as a printed change that the main session applies with Edit: `src/shared/permissions.test.ts` and
     `src/web/routes.test.tsx` (menu per role); the output also names what to change by hand (`e2e/start-screens.spec.ts`). Reasons in the PR;
   - the entry of the new screen in the table of screens, as a printed change of `e2e/screens.ts`: it signs in with the first
     role of `--roles`, makes one row and returns the first row; fill in there the fields that the spec adds;
   - the declaration for the security suite, as a printed change (`--- test/security/app/resources.ts`): one line per route in
     `APP_ROUTES` (scope `owner`) and one line in `APP_RESOURCES`, with the samples as `INVULLEN`. `createSecond` is
     mandatory for the check on pages or cursor: A and B each get two different rows. `role` picks an allowed test role
     (`user` if allowed, otherwise the given role); admin actors get real MFA sessions. `update` is only needed
     for an update route or an update grant; if the API field name differs from the column name, `updateRow` gives the column. The
     generator does not write this file (`scripts/kit/new-resource.mjs`, `declarationContent`);
   - the lines `'<name>:read'` and `'<name>:write'` for `APP_ORACLE`, as a printed change
     (`--- test/security/app/oracle.ts`); without those lines security/AC-4 is red (spec `suite-volgt-contract`).
3. A new resource is always ultra (framework §8): the separate tester writes the tests first
   (pgTAP per policy, integration, e2e), puts the declaration in
   `test/security/app/resources.ts` and fills in the samples (until then `pnpm test:db` is red); the developer adds the fields with
   column grants to the generated, not yet committed migration (a PR holds at most one new migration,
   `docs/operations/agent-walkthrough.md`) and builds the handlers. A create on such a table is written as SQL, as in
   `src/api/routes/files.ts` (`startFileRoute`): `tx.insert()` of Drizzle names every column, also `owner_id`, so the database refuses
   it and the route answers 403 `FORBIDDEN`. The steps below then apply per file.

`pnpm check:new-resource` proves in a temporary copy of the assembled starter that the output passes the fast checks of the
starter (its own job in CI, not in every `gate:fast`; ADR 0073, ADR 0133; `scripts/kit/run-trial.mjs:1`). The generator adds no dependency: the route tree comes from the already installed `@tanstack/router-plugin`
(ADR 0047 point 8–9).

## Path parameters and error order

Under "Routes and error codes", record for every path parameter (such as `:id`) the allowed shape, the shared zod schema
in the contract, the error code and the moment of validation. A body schema alone does not cover a path parameter.
The shape follows the domain: a UUID for a UUID resource, no UUID assumption for, say, a Better Auth ID.
A type brand proves no shape validation: `brandedId` in `src/core/shared/ids.ts` only checks length. So name
the schema that actually checks the required shape; the name of a branded ID alone is not enough.
`new:resource` already does this: the contract validates `:id` with `z.uuid().pipe(<Naam>Id)` (`scripts/kit/templates/contract.ts.tmpl`).
Before an external call, describe how the path parameters it uses are validated; invalid input must not reach that
call. Also check separators and encoded input, such as `..%2F..%2Fx`, against the chosen shape;
a UUID parameter must reject such values.

Check the error order against the existing kit, after the general HTTP middleware: session, rate limit, contract validation,
missing role, permission, MFA, handler and output validation. Sources: `routeHandler` in
`src/core/api/http/create-app.ts`, `createWithUser` in `src/core/api/db/with-user.ts` and `check` in
`src/core/shared/can.ts`. A new preliminary step must not silently change that visible error order.
A route with a partner call (`definePartnerRoute`) follows the order of spec partnerstap, source
`src/core/api/http/partner-route.ts`: `load` checks the existence and owner of a resource from the input, so before the call.

For a preliminary step, specify which validation comes before it, which external call it makes and when its error
becomes visible. An error from the external service must not replace `FORBIDDEN` or `MFA_REQUIRED`. If needed, describe
how the error is kept until after the permission check and the route-specific availability and owner checks.
Check whether the kit already offers that mechanism; a design in an ADR is not yet an available API.

Include combined errors as acceptance criteria; a separate test per error does not prove the order:

| Situations occurring together | Expected outcome |
|---|---|
| No valid session, invalid path parameter and external service unreachable | `UNAUTHENTICATED` |
| Valid session, rate limit exceeded and invalid path parameter | `RATE_LIMITED` |
| Valid session, within rate limit, invalid path parameter and external service unreachable | `VALIDATION`; external call not made |
| Valid input, missing or disallowed role and external service unreachable | `FORBIDDEN` |
| Valid input, allowed admin role without the required MFA and external service unreachable | `MFA_REQUIRED` |
| Valid input and required rights/MFA, external service unreachable | Route-specific error code and order of the availability and owner checks explicit in the brief or spec |

## Transaction boundary in the spec

Check the transaction plan against `routeHandler` in `src/core/api/http/create-app.ts` and the context in
`src/core/api/route/kit.ts`: the handler and output validation run inside one `withUser` transaction. The handler gets
`ctx.tx`, not `withUser` to open a second transaction itself. An error from the handler or output validation aborts the
transaction; changes and audit are rolled back. Saving a change and then throwing an `AppError` therefore does not work.

A call through `ctx.services` from the handler also happens inside that transaction. If the flow needs an external
network call between two database steps without an open transaction or a held connection, first record an
explicit kit mechanism in the spec (such a flow is ultra). The kit has one: `defineRoute(contract, handler, { prepare })`
(`src/core/api/http/prepare-route.ts`, example `complete` in `src/api/routes/files.ts`). `prepare` runs without an open
transaction and without a connection, after the rate limit and the input validation but before role, permission and MFA; it gets only
`input`, `actor` and `services` and may therefore only read, without side effects. An error from `prepare` only surfaces at
`ctx.prepared()` in the handler: after the kit's role and permission check, and after the own-row check if the
handler calls `ctx.prepared()` only after it (as `complete` does).

A `GET` route runs read-only: no `ctx.audit` (the handler context does not have it, `HandlerContext` in
`src/core/api/route/context.ts`) and no writes (Postgres rejects them, which becomes a 500); an audited read is a `POST`.

`ctx.afterCommit` and `ctx.afterRollback` schedule external effects or compensation after the transaction; they do not split the handler
into two transactions (`src/core/api/http/route-effects.ts`). An error after commit does not roll back committed data,
and the client still gets an error (usually 500, for an `AppError` its code): so keep an `afterCommit` effect small and idempotent, or put the work in a
queue that a background job picks up (like the mail outbox).
Calling a partner is therefore not possible from the handler or `afterCommit`: the outbound client (`src/core/api/outbound`) rejects
a call inside the `withUser` of a route or through `guardWithUser`, and in `afterCommit` (R-CODE-12, spec [uitgaande-client](template/specs/uitgaande-client.md)).

## Integration with an external service

An integration follows the skill `new-integration`: first classify it on six properties and check them against
`node scripts/kit/facts.mjs integrations` (a value without a building block: stop and report), then an app ADR that names the
partner and a spec with the section "Integration". The template itself names no existing service (ADR 0077 point 8): examples only with
`<name>`, `<host>` and `<partner>`. The route follows "Error order" in partnerstap; a switched-off integration and a 429 count as in
uitgaande-client. The building blocks:

- Registry and switch: [koppelingsregister](template/specs/koppelingsregister.md); on and off with `pnpm integration:switch`.
  Without `write` its client only reads (a `POST` with `onlyReads: true`); `path` is a literal type, `appEnv` that of the process.
- Outbound client with timeout, retries and schema check: [uitgaande-client](template/specs/uitgaande-client.md).
- Secrets in env with `secret()`: [geheimen-in-env](template/specs/geheimen-in-env.md).
- Lint rules against network access and secrets outside the client: [netwerk-en-geheim-rails](template/specs/netwerk-en-geheim-rails.md).
- The partner call in the route (`definePartnerRoute`, `rateLimit: 'expensive'`): [partnerstap](template/specs/partnerstap.md).
- Fixed shape per integration with a contract test (`describeContract`) and check: [koppelingsvorm](template/specs/koppelingsvorm.md).

## Files

The example is `/bestanden` (spec [bestandsopslag](template/specs/bestandsopslag.md), ADR 0060): uploading, listing, downloading and
deleting your own documents. It differs from `new:resource` on three points: the key `storage_key` follows from `id`
(never input), a row has a status (`pending` until `complete`), and there is no `PATCH` but there are `complete` and `download`.

- Migration and queue: `db/migrations/20261127120000_files.sql` (column grants, policies `files_*`, trigger
  `files_enqueue_deletion` to `app.file_deletions`); pgTAP in `db/tests/files.sql`.
- Routes: `src/api/routes/files.ts`. Every handler first calls `ctx.services.files.ensureAvailable()` (without an adapter
  `STORAGE_UNAVAILABLE`); the handler checks type and size against `FILE_LIMITS` (`src/shared/limits.ts`), not the contract.
  `complete` uses `prepare` for `stat` outside the transaction and asks for the result only after the own-row check
  (`ctx.prepared()`). Starting counts under an advisory lock per owner (`FILE_LOCK_NAMESPACE`).
- Wiring: `runServer` builds the service and passes it to `createServices(auth, { files })`, which puts it in
  `ctx.services.files` (`src/core/api/server/compose.ts`, `src/api/services.ts`); without `files`, a service without an
  adapter. `buildApp({ files })` only passes the limits and the dev route (`src/api/app.ts`).
- Screen: `src/web/features/files/` (upload in one mutation: start, `uploadFile` to the signed URL, `complete`; the
  form schema `upload-schema.ts` lives in the feature, because a `File` is not JSON). The file field is `Input` with
  `type="file"` in a `Field` (FormField requires a text value). The field shows the file names and a cross that empties the
  input and fires `change` with no files (`src/core/web/ui/input.tsx:49`); layout classes in `className` go on the input, not
  on its wrapper.

**Linking a file to a resource of your own** (OV-12): give the table of that resource a column
`file_id uuid references public.files (id)` (with `on delete set null` or `cascade`, according to the spec) and check in
the route that the file belongs to the same owner and is `ready` (a `select` on `public.files` under RLS returns no row for someone
else's or a pending file: `NOT_FOUND`). A generator option for this only comes when a second app needs this pattern (ST-06).

## Own data in the export and on deletion

`GET /api/me/export` (spec [privacy](template/specs/privacy.md), parts B and D; R-PRIV-04) returns `core` from `app.kit_export_me()` and under
`app` the output of every registered exporter. An app with its own table of personal data adds an exporter:

- Define it with `defineExporter({ name, output, run })` (`src/core/api/privacy/index.ts`); example: `filesExporter` in
  `src/api/privacy.ts`. `run(tx, userId)` gets the `tx` of the request and the ID of `ctx.actor`; filter explicitly on
  `userId` (`where owner_id = userId`), not only through RLS. The output must pass `output`, otherwise `INTERNAL_ERROR`.
- Register it in the list `privacy.exporters` in `src/api/privacy.ts`; `buildApp` passes that to `createApp({ privacy })`
  (`src/api/app.ts`). The name is unique and `[a-z][a-z0-9-]*`, otherwise `createApp` fails at startup.
- Test with an integration test with two users that the export of A holds no row of B (`test/api/me-export.int.test.ts`).

`DELETE /api/accounts/:id` (part C; R-PRIV-02) runs `app.delete_account` and then every registered eraser, in
the same tx (`ctx.privacy.deleteAccount`, `src/core/api/privacy/index.ts`). Data with a foreign key to `better_auth."user"`
already disappears through the cascade (R-DB-14); an eraser is only for data without a foreign key:

- Define it with `defineEraser({ name, run })` and register it in `privacy.erasers` in `src/api/privacy.ts` (same
  naming rules). `run(tx, userId)` gets the ID of the deleted account.
- `run` calls a function of your own (`security definer`, owner `app_definer`, R-DB-09) that itself requires `app.is_mfa_admin()` and
  rejects the call as long as `better_auth."user"` with that ID still exists; that makes `ctx.privacy.deleteAccount` the only way to it.
- If an eraser throws, everything rolls back (including the account and the audit line) and the route answers `INTERNAL_ERROR`.
  Example with a fixture: `test/api/account-delete.int.test.ts` (privacy/AC-16, AC-19).

## Adding a background job

A periodic job of the app (for example sending reminders) runs in the core runner, without changing `src/core`
(spec [achtergrondtaken](template/specs/achtergrondtaken.md), "Extension point"; ADR 0050; runbook
`docs/operations/background-jobs.md`).

1. **Definition**: a `JobDefinition` (`src/core/api/jobs/runner.ts`) with `name` (without data, for example
   `files.delete-blobs`), `key` from 100 up (1–99 is core: `core.purge_auth` 1, `core.purge` 2, `core.mail` 3; the template
   uses 100 for `files.delete-blobs`) and optionally `intervalSeconds`. A number outside the range or a duplicate makes the
   server fail at startup (`validateJobs`).
2. **Registering**: add it to `appJobs` in `src/api/jobs/index.ts`; `src/api/server.ts` passes that as `jobs` to
   `runServer` (a list, or a function that gets `{ files }`).
3. **Data**: `run({ withJob, signal, log })` gets a `tx` as `app_jobs` per batch. That role has no rights on
   tables, only `execute` on functions of class `job` (R-DB-01, R-DB-11). So read or write through a
   `security definer` function in a new migration (R-DB-09), with `grant execute … to app_jobs` and a line with class
   `job` in `db/tests/functions.sql` (own function of an app: a row in `db/tests/app/functions.psql`), plus a pgTAP test. A `select` directly on an app table gives `42501`
   (runbook, `errorClass`).
4. **Behavior**: one batch per `withJob` call, idempotent (an aborted batch rolls back and comes back the next
   round); stop starting new batches once `signal.aborted` is set (`drainBatches(batch, { signal, batchSize })` from
   `src/core/api/jobs` does that, but only with `signal`); log only through `log`, without data, never with `console`.
   Pass `signal` to every call to an external service, so that stopping does not wait for a slow connection.
   **Mail from an app job does not exist yet**: the job `core.mail` only sends the core kinds (`sendCoreMail`,
   `src/core/api/auth/core-mail.ts`; another kind fails with `INTERNAL_ERROR` and, after `MAIL_MAX_ATTEMPTS` attempts with backoff, permanently). If an app job must send mail,
   first ask the owner for a decision.
5. **Tests**: a unit test of `run` with a fake `withJob`, and an integration test (`*.int.test.ts`) of the function as
   `app_jobs`. Example: `src/api/jobs/files.ts` with `test/jobs/files-delete-blobs.int.test.ts`.

## Adding or removing a role

An app adds roles without changing `src/core` (spec [rollenregister](template/specs/rollenregister.md)). `user` and
`admin` are fixed; `beheer: true` requires an MFA session for every permission of the role and counts toward the last administrator.
The registry lives in two places that must match: the code and the table `app.roles`.

Adding, in one PR:

1. **Migration**: `select app.register_role('planner', false);` in a new migration (`db/migrations/`), then
   `pnpm db:generate`. The name matches `^[a-z][a-z0-9_]*$` and is at most 32 characters (`ROLE_NAME_MAX_LENGTH`).
2. **Registry**: `defineRoles({ planner: { beheer: false } })` in `src/shared/roles.ts`, with the same flag as the migration.
3. **Permissions**: the role on every own permission it gets in `ownPermissions` (`src/shared/permissions.ts`); a kit permission
   (`src/core/shared/permissions.ts`) goes through `kitGrants` in the same file, for example `{ auditor: ['design-system:read'] }`.
   A kit permission that only `beheer` roles have goes only to an own role with `beheer`. Never switch `beheer` on just for
   such a permission: that flag opens every admin check in the database.
   Every role has `app.use` automatically. Also grant `me:read` (a kit permission) to a role that signs in through the web app.
   `definePermissions` rejects a name outside the registry and a grant it does not allow when it loads.
4. **Seed account and name**: a line in `src/api/dev/seed-accounts.ts` and in `roleLabels` (`src/web/copy/ui.ts`); without
   them it is a type error. The dev role switcher, the role filter and the invite form then show the role automatically.
5. **Tests**: a test per disallowed role for every permission (`src/shared/permissions.test.ts`: own rows in `own`, a kit
   permission the role has, `app.use` included, in `ownRoles`, and a `beheer` role in `mfaRoles`); in
   `test/security/app/oracle.ts` the role on every own permission it gets in `APP_ORACLE`, on every kit permission it gets
   (`app.use` included) in `APP_ROLE_GRANTS`, and for a role with the beheer flag also in `APP_MFA_ROLES` (the actor kinds of the security suite come from the registry automatically; `appUseDifference` and
   `adminDifference` in `test/security/routes.int.test.ts` are red with the role name until that matches); and `pnpm test:db`:
   `test/auth/roles-register.int.test.ts` fails as long as code and database differ.

Removing goes the other way round: first give the holders another role (`app.assign_role`), then remove the role from the permissions, the
seed account, `roleLabels` and `src/shared/roles.ts`, and add a migration with `select app.unregister_role('planner');` (with
holders the database rejects it: `23503`). Changing the flag: call `app.register_role` again and bring `src/shared/roles.ts`
in line; the database rejects it with `LAST_ADMIN` if no countable administrator would remain.

If they drift apart, access is denied rather than granted: a role only in the code cannot be assigned (`23503`), a role only in the
database gets `FORBIDDEN` on every route, and account management stays behind `app.is_mfa_admin()` (the flag in the database).
If the permission table gives account management to a role without `beheer`, the database rejects it (`FORBIDDEN`).

## The main menu: on top or on the side

An app has one main menu, and either one shows the same screens from the same list, `navItems` in `src/web/lib/nav.ts`
(spec [schillen](template/specs/schillen.md), part C). No screen knows which it is.

- **Which one fits**: a new app starts with the menu on top. At most five parts (`TOPBAR_INLINE_ITEMS`): keep it there. More parts, or parts in groups: on the side. On
  top, items past the fifth sit under "More" and groups have no headings. Another number: `itemsBeforeMore` in
  `src/web/lib/nav.ts`; names that no longer fit are cut off, which `pnpm ui:check` shows.
- **Switch**: set `menuPlace` in `src/web/lib/nav.ts` to `'top'` or `'side'`; `AppLayout`
  (`src/web/features/layout/app-layout.tsx`) does the rest. Write the choice as a line in the style book
  (`docs/design/style-book.md`, under "Character").
- **On the side**: a column with the name of the app, the items and, at the bottom, actions and profile menu. A button
  collapses it to icons, with the name of an item as a tip; the choice is kept in this browser. `topbarActions` are hidden
  while it is collapsed. Narrower than `md` it is the phone layout below.
- **On a phone** (part D, `src/core/web/ui/bottom-menu.tsx`): both have a bar at the bottom with the first three items and
  "More", or all of four, so put the most used first. Elsewhere narrower than `md`: a menu button with a sheet. Something
  of your own fixed at the bottom adds `var(--bottom-menu-room)`. In a unit test without CSS both menus are found: ask for
  one by its name. With "More" open `mainMenu(page)` finds two, so look inside the dialog.
- **On top**: a bar that stays in view from `md` in a window at least 40rem high, with the items on a see-through surface.
- **Groups and counters**: give an item `group` (the heading it belongs to) or `counter` (`{ value, label }`; `label` says
  what is counted and is part of the name of the link, 0 shows nothing, above 99 shows "99+"). Fill a counter in the layout
  component from a query. An item without `icon` shows its first letter in a collapsed column.
- **A test** of a screen finds the menu with `mainMenu(page)` from `e2e/support/language.ts`, so it holds for both.

## A second shell

A part of the app with its own layout (for example a portal next to the admin area) gets its own layout route with
its own shell (spec [schillen](template/specs/schillen.md), part B). Skip link, focus, offline notice and printing come
from `ShellFrame`; notifications from `ToastProvider`. A complete example with two layout routes, guard, navigation per shell and
`ThemeScope`: `src/web/features/layout/two-shells.test.tsx`. `pnpm check:shells` (in `gate:fast`) guards steps 2 and 3 and that `ShellFrame` only appears in a shell. It reads
statically: a layout route with an inline component (`component: () => …`) or a shell more than one level below the
layout component is invisible to it and it reports that as an error; give the route the layout component itself.

1. **Choose the shell**: `SidebarShell` or `TopbarShell` (shape: `src/core/web/ui/sidebar-shell.tsx`,
   `src/core/web/ui/topbar-shell.tsx`), or a shell of your own on `ShellFrame` in `src/web/ui/<name>-shell.tsx`. A shell of your own
   is an own component with a row in the style book: get the owner's approval first. Render `ShellFrame` nowhere except in a shell in
   `src/core/web/ui/` or `src/web/ui/`.
2. **For a shell of your own, a contract test**: `shellContract(MijnSchil, { props })` from `#core/web/ui/testing.tsx` in a
   test file next to the shell (shape: `src/core/web/ui/shell-contract.test.tsx`). Without that suite `check:shells` fails.
   A shell of your own passes `buildInfo` from `ShellProps` to `ShellFrame` (the footer with version and build, spec
   release-versie); the suite requires it. The layout component fetches it with `useBuildInfo(showsBuildInfo(path))` from
   `src/web/features/layout/queries.ts` (shape: `src/web/features/layout/app-layout.tsx`).
3. **The layout route** in `src/web/routes/_<name>.tsx`: an id of one segment that starts with `_`, `beforeLoad: guard(…)` and
   the layout component as `component` (shape: `src/web/routes/_app.tsx`). The lint rule `route-guard` guards the guard; that
   the component renders a registered shell is guarded by `check:shells`. Screens of that part are child routes in
   `src/web/routes/_<name>/`.
4. **The permission**: an existing one, or a new one in `src/shared/permissions.ts` with a test per disallowed role
   (`src/shared/permissions.test.ts`, R-TEST-03).
5. **The layout component** in `src/web/features/layout/` that fills the shell with navigation, user name and profile menu,
   optionally inside a `ThemeScope` with a theme from `src/web/styles/themes.ts` (shape:
   `src/web/features/layout/app-layout.tsx`).
6. **A navigation list of its own** as an export in `src/web/lib/nav.ts` (next to `navItems`), filtered in the layout component with
   `visibleNavItems`. A link to the other part is only in the list together with the permission of that part.
7. **E2E**: each screen of the shell gets its entry in `e2e/screens.ts`, and the layout itself a test in
   `e2e/<name>.spec.ts` with `checkScreen(name, shows)` (shape: `e2e/shell.spec.ts` for the rest). `ui:check` runs the spec
   too, but does not discover a new layout route without an address by itself.

## Steps

1. **Brief** (full, skill `spec`), or on ultra a **spec** with status `approved`: `docs/template/specs/accountbeheer.md` (routes, error codes, texts, ACs, test plan).
   A screen first goes through steps 1 to 4 of the skill `design`.
2. **Migration** with RLS, grants and policies, or a view owned by `app_definer`: `db/migrations/*_user_roles.sql`, `*_accounts_view.sql`; a function owned by `app_definer` that writes to `better_auth`: `*_account_blocking.sql` (ADR 0043). Names that start with `kit_` are the kit's (skill `migration`, step 1).
   pgTAP per policy: `db/tests/user_roles.sql`, `db/tests/accounts.sql`; new function → line in `db/tests/functions.sql`.
   An app does not edit the kit files in `db/tests`: its own rows go in `db/tests/app/` (spec kit-and-app-parts), with
   literal values only: functions in `functions.psql`, security exceptions in `security.psql`, insert registrations and
   delete probes in `writability.psql` with their sample rows in `writability-rows.psql`, tables with a period in
   `purge.psql`.
   `db/tests/writability.sql` also guards mandatory insert fields and read visibility for deletes by
   `app_definer`. A trigger as an insert source or a newly detected delete table needs an executed probe
   in that file; a registration or an existing policy alone proves no successful operation. For protected
   domain policy, record both a deletable and a protected row; the delete filter must select both.
3. **Generate the schema**: `pnpm db:generate` (snapshot, `src/core/api/db/schema.ts` and `src/api/db/schema.ts`); new id column → `db/ids.json`.
   Before pushing, run `pnpm check:migrations` to catch a missing entry for a new table’s UUID `id` without a database.
   Without a database here: [the three files from the CI log](operations/agent-walkthrough.md#migration-in-the-cloud).
4. **Permission** and **error code**: `src/shared/permissions.ts`, `src/shared/errors.ts`, text in `src/web/copy/errors.ts` (in the language of the app, `APP_LANGUAGE` in `src/shared/app.ts`).
   The permissions of accounts are in the kit table (`src/core/shared/permissions.ts`).
5. **Contract** (zod, `.strict()`): in the app `src/shared/contracts/files.ts`, included in `src/shared/contracts/index.ts`; the account
   contracts are in `src/core/shared/account/contracts.ts`, registered by `src/shared/account.ts`.
   GET and DELETE fields only `z.string()`, `z.enum()`, string `z.literal()`, `z.coerce.number()` or `z.stringbool()`
   (also behind optional/default, in a union or as the input of a pipe), and the first path segment is never `health`,
   `ready`, `auth`, `dev`, a parameter or `*`; otherwise `defineContract` or `createApp` throws (spec `route-valkuilen`).
   A list has one of two shapes (R-CODE-09). With "Load more": `defineListSearch` and `pageSchema`, `{ items, nextCursor }`.
   A table or data gallery has page numbers: `defineTableSearch({ sorts, filters, pageSize })`
   (`src/core/shared/table-search.ts:51`) and `tablePageSchema(row)` (`src/core/shared/table-search.ts:74`),
   `{ items, page, pageSize, total }` (spec [table-pages](template/specs/table-pages.md)).
6. **Integration tests** before the handler: cover disallowed roles, beheer without MFA, invalid input and ACs
   (`test/api/accounts.int.test.ts`, `beginTestDb`, `asUser`).
   The test kit is the default: one transaction that rolls back, with a session made by the test. A route test that needs two requests at the same moment, a real sign-in or session, or rows that are committed uses real accounts: `createSecurityFixtures` in `test/security/fixtures.ts`, shape `test/api/files.int.test.ts`. What it commits stays, so it judges only rows of its own accounts. A test of a background job has another shape: "Adding a background job".
   A separate tester writes them for new or widened permissions (ultra), otherwise the developer does (R-WORK-04).
   For sort ACs, scramble both keys. By score descending then name in UTF-16 code unit order,
   `a:2, B:1, Z:2` must yield `Z:2, a:2, B:1`.
7. **Route**: use `defineRoute` and `tx` (`src/api/routes/files.ts`, registered in `src/api/app.ts`; a table with
   search and sorting: `src/core/api/account/accounts.ts`).
   Outside the database use `ctx.services` (`src/api/services.ts`). For lists, use `decodeListCursor`
   and `containsPattern` for `q` (`ilike`) from `#core/api/route/list-query.ts`. The `lijstquery` rule rejects copies.
   A timestamp in the cursor uses `listCursorTimestamp` from `#core/shared/cursor.ts`: `z.iso.datetime()` lets through
   values that Postgres refuses.
   A table route returns the result of `tablePage(tx, { input, from, select, where, orderBy, key, item })`
   (`src/core/api/db/table-page.ts:115`, import from `#core/api/db/table-page.ts`) unchanged. All conditions, search and
   filters included, go in the one list `where`; a join goes in a subquery in `from`. `item` gives the shape of one row:
   a row that may not show is left out by a condition, never afterwards. Search and filter only on what the answer shows
   this role, otherwise the total tells about the rest. `key` is the primary key of the table (a unique column of a view
   or subquery), and a computed column in `select` needs `.as('name')`. A large table needs per sort order an index in
   that order, for example `(owner_id, created_at desc, id desc)`.
8. **Queries** (key factory with the search in the key, hooks, `placeholderData`, mutations that invalidate): `src/web/features/files/queries.ts`.
9. **Screen** with kit components from `src/web/ui` and texts from `src/web/copy/ui.ts`, in the language of the app and by its word list (`src/web/copy/word-list-en.test.ts` or `word-list.test.ts`). Search first for each part of the screen, on what it must do:
   `node scripts/kit/code-map.mjs --components <words>`. An own component has its `/** @purpose … */` line above it, is
   exported in `src/web/ui/index.ts`, with its example in `src/web/features/app-examples/examples.tsx`, and has its row in `docs/design/style-book.md`; a new kit component
   is exported in `src/web/ui/kit.ts`, with its example in `src/web/features/design-system/`. The list and dialog example is the
   files feature: `src/web/features/files/files-page.tsx`, `upload-dialog.tsx` there.
   A table or data gallery has page numbers (spec [page-buttons](template/specs/page-buttons.md)): `PagedView` around
   `DataTable` or blocks, inside `AsyncView`, with `busy={query.isPlaceholderData}`
   (`src/core/web/ui/paged-view.tsx`; shape `src/web/features/design-system/paged-view-example.tsx`). The query is
   `useQuery(useTablePage({ search, queryKey, fetchPage }))` (`src/core/web/lib/table-page.ts`), and `useListSearch`
   sets the page and drops it on another search, filter or sort order. `new:resource` builds this from the templates,
   with the sort orders newest and oldest.
   A list, table or card shows its own shape while it loads: give `AsyncView` a `skeleton`
   (`src/core/web/ui/skeleton.tsx`), for a table `<Skeleton shape="table" columns={…} />` with every column, also those
   for ticks and actions, and `values={…}` for the lines under the title of a card when it has either
   (`src/web/features/files/files-page.tsx`).
   On a phone a table is cards, with the first column as the title, without its name: put the column that names the
   record first, also before the date that `pnpm new:resource` makes. Beside the sorting of `ListToolbar` make no column
   sortable ([ui-data-display](ui-data-display.md), "Cards on the phone").
   Choosing a filter with `setFilter` keeps the place on the page (`src/core/web/lib/list-search.ts:60`).
   A list that loads more (`defineListSearch`, `uniqueById`) is always `DataTable` with `loadMore`, inside `AsyncView`
   with `refresh`, so that a failed next page leaves the loaded rows in place (shape: the "DataTable" example in
   `src/web/features/design-system/data-display-examples.tsx` for the button,
   `src/core/web/ui/async-view-next-page.test.tsx` for a failed next page; spec
   [resource-generator](template/specs/resource-generator.md)). The rows go through `uniqueById`, because `DataTable`
   rejects duplicate ids. Every sort order of such a list names in `cursorKeys` the maximum length of its key parts;
   `defineListSearch` fails at load time on a key that is too long, and the route builds the cursor with
   `search.encodeCursor(sort, parts)` (`src/core/shared/list-search.ts`). A plain `Table` only for a fixed table
   without pagination or load button.
10. **Route** with guard: `src/web/routes/_app/bestanden.tsx` (a screen of the account module has a thin route file instead:
    `src/web/routes/_app/admin/accounts.tsx`, spec [account-module](template/specs/account-module.md)); menu item per role in `src/web/lib/nav.ts`;
    `src/web/lib/nav-guard.test.tsx` requires per role that a visible item leads to a route that the guard lets through.
11. **E2E**: the screen gets an entry in `e2e/screens.ts` that opens it with data and returns what proves that (sign in with
    `signInAs` of `e2e/support/own-account.ts`; import nothing but types from `@playwright/test` there). `e2e/screens.spec.ts`
    runs `checkScreen` on each entry and `pnpm check:catalog` refuses a screen without one; a route that only redirects
    sets no `component` and needs no entry. A test per AC (shape:
    `e2e/files.spec.ts`), with `checkScreen(name, shows)` of `e2e/support/screen-check.ts` for an empty state, an error or an
    open dialog where it matters: 320, 375, 768 and 1280 px, light and dark, text at 200 % (spec
    [screen-check](template/specs/screen-check.md)). After an action that a test repeats, wait for its
    unique result (the new row, for example), not for a toast: toasts stack, so a strict `getByRole('status')` locator
    resolves to two elements from the second time on (lesson #1572; shape: `uploadViaUi` in `e2e/files.spec.ts`).

PR evidence: `pnpm gate:fast`, `pnpm test:db`, `pnpm ui:check` via the [safe runner or CI on the PR SHA](operations/agent-walkthrough.md).

## Pictures of a screen

`checkScreen` writes per screen `375-light.png`, `375-dark.png`, `1280-light.png`, `1280-dark.png` and `overview.png`
(phone and computer, light and dark side by side) into `screens/<name>/` in the output folder of Playwright: after a local
run `test-results/screens/`, in the runner `.runner-output/test-results/screens/`. In the table the name is the address
without its first `/`, with `_` for other signs, and `index` for `/`. CI uploads them from a green run of `ui:check` as the
artifact `screens-<n>`, kept 7 days (a red run has them in `runner-output-<n>`):

```bash
gh run download <run-id> -n screens-<n> -D .runner-output/screens
```

A session cannot always download it: a cloud session has only `gh api`, and on the default network GitHub's storage is
refused (`*.blob.core.windows.net`, [ENVIRONMENT](ENVIRONMENT.md)). Give the owner the page of the run instead
(`https://github.com/<owner>/<repo>/actions/runs/<run-id>`, the artifact is at its foot) and say so; work around nothing.

A checked screen shows only made-up data, and never a state that shows a code, key or link: in a public repository others
can read the pictures and the messages of the check.
