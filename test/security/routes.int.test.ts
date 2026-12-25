import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { routes } from '../../src/api/app.ts';
import {
  ac4Gevallen,
  ac5Gevallen,
  appUseVerschil,
  beheerrollenMet,
  beheerVerschil,
  createSecurityFixtures,
  foutvormProblemen,
  heeftBody,
  metVeld,
  mfaDoorgangProbleem,
  onjuisteVelden,
  openProbe,
  oracleSleutelsVerschil,
  routeLabel,
  teGroteBody,
  verplichteVelden,
  verwachteUitkomst,
  zonderVeld,
  type ActorSoort,
  type Antwoord,
  type AppRoute,
  type Probe,
  type Verzoek,
} from './fixtures.ts';
import { sampleVoor } from './resources.ts';

// Generic security suite, part 1 (spec security-suite, AC-1 to AC-7): every route from the registry (`routes` in
// src/api/app.ts) gets session, permission, MFA, input and error-shape tests, without anything to write per route.
// Real stack: Better Auth sessions, Postgres with RLS, Mailpit; nothing mocked. Runs via `pnpm test:db`.
// Only refusals are called: every request ends before the handler (401, 403, 400 or 413). One exception
// (spec suite-volgt-contract, design 5): AC-5 calls with '<rol>Mfa' the handler of every GET of an admin role; good is
// only 200 or 404 NOT_FOUND (mfaDoorgangProbleem). Samples come via sampleVoor, so an entry in routeSamples also holds
// here. The actor kinds come from the role registry (design 7): AC-4 and AC-5 iterate over ac4Gevallen and ac5Gevallen.
const LANG = 120_000;
const t = createSecurityFixtures();
afterAll(async () => {
  await t.close();
});

type Ac = 'AC-2' | 'AC-3' | 'AC-4' | 'AC-5' | 'AC-6';
const bezocht: Record<Ac, Set<string>> = {
  'AC-2': new Set(),
  'AC-3': new Set(),
  'AC-4': new Set(),
  'AC-5': new Set(),
  'AC-6': new Set(),
};
// Every error response from AC-2 to AC-6, for the final check of AC-7.
const grootboek: { readonly ac: Ac; readonly label: string; readonly antwoord: Antwoord }[] = [];

const perRoute = routes.map((route) => [routeLabel(route), route] as const);
const codeVan = (antwoord: Antwoord): string | undefined => {
  const gelezen = z.object({ code: z.string() }).safeParse(antwoord.json);
  return gelezen.success ? gelezen.data.code : undefined;
};

// The refusal the oracle prescribes; an allowed combination is never called in this suite.
function weigering(soort: ActorSoort, route: AppRoute): { status: number; code: string } {
  const uitkomst = verwachteUitkomst(soort, route.contract.permission);
  if (uitkomst.toegestaan)
    throw new Error(`${soort} may ${routeLabel(route)} according to the oracle: that is no refusal`);
  return { status: uitkomst.status, code: uitkomst.code };
}

// One refusal: status and code match and the error shape is { code, requestId } (AC-7), and the route counts for AC-1.
function verwachtFout(
  { ac, label, antwoord }: { ac: Ac; label: string; antwoord: Antwoord },
  verwacht: { status: number; code: string },
) {
  bezocht[ac].add(label);
  grootboek.push({ ac, label, antwoord });
  expect(
    { status: antwoord.status, code: codeVan(antwoord) },
    `${ac} ${label}: ${antwoord.tekst.slice(0, 200)}`,
  ).toStrictEqual(verwacht);
  expect(foutvormProblemen(antwoord), `${ac} ${label}: error shape`).toStrictEqual([]);
}

describe('security/AC-2: no session', { timeout: LANG }, () => {
  test.each(perRoute)(
    'security/AC-2: %s without a cookie gives 401 UNAUTHENTICATED { code, requestId }',
    async (label, route) => {
      const antwoord = await t.stuurAls('geenSessie', route, { sample: sampleVoor(route) });

      verwachtFout({ ac: 'AC-2', label, antwoord }, { status: 401, code: 'UNAUTHENTICATED' });
    },
  );
});

