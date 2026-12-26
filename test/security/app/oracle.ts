import type { BaseRole } from '../../../src/core/shared/roles.ts';
import type { Role } from '../../../src/shared/roles.ts';

// The app part of the permission oracle (spec kit-and-app-parts): written by hand, never derived from check(),
// permissions or isBeheer. The generator finds the constants by name.

type OwnRole = Exclude<Role, BaseRole>;

// Own permission → the roles that have it.
export const APP_ORACLE = {
  // The files feature (spec bestandsopslag).
  'files:read': ['user', 'admin'],
  'files:write': ['user', 'admin'],
} as const satisfies Readonly<Record<string, readonly Role[]>>;

// Kit permission → own roles that have it, for example { 'app.use': ['auditor'], 'design-system:read': ['auditor'] }.
export const APP_ROLE_GRANTS = {} as const satisfies Readonly<Record<string, readonly OwnRole[]>>;

// Every own role with `beheer`.
export const APP_MFA_ROLES = [] as const satisfies readonly OwnRole[];
