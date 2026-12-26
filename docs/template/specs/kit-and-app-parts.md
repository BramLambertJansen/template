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

Cut approved by the owner on 24 December 2026; the split of PR 4 into 4a and 4b is OV-5. Each PR is ultra, starts from the `main` of that moment and is green on its own.

| PR | Content | ACs |
|---|---|---|
| **1 — registers** | permissions, roles, error codes, limits, ids, audit, contracts, the route, job and service lists, menu, texts; this spec. Frees ticket 53 | AC-1 to AC-21, AC-45 |
| **2 — pgTAP lists** | `db/tests/app/`, `scripts/kit/check-policies.mjs` | AC-22 to AC-30, AC-46, AC-47, AC-49 to AC-62 |
| **3 — security suite** | oracle, MFA roles, routes and resources in two parts. After PR 1 | AC-31 to AC-35, AC-48, AC-63 to AC-80 |
| **4a — web** | `/design-system`, `src/web/ui/index.ts`, `check:catalogus`, `eslint-suppressions.json` in the starter. After PR 1 to 3 | AC-36 to AC-40, AC-44, AC-81 to AC-88 |
| **4b — kit tests and end proof** | kit tests that lean on home page, theme, app texts or taken names, the proof in an assembled app. After 4a | AC-41 to AC-43, AC-89 to AC-94 |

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
| contracts, routes | `src/core/shared/account/contracts.ts`, `createAccountApi` in `src/core/api/account/index.ts` | `src/shared/contracts/index.ts`, `src/api/app.ts` | nothing | `createApp` refuses a double route, as now |
| jobs | the core jobs, numbers 1 to 99 | `src/api/jobs/index.ts`, from 100 | nothing | the runner refuses a double number, as now |
| services | `src/core/api/account/services.ts`, since account-module PR 3 | `src/api/services.ts` | nothing | `composeServer` throws, from account-module PR 5 (AC-57 and AC-58 there) |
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

// src/core/web/copy/override.ts; since account-module PR 4 the code is in src/core/shared/override-texts.ts and this path passes it on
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

Starts after PR 1 and after PR #1753 (ticket 53). That PR moves `me:read` and `accounts:*` to the kit permission table and changes the first list of AC-48, but nothing in `test/security/`.

- App part in `test/security/app/` (seed), two files, all by hand, never derived from `check()`, `permissions` or `isBeheer`: `oracle.ts` with `APP_ORACLE` (own permissions), `APP_ROLE_GRANTS` (kit permission → own roles, `app.use` included)
  and `APP_MFA_ROLES`; `resources.ts` with `APP_ROUTES`, `APP_RESOURCES` and `APP_SAMPLES`.
- `fixtures.ts` and `resources.ts` keep their exports, now the join of both parts by `test/security/join.ts` (kit). A refusal is a throw while the module loads, so the whole suite is red with the name.
- **What moves.** The rows of the files feature go to the app part: `files:read` and `files:write`, the five `/files` routes, the resource `files` with `bestandAfronden` and its helpers, and the sample of `POST /files`. Everything else stays: the account rows,
  `design-system:read`, `app.use`, `security_probes` and all probe lists. `me:update` stays too: a row of the kit since account-module PR 5, and before that already in the kit oracle, so an own role that has it stands in `APP_ROLE_GRANTS`.
- The kit oracle stays written out in `fixtures.ts` and does not import `kitExpected`: the two expectations stay independent.
- **Imports.** The types stay in `fixtures.ts` and `resources.ts`; the app files and `join.ts` take them with `import type`, which is gone at run time. dependency-cruiser would count that as a cycle (`tsPreCompilationDeps`), but it reads only `src` (`scripts/kit/depcruise.mjs:8`,
  `starter/package.json:33`), so no check sees `test/`: AC-74 guards that nothing goes back at run time.
- **Generator probe.** `generatorProbeResources` puts the app rows before its own `security_probes_gen` today. It becomes the result of a second `joinSuite` call, with `security_probes_gen` and the kit rows other than `security_probes` as the kit part, so an app row with that key or for
  `public.security_probes_gen` is refused with the messages below. `resourcesBuitenProbe` stays as it is.
- **Messages.** A message that says where to add or repair a row names the file of the app part, because the kit rows are complete in an app:

| Where | Becomes |
|---|---|
| `oracleRollen` in `fixtures.ts` | `permission '<name>' is not in APP_ORACLE (test/security/app/oracle.ts)` |
| `routes.int.test.ts`, `app.use` | `add '<role>' to APP_ROLE_GRANTS['app.use'] and to every permission the role gets (test/security/app/oracle.ts)` |
| `routes.int.test.ts`, MFA | `put '<role>' in APP_MFA_ROLES if it counts as admin, otherwise not (test/security/app/oracle.ts)` |
| `controles.ts`: a route without a class | `route '<label>' is not in APP_ROUTES (test/security/app/resources.ts)` |
| `controles.ts`: an owner table or a resource without a row (five messages) | the same text with `APP_RESOURCES (test/security/app/resources.ts)` instead of `resources (test/security/resources.ts)` |
| `SAMPLE_BOODSCHAP` in `fixtures.ts`, and the other messages in `controles.ts` that name `test/security/resources.ts`; they name no constant | the same text with `test/security/app/resources.ts` |

  `routeClassificatie holds '<label>', but that route is not in the registry` stays: it names no file and the row can be in either part. The message of `A` and `B` for a role outside the registry keeps `test/security/fixtures.ts`: it says where `A` and `B` are.
- **Generator.** `oracleInhoud` and `declaratieInhoud` add their rows with `voegInConstante` to `APP_ORACLE`, `APP_ROUTES` and `APP_RESOURCES`, so the text anchors go, with the comment on the anchor at `ActorSoort`. If an app file is missing, nothing is printed for it, as now.
  `bestandsplan(…).declaratie` is `['test/security/app/resources.ts', 'test/security/app/oracle.ts']`.
- **Kit tests and the names in the app part.** An app may empty the constants or add any name, `invoices` too, so no kit test that ships depends on a row being there or missing. Seven places do today: the four tests of security/AC-11 in `ownership.int.test.ts` and the one of security/AC-13 in
  `self.int.test.ts` that expect a named problem from `classificatieProblemen`, which get literal lists, and the two generator tests `new-resource-oracle.test.ts` and `new-resource-security.test.ts`, which write an app part of their own. No shipped test depends on the name `files`. Only AC-31 pins the rows of the template, in a test of its own that stays out of the starter.

**What stays unguarded**

- The class, resource and sample of an **own** route: `admin` or `eigen-account` on a route with rows per owner skips the A-against-B tests, as now. In the template the owner's review of the two app files is the boundary; that is why they are floor files.
- **Landing in an app:** nothing guards the two files there until ticket 56. The starter has its own landing script, and neither its `FLOOR` (`starter/scripts/kit/pr-merge.mjs:20`) nor `starter/github/CODEOWNERS` names `test/security/`. Ticket 56 builds that floor and decides
  whether the owner also lands an ordinary added row. No app exists yet, so this PR leaves the starter script alone.
- The files rows, although `public.files` is a kit table: they are app rows, so an app can weaken them. A missing resource row for the table is still red.
- An `APP_SAMPLES` row for a route that does not exist: it is ignored without a message, as now. With a typing error in the route the suite uses the derived sample. An `APP_RESOURCES` row for a table that does not exist and that no route names is ignored too; a real owner table without a row stays red.
- A role too many in `APP_ORACLE` or `APP_ROLE_GRANTS`: the suite then has no refusal case for that pair. Only `src/shared/permissions.test.ts` compares the table exactly. This holds for a role without `beheer` and for a permission that no route uses; for a `beheer` role on a route security/AC-5 is red.
- A role too few on a permission that no route uses, such as `design-system:read`: the suite tests permissions through routes only, as now. The same test compares the table.
- An expectation derived through a helper outside `test/security/app/`: AC-34 reads only the files there. Only `resources.ts` can hold such an import, because `oracle.ts` has type imports only (AC-74).
- An edit in the kit files themselves: that is `check:kit` (ticket 55). `join.ts` is no floor file, just as `fixtures.ts` is none today.

### PR 3: public surface

