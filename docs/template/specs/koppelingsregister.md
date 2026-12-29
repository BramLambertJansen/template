---
status: approved # #531
namespace: koppelingsregister
model: opus
modelreden: new table and security definer functions, one more export in src/core/api/db (ADR 0062 point 2)
---

# Registry and switch per integration

Leave out no heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

The app registers every integration once (name, hosts, traits) and an admin with MFA or the script switches it on or off;
off gives `UPSTREAM_UNAVAILABLE` without a network call (ADR 0077 points 2, 5 and 7; ST-15, building block M0). No new ADR:
registry, switch and the read in the first `withUser` were decided in 0077; this is the decision PR for the migration (point 10).

## Roles and who sees what

A user sees only the error code. Read: every actor, as a boolean per name. Set: admin with MFA, or `app_migrator`
without an actor (script, OV-7); the screen comes in M7.

## Data changes (with grants)

One migration, shape of `one_time_use`:

- **`app.integration_switches`** (`name text primary key`, check `^[a-z][a-z0-9-]*$` and length ≤ 63, `enabled boolean not
null`, `updated_at timestamptz not null default now()`); no personal data. RLS on and `force`. Grants only
  `select, insert, update` to `app_definer`; `app_authenticated`, `api_user`, `auth_service` and `PUBLIC` nothing. Policies
  `integration_switches_definer_select`, `_insert`, `_update` (`to app_definer`, `true`); no delete.
- **`app.integration_enabled(p_name text) returns boolean`**: security definer, `stable`, `search_path = ''`, owner
  `app_definer`. Without `app.current_user_id()` 42501; then an invalid name (pattern or > 63) 22023. No row = `false`. Execute: `app_authenticated`. Catalog: `client`.
- **`app.set_integration_enabled(p_name text, p_enabled boolean)`**: security definer. Without access 42501: only
  `app.is_mfa_admin()`, or `session_user = 'app_migrator'` without an actor (shape of `app.assign_role`). Invalid name 22023. First
  `pg_advisory_xact_lock(pg_catalog.hashtext('app.integration_switches:' || p_name))`, then the current state (no row = `false`).
  Equal: write nothing, no row, no audit row. Otherwise an upsert with `updated_at` and in the same transaction an audit row
  `core.integration.enable` or `core.integration.disable`, target type `integration`, target ID the name, details `{}`. Execute:
  `app_authenticated`, `app_migrator` (OV-5). Catalog: `client`.
- **`app.retention`**: `('app.integration_switches', null, null, 'app', 'configuratie per koppeling, geen persoonsgegevens')`.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| — | no new route | — | existing: `UPSTREAM_UNAVAILABLE` 503 |

**Registry** (`src/core/api/integrations/`):

```ts
registerIntegrations(list: readonly IntegrationDef[]): Integrations; // bij opstart, gooit IntegrationConfigError
IntegrationDef = { name; hosts: readonly string[]; traits: { auth: 'none' | 'app-key' | 'app-oauth2' | 'on-behalf-of-user';
  direction: readonly ('read' | 'write' | 'callback')[]; cadence: readonly ('on-demand' | 'periodic' | 'push')[];
  sensitivity: 'normal' | 'personal-data' | 'money'; cost: 'free' | 'per-app' | 'per-user' | 'paid';
  source: 'partner' | 'app' | 'shared' } };
integrations.client(name, config: Omit<OutboundConfig, 'name' | 'hosts'>): IntegrationClient;
readSwitch(tx: Tx, name: string): Promise<SwitchReading>;
integrationClient.call(reading: SwitchReading, request: IntegrationRequest): Promise<OutboundResult>;
IntegrationRequest = Omit<OutboundRequest, 'path'> & { path: <literal type>; onlyReads?: true };
```

