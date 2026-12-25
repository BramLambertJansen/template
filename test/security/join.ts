import type { Roles } from '../../src/core/shared/roles.ts';
import type { Bron, RouteSample } from './fixtures.ts';
import type { ResourceRegel, RouteKlasse } from './resources.ts';

// Joins the kit part and the app part of the security suite (spec kit-and-app-parts, PR 3). Only type imports, so a test
// calls it with fake parts, without APP_ORIGIN or a database. A refused row throws while the suite loads, so the whole
// suite is red with its name. Own keys only (Object.hasOwn): `constructor` is an ordinary name.

type Lists = Readonly<Record<string, readonly string[]>>;

export interface OracleParts {
  readonly kit: { readonly oracle: Lists; readonly mfaRoles: readonly string[] };
  readonly app: { readonly oracle: Lists; readonly roleGrants: Lists; readonly mfaRoles: readonly string[] };
}

// The two fixed roles, literal as in definePermissions.
const BASE_ROLES: readonly string[] = ['user', 'admin'];

// Throws with every offender of one check, in the order of the app part.
function refuse(message: string, offenders: readonly string[]): void {
  if (offenders.length > 0) throw new Error(`${message}: ${offenders.join(', ')}`);
}

// 'permission (role)' for every role in the lists that the predicate selects.
const offendingRoles = (lists: Lists, offends: (role: string) => boolean): string[] =>
  Object.entries(lists).flatMap(([name, roles]) => roles.filter(offends).map((role) => `${name} (${role})`));

function refuseOracle(register: Roles, { kit, app }: OracleParts): void {
  refuse(
    'joinOracle: APP_ORACLE names a kit permission',
    Object.keys(app.oracle).filter((name) => Object.hasOwn(kit.oracle, name)),
  );
  refuse(
    'joinOracle: APP_ROLE_GRANTS names a permission outside the kit',
    Object.keys(app.roleGrants).filter((name) => !Object.hasOwn(kit.oracle, name)),
  );
  refuse(
    'joinOracle: APP_ROLE_GRANTS names a base role',
    offendingRoles(app.roleGrants, (role) => BASE_ROLES.includes(role)),
  );
  refuse(
    'joinOracle: APP_MFA_ROLES names a base role',
    app.mfaRoles.filter((role) => BASE_ROLES.includes(role)),
  );
  const unknown = (role: string): boolean => !register.names.includes(role);
  refuse('joinOracle: APP_ORACLE names a role outside the registry', offendingRoles(app.oracle, unknown));
  refuse('joinOracle: APP_ROLE_GRANTS names a role outside the registry', offendingRoles(app.roleGrants, unknown));
  refuse('joinOracle: APP_MFA_ROLES names a role outside the registry', app.mfaRoles.filter(unknown));
}

// Together with `register` the result is a `Bron`.
export function joinOracle(register: Roles, parts: OracleParts): Pick<Bron, 'oracle' | 'mfaRollen'> {
  refuseOracle(register, parts);
  const { kit, app } = parts;
  const grants = new Map(Object.entries(app.roleGrants));
  const kitRows = Object.entries(kit.oracle).map(
    ([name, roles]) => [name, [...roles, ...(grants.get(name) ?? [])]] as const,
  );
  return {
    oracle: { ...Object.fromEntries(kitRows), ...app.oracle },
    mfaRollen: [...kit.mfaRoles, ...app.mfaRoles],
  };
}

export interface SuitePart {
  readonly routes: Readonly<Record<string, RouteKlasse>>;
  readonly resources: Readonly<Record<string, ResourceRegel>>;
  readonly samples: Readonly<Record<string, RouteSample>>;
}

export function joinSuite(kit: SuitePart, app: SuitePart): SuitePart {
  refuse(
    'joinSuite: APP_ROUTES names a kit route',
    Object.keys(app.routes).filter((route) => Object.hasOwn(kit.routes, route)),
  );
  refuse(
    'joinSuite: APP_RESOURCES names a kit resource',
    Object.keys(app.resources).filter((name) => Object.hasOwn(kit.resources, name)),
  );
  const kitTables = Object.values(kit.resources).map((row) => row.tabel);
  refuse(
    'joinSuite: APP_RESOURCES names the table of a kit resource',
    Object.entries(app.resources)
      .filter(([, row]) => kitTables.includes(row.tabel))
      .map(([name, row]) => `${name} (${row.tabel})`),
  );
  refuse(
    'joinSuite: APP_SAMPLES names a kit route',
    Object.keys(app.samples).filter((route) => Object.hasOwn(kit.routes, route) || Object.hasOwn(kit.samples, route)),
  );
  return {
    routes: { ...kit.routes, ...app.routes },
    resources: { ...kit.resources, ...app.resources },
    samples: { ...kit.samples, ...app.samples },
  };
}
