import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { routes } from '../../src/api/app.ts';
import {
  ac4Cases,
  ac5Cases,
  appUseDifference,
  adminRolesWith,
  adminDifference,
  createSecurityFixtures,
  errorShapeProblems,
  hasBody,
  withField,
  mfaPassageProblem,
  wrongFields,
  openProbe,
  oracleKeysDifference,
  routeLabel,
  tooLargeBody,
  requiredFields,
  expectedOutcome,
  withoutField,
  type ActorKind,
  type Answer,
  type AppRoute,
  type Probe,
  type SentRequest,
} from './fixtures.ts';
import { sampleForRoute } from './resources.ts';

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
const visited: Record<Ac, Set<string>> = {
  'AC-2': new Set(),
  'AC-3': new Set(),
  'AC-4': new Set(),
  'AC-5': new Set(),
  'AC-6': new Set(),
};
// Every error response from AC-2 to AC-6, for the final check of AC-7.
const ledger: { readonly ac: Ac; readonly label: string; readonly answer: Answer }[] = [];

const perRoute = routes.map((route) => [routeLabel(route), route] as const);
const codeOf = (answer: Answer): string | undefined => {
  const parsed = z.object({ code: z.string() }).safeParse(answer.json);
  return parsed.success ? parsed.data.code : undefined;
};

// The refusal the oracle prescribes; an allowed combination is never called in this suite.
function refusal(kind: ActorKind, route: AppRoute): { status: number; code: string } {
  const outcome = expectedOutcome(kind, route.contract.permission);
  if (outcome.permitted)
    throw new Error(`${kind} may ${routeLabel(route)} according to the oracle: that is no refusal`);
  return { status: outcome.status, code: outcome.code };
}

// One refusal: status and code match and the error shape is { code, requestId } (AC-7), and the route counts for AC-1.
function expectError(
  { ac, label, answer }: { ac: Ac; label: string; answer: Answer },
  expected: { status: number; code: string },
) {
  visited[ac].add(label);
  ledger.push({ ac, label, answer });
  expect({ status: answer.status, code: codeOf(answer) }, `${ac} ${label}: ${answer.text.slice(0, 200)}`).toStrictEqual(
    expected,
  );
  expect(errorShapeProblems(answer), `${ac} ${label}: error shape`).toStrictEqual([]);
}

describe('security/AC-2: no session', { timeout: LANG }, () => {
  test.each(perRoute)(
    'security/AC-2: %s without a cookie gives 401 UNAUTHENTICATED { code, requestId }',
    async (label, route) => {
      const answer = await t.stuurAls('geenSessie', route, { sample: sampleForRoute(route) });

      expectError({ ac: 'AC-2', label, answer }, { status: 401, code: 'UNAUTHENTICATED' });
    },
  );
});

describe('security/AC-3: expired session', { timeout: LANG }, () => {
  const testCases = routes.flatMap((route) =>
    (['absoluut', 'idle'] as const).map((variant) => [variant, routeLabel(route), route] as const),
  );
  const visible = (state: Awaited<ReturnType<typeof t.bijwerkingen>>) => ({
    gebruikers: state.users,
    voorbeelden: state.examples,
  });

  test.each(testCases)(
    'security/AC-3: %s expired session on %s gives 401 UNAUTHENTICATED and changes nothing',
    async (variant, label, route) => {
      const source = await t.verlopenBron();
      const browser = await t.verlopenBrowser(variant);
      const before = await t.bijwerkingen();

      const answer = await t.stuurMetBrowser(browser, route, { sample: sampleForRoute(route) });

      expectError({ ac: 'AC-3', label, answer }, { status: 401, code: 'UNAUTHENTICATED' });
      expect(visible(await t.bijwerkingen(before.ids))).toStrictEqual(visible(before));
      // The valid first session of the same account is not revoked by the expired request.
      expect((await t.call(source.browser, 'GET /api/me')).status).toBe(200);
    },
  );
});

