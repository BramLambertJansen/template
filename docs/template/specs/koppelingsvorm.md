---
status: approved # #539
namespace: koppelingsvorm
---

# Fixed shape per integration, contract test and check

Omit no heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

Every integration gets the same shape (port, adapter, schemas, contract test, fixtures), one contract test suite from core that
runs against the fake partner and, by hand, against the partner's test environment, and a check that fails a deviating folder
(ADR 0077 points 2 and 6; ST-15, building block M3). No new ADR: shape, contract test and manual run were decided in 0077.

## Roles and who sees what

n/a — no user, role or screen. Whoever builds an integration (developer, tester) follows the shape; the check and the suite
stop a deviation. The partner only sees something during the manual run: the adapter's requests, with test keys.

## Data changes (with grants)

n/a — no migration, table or function. The suite touches no database (OV-1).

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| — | no new route | — | existing: `UPSTREAM_INVALID` 502, `UPSTREAM_UNAVAILABLE` 503, `UPSTREAM_TIMEOUT` 504 |

### The fixed shape

One folder per integration: `src/api/integrations/<naam>/`, with `<naam>` equal to the name in the registry
(`src/api/integrations/index.ts`, pattern `^[a-z][a-z0-9-]*$`). Exactly these five parts, nothing else (OV-3):

| Part | Role | May not |
|---|---|---|
| `port.ts` | `interface <Naam>Port` in domain terms: methods with domain values in and out (e.g. `item(id): Promise<Item>`), types from `src/shared` or own types | import from `src/core/api/outbound`, `src/core/api/integrations`, `./adapter.ts` or `./schemas.ts` (depcruise `poort-zonder-http`); HTTP status, headers or `OutboundResult` in the signature |
| `adapter.ts` | `export const create<Naam>Adapter: Adapter<<Naam>Port>`: the only place that calls `client.call`, with `call.reading` and `call.requestId`; translates the partner response into the domain; an expected status via `expect` to an own outcome (e.g. `null` or an own error code) | catch or convert an `UPSTREAM_*` error (the route decides on an outage, spec partnerstap); own `fetch` (`rails/netwerk-api`); `readSwitch` or a transaction |
| `schemas.ts` | zod schemas for the partner responses, only the fields the adapter uses; plain `z.object` (unknown fields are stripped) | `.strict()`, `.passthrough()` or `.loose()`: a partner adds fields without notice, and an unknown field may not reach the domain (OV-10) |
| `contract.test.ts` | calls `describeContract(contract, cases)` with `name: '<naam>'` as literal text | omit the generic cases (impossible: the factory adds them) |
| `fixtures/` | folder with recorded responses from the partner's test environment, at least one file (subfolders count), preferably `.json` (`import … with { type: 'json' }`) | secrets, tokens, real personal data or real account IDs: values are replaced by fictitious ones when recording (OV-9) |

The adapter gets its `IntegrationClient` from outside: the composition root creates it with `integrations.client(naam, config)` and
passes it to `create<Naam>Adapter`; the route gets the port via `ctx.services` and knows only `port.ts` (depcruise
`koppeling-via-poort`). In the partner call of a route: `call: ({ input, reading, requestId, services }) =>
services.<naam>({ reading, requestId }).item(input.id)`.

**Env per partner.** `src/api/env.ts` exports per partner one schema function `(ctx: EnvContext) => z.ZodType<…>` with
`secret(ctx, { livePattern })` for the key; the app env and `live()` (below) use the same function, there is no second
schema.

### New types in core

In `src/core/api/integrations/types.ts`, exported via `index.ts` (no `any`, ≤ 3 parameters):

```ts
interface AdapterCall { readonly reading: SwitchReading; readonly requestId: string }
type Adapter<Port> = (client: IntegrationClient) => (call: AdapterCall) => Port;
```

### Test reading (OV-1, OV-2)

