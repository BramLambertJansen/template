import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { routes } from '../../src/api/app.ts';
import { encodeCursor } from '../../src/core/shared/cursor.ts';
import {
  classificatieProblemen,
  eigenaarApiProblemen,
  eigenaarTabellen,
  echteZender,
  spoofApiProblemen,
  spoofDbProblemen,
  strictProblemen,
  tabelEigenaarProblemen,
  tabelEigenaarVerslag,
} from './controles.ts';
import { createSecurityFixtures, routeLabel } from './fixtures.ts';
import {
  EIGENAAR_ROUTES,
  openEigenaarProbe,
  probeClassificatieProblemen,
  type EigenaarProbe,
} from './probe-eigenaar.ts';
import { routeClassificatie, resources, sampleVoor } from './resources.ts';

// Generic security suite, part 2 (spec security-suite, AC-8 to AC-11): ownership of A against B, on the database and via
// the API, and the fail-closed classification. Runs against the probe resource (public.security_probes, built from the
// generator template in a transaction that is rolled back) and the probe app; every owner table and owner route of the real
// registry takes part automatically. Real database and RLS; only the session of the probe app comes from the test gateway
// of asUser (see fixtures.ts). `pnpm test:db`.
const LANG = 120_000;

let ep: EigenaarProbe;
// The probe transaction builds public.security_probes with a foreign key to better_auth."user" and for that holds a lock on
// that table until it rolls back. A test that creates real accounts (Better Auth, own connection) therefore runs outside
// this pair of hooks, otherwise the insert of the user waits until the statement timeout. As long as there was no owner
// resource, no test reached that path.
function metEigenaarProbe(): void {
  beforeEach(async () => {
    ep = await openEigenaarProbe();
  }, LANG);
  afterEach(async () => {
    await ep.sluit();
  });
}

describe('security/AC-8: ownership on the database', { timeout: LANG }, () => {
  metEigenaarProbe();
  test('security/AC-8: the catalogue holds the probe table as owner table (the check is not empty)', async () => {
    expect(await eigenaarTabellen(ep.spelers)).toContain('public.security_probes');
  });

  test('security/AC-8: on every owner table B touches 0 rows with select, update and delete and the row of A stays unchanged', async () => {
    // Besides the problems the report gives the notices (spec suite-volgt-contract, design 4): a skipped update trial
    // on a table without UPDATE privilege thus shows in the test output.
    const verslag = await tabelEigenaarVerslag(ep.spelers, resources);
    for (const melding of verslag.meldingen) console.info(melding);
    expect(verslag.problemen).toStrictEqual([]);
  });
});

describe('security/AC-9: ownership via the API', { timeout: LANG }, () => {
  metEigenaarProbe();

  test('security/AC-9: the probe routes cover all five actions of the resource', () => {
    const acties = Object.values(ep.opzet().classificatie).flatMap((klasse) =>
      klasse.scope === 'eigenaar' ? [klasse.actie] : [],
    );
    expect(acties.sort()).toStrictEqual(['create', 'delete', 'list', 'read', 'update']);
  });

  test('security/AC-9: B gets 404 NOT_FOUND on the id of A (equal to an unknown id) and the list of B holds nothing of A', async () => {
    expect(await eigenaarApiProblemen(ep.opzet())).toStrictEqual([]);
  });

  test('security/AC-9: a cursor before the row of A (all rows come after it) gives B nothing of A', async () => {
    const opzet = ep.opzet();
    const maak = await opzet.zend('A', {
      method: 'POST',
      pad: '/probes',
      params: {},
      invoer: { label: 'securitytest-cursor' },
    });
    const aId = z.object({ id: z.string() }).parse(maak.json).id;

    const bAntwoord = await opzet.zend('B', {
      method: 'GET',
      pad: '/probes',
      params: {},
      invoer: { cursor: encodeCursor({ id: '00000000-0000-4000-8000-000000000000' }), limit: 100 },
    });

    expect(maak.status, maak.tekst).toBe(200);
    expect(bAntwoord.status, bAntwoord.tekst).toBe(200);
    expect(bAntwoord.tekst).not.toContain(aId);
    expect(bAntwoord.tekst).not.toContain('securitytest-cursor');
  });
});

