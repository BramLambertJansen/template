import type { BaseRole } from './roles.ts';

// The kit part of the permission table (spec kit-and-app-parts, ADR 0124); the app part is in src/shared/permissions.ts.
// Kit rows name only base roles; an app gives its own roles a kit permission through the grants of definePermissions.
export const kitPermissions = {
  // Spec design-system (OV-1): the catalogue, also in production; the guard hides it, it protects no secret.
  'design-system:read': { roles: ['admin'] },
  // The account module (ADR 0124): the own user (spec accountbeheer) and account management.
  'me:read': { roles: ['user', 'admin'] },
  // Spec eigen-account: the user's own account (name, sessions, email confirmation); always the account from the session.
  'me:update': { roles: ['user', 'admin'] },
  'accounts:read': { roles: ['admin'] },
  'accounts:invite': { roles: ['admin'] },
  // Spec accountbeheer-uitbreiding (OV-2, ADR 0043): block and unblock.
  'accounts:manage': { roles: ['admin'] },
} as const satisfies Readonly<Record<string, { readonly roles: readonly BaseRole[] }>>;
