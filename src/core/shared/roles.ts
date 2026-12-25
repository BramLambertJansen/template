import { ROLE_NAME_MAX_LENGTH } from './limits.ts';

// The role registry (spec rollenregister, ADR 0040): core supplies the base roles `user` and `admin` (beheer), the app adds
// the rest in src/shared/roles.ts with defineRoles. Core always receives the registry as an argument (R-LAYER-02): no global
// registration. `beheer` determines the MFA requirement (can(), app.is_mfa_admin(), login policy) and the last-admin rule.
// The database keeps the same registry in app.roles; test/auth/roles-register.int.test.ts keeps them equal.
export interface RoleRule {
  readonly beheer: boolean;
}

export type BaseRole = 'user' | 'admin';

// `names` is typed broadly on purpose (every name is a string, the base roles come first): a role arrives as text from the
// database and from /api/me, and `z.enum(roles.names)` accepts exactly the names of the registry. The names as a type (for
// `Record<Role, …>`: seed accounts, roleLabels) come from `RoleOf<typeof roles>`; from text to that type goes via `parse`.
export interface Roles<Name extends string = string> {
  readonly names: readonly [BaseRole, BaseRole, ...string[]];
  // An unknown name (also a role that exists only in the database) is not an admin.
  readonly isBeheer: (name: unknown) => boolean;
  // The role if it is in the registry, otherwise null.
  readonly parse: (name: unknown) => Name | null;
}

export type RoleOf<R extends Roles> = R extends Roles<infer Name> ? Name : never;

const BASE_ROLES = { user: { beheer: false }, admin: { beheer: true } } as const satisfies Record<BaseRole, RoleRule>;
// The same shape as the CHECK on app.roles.name.
const ROLE_NAME = /^[a-z][a-z0-9_]*$/;

function assertRoleName(name: string): void {
  if (Object.hasOwn(BASE_ROLES, name)) throw new Error(`defineRoles: '${name}' is a base role of core`);
  if (!ROLE_NAME.test(name))
    throw new Error(`defineRoles: role name ${JSON.stringify(name)} does not match ^[a-z][a-z0-9_]*$`);
  if (name.length > ROLE_NAME_MAX_LENGTH) {
    throw new Error(`defineRoles: role name '${name}' is longer than ${String(ROLE_NAME_MAX_LENGTH)} characters`);
  }
}

export function defineRoles<const Extra extends Record<string, RoleRule>>(
  extra: Extra,
): Roles<BaseRole | (keyof Extra & string)> {
  const beheer = new Map<string, boolean>([
    ['user', BASE_ROLES.user.beheer],
    ['admin', BASE_ROLES.admin.beheer],
  ]);
  for (const [name, rule] of Object.entries(extra)) {
    assertRoleName(name);
    beheer.set(name, rule.beheer);
  }
  const known = (name: unknown): name is BaseRole | (keyof Extra & string) =>
    typeof name === 'string' && beheer.has(name);
  return {
    names: ['user', 'admin', ...Object.keys(extra)],
    isBeheer: (name) => known(name) && beheer.get(name) === true,
    parse: (name) => (known(name) ? name : null),
  };
}

// The default registry: only the base roles. For core code and tests that have no registry of an app.
export const baseRoles = defineRoles({});

export interface RoleRow {
  readonly name: string;
  readonly beheer: boolean;
}

export interface RoleDifferences {
  // In the code's registry, not in app.roles: assigning fails on the foreign key.
  readonly onlyInRegister: readonly string[];
  // In app.roles, not in the registry: the role is FORBIDDEN on every route.
  readonly onlyInRows: readonly string[];
  // In both, with a different beheer flag.
  readonly beheerDiffers: readonly string[];
}

// Compares the code's registry with the rows of app.roles (spec rollenregister, AC-13); all empty = equal.
export function compareRoles(roles: Roles, rows: readonly RoleRow[]): RoleDifferences {
  const inRows = new Set(rows.map((row) => row.name));
  return {
    onlyInRegister: roles.names.filter((name) => !inRows.has(name)).sort(),
    onlyInRows: rows
      .map((row) => row.name)
      .filter((name) => roles.parse(name) === null)
      .sort(),
    beheerDiffers: rows
      .filter((row) => roles.parse(row.name) !== null && roles.isBeheer(row.name) !== row.beheer)
      .map((row) => row.name)
      .sort(),
  };
}
