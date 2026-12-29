import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { defineRoles, type Roles } from '../../src/core/shared/roles.ts';
import { roles } from '../../src/shared/roles.ts';
import type { AppRoute, Outcome } from './fixtures.ts';

// suitecontract/AC-13 to AC-16 (docs/template/specs/suite-volgt-contract.md, design 7, lesson #719): the actor kinds of
// the generic security suite come from the role registry; the permission oracle and `MFA_ROLES` stay by hand. Everything
// here is pure (no database): a fake source with `defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true } })`,
// a fake oracle and fake routes prove that an extra role does not affect the suite; in the template the real registry
// stays `user` and `admin` (an app may add roles to it and does not have to change these tests for that).
//
// Expected interface in test/security/fixtures.ts (to be built by the developer; read dynamically here, so this file
// compiles before they exist and then fails on an assertion):
//   type Bron = { register: Roles; oracle: Readonly<Record<string, readonly string[]>>; mfaRoles: readonly string[] }
//   MFA_ROLES: readonly Role[]                            // ['admin'] in the template
//   actorKinds(bron?): { kind: string; role: string | null; mfa: boolean }[]
//   expectedOutcome(kind: string, permissie: string, bron?): Outcome
//   adminRolesWith(permissie: string, bron?): string[]
//   ac4Cases(routes, bron?): { kind: string; route: R }[]      (a tuple [kind, route] is fine too)
//   ac5Cases(routes, bron?): { kind: string; route: R }[]
//   appUseDifference(bron?): string[]    adminDifference(bron?): string[]
// Unit test: fixtures.ts reads APP_ORIGIN on load (via harness.ts), so stub first and then import dynamically.

interface Source {
  readonly register: Roles;
  readonly oracle: Readonly<Record<string, readonly string[]>>;
  readonly mfaRoles: readonly string[];
}
interface Kind {
  readonly kind: string;
  readonly role: string | null;
  readonly mfa: boolean;
}
interface FakeRoute {
  readonly contract: { readonly method: string; readonly path: string; readonly permission: string };
}
type Cases = (routes: readonly FakeRoute[], source?: Source) => unknown[];

let output: Record<string, unknown> = {};
let realRoutes: AppRoute[] = [];

const appModule = z.object({ routes: z.array(z.custom<AppRoute>((value) => typeof value === 'object')) });

beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
  output = Object.fromEntries(Object.entries(await import('./fixtures.ts')));
  // Only routes whose permission is in the FROZEN oracle: the comparison with 1113a2a5 is about what the template
  // supplies, not about the routes and permissions of an app. That the live oracle is complete is tested by
  // routes.int.test.ts.
  const oracle = new Map(Object.entries(FROZEN_SOURCE.oracle));
  realRoutes = appModule
    .parse(await import('../../src/api/app.ts'))
    .routes.filter((route) => oracle.has(route.contract.permission));
});
afterAll(() => {
  vi.unstubAllEnvs();
});

// A missing export is a failed assertion, not an import error.
const isFunction = (value: unknown): boolean => typeof value === 'function';
type KindsFn = (source?: Source) => Kind[];
type OutcomeFn = (kind: string, permission: string, source?: Source) => Outcome;
type AdminRolesFn = (permission: string, source?: Source) => string[];
type DifferenceFn = (source?: Source) => string[];
const kindsSchema = z.custom<KindsFn>(isFunction);
const outcomeSchema = z.custom<OutcomeFn>(isFunction);
const adminRolesSchema = z.custom<AdminRolesFn>(isFunction);
const differenceSchema = z.custom<DifferenceFn>(isFunction);
const casesSchema = z.custom<Cases>(isFunction);

function needed<S extends z.ZodType>(name: string, schema: S): z.output<S> {
  const parsed = schema.safeParse(output[name]);
  expect(parsed.success, `test/security/fixtures.ts exports ${name}`).toBe(true);
  if (!parsed.success) throw new Error(`test/security/fixtures.ts does not export ${name}`);
  return parsed.data;
}