describe('security/AC-3: expired session', { timeout: LANG }, () => {
  const gevallen = routes.flatMap((route) =>
    (['absoluut', 'idle'] as const).map((variant) => [variant, routeLabel(route), route] as const),
  );
  const zichtbaar = (staat: Awaited<ReturnType<typeof t.bijwerkingen>>) => ({
    gebruikers: staat.gebruikers,
    voorbeelden: staat.voorbeelden,
  });

  test.each(gevallen)(
    'security/AC-3: %s expired session on %s gives 401 UNAUTHENTICATED and changes nothing',
    async (variant, label, route) => {
      const bron = await t.verlopenBron();
      const browser = await t.verlopenBrowser(variant);
      const voor = await t.bijwerkingen();

      const antwoord = await t.stuurMetBrowser(browser, route, { sample: sampleVoor(route) });

      verwachtFout({ ac: 'AC-3', label, antwoord }, { status: 401, code: 'UNAUTHENTICATED' });
      expect(zichtbaar(await t.bijwerkingen(voor.ids))).toStrictEqual(zichtbaar(voor));
      // The valid first session of the same account is not revoked by the expired request.
      expect((await t.call(bron.browser, 'GET /api/me')).status).toBe(200);
    },
  );
});

describe('security/AC-4: rights per permission and role', { timeout: LANG }, () => {
  test('security/AC-4: the permission oracle has exactly the keys of permissions.names', () => {
    expect(oracleSleutelsVerschil()).toStrictEqual({ alleenInOracle: [], alleenInTabel: [] });
  });

  test("security/AC-4: every role from the registry is in PERMISSIE_ORACLE['app.use'] (core gives app.use to every role)", () => {
    const ontbreekt = appUseVerschil();

    expect(
      ontbreekt,
      ontbreekt
        .map(
          (rol) =>
            `add '${rol}' to APP_ROLE_GRANTS['app.use'] and to every permission the role gets (test/security/app/oracle.ts)`,
        )
        .join('; '),
    ).toStrictEqual([]);
  });

  test('security/AC-4: MFA_ROLLEN names exactly the admin roles of the registry', () => {
    const verschil = beheerVerschil();

    expect(
      verschil,
      verschil
        .map(
          (rol) => `put '${rol}' in APP_MFA_ROLES if it counts as admin, otherwise not (test/security/app/oracle.ts)`,
        )
        .join('; '),
    ).toStrictEqual([]);
  });

  // Only the combinations the oracle refuses with FORBIDDEN; an allowed call would run the handler (acceptance test of
  // the resource), an MFA_REQUIRED pair belongs to AC-5.
  const geweigerd = ac4Gevallen(routes).map(({ soort, route }) => [soort, routeLabel(route), route] as const);

  test.each(geweigerd)(
    'security/AC-4: %s on %s gives 403 FORBIDDEN and the handler did not run',
    async (soort, label, route) => {
      const voor = await t.bijwerkingen();

      const antwoord = await t.stuurAls(soort, route, { sample: sampleVoor(route) });

      verwachtFout({ ac: 'AC-4', label, antwoord }, weigering(soort, route));
      expect(await t.bijwerkingen(voor.ids)).toStrictEqual(voor);
    },
  );
});

