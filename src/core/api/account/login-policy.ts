import { UserId } from '../../shared/ids.ts';
import type { Roles } from '../../shared/roles.ts';
import type { WithUser } from '../db/types.ts';

// Login demands MFA for every admin role of the registry (spec rollenregister, AC-6); a role outside the registry or no
// role does not (it gets in nowhere afterwards: can() refuses it). The answer decides when a sign-in counts as
// completed; MFA itself is enforced by can() and app.is_mfa_admin().
export function createLoginPolicy(roles: Roles, withUser: WithUser): (userId: string) => Promise<boolean> {
  return (userId) =>
    withUser(
      { userId: UserId.parse(userId), sessionStrength: 'password' },
      (_tx, actorRole) => Promise.resolve(roles.isBeheer(actorRole.role)),
      { requestId: crypto.randomUUID(), readOnly: true },
    );
}
