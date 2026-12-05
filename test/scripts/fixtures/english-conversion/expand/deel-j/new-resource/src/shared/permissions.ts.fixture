import { definePermissions } from '#core/shared/can.ts';
// Via de alias en niet './roles.ts': test/rails/new-resource-lijst.test.ts kopieert dit bestand zonder src/shared/roles.ts
// naar een tijdelijke map.
import { roles } from '#shared/roles.ts';

// Permissietabel van de app (spec accountbeheer) over het rollenregister van de app (src/shared/roles.ts). Core voegt 'app.use'
// toe en eist MFA voor elke permissie van een beheerrol.
// Een nieuwe permissie krijgt een test per verboden rol (src/shared/permissions.test.ts doet dat voor de hele tabel).
export const permissions = definePermissions(roles, {
  'me:read': { roles: ['user', 'admin'] },
  // Spec eigen-account: het eigen account (naam, sessies, e-mailbevestiging); altijd het account uit de sessie.
  'me:update': { roles: ['user', 'admin'] },
  'accounts:read': { roles: ['admin'] },
  'accounts:invite': { roles: ['admin'] },
  // Spec accountbeheer-uitbreiding (OV-2, ADR 0043): blokkeren en deblokkeren.
  'accounts:manage': { roles: ['admin'] },
  // Spec design-system (OV-1): de catalogus, ook in productie; de guard verbergt hem, hij beschermt geen geheim.
  'design-system:read': { roles: ['admin'] },
  // Spec bestandsopslag (deel B): de eigen bestanden; een admin ziet geen bestanden van een ander (OV-10).
  'files:read': { roles: ['user', 'admin'] },
  'files:write': { roles: ['user', 'admin'] },
});

export type Permission = (typeof permissions.names)[number];
export const { can, check } = permissions;
