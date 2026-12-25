---
status: approved
namespace: kit-app-parts
---

# Kit part and app part in shared files

Elaboration of ticket 51; design in `docs/plans/backlog/app-updates.md` §3, §4 and §6. [ADR 0124](../adr/0124-account-module-in-core.md) and the spec
[account-module](account-module.md) ("Kit part of the registers", "Public surface") decided the signatures; this spec follows them. Risk work (permissions, RLS
lists, security suite): a separate tester, and the owner lands every PR.

## Goal

An app adds its own rows, texts and components without editing a kit file, and a kit update never needs a place in an app file.

Behaviour, texts and permissions stay the same. The rows of the account code do not move: they stay in the file where they are now until tickets 53 and 54.

### Part PRs

Cut approved by the owner on 24 December 2026. Each PR is ultra, starts from the `main` of that moment and is green on its own.

| PR | Content | ACs |
|---|---|---|
| **1 — registers** | permissions, roles, error codes, limits, ids, audit, contracts, the route, job and service lists, menu, texts; this spec. Frees ticket 53 | AC-1 to AC-21, AC-45 |
| **2 — pgTAP lists** | `db/tests/app/`, `scripts/kit/check-policies.mjs` | AC-22 to AC-30, AC-46, AC-47, AC-49 to AC-62 |
| **3 — security suite** | oracle, MFA roles, routes and resources in two parts. After PR 1 | AC-31 to AC-35, AC-48 |
| **4 — web and end proof** | `/design-system`, `src/web/ui/index.ts`, `check:catalogus`, kit tests that lean on home page or theme, `eslint-suppressions.json` in the starter, the proof in an assembled app. After PR 1 to 3 | AC-36 to AC-44 |

The generator, the golden path (both versions) and the skills that write to a register change in the PR that splits that register.

## Roles and who sees what

No permission changes for `user` and `admin`. What an app may do with a kit permission from PR 1 on:

| Role | Kit permission |
|---|---|
| `user`, `admin` | nothing: a grant that names them stops at startup |
| own role with `beheer` | any, per role; it needs an MFA session, as now |
| own role without `beheer` | only one that a role without `beheer` has in the kit table; any other stops at startup |

Today the kit table holds only `design-system:read` (`admin`), so an own role without `beheer` can get no kit permission until ticket 53 brings `me:read`.

## Data changes (with grants)

n/a — no migration, grant or policy. The generated schema stays byte for byte the same.

## Routes and error codes

n/a — no route, contract or error code is added or changed.

### PR 1: what each register gets

| Register | Kit part | App part | What moves now | Duplicate or wrong key |
|---|---|---|---|---|
| permissions | `src/core/shared/permissions.ts` (new) | `src/shared/permissions.ts` | `design-system:read` | `definePermissions` throws at load |
| roles | `src/core/shared/roles.ts` | `src/shared/roles.ts` | nothing | `defineRoles` throws, as now |
| error codes | `src/core/shared/errors.ts` | `src/shared/errors.ts` | nothing | `defineErrorCodes` throws, as now |
| limits | `src/core/shared/limits.ts` | `src/shared/limits.ts` | nothing; new check | `src/shared/limits.test.ts` fails |
| ids | `src/core/shared/ids.ts` | `src/shared/ids.ts` | nothing | an own `UserId` is the same brand, so harmless |
| id columns | `scripts/db/kit-ids.json` (new) | `db/ids.json` | the six `app.*` rows; `public.files.id` stays, its brand is app code | `pnpm db:generate` throws |
| audit actions | the database, prefix `core.` | `src/shared/audit.ts` | nothing | `defineAuditActions` throws, as now |
| contracts, routes | none until 53 | `src/shared/contracts/index.ts`, `src/api/app.ts` | nothing | `createApp` refuses a double route, as now |
| jobs | the core jobs, numbers 1 to 99 | `src/api/jobs/index.ts`, from 100 | nothing | the runner refuses a double number, as now |
| services | none until 53 | `src/api/services.ts` | nothing | comes with the first kit service, see "Also affects" |
| menu | none: the kit has no menu item | `src/web/lib/nav.ts` | nothing | n/a |
| error texts | `src/core/web/copy/errors.ts` | `src/web/copy/errors.ts` | nothing; reads through `overrideTexts` | override allowed |
| screen texts | `src/core/web/copy/design-system.ts` (new) | `src/web/copy/ui.ts` | the groups `designSystem` and `schillen` | override allowed; an unknown key throws |
| role names | none | `roleLabels` in `src/web/copy/ui.ts` | nothing | a missing role is a type error, as now |

The rows of the files feature stay in the app parts: that feature is seed.

### PR 1: public surface

Function bodies are left out. `definePermissions` and `overrideTexts` are those of `account-module`. `PermissionCheck` comes with ticket 53: nothing here uses it.