Function bodies are left out. `join.ts` has only type imports, so a test calls it with fake parts, without `APP_ORIGIN` or a database.

```ts
// test/security/join.ts
type Lists = Readonly<Record<string, readonly string[]>>;
export interface OracleParts {
  readonly kit: { readonly oracle: Lists; readonly mfaRoles: readonly string[] };
  readonly app: { readonly oracle: Lists; readonly roleGrants: Lists; readonly mfaRoles: readonly string[] };
}
// Together with `register` the result is a `Bron`.
export function joinOracle(register: Roles, parts: OracleParts): Pick<Bron, 'oracle' | 'mfaRollen'>;

export interface SuitePart {
  readonly routes: Readonly<Record<string, RouteKlasse>>;
  readonly resources: Readonly<Record<string, ResourceRegel>>;
  readonly samples: Readonly<Record<string, RouteSample>>;
}
export function joinSuite(kit: SuitePart, app: SuitePart): SuitePart;

// test/security/fixtures.ts; the first two are not exported
const KIT_ORACLE = { /* the seven kit rows */ } as const satisfies Readonly<Record<string, readonly BaseRole[]>>;
const KIT_MFA_ROLES = ['admin'] as const satisfies readonly BaseRole[];
export const PERMISSIE_ORACLE: Lists; // no literal type any more; Lists written out here
export const MFA_ROLLEN: readonly string[];

// test/security/resources.ts: KIT_ROUTES, KIT_RESOURCES and KIT_SAMPLES (empty after the move) are not exported
export const routeClassificatie: SuitePart['routes'];
export const resources: SuitePart['resources'];
export const routeSamples: SuitePart['samples'];
export const generatorProbeResources: SuitePart['resources'];
```

The app files have this fixed form, because the generator finds the constants by name:

```ts
// test/security/app/oracle.ts
type OwnRole = Exclude<Role, BaseRole>;
export const APP_ORACLE = {
  'files:read': ['user', 'admin'],
  'files:write': ['user', 'admin'],
} as const satisfies Readonly<Record<string, readonly Role[]>>;
// Kit permission → own roles that have it, for example { 'app.use': ['auditor'], 'design-system:read': ['auditor'] }.
export const APP_ROLE_GRANTS = {} as const satisfies Readonly<Record<string, readonly OwnRole[]>>;
// Every own role with `beheer`.
export const APP_MFA_ROLES = [] as const satisfies readonly OwnRole[];

// test/security/app/resources.ts
export const APP_ROUTES: Readonly<Record<string, RouteKlasse>> = { /* the five /files routes */ };
export const APP_RESOURCES: Readonly<Record<string, ResourceRegel>> = { /* files */ };
export const APP_SAMPLES: Readonly<Record<string, RouteSample>> = { /* POST /files */ };
```

- **`joinOracle`** gives the kit rows, each with the own roles of its grant behind it, then the own rows, and the kit MFA roles followed by the own ones. **`joinSuite`** gives the kit rows followed by the own rows, per list. Neither changes its arguments.
- **Refusals**, checked in this order. A message names every offender of its check, comma-separated, in the order of the app part. Base roles are the literal `user` and `admin`, as in `definePermissions`:

| Function | Refused | Message |
|---|---|---|
| `joinOracle` | own permission that the kit oracle has | `joinOracle: APP_ORACLE names a kit permission: me:read` |
| | grant for a permission outside the kit oracle, also one of `APP_ORACLE` | `joinOracle: APP_ROLE_GRANTS names a permission outside the kit: files:read` |
| | base role in a grant | `joinOracle: APP_ROLE_GRANTS names a base role: accounts:read (user)` |
| | base role as own MFA role | `joinOracle: APP_MFA_ROLES names a base role: admin` |
| | role outside the registry, in one of the three | `joinOracle: APP_ORACLE names a role outside the registry: files:read (ghost)`; the same with `APP_ROLE_GRANTS`; `joinOracle: APP_MFA_ROLES names a role outside the registry: ghost` |
| `joinSuite` | own class for a kit route | `joinSuite: APP_ROUTES names a kit route: GET /me` |
| | own row with the key of a kit resource | `joinSuite: APP_RESOURCES names a kit resource: security_probes` |
| | own row, under another key, for the table of a kit resource | `joinSuite: APP_RESOURCES names the table of a kit resource: probes (public.security_probes)` |
| | own sample for a route in the kit classes or the kit samples | `joinSuite: APP_SAMPLES names a kit route: PATCH /me` |

- Own keys only (`Object.hasOwn`, never `in` or a bare lookup), so a name such as `constructor` is an ordinary name.
- A role twice in one list is accepted and changes nothing, as in `definePermissions`. Two own resources for one own table stay allowed, as now.

### PR 4: mechanism

"PR 4" is 4a and 4b together. The parts below are 4a, except where a line says 4b.

**Barrel**

- `src/web/ui/kit.ts` (new) (kit) takes over every export line of today's `src/web/ui/index.ts`. `index.ts` (seed) becomes `export * from './kit.ts';` plus own exports. Features keep importing `#web/ui/index.ts`.
- **Who switches to `#web/ui/kit.ts`:** every file in `src/web/features/design-system/` that imports the barrel, tests included, and `src/web/ui/token-swatch.test.tsx` and `type-sample.test.tsx`. So an own component cannot change a kit screen. The generator template `scripts/kit/templates/page.tsx.tmpl` makes app screens and keeps `index.ts`.
- **Hidden name.** `export *` gives way without a message to an own export with the same name. `check:catalogus` compares, per name that both files export, the symbol behind it with the TypeScript checker (components, functions and types, such as `ButtonProps`). Another symbol is an error; exporting the kit's own symbol again is not. The name `default` is skipped: `export *` never passes it on.
  Two `export *` lines with the same name are not seen here: `pnpm typecheck` refuses them (TS2308).
- **Missing in the kit.** A component from `src/core/web/ui/` that `kit.ts` does not export is an error, also when `index.ts` does export it. Both rules hold only when `kit.ts` exists, because the fixtures of `test/rails/catalogus.test.ts` and `catalogus-coverage.test.ts` have only `index.ts`.
- **A new kit component** needs its export in `kit.ts`, its example in `src/web/features/design-system/` and its id in `example-targets.ts`; no app file.

| Situation | Message of `check:catalogus` |
|---|---|
| own export hides a kit export | `Button: src/web/ui/index.ts hides the export of src/web/ui/kit.ts, give the own one another name`; for that name no "missing" message |
| core component not in `kit.ts` | `Button: missing from src/web/ui/kit.ts (src/core/web/ui/button.tsx)` |
| own component not in `index.ts` | as now: `Meter: missing from src/web/ui/index.ts (src/web/ui/meter.tsx)` |

**Examples**

- The type is in a kit file without runtime imports, `src/web/features/design-system/app-example.ts` (new); the list in `src/web/features/app-examples/examples.tsx` (new) (seed), empty in the template.
- The label stands in `vakken.ts`, next to the labels of the other tabs, which are not in a copy file either. No copy group changes, so AC-15 stays.
- `isCatalogusFile` in `scripts/kit/catalogus-graph.ts` accepts `src/web/features/app-examples/`, so an example there counts as reachable.
- **Loading.** Only files of the lazy `/design-system` chunk import `vakken.ts` and `example-targets.ts` at run time, so own examples stay out of the entry chunk. They count in `bundleBudgetKb.catalogus` in `src/web/bundle-budget.ts` (seed): an app that goes over it raises its own number.
- **Wrong entries.** `invalidAppExamples` names them; a kit test that ships runs it on the list of the repo itself, so the app sees it in `pnpm test:unit`. It does not throw in the page. An own component that no entry names is red in designsystem-toolbox/AC-7, as now.

**`eslint-suppressions.json` in the starter**