describe('security/AC-9: ownership via the API with real accounts', { timeout: LANG }, () => {
  test('security/AC-9: every owner route of the real registry gets the A-against-B tests with real accounts and cookies', async () => {
    const eigenaarRoutes = Object.entries(routeClassificatie).filter(([, klasse]) => klasse.scope === 'eigenaar');
    if (eigenaarRoutes.length === 0) {
      // The template has no owner resource: the registry holds only own-account and admin routes.
      expect(Object.keys(routeClassificatie).sort()).toStrictEqual(routes.map(routeLabel).sort());
      return;
    }
    const t = createSecurityFixtures();
    try {
      for (const [naam, regel] of Object.entries(resources)) {
        const classificatie = Object.fromEntries(
          eigenaarRoutes.filter(([, klasse]) => klasse.scope === 'eigenaar' && klasse.resource === naam),
        );
        if (Object.keys(classificatie).length === 0) continue;
        const rol = regel.rol ?? 'user';
        const opzet = {
          zend: echteZender(t, rol),
          classificatie,
          resources: { [naam]: regel },
          routes,
          gebruikers: { A: (await t.A(rol)).userId, B: (await t.B(rol)).userId },
          // The signed URL of a resource with `afronden` (files) is a URL on the app itself.
          fetch: (request: Request) => Promise.resolve(t.app.fetch(request)),
        };
        expect(await eigenaarApiProblemen(opzet)).toStrictEqual([]);
        expect(await spoofApiProblemen(opzet)).toStrictEqual([]);
      }
    } finally {
      await t.close();
    }
  });
});

describe('security/AC-10: owner_id, id and created_at cannot be chosen', { timeout: LANG }, () => {
  metEigenaarProbe();

  test('security/AC-10: directly on the database an insert or update with owner_id of B, its own owner_id, id or created_at fails with 42501', async () => {
    expect(await spoofDbProblemen(ep.spelers, resources)).toStrictEqual([]);
  });

  test('security/AC-10: via the API input owner_id, id and created_at give 400 VALIDATION and nothing changes', async () => {
    expect(await spoofApiProblemen(ep.opzet())).toStrictEqual([]);
  });

  test('security/AC-10: every route of the registry and of the probe app has a strict input', () => {
    expect(strictProblemen(routes)).toStrictEqual([]);
    expect(strictProblemen(EIGENAAR_ROUTES)).toStrictEqual([]);
  });
});

describe('security/AC-11: fail-closed classification', { timeout: LANG }, () => {
  metEigenaarProbe();

  const labels = routes.map(routeLabel);

  test('security/AC-11: every route of the registry is in routeClassificatie and every owner table in resources', async () => {
    const tabellen = await eigenaarTabellen(ep.spelers);

    expect(
      classificatieProblemen({
        routes: labels,
        classificatie: routeClassificatie,
        resources,
        eigenaarTabellen: tabellen,
      }),
    ).toStrictEqual([]);
    expect(probeClassificatieProblemen(tabellen)).toStrictEqual([]);
  });

  test('security/AC-11: a route that is not in routeClassificatie is red with the name of the route', () => {
    const problemen = classificatieProblemen({
      routes: ['GET /accounts', 'GET /new/:id'],
      classificatie: { 'GET /accounts': { scope: 'admin' } },
      resources: {},
      eigenaarTabellen: [],
    });

    expect(problemen).toStrictEqual(["route 'GET /new/:id' is not in APP_ROUTES (test/security/app/resources.ts)"]);
  });

  test('security/AC-11: an outdated entry in routeClassificatie (route not in the registry) is red', () => {
    const problemen = classificatieProblemen({
      routes: ['GET /accounts'],
      classificatie: { 'GET /accounts': { scope: 'admin' }, 'GET /gone': { scope: 'admin' } },
      resources: {},
      eigenaarTabellen: [],
    });

    expect(problemen).toStrictEqual(["routeClassificatie holds 'GET /gone', but that route is not in the registry"]);
  });

  test('security/AC-11: an owner route to an undeclared resource is red with the name of route and resource', () => {
    const problemen = classificatieProblemen({
      routes: ['GET /invoices'],
      classificatie: { 'GET /invoices': { scope: 'eigenaar', resource: 'invoices', actie: 'list' } },
      resources: {},
      eigenaarTabellen: [],
    });

    expect(problemen).toStrictEqual([
      "route 'GET /invoices' points to resource 'invoices', which is not in APP_RESOURCES (test/security/app/resources.ts)",
    ]);
  });

  test('security/AC-11: an owner table without an entry in resources is red with the name of the table', () => {
    const probes = { tabel: 'public.security_probes', sample: { create: {}, createTweede: {} }, lijst: 'GET /probes' };
    const problemen = classificatieProblemen({
      routes: [],
      classificatie: {},
      resources: { security_probes: probes },
      eigenaarTabellen: ['public.security_probes', 'public.invoices'],
    });

    expect(problemen).toStrictEqual([
      "owner table 'public.invoices' has no entry in APP_RESOURCES (test/security/app/resources.ts)",
    ]);
  });

  test('security/AC-11: the direct database check is red for an owner table without an entry in resources', async () => {
    const problemen = await tabelEigenaarProblemen(ep.spelers, {});

    expect(problemen).toContain(
      'public.security_probes: owner table without an entry in APP_RESOURCES (test/security/app/resources.ts)',
    );
  });

  test('security/AC-11: every route of the registry has a derivable sample input or one declared in resources.ts', () => {
    for (const route of routes) {
      expect(() => sampleVoor(route), routeLabel(route)).not.toThrow();
    }
  });
});
