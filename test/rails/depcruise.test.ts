import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
  ['src/core/api/relative.ts', ['core-not-to-app']],
  ['src/core/shared/alias.ts', ['core-not-to-app', 'shared-only-shared']],
  ['src/core/web/dynamic.ts', ['core-not-to-app']],
  ['src/shared/pass-on.ts', ['shared-only-shared']],
  ['src/web/value-from-api.ts', ['web-not-to-api']],
  ['src/web/type-from-api.ts', ['web-not-to-api']],
  ['src/web/other-api.ts', ['web-not-to-api']],
  ['src/api/to-web.ts', ['api-not-to-web']],
  ['src/web/db.ts', ['database-only-in-core-db']],
  ['src/api/db.ts', ['api-only-query-builder']],
  ['src/api/db/schema.ts', ['api-only-query-builder']],
  ['src/api/drizzle-outside-schema.ts', []],
  ['src/api/drizzle-driver.ts', ['api-only-query-builder']],
  // Spec mail-outbox (part B): a job (src/core/api/jobs) builds queries with drizzle-orm, but imports no driver.
  ['src/core/api/jobs/query-builder.ts', []],
  ['src/core/api/jobs/driver.ts', ['api-only-query-builder']],
  ['src/core/api/jobs/pg-direct.ts', ['api-only-query-builder']],
  ['src/api/a.ts', ['no-cycles']],
  ['src/web/unknown.ts', ['not-resolvable']],
  ['src/core/api/db/pool.ts', []],
  ['src/web/x.ts', []],
  ['src/api/db-intern.ts', ['db-only-via-index']],
  ['src/api/audit-allowed.ts', []],
  ['src/api/testing-in-code.ts', ['testing-only-in-tests']],
  ['src/api/testing.int.test.ts', []],
  // Spec test-password-hashing (AC-5): auth/testing.ts falls under the same rule; a test file may import it.
  ['src/api/auth-testing-in-code.ts', ['testing-only-in-tests']],
  ['src/api/auth-testing.int.test.ts', []],
  // Spec koppelingsregister: createOutboundClient (outbound/create.ts) only inside src/core/api; the app goes through
  // the registry.
  ['src/api/outbound-client.ts', ['outbound-client-only-in-core']],
  // Also the building blocks behind create.ts and the registry client: each path its own fixture, with exactly this one
  // rule.
  ['src/api/outbound-client-client.ts', ['outbound-client-only-in-core']],
  ['src/api/outbound-client-config.ts', ['outbound-client-only-in-core']],
  ['src/api/register-client.ts', ['outbound-client-only-in-core']],
  ['src/api/register-reading.ts', ['outbound-client-only-in-core']],
  // The registry (src/core/api/integrations) creates the client and reads the switch via db/integration-switch.ts.
  ['src/core/api/integrations/register.ts', []],
];

// Spec koppelingsvorm (AC-12): a route knows only the port, a port no HTTP or adapter, and the contract test factory
// (integrations/testing.ts) only in tests; the factory itself may use vitest, the fake partner and the registry.
const integrationCases: [file: string, rules: string[]][] = [
  ['src/api/routes/integration-adapter.ts', ['integration-via-port']],
  ['src/api/routes/integration-schemas.ts', ['integration-via-port']],
  ['src/api/routes/integration-port.ts', []],
  ['src/api/integrations/port-http/port.ts', ['port-without-http']],
  ['src/api/integrations/port-register/port.ts', ['port-without-http']],
  ['src/api/integrations/port-adapter/port.ts', ['port-without-http']],
  ['src/api/integrations/trial/port.ts', []],
  ['src/api/integrations/trial/adapter.ts', []],
  ['src/api/integrations/trial/contract.test.ts', []],
  ['src/api/integration-testing-in-code.ts', ['testing-only-in-tests']],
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
  ['src/core/api/account/driver.ts', ['api-only-query-builder']],
  ['src/core/api/account/node-postgres.ts', ['api-only-query-builder']],
  ['src/core/api/account/outbound-client.ts', ['outbound-client-only-in-core']],
  ['src/core/api/account/query-builder.ts', []],
  ['src/api/schema-reexport.ts', []],
];

describe('account-module/AC-9: the account module in .dependency-cruiser.mjs', () => {
  test.each(accountCases)('account-module/AC-9: %s → %j', (file, rules) => {
    expect(rulesFor(file)).toStrictEqual(rules);
  });
});

// Spec table-pages (AC-26): a route may import tablePage() from db/table-page.ts, and nothing else of that folder that
// was closed. The fixtures show the allowed import; the second test takes every file of the real folder, so a new file
// there is tested too. Open by R-LAYER-06, by hand: the rest of the folder is what must stay refused.
const OPEN_DB_FILES = [
  'audit.ts',
  'index.ts',
  'integration-switch.ts',
  'schema.ts',
  'table-page.ts',
  'testing.ts',
  'types.ts',
];
const IMPORTERS = ['src/api', 'src/core/api/account'];

async function dbImportViolations(names: readonly string[]) {
  const root = mkdtempSync(path.join(tmpdir(), 'depcruise-db-'));
  const write = (file: string, content: string): void => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  };
  try {
    write('package.json', '{ "type": "module" }\n');
    for (const name of names) {
      write(`src/core/api/db/${name}`, 'export const x = 1;\n');
      for (const folder of IMPORTERS) {
        const target = path.relative(folder, `src/core/api/db/${name}`);
        write(`${folder}/uses-${name}`, `import { x } from '${target}';\nexport const y = x;\n`);
      }
    }
    return await dependencyViolations(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('table-pages/AC-26: tablePage() is the one file that was added to the open files of db/', () => {
  test.each(['src/api/table-page-allowed.ts', 'src/core/api/account/table-page-allowed.ts'])(
    'table-pages/AC-26: %s may import db/table-page.ts',
    (file) => {
      expect(existsSync(path.join(fixtures, file))).toBe(true);
      expect(rulesFor(file)).toStrictEqual([]);
    },
  );

  test('table-pages/AC-26: every other file of the real db folder is still refused from src/api and the account module', async () => {
    const names = readdirSync(path.join(import.meta.dirname, '../../src/core/api/db')).filter(
      (name) => name.endsWith('.ts') && !name.endsWith('.test.ts'),
    );
    const closed = names.filter((name) => !OPEN_DB_FILES.includes(name));
    const found = (await dbImportViolations(names))
      .filter((violation) => violation.rule === 'db-only-via-index' || violation.rule === 'not-resolvable')
      .map((violation) => `${violation.rule} ${violation.from}`);

    expect(names).toContain('table-page.ts');
    expect(closed).toContain('pool.ts');
    expect(found.toSorted()).toStrictEqual(
      IMPORTERS.flatMap((folder) => closed.map((name) => `db-only-via-index ${folder}/uses-${name}`)).toSorted(),
    );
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