```ts
// src/core/shared/permissions.ts: kit rows name only base roles.
export const kitPermissions = {
  'design-system:read': { roles: ['admin'] },
} as const satisfies Readonly<Record<string, { readonly roles: readonly BaseRole[] }>>;

// src/core/shared/can.ts
export type KitPermission = 'app.use' | keyof typeof kitPermissions;
export function definePermissions<Name extends string, const T extends Table>(
  roles: Roles<Name>,
  own: T,
  grants?: Readonly<Partial<Record<Exclude<Name, BaseRole>, readonly KitPermission[]>>>,
): Permissions<KitPermission | (keyof T & string)>;

// src/core/shared/limits.ts: the names that are wrong, empty = fine. Both arguments are the module (`import * as …`).
export function invalidAppLimits(
  kit: Readonly<Record<string, unknown>>,
  own: Readonly<Record<string, unknown>> & { readonly APP_LIMITS: Readonly<Record<string, number>> },
): string[];

// src/core/web/copy/override.ts
export type TextsOf<T>; // the shape of T; a text is `string`, a function keeps its parameters and returns `string`
export type TextOverrides<T>; // the same shape, every key optional at every depth
export function overrideTexts<const T extends object>(kit: T, own: TextOverrides<T>): TextsOf<T>;

// src/core/shared/permissions.test-helper.ts: the expectation, by hand, never derived from kitPermissions
export const kitExpected: Readonly<Record<KitPermission, readonly string[]>>;
export function joinExpected(
  kit: Readonly<Record<string, readonly string[]>>,
  own: Readonly<Record<string, readonly string[]>>,
  ownRoles: Readonly<Record<string, readonly string[]>>, // kit permission → own roles that have it, `app.use` included
): Record<string, readonly string[]>; // throws when `own` names a kit permission or `ownRoles` a permission outside the kit

// scripts/db/schema-source.mjs
export function joinIds(kit, app); // both the content of `brands`, and so is the result; throws with the column name when both name it, also when one value is null
```

The app side of the permissions has this fixed form, because the generator inserts by text and `code-map` reads the keys:

```ts
const ownPermissions = {
  'me:read': { roles: ['user', 'admin'] },
  // …
} as const;
// Kit permissions for own roles, for example { auditor: ['design-system:read'] } for a role with `beheer`.
const kitGrants = {} as const;
export const permissions = definePermissions(roles, ownPermissions, kitGrants);
```

- **Order of the checks** in `definePermissions`: an own key that the kit has, a role outside the registry (table, then grants), a grant for `user` or `admin`,
  an unknown permission in a grant, the `beheer` limit. The existing message for a duplicate (`bestaat al in core`) stays; new messages are English and
  name role and permission. A grant of `app.use` is accepted and changes nothing: every role has it.
- **`overrideTexts`** merges at every depth. It throws with the path of the key (`designSystem.titel`) for an unknown key, and when the kind differs (text,
  function, group). It does not change its arguments.
- **`invalidAppLimits`** names an entry of `APP_LIMITS` that is no integer from 1 to `MAX_PAGE_SIZE` or that has the name of a kit limit, and any export of the app
  module with the name of a kit limit and another value. A re-export, such as `MAX_PAGE_SIZE` today, passes.
- **`src/web/copy/ui.ts`** starts `copy` with `...overrideTexts(designSystemTexts, {})`, **`src/web/copy/errors.ts`** starts `errorTexts` with `...overrideTexts(coreErrorTexts, {})`. Kit
  screens keep reading `copy` and the error text context, so they show the texts in force.
- **`src/shared/permissions.test.ts`** stays in the app and holds three hand-written constants: `own`, `ownRoles` and `mfaRoles` (`['admin']`, instead of the fixed comparison with `admin`).
  The expected table is `joinExpected(kitExpected, own, ownRoles)`, so a new kit permission does not turn the test of an app red.
- **Generator.** It writes to `ownPermissions` and to `own` in the test, only between the braces of that constant, so filled grants or an empty constant do not get in the way. It accepts a list that
  starts with a spread and an empty `APP_LIMITS`. It refuses a name whose permissions or text group the kit has.
- **`code-map`** reads the keys of the constants `kitPermissions` and `ownPermissions`, as it does for `coreErrorCodes`, next to a table written inline in `definePermissions(roles, { … })`. Grants never count as permission names.

### PR 2: mechanism

- **First step:** show through `pg_prove`, in the CI job of `test:db`, that `\ir app/functions.psql` from `db/tests/functies.sql` reads the file. If not: stop and report.
- **Extension.** Included rows are `.psql` files, which `pg_prove --ext .sql` (`compose.yaml`) does not run. A `.sql` file in `db/tests/app/` is a real test of the app: `pg_prove` runs it already
  through `--recurse`, and `check-policies.mjs` now reads it too, also in subdirectories, for policy names, form and plan.
- **Kit tables** are in `db/tests/kit/tables.psql` (new) (kit): it makes the temp table `kit_tables (table_name text primary key)` and fills it with one `insert … values`. The kit files that need it include it; `check-policies.mjs` reads the names from the text. Because `security.sql` runs this file, a `.psql` file in `db/tests/kit/` holds only `create temp table` statements with plain columns and inserts of literal values, and the file is on the floor.
  Kit functions are the kit rows of `functies.sql`. The files feature counts: its tables and functions are kit.
- **Row files**, seed, in `db/tests/app/` (new), empty except for a comment. Each accepts only its own lists, with the columns of the kit list:

| Row file | Read by | Lists |
|---|---|---|
| `functions.psql` | `functies.sql` | `app_catalogus (functie, klasse, reden)` |
| `security.psql` | `security.sql` | `app_owner_uitzonderingen (tabel, reden)`, `app_predicaat_uitzonderingen (tabel, policy, reden)`, `app_grant_allowlist (tabel, rol, recht, reden)` |
| `writability.psql` | `schrijfbaarheid.sql` | `app_i_registratie (tabel, rol, kolom, invoer, reden)`, `app_d_probe (tabel, filterkolommen)`, `app_d_probe_rij (tabel, rij, waarden, verwacht, reden)` |
| `writability-rows.psql` | `schrijfbaarheid.sql` | none: sample rows in own tables |
| `purge.psql` | `purge_expired.sql` | `app_purge (tabel)`, as text |

**Checks in the kit file** (the real refusal; it sees the stored value, never the text of the file)