- `plan()` in `scripts/kit/starter-assemble.mjs` puts the file in the overlay with a `text` of its own: the entries whose file is in `classes`, with their counts and order, two spaces of indent and a final newline. A repo whose manifest does not name the file is unchanged. A new module for this joins `ASSEMBLER_FILES` in `scripts/kit/starter-release.mjs`.
- **Seed files (OV-2).** ESLint fails on a leftover entry of a cleaned file, and the app may not edit the kit file. So the four violations in `src/web/copy/errors.test.ts`, `test/ui/public.test.ts` and `test/ui/typografie-en-layout.test.ts` go: the bare absence checks become `expectAbsent` with `recognizes` from `test/support/absence.ts`, then `pnpm lint:prune`. The expectation of each stays.
  Three seed entries remain, all account code (53, 54): `src/shared/schemas/account-length-messages.test.ts`, `account-deel2.test.tsx` (in `src/web/` since account-module PR 5) and `test/api/eigen-account-deel2.int.test.ts`. An entry of a deleted file gives no error.

**Imports and tests of the kit**

- **Import lists**, each entry of the second with a comment why. In 4a the first list loses `src/web/ui/index.ts`, and the second (`APP_PARTS_THE_KIT_IMPORTS`) becomes `src/web/features/app-examples/examples.tsx` (new) and the two security files. In 4b the second list also gets `src/web/copy/errors.ts`, because only then the kit specs in `e2e/` read the texts in force from it.
- **Generator tests (4b).** The shipped `test/rails/new-resource*.test.ts` run the generator on a copy of the app's own files, and it refuses a name that is taken. Measured in an assembled app with `invoices`, `notes`, `notities` and `work-items`: 39 red tests in 9 files. Every resource name they give the generator gets the prefix `kit-probe-` (at most 40 characters);
  the names derived from it change along, assertions and titles do not. A test that writes all its files itself keeps its names.

### PR 4: public surface

4a. Function bodies are left out.

```ts
// src/web/features/design-system/app-example.ts (new), only `import type`
export interface AppExample {
  readonly names: readonly string[]; // the components it shows, as in the index
  readonly id: string; // the id of its `Section`, so "Toon" can focus it
  readonly text: string; // one sentence for the index, as in the kit groups
  readonly content: ReactNode;
}
// The entries that are wrong, empty = fine. `kit.ids`: every id the kit uses on the page; `kit.names`: the names of the kit groups; `components`: every name in the index.
export function invalidAppExamples(
  own: readonly AppExample[],
  known: { readonly kit: { readonly ids: readonly string[]; readonly names: readonly string[] }; readonly components: readonly string[] },
): string[];

// src/web/features/app-examples/examples.tsx (new)
export const appExamples: readonly AppExample[] = [];

// src/web/features/design-system/vakken.ts; `vakken` itself is unchanged
export type KitVakId = (typeof vakken)[number]['id'];
export type VakId = KitVakId | 'eigen';
export const OWN_VAK = { id: 'eigen', label: 'Eigen onderdelen' } as const;
export const tabs: readonly { readonly id: VakId; readonly label: string }[]; // `vakken`, plus OWN_VAK when appExamples has entries

// scripts/kit/catalogus-source.ts; barrelExports(source) stays as it is
export function hiddenKitNames(source: UiSource): string[]; // empty without kit.ts
export function kitExports(source: UiSource): Map<ts.Symbol, string[]> | undefined; // undefined without kit.ts
```

- The page, `vakFrom` and `vakLabel` use `tabs`. So `?vak=eigen` with an empty list opens the first tab, like any unknown value.
- `exampleTarget` searches the kit groups first and then `appExamples`, with `vak: 'eigen'`. The panel shows the `content` of each entry in the order of the list.

| `invalidAppExamples` | Message |
|---|---|
| id twice in the list | `meter: id is used twice` |
| id that the kit already uses on the page, of an example, a field or anything else | `buttons: id is taken by the kit` |
| name of a component with a kit example | `Button: has a kit example` |
| the same component in two own entries | `Meter: has two own examples` |
| name that is not in the index | `Metre: no such component` |

### PR 4: kit tests per file

4b.

**Theme.** No kit test in `test/ui/` names a theme or value of the template: they read the theme in force or compile the CSS themselves (`contrast*`, `themas`, `componenttokens*`, `semantische-tokens*`, `tokens-catalogus`). None changes; AC-41 guards it. In `e2e/` five tests of app-thema and one of semantische-tokens do need the template's theme. They move, titles and expectations word for word, to
`e2e/app-thema-template.spec.ts` (new), which stays out of the starter.

| File | What changes | Where the expectation of the template stays |
|---|---|---|
| `e2e/app-thema.spec.ts` | AC-1, AC-18, the `--button-radius` test of AC-2, AC-14 and AC-16 move; the `--control-radius` test and AC-5b stay. Shared measuring helpers go to `e2e/support/app-thema.ts` (new) | `e2e/app-thema-template.spec.ts` (new), with `app-thema-baseline.json`, `semantisch.css` and `button-radius.css`, which leave the starter too |
| `e2e/semantische-tokens.spec.ts` | AC-6 (44 and 16 px) moves; AC-17 stays | the same new spec |
| `e2e/design-system.spec.ts`, `design-system-coverage.spec.ts` | `signIn` instead of the written-out login that waits for the heading `Dashboard` or `Home`; `errorTexts.FORBIDDEN`, `errorTexts.ALREADY_EXISTS` and `copy.login.title` | `e2e/shell.spec.ts`, `e2e/accounts.spec.ts` (seed) |
| these two and `app-thema`, `ontwerp-ux`, `semantische-tokens`, `semantische-tokens-beweging`, `typografie-en-layout`, `ui-kit-basics` | the heading `Design system` becomes `openDesignSystem` or `copy.designSystem.title` | `src/core/web/copy/design-system.test.ts` (AC-15), `e2e/shell.spec.ts` |
| `e2e/semantische-tokens-beweging.spec.ts` | the link `Home` in the sheet becomes the first link there | `e2e/accounts.spec.ts` |
| `e2e/schillen.spec.ts` | the texts of `schillen.voorbeeld` come from `copy`; the admin page in another shell is the accounts page (`accountPaths`), and the link `Dashboard` becomes: the menu has links and none of them opens the example (`schil=` in the href), so an example menu that leaks stays red | AC-15, `e2e/shell.spec.ts` |
| `e2e/ui-collections.spec.ts` | `Dit bestaat al.` becomes `errorTexts.ALREADY_EXISTS` | `src/web/copy/errors.test.ts` (seed), with a new assertion: no test there has the literal today |
| `e2e/ui-ux-patterns.spec.ts` | `Je sessie is verlopen. Log opnieuw in.` becomes `copy.login.sessionExpired`; the test came with main during the build | `src/web/routes.test.tsx` (seed), with a new assertion: no test there has the literal today |
| `e2e/support/eigen-account.ts` | `signIn` and `openAccount` read `copy.login`, `copy.totp`, `copy.menu.account` and `copy.account.title` | `e2e/login-*.spec.ts`, `e2e/eigen-account*.spec.ts` (seed) |

- **Login helper.** `signIn` in `e2e/support/eigen-account.ts` exists and waits for the button `Profielmenu`, a fixed core text; most kit specs use it already. New is only `openDesignSystem(page: Page, search?: string): Promise<void>` in `e2e/support/design-system.ts` (new): it opens `/design-system` with that search part and waits for the h1 in force.
- **`e2e/kit-shell.spec.ts` (new)** (kit) repeats, on `/design-system` at 375 and 1280 px, what `e2e/shell.spec.ts` and `e2e/offline-en-print.spec.ts` (seed, unchanged) prove on the home page:
  - after a reload the first Tab lands on the visible link `Naar de inhoud`; Enter puts the focus on `main` and adds no `#` to the URL;
  - from `/design-system?vak=layout` the accounts link of the breadcrumb example, then back: the h1 has the focus and the document title starts with `copy.designSystem.title`;
  - offline shows the notice of the shell, online again the message that says so (`uiTexts`, fixed in core);
  - in print the skip link, side menu, header, notice and toasts are hidden and `main` is as wide as `body`, within 1 px.
  The version footer is not on this page; its check stays in the seed spec.
