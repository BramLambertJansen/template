import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { defineRoles, type Roles } from '../../src/core/shared/roles.ts';
import { roles } from '../../src/shared/roles.ts';
import type { AppRoute, Uitkomst } from './fixtures.ts';

// suitecontract/AC-13 to AC-16 (docs/template/specs/suite-volgt-contract.md, design 7, lesson #719): the actor kinds of
// the generic security suite come from the role registry; the permission oracle and `MFA_ROLLEN` stay by hand. Everything
// here is pure (no database): a fake source with `defineRoles({ planner: { beheer: false }, eigenaar: { beheer: true } })`,
// a fake oracle and fake routes prove that an extra role does not affect the suite; in the template the real registry
// stays `user` and `admin` (an app may add roles to it and does not have to change these tests for that).
//
// Expected interface in test/security/fixtures.ts (to be built by the developer; read dynamically here, so this file
// compiles before they exist and then fails on an assertion):
//   type Bron = { register: Roles; oracle: Readonly<Record<string, readonly string[]>>; mfaRollen: readonly string[] }
//   MFA_ROLLEN: readonly Role[]                           // ['admin'] in the template
//   actorSoorten(bron?): { soort: string; rol: string | null; mfa: boolean }[]
//   verwachteUitkomst(soort: string, permissie: string, bron?): Uitkomst
//   beheerrollenMet(permissie: string, bron?): string[]
//   ac4Gevallen(routes, bron?): { soort: string; route: R }[]      (a tuple [soort, route] is fine too)
//   ac5Gevallen(routes, bron?): { soort: string; route: R }[]
//   appUseVerschil(bron?): string[]    beheerVerschil(bron?): string[]
// Unit test: fixtures.ts reads APP_ORIGIN on load (via harness.ts), so stub first and then import dynamically.

interface Bron {
  readonly register: Roles;
  readonly oracle: Readonly<Record<string, readonly string[]>>;
  readonly mfaRollen: readonly string[];
}
interface Soort {
  readonly soort: string;
  readonly rol: string | null;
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
type UitkomstFn = (soort: string, permissie: string, bron?: Bron) => Uitkomst;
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
  const functie = nodig('actorSoorten', soortenSchema);
  return bron === undefined ? functie() : functie(bron);
};
// An unexpected error (like the old verwachteUitkomst that ignores the source and does not know the fake permission)
// counts as a failed assertion, not as a load error: that way leerpunt-bewijs proves the test is red on the base for
// the right reason.
const uitkomst = (soort: string, permissie: string, bron?: Bron): Uitkomst => {
  const functie = nodig('verwachteUitkomst', uitkomstSchema);
  try {
    return bron === undefined ? functie(soort, permissie) : functie(soort, permissie, bron);
  } catch (fout) {
    return expect.fail(`verwachteUitkomst('${soort}', '${permissie}') threw: ${String(fout)}`);
  }
};
const beheerrollenMet = (permissie: string, bron?: Bron): string[] => {
  const functie = nodig('beheerrollenMet', beheerrollenSchema);
  return bron === undefined ? functie(permissie) : functie(permissie, bron);
};
const appUseVerschil = (bron?: Bron): string[] => {
  const functie = nodig('appUseVerschil', verschilSchema);
  return bron === undefined ? functie() : functie(bron);
};
const beheerVerschil = (bron?: Bron): string[] => {
  const functie = nodig('beheerVerschil', verschilSchema);
  return bron === undefined ? functie() : functie(bron);
};
const gevallen = (naam: 'ac4Gevallen' | 'ac5Gevallen', routes: readonly NepRoute[], bron?: Bron): Paar[] => {
  const functie = nodig(naam, gevallenSchema);
  return (bron === undefined ? functie(routes) : functie(routes, bron)).map((geval) => paarSchema.parse(geval));
};

// A case is `{ soort, route }` (or a tuple `[soort, route]`); the route is the same as the one that went in.
const paarSchema = z.union([
  z.object({ soort: z.string(), route: z.unknown() }),
  z.tuple([z.string(), z.unknown()]).transform(([soort, route]) => ({ soort, route })),
]);
type Paar = z.infer<typeof paarSchema>;