const kindsOf = (source?: Source): Kind[] => {
  const fn = needed('actorKinds', kindsSchema);
  return source === undefined ? fn() : fn(source);
};
// An unexpected error (like the old expectedOutcome that ignores the source and does not know the fake permission)
// counts as a failed assertion, not as a load error: that way leerpunt-bewijs proves the test is red on the base for
// the right reason.
const outcome = (kind: string, permission: string, source?: Source): Outcome => {
  const fn = needed('expectedOutcome', outcomeSchema);
  try {
    return source === undefined ? fn(kind, permission) : fn(kind, permission, source);
  } catch (error) {
    return expect.fail(`verwachteUitkomst('${kind}', '${permission}') threw: ${String(error)}`);
  }
};
const adminRolesWith = (permission: string, source?: Source): string[] => {
  const fn = needed('adminRolesWith', adminRolesSchema);
  return source === undefined ? fn(permission) : fn(permission, source);
};
const appUseDifference = (source?: Source): string[] => {
  const fn = needed('appUseDifference', differenceSchema);
  return source === undefined ? fn() : fn(source);
};
const adminDifference = (source?: Source): string[] => {
  const fn = needed('adminDifference', differenceSchema);
  return source === undefined ? fn() : fn(source);
};
const testCases = (name: 'ac4Cases' | 'ac5Cases', routes: readonly FakeRoute[], source?: Source): Pair[] => {
  const fn = needed(name, casesSchema);
  return (source === undefined ? fn(routes) : fn(routes, source)).map((testCase) => pairSchema.parse(testCase));
};

// A case is `{ kind, route }` (or a tuple `[kind, route]`); the route is the same as the one that went in.
const pairSchema = z.union([
  z.object({ kind: z.string(), route: z.unknown() }),
  z.tuple([z.string(), z.unknown()]).transform(([kind, route]) => ({ kind, route })),
]);
type Pair = z.infer<typeof pairSchema>;

const label = (route: FakeRoute): string => `${route.contract.method} ${route.contract.path}`;

// The live source of this repo (template or app): the real registry, the oracle and MFA_ROLES from fixtures.ts. A missing
// MFA_ROLES is a failed assertion, not a ZodError.
function realSource(): Source {
  const mfaRoles = z.array(z.string()).safeParse(output.MFA_ROLES);
  expect(mfaRoles.success, 'test/security/fixtures.ts exports MFA_ROLES').toBe(true);
  return {
    register: roles,
    oracle: z.record(z.string(), z.array(z.string())).parse(output.PERMISSION_ORACLE),
    mfaRoles: mfaRoles.data ?? [],
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The fake source of the spec: registry with planner (does not count as admin) and eigenaar (counts as admin), MFA for
// admin and eigenaar.
// ---------------------------------------------------------------------------------------------------------------------
const FAKE_REGISTER = defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true } });
const FAKE_ORACLE: Readonly<Record<string, readonly string[]>> = {
  'app.use': ['user', 'admin', 'planner', 'eigenaar'],
  'plan:read': ['planner'],
  'eigen:beheer': ['eigenaar'],
};
const fakeSource = (extra: Partial<Source> = {}): Source => ({
  register: FAKE_REGISTER,
  oracle: FAKE_ORACLE,
  mfaRoles: ['admin', 'eigenaar'],
  ...extra,
});

// The FROZEN template source: a copy of what the template supplies (registry `user` without and `admin` with the
// counts-as-admin flag, MFA for admin, the oracle from test/security/fixtures.ts), apart from the live configuration.
// An app that adds a role and updates test/security/app/oracle.ts therefore does not have to change a test here.
// The live source tests AC-16.
const FROZEN_SOURCE: Source = {
  register: defineRoles({}),
  oracle: {
    'app.use': ['user', 'admin'],
    'me:read': ['user', 'admin'],
    'me:update': ['user', 'admin'],
    'accounts:read': ['admin'],
    'accounts:invite': ['admin'],
    'accounts:manage': ['admin'],
    'design-system:read': ['admin'],
    // New permissions from spec bestandsopslag, part B (the frozen copy follows the live template source).
    'files:read': ['user', 'admin'],
    'files:write': ['user', 'admin'],
  },
  mfaRoles: ['admin'],
};