- **Scan** (AC-42), on the syntax tree of every `e2e/**/*.ts` that has class kit in `plan(REPO)`. It names file and line of: a heading locator with a literal that is a text in `copy`, when it has `level: 1`, or no level and searches the whole page or `main` (another level, or no level inside a section, falls under the next form, because kit code can write an example heading there); a literal that is a text of `copy` or `errorTexts` and that kit code in `src/` does not write itself; a link locator with a literal from `copy.nav`.
  Not counted as kit code that writes a text: tests, test helpers (`testing.tsx`, `*.test-helper.*`), and the three files with texts an app can override (`account.ts`, `design-system.ts` and `errors.ts` in `src/core/web/copy/`). `ui.ts` there does count: its texts are fixed, so `Wachtwoord tonen` may stay a literal.
  **Limit:** a text of the app that other kit code or `ui.ts` also writes, such as `E-mailadres`, is not seen; the table above covers the places of today. A key name or class name in kit code counts as written too, so `Home` is only seen in a link locator or the locator of a page title. A regular expression counts as its plain text without anchors; a template with `${}`, a part of a text, a text in another case and a text function in `copy` are not seen. A lookup counts as page-wide by the name of its variable (`page`, `…Page`) or by `getByRole('main')`; under another name a heading without a level counts as an example.
- **Runs in an assembled app** (AC-41, AC-89, AC-92) go through `test/scripts/helpers/assembled-app.ts` (new): assemble into a temporary directory, link `node_modules` to that of the repo, and start vitest there with `--configLoader native`, which writes no temporary file through that link.
  - It starts `process.execPath` with `node_modules/vitest/vitest.mjs`, as `test/scripts/catalogus-index.test.ts` does, without the `VITEST*` variables. Never `pnpm` in that directory: it could change the `node_modules` of the repo through the link.
  - `RUNNER_CACHE_DIR` points into the temporary directory; otherwise vitest writes its cache through the link (`vitest.config.ts:20`).
  - Each run has `--maxWorkers=2`, names its test files, and stops after 110 s. A test with one run has a timeout of 120 s, AC-92 one of 300 s, because it also runs the generator six times. In a trial on four cores the theme files took 2 s and the generator tests 13 s, without the assembly; the time of each new test in CI goes in the PR.
- `*.smoke.spec.ts` runs against the built image and imports nothing from `src/` or `e2e/support/`.

### PR 4: end proof

4b. A step, no permanent test: it proves the parts together, once. AC-19, AC-36, AC-41 and AC-92 keep the pieces proven. It needs Postgres and a browser, so it runs in CI.

**Where.** One temporary commit on the branch of the PR, reverted before the review package: a script and fixture under `scripts/kit/app-proof/` (new, temporary), and in `package.json` only the scripts `test:db`, `ui:check` and `check:snapshot`, which start it. The jobs of `gate:slow` run those scripts, so no workflow changes and nothing goes to the public app-starter. The PR and its report name the temporary change of `package.json`, an owner path (OV-6). The head with this commit is never landed; after the revert a full CI run is needed. The PR shows an **empty** `git diff <head before the proof> <head after the revert>`. If the proof leads to a fix, the fix comes first and the proof runs again.

| Step | What | Fails when |
|---|---|---|
| 1 | assemble into a new directory outside the checkout, `git init`, commit, `pnpm install --frozen-lockfile`; sha256 of every file of class kit and merged, from `plan(REPO).classes` | the runner does not work in that directory: stop and report |
| 2 | apply the app of the table below, commit | a printed change does not fit |
| 3 | `pnpm db:generate`, commit the three generated files | a migration is wrong |
| 4 | the checks, spread over the jobs of the next table | any is red |
| 5 | hash again: every file of step 1 exists with the same sha256. New files under a kit pattern are only in `db/migrations/`. `git status` is clean, so a check changed nothing either | any other path is printed |
| 6 | **counter-proof:** add one byte to `src/web/ui/kit.ts` (new) and run step 5 again | step 5 does **not** name that file |

Every job does steps 1 to 3 and 5 itself. A job stops after 30 minutes (`.github/workflows/ci.yml:124`):

| Job | Step 4 | Estimate, with some 4 minutes for steps 1 to 3 |
|---|---|---|
| `test:db` | `pnpm test:db` | 8 minutes |
| `ui:check` 1/2 and 2/2 | `pnpm ui:check`, each its half | 8 minutes |
| `check:snapshot` | first the cage as in `.github/workflows/ci.yml:69-72` (bubblewrap and its AppArmor profile), because `test:unit` refuses to start in CI without it (`test/setup/vermogen.ts:32`) and this job does not install it; then `pnpm lint`, `typecheck`, `test:unit`, `check:catalogus`; then step 6 | 12 minutes |

The estimates start from the times in ADR 0076; the real ones go in the PR. When a check is red, the script copies `.runner-output/` of the proof app to that of the checkout, because the job uploads only that one (`ci.yml:165`).

| The app adds | Where |
|---|---|
| resource `invoices` with the generator, its printed gate and security changes, a sample, pgTAP tests per policy | the app parts, `db/tests/app/*.sql` |
| role `auditor` with `beheer`: registry, `kitGrants` with `design-system:read` and `me:read`, seed account, label | `src/shared/roles.ts`, `permissions.ts` and its test, `test/security/app/oracle.ts` (`APP_ROLE_GRANTS` with `app.use`, `APP_MFA_ROLES`), a migration with `app.register_role` |
| an own table with a purge period, and a job function | a migration, `functions.psql`, `purge.psql`, `writability.psql`, `writability-rows.psql`, `src/api/jobs/index.ts` |
| an own title for `/design-system`, an own text for `FORBIDDEN` | `src/web/copy/ui.ts`, `errors.ts` |
| component `Meter` with its example, an own theme | `src/web/ui/`, `examples.tsx`, `src/web/styles/` |

