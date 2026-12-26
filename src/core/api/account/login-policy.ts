import type { Roles } from '../../shared/roles.ts';
import type { WithUser } from '../db/types.ts';

// Login demands MFA for every admin role of the registry (spec account-module, PR 6). Stub: not built, answers false.
export const createLoginPolicy: (roles: Roles, withUser: WithUser) => (userId: string) => Promise<boolean> = () => () =>
  Promise.resolve(false);