describe('security/AC-4: rights per permission and role', { timeout: LANG }, () => {
  test('security/AC-4: the permission oracle has exactly the keys of permissions.names', () => {
    expect(oracleKeysDifference()).toStrictEqual({ alleenInOracle: [], alleenInTabel: [] });
  });

  test("security/AC-4: every role from the registry is in PERMISSIE_ORACLE['app.use'] (core gives app.use to every role)", () => {
    const missing = appUseDifference();

    expect(
      missing,
      missing
        .map(
          (role) =>
            `add '${role}' to APP_ROLE_GRANTS['app.use'] and to every permission the role gets (test/security/app/oracle.ts)`,
        )
        .join('; '),
    ).toStrictEqual([]);
  });

  test('security/AC-4: MFA_ROLLEN names exactly the admin roles of the registry', () => {
    const difference = adminDifference();

    expect(
      difference,
      difference
        .map(
          (role) => `put '${role}' in APP_MFA_ROLES if it counts as admin, otherwise not (test/security/app/oracle.ts)`,
        )
        .join('; '),
    ).toStrictEqual([]);
  });

  // Only the combinations the oracle refuses with FORBIDDEN; an allowed call would run the handler (acceptance test of
  // the resource), an MFA_REQUIRED pair belongs to AC-5.
  const refused = ac4Cases(routes).map(({ kind, route }) => [kind, routeLabel(route), route] as const);

  test.each(refused)(
    'security/AC-4: %s on %s gives 403 FORBIDDEN and the handler did not run',
    async (kind, label, route) => {
      const before = await t.bijwerkingen();

      const answer = await t.stuurAls(kind, route, { sample: sampleForRoute(route) });

      expectError({ ac: 'AC-4', label, answer }, refusal(kind, route));
      expect(await t.bijwerkingen(before.ids)).toStrictEqual(before);
    },
  );
});

describe('security/AC-5: MFA for admin roles', { timeout: LANG }, () => {
  const testCases = ac5Cases(routes).map(({ kind, route }) => [kind, routeLabel(route), route] as const);
  const isPassage = (kind: string, route: AppRoute): boolean =>
    expectedOutcome(kind, route.contract.permission).permitted;
  const withoutMfa = testCases.filter(([kind, , route]) => !isPassage(kind, route));

  test.each(withoutMfa)(
    'security/AC-5: %s on %s gives 403 MFA_REQUIRED and the handler did not run',
    async (kind, label, route) => {
      const before = await t.bijwerkingen();

      const answer = await t.stuurAls(kind, route, { sample: sampleForRoute(route) });

      expectError({ ac: 'AC-5', label, answer }, refusal(kind, route));
      expect(refusal(kind, route).code).toBe('MFA_REQUIRED');
      expect(await t.bijwerkingen(before.ids)).toStrictEqual(before);
    },
  );

  // With MFA only on routes without side effects (GET, that is how ac5Gevallen supplies them); the positive flow of write
  // routes is the acceptance test of the resource.
  const passage = testCases.filter(([kind, , route]) => isPassage(kind, route));

  test.each(passage)(
    'security/AC-5: %s on %s gets past the MFA check (200 or 404 NOT_FOUND)',
    async (kind, _, route) => {
      expect(route.contract.method).toBe('GET');

      const answer = await t.stuurAls(kind, route, { sample: sampleForRoute(route) });

      expect(mfaPassageProblem(answer)).toBeUndefined();
    },
  );
});

// The invalid variants of a route: unknown field, missing mandatory field, wrong type per field, broken JSON, array body.
function invalidCases(route: AppRoute): { readonly description: string; readonly request: SentRequest }[] {
  const sample = sampleForRoute(route);
  const testCases = [
    { description: 'unknown field', request: { sample: withField(sample, 'securitytest_unknown', 1) } },
    ...requiredFields(route).map((field) => ({
      description: `missing field '${field}'`,
      request: { sample: withoutField(sample, field) },
    })),
    ...wrongFields(route).map(({ field, value: waarde }) => ({
      description: `wrong type for '${field}'`,
      request: { sample: withField(sample, field, waarde) },
    })),
  ];
  if (!hasBody(route.contract.method)) return testCases;
  return [
    ...testCases,
    { description: 'broken JSON', request: { sample, raw: '{"broken":' } },
    { description: 'arraybody', request: { sample, raw: '[]' } },
  ];
}