// Only in the template (the onderhoud entry in .claude/gates.json; an app has none, so there the safeguard is skipped):
// the frozen copy stays equal to the live template source.
const gatesText: unknown = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));
const IN_TEMPLATE = typeof gatesText === 'object' && gatesText !== null && 'onderhoud' in gatesText;

const NO_SESSION: Kind = { kind: 'geenSessie', role: null, mfa: false };
const WITHOUT_ROLE: Kind = { kind: 'zonderRol', role: null, mfa: false };

const FAKE_KINDS: Kind[] = [
  NO_SESSION,
  WITHOUT_ROLE,
  { kind: 'user', role: 'user', mfa: false },
  { kind: 'adminMfa', role: 'admin', mfa: true },
  { kind: 'adminZonderMfa', role: 'admin', mfa: false },
  { kind: 'planner', role: 'planner', mfa: false },
  { kind: 'eigenaarMfa', role: 'eigenaar', mfa: true },
  { kind: 'eigenaarZonderMfa', role: 'eigenaar', mfa: false },
];

const REAL_KINDS: Kind[] = [
  NO_SESSION,
  WITHOUT_ROLE,
  { kind: 'user', role: 'user', mfa: false },
  { kind: 'adminMfa', role: 'admin', mfa: true },
  { kind: 'adminZonderMfa', role: 'admin', mfa: false },
];

const FORBIDDEN: Outcome = { permitted: false, status: 403, code: 'FORBIDDEN' };
const MFA_REQUIRED: Outcome = { permitted: false, status: 403, code: 'MFA_REQUIRED' };
const UNAUTHENTICATED: Outcome = { permitted: false, status: 401, code: 'UNAUTHENTICATED' };
const PERMITTED: Outcome = { permitted: true };

