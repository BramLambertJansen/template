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

interface Bron {
  readonly register: Roles;
  readonly oracle: Readonly<Record<string, readonly string[]>>;
  readonly mfaRoles: readonly string[];
}
interface Soort {
  readonly kind: string;
  readonly role: string | null;
  readonly mfa: boolean;
}
interface NepRoute {
  readonly contract: { readonly method: string; readonly path: string; readonly permission: string };
}
type Gevallen = (routes: readonly NepRoute[], bron?: Bron) => unknown[];

let uitvoer: Record<string, unknown> = {};
let echteRoutes: AppRoute[] = [];

const appModule = z.object({ routes: z.array(z.custom<AppRoute>((waarde) => typeof waarde === 'object')) });

beforeAll(async () => {
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5173');
  uitvoer = Object.fromEntries(Object.entries(await import('./fixtures.ts')));
  // Only routes whose permission is in the FROZEN oracle: the comparison with 1113a2a5 is about what the template
  // supplies, not about the routes and permissions of an app. That the live oracle is complete is tested by
  // routes.int.test.ts.
  const oracle = new Map(Object.entries(BEVROREN_BRON.oracle));
  echteRoutes = appModule
    .parse(await import('../../src/api/app.ts'))
    .routes.filter((route) => oracle.has(route.contract.permission));
});
afterAll(() => {
  vi.unstubAllEnvs();
});

// A missing export is a failed assertion, not an import error.
const isFunctie = (waarde: unknown): boolean => typeof waarde === 'function';
type SoortenFn = (bron?: Bron) => Soort[];
type UitkomstFn = (kind: string, permissie: string, bron?: Bron) => Outcome;
type BeheerrollenFn = (permissie: string, bron?: Bron) => string[];
type VerschilFn = (bron?: Bron) => string[];
const soortenSchema = z.custom<SoortenFn>(isFunctie);
const uitkomstSchema = z.custom<UitkomstFn>(isFunctie);
const beheerrollenSchema = z.custom<BeheerrollenFn>(isFunctie);
const verschilSchema = z.custom<VerschilFn>(isFunctie);
const gevallenSchema = z.custom<Gevallen>(isFunctie);

function nodig<S extends z.ZodType>(naam: string, schema: S): z.output<S> {
  const gelezen = schema.safeParse(uitvoer[naam]);
  expect(gelezen.success, `test/security/fixtures.ts exports ${naam}`).toBe(true);
  if (!gelezen.success) throw new Error(`test/security/fixtures.ts does not export ${naam}`);
  return gelezen.data;
}

const soortenVan = (bron?: Bron): Soort[] => {
  const functie = nodig('actorKinds', soortenSchema);
  return bron === undefined ? functie() : functie(bron);
};
// An unexpected error (like the old expectedOutcome that ignores the source and does not know the fake permission)
// counts as a failed assertion, not as a load error: that way leerpunt-bewijs proves the test is red on the base for
// the right reason.
const uitkomst = (kind: string, permissie: string, bron?: Bron): Outcome => {
  const functie = nodig('expectedOutcome', uitkomstSchema);
  try {
    return bron === undefined ? functie(kind, permissie) : functie(kind, permissie, bron);
  } catch (fout) {
    return expect.fail(`verwachteUitkomst('${kind}', '${permissie}') threw: ${String(fout)}`);
  }
};
const beheerrollenMet = (permissie: string, bron?: Bron): string[] => {
  const functie = nodig('adminRolesWith', beheerrollenSchema);
  return bron === undefined ? functie(permissie) : functie(permissie, bron);
};
const appUseVerschil = (bron?: Bron): string[] => {
  const functie = nodig('appUseDifference', verschilSchema);
  return bron === undefined ? functie() : functie(bron);
};
const beheerVerschil = (bron?: Bron): string[] => {
  const functie = nodig('adminDifference', verschilSchema);
  return bron === undefined ? functie() : functie(bron);
};
const gevallen = (naam: 'ac4Cases' | 'ac5Cases', routes: readonly NepRoute[], bron?: Bron): Paar[] => {
  const functie = nodig(naam, gevallenSchema);
  return (bron === undefined ? functie(routes) : functie(routes, bron)).map((geval) => paarSchema.parse(geval));
};