- **One source for hosts.** `name` and `hosts` live only in the registry. `createOutboundClient` moves to
  `src/core/api/outbound/create.ts`; dependency-cruiser refuses that module outside `^src/core/api/` (fixture in
  `test/rails/depcruise.test.ts`). `index.ts` keeps `guardWithUser`, the error classes and the types; `OutboundClient` does not change.
- **Startup** (`IntegrationConfigError`, the message names the name and the rule): duplicate name; name outside the pattern or longer than
  `INTEGRATION_NAME_MAX_LENGTH` (63, `limits.ts`); hosts according to `OutboundConfig`; missing or unknown trait; a value
  without a building block (OV-6). Allowed now: `auth` `none`, `app-key`; `direction` `read`; `cadence` `on-demand`; `sensitivity`
  `normal`, `money`; `cost` and `source` free. Every later build PR extends the list. Also `client` with an unknown name.
- **Environment.** After the name and before `OutboundConfig`, `client` refuses `config.appEnv` `local` or `test` with
  `IntegrationConfigError` when `APP_ENV` of the process is set and is not `local` or `test`; an unknown value also refuses. Unset or
  empty: no refusal here (unit tests; the server does not start without `APP_ENV`). `client` reads it each time it makes a client, through `readEnv` as an
  optional string, not as the enum, so that an unknown value gives this error; the message never contains the value.
  `registerIntegrations` reads no env.
- **Path.** `path` in `IntegrationRequest` is a literal type or a union of literals. A `string`, a template literal type with an open
  part, or a union with such a member does not compile; the visible way out is `unsafeCast`. Type only, in
  `src/core/api/integrations/types.ts`; `OutboundRequest` does not change.
- **App**: `src/api/integrations/index.ts` exports the registry (template: empty), without a side effect (no env);
  `buildApp` passes it as the option `integrations` to `createApp`, for spec partnerstap (M2) and the admin (M7).
- **Read** (OV-1). `readIntegrationSwitch(tx, name)` in `src/core/api/db/integration-switch.ts`, passed on via
  `index.ts` (shape of `createAuditFn`; own file so that the registry does not load the pool, depcruise `db-alleen-via-index` allows it) calls
  `app.integration_enabled`. `readSwitch` in the registry uses it, only under the marker (inside `withUser`;
  otherwise `OutboundUsageError`), and returns a `SwitchReading` (name, state, `performance.now()`). A reading is
  only valid if core made it: a module-private `WeakSet`, so `unsafeCast` does not work. That the app
  can call `readIntegrationSwitch` itself is harmless: `call` demands a `SwitchReading`.
- **Order in `IntegrationClient.call`**, each time without a call: 1) under the marker `OutboundForbiddenError`; 2) reading
  invalid, of another integration or older than `INTEGRATION_SWITCH_MAX_AGE_MS` (30 000, `limits.ts`) `OutboundUsageError`;
  3) direction (below) `OutboundUsageError`, no log line; 4) state off `UPSTREAM_UNAVAILABLE` with one log line `outcome: 'DISABLED'`, `attempt` 0, `status` null; first the client checks the
  path template like the ordinary client (same `OutboundUsageError`, no log line), so that this line never contains a query or secret. Then the ordinary client.
- **Direction.** Without `write` in `traits.direction`, `call` allows `GET` and `HEAD`, and `POST` only with `onlyReads: true` (a partner
  whose search is a `POST`). Everything else is refused, `PUT`, `PATCH` and `DELETE` also with `onlyReads`; the message names
  `direction`. `onlyReads` changes nothing else: no repeat by itself, and it is not passed to the outbound client. With `write` (no
  building block yet, OV-6) this check does not apply. The outbound client refuses the three fixed headers of spec
  uitgaande-client, AC-17, that name another method.
- **Set without a screen**: `pnpm integration:switch --name <naam> --on|--off`, shape of `scripts/admin-create.mjs`, with
  `MIGRATOR_DATABASE_URL`; refuses a name outside the registry. On a database that is not local or test only a person in
  their own terminal, after typing the host name (spec production-database-guard).