- Seed tests that expect a text, theme or menu the app replaced are adapted in the fixture, as a real app does; the PR lists them. **A kit test that needs a change is a finding**, not an adaptation.
- The output of steps 4 to 6 goes in the PR, with the run and commit, and the result in `docs/plans/backlog/split-inventory.md` §6.
- **Does not prove:** that a newer kit can be applied to this app (tickets 55 and 56); the image and the smoke test; `check:migrations` and the app's own `check:snapshot`, which compare with a `main` that the new repo does not have.

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/shared/errors.ts` — a kit part plus own entries, with a refusal of duplicates at load.
- `src/core/shared/limits.ts` — `invalidRateLimits`: a pure function that names what is wrong.
- `src/core/web/ui/error-texts.tsx` — texts in force that come from the app.
- `src/core/api/route/fixture.test-helper.ts` — a helper for tests inside core.
- `src/core/shared/permissions.test-helper.ts` — `joinExpected`: a join of two hand-written parts with a refusal by name (PR 3).
- `test/scripts/starter-classes.test.ts` — the class of a path in the assembled starter.

## Reuse and UX

- Existing components: `Tabs`, `Section` and the catalogue components of `/design-system`; no new component.
- States per screen: unchanged. The tab for own examples exists only with at least one example.
- All visible text verbatim: every text of today moves word for word. New in PR 4a, the label of that tab: `Eigen onderdelen`.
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

- **kit-app-parts/AC-31** — The joined oracle, MFA roles, route classes, resources and samples equal those of before the split, written out in the test. `afronden` of `files` is compared only as a function, because `bestandAfronden` is not exported; security/AC-9 proves what it does. A guard: it can be green before the build; it stays in the template. Test: `test/security/app-parts-template.test.ts`
- **kit-app-parts/AC-32** — An own permission, route, resource or sample with a kit key, and a base role in `APP_MFA_ROLES`, each throw with the key. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-33** — With an own role with `beheer` that has `design-system:read` in the app part, the expected outcome is `MFA_REQUIRED` without and allowed with MFA; an own role that is missing there is reported by name. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-34** — No file in `test/security/app/` imports `permissions.ts` or `can.ts`, or calls or refers to `check` or `isBeheer`; an own variable named `check` is allowed. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-48** — The kit imports exactly the first list of app files, and next to it only app parts; since PR 4a those are the two files of `test/security/app/` and `examples.tsx`. AC-44 checks the content of both lists; both tests stay. Test: `test/scripts/starter-classes.test.ts`
- **kit-app-parts/AC-35** — The security changes that the generator prints are only in `test/security/app/`, and AC-19 holds without its exception. Test: `test/scripts/starter-generator.test.ts`
- **kit-app-parts/AC-63** — A grant for a permission that the kit oracle does not have, also one from `APP_ORACLE`, throws with the permission name; a grant that names the same own role twice passes and gives the same outcomes as naming it once. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-64** — A grant that names `user` or `admin` throws with permission and role, `accounts:read (user)`, so an app cannot widen a kit row for a base role. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-65** — A role outside the registry in `APP_ORACLE`, in `APP_ROLE_GRANTS` and in `APP_MFA_ROLES` each throws with the name of that constant and the role. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-66** — An own resource under a free key with the `tabel` of a kit resource throws with key and table; one for another table passes. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-67** — An own sample for a kit route that has no kit sample throws with the route; one for an own route passes. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-68** — An own permission, route, resource and sample named `constructor` are joined, not refused, and a grant for `constructor` throws as a permission outside the kit. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-69** — With an empty app part `joinOracle` and `joinSuite` give exactly the kit part, and with a filled one the arguments are unchanged. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-70** — Without the files routes but with the resource row for `public.files`, `classificatieProblemen` gives an empty list; without that row too it names `public.files`. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-71** — `verwachteUitkomst` for a permission outside the oracle throws the text of the table under "Messages", with `test/security/app/oracle.ts`. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-72** — `classificatieProblemen` for an unclassified route, an undeclared resource and an owner table without a row, and `sampleFor` for a field it cannot derive, each name `test/security/app/resources.ts`; the first says `APP_ROUTES`, the next two `APP_RESOURCES`. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-73** — No string in `controles.ts`, `fixtures.ts` or `routes.int.test.ts` names `test/security/resources.ts`, and none names `test/security/fixtures.ts`, except the message of `A` and `B` for a role outside the registry; the two role messages in `routes.int.test.ts` are those of the table. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-74** — In `test/security/app/`, `oracle.ts` has only type imports, and no file imports a file of `test/security/` at run time. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-75** — The initial value of `PERMISSIE_ORACLE` and `MFA_ROLLEN` comes from a call of `joinOracle`, and that of `routeClassificatie`, `resources`, `routeSamples` and `generatorProbeResources` from a call of `joinSuite`, the last with `security_probes_gen` in its kit part; each `APP_` constant stands in the app part of the call and in no kit part. Read from the source, so a refused row stops the suite. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-76** — The generator adds its rows to `APP_ORACLE`, `APP_ROUTES` and `APP_RESOURCES` when each is filled, empty on one line, or empty with a comment over several lines, also with filled `APP_ROLE_GRANTS` and `APP_SAMPLES`: the rows land only in those three constants, and the two changes to `resources.ts` apply in either order. Test: `test/rails/new-resource-parts.test.ts`
- **kit-app-parts/AC-77** — A PR that changes `test/security/app/oracle.ts` or `test/security/app/resources.ts` is refused as one that touches a floor file, with the path. Test: `test/scripts/pr-merge-vloer.test.ts`
- **kit-app-parts/AC-78** — In the assembled starter the two files of `test/security/app/` have class seed, `test/security/join.ts` and `test/security/app-parts.test.ts` have class kit, and `test/security/app-parts-template.test.ts` is not in it. Test: `test/scripts/starter-classes.test.ts`
- **kit-app-parts/AC-79** — In `ownership.int.test.ts` and `self.int.test.ts` a test that expects a named problem from `classificatieProblemen` gives it only literal lists: its body uses none of the values `routes`, `labels`, `routeClassificatie` and `resources`. The five tests of today are named in the test. Test: `test/security/app-parts.test.ts`
- **kit-app-parts/AC-80** — `new-resource-oracle.test.ts` and `new-resource-security.test.ts` copy no file of `test/security/` from the repo; they write their own app part into the temporary repo. Every `test/security/` path in the two files is under `test/security/app/`, and neither `NODIG` nor an `extra` argument holds one; a comparison with a repo file uses the test's own text instead. Test: `test/security/app-parts.test.ts`

PR 4a, web:

- **kit-app-parts/AC-36** — An own component that `index.ts` exports, with its example in `examples.tsx`, gives no error in `check:catalogus`; without the example it gives one with its name. Test: `test/rails/catalogus-app-part.test.ts`
- **kit-app-parts/AC-37** — A new core component that is in `kit.ts` and on `/design-system` gives no error while `index.ts` and `examples.tsx` are unchanged. Test: `test/rails/catalogus-app-part.test.ts`
- **kit-app-parts/AC-38** — An own component in `index.ts` with the name of a kit component gives exactly one error, the first message of the table under "Barrel". Test: `test/rails/catalogus-app-part.test.ts`
- **kit-app-parts/AC-81** — An own type with the name of a kit type gives the same error; an own `export { Button } from './kit.ts'` gives none, and neither does a default export in both files. Test: `test/rails/catalogus-app-part.test.ts`
- **kit-app-parts/AC-82** — A core component that only `index.ts` exports is an error that names `src/web/ui/kit.ts` (new); in a source without `kit.ts` the messages are those of today. Test: `test/rails/catalogus-app-part.test.ts`
- **kit-app-parts/AC-83** — In the template `index.ts` exports exactly the names of `kit.ts`: it passes on every one, and a new kit component cannot land in the app file. Test: `test/rails/catalogus-app-part.test.ts`
- **kit-app-parts/AC-39** — With an example the page has the last tab `Eigen onderdelen` with that example, and two examples stand there in the order of the list; with an empty list the tabs are those of today. Test: `src/web/features/design-system/app-examples.test.tsx`
- **kit-app-parts/AC-84** — "Toon" for an own component opens the tab `eigen` and puts the focus on its section; `?vak=eigen` with an empty list opens the first tab. Test: `src/web/features/design-system/app-examples.test.tsx`
- **kit-app-parts/AC-85** — `invalidAppExamples` gives the message of the table for each of the five wrong entries, and an empty list for a right entry and for no entries. Test: `src/web/features/design-system/app-examples.test.tsx`
- **kit-app-parts/AC-86** — The list of the repo itself, so also of an app, gives no wrong entries; the kit ids it compares with are all ids in the rendered page without the own tab, and an entry with `example-refresh` or `component-search` is refused. A guard: green once the list exists. Test: `src/web/features/design-system/app-examples.test.tsx`
- **kit-app-parts/AC-40** — `eslint-suppressions.json` in the assembled starter has exactly the entries of the template whose file is in the starter, with the same counts; a repo whose manifest does not name the file assembles as before. Test: `test/scripts/starter-assemble.test.ts`
- **kit-app-parts/AC-87** — The entries in the assembled starter for files of class seed are exactly the three of the account code, and no entry names a file outside the starter. Test: `test/scripts/starter-assemble.test.ts`
- **kit-app-parts/AC-44** — The kit imports exactly the two lists of app files: the old list without `src/web/ui/index.ts`, and a second list with `examples.tsx` and the two security files. Test: `test/scripts/starter-classes.test.ts`
- **kit-app-parts/AC-88** — In the assembled starter `src/web/ui/kit.ts` (new), `app-example.ts` and `app-examples.test.tsx` have class kit, and `src/web/ui/index.ts` and `examples.tsx` class seed. Test: `test/scripts/starter-classes.test.ts`

PR 4b, kit tests:

- **kit-app-parts/AC-41** — In an assembled starter with a valid own theme instead of `theme.css` and `themes.ts` (other name, colour, radius, density and font), and in one with no themes, the kit tests on the theme are green: `contrast*`, `themas`, `componenttokens*`, `semantische-tokens*` and `tokens-catalogus` in `test/ui/`. The other files there do not read the theme, and three of them make a production build. A guard: green before the build. Test: `test/scripts/kit-tests-own-theme.test.ts`
- **kit-app-parts/AC-89** — The same run with a theme that breaks a contrast pair (`--control-fg` too light on `--control-bg`) is red with the name of that pair. A guard too: it shows that AC-41 can fail. Test: `test/scripts/kit-tests-own-theme.test.ts`
- **kit-app-parts/AC-42** — The scan finds nothing in the kit files of `e2e/`: no dashboard heading, no literal text that only the app writes, no literal menu link. Test: `test/scripts/kit-e2e-app-content.test.ts`
- **kit-app-parts/AC-90** — On a source written in the test the scan names file and line for an h1 locator `Dashboard`, for a page-wide heading locator without a level, for the literal `Dit bestaat al.`, for a link locator `Dashboard` and for both locators with `/^Dashboard/`; it passes `copy.designSystem.title` and the fixed core texts `Profielmenu` and `Wachtwoord tonen`. Test: `test/scripts/kit-e2e-app-content.test.ts`
- **kit-app-parts/AC-91** — No `*.smoke.spec.ts` in `e2e/` imports from `src/` or `e2e/support/`, and a source in the test that does is named. Test: `test/scripts/kit-e2e-app-content.test.ts`
- **kit-app-parts/AC-43** — On `/design-system`, at 375 and 1280 px, the skip link is the first Tab stop and moves the focus to `main`, the heading gets the focus after navigation, offline shows the notice and print hides the shell. Test: `e2e/kit-shell.spec.ts`
- **kit-app-parts/AC-92** — In an assembled starter to which the generator has added `invoices`, `notes`, `notities`, `work-items`, `mixed-notes` and `admin-notes`, the shipped `test/rails/new-resource*.test.ts` are green. Test: `test/scripts/generator-tests-own-names.test.ts`
- **kit-app-parts/AC-93** — `e2e/kit-shell.spec.ts` (new) has class kit in the assembled starter; `e2e/app-thema-template.spec.ts` (new) and the three fixtures only it uses are not in it, nor is `test/setup/metrics-watch-template.test.ts`. Test: `test/scripts/starter-classes.test.ts`
- **kit-app-parts/AC-94** — From 4b on the second list of AC-44 also has `src/web/copy/errors.ts`, and nothing else is added to either list. Test: `test/scripts/starter-classes.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The kit later adds a permission, code, limit or id column that an app already has | the app stops at startup or its test is red, with the name; the app renames its own | — |
| The kit later adds a route or resource that an app already has in its security part, or removes a permission that `APP_ROLE_GRANTS` names | the security suite stops at load with the name (AC-32, AC-63, AC-66) | — |
| An app leaves out an account route such as `PATCH /me` | the suite is red on a row in a kit file, with the route; the account part cannot be removed. The permission `me:update` is a kit row, which an app cannot take out | — |
| An app deletes a file of `test/security/app/` | the suite does not load; an app without own rows keeps the empty constants | — |
| The kit renames or removes a text that an app overrides | type error, and `overrideTexts` throws with the path | — |
| An own role loses `beheer` while it has a grant for a `beheer` permission | `definePermissions` throws | — |
| An app needs more access to the login tables (`better_auth_allowlist` in `db/tests/invarianten.sql`) | no app part: a lesson to the kit | — |
| An app removes the files feature | its rows in the app parts go too; the tables stay, so the suite still wants the resource row for `public.files` (AC-70) | — |
| An app exports a component with the name of a kit component, or the kit later adds one it already has | `check:catalogus` is red with the name; the app renames its own (AC-38) | — |
| The kit later uses the id of an own example | the test of AC-86 is red with the id; the app renames it | — |
| An app removes `src/web/features/app-examples/` | type error in `vakken.ts`; an app without examples keeps the empty list | — |
| An app cleans up an account test that has a suppression entry | ESLint is red on the leftover entry in a kit file, until 53 and 54 | — |
| An empty app part | allowed everywhere: a file with a comment or an empty constant | — |

