import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { routes } from '../../src/api/app.ts';
import { encodeCursor } from '../../src/core/shared/cursor.ts';
import {
  classificationProblems,
  ownerApiProblems,
  ownerTables,
  realSender,
  spoofApiProblems,
  spoofDbProblems,
  strictProblems,
  tableOwnerProblems,
  tableOwnerReport,
} from './checks.ts';
import { createSecurityFixtures, routeLabel } from './fixtures.ts';
import { OWNER_ROUTES, openOwnerProbe, probeClassificationProblems, type OwnerProbe } from './probe-owner.ts';
import { routeClassification, resources, sampleForRoute } from './resources.ts';
import { tableContractProblems } from './table-checks.ts';

// Generic security suite, part 2 (spec security-suite, AC-8 to AC-11): ownership of A against B, on the database and via
// the API, and the fail-closed classification. Runs against the probe resource (public.security_probes, built from the
// generator template in a transaction that is rolled back) and the probe app; every owner table and owner route of the real
// registry takes part automatically. Real database and RLS; only the session of the probe app comes from the test gateway
// of asUser (see fixtures.ts). `pnpm test:db`.
const LANG = 120_000;

let ep: OwnerProbe;
// The probe transaction builds public.security_probes with a foreign key to better_auth."user" and for that holds a lock on
// that table until it rolls back. A test that creates real accounts (Better Auth, own connection) therefore runs outside
// this pair of hooks, otherwise the insert of the user waits until the statement timeout. As long as there was no owner
// resource, no test reached that path.
function withOwnerProbe(): void {
  beforeEach(async () => {
    ep = await openOwnerProbe();
  }, LANG);
  afterEach(async () => {
    await ep.close();
  });
}

describe('security/AC-8: ownership on the database', { timeout: LANG }, () => {
  withOwnerProbe();
  test('security/AC-8: the catalogue holds the probe table as owner table (the check is not empty)', async () => {
    expect(await ownerTables(ep.players)).toContain('public.security_probes');
  });

  test('security/AC-8: on every owner table B touches 0 rows with select, update and delete and the row of A stays unchanged', async () => {
    // Besides the problems the report gives the notices (spec suite-volgt-contract, design 4): a skipped update trial
    // on a table without UPDATE privilege thus shows in the test output.
    const report = await tableOwnerReport(ep.players, resources);
    for (const message of report.messages) console.info(message);
    expect(report.problems).toStrictEqual([]);
  });
});

describe('security/AC-9: ownership via the API', { timeout: LANG }, () => {
  withOwnerProbe();

  test('security/AC-9: the probe routes cover all five actions of the resource', () => {
    const actions = Object.values(ep.setup().classification).flatMap((routeClass) =>
      routeClass.scope === 'owner' ? [routeClass.action] : [],
    );
    expect(actions.sort()).toStrictEqual(['create', 'delete', 'list', 'read', 'update']);
  });

  test('security/AC-9: B gets 404 NOT_FOUND on the id of A (equal to an unknown id) and the list of B holds nothing of A', async () => {
    expect(await ownerApiProblems(ep.setup())).toStrictEqual([]);
  });

  test('security/AC-9: a cursor before the row of A (all rows come after it) gives B nothing of A', async () => {
    const setup = ep.setup();
    const make = await setup.send('A', {
      method: 'POST',
      path: '/probes',
      params: {},
      input: { label: 'securitytest-cursor' },
    });
    const aId = z.object({ id: z.string() }).parse(make.json).id;

    const bAnswer = await setup.send('B', {
      method: 'GET',
      path: '/probes',
      params: {},
      input: { cursor: encodeCursor({ id: '00000000-0000-4000-8000-000000000000' }), limit: 100 },
    });

    expect(make.status, make.text).toBe(200);
    expect(bAnswer.status, bAnswer.text).toBe(200);
    expect(bAnswer.text).not.toContain(aId);
    expect(bAnswer.text).not.toContain('securitytest-cursor');
  });
});

describe('security/AC-9: ownership via the API with real accounts', { timeout: LANG }, () => {
  test('security/AC-9: every owner route of the real registry gets the A-against-B tests with real accounts and cookies', async () => {
    const ownerRoutes = Object.entries(routeClassification).filter(([, routeClass]) => routeClass.scope === 'owner');
    if (ownerRoutes.length === 0) {
      // The template has no owner resource: the registry holds only own-account and admin routes.
      expect(Object.keys(routeClassification).sort()).toStrictEqual(routes.map(routeLabel).sort());
      return;
    }
    for (const [name, entry] of Object.entries(resources)) {
      const classification = Object.fromEntries(
        ownerRoutes.filter(([, routeClass]) => routeClass.scope === 'owner' && routeClass.resource === name),
      );
      if (Object.keys(classification).length === 0) continue;
      // Own accounts per resource (spec table-pages, design 4): the requests of A and B do not add up in the rate limit.
      const t = createSecurityFixtures();
      try {
        const role = entry.role ?? 'user';
        const setup = {
          send: realSender(t, role),
          classification: classification,
          resources: { [name]: entry },
          routes,
          users: { A: (await t.A(role)).userId, B: (await t.B(role)).userId },
          // The signed URL of a resource with `finish` (files) is a URL on the app itself.
          fetch: (request: Request) => Promise.resolve(t.app.fetch(request)),
        };
        expect(await ownerApiProblems(setup)).toStrictEqual([]);
        expect(await spoofApiProblems(setup)).toStrictEqual([]);
      } finally {
        await t.close();
      }
    }
  });
});

