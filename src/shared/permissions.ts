import { definePermissions } from '#core/shared/can.ts';
// Via the alias and not './roles.ts': test/rails/new-resource-lijst.test.ts copies this file without
// src/shared/roles.ts to a temporary directory.
import { roles } from '#shared/roles.ts';

// Permission table of the app (spec accountbeheer) over the role registry of the app (src/shared/roles.ts). Core adds
// 'app.use' and demands MFA for every permission of an admin role.
// A new permission gets a test per forbidden role (src/shared/permissions.test.ts does that for the whole table).
export const permissions = definePermissions(roles, {
  'me:read': { roles: ['user', 'admin'] },
  // Spec eigen-account: the user's own account (name, sessions, email confirmation); always the account from the session.
  'me:update': { roles: ['user', 'admin'] },
  'accounts:read': { roles: ['admin'] },
  'accounts:invite': { roles: ['admin'] },
  // Spec accountbeheer-uitbreiding (OV-2, ADR 0043): block and unblock.
  'accounts:manage': { roles: ['admin'] },
  // Spec design-system (OV-1): the catalogue, also in production; the guard hides it, it protects no secret.
  'design-system:read': { roles: ['admin'] },
  // Spec bestandsopslag (part B): the user's own files; an admin sees no files of someone else (OV-10).
  'files:read': { roles: ['user', 'admin'] },
  'files:write': { roles: ['user', 'admin'] },
  // Spec customers: the user's own customers; an admin sees no customers of someone else.
  'customers:read': { roles: ['user', 'admin'] },
  'customers:write': { roles: ['user', 'admin'] },
});

export type Permission = (typeof permissions.names)[number];
export const { can, check } = permissions;