## Also affects

- **`.kit/starter.json`:** `scripts/db/kit-ids.json` in `files` (PR 1), and there too each new test in `test/rails/` that ships, file by file; `check-policies-app.test.ts` stays in the template, because AC-56 reads the ratchet. `db/tests/app/**` (PR 2) and `test/security/app/**` (PR 3) become seed with an `except` on the kit pattern. PR 3 also adds `test/security/app-parts-template.test.ts` to the `exclude` of the tree `test/security`; `src/web/ui/kit.ts` (new) becomes kit (PR 4a). Everything else falls under an existing pattern.
- **Floor:** `.kit/floor.json` names `src/core/shared/can.test.ts`, `src/shared/permissions.test.ts`, `db/tests/security.sql`, `db/tests/invarianten.sql` and two files in `test/security/`: file and titles stay. PR 2 adds `db/tests/app/security.psql` and `db/tests/kit/tables.psql`, which `security.sql` runs, and PR 3 the two files of
  `test/security/app/` to `VLOER_EIGEN` in `scripts/kit/floor.mjs`, next to `test/security/resources.ts`, which stays. The titles that `.kit/floor.json` names in `test/security/` stay too. `scripts/kit/pr-merge.mjs` sees only `.sql` under `db/tests/` as a test file: add `.psql` (PR 2).
- **English conversion:** the part lists under `test/scripts/fixtures/english-conversion/` name most of these files (`comments/b`, `d`, `s`, `u`; `strings/d`, `p`, `q`, `s`, `w`). No listed file moves, so no `removed` row; run their part tests in every PR. The frozen generator
  input in `expand/deel-j/new-resource/` gets the new form of `permissions.ts` and its test (PR 1). In PR 3 the `kept` texts change along, in `strings/s.json` (messages of the suite and their tests) and in `strings/p.json` for the two generator tests: those with an old path (lines 6888 and 6978) and those with an old constant name
  (6845, 6860, 6924, 6990 and 7002). Only 6845 has a class that must stay in its file (`parsed-dutch`); an `other-track` entry whose text is gone may just go, and a new text gets an entry only if it still reads as Dutch. The new files `test/security/app/*.ts` and `join.ts` need no entry:
  the part tests read the files listed at the base commit, and the coverage check reads that commit (`test/scripts/helpers/english-part.ts`). The entry `eigenaar` for `resources.ts` stays, for the probe routes;
  `comments/s.json` stays, because `fixtures.ts` keeps naming security/AC-4 and AC-5, and `resources.ts` security/AC-16.
- **Generator:** `scripts/kit/new-resource.mjs` with `bestandsplan`, and `pnpm check:new-resource` (PR 1, PR 3). In PR 3 also its head comment and the line "Security suite: …" of the printed report, which name the old files. PR #1753 changes only `kitNamen` there.
- **Scripts that read a register:** `scripts/db-introspect.mjs`, `scripts/kit/code-map.mjs` and the message in `scripts/db/schema-source.mjs` (PR 1); `scripts/kit/catalogus-graph.ts` and `catalogus-source.ts` (PR 4a). `scripts/kit/feiten-secties.mjs` imports the joined
  table: no change.
