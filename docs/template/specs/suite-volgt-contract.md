---
status: approved
namespace: suitecontract
---

# Security suite follows the contract of the resource

## Goal

The security suite (spec `security-suite`) derives its expectation from the contract of a resource (route contract and
database catalog), so that a resource from `pnpm new:resource` passes the suite without manual work outside the declaration, and
generator and suite can no longer drift apart. Resolves lessons #656, #657 and #681, plus the same drift in the
permission oracle.

Extension (#719, review finding C-2, Ontwerp 7): the actor kinds of the suite follow the role registry
(`src/shared/roles.ts`, spec `rollenregister`, ADR 0092), so that an app with an extra role does not change the generic suite. Only
the permission oracle and the list of management roles (`MFA_ROLLEN`) stay by hand, independent of the implementation.

### Starting point (main `11ffbd8`, read, not run)

| Ticket | What happens now | File:line |
|---|---|---|
| #656 | The suite always sends `limit: 1` and, with two rows per user, demands a second page. A generated list comes from `defineListSearch`, strict without `limit`: 400 `VALIDATION`, "check aborted", and with that AC-9 and AC-10 drop out for the whole resource. Without `limit` it does not fit either: the fixed page size is 25, two rows give one page. The self-test notices nothing, because the probe list has its own `limit`. | `test/security/controles.ts:400`, `:438`; `src/core/shared/list-search.ts:113-127`; `scripts/kit/new-resource.mjs:26`; `test/security/probe-eigenaar.ts:88` |
| #657 | AC-8 on the database demands for every owner table a non-empty `sample.update` with a column on which B has UPDATE privilege, even if the resource is not editable. The migration template gives no update grant on purpose. If `sample.update` is missing, the check stops before the select and delete trial. The API side already skips update without an update route. | `controles.ts:153-160`, `:116-134`, `:465`, `:544`; `scripts/kit/templates/migratie.sql.tmpl:15-18` |
| #681 | AC-5 calls the handler of every admin GET with `adminMfa` and demands 200, while the spec only promises refusals and for `adminMfa` only "not `MFA_REQUIRED`". An unknown id (404) or a route not yet built (501) makes AC-5 red. A generated resource with `--rollen user,admin` hits this right away. `routeSamples` does not help: `routes.int.test.ts` calls `sampleFor`, not `sampleVoor`. | `test/security/routes.int.test.ts:160-171`, `:30`; `docs/template/specs/security-suite.md:110-111`, `:162`, `:182`; `test/security/resources.ts:83-87` |
| (no ticket) | `new:resource` adds `<naam>:read`/`<naam>:write` to `permissions.ts`, but prints no line for `PERMISSIE_ORACLE`: security/AC-4 ("the oracle has exactly the keys of `permissions.names`") turns red. | `scripts/kit/new-resource.mjs:269-295`; `test/security/fixtures.ts:33-41`; `test/security/routes.int.test.ts:114-116` |

Starting point for Ontwerp 7 (main `1113a2a5`, read, not run):

| Ticket | What happens now | File:line |
|---|---|---|
| #719, C-2 | security/AC-4 demands that `roles.names` is exactly `['admin', 'user']`; an app with a third role is red with "een nieuwe rol vraagt een actorsoort" and must adjust the suite by hand. | `test/security/routes.int.test.ts:121-123` |
| #719, C-2 | `ActorSoort` is a fixed list; `verwachteUitkomst` maps every kind that is not `user` to `admin`, and the MFA requirement hangs on the name `admin`, not on `beheer`. | `test/security/fixtures.ts:43`, `:53-66`, `:78-80` |
| #719, C-2 | `maak` makes an `admin` account of every kind that is not `zonderRol` or `user`; `A`/`B` make a `user` account for every role that is not `admin`, so `resources.ts` with `rol: 'planner'` silently tests with `user`. `account()` only takes `'user' \| 'admin'`. | `test/security/fixtures.ts:321-327`, `:391-399`; `test/api/account-harness.ts:66` |
| #719, C-2 | AC-4 only runs `user` and `zonderRol`; AC-5 only routes whose permission `admin` has. A management role of the app gets no MFA refusal, an ordinary role no FORBIDDEN trial. | `test/security/routes.int.test.ts:127`, `:147-173` |
| #719 | The golden path names "een actorsoort in `test/security/fixtures.ts`" as a step for a new role. | `docs/gouden-pad.md:133-134` |

No CI job runs generator output through the suite: `check:new-resource` only runs `gate:fast` and does not apply the declaration
(`scripts/kit/check-new-resource.mjs:5`, `:36-39`). That is why the evidence comes from a probe in generator form (AC-10).

## Roles and who sees what

No change for end users. The suite uses the same fixtures as spec `security-suite` (A, B, `adminMfa`,
`adminZonderMfa`, `zonderRol`, expired, no session). A list with `pageSize` accepts `limit` for every role that has the
list permission; that gives nobody more rows than the fixed page size.

With Ontwerp 7 the actor kinds come from the registry: per role outside `MFA_ROLLEN` one kind with the role name (`user`), per management role
`<rol>Mfa` and `<rol>ZonderMfa` (`adminMfa`, `adminZonderMfa`), plus `zonderRol` and `geenSessie`. In the template those are exactly
the five kinds of today.

## Data changes (with grants)

n/a — no migration or table in `db/migrations/`; the probe resource in generator form exists only in the test, see Ontwerp.

## Routes and error codes

n/a — no new route, permission or error code; `pageSize` in `defineListSearch` is under Ontwerp.

## Integration

n/a — no external service.

## Copy the shape of

n/a — the shape this spec takes over is under Reuse and UX, "Technique we reuse".

## Ontwerp

### 1. `pageSize` in the list contract (#656, core)

- `defineListSearch` gets an optional `pageSize` in the config. With `pageSize` the API schema gets the field
  `limit: z.coerce.number().int().min(1).max(pageSize).default(pageSize)`; without `pageSize` the schema stays as it is now (no
  `limit`, a `limit` is an unknown field: `VALIDATION`). The web schema never gets `limit` (not in the URL).
- `pageSize` is an integer from 1 to `MAX_PAGE_SIZE`; otherwise `defineListSearch` throws on load, as with `cursorKeys`.
  `limit` becomes a reserved name: a filter with that name throws, like `q`, `sort` and `cursor`.
- `ListSearch` returns `pageSize` (or `undefined`), so that the handler and tests read the same value.
- The accounts list passes no `pageSize` and does not change (`src/core/shared/account/contracts.ts`).

### 2. Generator (#656, oracle)

- `scripts/kit/templates/contract.ts.tmpl` passes `pageSize: <NAAM>_PAGE_SIZE` (the constant the generator already writes into
  `src/shared/limits.ts`). `route.ts.tmpl` says in the comment that the list gives `input.limit` rows (plus one to
  see whether there are more), not the constant itself.
- `new:resource` prints, next to the two declarations for `test/security/app/resources.ts`, a third: the lines
  `'<naam>:read'` and `'<naam>:write'` with the roles from `--rollen` in `APP_ORACLE` (`test/security/app/oracle.ts`). Like
  the other printed changes, an exact, uniquely applicable Edit in `plan().declaratie`; the script does not write the file
  (spec `security-suite`, option a). If `test/security/app/oracle.ts` is missing, it prints nothing for that file, as
  now for `resources.ts` (`new-resource.mjs:347-348`).
- The printed `update` sample gets the comment that it is only needed with an update route or an update grant.
- The spec template (`spec.md.tmpl`) states, in the sentence about the fixed page size, that the list accepts `limit` up to that limit.
  The sentence with the API URL (`/api/__naam__?q=&sort=&cursor=`) stays verbatim.

### 3. List check of the suite (#656)

The suite reads the contract of the list route from the resource. `EigenaarOpzet` (`test/security/controles.ts`) gets for that
a mandatory field `routes` with the routes the sender works on (real registry: `routes` from `src/api/app.ts`; probe app: the
probe routes); the suite looks up the contract by the label of the list route. If the contract is missing, that is a problem.
The decision per field looks at that one field, not at the whole schema (another mandatory filter may not decide the
outcome):

- **The list schema accepts `limit`** (`Object.hasOwn(input.shape, 'limit')` and `input.shape.limit.safeParse(1)` succeeds): the
  suite sends `limit: 1` and, with more than one row of B, demands at least two pages, as now.
- **It does not accept `limit`**: the suite sends no `limit` and reports one problem with the name of resource and route:
  `<naam>: the list contract '<GET /pad>' has no limit; give defineListSearch a pageSize (spec suite-volgt-contract)`.
  Fail-closed: the resource is red with this reason, not with "check aborted" because of a 400.
- **Search:** the q variant only runs if the list schema has a field `q`. If it has `q`, but `input.shape.q` refuses
  the search term from the sample (e.g. longer than `MAX_SEARCH_LENGTH`), that is a problem with the name of the resource. Without
  `q` there is no search path to leak through; the variant is dropped.
- **Search term finds the fixture (#813):** a q variant only proves something if the term actually finds the row of A. The search term
  is the first text value of `sample.create` in declaration order; an empty or whitespace-only text does not count as a
  text value. If the list schema has `q` but `sample.create` has no text value, that is a problem that names `sample.create` and
  "no text value", not a silent skip. With a valid term the suite first requests the list of A with the same `q`
  (all pages); if the row that A made from `sample.create` is missing from it, that is a problem with resource, the term
  in quotes and `sample.create`, and the hint that the searched field must be the first text value. The
  check of B with `q` stays unchanged alongside it.

### 4. Update check on the database (#657)

Per owner table the suite establishes, under the same app role as B, whether there is UPDATE privilege on any column
(`has_any_column_privilege(<tabel>, 'UPDATE')`; also counts a table-wide grant). Three outcomes:

- **Privilege:** as now. The column comes from `sample.updateRij` if it exists, otherwise from `sample.update` (same pattern as
  `sample.rij` next to `sample.create`), so that an API field name that differs from the column name works. If that sample is missing, that is
  a problem, but the select and delete trial and the comparison of the row of A still run.
- **No privilege:** the suite does not demand `sample.update`, skips the update trial and reports that with the table name in the
  test output (a notice, not a problem). Stricter than now: as A and as B, `update <tabel> set id = id` (without where) fails
  with `42501`; any other outcome is a problem. Select and delete by B remain.
- **Cannot be established** (the catalog query gives an error or an unreadable answer): a problem
  `<tabel>: update privilege cannot be determined: <reden>`; never read as "no privilege".

Shape:

- Reading the catalog answer is a separate, exported function `updaterechtUit(tabel, poging)` in `controles.ts`, with
  as outcome `recht`, `geen-recht` or `onbekend` with the problem `<tabel>: update privilege cannot be determined: <reden>`. An
  error, an empty row, `null` or an answer that is not a boolean gives `onbekend`. The report takes that problem over
  verbatim; this way the whole path can be proven with a unit test, without making a catalog query fail.
- A new, exported `tabelEigenaarVerslag(spelers, resources)` returns `{ problemen, meldingen }`. The existing
  `tabelEigenaarProblemen` stays and returns `(await tabelEigenaarVerslag(...)).problemen`, so that the existing callers
  do not change. The test of AC-8 writes the notices to the test output (`console.info`).

### 5. MFA passage in AC-5 (#681)

- `adminZonderMfa` keeps getting `403 MFA_REQUIRED` on every admin route, without side effect (unchanged).
- `adminMfa` stays only on admin routes with `GET` (read-only transaction, `src/core/api/http/create-app.ts`). The requirement is
  an allowlist: good is only `200`, or `404` with code `NOT_FOUND`. Every other answer is red with status and code in the
  message, also `400 VALIDATION` and `429 RATE_LIMITED` (they come before the MFA check and so prove nothing), `401`, `403`
  and every `5xx`. The verdict is one exported function `mfaDoorgangProbleem(antwoord)` in `test/security/fixtures.ts` with
  its own unit tests; it returns `undefined` or the message.
- This is the only generic call that reaches the handler; spec `security-suite` names it as an exception to "only
  refusals". Evidence without a handler is not possible: `VALIDATION` comes before the MFA check.
- `sampleVoor(route, samples = routeSamples)` gets an optional samples map. `routes.int.test.ts` uses `sampleVoor` for every request
  and no longer imports `sampleFor`, so that a declared `routeSamples` line also applies to AC-2 to AC-7.

### 6. Probe in generator form (evidence)

A separate opener (`openGeneratorProbe` in `test/security/probe-eigenaar.ts`) builds, in its own rolled-back transaction, a
second probe resource from `scripts/kit/templates/migratie.sql.tmpl` (name `security_probes_gen`), with only
`grant insert (label)` (no update grant). The probe app has the routes the generator makes minus editing: a list with
a contract from `defineListSearch({ …, pageSize })` and a handler with `decodeListCursor` and `containsPattern`, create and
delete; no `PATCH` and no `GET /:id`. Classification and resources line are separate constants next to those of the first probe.
The existing opener (`openEigenaarProbe`), `probeRouteClassificatie`, `EIGENAAR_ROUTES` and `resources` do not change because of this,
so the existing tests about the first probe stay as they are. The second probe goes through the same check functions
(AC-8 to AC-11 of spec `security-suite`).

### 7. Actor kinds from the role registry (#719, C-2)

The roles of the actors come from the registry (`roles.names`), not from the name `admin`. What a role may do and which roles require MFA
is written by hand in the suite (no derivation from `permissions.ts`, `check()` or `roles.isBeheer`). Everything in
`test/security/fixtures.ts`, unless stated otherwise.

- **Management roles by hand.** `MFA_ROLLEN` next to `PERMISSIE_ORACLE` (in `test/security/fixtures.ts`: the kit rows,
  joined with the app part `test/security/app/oracle.ts`, spec `kit-and-app-parts`) names the management roles; `actorSoorten`, `verwachteUitkomst`, `beheerrollenMet` and `A`/`B` read the MFA requirement from it.
  `beheerVerschil(bron)` returns the roles where `register.isBeheer` and `MFA_ROLLEN` differ (in the order of
  `register.names`); a test next to the `appUseVerschil` test demands `[]`, with in the message
  `put '<rol>' in APP_MFA_ROLES if it counts as admin, otherwise not (test/security/app/oracle.ts)`.
- **Source.** `bron` is `{ register: Roles, oracle: Readonly<Record<string, readonly string[]>>, mfaRollen: readonly string[] }`,
  by default `{ register: roles, oracle: PERMISSIE_ORACLE, mfaRollen: MFA_ROLLEN }`; every function below takes it as an
  optional last argument.
- **Kinds.** A new, exported, pure function `actorSoorten(bron)` returns per kind
  `{ soort, rol, mfa }`, in this order: `{ soort: 'geenSessie', rol: null, mfa: false }`,
  `{ soort: 'zonderRol', rol: null, mfa: false }`, and per name from `register.names` (in that order): outside `mfaRollen` one kind
  `{ soort: <rol>, rol: <rol>, mfa: false }`; in `mfaRollen` first `{ soort: '<rol>Mfa', rol: <rol>, mfa: true }`, then
  `{ soort: '<rol>ZonderMfa', rol: <rol>, mfa: false }`. A role name matches `^[a-z][a-z0-9_]*$`, so no kind name with a
  capital letter (`geenSessie`, `zonderRol`, `…Mfa`, `…ZonderMfa`) can collide with a role name. `geenSessie` has no account.
- **Type.** `ActorSoort` becomes `string` (the registry is broadly typed). A kind that is not in `actorSoorten(bron)`
  makes `verwachteUitkomst`, `stuurAls` and `actor` throw with
  `unknown actor kind '<soort>' (not in actorSoorten of the role registry)`. `new:resource` adds its oracle lines to
  `APP_ORACLE` by name (`scripts/kit/new-resource.mjs`, `oracleInhoud`).
- **Verdict.** `verwachteUitkomst(soort, permissie, bron)` follows `can()`:
  an unknown permission throws (as now); `geenSessie` → `401 UNAUTHENTICATED`; `zonderRol` → `403 FORBIDDEN`; role not in
  `oracle[permissie]` → `403 FORBIDDEN`; role in `mfaRollen` and the kind has no MFA → `403 MFA_REQUIRED`; otherwise allowed.
  FORBIDDEN goes before MFA_REQUIRED, as in `src/core/shared/can.ts`.
- **Management roles per permission.** `adminHeeftPermissie` disappears; in its place comes `beheerrollenMet(permissie, bron)`: the
  roles from `oracle[permissie]` that are in `mfaRollen`, in the order of `register.names`.
- **Cases.** Two pure, exported functions decide which calls the suite makes, so that they can be tested without a database.
  They are generic over a minimal route (`R extends { contract: { method, path, permission } }`) and return that route,
  so that `routes.int.test.ts` gets the real `AppRoute` back:
  - `ac4Gevallen(routes, bron)`: every pair (kind, route) with a kind from `actorSoorten` except `geenSessie`, for which
    `verwachteUitkomst` gives `403 FORBIDDEN`. Allowed pairs and `MFA_REQUIRED` pairs fall outside it.
  - `ac5Gevallen(routes, bron)`: per route and per role from `beheerrollenMet(route.contract.permission)` the pair
    (`<rol>ZonderMfa`, route) with expectation `403 MFA_REQUIRED`, and for a `GET` route also (`<rol>Mfa`, route) for the
    MFA passage (`mfaDoorgangProbleem`, Ontwerp 5).
  `test/security/routes.int.test.ts` iterates AC-4 and AC-5 over these functions; the test of AC-1 counts for AC-5 the routes with at
  least one management role.
- **Accounts.** `maak(soort)` reads `{ rol, mfa }` from `actorSoorten`: `zonderRol` as now, otherwise `h.account(rol)` and with
  `mfa` then `h.enableTotp`. `A(rol: string = 'user')`/`B(rol: string = 'user')` choose the kind `<rol>Mfa` if the role is in
  `mfaRollen`, otherwise `<rol>`; a role outside the registry throws with the role name. `echteZender`
  (`test/security/controles.ts:404`) and `ResourceRegel.rol` (`test/security/resources.ts:22`) keep `Role`. `account()` in
  `test/api/account-harness.ts` takes any `string` as role (the database refuses an unknown role with `23503`).
  `createSecurityFixtures(bron)` gets the source as an optional argument; the API of the fixtures (`createAccountTestApp`) keeps
  using the real registry.
- **Oracle complete for `app.use`.** Core gives `app.use` to every role (`src/core/shared/can.ts`). A new, exported
  `appUseVerschil(bron)` returns the roles from `register.names` that are not in `oracle['app.use']`; the replacing test of
  `routes.int.test.ts:121-123` demands an empty list, with in the message
  `add '<rol>' to APP_ROLE_GRANTS['app.use'] and to every permission the role gets (test/security/app/oracle.ts)`. That way
  a forgotten oracle line fails before AC-4 reaches the handler of an `app.use` route.
- **What an app still does by hand.** The role in the oracle at `app.use` and at every permission it gets, and a management role
  in the MFA roles: `APP_ORACLE` or `APP_ROLE_GRANTS`, and `APP_MFA_ROLES`, in `test/security/app/oracle.ts` (spec
  kit-and-app-parts, PR 3); `PERMISSIE_ORACLE` and `MFA_ROLLEN` are the join. The golden path (`docs/gouden-pad.md`, "Adding or removing a role", step 5) says that instead of "een
  actorsoort".

## Reuse and UX

- Existing components: none; no screen.
- States per screen: n/a.
- All visible text verbatim: only test output, in Dutch; the new messages are verbatim above.
- Focus order and keyboard: n/a.
- Technique we reuse: `defineListSearch` and the list query helpers (`decodeListCursor`, `containsPattern` from
  `src/core/api/route/list-query.ts`) for the probe in generator form; the probe setup from `test/security/fixtures.ts`; the
  check functions in `test/security/controles.ts`. For Ontwerp 7: `defineRoles` and `Roles` from `src/core/shared/roles.ts`
  (a fake registry in unit tests), `account()` and `enableTotp()` from `test/api/account-harness.ts`, and `migratorPool` and
  `cleanupTestRoles(pool, ['suitetest_planner', 'suitetest_beheer'])` from `test/auth/role-register-harness.ts`, in `beforeAll`
  and `finally`.

## Acceptance criteria

- **suitecontract/AC-1** — Given `defineListSearch` with `pageSize: n`, when the API input is validated, then `limit` is
  accepted as text or number from 1 to `n`, without `limit` it equals `n`, and `0`, `n + 1`, `1.5` and `'abc'` give
  an error; the web schema has no `limit` and `ListSearch.pageSize` is `n`. Without `pageSize`, `limit` is an unknown field
  (error), as now, and `ListSearch.pageSize` is `undefined`. Test: `src/core/shared/list-search-page-size.test.ts`
- **suitecontract/AC-2** — Given a `pageSize` that is not an integer from 1 to `MAX_PAGE_SIZE`, or a filter with the name
  `limit`, when `defineListSearch` is called, then it throws with a message that names the cause. Test: `src/core/shared/list-search-page-size.test.ts`
- **suitecontract/AC-3** — Given `pnpm new:resource <naam>`, when the generated contract is loaded, then the
  list route accepts `limit` up to and including `<NAAM>_PAGE_SIZE` and refuses `<NAAM>_PAGE_SIZE + 1`, and the generated route names
  `input.limit`. Test: `test/rails/new-resource-contract-limit.test.ts`
- **suitecontract/AC-4** — Given `pnpm new:resource <naam> --rollen <rollen>` in a copy with `test/security/app/oracle.ts`,
  when the plan is made, then `plan().declaratie` contains a uniquely applicable change for `test/security/app/oracle.ts` that
  adds `'<naam>:read'` and `'<naam>:write'` with those roles to `APP_ORACLE`, and after applying it and
  writing `permissions.ts` the keys of the oracle equal those of the permission table. The script does not write
  `oracle.ts`; without `oracle.ts` in the copy the plan contains no change for it. Test: `test/rails/new-resource-oracle.test.ts`
- **suitecontract/AC-5** — Given a resource whose list contract accepts `limit`, when the suite checks the list of B,
  then it sends `limit: 1` and it is a problem if B with more than one row gets no second page. Given a
  list contract without `limit` (also if it has another mandatory field), then the suite sends no `limit` and the report contains
  the problem
  `<naam>: the list contract '<GET /pad>' has no limit; give defineListSearch a pageSize (spec suite-volgt-contract)` and
  no "check aborted". Given a setup without a contract for the list route, then that is a problem with the label. Test: `test/security/suite-contract.int.test.ts`
- **suitecontract/AC-6** — Given a list contract with `q`, when the suite checks the list of B, then the
  q variant runs; if `input.shape.q` refuses the search term from the sample, that is a problem with the name of the resource. Given a
  list contract without `q`, then the suite sends no `q`. Test: `test/security/suite-contract.int.test.ts`
- **suitecontract/AC-7** — Given an owner table with UPDATE privilege for the app role, when `tabelEigenaarVerslag` runs, then
  the column comes from `sample.updateRij` or otherwise `sample.update`; if both are missing, that is a problem and the select and
  delete trial of B and the comparison of the row of A still run (a broken select policy is in the same report). Test: `test/security/suite-contract.int.test.ts`
- **suitecontract/AC-8** — Given an owner table without UPDATE privilege for the app role, when `tabelEigenaarVerslag` runs,
  then `sample.update` is not needed, there is no problem about update privilege, `meldingen` contains a notice with the table name that the
  update trial was skipped, and `update <tabel> set id = id` fails as A and as B with `42501`; select and delete by B touch
  0 rows. `tabelEigenaarProblemen` gives the same problems as the report. Test: `test/security/suite-contract.int.test.ts`
- **suitecontract/AC-9** — Given a catalog answer about update privilege that is an error, has no row, is `null` or is not a
  boolean, when `updaterechtUit(tabel, poging)` reads it, then the outcome is `onbekend` with the problem
  `<tabel>: update privilege cannot be determined: <reden>`; `true` gives `recht` and `false` `geen-recht`. Test: `test/security/updaterecht.test.ts`
- **suitecontract/AC-10** — Given the probe in generator form (`openGeneratorProbe`: template table with only
  `grant insert (label)`, list from `defineListSearch` with `pageSize`, create and delete, no `PATCH` and no `GET /:id`), when
  `tabelEigenaarVerslag`, `spoofDbProblemen`, `eigenaarApiProblemen`, `spoofApiProblemen` and the classification check run on it,
  then there are no problems and `meldingen` contains the skipped update trial with the table name. Test: `test/security/suite-contract.int.test.ts`
- **suitecontract/AC-11** — Given the answer of `adminMfa` to an admin GET, when `mfaDoorgangProbleem` judges it,
  then only `200` or `404` with code `NOT_FOUND` is good; `400 VALIDATION`, `401 UNAUTHENTICATED`, `403 FORBIDDEN`,
  `403 MFA_REQUIRED`, `404` without code `NOT_FOUND`, `429 RATE_LIMITED`, `500` and `501` give a message with status and code.
  AC-5 of spec `security-suite` uses that function. Test: `test/security/mfa-doorgang.test.ts`
- **suitecontract/AC-12** — Given a samples map with a line for a route, when `sampleVoor(route, samples)` is
  called, then it returns that line; without a line the derived sample. `test/security/routes.int.test.ts` does not import
  `sampleFor` and gets every sample via `sampleVoor`. Test: `test/security/sample-voor.test.ts`
- **suitecontract/AC-13** — Given the fake registry `defineRoles({ planner: { beheer: false }, eigenaar:
  { beheer: true } })` with `mfaRollen` `['admin', 'eigenaar']`, when `actorSoorten` reads that source, then the kinds are
  exactly, in this order, `geenSessie`,
  `zonderRol`, `user`, `adminMfa`, `adminZonderMfa`, `planner`, `eigenaarMfa`, `eigenaarZonderMfa`, with `rol` and `mfa` as in
  Ontwerp 7. Given the frozen template source (a copy in the test of the registry `user`, `admin` with beheer,
  `mfaRollen` `['admin']` and the oracle as the template ships them; not the live `roles` and `MFA_ROLLEN`, so that an app with
  an extra role does not have to change this test), then they are exactly `geenSessie`, `zonderRol`, `user`, `adminMfa`,
  `adminZonderMfa`. With the live source every role from `roles.names` has at least one kind. Test: `test/security/actorsoorten.test.ts`
- **suitecontract/AC-14** — Given that fake registry and those `mfaRollen` and the fake oracle
  `{ 'app.use': ['user', 'admin', 'planner', 'eigenaar'], 'plan:read': ['planner'], 'eigen:beheer': ['eigenaar'] }`, when
  `verwachteUitkomst` judges, then `planner` on `plan:read` is allowed, `user` on `plan:read` `403 FORBIDDEN`,
  `eigenaarZonderMfa` on `eigen:beheer` `403 MFA_REQUIRED`, `eigenaarZonderMfa` on `plan:read` `403 FORBIDDEN` (not
  `MFA_REQUIRED`), `eigenaarMfa` on `eigen:beheer` allowed and `planner` on `app.use` allowed; the kind `bossMfa` and a
  permission outside the oracle throw with the message from Ontwerp 7 and the existing message respectively. Given the frozen template source
  (AC-13), then the outcome for every permission and each of the five kinds equals a table that the test contains by
  hand: `geenSessie` everywhere `401 UNAUTHENTICATED`, `zonderRol` everywhere `403 FORBIDDEN`, `user` allowed on `app.use`,
  `me:read` and `me:update` and otherwise `403 FORBIDDEN`, `adminMfa` allowed everywhere, `adminZonderMfa` everywhere `403 MFA_REQUIRED`. Test: `test/security/actorsoorten.test.ts`
- **suitecontract/AC-15** — Given four fake routes (`POST` with `app.use`, `GET` with `plan:read`, `GET` and
  `POST` with `eigen:beheer`) and the fake source of AC-14, when `ac4Gevallen` and `ac5Gevallen` run, then, compared as
  sorted sets of `(soort, routeLabel)`, `ac4Gevallen` contains exactly these pairs, each with `403 FORBIDDEN`: `zonderRol` on all four; on `plan:read` `user`, `adminMfa`,
  `adminZonderMfa`, `eigenaarMfa` and `eigenaarZonderMfa`; on both `eigen:beheer` routes `user`, `adminMfa`, `adminZonderMfa`
  and `planner`. `ac5Gevallen` contains exactly: `adminZonderMfa` and `eigenaarZonderMfa` on the `app.use` route and
  `eigenaarZonderMfa` on both `eigen:beheer` routes, each with `403 MFA_REQUIRED`, and `eigenaarMfa` on the `GET` route of
  `eigen:beheer` for the MFA passage. `beheerrollenMet('plan:read')` is empty, `beheerrollenMet('app.use')` is
  `['admin', 'eigenaar']`. Given the frozen template source (AC-13) and the routes from `src/api/app.ts` whose permission is in that frozen oracle,
  then the pairs (also as sorted
  sets) equal what `routes.int.test.ts` runs at `1113a2a5`: AC-4 (`user`, every route whose
  oracle entry does not name `user`) and (`zonderRol`, every route); AC-5 `adminZonderMfa` on every route whose oracle entry names `admin`
  and `adminMfa` on the `GET` routes among them. Test: `test/security/actorsoorten.test.ts`
- **suitecontract/AC-16** — Given the fake registry of AC-13 and an oracle in which `app.use` lacks `planner`,
  when `appUseVerschil` runs, then the outcome is `['planner']`; with `planner` and `eigenaar` in it `[]`. With `eigenaar` as a
  management role in the registry but not in `MFA_ROLLEN`, `beheerVerschil` is `['eigenaar']`; with `mfaRollen`
  `['admin', 'eigenaar', 'planner']` `['planner']`; with `['admin', 'eigenaar']` `[]`. With the real source both are `[]`.
  `test/security/routes.int.test.ts` no longer contains `['admin', 'user']` and `['user', 'zonderRol']`; AC-4 and AC-5 iterate over
  `ac4Gevallen` and `ac5Gevallen`. Test: `test/security/actorsoorten.test.ts`
- **suitecontract/AC-17** — Given the test roles `suitetest_planner` (no beheer) and `suitetest_beheer`
  (beheer), committed via `app.register_role`, and a fake source with the same flags and `mfaRollen` `['admin',
  'suitetest_beheer']`, when `createSecurityFixtures(bron)` makes actors, then `actor('suitetest_planner', 'lezen')` has an account with role `suitetest_planner` in `public.user_roles` and
  a session with `session_strength = 'password'`, `A('suitetest_beheer')` and `B('suitetest_beheer')` two different accounts
  with role `suitetest_beheer` and `session_strength = 'mfa'`, and `actor('suitetest_beheerZonderMfa', 'lezen')` role
  `suitetest_beheer` with `password`. `A('boss')` throws with the role name. Afterwards (`cleanupTestRoles` in `finally`) the test roles are no longer in
  `app.roles`. Test: `test/security/actorsoorten.int.test.ts`
- **suitecontract/AC-18** — Given a list contract with `q` and a `sample.create` without a text value,
  when the suite checks the list, then the report contains a problem that starts with `<naam>: `, names `sample.create` and
  "no text value", and no "check aborted"; a `sample.create` whose only text is whitespace only gives
  the same problem. Given a list with `q` that accepts the search term from the sample but does not find the row of A with it,
  then the report contains a problem that starts with `<naam>: `, names `sample.create` and contains the search term in single
  quotes, while B still requests the list with that `q`. Given a list that finds the row of A with the term,
  then A requests the list with that `q` and there is no problem.
  Test: `test/security/suite-contract.int.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| List with `pageSize`, client sends no `limit` | `limit` = `pageSize`; the web page does not change | n/a |
| `limit` as query text (`?limit=1`) | `coerce` turns it into a number; outside 1..`pageSize` is an error | `VALIDATION` |
| Hand-written list with its own `limit` (like the first probe) | Counts as "accepts `limit`"; the suite does not ask where the field comes from | n/a |
| Owner table with UPDATE privilege but without an update route | The database check runs the update trial (the privilege exists); the API check skips update (no route) | n/a |
| Update route without UPDATE privilege (generated PATCH, no grant yet) | AC-8 skips the update trial; the API check of AC-10 demands that a valid update gives 200 and is therefore red until there is a grant or the route is gone | n/a |
| Admin GET with `:id` and unknown sample id | `404 NOT_FOUND` is good for AC-5 | `NOT_FOUND` |
| `404 NOT_FOUND` from the router instead of the handler | Indistinguishable, but the suite only sends paths from the registry | n/a |
| Generated admin GET, handler not yet built | `501` is red for AC-5, just as the rest of the suite is red until the resource is built | `NOT_IMPLEMENTED` |
| `adminMfa` over its rate budget, or an invalid sample | `429` or `400` is red for AC-5: the MFA check was not reached | `RATE_LIMITED`, `VALIDATION` |
| Second management role of an app (flag `beheer`) | Ontwerp 7: after the line in `APP_MFA_ROLES`, kinds `<rol>Mfa` and `<rol>ZonderMfa`; AC-5 runs for every management role the oracle names at the permission | `MFA_REQUIRED` |
| `beheer` in the registry and `MFA_ROLLEN` diverge | `beheerVerschil` is red with the role name | n/a |
| New role in the registry, not in the oracle | `appUseVerschil` is red with the role name; on the other permissions AC-4 expects `FORBIDDEN`, so if `permissions.ts` gives the role more than the oracle, AC-4 is red | `FORBIDDEN` |
| Oracle or `MFA_ROLLEN` names a role that is not in the registry | Type error (`satisfies … Role[]`), as now for the oracle; for the rows of the app part the join also throws at load, with the role name | n/a |
| Role without any permission except `app.use` | One kind; AC-4 expects `FORBIDDEN` on every other route | `FORBIDDEN` |
| Management role without MFA on a permission the role does not have | `FORBIDDEN`, not `MFA_REQUIRED` (order of `can()`); falls under AC-4, not AC-5 | `FORBIDDEN` |
| `resources.ts` with `rol: '<beheerrol>'` | `A`/`B` with MFA, as now for `admin` | n/a |
| `resources.ts` with a role outside the registry | `A`/`B` throw with the role name (was: silently a `user` account) | n/a |
| Role in the registry, not in `app.roles` | `account()` fails with `23503`; `test/auth/roles-register.int.test.ts` already guards that | n/a |
| List with `q`, `sample.create` without a (non-empty) text value | Problem with `sample.create` and "no text value"; the q variant does not run (#813) | n/a |
| List with `q`, first text value lies outside the searched field | A does not find its row: problem with term and `sample.create`; put the searched field first in `sample.create` (#813) | n/a |

## Also affects

Risk work (security suite): tester first, developer, reviewer before the push (framework §8).

- `src/core/shared/list-search.ts` and its tests (core, gate; owner approval given on 2026-11-15).
- `scripts/kit/new-resource.mjs`, `scripts/kit/templates/contract.ts.tmpl`, `route.ts.tmpl`, `spec.md.tmpl` (`scripts/**`,
  `voorReview`).
- `test/security/**`: `controles.ts` (`EigenaarOpzet.routes`, `updaterechtUit`, `tabelEigenaarVerslag`, list check),
  `fixtures.ts` (`mfaDoorgangProbleem`), `resources.ts` (`sample.updateRij`, `sampleVoor` with samples map, comment about
  `sample.update`), `probe-eigenaar.ts` (`opzet` fills `routes`, `openGeneratorProbe`).
- #813: `test/security/controles.ts` (`zoekVariant`, `lijstProblemen`), the comment at `sample.create` in
  `test/security/resources.ts` and the INVULLEN text for `sample.create` in `scripts/kit/new-resource.mjs` (`voorReview`): for
  a list with `q` the first text value is the search term and must find the row. A changelog fragment with "When updating"
  in `docs/template-changelog.d/`, because an app with such a list notices it.
- Existing tests the main session converts, with the reason in the PR (R-TEST-02):
  - `test/security/routes.int.test.ts`: AC-5 with `adminMfa` via `mfaDoorgangProbleem` instead of `toBe(200)`; `sampleVoor`
    instead of `sampleFor`; the header comment names the exception.
  - `test/security/ownership.int.test.ts:98-103`: the hand-built setup for the real registry gets `routes`.
  - `test/rails/new-resource-lijst.test.ts:146-148`: the worktree gets `src/shared/limits.ts`, otherwise the generated
    contract no longer loads; the expected list input gets `limit`.
  - `test/rails/new-resource-security.test.ts` and `test/rails/new-resource.test.ts`: only if the dry-run report or the
    file plan shows the third printed change.
  - Every self-test that pins the old message `sample.update ontbreekt of is leeg`.
- Docs: spec `security-suite` (AC-5, AC-8, AC-9, the exception to "only refusals", the row AC-5 in Edge cases,
  `sample.updateRij`; in addition a separate correction: `ROLES` comes from `src/shared/roles.ts`), spec `lijstpagina` (`pageSize`),
  `docs/gouden-pad.md` (the printed oracle line), `docs/template-changelog.md` under `[Unreleased]`.

Ontwerp 7 (#719, C-2), also risk work (security suite): tester first, developer, reviewer before the push.

- `test/security/fixtures.ts`: `actorSoorten`, `ActorSoort` as `string` (the line `export type ActorSoort` was the anchor of
  `new:resource` until spec kit-and-app-parts, PR 3), `MFA_ROLLEN`, `verwachteUitkomst` with `bron`, `beheerrollenMet` instead of `adminHeeftPermissie`,
  `ac4Gevallen`, `ac5Gevallen`, `appUseVerschil`, `beheerVerschil`, `maak`/`A`/`B` from the source, `createSecurityFixtures(bron)`.
- `test/api/account-harness.ts`: `account()` takes any role name (no other behavior for `user` and `admin`).
- Affected but unchanged: `test/security/controles.ts` (`echteZender` keeps `rol: Role`) and `test/security/resources.ts`
  (`ResourceRegel.rol` keeps `Role`).
- Existing tests the main session converts, with the reason in the PR (R-TEST-02):
  - `test/security/routes.int.test.ts`: the test on `['admin', 'user']` (`:121-123`) becomes the `appUseVerschil` and
    `beheerVerschil` test; AC-4 and AC-5
    iterate over `ac4Gevallen`/`ac5Gevallen`; the AC-5 test names name the kind (`%s on %s`) instead of a fixed `adminZonderMfa`
    and `adminMfa`; AC-1 and AC-7 count with `beheerrollenMet`. The expectations for `user` and `admin` stay the same
    (suitecontract/AC-15).
  - `test/rails/new-resource-oracle.test.ts` (suitecontract/AC-4) stays green unchanged; only if the anchor shifts, with
    the reason in the PR.
- No migration, no new table, no grant: `check:migrations`, `check:secdef` and `test/security/resources.ts` not affected.
  AC-17 commits test roles via the existing `app.register_role` (as `app_migrator`) and cleans them up idempotently with
  `cleanupTestRoles` (Reuse). No new permission, so no permission test per forbidden role.
- Docs: spec `security-suite` (the fixture table under "Roles and who sees what" names the kinds from the registry; AC-4 and AC-5
  say "a management role" instead of `admin`; the row `docs/template/specs/security-suite.md:188` ("the role matrix iterates over
  `ROLES` … without change") is rewritten: kinds from `roles.names`, the role by hand in the oracle and, as a
  management role, in the MFA roles), `docs/gouden-pad.md` ("Adding or removing a role", step 5: the role in the oracle at
  `app.use` and at every permission it gets, a management role also in the MFA roles; no actor kind any more; since spec
  kit-and-app-parts, PR 3, in `test/security/app/oracle.ts`),
  `docs/template-changelog.md` under `[Unreleased]` (by the main session).

## Out of scope

- Extending `check:new-resource` with `test:db` or applying the declaration (CI change; the evidence comes from AC-10).
- A generator flag for a resource without editing; the developer removes the `PATCH` route by hand.
- Deriving the oracle from `permissions.ts` or `check()`, or `MFA_ROLLEN` from `roles.isBeheer`: they stay by hand, otherwise
  the suite tests the implementation with itself.
- Permissions granted: the suite only calls refusals. If the oracle names a role as allowed but `permissions.ts` refuses it,
  the suite does not see that; for `user` and `admin` `src/shared/permissions.test.ts` covers it, for an app role the test per
  forbidden role.
- Moving the oracle to its own data file (see OV-5).
- More than one role per account: the registry knows one role per account.
- The docs gap around `parseInput` (`{ ...body, ...params }`) from #656.

## Test plan

1. Unit (tester): `src/core/shared/list-search-page-size.test.ts` (AC-1, AC-2); `test/rails/new-resource-contract-limit.test.ts`
   (AC-3, loads the generated contract like `test/rails/new-resource-lijst.test.ts`); `test/rails/new-resource-oracle.test.ts`
   (AC-4); `test/security/mfa-doorgang.test.ts` (AC-11); `test/security/updaterecht.test.ts` (AC-9, `updaterechtUit`);
   `test/security/sample-voor.test.ts` (AC-12, samples map and the shape test on `routes.int.test.ts`).
2. Integration in `pnpm test:db` (tester): `test/security/suite-contract.int.test.ts` for AC-5 to AC-8 and AC-10, with probe variants: a list without `limit`, a list without `q`, the first probe with and without
   update grant and without `sample.update`, and the probe in generator form.
3. The tester and the developer put their report in `test/security/verslag-suite-contract.md` (withdrawn) (test path; the main session removes it
   before the PR).
4. Ontwerp 7, without a third role in the template. The evidence that an extra role does not affect the suite comes from pure functions with a
   fake source (`defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true } })`, fake oracle, `mfaRollen`) and fake routes; the
   real registry stays `user` and `admin`.
   - Unit (tester): `test/security/actorsoorten.test.ts` (AC-13 to AC-16: `actorSoorten`, `verwachteUitkomst`,
     `beheerrollenMet`, `ac4Gevallen`, `ac5Gevallen`, `appUseVerschil`, `beheerVerschil`, each time with fake source and real source,
     plus the shape test on `routes.int.test.ts`). A fake route has only `contract.method`, `contract.path` and
     `contract.permission`.
   - Integration in `pnpm test:db` (tester): `test/security/actorsoorten.int.test.ts` (AC-17): the only place with a real third
     role, committed and cleaned up with `cleanupTestRoles`; names with prefix `suitetest_`, so that they do not
     collide with `planner`, `eigenaar` and `toezicht` from those tests.
   - `test/security/routes.int.test.ts` and `owner-actors.int.test.ts` stay green in the runner (`routes.int.test.ts` now iterates over `ac4Gevallen` and `ac5Gevallen`): that is the evidence
     that the expectations for `user` and `admin` stay the same, next to the comparison with `1113a2a5` in AC-15.
5. Local: `pnpm exec tsc -b --noEmit`, `pnpm test:unit`, `pnpm ratchet`, `pnpm check:roadmap`, `pnpm format:check`, the
   secret scanner. `pnpm test:db` only runs in the runner; the branch changes a script the host executes, so the evidence
   comes from the CI of the PR.

## Open questions

- **OV-1 ✅ decided** — #656: `pageSize` in `defineListSearch` (core), the generator passes it, the suite reads the contract
  (owner, 2026-11-15). Rejected: only the suite (cursor check is dropped), only the generator (detour around `.overwrite`).
- **OV-2 ✅ decided** — #681: AC-5 stays one read call with `adminMfa`; good is only `200` or `404 NOT_FOUND` (allowlist,
  owner 2026-11-15, after the spec review: a denylist let `400` and `429` through without the MFA check being reached).
- **OV-3 ✅ decided** — #657: without UPDATE privilege skip the update trial with a notice, fail-closed catalog query (owner in
  #657), plus the stricter requirement `42501` for A and B (owner, 2026-11-15).
- **OV-4 ✅ decided** — The oracle line from the generator and the probe in generator form also belong in this PR (owner, 2026-11-15).
- **OV-5** — Does `PERMISSIE_ORACLE` stay in `test/security/fixtures.ts`, or does it move to its own data file
  (for example `test/security/oracle.ts` (example), like `resources.ts`), so that an app only changes data for a new role or resource
  and a template update of `fixtures.ts` does not clash with the oracle lines of the app? Moving also affects `new:resource`
  (`oracleInhoud`), suitecontract/AC-4 and the golden path. Recommendation: leave it in this step (smallest step from #719) and
  record the move as a separate lesson if an app actually clashes on it. Since spec `kit-and-app-parts` the app's oracle
  lines are in `test/security/app/oracle.ts`.
- **OV-6** — Does AC-17 do a real third role (committed in the shared test database), or does the unit evidence of AC-13 to
  AC-16 suffice? Without AC-17 nothing proves that `maak`, `A` and `B` make the account with the right role and session strength. Recommendation:
  keep AC-17, with `cleanupTestRoles` from `test/auth/role-register-harness.ts`.
- **OV-7 ✅ decided** — The MFA requirement does not come from `roles.isBeheer` but from `MFA_ROLLEN` by hand, guarded by
  `beheerVerschil` (owner, 2026-11-19).
