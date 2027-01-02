# Golden path: a feature through every layer

The build order for the app. The route (lite, full, ultra) is stated in the PR; this path describes full and ultra work. Order:
first the intake with the plan card (skill `intake`), then the reviewed brief (full) or the approved spec (ultra), and from there from database to screen. Each step points to the file that demonstrates it; copy from the
files feature (`src/api/routes/files.ts` and friends). Account management is in core
(`src/core/shared/account/`, `src/core/api/account/`): look there for a list with search and sorting.

## Start with `pnpm new:resource <name>`

For a resource with an owner per row. Name: plural, kebab-case, English (`invoices`). `--dry-run` shows the plan without
writing; if a target already exists, nothing is written.

1. **Without a spec:** `pnpm new:resource <name>` creates `docs/specs/<name>.md` (status `proposed`) with the derived
   routes, permissions and policies. Roles, fields, visibility and texts are open questions at the top, under an
   `OV-1 ⚠ open` line that blocks `approved` until the owner answers them.
2. **Spec `approved`:** `pnpm new:resource <name> --roles user,admin` creates contract, migration, route with handlers
   that return 501, queries, list page, route file and menu item (`src/shared/contracts/<name>.ts`,
   `db/migrations/<timestamp>_<name>.sql`, `src/api/routes/<name>.ts`, `src/web/features/<name>/queries.ts`,
   `src/web/features/<name>/<name>-page.tsx`, `src/web/routes/_app/<name>.tsx`), and registers the permissions `<name>:read` and
   `<name>:write`. It prints, and does not write, the changes to existing tests (`src/shared/permissions.test.ts`,
   `src/web/routes.test.tsx`) and to the security declaration (`test/security/app/resources.ts`, `test/security/app/oracle.ts`).
   Apply those with a reason in the PR. It also names what is left to change by hand, such as the menu in
   `e2e/start-screens.spec.ts`. It prints the same way the entry of the new screen for `e2e/screens.ts`; fill in there the
   fields that the spec adds. The list is a table with page numbers: `PagedView` around `DataTable` (shape:
   `src/web/features/design-system/paged-view-example.tsx`), with an index `(owner_id, created_at desc, id desc)` in the
   migration; a sort order that the spec adds gets its own index there.
3. **A new resource is ultra** (new table, permission and routes): the tester writes the tests first (pgTAP
   per policy, integration, e2e), then the developer builds the handlers. The security samples the generator prints for
   `test/security/app/resources.ts` are `INVULLEN` placeholders: the tester fills them in, and `pnpm test:db` stays red until
   then. A PR holds at most one new migration; add the fields with column grants to the generated, not yet committed
   migration. A create on such a table is written as SQL, as in `src/api/routes/files.ts` (`startFileRoute`): `tx.insert()` of
   Drizzle names every column, also `owner_id`, so the database refuses it and the route answers 403 `FORBIDDEN`. Besides the files above the generator also touches `docs/operations/privacyregister.md`, `src/shared/ids.ts`
   and `db/ids.json`, `src/shared/limits.ts` and `src/web/copy/ui.ts`; review those changes too.

## Steps

1. **Brief** (full, skill `spec`), or on ultra a **spec** with status `approved`: `docs/specs/<name>.md` from `docs/specs/_template.md` (routes, error codes, texts, ACs,
   test plan). A screen first goes through steps 1 to 4 of the skill `design`.
2. **Migration** with RLS (enabled and forced), explicit grants and policies using `(select app.current_user_id())`, or a
   view owned by `app_definer`. Names that start with `kit_` are the kit's (skill `migration`, step 1). pgTAP per policy by name: `db/tests/`. A new function gets a row in
   `db/tests/app/functions.psql`. `db/tests/writability.sql` guards mandatory insert fields and read visibility for
   deletes by `app_definer`: a trigger as an insert source or a newly detected delete table needs an executed probe, in
   `db/tests/app/writability.psql` with its sample rows in `db/tests/app/writability-rows.psql`. A table with a period
   goes in `db/tests/app/purge.psql`, a security exception in `db/tests/app/security.psql`. These files hold only rows
   with literal values; the kit files in `db/tests` are not edited. The owner lands every change in `db/tests/app/` and
   `test/security/app/`. A new table also registers in `app.retention`.
