import { describe, expect, test } from 'vitest';
import { routes } from '../../src/api/app.ts';
import {
  classificatieProblemen,
  eigenaarApiProblemen,
  eigenaarTabellen,
  spoofApiProblemen,
  spoofDbProblemen,
  strictProblemen,
  tabelEigenaarProblemen,
} from './controles.ts';
import { routeLabel } from './fixtures.ts';
import {
  EIGENAAR_ROUTES,
  EIGENAAR_ROUTES_LOS,
  EIGENAAR_ROUTES_ONEINDIG,
  openEigenaarProbe,
  probeClassificatieProblemen,
  type EigenaarProbe,
} from './probe-eigenaar.ts';
import { resources, routeClassificatie } from './resources.ts';

// The suite tests itself (spec security-suite, AC-13): the probe resource from the generator template is green, and every
// deliberately broken variant turns the matching check red. The proof is to call the check function on the broken variant
// and read its problems, not to let the suite fail. Every variant runs in its own transaction that is rolled back.
const LANG = 120_000;
const SELECT_POLICY = 'security_probes_select_own';

async function metProbe<T>(voorbereiding: readonly string[], werk: (ep: EigenaarProbe) => Promise<T>): Promise<T> {
  const ep = await openEigenaarProbe();
  try {
    await ep.alsEigenaar(voorbereiding);
    return await werk(ep);
  } finally {
    await ep.sluit();
  }
}

