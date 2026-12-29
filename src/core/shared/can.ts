import { kitPermissions } from './permissions.ts';
import type { BaseRole, Roles } from './roles.ts';

// Permissions (framework §6, ADR 0040): one function for API and frontend; the API stays the real check, RLS the second
// layer. The app supplies the role registry (src/shared/roles.ts), its own table and the grants of kit permissions to its
// own roles (src/shared/permissions.ts). Core adds 'app.use' (every role in the registry) and the kit table
// (src/core/shared/permissions.ts), and derives the MFA requirement from the registry: every permission an admin role
// has requires an MFA session for that role. The app cannot turn that off; the RLS helper app.is_mfa_admin() applies the
// same rule. A role outside the registry (only in the database) is FORBIDDEN on every permission.
export type SessionStrength = 'password' | 'mfa';

export interface CanActor {
  // The role as the database returns it; the registry decides whether it exists.
  readonly role: string;
  readonly sessionStrength: SessionStrength;
}

export interface PermissionRule {
  // Names from the registry; definePermissions refuses a name outside it on load.
  readonly roles: readonly string[];
}

export type Decision =
  { readonly ok: true } | { readonly ok: false; readonly code: 'UNAUTHENTICATED' | 'FORBIDDEN' | 'MFA_REQUIRED' };

const CORE_PERMISSION = 'app.use';
export type KitPermission = typeof CORE_PERMISSION | keyof typeof kitPermissions;

export interface Permissions<Permission extends string> {
  readonly names: readonly Permission[];
  // The registry the table was built with; the route kit and the app read it here.
  readonly roles: Roles;
  readonly check: (actor: CanActor | null, permission: Permission) => Decision;
  readonly can: (actor: CanActor | null, permission: Permission) => boolean;
}

// The part of the app's table that core needs. Without `names`, so a wider table fits a narrower one (ADR 0124).
export type PermissionCheck<Permission extends string> = Omit<Permissions<Permission>, 'names'>;

type Table = Record<string, PermissionRule>;
type GrantTable = Readonly<Record<string, readonly string[] | undefined>>;
type Grants<Name extends string> = Readonly<Partial<Record<Exclude<Name, BaseRole>, readonly KitPermission[]>>>;

const outsideRegistry = (roles: Roles, names: readonly string[]) => names.filter((role) => roles.parse(role) === null);

// A grant adds a kit permission to an own role. A role without `beheer` gets only what a role without `beheer` has in the
// kit table ('app.use' is there for every role).
function assertGrants(roles: Roles, kit: Table, grants: GrantTable): void {
  const entries = Object.entries(grants);
  const base = entries.find(([role]) => role === 'user' || role === 'admin');
  if (base !== undefined) throw new Error(`definePermissions: a grant cannot name the base role '${base[0]}'`);
  for (const [role, permissions] of entries) {
    const unknown = (permissions ?? []).find((permission) => !Object.hasOwn(kit, permission));
    if (unknown !== undefined) {
      throw new Error(`definePermissions: role '${role}' is granted '${unknown}', which is not a kit permission`);
    }
  }
  for (const [role, permissions] of entries) {
    if (roles.isBeheer(role)) continue;
    const denied = (permissions ?? []).find((name) => kit[name]?.roles.every((holder) => roles.isBeheer(holder)));
    if (denied !== undefined) {
      throw new Error(`definePermissions: '${denied}' is only for roles with beheer, '${role}' has none`);
    }
  }
}

function assertTables(roles: Roles, tables: { kit: Table; own: Table }, grants: GrantTable): void {
  const { kit, own } = tables;
  const twice = Object.keys(own).find((name) => Object.hasOwn(kit, name));
  if (twice !== undefined) throw new Error(`Permission '${twice}' already exists in core`);
  for (const [name, rule] of Object.entries(own)) {
    const unknown = outsideRegistry(roles, rule.roles);
    if (unknown.length > 0) {
      throw new Error(`Permission '${name}' names a role outside the registry: ${unknown.join(', ')}`);
    }
  }
  const strangers = outsideRegistry(roles, Object.keys(grants));
  if (strangers.length > 0) {
    throw new Error(`definePermissions: a grant names a role outside the registry: ${strangers.join(', ')}`);
  }
  assertGrants(roles, kit, grants);
}

function build(roles: Roles, own: Table, grants: GrantTable): Permissions<string> {
  const kit: Table = { [CORE_PERMISSION]: { roles: roles.names }, ...kitPermissions };
  assertTables(roles, { kit, own }, grants);
  const granted = (permission: string) =>
    Object.keys(grants).filter((role) => grants[role]?.includes(permission) === true);
  const joined = Object.entries(kit).map(
    ([name, rule]) => [name, { roles: [...rule.roles, ...granted(name)] }] as const,
  );
  const table: Readonly<Record<string, PermissionRule>> = { ...Object.fromEntries(joined), ...own };
  const check = (actor: CanActor | null, permission: string): Decision => {
    if (actor === null) return { ok: false, code: 'UNAUTHENTICATED' };
    const rule = Object.hasOwn(table, permission) ? table[permission] : undefined;
    if (rule === undefined || roles.parse(actor.role) === null || !rule.roles.includes(actor.role)) {
      return { ok: false, code: 'FORBIDDEN' };
    }
    if (roles.isBeheer(actor.role) && actor.sessionStrength !== 'mfa') return { ok: false, code: 'MFA_REQUIRED' };
    return { ok: true };
  };
  return { names: Object.keys(table), roles, check, can: (actor, permission) => check(actor, permission).ok };
}

export function definePermissions<Name extends string, const T extends Table>(
  roles: Roles<Name>,
  own: T,
  grants?: Grants<Name>,
): Permissions<KitPermission | (keyof T & string)> {
  return build(roles, own, grants ?? {});
}