3. **Generate the schema**: `pnpm db:generate` (snapshot, `src/core/api/db/schema.ts` and `src/api/db/schema.ts`); a new id column goes in `db/ids.json`.
   Without docker: commit and push the migration, open the PR and wait until `check:snapshot` is red (a PR that conflicts
   with main gets no CI: solve that first). Then `pnpm schema:from-ci` takes the snapshot and `src/api/db/schema.ts` from
   its log; read their diff, then commit and push them. When it refuses, do what it says or stop and say so; never write
   the three files by hand.
4. **Permission** and **error code**: `src/shared/permissions.ts`, `src/shared/errors.ts`, text in `src/web/copy/errors.ts` (in the language of the app, `APP_LANGUAGE` in `src/shared/app.ts`).
5. **Contract** (zod, `.strict()`): `src/shared/contracts/<name>.ts`, included in `src/shared/contracts/index.ts`. GET and
   DELETE fields only `z.string()`, `z.enum()`, string `z.literal()`, `z.coerce.number()` or `z.stringbool()`, and the
   first path segment is never `health`, `ready`, `auth`, `dev`, a parameter or `*`; otherwise `defineContract` or
   `createApp` throws.
   A list has one of two shapes (R-CODE-09). With "Load more": `defineListSearch` and `pageSchema`, `{ items, nextCursor }`.
   A table or data gallery has page numbers: `defineTableSearch({ sorts, filters, pageSize })` and
   `tablePageSchema(row)` from `#core/shared/table-search.ts`, `{ items, page, pageSize, total }`.
6. **Integration tests** before the handler (disallowed role, role with the beheer flag without MFA, invalid input, ACs):
   `test/api/<name>.int.test.ts` with the test kit (`beginTestDb`, `asUser`).
   The test kit is the default: one transaction that rolls back, with a session made by the test. A route test that needs two requests at the same moment, a real sign-in or session, or rows that are committed uses real accounts: `createSecurityFixtures` in `test/security/fixtures.ts`, shape `test/api/files.int.test.ts`. What it commits stays, so it judges only rows of its own accounts. A test of a background job has another shape: "Background job".
   For a new or widened permission the tester writes them (ultra); otherwise the developer writes them first.
7. **Route** with `defineRoute` and `tx`: `src/api/routes/<name>.ts`, included in `src/api/app.ts`. Anything outside the
   database goes through `ctx.services` (`src/api/services.ts`). A list route decodes the cursor with `decodeListCursor`
   and makes `q` fit for `ilike` with `containsPattern`, both from `#core/api/route/list-query.ts`.
   A timestamp in the cursor uses `listCursorTimestamp` from `#core/shared/cursor.ts`: `z.iso.datetime()` lets through
   values that Postgres refuses.
   A table route returns the result of `tablePage(tx, { input, from, select, where, orderBy, key, item })` from
   `#core/api/db/table-page.ts` unchanged. All conditions, search and filters included, go in the one list `where`; a
   join goes in a subquery in `from`. `item` gives the shape of one row: a row that may not show is left out by a
   condition, never afterwards. Search and filter only on what the answer shows this role, otherwise the total tells
   about the rest. `key` is the primary key of the table (a unique column of a view or subquery), and a computed column
   in `select` needs `.as('name')`. A large table needs per sort order an index in that order, for example
   `(owner_id, created_at desc, id desc)`.
8. **Queries** (key factory with the search in the key, hooks, `placeholderData`, mutations that invalidate):
   `src/web/features/<name>/queries.ts`.
