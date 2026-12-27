import type { AccountContracts } from '../../shared/account/contracts.ts';
import type { KitPermission } from '../../shared/can.ts';
import type { createRouteKit } from '../route/kit.ts';
import type { AccountServices } from './services.ts';

export type DefineAccountRoute = ReturnType<typeof createRouteKit<KitPermission, AccountServices>>['defineRoute'];

// The actor comes from the session and the role from the database (createApp); no own query needed.
export function createMeRoute(defineRoute: DefineAccountRoute, contracts: AccountContracts) {
  return defineRoute(contracts.meContract, ({ actor }) => ({
    id: actor.userId,
    name: actor.name,
    email: actor.email,
    role: actor.role,
    twoFactor: actor.twoFactorEnabled,
    staySignedIn: actor.staySignedIn === true,
  }));
}