// A case is `{ kind, route }` (or a tuple `[kind, route]`); the route is the same as the one that went in.
const paarSchema = z.union([
  z.object({ kind: z.string(), route: z.unknown() }),
  z.tuple([z.string(), z.unknown()]).transform(([kind, route]) => ({ kind, route })),
]);
type Paar = z.infer<typeof paarSchema>;

const label = (route: NepRoute): string => `${route.contract.method} ${route.contract.path}`;

// The live source of this repo (template or app): the real registry, the oracle and MFA_ROLES from fixtures.ts. A missing
// MFA_ROLES is a failed assertion, not a ZodError.
function echteBron(): Bron {
  const mfaRoles = z.array(z.string()).safeParse(uitvoer.MFA_ROLES);
  expect(mfaRoles.success, 'test/security/fixtures.ts exports MFA_ROLES').toBe(true);
  return {
    register: roles,
    oracle: z.record(z.string(), z.array(z.string())).parse(uitvoer.PERMISSION_ORACLE),
    mfaRoles: mfaRoles.data ?? [],
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The fake source of the spec: registry with planner (does not count as admin) and eigenaar (counts as admin), MFA for
// admin and eigenaar.
// ---------------------------------------------------------------------------------------------------------------------
const NEP_REGISTER = defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true } });
const NEP_ORACLE: Readonly<Record<string, readonly string[]>> = {
  'app.use': ['user', 'admin', 'planner', 'eigenaar'],
  'plan:read': ['planner'],
  'eigen:beheer': ['eigenaar'],
};
const nepBron = (extra: Partial<Bron> = {}): Bron => ({
  register: NEP_REGISTER,
  oracle: NEP_ORACLE,
  mfaRoles: ['admin', 'eigenaar'],
  ...extra,
});