// ---------------------------------------------------------------------------------------------------------------------
// AC-13: actorKinds
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-13: actorSoorten reads the kinds from the role registry', () => {
  test('suitecontract/AC-13: the fake registry with mfaRoles [admin, eigenaar] gives exactly these kinds, in this order', () => {
    expect(kindsOf(fakeSource())).toStrictEqual(FAKE_KINDS);
  });

  test('suitecontract/AC-13: the frozen template source gives exactly geenSessie, zonderRol, user, adminMfa, adminZonderMfa', () => {
    expect(kindsOf(FROZEN_SOURCE)).toStrictEqual(REAL_KINDS);
  });

  test('suitecontract/AC-13: the frozen template source makes only admin require MFA (by hand, not from the registry)', () => {
    expect(FROZEN_SOURCE.mfaRoles).toStrictEqual(['admin']);
    expect(FROZEN_SOURCE.register.names).toStrictEqual(['user', 'admin']);
  });

  test('suitecontract/AC-13: in the template the frozen source equals the live source (oracle, mfaRoles, registry)', () => {
    if (!IN_TEMPLATE) return;
    const live = realSource();

    expect(FROZEN_SOURCE.oracle).toStrictEqual(live.oracle);
    expect(FROZEN_SOURCE.mfaRoles).toStrictEqual(live.mfaRoles);
    expect(roles.names).toStrictEqual(['user', 'admin']);
  });

  test('suitecontract/AC-13: with the live source (no argument) every role from roles.names has at least one kind', () => {
    const roleList = kindsOf().flatMap((kind) => (kind.role === null ? [] : [kind.role]));

    expect(roles.names.length).toBeGreaterThanOrEqual(2);
    expect(roles.names.filter((role) => !roleList.includes(role))).toStrictEqual([]);
  });

  test('suitecontract/AC-13: the MFA requirement follows mfaRoles, not the admin flag: an admin role outside mfaRoles is one plain kind', () => {
    const kinds = kindsOf(fakeSource({ mfaRoles: ['admin'] }));

    expect(kinds.filter((kind) => kind.role === 'eigenaar')).toStrictEqual([
      { kind: 'eigenaar', role: 'eigenaar', mfa: false },
    ]);
    expect(kinds.map((kind) => kind.kind)).not.toContain('eigenaarMfa');
  });

  test('suitecontract/AC-13: a role without the admin flag in mfaRoles still gets <role>Mfa and <role>ZonderMfa', () => {
    const kinds = kindsOf(fakeSource({ mfaRoles: ['admin', 'planner'] }));

    expect(kinds.filter((kind) => kind.role === 'planner')).toStrictEqual([
      { kind: 'plannerMfa', role: 'planner', mfa: true },
      { kind: 'plannerZonderMfa', role: 'planner', mfa: false },
    ]);
  });

  test('suitecontract/AC-13: without mfaRoles every role has one kind with the role name; geenSessie and zonderRol stay in front', () => {
    expect(kindsOf(fakeSource({ mfaRoles: [] })).map((kind) => kind.kind)).toStrictEqual([
      'geenSessie',
      'zonderRol',
      'user',
      'admin',
      'planner',
      'eigenaar',
    ]);
  });

  test('suitecontract/AC-13: the order follows register.names, not the order of mfaRoles; kind names are unique', () => {
    const kinds = kindsOf(fakeSource({ mfaRoles: ['eigenaar', 'admin'] })).map((kind) => kind.kind);

    expect(kinds).toStrictEqual(FAKE_KINDS.map((kind) => kind.kind));
    expect(new Set(kinds).size).toBe(kinds.length);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-14: expectedOutcome
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-14: verwachteUitkomst follows can() with the source', () => {
  const source = fakeSource();

  test.each([
    { kind: 'planner', permission: 'plan:read', expected: PERMITTED },
    { kind: 'user', permission: 'plan:read', expected: FORBIDDEN },
    { kind: 'eigenaarZonderMfa', permission: 'eigen:beheer', expected: MFA_REQUIRED },
    { kind: 'eigenaarZonderMfa', permission: 'plan:read', expected: FORBIDDEN },
    { kind: 'eigenaarMfa', permission: 'eigen:beheer', expected: PERMITTED },
    { kind: 'planner', permission: 'app.use', expected: PERMITTED },
    { kind: 'adminZonderMfa', permission: 'app.use', expected: MFA_REQUIRED },
    { kind: 'planner', permission: 'eigen:beheer', expected: FORBIDDEN },
    { kind: 'zonderRol', permission: 'plan:read', expected: FORBIDDEN },
    { kind: 'geenSessie', permission: 'plan:read', expected: UNAUTHENTICATED },
  ])('suitecontract/AC-14: $soort on $permissie gives $verwacht', ({ kind: kind, permission, expected }) => {
    expect(outcome(kind, permission, source)).toStrictEqual(expected);
  });

  test('suitecontract/AC-14: a kind outside actorSoorten throws with the message from design 7', () => {
    const fn = needed('expectedOutcome', outcomeSchema);

    expect(() => fn('bossMfa', 'plan:read', source)).toThrow(
      "unknown actor kind 'bossMfa' (not in actorKinds of the role registry)",
    );
  });

  test('suitecontract/AC-14: a kind of a role outside mfaRoles (plannerMfa) throws too', () => {
    const fn = needed('expectedOutcome', outcomeSchema);

    expect(() => fn('plannerMfa', 'plan:read', source)).toThrow("unknown actor kind 'plannerMfa'");
  });

  test('suitecontract/AC-14: a permission outside the oracle throws with the existing message', () => {
    const fn = needed('expectedOutcome', outcomeSchema);

    expect(() => fn('user', 'missing:perm', source)).toThrow(
      "permission 'missing:perm' is not in APP_ORACLE (test/security/app/oracle.ts)",
    );
  });

  test('suitecontract/AC-14: the MFA requirement comes from mfaRoles: eigenaar without a mfaRoles entry is simply allowed on eigen:beheer', () => {
    const withoutOwner = fakeSource({ mfaRoles: ['admin'] });

    expect(outcome('eigenaar', 'eigen:beheer', withoutOwner)).toStrictEqual(PERMITTED);
  });
});