- **Own temp tables.** The kit file creates the `app_` tables before the `\ir` line, checks the rows and only then adds them to its own list. A row is therefore always known as an app row.
- **Not null.** Every column of an `app_` table is `not null`, except `reden` in `app_catalogus`. A `null` in a list that is read with `not in` would switch the check off for kit tables too.
- **Refused rows.** A row for a kit table or kit function is a failing assert with that name and is not added. In `writability.psql` and `purge.psql` that also holds for a table name that differs from `format('%I.%I', schema, name)` of an existing table in `public` or `app`. A row in `app_d_probe_rij` for an own table without a row in `app_d_probe` is a failing assert too, because nothing would use it.
- **Dynamic SQL** uses the `regclass` of a checked row, never its text; `snap_alle()` puts the text in the statement today.

| Kit file | App rows | Exact comparison today | Becomes |
|---|---|---|---|
| `functies.sql` | function, class, reason | the job functions | exact over the kit rows; every other function is registered, which the catalogue check already demands |
| `security.sql` | the three exception lists | none | the three `app_` tables are made at the top, before the one include; each is checked and added where its kit list is made |
| `schrijfbaarheid.sql` | insert registrations, delete probes, sample rows | the delete candidates, the loop with the real deletes, the tables that ran | in all three the kit list plus `app_d_probe`; both sides sort on the same full text |
| `purge_expired.sql` | table with a purge period | the retention targets (two asserts) | the kit list plus `app_purge`, sorted as text; not cast to `regclass`, which prints `public.files` as `files` here |

**Checks on the text** (`check-policies.mjs`, earlier and with the path)

- New export `pgTapRowFileViolations(root): { key, message }[]`, strict in `scripts/kit/ratchet.mjs` as `pgtap-rows`. It uses the scanner of that file (`STAPPEN`), not `statements()`.
- An app has no ratchet, so a kit test that ships, `test/rails/pgtap-repo.test.ts` (new), runs the checks on form, plan and row files on the repo itself, inside `test:unit`.
- **Row files hold rows only:** one kind of statement, `insert into app_<list> [(columns)] values …;`. Everything else is refused, also a backslash outside a quote or comment in the middle of a line. A call or `\gexec` would run inside the kit's
  transaction and could change the kit's lists, helpers or `search_path`.
- **Value grammar.** A value is a plain `'…'`, a number with an optional sign, `null`, `true`, `false`, a `::` cast of a literal, or an `array[…]` of these. Cast types: `text`, `integer`, `bigint`, `numeric`, `boolean`, `uuid`, `date`, `timestamptz`, `interval`, `jsonb`
  and arrays of these. A moment relative to now is `'now'::timestamptz` or `'yesterday'::timestamptz`.