9. **Screen** with kit components from `src/web/ui` and texts from `src/web/copy/ui.ts`, in the language of the app: `src/web/features/<name>/`.
   Search first for each part of the screen, on what it must do: `node scripts/kit/code-map.mjs --components <words>`. A list
   with search and sorting in the search params uses `useListSearch` and `ListToolbar`. A table or data gallery has page
   numbers: `PagedView` around `DataTable` or blocks, inside `AsyncView`, with `busy={query.isPlaceholderData}` (shape:
   `src/web/features/design-system/paged-view-example.tsx`), and as query
   `useQuery(useTablePage({ search, queryKey, fetchPage }))` (`src/core/web/lib/table-page.ts`); `pnpm new:resource`
   makes this. A list that loads more (`defineListSearch`, `uniqueById`) is `DataTable` with `loadMore` inside
   `AsyncView` (shape: the "DataTable" example in `src/web/features/design-system/data-display-examples.tsx` for the
   button, `src/core/web/ui/async-view-next-page.test.tsx` for a failed next page), with `refresh` to show that a refresh
   is running (shape: `src/web/features/design-system/refresh-example.tsx`). Its route builds the cursor with
   `search.encodeCursor(sort, parts)` (`src/core/shared/list-search.ts`). A plain `Table` only for a fixed table without
   pagination.
   On a phone a table is cards, with the first column as the title, without its name: put the column that names the
   record first, also before the date that `pnpm new:resource` makes. Beside the sorting of `ListToolbar` make no column
   sortable. While it loads: `<Skeleton shape="table" columns={…} />` with every column, and `values={…}` for the lines
   under the title when the table has ticks or actions (`src/web/features/files/files-page.tsx`).
   No component fits: skill `new-component`. An own component goes in `src/web/ui/`, with its `/** @purpose … */` line
   above it, its export in
   `src/web/ui/index.ts` and its example in `src/web/features/app-examples/examples.tsx` (`/design-system`, tab
   `Own components`) and its row in `docs/design/style-book.md`; `src/web/ui/kit.ts` is the kit's.
10. **Route** with guard: `src/web/routes/_app/<name>.tsx`; menu item per role in `src/web/lib/nav.ts`;
    `src/web/lib/nav-guard.test.tsx` requires per role that a visible item leads to a route the guard lets through.
11. **E2E**: the screen gets an entry in `e2e/screens.ts` that opens it with data and returns what proves that (sign in with
    `signInAs` of `e2e/support/own-account.ts`; import nothing but types from `@playwright/test` there). `e2e/screens.spec.ts`
    runs `checkScreen` on each entry and `pnpm check:catalog` refuses a screen without one; a route that only redirects
    sets no `component` and needs no entry. A test per AC in
    `e2e/<name>.spec.ts` (shape: `e2e/files.spec.ts`), with `checkScreen(name, shows)` of `e2e/support/screen-check.ts` for
    an empty state, an error or an open dialog where it matters: 320, 375, 768 and 1280 px, light and dark, text at 200 %.

Evidence per PR: `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm test:db` and `pnpm ui:check`, or the CI result on
the right SHA. On ultra also the outcome of the skill `security-review`.

## Path parameters and error order

In the brief or spec, record for every path parameter (such as `:id`) the allowed shape, the shared zod schema in the contract, the
error code and the moment of validation. A body schema alone does not cover a path parameter. The shape follows the
domain: a UUID for a UUID resource, no UUID assumption for a Better Auth ID. A type brand proves no shape validation
(`brandedId` in `src/core/shared/ids.ts` only checks length), so name the schema that really checks the shape. Check
separators and encoded input such as `..%2F..%2Fx` against it. `new:resource` already validates `:id` with
`z.uuid().pipe(<Name>Id)`.

The error order of the kit, after the general HTTP middleware: session, rate limit, contract validation, missing role,
permission, MFA, handler and output validation (sources: `routeHandler` in `src/core/api/http/create-app.ts`,
`createWithUser` in `src/core/api/db/with-user.ts`, `check` in `src/core/shared/can.ts`). A new preliminary step must not
silently change it. Put combined errors in the ACs; a test per error does not prove the order:

| Situations occurring together | Expected outcome |
|---|---|
| No valid session, invalid path parameter and external service unreachable | `UNAUTHENTICATED` |
| Valid session, rate limit exceeded and invalid path parameter | `RATE_LIMITED` |
| Valid session, within rate limit, invalid path parameter and external service unreachable | `VALIDATION`; external call not made |
| Valid input, missing or disallowed role and external service unreachable | `FORBIDDEN` |
| Valid input, admin role without the required MFA and external service unreachable | `MFA_REQUIRED` |

## Transaction boundary

The handler and output validation run inside one `withUser` transaction (`routeHandler`, `src/core/api/route/kit.ts`). The
handler gets `ctx.tx` and never opens a second transaction. An error from the handler or output validation aborts the
transaction: changes and audit roll back, so saving a change and then throwing an `AppError` does not work. A call through
`ctx.services` also happens inside that transaction.