describe('security/AC-5: MFA for admin roles', { timeout: LANG }, () => {
  const gevallen = ac5Gevallen(routes).map(({ soort, route }) => [soort, routeLabel(route), route] as const);
  const isDoorgang = (soort: string, route: AppRoute): boolean =>
    verwachteUitkomst(soort, route.contract.permission).toegestaan;
  const zonderMfa = gevallen.filter(([soort, , route]) => !isDoorgang(soort, route));

  test.each(zonderMfa)(
    'security/AC-5: %s on %s gives 403 MFA_REQUIRED and the handler did not run',
    async (soort, label, route) => {
      const voor = await t.bijwerkingen();

      const antwoord = await t.stuurAls(soort, route, { sample: sampleVoor(route) });

      verwachtFout({ ac: 'AC-5', label, antwoord }, weigering(soort, route));
      expect(weigering(soort, route).code).toBe('MFA_REQUIRED');
      expect(await t.bijwerkingen(voor.ids)).toStrictEqual(voor);
    },
  );

  // With MFA only on routes without side effects (GET, that is how ac5Gevallen supplies them); the positive flow of write
  // routes is the acceptance test of the resource.
  const doorgang = gevallen.filter(([soort, , route]) => isDoorgang(soort, route));

  test.each(doorgang)(
    'security/AC-5: %s on %s gets past the MFA check (200 or 404 NOT_FOUND)',
    async (soort, _, route) => {
      expect(route.contract.method).toBe('GET');

      const antwoord = await t.stuurAls(soort, route, { sample: sampleVoor(route) });

      expect(mfaDoorgangProbleem(antwoord)).toBeUndefined();
    },
  );
});

// The invalid variants of a route: unknown field, missing mandatory field, wrong type per field, broken JSON, array body.
function ongeldigeGevallen(route: AppRoute): { readonly omschrijving: string; readonly verzoek: Verzoek }[] {
  const sample = sampleVoor(route);
  const gevallen = [
    { omschrijving: 'unknown field', verzoek: { sample: metVeld(sample, 'securitytest_unknown', 1) } },
    ...verplichteVelden(route).map((veld) => ({
      omschrijving: `missing field '${veld}'`,
      verzoek: { sample: zonderVeld(sample, veld) },
    })),
    ...onjuisteVelden(route).map(({ veld, waarde }) => ({
      omschrijving: `wrong type for '${veld}'`,
      verzoek: { sample: metVeld(sample, veld, waarde) },
    })),
  ];
  if (!heeftBody(route.contract.method)) return gevallen;
  return [
    ...gevallen,
    { omschrijving: 'broken JSON', verzoek: { sample, ruw: '{"broken":' } },
    { omschrijving: 'arraybody', verzoek: { sample, ruw: '[]' } },
  ];
}

describe('security/AC-6: invalid input', { timeout: LANG }, () => {
  // Validation comes before the role check (spec); a plain user therefore suffices for every route.
  test.each(perRoute)(
    'security/AC-6: invalid input on %s gives 400 VALIDATION and the handler did not run',
    async (label, route) => {
      const voor = await t.bijwerkingen();
      const afwijkingen: string[] = [];

      for (const { omschrijving, verzoek } of ongeldigeGevallen(route)) {
        const antwoord = await t.stuurAls('user', route, verzoek);
        grootboek.push({ ac: 'AC-6', label, antwoord });
        if (antwoord.status !== 400 || codeVan(antwoord) !== 'VALIDATION') {
          afwijkingen.push(
            `${omschrijving}: expected 400 VALIDATION, got ${String(antwoord.status)} ${antwoord.tekst.slice(0, 120)}`,
          );
        }
        afwijkingen.push(...foutvormProblemen(antwoord).map((probleem) => `${omschrijving}: ${probleem}`));
      }

      bezocht['AC-6'].add(label);
      expect(afwijkingen).toStrictEqual([]);
      expect(await t.bijwerkingen(voor.ids)).toStrictEqual(voor);
    },
  );

  const metBody = perRoute.filter(([, route]) => route.contract.method !== 'GET');

  test.each(metBody)(
    'security/AC-6: a body above MAX_BODY_BYTES on %s gives 413 PAYLOAD_TOO_LARGE',
    async (label, route) => {
      const antwoord = await t.stuurAls('user', route, { sample: sampleVoor(route), ruw: teGroteBody() });

      grootboek.push({ ac: 'AC-6', label, antwoord });
      expect({ status: antwoord.status, code: codeVan(antwoord) }).toStrictEqual({
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
      });
      expect(foutvormProblemen(antwoord)).toStrictEqual([]);
    },
  );
});