`IntegrationClient.call` demands a `SwitchReading` that `readSwitch` made; `readSwitch` only works under the marker and
reads the transaction via `readIntegrationSwitch`. `testing.ts` makes the test reading like `src/core/api/integrations/client.test.ts`:
`guardWithUser` around a `withUser` without a database, with a stub transaction
`unsafeCast<Tx>({ execute: async () => ({ rows: [{ enabled }] }) }, 'test reading: readIntegrationSwitch reads only rows[0].enabled')`,
and inside it the real `readSwitch(tx, name)`. `reading.ts`, the `WeakSet` and the checks in `IntegrationClient.call` (marker,
reading, age, state) do not change: the protection from spec koppelingsregister stays as it is.

### Contract test factory

`src/core/api/integrations/testing.ts` (tests only). It imports `describe` and `test` from `vitest` (OV-4),
`startFakePartner` from `src/core/api/outbound/testing.ts`, `guardWithUser` from `src/core/api/outbound/index.ts`, `readSwitch`
from `index.ts`, `registerIntegrations` from `src/core/api/integrations/register.ts` and `readEnv` from `src/core/api/env.ts`.

```ts
describeContract<Port>(contract: ContractDef<Port>, cases: readonly ContractCase<Port>[]): void;
contractCases<Port>(contract: ContractDef<Port>, cases: readonly ContractCase<Port>[], target: 'fake' | 'live')
  : readonly { readonly name: string; readonly run: () => Promise<void> }[];
contractTarget(name: string, vars: { readonly CONTRACT_LIVE?: string; readonly CI?: string }): 'fake' | 'live';
class ContractError extends Error {}

interface ContractDef<Port> {
  readonly integrations: Integrations;         // het register van de app (src/api/integrations/index.ts)
  readonly name: string;                       // = mapnaam, letterlijk; niet in het register: ContractError
  readonly adapter: Adapter<Port>;             // uit adapter.ts
  readonly probe: {
    readonly route: string;                    // sleutel op de nep-partner, bijv. 'GET /items/i-1'
    readonly ok: FakeResponse;                 // uit fixtures/; status 2xx (of leeg), json een object of lijst van objecten
    readonly run: (port: Port) => Promise<unknown>; // één poortaanroep die precies die route raakt
  };
  readonly live: () => IntegrationClientConfig; // alleen in live-modus aangeroepen
}
interface ContractCase<Port> {
  readonly name: string;                       // uniek, niet gelijk aan een generiek geval
  readonly fake: FakeRoutes;                   // antwoorden uit fixtures/
  readonly run: (port: Port, partner: FakePartner | null) => Promise<void>; // eigen expect; partner null bij live
  readonly live?: true;                        // ook in de handmatige run (alleen vorm toetsen, geen vaste waarden)
}
```

- `describeContract` = `describe('contract <naam>', …)` with, per element of `contractCases(contract, cases,
  contractTarget(name, readEnv(schema)))`, one `test(name, run)`. In live mode every test name starts with `live: `.
- **Every case** starts its own fake partner (fake) or uses `live()` (live), makes a fresh test reading (switch on, unless
  stated otherwise) and its own `requestId` `contract-<n>-<willekeurig>`, calls `adapter(client)({ reading, requestId })` and
  closes the fake partner in `finally`. Client in fake mode: its own registry with the same name, `hosts: ['127.0.0.1']` and fixed
  test attributes, config `{ baseUrl: partner.url, appEnv: 'test', timeoutMs: 250, budgetMs: 1000, maxAttempts: 1, log }` with a
  captured log. Client in live mode: `contract.integrations.client(name, contract.live())`, so with the real hosts.
- **Build errors** (`ContractError` while building, before any call): name not in `integrations`; `probe.ok.status` set and
  not 2xx; `probe.ok.json` not an object or list of objects; duplicate or generic case name; in live mode: no case with
  `live: true`, or `live().appEnv` not `'test'`.

