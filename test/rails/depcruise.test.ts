import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { dependencyViolations } from '../../scripts/kit/depcruise.mjs';

// Fixtures for .dependency-cruiser.mjs (framework §1.5, §2): a mini project with a violation per rule, also via known
// workarounds (alias, re-export, dynamic import), and what is allowed.
const fixtures = path.join(import.meta.dirname, 'fixtures/depcruise');
const violations = await dependencyViolations(fixtures);

function rulesFor(file: string): string[] {
  return [
    ...new Set(violations.filter((violation) => violation.from === file).map((violation) => violation.rule)),
  ].sort();
}

const cases: [file: string, rules: string[]][] = [
  ['src/core/api/relative.ts', ['core-niet-naar-app']],
  ['src/core/shared/alias.ts', ['core-niet-naar-app', 'shared-alleen-shared']],
  ['src/core/web/dynamic.ts', ['core-niet-naar-app']],
  ['src/shared/pass-on.ts', ['shared-alleen-shared']],
  ['src/web/value-from-api.ts', ['web-niet-naar-api']],
  ['src/web/type-from-api.ts', ['web-niet-naar-api']],
  ['src/web/other-api.ts', ['web-niet-naar-api']],
  ['src/api/to-web.ts', ['api-niet-naar-web']],
  ['src/web/db.ts', ['database-alleen-in-core-db']],
  ['src/api/db.ts', ['api-alleen-querybouwer']],
  ['src/api/db/schema.ts', ['api-alleen-querybouwer']],
  ['src/api/drizzle-outside-schema.ts', []],
  ['src/api/drizzle-driver.ts', ['api-alleen-querybouwer']],
  // Spec mail-outbox (part B): a job (src/core/api/jobs) builds queries with drizzle-orm, but imports no driver.
  ['src/core/api/jobs/query-builder.ts', []],
  ['src/core/api/jobs/driver.ts', ['api-alleen-querybouwer']],
  ['src/core/api/jobs/pg-direct.ts', ['api-alleen-querybouwer']],
  ['src/api/a.ts', ['geen-cycles']],
  ['src/web/unknown.ts', ['niet-oplosbaar']],
  ['src/core/api/db/pool.ts', []],
  ['src/web/x.ts', []],
  ['src/api/db-intern.ts', ['db-alleen-via-index']],
  ['src/api/audit-allowed.ts', []],
  ['src/api/testing-in-code.ts', ['testing-alleen-in-tests']],
  ['src/api/testing.int.test.ts', []],
  // Spec test-password-hashing (AC-5): auth/testing.ts falls under the same rule; a test file may import it.
  ['src/api/auth-testing-in-code.ts', ['testing-alleen-in-tests']],
  ['src/api/auth-testing.int.test.ts', []],
  // Spec koppelingsregister: createOutboundClient (outbound/create.ts) only inside src/core/api; the app goes through
  // the registry.
  ['src/api/outbound-client.ts', ['uitgaande-client-alleen-in-core']],
  // Also the building blocks behind create.ts and the registry client: each path its own fixture, with exactly this one
  // rule.
  ['src/api/outbound-client-client.ts', ['uitgaande-client-alleen-in-core']],
  ['src/api/outbound-client-config.ts', ['uitgaande-client-alleen-in-core']],
  ['src/api/register-client.ts', ['uitgaande-client-alleen-in-core']],
  ['src/api/register-reading.ts', ['uitgaande-client-alleen-in-core']],
  // The registry (src/core/api/integrations) creates the client and reads the switch via db/integration-switch.ts.
  ['src/core/api/integrations/register.ts', []],
];

// Spec koppelingsvorm (AC-12): a route knows only the port, a port no HTTP or adapter, and the contract test factory
// (integrations/testing.ts) only in tests; the factory itself may use vitest, the fake partner and the registry.
const integrationCases: [file: string, rules: string[]][] = [
  ['src/api/routes/integration-adapter.ts', ['koppeling-via-poort']],
  ['src/api/routes/integration-schemas.ts', ['koppeling-via-poort']],
  ['src/api/routes/integration-port.ts', []],
  ['src/api/integrations/port-http/port.ts', ['poort-zonder-http']],
  ['src/api/integrations/port-register/port.ts', ['poort-zonder-http']],
  ['src/api/integrations/port-adapter/port.ts', ['poort-zonder-http']],
  ['src/api/integrations/trial/port.ts', []],
  ['src/api/integrations/trial/adapter.ts', []],
  ['src/api/integrations/trial/contract.test.ts', []],
  ['src/api/integration-testing-in-code.ts', ['testing-alleen-in-tests']],
  ['src/core/api/integrations/testing.ts', []],
];

describe('koppelingsvorm/AC-12: integration rules in .dependency-cruiser.mjs', () => {
  test.each(integrationCases)('koppelingsvorm/AC-12: %s → %j', (file, rules) => {
    expect(rulesFor(file)).toStrictEqual(rules);
  });
});

// Spec account-module, PR 1: the account module in core uses the query builder and the core schema, no driver and no
// outbound client factory. The last row is the re-export of the generated app schema.
const accountCases: [file: string, rules: string[]][] = [
  ['src/core/api/account/driver.ts', ['api-alleen-querybouwer']],
  ['src/core/api/account/node-postgres.ts', ['api-alleen-querybouwer']],
  ['src/core/api/account/outbound-client.ts', ['uitgaande-client-alleen-in-core']],
  ['src/core/api/account/query-builder.ts', []],
  ['src/api/schema-reexport.ts', []],
];

describe('account-module/AC-9: the account module in .dependency-cruiser.mjs', () => {
  test.each(accountCases)('account-module/AC-9: %s → %j', (file, rules) => {
    expect(rulesFor(file)).toStrictEqual(rules);
  });
});

describe('layer rules in .dependency-cruiser.mjs', () => {
  test.each(cases)('%s → %j', (file, rules) => {
    expect(rulesFor(file)).toStrictEqual(rules);
  });

  test('every rule has at least one fixture that fails', async () => {
    const { default: config } = await import('../../.dependency-cruiser.mjs');
    const covered = new Set(violations.map((violation) => violation.rule));

    expect(config.forbidden.map((rule) => rule.name).filter((name) => !covered.has(name))).toStrictEqual([]);
  });
});
