import type { WithUser } from '#core/api/db/types.ts';
import { UserId } from '#core/shared/ids.ts';
import { roles } from '#shared/roles.ts';

// Login demands MFA for every admin role of the registry (spec rollenregister, AC-6); a role outside the registry or no
// role does not (it gets in nowhere afterwards: can() refuses it).
export function createLoginPolicy(withUser: WithUser) {
  return (userId: string) =>
    withUser(
      { userId: UserId.parse(userId), sessionStrength: 'password' },
      (_tx, actorRole) => Promise.resolve(roles.isBeheer(actorRole.role)),
      { requestId: crypto.randomUUID(), readOnly: true },
    );
}