describe('security/AC-7: error shape', { timeout: LANG }, () => {
  let probe: Probe;
  beforeAll(async () => {
    probe = await openProbe();
  }, LANG);
  afterAll(async () => {
    await probe.sluit();
  });

  const databasepaden = [
    {
      pad: '23505 (duplicate key)',
      rol: 'user',
      method: 'POST',
      url: '/probes/duplicate',
      status: 409,
      code: 'ALREADY_EXISTS',
    },
    {
      pad: '23503 (unknown target)',
      rol: 'admin',
      method: 'POST',
      url: '/probes/unknown-target',
      status: 404,
      code: 'NOT_FOUND',
    },
    {
      pad: '42501 (no privilege)',
      rol: 'user',
      method: 'POST',
      url: '/probes/forbidden',
      status: 403,
      code: 'FORBIDDEN',
    },
    {
      pad: 'unexpected database error',
      rol: 'user',
      method: 'GET',
      url: '/probes/divide-by-zero',
      status: 500,
      code: 'INTERNAL_ERROR',
    },
    {
      pad: 'unexpected exception',
      rol: 'user',
      method: 'GET',
      url: '/probes/exception',
      status: 500,
      code: 'INTERNAL_ERROR',
    },
  ] as const;

  test.each(databasepaden)(
    'security/AC-7: database error path $pad of the probe app gives exactly { code, requestId }',
    async ({ rol, method, url, status, code }) => {
      // onError logs unexpected errors to the console; only silence it here, the error itself stays real.
      const stil = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        const gebruiker = await probe.db.asUser(rol);

        const antwoord = await probe.stuur(probe.appVoor(gebruiker), method, url);

        expect({ status: antwoord.status, code: codeVan(antwoord) }, antwoord.tekst.slice(0, 200)).toStrictEqual({
          status,
          code,
        });
        expect(foutvormProblemen(antwoord)).toStrictEqual([]);
      } finally {
        stil.mockRestore();
      }
    },
  );

  test('security/AC-7: every error response from AC-2 to AC-6 is exactly { code, requestId } with requestId equal to X-Request-Id', () => {
    const problemen = grootboek.flatMap(({ ac, label, antwoord }) =>
      foutvormProblemen(antwoord).map((probleem) => `${ac} ${label}: ${probleem}`),
    );
    // Red when an earlier group recorded nothing (then nothing was checked).
    const aantal = (ac: Ac) => grootboek.filter((regel) => regel.ac === ac).length;

    expect(problemen).toStrictEqual([]);
    expect(aantal('AC-2')).toBeGreaterThanOrEqual(routes.length);
    expect(aantal('AC-3')).toBeGreaterThanOrEqual(routes.length * 2);
    expect(aantal('AC-4')).toBeGreaterThanOrEqual(routes.length);
    expect(aantal('AC-5')).toBeGreaterThanOrEqual(
      routes.filter((route) => beheerrollenMet(route.contract.permission).length > 0).length,
    );
    expect(aantal('AC-6')).toBeGreaterThanOrEqual(routes.length);
  });
});

describe('security/AC-1: the whole route registry', () => {
  test('security/AC-1: every route from routes is iterated by AC-2 to AC-6; the number of iterations is routes.length', () => {
    const alle = perRoute.map(([label]) => label).sort();
    const beheer = routes
      .filter((route) => beheerrollenMet(route.contract.permission).length > 0)
      .map(routeLabel)
      .sort();

    expect(routes.length).toBeGreaterThan(0);
    expect(new Set(alle).size).toBe(routes.length);
    for (const ac of ['AC-2', 'AC-3', 'AC-4', 'AC-6'] as const) {
      expect([...bezocht[ac]].sort(), ac).toStrictEqual(alle);
      expect(bezocht[ac].size, ac).toBe(routes.length);
    }
    expect([...bezocht['AC-5']].sort()).toStrictEqual(beheer);
  });
});