## Integration

n/a — no external service; the spec builds the registry and the switch for integrations, not an integration with a partner.

## Copy the shape of

- `db/migrations/20261103160000_one_time_use.sql` — table without grants for `app_authenticated`, definer policies, retention row.
- `db/tests/one_time_use.sql` — RLS, `policies_are`, grants per role, functions.
- `src/core/api/db/audit.ts` — function on `tx` that calls a database function.
- `scripts/admin-create.mjs` — script with `MIGRATOR_DATABASE_URL` and `app.assign_role`.
- `src/core/api/outbound/config.ts` — startup check with its own error class.

## Reuse and UX

n/a — no screen; the text of `UPSTREAM_UNAVAILABLE` exists.

## Acceptance criteria

Against the fake partner; "no call" = counter 0.

- **koppelingsregister/AC-1** — Given a registry with a duplicate name, an invalid or too long name, a host with `*`, a missing
  trait, `direction: ['write']` or `sensitivity: 'personal-data'`, then `IntegrationConfigError`; `client('unknown', …)` too.
  Test: `src/core/api/integrations/register.test.ts`
- **koppelingsregister/AC-2** — Given state off, `call` gives `UPSTREAM_UNAVAILABLE` without a call, with one log line
  `DISABLED`; with an invalid path template (e.g. `?token=…`) the usage error and no log line; a test route of `createApp`
  that returns that error answers 503 with exactly `{ code, requestId }`.
  Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-3** — Given no row, `app.integration_enabled` gives `false` and the client makes no call.
  Test: `test/integrations/switch.int.test.ts`
- **koppelingsregister/AC-4** — Given on, then off via the script, a new reading plus `call` makes no call.
  Test: `test/integrations/script.int.test.ts`
- **koppelingsregister/AC-5** — Given a reading of another integration, older than the limit, or a forged object, then
  `OutboundUsageError`; under the marker first `OutboundForbiddenError`, also with a reading that is off. No call.
  Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-6** — `set_integration_enabled` as an ordinary user or an admin without MFA: 42501; as an admin with MFA or
  `app_migrator`: exactly one audit row per real change, none (and no row) on `false` without a row.
  Test: `db/tests/integration_switches.sql`
- **koppelingsregister/AC-7** — `integration_enabled` without an actor: 42501. Both functions with name `A`, `a_b` or 64 characters: 22023.
  Test: `db/tests/integration_switches.sql`
- **koppelingsregister/AC-8** — `app_authenticated`, `api_user`, `auth_service` and `PUBLIC` have no privilege on the table;
  `app_definer` exactly select, insert, update. Every policy has a pgTAP test by name; retention row and both functions in the catalog.
  Test: `db/tests/integration_switches.sql`
- **koppelingsregister/AC-9** — Two concurrent `set_integration_enabled(x, true)` without a row: one row, one audit row.
  Test: `test/integrations/race.int.test.ts`
- **koppelingsregister/AC-10** — The script with an unknown name stops with a message, without a database change.
  Test: `test/integrations/script.int.test.ts`
- **koppelingsregister/AC-11** — Given `APP_ENV` `staging` or `production`, `client` with `appEnv` `local` or `test` gives
  `IntegrationConfigError` that names the integration, also with a `baseUrl` that is not valid.
  Test: `src/core/api/integrations/register.test.ts`
- **koppelingsregister/AC-12** — Given an unknown `APP_ENV` (`zz-unknown`, `Test`), `client` with `appEnv` `local` or `test` gives
  `IntegrationConfigError` without that value in the message. Test: `src/core/api/integrations/register.test.ts`
- **koppelingsregister/AC-13** — Given `APP_ENV` `local`, `test`, empty or unset, `client` with `appEnv` `local` or `test` gives a client.
  Test: `src/core/api/integrations/register.test.ts`
- **koppelingsregister/AC-14** — Given `APP_ENV` `production`, `client` with `appEnv` `production` gives a client.
  Test: `src/core/api/integrations/register.test.ts`