For an external call between two database steps use `defineRoute(contract, handler, { prepare })`
(`src/core/api/http/prepare-route.ts`, example `complete` in `src/api/routes/files.ts`): `prepare` runs without a
transaction, after the rate limit and input validation but before role, permission and MFA, may only read, and its error
only surfaces at `ctx.prepared()` in the handler. A `GET` runs read-only: no `ctx.audit`, no writes; an audited read is a
`POST`. `ctx.afterCommit` and `ctx.afterRollback` schedule effects after the transaction; keep them small and idempotent,
or queue the work for a background job. A partner call is not possible from the handler or `afterCommit`; use
`definePartnerRoute` (`src/core/api/http/partner-route.ts`), where `load` checks existence and owner before the call.

## Integration with an external service

Follow the skill `new-integration`: classify the integration on six properties, write an app ADR that names the partner
and a spec with the section "Integration". Building blocks: registry and switch (`pnpm integration:switch`), the outbound
client with timeout, retries and schema check (`src/core/api/outbound`), secrets in env with `secret()`, and
`definePartnerRoute` with `rateLimit: 'expensive'`. Add a contract test (`describeContract`) per integration.
Without `write` the client only reads (a `POST` with `onlyReads: true`); `path` is a literal type, `appEnv` that of the process.

## Files

The example is `/bestanden`: uploading, listing, downloading and deleting your own documents. The key `storage_key` follows
from `id` (never input), a row has a status (`pending` until `complete`), and there is `complete` and `download` instead of
`PATCH`.

- Migration and queue: `db/migrations/*_files.sql` (column grants, policies `files_*`, trigger `files_enqueue_deletion`);
  pgTAP in `db/tests/files.sql`.
- Routes: `src/api/routes/files.ts`. Every handler first calls `ctx.services.files.ensureAvailable()`; type and size are
  checked against `FILE_LIMITS` in `src/shared/limits.ts`.