// The FROZEN template source: a copy of what the template supplies (registry `user` without and `admin` with the
// counts-as-admin flag, MFA for admin, the oracle from test/security/fixtures.ts), apart from the live configuration.
// An app that adds a role and updates test/security/app/oracle.ts therefore does not have to change a test here.
// The live source tests AC-16.
const BEVROREN_BRON: Bron = {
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
const gatesTekst: unknown = JSON.parse(
  readFileSync(path.join(import.meta.dirname, '../../.claude/gates.json'), 'utf8'),
);
const IN_TEMPLATE = typeof gatesTekst === 'object' && gatesTekst !== null && 'onderhoud' in gatesTekst;

const GEEN_SESSIE: Soort = { kind: 'geenSessie', role: null, mfa: false };
const ZONDER_ROL: Soort = { kind: 'zonderRol', role: null, mfa: false };

const NEP_SOORTEN: Soort[] = [
  GEEN_SESSIE,
  ZONDER_ROL,
  { kind: 'user', role: 'user', mfa: false },
  { kind: 'adminMfa', role: 'admin', mfa: true },
  { kind: 'adminZonderMfa', role: 'admin', mfa: false },
  { kind: 'planner', role: 'planner', mfa: false },
  { kind: 'eigenaarMfa', role: 'eigenaar', mfa: true },
  { kind: 'eigenaarZonderMfa', role: 'eigenaar', mfa: false },
];

const ECHTE_SOORTEN: Soort[] = [
  GEEN_SESSIE,
  ZONDER_ROL,
  { kind: 'user', role: 'user', mfa: false },
  { kind: 'adminMfa', role: 'admin', mfa: true },
  { kind: 'adminZonderMfa', role: 'admin', mfa: false },
];

const FORBIDDEN: Outcome = { permitted: false, status: 403, code: 'FORBIDDEN' };
const MFA_REQUIRED: Outcome = { permitted: false, status: 403, code: 'MFA_REQUIRED' };
const ONGEAUTHENTICEERD: Outcome = { permitted: false, status: 401, code: 'UNAUTHENTICATED' };
const TOEGESTAAN: Outcome = { permitted: true };

// ---------------------------------------------------------------------------------------------------------------------
// AC-13: actorKinds
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-13: actorSoorten reads the kinds from the role registry', () => {
  test('suitecontract/AC-13: the fake registry with mfaRoles [admin, eigenaar] gives exactly these kinds, in this order', () => {
    expect(soortenVan(nepBron())).toStrictEqual(NEP_SOORTEN);
  });

  test('suitecontract/AC-13: the frozen template source gives exactly geenSessie, zonderRol, user, adminMfa, adminZonderMfa', () => {
    expect(soortenVan(BEVROREN_BRON)).toStrictEqual(ECHTE_SOORTEN);
  });

  test('suitecontract/AC-13: the frozen template source makes only admin require MFA (by hand, not from the registry)', () => {
    expect(BEVROREN_BRON.mfaRoles).toStrictEqual(['admin']);
    expect(BEVROREN_BRON.register.names).toStrictEqual(['user', 'admin']);
  });

  test('suitecontract/AC-13: in the template the frozen source equals the live source (oracle, mfaRoles, registry)', () => {
    if (!IN_TEMPLATE) return;
    const live = echteBron();

    expect(BEVROREN_BRON.oracle).toStrictEqual(live.oracle);
    expect(BEVROREN_BRON.mfaRoles).toStrictEqual(live.mfaRoles);
    expect(roles.names).toStrictEqual(['user', 'admin']);
  });

  test('suitecontract/AC-13: with the live source (no argument) every role from roles.names has at least one kind', () => {
    const rollen = soortenVan().flatMap((kind) => (kind.role === null ? [] : [kind.role]));

    expect(roles.names.length).toBeGreaterThanOrEqual(2);
    expect(roles.names.filter((role) => !rollen.includes(role))).toStrictEqual([]);
  });

  test('suitecontract/AC-13: the MFA requirement follows mfaRoles, not the admin flag: an admin role outside mfaRoles is one plain kind', () => {
    const soorten = soortenVan(nepBron({ mfaRoles: ['admin'] }));

    expect(soorten.filter((kind) => kind.role === 'eigenaar')).toStrictEqual([
      { kind: 'eigenaar', role: 'eigenaar', mfa: false },
    ]);
    expect(soorten.map((kind) => kind.kind)).not.toContain('eigenaarMfa');
  });

  test('suitecontract/AC-13: a role without the admin flag in mfaRoles still gets <role>Mfa and <role>ZonderMfa', () => {
    const soorten = soortenVan(nepBron({ mfaRoles: ['admin', 'planner'] }));

    expect(soorten.filter((kind) => kind.role === 'planner')).toStrictEqual([
      { kind: 'plannerMfa', role: 'planner', mfa: true },
      { kind: 'plannerZonderMfa', role: 'planner', mfa: false },
    ]);
  });

  test('suitecontract/AC-13: without mfaRoles every role has one kind with the role name; geenSessie and zonderRol stay in front', () => {
    expect(soortenVan(nepBron({ mfaRoles: [] })).map((kind) => kind.kind)).toStrictEqual([
      'geenSessie',
      'zonderRol',
      'user',
      'admin',
      'planner',
      'eigenaar',
    ]);
  });

  test('suitecontract/AC-13: the order follows register.names, not the order of mfaRoles; kind names are unique', () => {
    const soorten = soortenVan(nepBron({ mfaRoles: ['eigenaar', 'admin'] })).map((kind) => kind.kind);

    expect(soorten).toStrictEqual(NEP_SOORTEN.map((kind) => kind.kind));
    expect(new Set(soorten).size).toBe(soorten.length);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-14: expectedOutcome
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-14: verwachteUitkomst follows can() with the source', () => {
  const bron = nepBron();

  test.each([
    { soort: 'planner', permissie: 'plan:read', verwacht: TOEGESTAAN },
    { soort: 'user', permissie: 'plan:read', verwacht: FORBIDDEN },
    { soort: 'eigenaarZonderMfa', permissie: 'eigen:beheer', verwacht: MFA_REQUIRED },
    { soort: 'eigenaarZonderMfa', permissie: 'plan:read', verwacht: FORBIDDEN },
    { soort: 'eigenaarMfa', permissie: 'eigen:beheer', verwacht: TOEGESTAAN },
    { soort: 'planner', permissie: 'app.use', verwacht: TOEGESTAAN },
    { soort: 'adminZonderMfa', permissie: 'app.use', verwacht: MFA_REQUIRED },
    { soort: 'planner', permissie: 'eigen:beheer', verwacht: FORBIDDEN },
    { soort: 'zonderRol', permissie: 'plan:read', verwacht: FORBIDDEN },
    { soort: 'geenSessie', permissie: 'plan:read', verwacht: ONGEAUTHENTICEERD },
  ])('suitecontract/AC-14: $soort on $permissie gives $verwacht', ({ soort: kind, permissie, verwacht }) => {
    expect(uitkomst(kind, permissie, bron)).toStrictEqual(verwacht);
  });

  test('suitecontract/AC-14: a kind outside actorSoorten throws with the message from design 7', () => {
    const functie = nodig('expectedOutcome', uitkomstSchema);

    expect(() => functie('bossMfa', 'plan:read', bron)).toThrow(
      "unknown actor kind 'bossMfa' (not in actorKinds of the role registry)",
    );
  });

  test('suitecontract/AC-14: a kind of a role outside mfaRoles (plannerMfa) throws too', () => {
    const functie = nodig('expectedOutcome', uitkomstSchema);

    expect(() => functie('plannerMfa', 'plan:read', bron)).toThrow("unknown actor kind 'plannerMfa'");
  });

  test('suitecontract/AC-14: a permission outside the oracle throws with the existing message', () => {
    const functie = nodig('expectedOutcome', uitkomstSchema);

    expect(() => functie('user', 'missing:perm', bron)).toThrow(
      "permission 'missing:perm' is not in APP_ORACLE (test/security/app/oracle.ts)",
    );
  });

  test('suitecontract/AC-14: the MFA requirement comes from mfaRoles: eigenaar without a mfaRoles entry is simply allowed on eigen:beheer', () => {
    const zonderEigenaar = nepBron({ mfaRoles: ['admin'] });

    expect(uitkomst('eigenaar', 'eigen:beheer', zonderEigenaar)).toStrictEqual(TOEGESTAAN);
  });
});

describe('suitecontract/AC-14: verwachteUitkomst with the frozen template source equal to a table by hand', () => {
  // `user` may have only these permissions (the file permissions from spec bestandsopslag, part B are among them);
  // otherwise every permission is for admin (with MFA) and refuses `user`.
  const USER_MAG = ['app.use', 'me:read', 'me:update', 'files:read', 'files:write'];

  function handTabel(kind: string, permissie: string): Outcome {
    if (kind === 'geenSessie') return ONGEAUTHENTICEERD;
    if (kind === 'zonderRol') return FORBIDDEN;
    if (kind === 'user') return USER_MAG.includes(permissie) ? TOEGESTAAN : FORBIDDEN;
    if (kind === 'adminMfa') return TOEGESTAAN;
    if (kind === 'adminZonderMfa') return MFA_REQUIRED;
    throw new Error(`unexpected kind '${kind}'`);
  }

  test('suitecontract/AC-14: the frozen oracle names the permissions the table counts on', () => {
    const permissies = Object.keys(BEVROREN_BRON.oracle);

    expect(permissies).toEqual(expect.arrayContaining(USER_MAG));
    expect(permissies.length).toBeGreaterThan(USER_MAG.length);
  });

  test('suitecontract/AC-14: for every permission and each of the five kinds the outcome equals the table', () => {
    const permissies = Object.keys(BEVROREN_BRON.oracle);
    const verschillen = ECHTE_SOORTEN.flatMap(({ kind }) =>
      permissies.flatMap((permissie) => {
        const verwacht = handTabel(kind, permissie);
        const gekregen = uitkomst(kind, permissie, BEVROREN_BRON);
        return JSON.stringify(gekregen) === JSON.stringify(verwacht)
          ? []
          : [`${kind} on ${permissie}: expected ${JSON.stringify(verwacht)}, got ${JSON.stringify(gekregen)}`];
      }),
    );

    expect(permissies.length).toBeGreaterThan(0);
    expect(verschillen).toStrictEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-15: beheerrollenMet, ac4Gevallen and ac5Gevallen
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-15: beheerrollenMet', () => {
  test('suitecontract/AC-15: plan:read has no admin role, app.use has admin and eigenaar', () => {
    const bron = nepBron();

    expect(beheerrollenMet('plan:read', bron)).toStrictEqual([]);
    expect(beheerrollenMet('app.use', bron)).toStrictEqual(['admin', 'eigenaar']);
    expect(beheerrollenMet('eigen:beheer', bron)).toStrictEqual(['eigenaar']);
  });

  test('suitecontract/AC-15: the order is that of register.names, not of the oracle or mfaRoles', () => {
    const bron = nepBron({
      oracle: { ...NEP_ORACLE, 'app.use': ['eigenaar', 'planner', 'admin', 'user'] },
      mfaRoles: ['eigenaar', 'admin'],
    });

    expect(beheerrollenMet('app.use', bron)).toStrictEqual(['admin', 'eigenaar']);
  });

  test('suitecontract/AC-15: a role in the oracle but not in mfaRoles does not count; an admin role without an oracle entry does not either', () => {
    const bron = nepBron({ mfaRoles: ['admin'] });

    expect(beheerrollenMet('app.use', bron)).toStrictEqual(['admin']);
    expect(beheerrollenMet('eigen:beheer', bron)).toStrictEqual([]);
  });

  test('suitecontract/AC-15: with the frozen template source app.use has exactly admin as admin role', () => {
    expect(beheerrollenMet('app.use', BEVROREN_BRON)).toStrictEqual(['admin']);
  });
});

const nepRoutes = {
  gebruik: { contract: { method: 'POST', path: '/use', permission: 'app.use' } },
  plan: { contract: { method: 'GET', path: '/plan', permission: 'plan:read' } },
  eigenLezen: { contract: { method: 'GET', path: '/own', permission: 'eigen:beheer' } },
  eigenSchrijven: { contract: { method: 'POST', path: '/own', permission: 'eigen:beheer' } },
} as const satisfies Record<string, NepRoute>;
const NEP_ROUTES: NepRoute[] = Object.values(nepRoutes);

const sleutel = (kind: string, route: NepRoute): string => `${kind} ${label(route)}`;
const sleutels = (lijst: readonly Paar[]): string[] =>
  lijst.map(({ kind, route }) => {
    const gevonden = NEP_ROUTES.find((kandidaat) => kandidaat === route);
    expect(gevonden, `the case '${kind}' returns the route that went in`).toBeDefined();
    return gevonden === undefined ? kind : sleutel(kind, gevonden);
  });

describe('suitecontract/AC-15: ac4Gevallen and ac5Gevallen with fake routes', () => {
  test('suitecontract/AC-15: ac4Gevallen holds exactly the pairs that must give FORBIDDEN, as a sorted set', () => {
    const verwacht = [
      ...['zonderRol'].map((kind) => sleutel(kind, nepRoutes.gebruik)),
      ...['zonderRol', 'user', 'adminMfa', 'adminZonderMfa', 'eigenaarMfa', 'eigenaarZonderMfa'].map((kind) =>
        sleutel(kind, nepRoutes.plan),
      ),
      ...['zonderRol', 'user', 'adminMfa', 'adminZonderMfa', 'planner'].flatMap((kind) => [
        sleutel(kind, nepRoutes.eigenLezen),
        sleutel(kind, nepRoutes.eigenSchrijven),
      ]),
    ].sort();

    expect(sleutels(gevallen('ac4Cases', NEP_ROUTES, nepBron())).sort()).toStrictEqual(verwacht);
  });

  test('suitecontract/AC-15: every pair of ac4Gevallen gives 403 FORBIDDEN according to verwachteUitkomst, and geenSessie is not in it', () => {
    const bron = nepBron();
    const lijst = gevallen('ac4Cases', NEP_ROUTES, bron);

    expect(lijst.length).toBeGreaterThan(0);
    for (const { kind, route } of lijst) {
      const nep = NEP_ROUTES.find((kandidaat) => kandidaat === route);
      expect(nep, kind).toBeDefined();
      expect(uitkomst(kind, nep?.contract.permission ?? '', bron), kind).toStrictEqual(FORBIDDEN);
      expect(kind).not.toBe('geenSessie');
    }
  });

  test('suitecontract/AC-15: ac5Gevallen holds exactly the MFA_REQUIRED pairs and the MFA pass-through of the GET route, as a sorted set', () => {
    const verwacht = [
      sleutel('adminZonderMfa', nepRoutes.gebruik),
      sleutel('eigenaarZonderMfa', nepRoutes.gebruik),
      sleutel('eigenaarZonderMfa', nepRoutes.eigenLezen),
      sleutel('eigenaarZonderMfa', nepRoutes.eigenSchrijven),
      sleutel('eigenaarMfa', nepRoutes.eigenLezen),
    ].sort();

    expect(sleutels(gevallen('ac5Cases', NEP_ROUTES, nepBron())).sort()).toStrictEqual(verwacht);
  });

  test('suitecontract/AC-15: every ZonderMfa pair of ac5Gevallen gives 403 MFA_REQUIRED and every Mfa pair is allowed (and so a GET)', () => {
    const bron = nepBron();
    const lijst = gevallen('ac5Cases', NEP_ROUTES, bron);

    expect(lijst.length).toBeGreaterThan(0);
    for (const { kind, route } of lijst) {
      const nep = NEP_ROUTES.find((kandidaat) => kandidaat === route);
      expect(nep, kind).toBeDefined();
      const permissie = nep?.contract.permission ?? '';
      if (kind.endsWith('ZonderMfa')) expect(uitkomst(kind, permissie, bron), kind).toStrictEqual(MFA_REQUIRED);
      else {
        expect(uitkomst(kind, permissie, bron), kind).toStrictEqual(TOEGESTAAN);
        expect(nep?.contract.method, `${kind} only on a GET (no side effect)`).toBe('GET');
      }
    }
  });

  test('suitecontract/AC-15: without an admin role in mfaRoles ac5Gevallen has nothing and ac4Gevallen no MFA exception', () => {
    const bron = nepBron({ mfaRoles: [] });

    expect(gevallen('ac5Cases', NEP_ROUTES, bron)).toStrictEqual([]);
    expect(sleutels(gevallen('ac4Cases', NEP_ROUTES, bron))).toContain(sleutel('admin', nepRoutes.plan));
    expect(sleutels(gevallen('ac4Cases', NEP_ROUTES, bron))).not.toContain(sleutel('eigenaar', nepRoutes.eigenLezen));
  });

  test('suitecontract/AC-15: an empty route list gives no cases', () => {
    expect(gevallen('ac4Cases', [], nepBron())).toStrictEqual([]);
    expect(gevallen('ac5Cases', [], nepBron())).toStrictEqual([]);
  });
});

describe('suitecontract/AC-15: ac4Gevallen and ac5Gevallen with the frozen template source and routes from src/api/app.ts (equal to 1113a2a5)', () => {
  const routeLabel = (route: NepRoute): string => label(route);
  const oracleRollen = (route: NepRoute): readonly string[] => {
    const rollen = BEVROREN_BRON.oracle[route.contract.permission];
    if (rollen === undefined) throw new Error(`permission '${route.contract.permission}' is not in the oracle`);
    return rollen;
  };

  // What routes.int.test.ts ran at 1113a2a5: AC-4 for user (oracle does not name user) and zonderRol (every route);
  // AC-5 for adminZonderMfa (oracle names admin) and adminMfa on its GET routes.
  function oud() {
    const ac4 = echteRoutes.flatMap((route) => [
      ...(oracleRollen(route).includes('user') ? [] : [`user ${routeLabel(route)}`]),
      `zonderRol ${routeLabel(route)}`,
    ]);
    const adminRoutes = echteRoutes.filter((route) => oracleRollen(route).includes('admin'));
    const ac5 = adminRoutes.flatMap((route) => [
      `adminZonderMfa ${routeLabel(route)}`,
      ...(route.contract.method === 'GET' ? [`adminMfa ${routeLabel(route)}`] : []),
    ]);
    return { ac4: ac4.sort(), ac5: ac5.sort() };
  }

  const alsSleutels = (lijst: readonly Paar[]): string[] =>
    lijst.map(({ kind, route }) => {
      const gevonden = echteRoutes.find((kandidaat) => kandidaat === route);
      expect(gevonden, `the case '${kind}' returns the route that went in`).toBeDefined();
      return gevonden === undefined ? kind : `${kind} ${routeLabel(gevonden)}`;
    });

  test('suitecontract/AC-15: for the frozen source ac4Gevallen equals (user, routes without user in the oracle) and (zonderRol, every route)', () => {
    expect(echteRoutes.length).toBeGreaterThan(0);
    expect(alsSleutels(gevallen('ac4Cases', echteRoutes, BEVROREN_BRON)).sort()).toStrictEqual(oud().ac4);
  });

  test('suitecontract/AC-15: the default source (no argument) has zonderRol on every route and never geenSessie', () => {
    const lijst = gevallen('ac4Cases', echteRoutes);
    const zonderRol = lijst.filter(({ kind }) => kind === 'zonderRol').map(({ route }) => route);

    expect(echteRoutes.length).toBeGreaterThan(0);
    expect(echteRoutes.filter((route) => !zonderRol.includes(route))).toStrictEqual([]);
    expect(lijst.filter(({ kind }) => kind === 'geenSessie')).toStrictEqual([]);
  });

  test('suitecontract/AC-15: for the frozen source ac5Gevallen equals adminZonderMfa on every admin route and adminMfa on its GET routes', () => {
    expect(oud().ac5.length).toBeGreaterThan(0);
    expect(alsSleutels(gevallen('ac5Cases', echteRoutes, BEVROREN_BRON)).sort()).toStrictEqual(oud().ac5);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-16: appUseDifference, adminDifference and the shape of routes.int.test.ts
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-16: appUseVerschil', () => {
  test('suitecontract/AC-16: an oracle in which app.use misses planner gives [planner]', () => {
    const oracle = { ...NEP_ORACLE, 'app.use': ['user', 'admin', 'eigenaar'] };

    expect(appUseVerschil(nepBron({ oracle }))).toStrictEqual(['planner']);
  });

  test('suitecontract/AC-16: with planner and eigenaar in app.use the difference is empty', () => {
    expect(appUseVerschil(nepBron())).toStrictEqual([]);
  });

  test('suitecontract/AC-16: several missing roles come in the order of register.names', () => {
    const oracle = { ...NEP_ORACLE, 'app.use': ['eigenaar', 'user'] };

    expect(appUseVerschil(nepBron({ oracle }))).toStrictEqual(['admin', 'planner']);
  });

  test('suitecontract/AC-16: with the real source the difference is empty', () => {
    expect(appUseVerschil()).toStrictEqual([]);
    expect(appUseVerschil(echteBron())).toStrictEqual([]);
  });
});

describe('suitecontract/AC-16: beheerVerschil', () => {
  test('suitecontract/AC-16: eigenaar counts as admin in the registry but is not in mfaRoles: [eigenaar]', () => {
    expect(beheerVerschil(nepBron({ mfaRoles: ['admin'] }))).toStrictEqual(['eigenaar']);
  });

  test('suitecontract/AC-16: planner is in mfaRoles but does not count as admin: [planner]', () => {
    expect(beheerVerschil(nepBron({ mfaRoles: ['admin', 'eigenaar', 'planner'] }))).toStrictEqual(['planner']);
  });

  test('suitecontract/AC-16: mfaRoles equal to the admin roles of the registry: []', () => {
    expect(beheerVerschil(nepBron({ mfaRoles: ['admin', 'eigenaar'] }))).toStrictEqual([]);
  });

  test('suitecontract/AC-16: without mfaRoles all admin roles are a difference, in the order of register.names', () => {
    expect(beheerVerschil(nepBron({ mfaRoles: [] }))).toStrictEqual(['admin', 'eigenaar']);
  });

  test('suitecontract/AC-16: with the real source the difference is empty', () => {
    expect(beheerVerschil()).toStrictEqual([]);
    expect(beheerVerschil(echteBron())).toStrictEqual([]);
  });
});

// The shape test: routes.int.test.ts runs only in the runner (pnpm test:db); here the source is readable without a DB.
describe('suitecontract/AC-16: routes.int.test.ts iterates over the kinds from the registry', () => {
  const pad = path.join(import.meta.dirname, 'routes.int.test.ts');
  const bron = ts.createSourceFile(pad, readFileSync(pad, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

  function vind<Node extends ts.Node>(is: (node: ts.Node) => node is Node): Node[] {
    const gevonden: Node[] = [];
    const bezoek = (node: ts.Node) => {
      if (is(node)) gevonden.push(node);
      ts.forEachChild(node, bezoek);
    };
    bezoek(bron);
    return gevonden;
  }

  const aanroepen = (naam: string): number =>
    vind(ts.isCallExpression).filter((aanroep) => aanroep.expression.getText() === naam).length;
  const geimporteerd = (): string[] =>
    vind(ts.isImportSpecifier).map((specifier) => (specifier.propertyName ?? specifier.name).text);
  const stringLijsten = (): string[][] =>
    vind(ts.isArrayLiteralExpression).map((lijst) =>
      lijst.elements.flatMap((element) => (ts.isStringLiteralLike(element) ? [element.text] : [])),
    );
  const isLijst = (lijst: readonly string[], ...namen: string[]): boolean =>
    lijst.length === namen.length && namen.every((naam) => lijst.includes(naam));

  test("suitecontract/AC-16: the source no longer holds the lists ['admin', 'user'] and ['user', 'zonderRol']", () => {
    const lijsten = stringLijsten();

    expect(lijsten.filter((lijst) => isLijst(lijst, 'admin', 'user'))).toStrictEqual([]);
    expect(lijsten.filter((lijst) => isLijst(lijst, 'user', 'zonderRol'))).toStrictEqual([]);
  });

  test('suitecontract/AC-16: AC-4 and AC-5 iterate over ac4Gevallen and ac5Gevallen, from ./fixtures.ts', () => {
    expect(geimporteerd()).toEqual(expect.arrayContaining(['ac4Cases', 'ac5Cases']));
    expect(aanroepen('ac4Cases')).toBeGreaterThanOrEqual(1);
    expect(aanroepen('ac5Cases')).toBeGreaterThanOrEqual(1);
  });

  test('suitecontract/AC-16: the role tests run appUseVerschil and beheerVerschil, with the message from design 7', () => {
    const tekst = bron.getFullText();

    expect(aanroepen('appUseDifference')).toBeGreaterThanOrEqual(1);
    expect(aanroepen('adminDifference')).toBeGreaterThanOrEqual(1);
    expect(tekst).toContain(
      "to APP_ROLE_GRANTS['app.use'] and to every permission the role gets (test/security/app/oracle.ts)",
    );
    expect(tekst).toContain('in APP_MFA_ROLES if it counts as admin, otherwise not (test/security/app/oracle.ts)');
  });

  test('suitecontract/AC-16: adminHeeftPermissie is replaced by beheerrollenMet (AC-1 and AC-7 count with it)', () => {
    expect(geimporteerd()).not.toContain('adminHeeftPermissie');
    expect(aanroepen('adminHeeftPermissie')).toBe(0);
    expect(geimporteerd()).toContain('adminRolesWith');
    expect(aanroepen('adminRolesWith')).toBeGreaterThanOrEqual(1);
  });

  test('suitecontract/AC-16: the role and kind lists are no longer fixed in the source: roles.names is not compared with a fixed list', () => {
    const tekst = bron.getFullText();

    expect(tekst).not.toContain("toStrictEqual(['admin', 'user'])");
    expect(tekst).not.toContain("(['user', 'zonderRol'] as const)");
  });
});
