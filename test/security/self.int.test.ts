import { describe, expect, test } from 'vitest';
import {
  classificationProblems,
  ownerApiProblems,
  ownerTables,
  spoofApiProblems,
  spoofDbProblems,
  strictProblems,
  tableOwnerProblems,
} from './controles.ts';
import {
  OWNER_ROUTES,
  OWNER_ROUTES_LOOSE,
  OWNER_ROUTES_ENDLESS,
  openOwnerProbe,
  probeClassificationProblems,
  type OwnerProbe,
} from './probe-eigenaar.ts';
import { resources } from './resources.ts';

// The suite tests itself (spec security-suite, AC-13): the probe resource from the generator template is green, and every
// deliberately broken variant turns the matching check red. The proof is to call the check function on the broken variant
// and read its problems, not to let the suite fail. Every variant runs in its own transaction that is rolled back.
const LANG = 120_000;
const SELECT_POLICY = 'security_probes_select_own';

async function withProbe<T>(preparation: readonly string[], work: (ep: OwnerProbe) => Promise<T>): Promise<T> {
  const ep = await openOwnerProbe();
  try {
    await ep.asOwner(preparation);
    return await work(ep);
  } finally {
    await ep.close();
  }
}

describe('security/AC-13: the suite tests itself', { timeout: LANG }, () => {
  test('security/AC-13: the good probe resource is green for every check of AC-8 to AC-11', async () => {
    // Every check gets its own transaction that is rolled back: they all create rows with the same sample, and the unique
    // index (owner_id, label) allows that only once per transaction.
    const problems = {
      tabel: await withProbe([], (ep) => tableOwnerProblems(ep.players, resources)),
      spoofDb: await withProbe([], (ep) => spoofDbProblems(ep.players, resources)),
      api: await withProbe([], (ep) => ownerApiProblems(ep.setup())),
      spoofApi: await withProbe([], (ep) => spoofApiProblems(ep.setup())),
      classification: await withProbe([], async (ep) => probeClassificationProblems(await ownerTables(ep.players))),
      strict: strictProblems(OWNER_ROUTES),
    };

    expect(problems).toStrictEqual({ tabel: [], spoofDb: [], api: [], spoofApi: [], classification: [], strict: [] });
  });

  test('security/AC-13: a removed policy turns AC-8 red', async () => {
    const problems = await withProbe([`drop policy ${SELECT_POLICY} on public.security_probes`], (ep) =>
      tableOwnerProblems(ep.players, resources),
    );

    expect(problems.length).toBeGreaterThan(0);
    expect(problems.every((problem) => problem.startsWith('public.security_probes: '))).toBe(true);
  });

  test('security/AC-13: using (true) on the select policy turns AC-8 red: B touches the row of A', async () => {
    const preparation = [
      `drop policy ${SELECT_POLICY} on public.security_probes`,
      `create policy ${SELECT_POLICY} on public.security_probes for select to app_authenticated using (true)`,
    ];

    const problems = await withProbe(preparation, (ep) => tableOwnerProblems(ep.players, resources));

    expect(problems).toContain('public.security_probes: B touches via select 1 row(s) of A');
  });

  test('security/AC-13: using (true) on the select policy turns AC-9 red: B sees the row of A in the list and on read', async () => {
    const preparation = [
      `drop policy ${SELECT_POLICY} on public.security_probes`,
      `create policy ${SELECT_POLICY} on public.security_probes for select to app_authenticated using (true)`,
    ];

    const problems = await withProbe(preparation, (ep) => ownerApiProblems(ep.setup()));

    expect(problems.some((problem) => problem.includes('the list of B') && problem.includes('holds a row of A'))).toBe(
      true,
    );
    expect(problems.some((problem) => problem.includes('B read on a row of A gave 200'))).toBe(true);
  });

  test.each(['update', 'delete'] as const)(
    'security/AC-13: only the %s policy with using (true) turns AC-8 red: B touches the row of A',
    async (action) => {
      const name = `security_probes_${action}_own`;
      const preparation = [
        `drop policy ${name} on public.security_probes`,
        `create policy ${name} on public.security_probes for ${action} to app_authenticated using (true)${action === 'update' ? ' with check (true)' : ''}`,
      ];

      const problems = await withProbe(preparation, (ep) => tableOwnerProblems(ep.players, resources));

      expect(problems).toContain(`public.security_probes: B touches via ${action} 1 row(s) of A`);
    },
  );

  test('security/AC-13: a list with a cursor that never ends turns AC-9 red instead of stopping silently', async () => {
    const problems = await withProbe([], (ep) => ownerApiProblems(ep.setup(OWNER_ROUTES_ENDLESS)));

    expect(problems.some((problem) => problem.includes('check aborted') && problem.includes('cursor'))).toBe(true);
  });

  test('security/AC-13: a sample.update with a column without update privilege turns AC-8 red with a hint', async () => {
    const entry = resources.security_probes;
    if (entry === undefined) throw new Error('resources.security_probes is missing');
    const invalid = {
      security_probes: { ...entry, sample: { ...entry.sample, update: { created_at: '2020-01-01T00:00:00Z' } } },
    };

    const problems = await withProbe([], (ep) => tableOwnerProblems(ep.players, invalid));

    expect(problems.some((problem) => problem.includes('choose an updatable column in sample.update'))).toBe(true);
  });

  test('security/AC-13: a column privilege on owner_id turns AC-10 red: A can choose its own owner_id', async () => {
    const preparation = ['grant insert (owner_id), update (owner_id) on public.security_probes to app_authenticated'];

    const problems = await withProbe(preparation, (ep) => spoofDbProblems(ep.players, resources));

    expect(problems.some((problem) => problem.includes('A insert with its own owner_id'))).toBe(true);
    expect(problems.some((problem) => problem.includes('A update with its own owner_id'))).toBe(true);
  });

  test('security/AC-13: a route without strict input turns AC-10 red: owner_id is silently ignored', async () => {
    const problems = await withProbe([], async (ep) => ({
      api: await spoofApiProblems(ep.setup(OWNER_ROUTES_LOOSE)),
      strict: strictProblems(OWNER_ROUTES_LOOSE),
    }));

    expect(problems.strict).toStrictEqual(["route 'POST /probes': input is not strict"]);
    expect(
      problems.api.some((problem) => problem.includes('create with fields (label, owner_id) gave 409 ALREADY_EXISTS')),
    ).toBe(true);
  });

  test('security/AC-13: an invalid sample.spoof turns AC-10 red, not green through a validation error on another field', async () => {
    const problems = await withProbe([], (ep) => {
      const setup = ep.setup();
      const entry = resources.security_probes;
      if (entry === undefined) throw new Error('resources.security_probes is missing');
      const invalid = { ...entry, sample: { ...entry.sample, spoof: { label: '' } } };
      return spoofApiProblems({ ...setup, resources: { security_probes: invalid } });
    });

    expect(problems.some((problem) => problem.includes('create without a spoof field gave 400'))).toBe(true);
  });

  test('security/AC-13: without sample.spoof AC-10 via the API is red with a hint (fail-closed)', async () => {
    const problems = await withProbe([], (ep) => {
      const entry = resources.security_probes;
      if (entry === undefined) throw new Error('resources.security_probes is missing');
      const withoutSpoof = { create: entry.sample.create, createSecond: entry.sample.createSecond };
      return spoofApiProblems({ ...ep.setup(), resources: { security_probes: { ...entry, sample: withoutSpoof } } });
    });

    expect(problems.some((problem) => problem.includes('sample.spoof is missing'))).toBe(true);
  });

  test('security/AC-13: a route outside routeClassification turns AC-11 red', () => {
    const problems = classificationProblems({
      routes: ['GET /accounts', 'DELETE /new/:id'],
      classification: { 'GET /accounts': { scope: 'admin' } },
      resources: {},
      ownerTables: [],
    });

    expect(problems).toStrictEqual(["route 'DELETE /new/:id' is not in APP_ROUTES (test/security/app/resources.ts)"]);
  });
});