describe('suitecontract/AC-14: verwachteUitkomst with the frozen template source equal to a table by hand', () => {
  // `user` may have only these permissions (the file permissions from spec bestandsopslag, part B are among them);
  // otherwise every permission is for admin (with MFA) and refuses `user`.
  const USER_MAY = ['app.use', 'me:read', 'me:update', 'files:read', 'files:write'];

  function handTable(kind: string, permission: string): Outcome {
    if (kind === 'geenSessie') return UNAUTHENTICATED;
    if (kind === 'zonderRol') return FORBIDDEN;
    if (kind === 'user') return USER_MAY.includes(permission) ? PERMITTED : FORBIDDEN;
    if (kind === 'adminMfa') return PERMITTED;
    if (kind === 'adminZonderMfa') return MFA_REQUIRED;
    throw new Error(`unexpected kind '${kind}'`);
  }

  test('suitecontract/AC-14: the frozen oracle names the permissions the table counts on', () => {
    const permissions = Object.keys(FROZEN_SOURCE.oracle);

    expect(permissions).toEqual(expect.arrayContaining(USER_MAY));
    expect(permissions.length).toBeGreaterThan(USER_MAY.length);
  });

  test('suitecontract/AC-14: for every permission and each of the five kinds the outcome equals the table', () => {
    const permissions = Object.keys(FROZEN_SOURCE.oracle);
    const differences = REAL_KINDS.flatMap(({ kind }) =>
      permissions.flatMap((permission) => {
        const expected = handTable(kind, permission);
        const received = outcome(kind, permission, FROZEN_SOURCE);
        return JSON.stringify(received) === JSON.stringify(expected)
          ? []
          : [`${kind} on ${permission}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(received)}`];
      }),
    );

    expect(permissions.length).toBeGreaterThan(0);
    expect(differences).toStrictEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-15: beheerrollenMet, ac4Gevallen and ac5Gevallen
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-15: beheerrollenMet', () => {
  test('suitecontract/AC-15: plan:read has no admin role, app.use has admin and eigenaar', () => {
    const source = fakeSource();

    expect(adminRolesWith('plan:read', source)).toStrictEqual([]);
    expect(adminRolesWith('app.use', source)).toStrictEqual(['admin', 'eigenaar']);
    expect(adminRolesWith('eigen:beheer', source)).toStrictEqual(['eigenaar']);
  });

  test('suitecontract/AC-15: the order is that of register.names, not of the oracle or mfaRoles', () => {
    const source = fakeSource({
      oracle: { ...FAKE_ORACLE, 'app.use': ['eigenaar', 'planner', 'admin', 'user'] },
      mfaRoles: ['eigenaar', 'admin'],
    });

    expect(adminRolesWith('app.use', source)).toStrictEqual(['admin', 'eigenaar']);
  });

  test('suitecontract/AC-15: a role in the oracle but not in mfaRoles does not count; an admin role without an oracle entry does not either', () => {
    const source = fakeSource({ mfaRoles: ['admin'] });

    expect(adminRolesWith('app.use', source)).toStrictEqual(['admin']);
    expect(adminRolesWith('eigen:beheer', source)).toStrictEqual([]);
  });

  test('suitecontract/AC-15: with the frozen template source app.use has exactly admin as admin role', () => {
    expect(adminRolesWith('app.use', FROZEN_SOURCE)).toStrictEqual(['admin']);
  });
});

const fakeRoutes = {
  usage: { contract: { method: 'POST', path: '/use', permission: 'app.use' } },
  plan: { contract: { method: 'GET', path: '/plan', permission: 'plan:read' } },
  eigenLezen: { contract: { method: 'GET', path: '/own', permission: 'eigen:beheer' } },
  eigenSchrijven: { contract: { method: 'POST', path: '/own', permission: 'eigen:beheer' } },
} as const satisfies Record<string, FakeRoute>;
const FAKE_ROUTES: FakeRoute[] = Object.values(fakeRoutes);

const key = (kind: string, route: FakeRoute): string => `${kind} ${label(route)}`;
const keys = (list: readonly Pair[]): string[] =>
  list.map(({ kind, route }) => {
    const found = FAKE_ROUTES.find((candidate) => candidate === route);
    expect(found, `the case '${kind}' returns the route that went in`).toBeDefined();
    return found === undefined ? kind : key(kind, found);
  });

describe('suitecontract/AC-15: ac4Gevallen and ac5Gevallen with fake routes', () => {
  test('suitecontract/AC-15: ac4Gevallen holds exactly the pairs that must give FORBIDDEN, as a sorted set', () => {
    const expected = [
      ...['zonderRol'].map((kind) => key(kind, fakeRoutes.usage)),
      ...['zonderRol', 'user', 'adminMfa', 'adminZonderMfa', 'eigenaarMfa', 'eigenaarZonderMfa'].map((kind) =>
        key(kind, fakeRoutes.plan),
      ),
      ...['zonderRol', 'user', 'adminMfa', 'adminZonderMfa', 'planner'].flatMap((kind) => [
        key(kind, fakeRoutes.eigenLezen),
        key(kind, fakeRoutes.eigenSchrijven),
      ]),
    ].sort();

    expect(keys(testCases('ac4Cases', FAKE_ROUTES, fakeSource())).sort()).toStrictEqual(expected);
  });

  test('suitecontract/AC-15: every pair of ac4Gevallen gives 403 FORBIDDEN according to verwachteUitkomst, and geenSessie is not in it', () => {
    const source = fakeSource();
    const list = testCases('ac4Cases', FAKE_ROUTES, source);

    expect(list.length).toBeGreaterThan(0);
    for (const { kind, route } of list) {
      const fake = FAKE_ROUTES.find((candidate) => candidate === route);
      expect(fake, kind).toBeDefined();
      expect(outcome(kind, fake?.contract.permission ?? '', source), kind).toStrictEqual(FORBIDDEN);
      expect(kind).not.toBe('geenSessie');
    }
  });

  test('suitecontract/AC-15: ac5Gevallen holds exactly the MFA_REQUIRED pairs and the MFA pass-through of the GET route, as a sorted set', () => {
    const expected = [
      key('adminZonderMfa', fakeRoutes.usage),
      key('eigenaarZonderMfa', fakeRoutes.usage),
      key('eigenaarZonderMfa', fakeRoutes.eigenLezen),
      key('eigenaarZonderMfa', fakeRoutes.eigenSchrijven),
      key('eigenaarMfa', fakeRoutes.eigenLezen),
    ].sort();

    expect(keys(testCases('ac5Cases', FAKE_ROUTES, fakeSource())).sort()).toStrictEqual(expected);
  });

  test('suitecontract/AC-15: every ZonderMfa pair of ac5Gevallen gives 403 MFA_REQUIRED and every Mfa pair is allowed (and so a GET)', () => {
    const source = fakeSource();
    const list = testCases('ac5Cases', FAKE_ROUTES, source);

    expect(list.length).toBeGreaterThan(0);
    for (const { kind, route } of list) {
      const fake = FAKE_ROUTES.find((candidate) => candidate === route);
      expect(fake, kind).toBeDefined();
      const permission = fake?.contract.permission ?? '';
      if (kind.endsWith('ZonderMfa')) expect(outcome(kind, permission, source), kind).toStrictEqual(MFA_REQUIRED);
      else {
        expect(outcome(kind, permission, source), kind).toStrictEqual(PERMITTED);
        expect(fake?.contract.method, `${kind} only on a GET (no side effect)`).toBe('GET');
      }
    }
  });

  test('suitecontract/AC-15: without an admin role in mfaRoles ac5Gevallen has nothing and ac4Gevallen no MFA exception', () => {
    const source = fakeSource({ mfaRoles: [] });

    expect(testCases('ac5Cases', FAKE_ROUTES, source)).toStrictEqual([]);
    expect(keys(testCases('ac4Cases', FAKE_ROUTES, source))).toContain(key('admin', fakeRoutes.plan));
    expect(keys(testCases('ac4Cases', FAKE_ROUTES, source))).not.toContain(key('eigenaar', fakeRoutes.eigenLezen));
  });

  test('suitecontract/AC-15: an empty route list gives no cases', () => {
    expect(testCases('ac4Cases', [], fakeSource())).toStrictEqual([]);
    expect(testCases('ac5Cases', [], fakeSource())).toStrictEqual([]);
  });
});

describe('suitecontract/AC-15: ac4Gevallen and ac5Gevallen with the frozen template source and routes from src/api/app.ts (equal to 1113a2a5)', () => {
  const routeLabel = (route: FakeRoute): string => label(route);
  const oracleRoles = (route: FakeRoute): readonly string[] => {
    const roleList = FROZEN_SOURCE.oracle[route.contract.permission];
    if (roleList === undefined) throw new Error(`permission '${route.contract.permission}' is not in the oracle`);
    return roleList;
  };

  // What routes.int.test.ts ran at 1113a2a5: AC-4 for user (oracle does not name user) and zonderRol (every route);
  // AC-5 for adminZonderMfa (oracle names admin) and adminMfa on its GET routes.
  function old() {
    const ac4 = realRoutes.flatMap((route) => [
      ...(oracleRoles(route).includes('user') ? [] : [`user ${routeLabel(route)}`]),
      `zonderRol ${routeLabel(route)}`,
    ]);
    const adminRoutes = realRoutes.filter((route) => oracleRoles(route).includes('admin'));
    const ac5 = adminRoutes.flatMap((route) => [
      `adminZonderMfa ${routeLabel(route)}`,
      ...(route.contract.method === 'GET' ? [`adminMfa ${routeLabel(route)}`] : []),
    ]);
    return { ac4: ac4.sort(), ac5: ac5.sort() };
  }

  const asKeys = (list: readonly Pair[]): string[] =>
    list.map(({ kind, route }) => {
      const found = realRoutes.find((candidate) => candidate === route);
      expect(found, `the case '${kind}' returns the route that went in`).toBeDefined();
      return found === undefined ? kind : `${kind} ${routeLabel(found)}`;
    });

  test('suitecontract/AC-15: for the frozen source ac4Gevallen equals (user, routes without user in the oracle) and (zonderRol, every route)', () => {
    expect(realRoutes.length).toBeGreaterThan(0);
    expect(asKeys(testCases('ac4Cases', realRoutes, FROZEN_SOURCE)).sort()).toStrictEqual(old().ac4);
  });

  test('suitecontract/AC-15: the default source (no argument) has zonderRol on every route and never geenSessie', () => {
    const list = testCases('ac4Cases', realRoutes);
    const withoutRole = list.filter(({ kind }) => kind === 'zonderRol').map(({ route }) => route);

    expect(realRoutes.length).toBeGreaterThan(0);
    expect(realRoutes.filter((route) => !withoutRole.includes(route))).toStrictEqual([]);
    expect(list.filter(({ kind }) => kind === 'geenSessie')).toStrictEqual([]);
  });

  test('suitecontract/AC-15: for the frozen source ac5Gevallen equals adminZonderMfa on every admin route and adminMfa on its GET routes', () => {
    expect(old().ac5.length).toBeGreaterThan(0);
    expect(asKeys(testCases('ac5Cases', realRoutes, FROZEN_SOURCE)).sort()).toStrictEqual(old().ac5);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-16: appUseDifference, adminDifference and the shape of routes.int.test.ts
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-16: appUseVerschil', () => {
  test('suitecontract/AC-16: an oracle in which app.use misses planner gives [planner]', () => {
    const oracle = { ...FAKE_ORACLE, 'app.use': ['user', 'admin', 'eigenaar'] };

    expect(appUseDifference(fakeSource({ oracle }))).toStrictEqual(['planner']);
  });

  test('suitecontract/AC-16: with planner and eigenaar in app.use the difference is empty', () => {
    expect(appUseDifference(fakeSource())).toStrictEqual([]);
  });

  test('suitecontract/AC-16: several missing roles come in the order of register.names', () => {
    const oracle = { ...FAKE_ORACLE, 'app.use': ['eigenaar', 'user'] };

    expect(appUseDifference(fakeSource({ oracle }))).toStrictEqual(['admin', 'planner']);
  });

  test('suitecontract/AC-16: with the real source the difference is empty', () => {
    expect(appUseDifference()).toStrictEqual([]);
    expect(appUseDifference(realSource())).toStrictEqual([]);
  });
});

describe('suitecontract/AC-16: beheerVerschil', () => {
  test('suitecontract/AC-16: eigenaar counts as admin in the registry but is not in mfaRoles: [eigenaar]', () => {
    expect(adminDifference(fakeSource({ mfaRoles: ['admin'] }))).toStrictEqual(['eigenaar']);
  });

  test('suitecontract/AC-16: planner is in mfaRoles but does not count as admin: [planner]', () => {
    expect(adminDifference(fakeSource({ mfaRoles: ['admin', 'eigenaar', 'planner'] }))).toStrictEqual(['planner']);
  });

  test('suitecontract/AC-16: mfaRoles equal to the admin roles of the registry: []', () => {
    expect(adminDifference(fakeSource({ mfaRoles: ['admin', 'eigenaar'] }))).toStrictEqual([]);
  });

  test('suitecontract/AC-16: without mfaRoles all admin roles are a difference, in the order of register.names', () => {
    expect(adminDifference(fakeSource({ mfaRoles: [] }))).toStrictEqual(['admin', 'eigenaar']);
  });

  test('suitecontract/AC-16: with the real source the difference is empty', () => {
    expect(adminDifference()).toStrictEqual([]);
    expect(adminDifference(realSource())).toStrictEqual([]);
  });
});

// The shape test: routes.int.test.ts runs only in the runner (pnpm test:db); here the source is readable without a DB.
describe('suitecontract/AC-16: routes.int.test.ts iterates over the kinds from the registry', () => {
  const filePath = path.join(import.meta.dirname, 'routes.int.test.ts');
  const source = ts.createSourceFile(
    filePath,
    readFileSync(filePath, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );

  function find<Node extends ts.Node>(is: (node: ts.Node) => node is Node): Node[] {
    const found: Node[] = [];
    const visit = (node: ts.Node) => {
      if (is(node)) found.push(node);
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  }

  const calls = (name: string): number =>
    find(ts.isCallExpression).filter((call) => call.expression.getText() === name).length;
  const imported = (): string[] =>
    find(ts.isImportSpecifier).map((specifier) => (specifier.propertyName ?? specifier.name).text);
  const stringLists = (): string[][] =>
    find(ts.isArrayLiteralExpression).map((list) =>
      list.elements.flatMap((element) => (ts.isStringLiteralLike(element) ? [element.text] : [])),
    );
  const isList = (list: readonly string[], ...names: string[]): boolean =>
    list.length === names.length && names.every((name) => list.includes(name));

  test("suitecontract/AC-16: the source no longer holds the lists ['admin', 'user'] and ['user', 'zonderRol']", () => {
    const lists = stringLists();

    expect(lists.filter((list) => isList(list, 'admin', 'user'))).toStrictEqual([]);
    expect(lists.filter((list) => isList(list, 'user', 'zonderRol'))).toStrictEqual([]);
  });

  test('suitecontract/AC-16: AC-4 and AC-5 iterate over ac4Gevallen and ac5Gevallen, from ./fixtures.ts', () => {
    expect(imported()).toEqual(expect.arrayContaining(['ac4Cases', 'ac5Cases']));
    expect(calls('ac4Cases')).toBeGreaterThanOrEqual(1);
    expect(calls('ac5Cases')).toBeGreaterThanOrEqual(1);
  });

  test('suitecontract/AC-16: the role tests run appUseVerschil and beheerVerschil, with the message from design 7', () => {
    const text = source.getFullText();

    expect(calls('appUseDifference')).toBeGreaterThanOrEqual(1);
    expect(calls('adminDifference')).toBeGreaterThanOrEqual(1);
    expect(text).toContain(
      "to APP_ROLE_GRANTS['app.use'] and to every permission the role gets (test/security/app/oracle.ts)",
    );
    expect(text).toContain('in APP_MFA_ROLES if it counts as admin, otherwise not (test/security/app/oracle.ts)');
  });

  test('suitecontract/AC-16: adminHeeftPermissie is replaced by beheerrollenMet (AC-1 and AC-7 count with it)', () => {
    expect(imported()).not.toContain('adminHeeftPermissie');
    expect(calls('adminHeeftPermissie')).toBe(0);
    expect(imported()).toContain('adminRolesWith');
    expect(calls('adminRolesWith')).toBeGreaterThanOrEqual(1);
  });

  test('suitecontract/AC-16: the role and kind lists are no longer fixed in the source: roles.names is not compared with a fixed list', () => {
    const text = source.getFullText();

    expect(text).not.toContain("toStrictEqual(['admin', 'user'])");
    expect(text).not.toContain("(['user', 'zonderRol'] as const)");
  });
});
