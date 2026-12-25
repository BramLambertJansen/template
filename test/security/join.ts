import type { Roles } from '../../src/core/shared/roles.ts';
import type { Bron, RouteSample } from './fixtures.ts';
import type { ResourceRegel, RouteKlasse } from './resources.ts';

// Joins the kit part and the app part of the security suite (spec kit-and-app-parts, PR 3). Only type imports, so a test
// calls it with fake parts, without APP_ORIGIN or a database.

type Lists = Readonly<Record<string, readonly string[]>>;

export interface OracleParts {
  readonly kit: { readonly oracle: Lists; readonly mfaRoles: readonly string[] };
  readonly app: { readonly oracle: Lists; readonly roleGrants: Lists; readonly mfaRoles: readonly string[] };
}

// Together with `register` the result is a `Bron`.
export function joinOracle(register: Roles, parts: OracleParts): Pick<Bron, 'oracle' | 'mfaRollen'> {
  throw new Error('not built', { cause: { register, parts } });
}

export interface SuitePart {
  readonly routes: Readonly<Record<string, RouteKlasse>>;
  readonly resources: Readonly<Record<string, ResourceRegel>>;
  readonly samples: Readonly<Record<string, RouteSample>>;
}

export function joinSuite(kit: SuitePart, app: SuitePart): SuitePart {
  throw new Error('not built', { cause: { kit, app } });
}