describe('security/AC-13: the suite tests itself', { timeout: LANG }, () => {
  test('security/AC-13: the good probe resource is green for every check of AC-8 to AC-11', async () => {
    // Every check gets its own transaction that is rolled back: they all create rows with the same sample, and the unique
    // index (owner_id, label) allows that only once per transaction.
    const problemen = {
      tabel: await metProbe([], (ep) => tabelEigenaarProblemen(ep.spelers, resources)),
      spoofDb: await metProbe([], (ep) => spoofDbProblemen(ep.spelers, resources)),
      api: await metProbe([], (ep) => eigenaarApiProblemen(ep.opzet())),
      spoofApi: await metProbe([], (ep) => spoofApiProblemen(ep.opzet())),
      classificatie: await metProbe([], async (ep) => probeClassificatieProblemen(await eigenaarTabellen(ep.spelers))),
      strict: strictProblemen(EIGENAAR_ROUTES),
    };

    expect(problemen).toStrictEqual({ tabel: [], spoofDb: [], api: [], spoofApi: [], classificatie: [], strict: [] });
  });

  test('security/AC-13: a removed policy turns AC-8 red', async () => {
    const problemen = await metProbe([`drop policy ${SELECT_POLICY} on public.security_probes`], (ep) =>
      tabelEigenaarProblemen(ep.spelers, resources),
    );

    expect(problemen.length).toBeGreaterThan(0);
    expect(problemen.every((probleem) => probleem.startsWith('public.security_probes: '))).toBe(true);
  });

  test('security/AC-13: using (true) on the select policy turns AC-8 red: B touches the row of A', async () => {
    const voorbereiding = [
      `drop policy ${SELECT_POLICY} on public.security_probes`,
      `create policy ${SELECT_POLICY} on public.security_probes for select to app_authenticated using (true)`,
    ];

    const problemen = await metProbe(voorbereiding, (ep) => tabelEigenaarProblemen(ep.spelers, resources));

    expect(problemen).toContain('public.security_probes: B touches via select 1 row(s) of A');
  });

  test('security/AC-13: using (true) on the select policy turns AC-9 red: B sees the row of A in the list and on read', async () => {
    const voorbereiding = [
      `drop policy ${SELECT_POLICY} on public.security_probes`,
      `create policy ${SELECT_POLICY} on public.security_probes for select to app_authenticated using (true)`,
    ];

    const problemen = await metProbe(voorbereiding, (ep) => eigenaarApiProblemen(ep.opzet()));

    expect(
      problemen.some((probleem) => probleem.includes('the list of B') && probleem.includes('holds a row of A')),
    ).toBe(true);
    expect(problemen.some((probleem) => probleem.includes('B read on a row of A gave 200'))).toBe(true);
  });

  test.each(['update', 'delete'] as const)(
    'security/AC-13: only the %s policy with using (true) turns AC-8 red: B touches the row of A',
    async (actie) => {
      const naam = `security_probes_${actie}_own`;
      const voorbereiding = [
        `drop policy ${naam} on public.security_probes`,
        `create policy ${naam} on public.security_probes for ${actie} to app_authenticated using (true)${actie === 'update' ? ' with check (true)' : ''}`,
      ];

      const problemen = await metProbe(voorbereiding, (ep) => tabelEigenaarProblemen(ep.spelers, resources));

      expect(problemen).toContain(`public.security_probes: B touches via ${actie} 1 row(s) of A`);
    },
  );

  test('security/AC-13: a list with a cursor that never ends turns AC-9 red instead of stopping silently', async () => {
    const problemen = await metProbe([], (ep) => eigenaarApiProblemen(ep.opzet(EIGENAAR_ROUTES_ONEINDIG)));

    expect(problemen.some((probleem) => probleem.includes('check aborted') && probleem.includes('cursor'))).toBe(true);
  });

  test('security/AC-13: a sample.update with a column without update privilege turns AC-8 red with a hint', async () => {
    const regel = resources.security_probes;
    if (regel === undefined) throw new Error('resources.security_probes is missing');
    const ongeldig = {
      security_probes: { ...regel, sample: { ...regel.sample, update: { created_at: '2020-01-01T00:00:00Z' } } },
    };

    const problemen = await metProbe([], (ep) => tabelEigenaarProblemen(ep.spelers, ongeldig));

    expect(problemen.some((probleem) => probleem.includes('choose an updatable column in sample.update'))).toBe(true);
  });

  test('security/AC-13: a column privilege on owner_id turns AC-10 red: A can choose its own owner_id', async () => {
    const voorbereiding = ['grant insert (owner_id), update (owner_id) on public.security_probes to app_authenticated'];

    const problemen = await metProbe(voorbereiding, (ep) => spoofDbProblemen(ep.spelers, resources));

    expect(problemen.some((probleem) => probleem.includes('A insert with its own owner_id'))).toBe(true);
    expect(problemen.some((probleem) => probleem.includes('A update with its own owner_id'))).toBe(true);
  });

  test('security/AC-13: a route without strict input turns AC-10 red: owner_id is silently ignored', async () => {
    const problemen = await metProbe([], async (ep) => ({
      api: await spoofApiProblemen(ep.opzet(EIGENAAR_ROUTES_LOS)),
      strict: strictProblemen(EIGENAAR_ROUTES_LOS),
    }));

    expect(problemen.strict).toStrictEqual(["route 'POST /probes': input is not strict"]);
    expect(
      problemen.api.some((probleem) =>
        probleem.includes('create with fields (label, owner_id) gave 409 ALREADY_EXISTS'),
      ),
    ).toBe(true);
  });

  test('security/AC-13: an invalid sample.spoof turns AC-10 red, not green through a validation error on another field', async () => {
    const problemen = await metProbe([], (ep) => {
      const opzet = ep.opzet();
      const regel = resources.security_probes;
      if (regel === undefined) throw new Error('resources.security_probes is missing');
      const ongeldig = { ...regel, sample: { ...regel.sample, spoof: { label: '' } } };
      return spoofApiProblemen({ ...opzet, resources: { security_probes: ongeldig } });
    });

    expect(problemen.some((probleem) => probleem.includes('create without a spoof field gave 400'))).toBe(true);
  });

  test('security/AC-13: without sample.spoof AC-10 via the API is red with a hint (fail-closed)', async () => {
    const problemen = await metProbe([], (ep) => {
      const regel = resources.security_probes;
      if (regel === undefined) throw new Error('resources.security_probes is missing');
      const zonderSpoof = { create: regel.sample.create, createTweede: regel.sample.createTweede };
      return spoofApiProblemen({ ...ep.opzet(), resources: { security_probes: { ...regel, sample: zonderSpoof } } });
    });

    expect(problemen.some((probleem) => probleem.includes('sample.spoof is missing'))).toBe(true);
  });

  test('security/AC-13: a route outside routeClassificatie turns AC-11 red', () => {
    const problemen = classificatieProblemen({
      routes: [...routes.map(routeLabel), 'DELETE /new/:id'],
      classificatie: routeClassificatie,
      resources,
      eigenaarTabellen: [],
    });

    expect(problemen).toStrictEqual([
      "route 'DELETE /new/:id' is not in routeClassificatie (test/security/resources.ts)",
    ]);
  });
});