**Generic cases**, always added in fake mode, each on `probe.route` (message on failure: `ContractError` with the case
and what deviates, never a partner body):

| Case | Fake partner on `probe.route` | Expected |
|---|---|---|
| succeeded | `probe.ok` | `probe.run` succeeds; `partner.requests.length` is 1; every log line has `outbound` = name and `requestId` = that of the case |
| extra field | `probe.ok` with field `contractExtraVeld: 'x'` in the object (or in every object of the list) | `probe.run` succeeds |
| switched off | `probe.ok`, test reading with the switch off | `AppError` `UPSTREAM_UNAVAILABLE`, 0 calls |
| time-out | `probe.ok` with `delayMs` 1000 | `AppError` `UPSTREAM_TIMEOUT`, 1 call |
| unreachable | `destroy: true` | `AppError` `UPSTREAM_UNAVAILABLE` |
| temporarily unavailable | status 503 | `AppError` `UPSTREAM_UNAVAILABLE` |
| server error | status 500, body with `partner-secret` | `AppError` `UPSTREAM_UNAVAILABLE`; `partner-secret` not in `message` or `JSON.stringify` of the error |
| no JSON | status 200, `content-type: text/plain`, body `no json` | `AppError` `UPSTREAM_INVALID` |
| invalid response | status 200, `json: 'x'` | `AppError` `UPSTREAM_INVALID` |

Then the app's own cases, all of them in fake mode, in live mode only those with `live: true` (the generic cases
cannot be enforced against a real partner).

**Choosing the target** (`contractTarget`, OV-5), without `process.env` outside `src/core/api/env.ts` (R-LAYER-08): `describeContract` reads
`CONTRACT_LIVE` and `CI` with `readEnv`. Both are test variables; they do not go into `.env.example` (no check demands that).

| `CONTRACT_LIVE` | `CI` (not empty) | Outcome |
|---|---|---|
| empty or not set | — | `fake` |
| outside the name pattern | — | `ContractError` (no silent fake) |
| set | set | `ContractError` "manual run never in CI" |
| equal to `name` | not set | `live` |
| other valid name | not set | `fake` |

**Manual run** (R-EXC-07). `live()` reads baseUrl and key with the partner's schema function from `src/api/env.ts`
(`readEnv`); with `APP_ENV=test`, `secret()` refuses a live key. The values exist only in the shell of that run, never in a
`.env*` file; `test:unit` loads no `.env`. Terminal in the app's worktree, key from the password vault:

1. Type the test key (not visible, not in the history):

```
read -rs <PARTNER>_KEY
```

2. Run the suite; the variables apply only to this command:

```
<PARTNER>_KEY="$<PARTNER>_KEY" <PARTNER>_BASE_URL='<testomgeving>' APP_ENV=test CONTRACT_LIVE=<naam> pnpm exec vitest run --project unit src/api/integrations/<naam>/contract.test.ts
```

Expected outcome: all tests with `live: ` green; the command (without values) and the outcome go into the PR.

### Check

`scripts/kit/check-integration-form.mjs` (shape of `check-policies.mjs`: pure functions, called by a test; no new
`package.json` script and no change in `scripts/kit/gates.mjs`, because `test:unit` already covers `test/rails`):

```js
koppelingsmappen(root = '.'): Item[]  // leest src/api/integrations (ontbreekt de map: []); per item naam, soort (map, bestand
                                      // of symlink), de onderdelen op het eerste niveau met hun soort, het aantal bestanden in
                                      // fixtures/ (recursief) en de tekst van contract.test.ts
koppelingsvormFouten({ items, names }): string[]  // names: de geregistreerde namen
```

The check ignores names starting with `.` everywhere (also in `fixtures/`, where they do not count as a file). One error per
deviation, with folder and line:

- a loose file next to `index.ts` (e.g. `helper.ts`);
- a symlink, anywhere under `src/api/integrations/`;
- a folder with a name outside the pattern;
- a folder without `port.ts`, `adapter.ts`, `schemas.ts`, `contract.test.ts` or `fixtures/` (one error per missing part);
- a part of the wrong kind (e.g. a folder `port.ts` or a file `fixtures`);
- a folder with a part other than those five;
- `fixtures/` without a file;
- `contract.test.ts` without `describeContract(` or without the folder name as literal text (`'<naam>'` or `"<naam>"`);
- a folder whose name is not in `names`;
- a name in `names` without a folder.

The names come from the registry itself: the test imports `integrations` from `src/api/integrations/index.ts` (free of side effects,
spec koppelingsregister) and passes `integrations.names`; the script therefore need not load any `.ts`.

The test `test/rails/integration-form.test.ts` runs the check on the repo (expects `[]`) and on fixture folders it creates in a
temporary folder under `TMPDIR` (`test/setup/tmp-root.ts` cleans up), so that no `.ts` fixtures end up in typecheck, lint or
depcruise. In an app it stays: `test/**` is a gate path, a deleted test falls outside the feature lane and
R-TEST-02 asks for owner approval; a template update brings it along.

### Depcruise (OV-7)

`.dependency-cruiser.mjs`, each with a fixture in `test/rails/fixtures/depcruise/` and a row in `test/rails/depcruise.test.ts`:

- `koppeling-via-poort`: from `^src/api/routes/` to `^src/api/integrations/[^/]+/(adapter|schemas)\.ts$`.
- `poort-zonder-http`: from `^src/api/integrations/[^/]+/port\.ts$` to `^src/core/api/(outbound|integrations)/` or
  `^src/api/integrations/[^/]+/(adapter|schemas)\.ts$`.
- `testing-alleen-in-tests`: `to.path` becomes `^src/core/api/(db|outbound|integrations)/testing\.ts$`, and `from.pathNot` allows
  those three `testing.ts` modules next to test files (the factory uses the fake partner). This rule is the boundary that
  keeps `vitest` and the test reading out of production code; `deploy/` falls outside the cruise (follow-up, not in this PR).

## Integration

n/a — no external service; the spec lays down the fixed shape, the contract test and the check for integrations, not an integration with a partner.

## Copy the shape of

- `scripts/kit/check-policies.mjs` — check as a pure function plus file reader, without its own script.
- `test/rails/check-policies.test.ts` — test that runs the check on the repo and on input with an error.
- `src/core/api/outbound/testing.ts` — test helper for tests only; fake partner with a counter.
- `src/core/api/integrations/client.test.ts` — reading via `guardWithUser` without a database, client against the fake partner, counter 0.
- `test/rails/depcruise.test.ts` — fixture per depcruise rule.

## Reuse and UX

n/a — no screen; the texts of the `UPSTREAM_*` codes exist (spec uitgaande-client).

## Acceptance criteria

"Trial partner" is a fictitious integration `proefpartner` that exists only in `src/core/api/integrations/testing.test.ts`
(port, adapter and schema in that file). A "call" is counted by the fake partner.

- **koppelingsvorm/AC-1** — Given a registered folder with all five parts, a file in `fixtures/` and
  `describeContract(` plus the folder name as literal text in `contract.test.ts`, the check returns `[]`. If one of
  `port.ts`, `adapter.ts`, `schemas.ts`, `contract.test.ts` or `fixtures/` is missing (each separately), exactly one error naming the folder and that
  part. Test: `test/rails/integration-form.test.ts`
- **koppelingsvorm/AC-2** — Given a folder that is not in `names`, a name in `names` without a folder, a loose file next to
  `index.ts`, an extra file in a folder, an empty `fixtures/`, a `contract.test.ts` without `describeContract(`, or a
  `contract.test.ts` without the folder name as literal text, each gives an error; on the repo itself the check returns `[]`.
  Test: `test/rails/integration-form.test.ts`