- **Docs and skills:** `docs/gouden-pad.md` and `starter/docs/gouden-pad.md` (role step 3 and 5: grants, `ownRoles`, `mfaRoles` in PR 1, the security part in PR 3; function and probe rows in PR 2; examples in PR 4a), the skills `migration` (PR 2), `new-screen` and `new-component` (PR 4a),
  `.claude/rules/` where they mirror the rulebook and, in PR 2, the sentence in `.claude/rules/database.md:48` that sends every new function to `db/tests/functies.sql`; a changelog fragment per PR.
  PR 3 by place: `docs/gouden-pad.md` "New resource" step 2 and 3 and "Adding or removing a role" step 5 (`APP_ORACLE`, `APP_ROLE_GRANTS` with `app.use`, `APP_MFA_ROLES`); the same places in `starter/docs/gouden-pad.md`; the head comment of `test/scripts/english-comments-s.test.ts:12`, which names both old files as what the generator prints for; `docs/dod.md:24`, `AGENTS.md:47` (that file is at its limit of 9216 bytes: save the four extra bytes in the same line),
  `.claude/skills/spec/SKILL.md:100` (with the owner's approval); the paths in the specs `suite-volgt-contract` (design 2 and 7, suitecontract/AC-4, OV-5) and `security-suite`. `.claude/rules/`, `.claude/agents/` and `starter/AGENTS.md` do not name the files.
- **Spec account-module:** its PR 2 finds the kit table, grants, `overrideTexts` and `invalidAppLimits` in place; account-module/AC-32 then only adds the two account limits. Its services are spread into the app's own; its PR 5 makes `composeServer` refuse an own service under one of their names (OV-5 there).
  Its PR 1 makes `scripts/db/kit-tables.mjs`; whichever lands second makes AC-27 compare both lists.
- **Ticket 56:** the landing floor of an app names `src/shared/permissions.ts`, `db/tests/app/security.psql` (new), `db/tests/app/functions.psql` (new) and `test/security/app/`.
- **Parallel work, no dependency:** ticket 57 edits rule and skill files in `starter/`, ticket 63 adds a release script next to `scripts/kit/starter-assemble.mjs` (PR 4a edits that file). Whoever lands second resolves it.
- **Checks touched:** `test:db`, `check:snapshot`, `check:catalogus`, `check:new-resource`, `check:floor`, `pnpm ratchet`, `test/ui/bundle-budget.test.ts`.

- **PR 4a, `.kit/starter.json`:** a kit pattern for `src/web/ui/kit.ts` (new). `examples.tsx` falls under the seed pattern of `src/web/features/**`.
- **PR 4b, `.kit/starter.json`:** a kit pattern for `e2e/kit-shell.spec.ts` (new); in the `exclude` of the tree `e2e` the new template spec, `e2e/fixtures/app-thema-baseline.json`, `e2e/fixtures/app-thema/semantisch.css` and `button-radius.css`. The path exception in the manifest for the route that a generator test names follows its new name, `kit-probe-invoices.ts` (example). In both PRs the new tests in `test/scripts/` and `test/rails/` stay in the template. `docs/ui-kit-basics.md` names the new place of the moved tests.
- **PR 4a, docs by place:** `docs/gouden-pad.md` and `starter/docs/gouden-pad.md` step 9 and `docs/design-system-catalogue.md` (own component: `index.ts` and `examples.tsx`; kit component: `kit.ts`); the skills `new-component` (steps 2 and 4). `new-screen` (step 2) already names `index.ts` for a screen and stays as it is. The changelog fragment gives an app the steps: `index.ts` becomes the `export *` line plus its own exports, and add the empty `examples.tsx`. PR 4b: the result of the proof in `docs/plans/backlog/split-inventory.md`, and a changelog fragment.
- **Skills**, approved by the owner on 25 December 2026, in 4a: `.claude/skills/spec` (the line of PR 3), `new-component` and `new-screen` (which turned out right as it is); only file names and the place of an example change.
- **PR 4a, `index.ts` in other specs:** `src/web/ui/index.ts` becomes `src/web/ui/kit.ts` (new) in `stappenformulier.md:96` (AC-14), `csv-export.md:78` (AC-11), `relatieve-tijd.md:161` (AC-9), `text-link.md:45` (AC-5) and `semantische-tokens.md:339` (AC-21). Other specs that name `index.ts` stay true, because it passes every name on (AC-83).
- **PR 4b, moved tests in other specs:** `app-thema.md` AC-1, AC-14, AC-16 and AC-18 and `semantische-tokens.md` AC-6 get `e2e/app-thema-template.spec.ts` (new) as `Test:`; app-thema/AC-2 gets both files.
- **PR 4a, the security file in other specs:** four specs still send a new row to the old security file:

| Spec and line | Becomes |
|---|---|
| `english-conversion-identifiers.md:46` | "registers resources in `test/security/app/resources.ts`" |
| `guard-shrink.md:237` | "such as a new resource in `test/security/app/resources.ts`"; the decision itself stays |
| `bestandsopslag.md:24`, `:461` | `test/security/app/resources.ts` |
| `bestandsopslag.md:410` | "`test/security/app/resources.ts` with `APP_ROUTES` `POST /files` → …"; the samples in `APP_SAMPLES` |
| `beheeroverzichten.md:389` | "the five permissions in `APP_ORACLE`" |
| `beheeroverzichten.md:410` | "`test/security/app/resources.ts` (five routes in `APP_ROUTES`; …) and `test/security/app/oracle.ts` (`APP_ORACLE`)" |

- **English conversion, PR 4a:** run the part tests of `comments/b`, `h` and `t` and of `strings/h`, `o`, `t` and `v`. **PR 4b:** those of `comments/b`, `p` and `u` and of `strings/p` and `v`. Kept texts of changed titles, moved tests and renamed resources change along.

**Existing tests that change** (R-TEST-02). The PR names each one with this reason; any other changed assertion is a finding.

| Test | PR | What changes and why |
|---|---|---|
| `src/shared/permissions.test.ts` | 1 | the literal table becomes kit part, own part and own roles; every outcome stays |
| `src/core/shared/can-roles.test.ts` | 1 | the exact list of names gets `design-system:read` (`admin`) |
| `test/rails/new-resource-oracle.test.ts` | 1, 3 | its parser reads `ownPermissions` instead of the argument (PR 1) and the oracle from the app part (PR 3) |
| `test/scripts/fixtures/english-conversion/expand/deel-j/golden.json` | 1, 3 | the frozen hash of a generated resource, because the generator writes into the new form of `src/shared/permissions.ts`; no other generated file differs. PR 3: the hash of the plan, because its declaration names the two files of the security app part |
| `src/web/features/design-system/toolbox.test.tsx` | 1 | reads the page title in force instead of a literal |
| `test/rails/new-resource-security.test.ts` | 3 | the printed changes name the files of the app part, in `APP_ROUTES` and `APP_RESOURCES`; `security_probes` and the probe lists are no longer in the changed file, so the assertions on them go |
| `test/rails/new-resource-oracle.test.ts`, `new-resource-security.test.ts` | 3 | they write their own app part, so they no longer lean on the rows of the repo (AC-80); AC-35 proves the changes on the real files |
| `test/security/actorsoorten.test.ts`, `test/security/routes.int.test.ts` | 3 | the text of the two role messages and, in the first, of the message for a permission outside the oracle |
| `test/security/ownership.int.test.ts`, `self.int.test.ts`, `sample-for.test.ts`, `sample-voor.test.ts` | 3 | the path and constant in the expected messages; titles stay. In the first two, five tests get literal routes, classes and resources (AC-79) |
| `test/scripts/starter-generator.test.ts` | 3 | `SECURITY_FILES` becomes the two app files, and their changes are applied too (AC-35) |
| `test/scripts/fixtures/english-conversion/strings/s.json`, `strings/p.json` | 3 | the kept texts with the old paths and old constant names |
| `db/tests/functies.sql`, `security.sql`, `schrijfbaarheid.sql`, `purge_expired.sql` | 2 | exact lists become the kit rows plus the registered app rows; new asserts on kit names and table names; the plan number; in `functies.sql` a blank reason no longer counts as a reason, also in a kit row |
| `test/scripts/pr-merge-vloer.test.ts`, `test/scripts/floor-files.test.ts` | 2, 3 | extra rows for the new floor files and the rename out of `.sql`; the second compares `VLOER_EIGEN` exactly |
| `test/scripts/starter-classes.test.ts` | 2 | rows for the new classes |
| `test/scripts/fixtures/english-conversion/strings/h.json` | 2 | one entry for the column name `tabel` that `check-policies.mjs` reads |
| `test/scripts/starter-classes.test.ts` | 3, 4a, 4b | the second list and the classes of AC-78 (PR 3); the first list loses the barrel, the second gets `examples.tsx`, and the classes of AC-88 (PR 4a); `errors.ts` in the second list and the classes of AC-93 (PR 4b) |
| `test/ui/barrel.test.ts`, `test/ui/typografie-en-layout.test.ts` (AC-10) | 4a | read the `export { … }` text from `src/web/ui/kit.ts` (new), because the app barrel passes the names on with `export *` |
| `src/web/features/design-system/wizard-example.test.tsx` (stappenformulier/AC-14) | 4a | the only import path it accepts becomes `#web/ui/kit.ts`: a kit screen no longer imports the app barrel |
| `csv-export-example.test.tsx`, `relative-time-examples.test.tsx` and `text-link-example.test.tsx` in `src/web/features/design-system/`, `src/web/ui/token-swatch.test.tsx`, `src/web/ui/type-sample.test.tsx` | 4a | they import from `kit.ts`, so the title of one test each, and the message in the last two, name `src/web/ui/kit.ts` (new) instead of `src/web/ui/index.ts`; the other assertions stay. AC-83 keeps the proof that `index.ts` passes the names on |
| `src/web/features/design-system/toolbox.test.tsx` | 4a | AC-1 and AC-2 expect `Eigen onderdelen` as last tab when `appExamples` has entries; in the template the list is empty and the expectation is that of today |
| `src/web/copy/errors.test.ts`, `test/ui/public.test.ts`, `test/ui/typografie-en-layout.test.ts` | 4a | `expectAbsent` instead of a bare absence check, so the suppression goes (AC-87) |
| `src/web/copy/errors.test.ts` | 4b | an addition: `errorTexts.ALREADY_EXISTS` is `Dit bestaat al.` and `errorTexts.FORBIDDEN` is `Je hebt geen toegang tot deze pagina.`, because the e2e specs stop writing those texts |
| `src/web/routes.test.tsx` | 4b | an addition: the sign-in page after an expired session says `Je sessie is verlopen. Log opnieuw in.`, because `e2e/ui-ux-patterns.spec.ts` stops writing that text |
| `test/rails/new-resource*.test.ts` | 4b | only the resource names (AC-92), in the nine files that ship; in `new-resource-anker.test.ts` the absence of `notities` becomes that of both written forms of the new name |
| `test/setup/metrics-watch.test.ts` | 4b | found by the end proof: the test on a refusal of the role gate moves unchanged to `test/setup/metrics-watch-template.test.ts`, which does not ship, because an app has no `rails/hooks/` |
| `src/web/lib/session-roles.test.ts`, `src/web/dev/role-switcher-roles.test.tsx` | 4b | found by the end proof: with a role of its own the app had to change them. They build the test registry themselves, and the second also mocks the permissions; every expectation stays |
| `e2e/compound-input-controls.spec.ts` | 4b | found by the end proof: height and width of 44 px become at least 44 px, and the gap of 8 px becomes the gap of the row, because an app sets its own density; field and button stay equally high and on one line. The 44 px of the template stay measured in `app-thema-template.spec.ts` |
| `test/scripts/fixtures/english-conversion/comments/u.json`, `strings/p.json` | 4b | the moved AC ids on the new spec file; six kept texts with the new names |
| the files in `e2e/` of the table under "PR 4: kit tests per file" | 4b | as that table says; moved tests keep title and expectation. `e2e/shell.spec.ts` and `e2e/offline-en-print.spec.ts` stay as they are, seed |

### Text for the rulebook

Lands in `docs/framework.md` and, where mirrored, `.claude/rules/`, only with the PR named (R-DOC-10). The marker "(new)" is not part of the text.

- **PR 1, R-ARCH-02:** after `src/shared/{permissions,roles,errors,limits,ids,audit}.ts` add "; a duplicate key is an error except for a text"
- **PR 1, R-ARCH-03:** add "kit permissions for it through the grants of `definePermissions`, never for `user` or `admin`, and one that only `beheer` roles have only for a role with `beheer`"; "core names no role names" becomes "core names no role names but the two fixed ones" (0092, 0124)
- **PR 1, R-ARCH-10:** `permissions` joins the modules of `src/core/shared/`
- **PR 1, R-CODE-05:** after `db/ids.json` add "(kit columns: `scripts/db/kit-ids.json` (new))"
- **PR 1, R-WEB-05:** the base error texts and the texts of kit screens are in `src/core/web/copy`; an app overrides them through `overrideTexts` in `src/web/copy`
- **PR 2, R-DB-11:** after `db/tests/functies.sql` add ", own functions of an app in `db/tests/app/functions.psql` (new)"
- **PR 3, R-TEST-04:** "a new resource is in `test/security/resources.ts`" becomes "a new resource is in `test/security/app/resources.ts`"; the same words in the mirrors `AGENTS.md` and `docs/dod.md`
- **PR 4a, R-UI-02:** add "kit components through `src/web/ui/kit.ts` (new), own ones in `src/web/ui/index.ts`"
- **PR 4a, R-UI-07:** "public components in `src/web/ui/index.ts`" becomes "public components of the kit in `src/web/ui/kit.ts` (new), own ones in `src/web/ui/index.ts` with their example in `src/web/features/app-examples/examples.tsx` (new)"; both rules also in the mirror `.claude/rules/web.md`

## Out of scope

- The rows, texts and tests of the account code (tickets 53 and 54) and the kit part of contracts, routes and services that come with them.
- `.kit/owned.json`, `check:kit` and the landing floor (55, 56).
- In PR 3: generator tests that use the name `invoices` on a copy of the app's own `src/shared/permissions.ts`. In an app with a resource `invoices` the generator refuses that name, so they are red there, today already and apart from the security part. PR 4b solves it, because its end proof adds a resource; until then the proof uses another name.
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
- PR 3: stubs are `join.ts` with functions that throw "not built" and the two app files with empty constants; `fixtures.ts` and `resources.ts` stay as they are until the build. AC-31, AC-34, AC-70 and AC-74 are guards that are green from the start (AC-34 and AC-74 on the stubs); the tester reports them as such. `fixtures.ts` reads `APP_ORIGIN` at load, so a test that needs it stubs
  the variable and imports dynamically, as `sample-voor.test.ts` does; `vi.mock` is forbidden in `test/security/` (security/AC-14), so AC-75 reads the source. The CI job of `test:db` shows the suite green with the same number of cases in `routes.int.test.ts` and `ownership.int.test.ts` as on `main`; both numbers go in the PR.
  `test/scripts/ci-cause.test.ts`, `early-tests-forms.ts` and `guard-shrink.test.ts` name the old path in frozen or fake input: they stay.
  The review package will report `DROP` for `test/security/resources.ts` (`scripts/kit/guard-shrink.mjs`), because the files rows leave that file. That is expected; AC-31 proves that no row is lost.
- PR 4a: stubs are `kit.ts` with `export {}`, `app-example.ts` with a function that throws "not built", an empty `examples.tsx`, and `hiddenKitNames` and `kitExports` that throw; `index.ts` and `vakken.ts` stay as they are until the build. The catalogue tests write their own small source tree, as `test/rails/catalogus.test.ts` does; AC-39 and AC-84 replace `examples.tsx` with `vi.mock`, as `own-texts.test.tsx` does with the texts.
  AC-86 is red on the stub and green after the build. For AC-83 the tester shows red with the empty `kit.ts`.
- PR 4b: AC-41, AC-89 and AC-91 are guards that are green from the start; the tester reports them as such. AC-92 is red before the build with 42 tests in 9 files (the tester counted them). AC-43 has no red state in the product: the tester shows it can fail by taking the skip link out of the shell in a local run or a temporary commit.
- PR 4b, moved e2e tests: the CI job shows the same number of e2e tests as on `main`, plus those of `kit-shell.spec.ts`; both numbers go in the PR.
- **End proof, PR 4b:** the steps under "PR 4: end proof", after the build and before the final review.

## Open questions

- **OV-1** — The fixed texts of the base components (`uiTexts`: "Laden…", "Opnieuw proberen") are in core and no app can change them today. Overridable too? Recommendation: no, not in this ticket; they are not in the table of §4, and it needs a context in some twenty components. A wish comes in as a lesson.
- **OV-2** — `eslint-suppressions.json` is a kit file, but after AC-40 it still has entries for seed files. An app that cleans up such a file may have to drop its entry in a kit file. Recommendation: in PR 4a solve the violations in the seed files outside the account code, so no entry is left for them; those of the account code go with 53 and 54. Checked: four assertions in three files, so it does not make the PR too large.
- **OV-3 ✅ decided** — `better_auth_allowlist` gets no app part; an app that needs more access to the login tables sends a lesson: owner, 24 December 2026.
- **OV-4 ✅ decided** — four PRs in this order, all ultra and landed by the owner: owner, 24 December 2026. The fourth is cut in two by OV-5; order, route and landing stay.
- **OV-5 ✅ decided** — PR 4 becomes two PRs: 4a "web" (some 70 files, most with one changed import or line, 700 lines) and then 4b "kit tests and end proof" (some 35 files, 800 lines); both sizes are estimates. 4b needs the own component of 4a for its proof, and each is green on its own. Chosen by the coordinator on the architect's recommendation; the owner decides by landing.
- **OV-6 ✅ decided** — Where does the end proof run? Chosen by the main session, because the step is undone before the review and the owner lands the PR: in the CI of the PR, with a temporary commit that changes three scripts in `package.json` and is reverted. The other way, a branch in app-starter with its own CI, is closer to a real app but makes the proof app public and needs a push there.
