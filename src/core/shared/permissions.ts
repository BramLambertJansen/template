import type { BaseRole } from './roles.ts';

// The kit part of the permission table (spec kit-and-app-parts, ADR 0124); the app part is in src/shared/permissions.ts.
// Kit rows name only base roles; an app gives its own roles a kit permission through the grants of definePermissions.
export const kitPermissions = {
  // Spec design-system (OV-1): the catalogue, also in production; the guard hides it, it protects no secret.
  'design-system:read': { roles: ['admin'] },
} as const satisfies Readonly<Record<string, { readonly roles: readonly BaseRole[] }>>;