- **Table names** in `writability.psql` are a plain `'…'` without a cast. They are compared with the kit tables in lower case.
- **Sample rows** have the same form, into `public.<table>` or `app.<table>`, without quotes and not a kit table, also compared in lower case. Any other schema is refused, so also `pg_temp` (the kit's own lists) and `better_auth`.

**Order in `schrijfbaarheid.sql`**

1. After section 0: make the `app_` tables and read `writability.psql`.
2. After the helpers, before section 3: make the account `sbf-files` (it moves up from section 9), check the app rows, add them to the kit lists and run `i_voer_uit()` for the registrations. The first insert gate demands zero violations, so later is too late. Then `set constraints all immediate`, because `alter table` in step 3 refuses pending trigger events, and `set constraints all deferred`, so sample rows that refer to each other can still be inserted.
3. In section 9, before the sample rows of the kit: record every table of `public` and `app` with FORCE that is not a kit table, turn FORCE off for those, read `writability-rows.psql`, run `set constraints all immediate`, and turn FORCE on for exactly the recorded tables. So a
   parent table without a probe of its own can get its row too. A row with an `owner_id` uses `sbf-files`.
4. In both snapshots: FORCE off for the tables in `app_d_probe`; the rollback to the savepoint restores it.
5. The cleanup in section 10 removes from `i_registratie` and `i_uitvoering` only the rows with `sbf_fx.%`, as it does for the other lists.

**Limits and unchanged checks**

- **Insert registrations** exist only for `app_definer`, or for `app_authenticated` on a table without an actor rule (policy or default with `app.current_user_id()`): the probe sets no actor. Every role with an insert privilege on the table needs its own registration. Any other registration stays red as an invalid one. The probe runs before the sample rows, so the only parent row
  it can name is `sbf-files`. An own table outside these limits needs a default or a column grant instead of a trigger.
- **Mistakes, not intent.** A trigger on an own table still runs in the kit's transaction, so the owner's review of the row files stays the real boundary.
- **Grants on kit functions** stay exact: a kit function that is no job function in the kit rows and that `app_jobs` may run is an error, with or without an app row.
- **Plan check.** A file with `\ir` counts as uncertain in `check-policies.mjs` today, so a wrong plan becomes a notice. An `\ir` line to a `.psql` file in `db/tests/app/` or `db/tests/kit/` no longer has that effect, because such a file holds no assert.
  `schrijfbaarheid.sql` keeps its notice: it has other statements that cannot be counted.

### PR 3: mechanism

- App part in `test/security/app/` (new, seed): `oracle.ts` with `APP_ORACLE` (own permissions), `APP_ROLE_GRANTS` (kit permission → own roles, `app.use` included) and `APP_MFA_ROLES`; `resources.ts` with
  the own routes, resources and route samples. All by hand, never derived from `check()`, `permissions` or `isBeheer`.
- `fixtures.ts` and `resources.ts` keep their exports, now the join of both parts. The join throws on a duplicate key and when `APP_MFA_ROLES` names a base role.
- The kit oracle stays written out in `fixtures.ts` and does not import `kitExpected`: the two expectations stay independent.
- The rows of the files feature move to the app part; those of the account code and the probe resource stay.

### PR 4: mechanism

- **Barrel.** `src/web/ui/kit.ts` (new) (kit) holds every export of today. `src/web/ui/index.ts` becomes `export * from './kit.ts'` plus own components. Kit screens import `kit.ts`, so an own component cannot
  change them. `check:catalogus` refuses an own export with the name of a kit export, which `export *` would hide silently.
- **Examples.** `src/web/features/app-examples/examples.tsx` (new) (seed) exports `appExamples`, a list of `{ names, id, text, content }`; it starts empty. `/design-system` shows them in a last tab, only when the list
  is not empty, and `check:catalogus` counts them as reachable.
- **Fixed import list.** `APP_FILES_THE_KIT_IMPORTS` in `test/scripts/starter-classes.test.ts` may only shrink, but a kit file has to read an app part. So PR 3 adds a second exact list next to it with its two
  files, and a comment that says why each entry is allowed: a kit file reads it as the app's own part. This PR adds `examples.tsx` there, and the first list loses `src/web/ui/index.ts`.
- **Kit tests on theme and home page.** A test of core values reads core without `src/web/styles/theme.css`; a test that guards the theme in force (contrast, app-thema/AC-5) keeps reading it and names no theme of the template. The
  kit specs in `e2e/` each write out the login now; they share one new helper in `e2e/support/` that waits for the end of the login, not for a dashboard heading, then opens `/design-system`.

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/shared/errors.ts` — a kit part plus own entries, with a refusal of duplicates at load.
- `src/core/shared/limits.ts` — `invalidRateLimits`: a pure function that names what is wrong.
- `src/core/web/ui/error-texts.tsx` — texts in force that come from the app.
- `src/core/api/route/fixture.test-helper.ts` — a helper for tests inside core.
- `test/scripts/starter-classes.test.ts` — the class of a path in the assembled starter.

## Reuse and UX

- Existing components: `Tabs`, `Section` and the catalogue components of `/design-system`; no new component.
- States per screen: unchanged. The tab for own examples exists only with at least one example.
- All visible text verbatim: every text of today moves word for word. New in PR 4, the label of that tab: `Eigen onderdelen`.
- Focus order and keyboard: unchanged; the new tab is the last one in the existing `Tabs`.

## Acceptance criteria

PR 1:

- **kit-app-parts/AC-1** — With an empty own table, `names` is exactly `app.use` and the kit table (`design-system:read`, and since account-module `me:read` and `accounts:*`); `design-system:read` is `FORBIDDEN` for `user`, `MFA_REQUIRED` for `admin` with a password session and allowed with MFA. Test: `src/core/shared/can.test.ts`
- **kit-app-parts/AC-2** — An own permission named `design-system:read` throws with that name. Test: `src/core/shared/can.test.ts`
- **kit-app-parts/AC-3** — A grant gives an own role with `beheer` exactly the named kit permission, with MFA; other own roles stay `FORBIDDEN` and the outcomes for `user` and `admin` do not change. Test: `src/core/shared/can.test.ts`
- **kit-app-parts/AC-4** — A grant for `user`, one for `admin` and one for a role outside the registry each throw with the role name. Test: `src/core/shared/can.test.ts`
- **kit-app-parts/AC-5** — A grant of a permission that the kit does not have, also one from the own table, throws with the permission name. Test: `src/core/shared/can.test.ts`
- **kit-app-parts/AC-6** — A grant of `design-system:read` to a role without `beheer` throws with role and permission; a grant of `app.use` to that role is accepted and changes no outcome. Test: `src/core/shared/can.test.ts`
- **kit-app-parts/AC-7** — `kitPermissions` with `app.use` has exactly the keys and roles of `kitExpected`. Test: `src/core/shared/permissions.test.ts`
- **kit-app-parts/AC-8** — `joinExpected` adds own roles to a kit row, and throws for an own row with the name of a kit permission and for own roles on a permission outside the kit. Test: `src/core/shared/permissions.test.ts`
- **kit-app-parts/AC-9** — The permission table of this repository equals the joined hand-written table, for every role and session strength. Test: `src/shared/permissions.test.ts`
- **kit-app-parts/AC-10** — `overrideTexts(kit, {})` equals the kit texts; with one nested override only that text differs and the kit object is unchanged. Test: `src/core/web/copy/override.test.ts`
- **kit-app-parts/AC-11** — An unknown key, at the top or nested, throws with its path. Test: `src/core/web/copy/override.test.ts`
- **kit-app-parts/AC-12** — A text where the kit has a function or a group, and the reverse, throws with its path. Test: `src/core/web/copy/override.test.ts`
- **kit-app-parts/AC-13** — With an overridden `designSystem.title` and `schillen.schilLabel` the page `/design-system` shows both, and the kit text for `schillen.itemsLabel`. Test: `src/web/features/design-system/own-texts.test.tsx`
- **kit-app-parts/AC-14** — With an overridden `NOT_FOUND`, `useErrorText` gives the own text for that code and the kit text for `FORBIDDEN`. Test: `src/core/web/ui/error-texts.test.tsx`
- **kit-app-parts/AC-15** — The kit texts of `designSystem` and `schillen` equal a written-out list with the texts of today. Test: `src/core/web/copy/design-system.test.ts`
- **kit-app-parts/AC-16** — `invalidAppLimits` names an entry of 101, 0 or 1.5, an entry `DEFAULT_PAGE_SIZE` and an own export `MAX_PAGE_SIZE` of 500; it passes an empty `APP_LIMITS` and a re-export. Test: `src/core/shared/limits.test.ts`
- **kit-app-parts/AC-17** — The limits of the app itself give an empty list. Test: `src/shared/limits.test.ts`
- **kit-app-parts/AC-18** — A column in both id files makes `joinIds` throw with its name, also when one value is `null`; the kit file names exactly the six `app.*` columns. Test: `test/scripts/schema-source.test.ts`
- **kit-app-parts/AC-19** — In an assembled starter, `pnpm new:resource` with its printed changes to existing tests applied changes no file of class kit or merged. The two security files it prints for the tester are the only exception, until AC-35. A guard: it can be green before the build. Test: `test/scripts/starter-generator.test.ts`
- **kit-app-parts/AC-20** — The generator adds its rows to `ownPermissions` and `own` when `kitGrants` and `ownRoles` are filled over several lines, adds to a list that starts with a spread and to an empty `APP_LIMITS`, and does the same with an empty `ownPermissions` and `own` on one line: the rows land in that constant, never in the grants. Test: `test/rails/new-resource-parts.test.ts`
- **kit-app-parts/AC-21** — `code-map` finds `design-system:read` in the kit file and `files:read` in the app file, and still reads the keys of a table written inline in the call. Test: `test/scripts/code-map.test.ts`
- **kit-app-parts/AC-45** — The generator refuses `schillen` with a message that names the kit text group, and `design-system` with one that names the kit permission; nothing is written. Test: `test/rails/new-resource-parts.test.ts`

PR 2. The integration test `app-lists` runs a kit file on the migrated database:

- It replaces each `\ir` line by the content of that file in the repo; for the app file it adds the rows of the case after it, so an app with own rows stays green. A kit file without the expected `\ir` line fails the test.
- Setup SQL (own function, table, grant) goes directly after `begin;`, so the `rollback` of the kit file removes it.
- Green: no SQL error, no result that starts with `not ok`, and `finish()` reports nothing. One client on `MIGRATOR_DATABASE_URL`, with a `rollback` after an error.

Criteria:

- **kit-app-parts/AC-22** — With an own job function that `app_jobs` may run and its row, `functies.sql` has no failing assert; without the row it fails with the name of the function. Test: `test/datapad/app-lists.int.test.ts`
- **kit-app-parts/AC-23** — With an own table with a purge period and its row, `purge_expired.sql` has no failing assert; without the row, or with a row for a table without a period, it fails with the table name. The setup first deletes the expired rows of `app.rate_limits`, `app.audit_log` and `app.mail_outbox` in the same transaction, because other integration tests leave some. Test: `test/datapad/app-lists.int.test.ts`
- **kit-app-parts/AC-24** — An app row for a kit function, with the same or another class, makes an assert of `functies.sql` fail with its name, not the file abort on the primary key. Test: `test/datapad/app-lists.int.test.ts`
- **kit-app-parts/AC-25** — An app row for a kit table in each of the three lists of `security.sql`, also for `public.files`, which is on none of them today, makes it fail with the table name. Test: `test/datapad/app-lists.int.test.ts`
- **kit-app-parts/AC-50** — A row with `null` as table, policy, role or privilege in a list of `security.psql` makes `security.sql` fail, also when nothing else is wrong. Test: `test/datapad/app-lists.int.test.ts`
- **kit-app-parts/AC-26** — An app row for an own table in each of those three lists lets exactly that exception through. Test: `test/datapad/app-lists.int.test.ts`
- **kit-app-parts/AC-55** — A purge row for a kit table makes `purge_expired.sql` fail with its name, also for `public.user_roles` when an own migration gave it a period. Test: `test/datapad/app-lists.int.test.ts`
- **kit-app-parts/AC-47** — An own migration that lets `app_jobs` run the kit function `app.audit(text, text, text, jsonb)` makes `functies.sql` fail with its name, without an app row and with one; the first half is a guard that can be green before the build. Test: `test/datapad/app-lists.int.test.ts`
- **kit-app-parts/AC-27** — The kit table list equals the tables and views of `public` and `app` in `db/schema.snapshot.sql`, with the unlogged table `app.rate_limits` and `public.schema_migrations`, and also equals the names in `scripts/db/kit-tables.mjs` plus `public.schema_migrations`; this test stays in the template. Test: `test/scripts/kit-table-rows.test.ts`
- **kit-app-parts/AC-28** — A policy that only a `.sql` file in `db/tests/app/` or a directory below it names counts as tested; a `.sql` file there without the pgTAP form or with a wrong plan is a violation with its path. Test: `test/rails/check-policies-app.test.ts`
- **kit-app-parts/AC-29** — A `.psql` row file with a `delete`, `create`, `select`, an insert into a list without the prefix `app_`, `returning`, `on conflict`, `overriding system value`, or a backslash command at the start or in the middle of a line is a violation with its path; a file with only a comment passes, and so does a backslash or `select` inside a quoted text. Test: `test/rails/check-policies-app.test.ts`
- **kit-app-parts/AC-51** — Each value outside the value grammar is a violation with its path: a function call, a subquery, `E'…'`, `U&'…'`, a dollar quote, two adjacent literals, `cast(…)`, `date '…'`, `:x`, and a cast to an own domain or `varchar(12)`; a literal, a signed number, `null`, a boolean, a cast to a type on the list and an array pass. Test: `test/rails/check-policies-app.test.ts`
- **kit-app-parts/AC-52** — An insert into a list of another row file, such as `app_catalogus` in `security.psql`, is a violation with path and list. Test: `test/rails/check-policies-app.test.ts`
- **kit-app-parts/AC-53** — A `.psql` file in `db/tests/app/` or below it that is not one of the five is a violation with its path. Test: `test/rails/check-policies-app.test.ts`
- **kit-app-parts/AC-30** — In `writability-rows.psql` a sample row for a kit table is a violation, also written as `PUBLIC.Files`, and so is one for `pg_temp.d_probe_rij`, for a table in `better_auth` and for a table without a schema or in quotes; one for `public.<own table>` passes. Test: `test/rails/check-policies-app.test.ts`
- **kit-app-parts/AC-46** — A kit table in each of the three app lists of `writability.psql` (insert registration, delete probe, probe row) is a violation with the table name, also with the columns in another order or the name in capitals; a table name with a cast is one too; an own table passes. Test: `test/rails/check-policies-app.test.ts`
- **kit-app-parts/AC-54** — Without `db/tests/kit/tables.psql`, or when no table name can be read from it, a repo with `writability.psql` or `writability-rows.psql` gets a violation that names the kit file. Test: `test/rails/check-policies-app.test.ts`
- **kit-app-parts/AC-56** — `pgtap-rows` is a strict check of `pnpm ratchet` and gives the violations of `pgTapRowFileViolations`. Test: `test/rails/check-policies-app.test.ts`
- **kit-app-parts/AC-57** — In the repo itself, so also in an app, the checks on form, plan and row files give an empty list, and they read `db/tests/app/`; the test is in the assembled starter with class kit. A guard once the row files exist. Test: `test/rails/pgtap-repo.test.ts`
- **kit-app-parts/AC-58** — A PR that renames a `.sql` file under `db/tests/` to a name that does not end in `.sql`, such as `.psql`, is refused as a deleted test, because `pg_prove` no longer runs it, and so is one that renames any other test, such as `x.test.ts`, to a `.psql` name there; a rename to another `.sql` name under `db/tests/`, or from one `.psql` name there to another, is not. Test: `test/scripts/pr-merge-vloer.test.ts`
- **kit-app-parts/AC-59** — A PR that changes `db/tests/kit/tables.psql` is refused as a floor file. Test: `test/scripts/pr-merge-vloer.test.ts`
- **kit-app-parts/AC-60** — A `.psql` file in `db/tests/kit/` with anything but a plain `create temp table` and inserts of literal values, such as a function, a `select`, a second insert that is no plain insert or a backslash command, is a violation with its path. Test: `test/rails/check-policies-app.test.ts`
- **kit-app-parts/AC-61** — An app row with an empty or blank reason for a client function that does not check the actor makes `functies.sql` fail with the function name. Test: `test/datapad/app-lists.int.test.ts`
- **kit-app-parts/AC-62** — The file `db/tests/app/security.psql` has class seed, `db/tests/kit/tables.psql` and `test/rails/pgtap-repo.test.ts` have class kit. Test: `test/scripts/starter-classes.test.ts`
- **kit-app-parts/AC-49** — A kit file with `\ir` lines to `.psql` files, a wrong plan and otherwise only statements that can be counted is a violation, not a notice. Test: `test/rails/check-policies-app.test.ts`

PR 3:

- **kit-app-parts/AC-31** — The joined oracle, MFA roles, route classes, resources and samples equal those of before the split, written out in the test. Test: `test/security/app-parts.test.ts` (new)
- **kit-app-parts/AC-32** — An own permission, route, resource or sample with a kit key, and a base role in `APP_MFA_ROLES`, each throw with the key. Test: `test/security/app-parts.test.ts` (new)
- **kit-app-parts/AC-33** — With an own role with `beheer` that has `design-system:read` in the app part, the expected outcome is `MFA_REQUIRED` without and allowed with MFA; an own role that is missing there is reported by name. Test: `test/security/app-parts.test.ts` (new)
- **kit-app-parts/AC-34** — No file in `test/security/app/` imports `permissions.ts` or `can.ts` or calls `check` or `isBeheer`. Test: `test/security/app-parts.test.ts` (new)
- **kit-app-parts/AC-48** — The kit imports exactly the first list of app files, unchanged, and a second list with the two files of `test/security/app/`; AC-44 takes its place in PR 4. Test: `test/scripts/starter-classes.test.ts`
- **kit-app-parts/AC-35** — The security changes that the generator prints are only in `test/security/app/`, and AC-19 holds without its exception. Test: `test/scripts/starter-generator.test.ts` (new)

PR 4:

- **kit-app-parts/AC-36** — An own component with its example gives no error in `check:catalogus`; without the example it gives one with its name. Test: `test/rails/catalogus-app-part.test.ts` (new)
- **kit-app-parts/AC-37** — A new core component that is in `kit.ts` and on `/design-system` gives no error while `index.ts` and `examples.tsx` are unchanged. Test: `test/rails/catalogus-app-part.test.ts` (new)
- **kit-app-parts/AC-38** — An own export in `index.ts` with the name of a kit export is an error with that name. Test: `test/rails/catalogus-app-part.test.ts` (new)
- **kit-app-parts/AC-39** — With an example the page has the last tab `Eigen onderdelen` with that example; with an empty list the tabs are those of today. Test: `src/web/features/design-system/app-examples.test.tsx` (new)
- **kit-app-parts/AC-40** — `eslint-suppressions.json` in the assembled starter has exactly the entries of the template whose file is in the starter. Test: `test/scripts/starter-assemble.test.ts`
- **kit-app-parts/AC-41** — The kit tests in `test/ui/` are green with a valid replacement of `theme.css` and `themes.ts` without the template's two themes. Test: `test/scripts/kit-tests-own-theme.test.ts` (new)
- **kit-app-parts/AC-42** — No kit file in `e2e/` expects the dashboard heading or a literal text that an app may override. Test: `test/scripts/kit-e2e-app-content.test.ts` (new)
- **kit-app-parts/AC-43** — On `/design-system` the skip link is the first Tab stop, the heading gets the focus after navigation, offline shows the notice and print hides the shell. Test: `e2e/kit-shell.spec.ts` (new)
- **kit-app-parts/AC-44** — The kit imports exactly the two lists of app files: the old list without `src/web/ui/index.ts`, and the three app parts. Test: `test/scripts/starter-classes.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The kit later adds a permission, code, limit or id column that an app already has | the app stops at startup or its test is red, with the name; the app renames its own | — |
| The kit renames or removes a text that an app overrides | type error, and `overrideTexts` throws with the path | — |
| An own role loses `beheer` while it has a grant for a `beheer` permission | `definePermissions` throws | — |
| An app needs more access to the login tables (`better_auth_allowlist` in `db/tests/invarianten.sql`) | no app part: a lesson to the kit | — |
| An app removes the files feature | its rows in the app parts go too; the tables stay, so the suite still wants the resource row for `public.files` | — |
| An empty app part | allowed everywhere: a file with a comment or an empty constant | — |

## Also affects

- **`.kit/starter.json`:** `scripts/db/kit-ids.json` in `files` (PR 1), and there too each new test in `test/rails/` that ships, file by file; `check-policies-app.test.ts` stays in the template, because AC-56 reads the ratchet. `db/tests/app/**` (PR 2) and `test/security/app/**` (PR 3) become seed with an `except` on the kit pattern; `src/web/ui/kit.ts` (new) becomes kit (PR 4). Everything else falls under an existing pattern.
- **Floor:** `.kit/floor.json` names `src/core/shared/can.test.ts`, `src/shared/permissions.test.ts`, `db/tests/security.sql`, `db/tests/invarianten.sql` and two files in `test/security/`: file and titles stay. PR 2 adds `db/tests/app/security.psql` and `db/tests/kit/tables.psql`, which `security.sql` runs, and PR 3 the two files of
  `test/security/app/` to `VLOER_EIGEN` in `scripts/kit/floor.mjs`, next to `test/security/resources.ts`. `scripts/kit/pr-merge.mjs` sees only `.sql` under `db/tests/` as a test file: add `.psql` (PR 2).
- **English conversion:** the part lists under `test/scripts/fixtures/english-conversion/` name most of these files (`comments/b`, `d`, `s`, `u`; `strings/d`, `p`, `q`, `s`, `w`). No listed file moves, so no `removed` row; run their part tests in every PR. The frozen generator
  input in `expand/deel-j/new-resource/` gets the new form of `permissions.ts` and its test (PR 1).
- **Generator:** `scripts/kit/new-resource.mjs` with `bestandsplan`, and `pnpm check:new-resource` (PR 1, PR 3).
- **Scripts that read a register:** `scripts/db-introspect.mjs`, `scripts/kit/code-map.mjs` and the message in `scripts/db/schema-source.mjs` (PR 1); `scripts/kit/catalogus-graph.ts` and `catalogus-source.ts` (PR 4). `scripts/kit/feiten-secties.mjs` imports the joined
  table: no change.
- **Docs and skills:** `docs/gouden-pad.md` and `starter/docs/gouden-pad.md` (role step 3 and 5: grants, `ownRoles`, `mfaRoles` in PR 1, the security part in PR 3; function and probe rows in PR 2; examples in PR 4), the skills `migration` (PR 2), `new-screen` and `new-component` (PR 4),
  `.claude/rules/` where they mirror the rulebook and, in PR 2, the sentence in `.claude/rules/database.md:48` that sends every new function to `db/tests/functies.sql`; a changelog fragment per PR.
- **Spec account-module:** its PR 2 finds the kit table, grants, `overrideTexts` and `invalidAppLimits` in place; account-module/AC-32 then only adds the two account limits. Its services are spread into the app's own, where an own key wins silently: ticket 53 or 54 must add a refusal there.
  Its PR 1 makes `scripts/db/kit-tables.mjs`; whichever lands second makes AC-27 compare both lists.
- **Ticket 56:** the landing floor of an app names `src/shared/permissions.ts`, `db/tests/app/security.psql` (new), `db/tests/app/functions.psql` (new) and `test/security/app/`.
- **Parallel work, no dependency:** ticket 57 edits rule and skill files in `starter/`, ticket 63 adds a release script next to `scripts/kit/starter-assemble.mjs` (PR 4 edits that file). Whoever lands second resolves it.
- **Checks touched:** `test:db`, `check:snapshot`, `check:catalogus`, `check:new-resource`, `check:floor`, `pnpm ratchet`, `test/ui/bundle-budget.test.ts`.

**Existing tests that change** (R-TEST-02). The PR names each one with this reason; any other changed assertion is a finding.

| Test | PR | What changes and why |
|---|---|---|
| `src/shared/permissions.test.ts` | 1 | the literal table becomes kit part, own part and own roles; every outcome stays |
| `src/core/shared/can-roles.test.ts` | 1 | the exact list of names gets `design-system:read` (`admin`) |
| `test/rails/new-resource-oracle.test.ts` | 1, 3 | its parser reads `ownPermissions` instead of the argument (PR 1) and the oracle from the app part (PR 3) |
| `test/scripts/fixtures/english-conversion/expand/deel-j/golden.json` | 1 | the frozen hash of a generated resource, because the generator writes into the new form of `src/shared/permissions.ts`; no other generated file differs |
| `src/web/features/design-system/toolbox.test.tsx` | 1 | reads the page title in force instead of a literal |
| `test/rails/new-resource-security.test.ts` | 3 | the printed changes name the files of the app part |
| `test/security/actorsoorten.test.ts`, `test/security/routes.int.test.ts` | 3 | the path in the two messages that say where to add a role |
| `db/tests/functies.sql`, `security.sql`, `schrijfbaarheid.sql`, `purge_expired.sql` | 2 | exact lists become the kit rows plus the registered app rows; new asserts on kit names and table names; the plan number; in `functies.sql` a blank reason no longer counts as a reason, also in a kit row |
| `test/scripts/pr-merge-vloer.test.ts`, `test/scripts/floor-files.test.ts` | 2, 3 | extra rows for the new floor files and the rename out of `.sql`; the second compares `VLOER_EIGEN` exactly |
| `test/scripts/starter-classes.test.ts` | 2 | rows for the new classes |
| `test/scripts/fixtures/english-conversion/strings/h.json` | 2 | one entry for the column name `tabel` that `check-policies.mjs` reads |
| `test/scripts/starter-classes.test.ts` | 3, 4 | the second list (PR 3), one more entry there and the first list shrinks (PR 4) |
| `test/ui/barrel.test.ts` | 4 | reads the names from `src/web/ui/kit.ts` (new) too, because the app barrel passes them on with `export *` |
| `test/ui/` and `e2e/`: the files that ticket 51 names, and each kit file there with the heading `Design system` as a literal | 4 | read core or the values in force; `e2e/shell.spec.ts` and `e2e/offline-en-print.spec.ts` stay as they are, seed |

### Text for the rulebook

Lands in `docs/framework.md` and, where mirrored, `.claude/rules/`, only with the PR named (R-DOC-10). The marker "(new)" is not part of the text.

- **PR 1, R-ARCH-02:** after `src/shared/{permissions,roles,errors,limits,ids,audit}.ts` add "; a duplicate key is an error except for a text"
- **PR 1, R-ARCH-03:** add "kit permissions for it through the grants of `definePermissions`, never for `user` or `admin`, and one that only `beheer` roles have only for a role with `beheer`"; "core names no role names" becomes "core names no role names but the two fixed ones" (0092, 0124)
- **PR 1, R-ARCH-10:** `permissions` joins the modules of `src/core/shared/`
- **PR 1, R-CODE-05:** after `db/ids.json` add "(kit columns: `scripts/db/kit-ids.json` (new))"
- **PR 1, R-WEB-05:** the base error texts and the texts of kit screens are in `src/core/web/copy`; an app overrides them through `overrideTexts` in `src/web/copy`
- **PR 2, R-DB-11:** after `db/tests/functies.sql` add ", own functions of an app in `db/tests/app/functions.psql` (new)"
- **PR 3, R-TEST-04:** "a new resource is in `test/security/resources.ts`" becomes "a new resource is in `test/security/app/resources.ts` (new)"
- **PR 4, R-UI-02:** add "kit components through `src/web/ui/kit.ts` (new), own ones in `src/web/ui/index.ts`"

## Out of scope

- The rows, texts and tests of the account code (tickets 53 and 54) and the kit part of contracts, routes and services that come with them.
- `.kit/owned.json`, `check:kit` and the landing floor (55, 56).
- Any change in behaviour, text or permission, also when a mistake turns up: a separate PR.

## Test plan

- Tester first in every PR: stubs with the signatures above, then tests, then the build.
- PR 1: AC-19 is a guard that is green from the start; the tester reports it as such. `check:snapshot` proves that the generated schema did not change; `APP_FILES_THE_KIT_IMPORTS` stays exactly as it is.
- PR 2: the CI job of `test:db` shows the `\ir` lines working through `pg_prove`. `schrijfbaarheid.sql` uses psql variables (`\gset`, `:'…'`), so the integration test cannot run it. A step in the PR proves it with a temporary commit, reverted afterwards;
  the output goes in the PR. Green and red are judged on the service `test-pgtap`, because the integration suite also wants a resource row for the new table.
  The temporary migration makes an own table with owner policies, a purge period, a definer delete policy and a required foreign key to an own parent table with FORCE, and an own table with a column that a trigger fills, for an insert registration of `app_definer` that names `sbf-files` as owner. That second table gives only `app_definer` an insert privilege.

  | Run | App rows | Outcome |
  |---|---|---|
  | 1 | all: function, purge, delete probe with a deleted and a protected row, insert registration | green |
  | 2 | none | red in `schrijfbaarheid.sql` (insert and delete gate) and `purge_expired.sql`, with the table names, and in `functies.sql`, with the trigger function |
  | 3 | as 1, plus `public.user_roles` in `app_i_registratie`, `app_d_probe` and `app_d_probe_rij`, and a row in `app_d_probe_rij` for an own table without a probe; the migration now also gives `public.user_roles` a definer delete policy and grant | red in `schrijfbaarheid.sql`, on the assert that names `public.user_roles` once per list and the table without a probe |

  Run 3 is done with `psql` on a local Postgres: the text check of AC-46 refuses such a row in `pnpm test:unit` and `pnpm ratchet`, so it cannot be pushed. The second table references an account without being an owner table, so in run 1 it also has a row in `security.psql`; every temporary table follows
  the table pattern and has a row in `app.retention`, otherwise `invarianten.sql` is red for another reason.
- **End proof, a step in PR 4** with the output in the PR. Assemble the starter, commit it, and add the way the golden path says: a resource with the generator, a job function, a table with a purge period, a role with
  `beheer` and a grant for `design-system:read`, an own title for `/design-system`, an own error text and an own component with its example. Then `pnpm test:unit`, `test:db`, `ui:check` and `check:catalogus` are green, and a hash of every file of class
  kit equals the one from the assembly.

## Open questions

- **OV-1** — The fixed texts of the base components (`uiTexts`: "Laden…", "Opnieuw proberen") are in core and no app can change them today. Overridable too? Recommendation: no, not in this ticket; they are not in the table of §4, and it needs a context in some twenty components. A wish comes in as a lesson.
- **OV-2** — `eslint-suppressions.json` is a kit file, but after AC-40 it still has entries for seed files (such as `src/web/copy/errors.test.ts` and `test/ui/public.test.ts`). An app that cleans up such a file may have to drop its entry in a kit file. Recommendation: in PR 4 solve the violations in
  the seed files outside the account code, so no entry is left for them; those of the account code go with 53 and 54.
- **OV-3 ✅ decided** — `better_auth_allowlist` gets no app part; an app that needs more access to the login tables sends a lesson: owner, 24 December 2026.
- **OV-4 ✅ decided** — four PRs in this order, all ultra and landed by the owner: owner, 24 December 2026.