- **koppelingsregister/AC-15** — Given an unknown `APP_ENV`, `registerIntegrations` gives a registry; a change of `APP_ENV` after it
  counts for the next `client`. Test: `src/core/api/integrations/register.test.ts`

AC-16 to AC-24: an integration with `direction: ['read']`; a valid reading that is on, unless stated otherwise.

- **koppelingsregister/AC-16** — `GET` and `HEAD` without `onlyReads` each make one call.
  Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-17** — `POST` with `onlyReads: true` makes one call with its body; the request that the outbound client gets
  has no key `onlyReads`. Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-18** — `POST` without `onlyReads`, or with a value other than `true` (`'true'`, `1`, through `unsafeCast`), gives
  `OutboundUsageError` that names `direction`; no call, no log line.
  Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-19** — `PUT`, `PATCH` and `DELETE`, each without and with `onlyReads: true`, give the error of AC-18; no call,
  no log line. Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-20** — `POST` with `onlyReads: true`, no `idempotencyKey` and a partner that answers 503 gives
  `UPSTREAM_UNAVAILABLE` after exactly one call. Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-21** — Under the marker, `POST` without `onlyReads` gives `OutboundForbiddenError`.
  Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-22** — With a reading that is not valid, `POST` without `onlyReads` gives the message of the reading check, not
  that of AC-18. Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-23** — With the state off, `POST` without `onlyReads` gives the error of AC-18 and no line `DISABLED`.
  Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-24** — With the state off, `POST` with `onlyReads: true` gives `UPSTREAM_UNAVAILABLE`, no call and one line
  `DISABLED` with `method` `POST`. Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-25** — Given `direction: ['read', 'write']` (through `createIntegrationClient`, because the registry refuses it,
  AC-1), `POST` and `DELETE` without `onlyReads` each make one call. Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-26** — A `path` of type `string`, a template literal type with an open part, or a union of a literal with such a
  type does not compile (`@ts-expect-error`, read by `pnpm typecheck`). Test: `src/core/api/integrations/client.test.ts`