describe('security/AC-10: owner_id, id and created_at cannot be chosen', { timeout: LANG }, () => {
  withOwnerProbe();

  test('security/AC-10: directly on the database an insert or update with owner_id of B, its own owner_id, id or created_at fails with 42501', async () => {
    expect(await spoofDbProblems(ep.players, resources)).toStrictEqual([]);
  });

  test('security/AC-10: via the API input owner_id, id and created_at give 400 VALIDATION and nothing changes', async () => {
    expect(await spoofApiProblems(ep.setup())).toStrictEqual([]);
  });

  test('security/AC-10: every route of the registry and of the probe app has a strict input', () => {
    expect(strictProblems(routes)).toStrictEqual([]);
    expect(strictProblems(OWNER_ROUTES)).toStrictEqual([]);
  });
});

describe('security/AC-11: fail-closed classification', { timeout: LANG }, () => {
  withOwnerProbe();

  const labels = routes.map(routeLabel);

  test('security/AC-11: every route of the registry is in routeClassificatie and every owner table in resources', async () => {
    const tables = await ownerTables(ep.players);

    expect(
      classificationProblems({
        routes: labels,
        classification: routeClassification,
        resources,
        ownerTables: tables,
      }),
    ).toStrictEqual([]);
    expect(probeClassificationProblems(tables)).toStrictEqual([]);
  });

  test('security/AC-11: every route of the registry with a page or a total of a table is one the suite can prove', () => {
    expect(tableContractProblems(routes, routeClassification)).toStrictEqual([]);
  });

  test('security/AC-11: a route that is not in routeClassification is red with the name of the route', () => {
    const problems = classificationProblems({
      routes: ['GET /accounts', 'GET /new/:id'],
      classification: { 'GET /accounts': { scope: 'admin' } },
      resources: {},
      ownerTables: [],
    });

    expect(problems).toStrictEqual(["route 'GET /new/:id' is not in APP_ROUTES (test/security/app/resources.ts)"]);
  });

  test('security/AC-11: an outdated entry in routeClassification (route not in the registry) is red', () => {
    const problems = classificationProblems({
      routes: ['GET /accounts'],
      classification: { 'GET /accounts': { scope: 'admin' }, 'GET /gone': { scope: 'admin' } },
      resources: {},
      ownerTables: [],
    });

    expect(problems).toStrictEqual(["routeClassification holds 'GET /gone', but that route is not in the registry"]);
  });

  test('security/AC-11: an owner route to an undeclared resource is red with the name of route and resource', () => {
    const problems = classificationProblems({
      routes: ['GET /invoices'],
      classification: { 'GET /invoices': { scope: 'owner', resource: 'invoices', action: 'list' } },
      resources: {},
      ownerTables: [],
    });

    expect(problems).toStrictEqual([
      "route 'GET /invoices' points to resource 'invoices', which is not in APP_RESOURCES (test/security/app/resources.ts)",
    ]);
  });

  test('security/AC-11: an owner table without an entry in resources is red with the name of the table', () => {
    const probes = { table: 'public.security_probes', sample: { create: {}, createSecond: {} }, list: 'GET /probes' };
    const problems = classificationProblems({
      routes: [],
      classification: {},
      resources: { security_probes: probes },
      ownerTables: ['public.security_probes', 'public.invoices'],
    });

    expect(problems).toStrictEqual([
      "owner table 'public.invoices' has no entry in APP_RESOURCES (test/security/app/resources.ts)",
    ]);
  });

  test('security/AC-11: the direct database check is red for an owner table without an entry in resources', async () => {
    const problems = await tableOwnerProblems(ep.players, {});

    expect(problems).toContain(
      'public.security_probes: owner table without an entry in APP_RESOURCES (test/security/app/resources.ts)',
    );
  });

  test('security/AC-11: every route of the registry has a derivable sample input or one declared in resources.ts', () => {
    for (const route of routes) {
      expect(() => sampleForRoute(route), routeLabel(route)).not.toThrow();
    }
  });
});