describe('security/AC-6: invalid input', { timeout: LANG }, () => {
  // Validation comes before the role check (spec); a plain user therefore suffices for every route.
  test.each(perRoute)(
    'security/AC-6: invalid input on %s gives 400 VALIDATION and the handler did not run',
    async (label, route) => {
      const before = await t.bijwerkingen();
      const differences: string[] = [];

      for (const { description, request } of invalidCases(route)) {
        const answer = await t.stuurAls('user', route, request);
        ledger.push({ ac: 'AC-6', label, answer });
        if (answer.status !== 400 || codeOf(answer) !== 'VALIDATION') {
          differences.push(
            `${description}: expected 400 VALIDATION, got ${String(answer.status)} ${answer.text.slice(0, 120)}`,
          );
        }
        differences.push(...errorShapeProblems(answer).map((problem) => `${description}: ${problem}`));
      }

      visited['AC-6'].add(label);
      expect(differences).toStrictEqual([]);
      expect(await t.bijwerkingen(before.ids)).toStrictEqual(before);
    },
  );

  const withBody = perRoute.filter(([, route]) => route.contract.method !== 'GET');

  test.each(withBody)(
    'security/AC-6: a body above MAX_BODY_BYTES on %s gives 413 PAYLOAD_TOO_LARGE',
    async (label, route) => {
      const answer = await t.stuurAls('user', route, { sample: sampleForRoute(route), raw: tooLargeBody() });

      ledger.push({ ac: 'AC-6', label, answer });
      expect({ status: answer.status, code: codeOf(answer) }).toStrictEqual({
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
      });
      expect(errorShapeProblems(answer)).toStrictEqual([]);
    },
  );
});

describe('security/AC-7: error shape', { timeout: LANG }, () => {
  let probe: Probe;
  beforeAll(async () => {
    probe = await openProbe();
  }, LANG);
  afterAll(async () => {
    await probe.close();
  });

  const databasePaths = [
    {
      pad: '23505 (duplicate key)',
      role: 'user',
      method: 'POST',
      url: '/probes/duplicate',
      status: 409,
      code: 'ALREADY_EXISTS',
    },
    {
      pad: '23503 (unknown target)',
      role: 'admin',
      method: 'POST',
      url: '/probes/unknown-target',
      status: 404,
      code: 'NOT_FOUND',
    },
    {
      pad: '42501 (no privilege)',
      role: 'user',
      method: 'POST',
      url: '/probes/forbidden',
      status: 403,
      code: 'FORBIDDEN',
    },
    {
      pad: 'unexpected database error',
      role: 'user',
      method: 'GET',
      url: '/probes/divide-by-zero',
      status: 500,
      code: 'INTERNAL_ERROR',
    },
    {
      pad: 'unexpected exception',
      role: 'user',
      method: 'GET',
      url: '/probes/exception',
      status: 500,
      code: 'INTERNAL_ERROR',
    },
  ] as const;

  test.each(databasePaths)(
    'security/AC-7: database error path $pad of the probe app gives exactly { code, requestId }',
    async ({ role, method, url, status, code }) => {
      // onError logs unexpected errors to the console; only silence it here, the error itself stays real.
      const silent = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        const user = await probe.db.asUser(role);

        const answer = await probe.send(probe.appFor(user), method, url);

        expect({ status: answer.status, code: codeOf(answer) }, answer.text.slice(0, 200)).toStrictEqual({
          status,
          code,
        });
        expect(errorShapeProblems(answer)).toStrictEqual([]);
      } finally {
        silent.mockRestore();
      }
    },
  );

  test('security/AC-7: every error response from AC-2 to AC-6 is exactly { code, requestId } with requestId equal to X-Request-Id', () => {
    const problems = ledger.flatMap(({ ac, label, answer }) =>
      errorShapeProblems(answer).map((problem) => `${ac} ${label}: ${problem}`),
    );
    // Red when an earlier group recorded nothing (then nothing was checked).
    const count = (ac: Ac) => ledger.filter((entry) => entry.ac === ac).length;

    expect(problems).toStrictEqual([]);
    expect(count('AC-2')).toBeGreaterThanOrEqual(routes.length);
    expect(count('AC-3')).toBeGreaterThanOrEqual(routes.length * 2);
    expect(count('AC-4')).toBeGreaterThanOrEqual(routes.length);
    expect(count('AC-5')).toBeGreaterThanOrEqual(
      routes.filter((route) => adminRolesWith(route.contract.permission).length > 0).length,
    );
    expect(count('AC-6')).toBeGreaterThanOrEqual(routes.length);
  });
});

describe('security/AC-1: the whole route registry', () => {
  test('security/AC-1: every route from routes is iterated by AC-2 to AC-6; the number of iterations is routes.length', () => {
    const all = perRoute.map(([label]) => label).sort();
    const beheer = routes
      .filter((route) => adminRolesWith(route.contract.permission).length > 0)
      .map(routeLabel)
      .sort();

    expect(routes.length).toBeGreaterThan(0);
    expect(new Set(all).size).toBe(routes.length);
    for (const ac of ['AC-2', 'AC-3', 'AC-4', 'AC-6'] as const) {
      expect([...visited[ac]].sort(), ac).toStrictEqual(all);
      expect(visited[ac].size, ac).toBe(routes.length);
    }
    expect([...visited['AC-5']].sort()).toStrictEqual(beheer);
  });
});