const label = (route: NepRoute): string => `${route.contract.method} ${route.contract.path}`;

// The live source of this repo (template or app): the real registry, the oracle and MFA_ROLLEN from fixtures.ts. A missing
// MFA_ROLLEN is a failed assertion, not a ZodError.
function echteBron(): Bron {
  const mfaRollen = z.array(z.string()).safeParse(uitvoer.MFA_ROLLEN);
  expect(mfaRollen.success, 'test/security/fixtures.ts exports MFA_ROLLEN').toBe(true);
  return {
    register: roles,
    oracle: z.record(z.string(), z.array(z.string())).parse(uitvoer.PERMISSIE_ORACLE),
    mfaRollen: mfaRollen.data ?? [],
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
  mfaRollen: ['admin', 'eigenaar'],
  ...extra,
});

// The FROZEN template source: a copy of what the template supplies (registry `user` without and `admin` with the
// counts-as-admin flag, MFA for admin, the oracle from test/security/fixtures.ts), apart from the live configuration.
// An app that adds a role and updates PERMISSIE_ORACLE and MFA_ROLLEN therefore does not have to change a test here.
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
    // Spec customers: the own customers of user and admin.
    'customers:read': ['user', 'admin'],
    'customers:write': ['user', 'admin'],
  },
  mfaRollen: ['admin'],
};

// Only in the template (the onderhoud entry in .claude/gates.json; `pnpm app:init` removes it, so in an app, also at
// `check:new-resource`, the safeguard is skipped): the frozen copy stays equal to the live template source.
const gatesTekst: unknown = JSON.parse(
  readFileSync(path.join(import.meta.dirname, '../../.claude/gates.json'), 'utf8'),
);
const IN_TEMPLATE = typeof gatesTekst === 'object' && gatesTekst !== null && 'onderhoud' in gatesTekst;

const GEEN_SESSIE: Soort = { soort: 'geenSessie', rol: null, mfa: false };
const ZONDER_ROL: Soort = { soort: 'zonderRol', rol: null, mfa: false };

const NEP_SOORTEN: Soort[] = [
  GEEN_SESSIE,
  ZONDER_ROL,
  { soort: 'user', rol: 'user', mfa: false },
  { soort: 'adminMfa', rol: 'admin', mfa: true },
  { soort: 'adminZonderMfa', rol: 'admin', mfa: false },
  { soort: 'planner', rol: 'planner', mfa: false },
  { soort: 'eigenaarMfa', rol: 'eigenaar', mfa: true },
  { soort: 'eigenaarZonderMfa', rol: 'eigenaar', mfa: false },
];

const ECHTE_SOORTEN: Soort[] = [
  GEEN_SESSIE,
  ZONDER_ROL,
  { soort: 'user', rol: 'user', mfa: false },
  { soort: 'adminMfa', rol: 'admin', mfa: true },
  { soort: 'adminZonderMfa', rol: 'admin', mfa: false },
];

const FORBIDDEN: Uitkomst = { toegestaan: false, status: 403, code: 'FORBIDDEN' };
const MFA_REQUIRED: Uitkomst = { toegestaan: false, status: 403, code: 'MFA_REQUIRED' };
const ONGEAUTHENTICEERD: Uitkomst = { toegestaan: false, status: 401, code: 'UNAUTHENTICATED' };
const TOEGESTAAN: Uitkomst = { toegestaan: true };