- **koppelingsvorm/AC-3** — Given a folder `Proef_Partner` (outside the pattern), a folder `port.ts` instead of a file,
  a file `fixtures`, or a symlink as a part or in `fixtures/`, each gives an error.
  Test: `test/rails/integration-form.test.ts`
- **koppelingsvorm/AC-4** — Given `fixtures/` with only `.gitkeep`, the error "fixtures without a file"; with only a
  file in a subfolder no error; a `.DS_Store` next to the five parts gives no error. If `src/api/integrations` is missing,
  `[]` without an exception. Test: `test/rails/integration-form.test.ts`
- **koppelingsvorm/AC-5** — Given the trial partner with a correct adapter, in fake mode all nine generic
  cases and the own cases pass; the case names contain the nine generic ones; "succeeded" counts `partner.requests.length` 1 and
  "switched off" 0; two cases never have the same `requestId`. Test: `src/core/api/integrations/testing.test.ts`
- **koppelingsvorm/AC-6** — Given a faulty adapter, the named case fails with `ContractError`: (a) schema with
  `.strict()`: "extra field"; (b) adapter catches every `AppError` and returns a default value: "switched off",
  "time-out", "unreachable", "temporarily unavailable", "server error", "no JSON" and "invalid response"; (c) adapter
  passes a fixed `requestId`: "succeeded"; (d) adapter calls the client twice: "succeeded". With a and b, "succeeded" passes.
  Test: `src/core/api/integrations/testing.test.ts`
- **koppelingsvorm/AC-7** — Given an own case whose `run` contains a failed `expect`, `run` from `contractCases` rejects
  with that error; an own case gets the fake partner and sees the adapter's requests.
  Test: `src/core/api/integrations/testing.test.ts`
- **koppelingsvorm/AC-8** — `contractTarget` gives the outcomes from the table "Choosing the target", including `ContractError` with
  `CONTRACT_LIVE` and `CI` together (for the same and another name) and with `CONTRACT_LIVE` `Trial!`.
  Test: `src/core/api/integrations/testing.test.ts`
- **koppelingsvorm/AC-9** — Given `contractCases(…, 'live')` with `live()` to a second fake partner with `appEnv: 'test'`
  (which is in a registry with `127.0.0.1` as test environment), only the cases with `live: true` run, against that second
  partner; the first counts 0. With `appEnv` `local`, `staging` or `production` in `live()`, or without a case with `live: true`:
  `ContractError` before any call. In fake mode `live()` is not called (spy counts 0).
  Test: `src/core/api/integrations/testing.test.ts`
- **koppelingsvorm/AC-10** — Given a name that is not in `integrations`, a `probe.ok` with status 404, a
  `probe.ok.json` that is a string, or an own case with the name of a generic case or a duplicate name,
  `ContractError` while building, before any call. Test: `src/core/api/integrations/testing.test.ts`
- **koppelingsvorm/AC-11** — A test reading from `testing.ts` is accepted by `IntegrationClient.call`; a copy or
  forged object of it is not (`OutboundUsageError`, 0 calls). `reading.ts` is unchanged and the existing tests of
  `readSwitch` and `call` stay green unchanged. Test: `src/core/api/integrations/testing.test.ts`
