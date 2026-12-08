import type { Roles } from './roles.ts';

// Permissions (framework §6, ADR 0040): one function for API and frontend; the API stays the real check, RLS the second
// layer. The app supplies the role registry (src/shared/roles.ts) and the table (src/shared/permissions.ts). Core adds
// 'app.use' (every role in the registry) and derives the MFA requirement from the registry: every permission an admin role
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
type CorePermission = typeof CORE_PERMISSION;

export interface Permissions<Permission extends string> {
  readonly names: readonly Permission[];
  // The registry the table was built with; the route kit and the app read it here.
  readonly roles: Roles;
  readonly check: (actor: CanActor | null, permission: Permission) => Decision;
  readonly can: (actor: CanActor | null, permission: Permission) => boolean;
}

type Table = Record<string, PermissionRule>;

function assertTable(roles: Roles, appTable: Table): void {
  for (const [name, rule] of Object.entries(appTable)) {
    if (name === CORE_PERMISSION) throw new Error(`Permissie '${name}' bestaat al in core`);
    const unknown = rule.roles.filter((role) => roles.parse(role) === null);
    if (unknown.length > 0) {
      throw new Error(`Permissie '${name}' noemt een rol buiten het register: ${unknown.join(', ')}`);
    }
  }
}

function build(roles: Roles, appTable: Table): Permissions<string> {
  assertTable(roles, appTable);
  const table: Readonly<Record<string, PermissionRule>> = { [CORE_PERMISSION]: { roles: roles.names }, ...appTable };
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

export function definePermissions<const T extends Table>(
  roles: Roles,
  appTable: T,
): Permissions<CorePermission | (keyof T & string)> {
  return build(roles, appTable);
}
