import { definePermissions } from '#core/shared/can.ts';
// Via the alias and not './roles.ts': test/rails/new-resource-lijst.test.ts copies this file without
// src/shared/roles.ts to a temporary directory.
import { roles } from '#shared/roles.ts';

// Permission table of the app over the role registry of the app (src/shared/roles.ts). Core adds 'app.use' and the kit
// table (src/core/shared/permissions.ts, with me:* and accounts:*), and demands MFA for every permission of an admin
// role.
// A new permission gets a test per forbidden role (src/shared/permissions.test.ts does that for the whole table).
const ownPermissions = {
  // Spec bestandsopslag (part B): the user's own files; an admin sees no files of someone else (OV-10).
  'files:read': { roles: ['user', 'admin'] },
  'files:write': { roles: ['user', 'admin'] },
} as const;
// Kit permissions for own roles, for example { auditor: ['design-system:read'] } for a role with `beheer`.
const kitGrants = {} as const;
export const permissions = definePermissions(roles, ownPermissions, kitGrants);

export type Permission = (typeof permissions.names)[number];
export const { can, check } = permissions;