- Screen: `src/web/features/files/` (upload in one mutation: start, upload to the signed URL, `complete`).
- Linking a file to a resource of your own: a column `file_id uuid references public.files (id)`, and the route checks that
  the file belongs to the same owner and is `ready` (RLS returns no row for someone else's file: `NOT_FOUND`).

## Own data in the export and on deletion

`GET /api/me/export` returns `core` from `app.kit_export_me()` and under `app` the output of every registered exporter. An app
table with personal data adds one: `defineExporter({ name, output, run })` (`src/core/api/privacy/index.ts`, example
`filesExporter` in `src/api/privacy.ts`), registered in `privacy.exporters` in `src/api/privacy.ts`. `run(tx, userId)` filters
explicitly on `userId`; the output must pass `output`. Test with two users that the export of A holds no row of B
(`test/api/me-export.int.test.ts`).

`DELETE /api/accounts/:id` runs `app.delete_account` and then every registered eraser in the same transaction. Data with a
foreign key to `better_auth."user"` disappears through the cascade; an eraser is only for data without one: `defineEraser({
name, run })` in `privacy.erasers`. `run` calls a `security definer` function (owner `app_definer`) that itself requires
`app.is_mfa_admin()` and refuses while the account still exists. If an eraser throws, everything rolls back.

## Background job

A periodic job runs in the core runner without changing `src/core`. Define a `JobDefinition`
(`src/core/api/jobs/runner.ts`) with a `name`, a `key` from 100 up (1 to 99 is core) and optionally `intervalSeconds`; add
it to `appJobs` in `src/api/jobs/index.ts`. `run({ withJob, signal, log })` gets a `tx` as `app_jobs` per batch. That role
has no table rights, only `execute` on functions of class `job`: read and write through a `security definer` function in a
new migration, `grant execute … to app_jobs`, and a row with class `job` in `db/tests/app/functions.psql`. One batch per
`withJob` call, idempotent; stop starting batches once `signal.aborted` is set (`drainBatches` does that); log only through
`log`. Mail from an app job does not exist yet: ask the owner. Tests: a unit test of `run` with a fake `withJob` and an
integration test as `app_jobs` (example: `src/api/jobs/files.ts` with `test/jobs/files-delete-blobs.int.test.ts`).

## Adding or removing a role

`user` and `admin` are fixed; `beheer: true` requires an MFA session for every permission of the role. The registry lives
in code and in the table `app.roles`, and both must match. Adding, in one PR:

1. Migration: `select app.register_role('planner', false);`, then `pnpm db:generate`. The name matches
   `^[a-z][a-z0-9_]*$`, at most 32 characters.
2. `defineRoles({ planner: { beheer: false } })` in `src/shared/roles.ts`, same flag as the migration.
3. The role on every own permission it gets in `ownPermissions` (`src/shared/permissions.ts`); a kit permission goes
   through `kitGrants` in the same file, for example `{ auditor: ['design-system:read'] }` (also `me:read` for a web role).
   One that only `beheer` roles have goes only to a role with `beheer`. Never switch `beheer` on just for that: it opens
   every admin check in the database.
4. A line in `src/api/dev/seed-accounts.ts` and in `roleLabels` (`src/web/copy/ui.ts`).
5. Tests: a test per disallowed role for every permission (`src/shared/permissions.test.ts`: own rows in `own`, a kit
   permission the role has, `app.use` included, in `ownRoles`, and a beheer role in `mfaRoles`); in
   `test/security/app/oracle.ts` the role in `APP_ORACLE` (own permissions) and in `APP_ROLE_GRANTS` (kit permissions,
   `app.use` included), and a beheer role in `APP_MFA_ROLES`; `pnpm test:db`.

Removing goes the other way round: first give the holders another role (`app.assign_role`), then remove the role from the
permissions, seed account, `roleLabels` and `src/shared/roles.ts`, and add a migration with
`select app.unregister_role('planner');`. If code and database drift apart, access is denied rather than granted.

## The main menu: on top or on the side

Both menus show the same list, `navItems` in `src/web/lib/nav.ts`. A new app starts on top, for at most five parts. More, or parts in groups:
on the side (a column that collapses). Switch by setting `menuPlace` in that file to `'top'` or `'side'`, and write the
choice as a line in the style book (`docs/design/style-book.md`). An item can have a `group` (side menu only) and a
`counter` (`{ value, label }`, the label is part of the name of the link). A test of a screen finds the menu with
`mainMenu(page)` from `e2e/support/language.ts`.

On a phone both show a bar at the bottom: the first three items and "More" (all of four), so put the most used first.
Something of your own fixed at the bottom adds `var(--bottom-menu-room)`. In a unit test without CSS both menus are found,
so ask for one by its name; with "More" open `mainMenu(page)` finds two, so look inside the dialog.

## A second shell

A part of the app with its own layout gets its own layout route and shell. Choose `SidebarShell` or `TopbarShell`
(`src/core/web/ui/`); a shell of your own on `ShellFrame` needs the owner's approval and a contract test
(`shellContract(MyShell, { props })` from `#core/web/ui/testing.tsx`). The layout route is `src/web/routes/_<name>.tsx`
with `beforeLoad: guard(…)` and the layout component (shape: `src/web/routes/_app.tsx`); screens are child routes in
`src/web/routes/_<name>/`. Give the shell its own navigation list in `src/web/lib/nav.ts`, filtered with `visibleNavItems`,
each screen of it with its entry in `e2e/screens.ts`, and an e2e spec of the layout with `checkScreen` (shape for the
rest: `e2e/shell.spec.ts`).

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
refused (`*.blob.core.windows.net`). Give the owner the page of the run instead
(`https://github.com/<owner>/<repo>/actions/runs/<run-id>`, the artifact is at its foot) and say so; work around nothing.

A checked screen shows only made-up data, and never a state that shows a code, key or link: in a public repository others
can read the pictures and the messages of the check.

## Merge conflicts

For the skill `merge-conflicts`. `git fetch origin main`, `git merge --no-commit origin/main`, solve, `git add <file>…`, then
`git commit -F <file>`, each alone. Lockfile: `pnpm install`. Schema files: `pnpm db:generate`.
Without docker: none of them in conflict, then `pnpm schema:from-ci` after the push and a red `check:snapshot`; one in
conflict, then stop and report it.
`src/web/routeTree.gen.ts`: `pnpm exec vite build` (`pnpm build` stops on the markers). The guard asks a yes for the
merge, `pnpm install`, `pnpm db:generate` and the commit when a file that the git hooks start differs from `main`: in an unattended run, stop and report it. Any other path the guard refuses is for the owner.