// ---------------------------------------------------------------------------------------------------------------------
// AC-13: actorSoorten
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-13: actorSoorten reads the kinds from the role registry', () => {
  test('suitecontract/AC-13: the fake registry with mfaRollen [admin, eigenaar] gives exactly these kinds, in this order', () => {
    expect(soortenVan(nepBron())).toStrictEqual(NEP_SOORTEN);
  });

  test('suitecontract/AC-13: the frozen template source gives exactly geenSessie, zonderRol, user, adminMfa, adminZonderMfa', () => {
    expect(soortenVan(BEVROREN_BRON)).toStrictEqual(ECHTE_SOORTEN);
  });

  test('suitecontract/AC-13: the frozen template source makes only admin require MFA (by hand, not from the registry)', () => {
    expect(BEVROREN_BRON.mfaRollen).toStrictEqual(['admin']);
    expect(BEVROREN_BRON.register.names).toStrictEqual(['user', 'admin']);
  });

  test('suitecontract/AC-13: in the template the frozen source equals the live source (oracle, mfaRollen, registry)', () => {
    if (!IN_TEMPLATE) return;
    const live = echteBron();

    expect(BEVROREN_BRON.oracle).toStrictEqual(live.oracle);
    expect(BEVROREN_BRON.mfaRollen).toStrictEqual(live.mfaRollen);
    expect(roles.names).toStrictEqual(['user', 'admin']);
  });

  test('suitecontract/AC-13: with the live source (no argument) every role from roles.names has at least one kind', () => {
    const rollen = soortenVan().flatMap((soort) => (soort.rol === null ? [] : [soort.rol]));

    expect(roles.names.length).toBeGreaterThanOrEqual(2);
    expect(roles.names.filter((rol) => !rollen.includes(rol))).toStrictEqual([]);
  });

  test('suitecontract/AC-13: the MFA requirement follows mfaRollen, not the admin flag: an admin role outside mfaRollen is one plain kind', () => {
    const soorten = soortenVan(nepBron({ mfaRollen: ['admin'] }));

    expect(soorten.filter((soort) => soort.rol === 'eigenaar')).toStrictEqual([
      { soort: 'eigenaar', rol: 'eigenaar', mfa: false },
    ]);
    expect(soorten.map((soort) => soort.soort)).not.toContain('eigenaarMfa');
  });

  test('suitecontract/AC-13: a role without the admin flag in mfaRollen still gets <rol>Mfa and <rol>ZonderMfa', () => {
    const soorten = soortenVan(nepBron({ mfaRollen: ['admin', 'planner'] }));

    expect(soorten.filter((soort) => soort.rol === 'planner')).toStrictEqual([
      { soort: 'plannerMfa', rol: 'planner', mfa: true },
      { soort: 'plannerZonderMfa', rol: 'planner', mfa: false },
    ]);
  });

  test('suitecontract/AC-13: without mfaRollen every role has one kind with the role name; geenSessie and zonderRol stay in front', () => {
    expect(soortenVan(nepBron({ mfaRollen: [] })).map((soort) => soort.soort)).toStrictEqual([
      'geenSessie',
      'zonderRol',
      'user',
      'admin',
      'planner',
      'eigenaar',
    ]);
  });

  test('suitecontract/AC-13: the order follows register.names, not the order of mfaRollen; kind names are unique', () => {
    const soorten = soortenVan(nepBron({ mfaRollen: ['eigenaar', 'admin'] })).map((soort) => soort.soort);

    expect(soorten).toStrictEqual(NEP_SOORTEN.map((soort) => soort.soort));
    expect(new Set(soorten).size).toBe(soorten.length);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-14: verwachteUitkomst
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
  ])('suitecontract/AC-14: $soort on $permissie gives $verwacht', ({ soort, permissie, verwacht }) => {
    expect(uitkomst(soort, permissie, bron)).toStrictEqual(verwacht);
  });

  test('suitecontract/AC-14: a kind outside actorSoorten throws with the message from design 7', () => {
    const functie = nodig('verwachteUitkomst', uitkomstSchema);

    expect(() => functie('bossMfa', 'plan:read', bron)).toThrow(
      "unknown actor kind 'bossMfa' (not in actorSoorten of the role registry)",
    );
  });

  test('suitecontract/AC-14: a kind of a role outside mfaRollen (plannerMfa) throws too', () => {
    const functie = nodig('verwachteUitkomst', uitkomstSchema);

    expect(() => functie('plannerMfa', 'plan:read', bron)).toThrow("unknown actor kind 'plannerMfa'");
  });

  test('suitecontract/AC-14: a permission outside the oracle throws with the existing message', () => {
    const functie = nodig('verwachteUitkomst', uitkomstSchema);

    expect(() => functie('user', 'missing:perm', bron)).toThrow(
      "permission 'missing:perm' is not in PERMISSIE_ORACLE (test/security/fixtures.ts)",
    );
  });

  test('suitecontract/AC-14: the MFA requirement comes from mfaRollen: eigenaar without a mfaRollen entry is simply allowed on eigen:beheer', () => {
    const zonderEigenaar = nepBron({ mfaRollen: ['admin'] });

    expect(uitkomst('eigenaar', 'eigen:beheer', zonderEigenaar)).toStrictEqual(TOEGESTAAN);
  });
});