- **koppelingsvorm/AC-12** — Depcruise: a route that imports `adapter.ts` or `schemas.ts` of an integration fails on
  `koppeling-via-poort`; a `port.ts` that imports from `src/core/api/outbound` or from `./adapter.ts` on `poort-zonder-http`; a
  non-test file that imports `src/core/api/integrations/testing.ts` on `testing-alleen-in-tests`; `integrations/testing.ts`
  itself breaks no rule. Test: `test/rails/depcruise.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Probe response is a list | "extra field" puts the field in every object of the list | — |
| Adapter uses `expect: [404]` and returns `null` | allowed; an own case tests it | — |
| `CONTRACT_LIVE` with a valid but wrong name | everything runs fake; the test names lack `live: `, so the PR outcome shows it | — |
| Manual run with a live key | `secret()` refuses it outside `production` (pattern from the app ADR) | — |
| `readIntegrationSwitch` gets a different query shape | the test reading fails in the own test of `testing.ts` (OV-2) | — |
| Template without an integration | check `[]`, no contract test | — |

## Also affects

- **Lane: feature.** No path from `KRITIEK` (`scripts/kit/lane.mjs`) or `altijdVragen` (`.claude/gates.json`): not
  `package.json`, `.github/**`, `.claude/hooks/**`, `src/core/api/db/**`, `src/core/api/auth/**` or `scripts/kit/gates.mjs`; no
  migration, no changed pgTAP test, no deleted test. Spec and build in one PR (ADR 0062). Paths with `voorReview`
  (`scripts/**`, `.dependency-cruiser.*`, `docs/framework.md`) are written by the main session.
- Code, new: `src/core/api/integrations/testing.ts`, `scripts/kit/check-integration-form.mjs`. Changed:
  `src/core/api/integrations/types.ts` and `index.ts` (`AdapterCall`, `Adapter`), `.dependency-cruiser.mjs`. Not changed:
  `reading.ts`, `client.ts`, `register.ts`.
- Tests, new: `src/core/api/integrations/testing.test.ts` (AC-5 to AC-11), `test/rails/integration-form.test.ts` (AC-1 to
  AC-4), fixtures in `test/rails/fixtures/depcruise/`. Changed, new rows only: `test/rails/depcruise.test.ts` (AC-12);
  the existing rows stay (R-TEST-02).
- Checks: `pnpm test:unit`, `pnpm lint`, `pnpm typecheck`, `pnpm ratchet` (with dependency-cruiser) and
  `test/rails/depcruise.test.ts`. Not affected: `check:migrations`, `check:secdef`, `test:db`/policies, `check:snapshot`,
  `test/security/resources.ts`, permission tests per forbidden role (no route or permission).
- `docs/framework.md` (main session, proposal; the owner merge is the approval):
  - R-EXC-07: after "…vastgelegde antwoorden); eigen code en database blijven echt." comes "De contracttest van een koppeling
    (`describeContract` uit `src/core/api/integrations/testing.ts`) draait tegen de nep-partner met een testlezing van de
    schakelaar; de handmatige run is dezelfde suite met `CONTRACT_LIVE=<naam>` en `APP_ENV=test`, nooit in CI."
  - §4, new: "**R-CODE-13** Een koppeling woont in `src/api/integrations/<naam>/` met precies `port.ts` (domeintypen, geen
    HTTP), `adapter.ts` (enige aanroeper van de client, vangt geen `UPSTREAM_*`), `schemas.ts` (strip, geen `.strict()`),
    `contract.test.ts` (`describeContract`) en `fixtures/` (geen geheimen of echte persoonsgegevens); `<naam>` staat in het
    register; een route kent alleen de poort; check `test/rails/integration-form.test.ts` (0077)".
- `docs/golden-path.md`, under "Transaction boundary in the spec": one paragraph saying that an integration follows the fixed shape of this spec, the
  adapter gets its client from the composition root and the route gets the port via `ctx.services` with `{ reading, requestId }` from the
  partner call. The full chapter follows with the skill (M8).
- `docs/roadmap.md` ST-15: "Gebouwd:" gets "vaste vorm met contracttest en check (spec koppelingsvorm)"; do not tick it off.
- `.claude/rules/*`: nothing; R-EXC-07 and R-CODE-12 are not there, so R-CODE-13 is not either. `AGENTS.md`: nothing (budget).
- Built specs: no text becomes untrue; the protection from spec koppelingsregister (`WeakSet` in `reading.ts`, checks in
  `call`) stays unchanged.

## Out of scope

A fake adapter in memory (OV-6); a check that scans fixtures for personal data (OV-9); a rule that only
`adapter.ts` calls `client.call` (not expressible with depcruise: the types come from the same index; R-CODE-13 and review);
`deploy/` in the dependency cruise (follow-up); writing, callbacks and tokens per user (ST-03, M4 to M6); skill
`new-integration`, section "Koppeling" in the spec template and the facts (M8); the security suite for partner routes
(follow-up task from spec partnerstap).

## Test plan

- **Unit** (`src/core/api/integrations/testing.test.ts`): trial partner with a correct and four faulty adapters via `contractCases`
  (AC-5 to AC-7, AC-9, AC-10); `contractTarget` as a table (AC-8); test reading against `call` with a copy and a forged object (AC-11).
  One `describeContract` call for the correct trial partner proves that the suite registers itself.
- **Rails** (`test/rails/integration-form.test.ts`): fixture folders in a temporary folder (AC-1 to AC-4) and the repo itself.
  `test/rails/depcruise.test.ts`: new rows (AC-12).
- No integration test: the switch in `withUser` is proven by the existing tests in `test/integrations/`; the suite touches no
  database. No manual run in this PR: the template has no partner.

## Open questions

- **OV-1** — Contract test in `test:unit` with a test reading, or `contract.int.test.ts` in `test:db` with a real `withUser`?
  Recommendation: unit. The suite tests the adapter against partner responses, not the switch (tested in spec koppelingsregister);
  with a database every integration needs users, roles and a switch row, and the suite runs only in the runner, also for the
  manual run. R-TEST-01 demands "nooit gemockt" for integration tests; this is a unit test.
- **OV-2 ✅ decided** (spec review) — The test reading comes from the real `readSwitch` under `guardWithUser`, with a
  stub transaction via `unsafeCast` (shape of `client.test.ts`); no own module for the `WeakSet` and no change to
  `reading.ts`. Downside: `testing.ts` depends on the query shape of `readIntegrationSwitch` (`execute` with `rows[0].enabled`);
  if that changes, the own test of `testing.ts` fails. That coupling stays within core.
- **OV-3** — Exactly five parts, also no extra helper file or extra test? Recommendation: yes, strict for now; a large adapter
  first needs a new spec. Loosening can come later without a break, tightening cannot.
- **OV-4** — May `testing.ts` in core import `vitest`? Recommendation: yes; otherwise the app calls `test()` per case itself and
  can filter out generic cases without the check seeing it. `testing-alleen-in-tests` keeps it out of production code
  under `src/`. If an existing lint or depcruise rule refuses it: stop and report, do not circumvent.
- **OV-5** — Choose live with `CONTRACT_LIVE=<naam>`, fail hard on `CI` or an invalid name, and demand `appEnv` `'test'`?
  Recommendation: yes; without the variable always fake, and every doubtful case fails hard instead of silently running fake or live.
- **OV-6** — Also a fake adapter (the port in memory) for route tests? Recommendation: no; the real adapter against the
  fake partner covers that without a second implementation that can deviate.
- **OV-7** — Add the depcruise rules `koppeling-via-poort` and `poort-zonder-http`? Recommendation: yes; each one rule plus
  fixture, without its own script.
- **OV-8** — New R-CODE-13 next to a sentence in R-EXC-07? Recommendation: yes; the shape is a code rule, the manual run an
  exception to testing. Both refer to 0077.
- **OV-9** — Scan fixtures automatically for personal data? Recommendation: no, not now; secrets are caught by the existing
  secret scan, personal data by the review. Revisit only with ST-05 (`personal-data`).
- **OV-10** — Schemas strip or strict? Recommendation: strip (plain `z.object`); the generic case "extra field" enforces it.
  `.strict()` stays for route input (R-CODE-03).
- **OV-11 ✅ decided** (spec review) — Name binding between folder and `describeContract`: the check demands the folder name as literal
  text in `contract.test.ts`. Vitest cannot reliably provide the name derived from the test path while building.