- **koppelingsregister/AC-27** — A literal `path`, a union of literals and an `unsafeCast` to a literal type compile.
  Test: `src/core/api/integrations/client.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Row for a name that is not (or no longer) registered | ignored | — |
| Reading on, then switched off | calls with that reading still go through until the limit (OV-3) | — |

## Also affects

- Checks: `check:migrations`, `check:secdef`, `test:db` (pgTAP, `check-policies`, `db/tests/functions.sql`), `check:snapshot`
  (`pnpm db:generate`); not `test/security/resources.ts` or permission tests (no route).
- Code: `src/core/api/db/index.ts` (an extra export), `src/core/api/outbound/` (`create.ts`, outcome `DISABLED`),
  `src/core/api/http/create-app.ts` (option), `src/core/shared/limits.ts` (two limits, test equal to the CHECK),
  `src/api/integrations/index.ts`, `src/api/app.ts`.
- Existing tests, only the import path (reason: the move to `create.ts`, this spec; R-TEST-02, by the tester):
  `test/outbound/timing.int.test.ts`, `test/outbound/route-guard.int.test.ts` and in `src/core/api/outbound/` `index.test.ts`,
  `usage.test.ts`, `config.test.ts`, `marker.test.ts`, `log.test.ts`.
- Main session (gate paths): `.dependency-cruiser.mjs`, `scripts/`, `package.json`, `eslint.config.js` (the message of
  `rails/netwerk-api` points to `integrations.client` instead of `createOutboundClient`) with `test/rails/eslint-network.test.ts`;
  R-LAYER-06 in `docs/framework.md` and `AGENTS.md` (export `readIntegrationSwitch`); R-DB-16 (`core.integration.*`).
- Docs that would otherwise become untrue (R-WORK-15): `docs/template/specs/uitgaande-client.md` ("one client per integration" via the registry;
  `attempt` 0 on `DISABLED`), `docs/template/specs/geheimen-in-env.md` (example with `createOutboundClient`),
  `docs/template/specs/netwerk-en-geheim-rails.md` (message in criterion 14), `docs/roadmap.md` ST-15 "Gebouwd:".
  Addition (2026-11-04): the three built specs above cannot go along in the build PR, because `check-document-status`
  allows new content of a built spec only in the feature lane and this build touches critical paths (ADR 0062 point 2).
  They follow once that gap is closed (lesson); until then this spec is the source for registry, switch and message.
- AC-11 to AC-27: `register.ts`, `client.ts`, `types.ts` and `index.ts` (export `IntegrationRequest`) in `src/core/api/integrations/`;
  `docs/golden-path.md`, `starter/docs/golden-path.md`, the skill `new-integration`, the comment in `src/core/api/outbound/url.ts`. One existing test
  changes: `test/scripts/facts-integrations.test.ts`, because koppeling-agentlaag/AC-5 lets `src/core/api/env.ts` load. The contract test factory
  (`testing.ts`) does not change: it runs with `APP_ENV` unset, `local` or `test`, and its `direction` is `read`.

## Out of scope

Screen and permission (M7), spec partnerstap (M2), check per integration directory (M3), facts (M8). The runner has no actor: ST-03 gets
its own `job` function with a migration.

## Test plan

- **Unit**: registry (AC-1), environment (AC-11 to AC-15, `vi.stubEnv`), reading, direction and order in the client with the fake
  partner (AC-2, AC-5, AC-16 to AC-25), limit equal to the CHECK. **Types**: `pnpm typecheck` (AC-26, AC-27).
- **Integration** (`*.int.test.ts`): reading in a real `withUser` via `guardWithUser` or `createApp` (under the marker), script (AC-4, AC-10), test route via `createApp` (AC-2), race with
  two connections (AC-9, R-TEST-03).
- **pgTAP** `db/tests/integration_switches.sql`: AC-3, AC-6 to AC-8; fixture in `test/rails/depcruise.test.ts`.

## Open questions

Owner decision (merge #530, 2026-11-04): all recommendations below followed. The owner approved closing the gaps in environment,
direction and path (2026-12-24); the form in AC-11 to AC-27 is decided with the landing of its PR.

- **OV-1** — Where to read? Recommendation: `readIntegrationSwitch` in `src/core/api/db` (critical path, fits in this decision PR);
  elsewhere no SQL is allowed (`database-alleen-in-core-db`). No cache: one index read in a transaction that already exists, equal across processes.
- **OV-2** — Missing row? Recommendation: off (fail-closed); a new integration is only switched on after an explicit set. If the default later becomes
  "on", a migration first writes rows; otherwise integrations without a row silently go on.
- **OV-3** — Validity of a reading? Recommendation: 30 s; one call takes at most 20 s (`OUTBOUND_BUDGET_MAX_MS`).
- **OV-4** — Audit by the core function itself (shape of `set_account_blocked`) instead of a registration mechanism (0077 point 5)?
  Recommendation: yes, only for this action; the general mechanism stays for M7.
- **OV-5** — Admin branch and grant for `app_authenticated` already now? Only `app_migrator` gives the smallest attack surface, but
  M7 then needs a migration and a decision PR. Recommendation: already now, with `is_mfa_admin()` and pgTAP on both branches.
- **OV-6** — Refuse a value without a building block? Recommendation: yes (0077 point 1); `personal-data` until ST-05 exists.
- **OV-7** — The script as a second way next to the admin with MFA (0077 point 5)? Recommendation: yes, like `admin:create`: whoever
  has `MIGRATOR_DATABASE_URL` can already do everything; the audit row carries `db_role` `app_migrator`. Without a screen it is the only way.
- **OV-8** — Script in `package.json` (`altijdVragen`)? Recommendation: yes, like `admin:create`.