describe('suitecontract/AC-14: verwachteUitkomst with the frozen template source equal to a table by hand', () => {
  // `user` may have only these permissions (the file permissions from spec bestandsopslag, part B are among them);
  // otherwise every permission is for admin (with MFA) and refuses `user`.
  // Spec customers adds customers:read and customers:write for `user`.
  const USER_MAG = [
    'app.use',
    'me:read',
    'me:update',
    'files:read',
    'files:write',
    'customers:read',
    'customers:write',
  ];

  function handTabel(soort: string, permissie: string): Uitkomst {
    if (soort === 'geenSessie') return ONGEAUTHENTICEERD;
    if (soort === 'zonderRol') return FORBIDDEN;
    if (soort === 'user') return USER_MAG.includes(permissie) ? TOEGESTAAN : FORBIDDEN;
    if (soort === 'adminMfa') return TOEGESTAAN;
    if (soort === 'adminZonderMfa') return MFA_REQUIRED;
    throw new Error(`unexpected kind '${soort}'`);
  }

  test('suitecontract/AC-14: the frozen oracle names the permissions the table counts on', () => {
    const permissies = Object.keys(BEVROREN_BRON.oracle);

    expect(permissies).toEqual(expect.arrayContaining(USER_MAG));
    expect(permissies.length).toBeGreaterThan(USER_MAG.length);
  });

  test('suitecontract/AC-14: for every permission and each of the five kinds the outcome equals the table', () => {
    const permissies = Object.keys(BEVROREN_BRON.oracle);
    const verschillen = ECHTE_SOORTEN.flatMap(({ soort }) =>
      permissies.flatMap((permissie) => {
        const verwacht = handTabel(soort, permissie);
        const gekregen = uitkomst(soort, permissie, BEVROREN_BRON);
        return JSON.stringify(gekregen) === JSON.stringify(verwacht)
          ? []
          : [`${soort} on ${permissie}: expected ${JSON.stringify(verwacht)}, got ${JSON.stringify(gekregen)}`];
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

  test('suitecontract/AC-15: the order is that of register.names, not of the oracle or mfaRollen', () => {
    const bron = nepBron({
      oracle: { ...NEP_ORACLE, 'app.use': ['eigenaar', 'planner', 'admin', 'user'] },
      mfaRollen: ['eigenaar', 'admin'],
    });

    expect(beheerrollenMet('app.use', bron)).toStrictEqual(['admin', 'eigenaar']);
  });

  test('suitecontract/AC-15: a role in the oracle but not in mfaRollen does not count; an admin role without an oracle entry does not either', () => {
    const bron = nepBron({ mfaRollen: ['admin'] });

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

const sleutel = (soort: string, route: NepRoute): string => `${soort} ${label(route)}`;
const sleutels = (lijst: readonly Paar[]): string[] =>
  lijst.map(({ soort, route }) => {
    const gevonden = NEP_ROUTES.find((kandidaat) => kandidaat === route);
    expect(gevonden, `the case '${soort}' returns the route that went in`).toBeDefined();
    return gevonden === undefined ? soort : sleutel(soort, gevonden);
  });

describe('suitecontract/AC-15: ac4Gevallen and ac5Gevallen with fake routes', () => {
  test('suitecontract/AC-15: ac4Gevallen holds exactly the pairs that must give FORBIDDEN, as a sorted set', () => {
    const verwacht = [
      ...['zonderRol'].map((soort) => sleutel(soort, nepRoutes.gebruik)),
      ...['zonderRol', 'user', 'adminMfa', 'adminZonderMfa', 'eigenaarMfa', 'eigenaarZonderMfa'].map((soort) =>
        sleutel(soort, nepRoutes.plan),
      ),
      ...['zonderRol', 'user', 'adminMfa', 'adminZonderMfa', 'planner'].flatMap((soort) => [
        sleutel(soort, nepRoutes.eigenLezen),
        sleutel(soort, nepRoutes.eigenSchrijven),
      ]),
    ].sort();

    expect(sleutels(gevallen('ac4Gevallen', NEP_ROUTES, nepBron())).sort()).toStrictEqual(verwacht);
  });

  test('suitecontract/AC-15: every pair of ac4Gevallen gives 403 FORBIDDEN according to verwachteUitkomst, and geenSessie is not in it', () => {
    const bron = nepBron();
    const lijst = gevallen('ac4Gevallen', NEP_ROUTES, bron);

    expect(lijst.length).toBeGreaterThan(0);
    for (const { soort, route } of lijst) {
      const nep = NEP_ROUTES.find((kandidaat) => kandidaat === route);
      expect(nep, soort).toBeDefined();
      expect(uitkomst(soort, nep?.contract.permission ?? '', bron), soort).toStrictEqual(FORBIDDEN);
      expect(soort).not.toBe('geenSessie');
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

    expect(sleutels(gevallen('ac5Gevallen', NEP_ROUTES, nepBron())).sort()).toStrictEqual(verwacht);
  });

  test('suitecontract/AC-15: every ZonderMfa pair of ac5Gevallen gives 403 MFA_REQUIRED and every Mfa pair is allowed (and so a GET)', () => {
    const bron = nepBron();
    const lijst = gevallen('ac5Gevallen', NEP_ROUTES, bron);

    expect(lijst.length).toBeGreaterThan(0);
    for (const { soort, route } of lijst) {
      const nep = NEP_ROUTES.find((kandidaat) => kandidaat === route);
      expect(nep, soort).toBeDefined();
      const permissie = nep?.contract.permission ?? '';
      if (soort.endsWith('ZonderMfa')) expect(uitkomst(soort, permissie, bron), soort).toStrictEqual(MFA_REQUIRED);
      else {
        expect(uitkomst(soort, permissie, bron), soort).toStrictEqual(TOEGESTAAN);
        expect(nep?.contract.method, `${soort} only on a GET (no side effect)`).toBe('GET');
      }
    }
  });

  test('suitecontract/AC-15: without an admin role in mfaRollen ac5Gevallen has nothing and ac4Gevallen no MFA exception', () => {
    const bron = nepBron({ mfaRollen: [] });

    expect(gevallen('ac5Gevallen', NEP_ROUTES, bron)).toStrictEqual([]);
    expect(sleutels(gevallen('ac4Gevallen', NEP_ROUTES, bron))).toContain(sleutel('admin', nepRoutes.plan));
    expect(sleutels(gevallen('ac4Gevallen', NEP_ROUTES, bron))).not.toContain(
      sleutel('eigenaar', nepRoutes.eigenLezen),
    );
  });

  test('suitecontract/AC-15: an empty route list gives no cases', () => {
    expect(gevallen('ac4Gevallen', [], nepBron())).toStrictEqual([]);
    expect(gevallen('ac5Gevallen', [], nepBron())).toStrictEqual([]);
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
    lijst.map(({ soort, route }) => {
      const gevonden = echteRoutes.find((kandidaat) => kandidaat === route);
      expect(gevonden, `the case '${soort}' returns the route that went in`).toBeDefined();
      return gevonden === undefined ? soort : `${soort} ${routeLabel(gevonden)}`;
    });

  test('suitecontract/AC-15: for the frozen source ac4Gevallen equals (user, routes without user in the oracle) and (zonderRol, every route)', () => {
    expect(echteRoutes.length).toBeGreaterThan(0);
    expect(alsSleutels(gevallen('ac4Gevallen', echteRoutes, BEVROREN_BRON)).sort()).toStrictEqual(oud().ac4);
  });

  test('suitecontract/AC-15: the default source (no argument) has zonderRol on every route and never geenSessie', () => {
    const lijst = gevallen('ac4Gevallen', echteRoutes);
    const zonderRol = lijst.filter(({ soort }) => soort === 'zonderRol').map(({ route }) => route);

    expect(echteRoutes.length).toBeGreaterThan(0);
    expect(echteRoutes.filter((route) => !zonderRol.includes(route))).toStrictEqual([]);
    expect(lijst.filter(({ soort }) => soort === 'geenSessie')).toStrictEqual([]);
  });

  test('suitecontract/AC-15: for the frozen source ac5Gevallen equals adminZonderMfa on every admin route and adminMfa on its GET routes', () => {
    expect(oud().ac5.length).toBeGreaterThan(0);
    expect(alsSleutels(gevallen('ac5Gevallen', echteRoutes, BEVROREN_BRON)).sort()).toStrictEqual(oud().ac5);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-16: appUseVerschil, beheerVerschil and the shape of routes.int.test.ts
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
  test('suitecontract/AC-16: eigenaar counts as admin in the registry but is not in mfaRollen: [eigenaar]', () => {
    expect(beheerVerschil(nepBron({ mfaRollen: ['admin'] }))).toStrictEqual(['eigenaar']);
  });

  test('suitecontract/AC-16: planner is in mfaRollen but does not count as admin: [planner]', () => {
    expect(beheerVerschil(nepBron({ mfaRollen: ['admin', 'eigenaar', 'planner'] }))).toStrictEqual(['planner']);
  });

  test('suitecontract/AC-16: mfaRollen equal to the admin roles of the registry: []', () => {
    expect(beheerVerschil(nepBron({ mfaRollen: ['admin', 'eigenaar'] }))).toStrictEqual([]);
  });

  test('suitecontract/AC-16: without mfaRollen all admin roles are a difference, in the order of register.names', () => {
    expect(beheerVerschil(nepBron({ mfaRollen: [] }))).toStrictEqual(['admin', 'eigenaar']);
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
    expect(geimporteerd()).toEqual(expect.arrayContaining(['ac4Gevallen', 'ac5Gevallen']));
    expect(aanroepen('ac4Gevallen')).toBeGreaterThanOrEqual(1);
    expect(aanroepen('ac5Gevallen')).toBeGreaterThanOrEqual(1);
  });

  test('suitecontract/AC-16: the role tests run appUseVerschil and beheerVerschil, with the message from design 7', () => {
    const tekst = bron.getFullText();

    expect(aanroepen('appUseVerschil')).toBeGreaterThanOrEqual(1);
    expect(aanroepen('beheerVerschil')).toBeGreaterThanOrEqual(1);
    expect(tekst).toContain(
      "to PERMISSIE_ORACLE['app.use'] and to every permission the role gets (test/security/fixtures.ts)",
    );
    expect(tekst).toContain('in MFA_ROLLEN if it counts as admin, otherwise not (test/security/fixtures.ts)');
  });

  test('suitecontract/AC-16: adminHeeftPermissie is replaced by beheerrollenMet (AC-1 and AC-7 count with it)', () => {
    expect(geimporteerd()).not.toContain('adminHeeftPermissie');
    expect(aanroepen('adminHeeftPermissie')).toBe(0);
    expect(geimporteerd()).toContain('beheerrollenMet');
    expect(aanroepen('beheerrollenMet')).toBeGreaterThanOrEqual(1);
  });

  test('suitecontract/AC-16: the role and kind lists are no longer fixed in the source: roles.names is not compared with a fixed list', () => {
    const tekst = bron.getFullText();

    expect(tekst).not.toContain("toStrictEqual(['admin', 'user'])");
    expect(tekst).not.toContain("(['user', 'zonderRol'] as const)");
  });
});
