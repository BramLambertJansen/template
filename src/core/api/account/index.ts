import type { AccountContracts } from '../../shared/account/contracts.ts';
import { defineAuditActions } from '../../shared/audit.ts';
import type { KitPermission, PermissionCheck } from '../../shared/can.ts';
import { createRouteKit, type RouteDef } from '../route/kit.ts';
import { createAccountsListRoute } from './accounts.ts';
import { createMeRoute } from './me.ts';

// The API side of the account module (ADR 0124): GET /me and GET /accounts, as routes the app puts next to its own.
export function createAccountApi(config: {
  readonly permissions: PermissionCheck<KitPermission>;
  readonly contracts: AccountContracts;
}): readonly RouteDef[] {
  const { permissions, contracts } = config;
  if (contracts.roles !== permissions.roles) {
    throw new Error('createAccountApi: contracts and permissions are made with different role registries');
  }
  // These routes only read, so the module has no audit actions.
  const { defineRoute } = createRouteKit<KitPermission>({ permissions, audit: defineAuditActions({}) });
  return [createMeRoute(defineRoute, contracts), createAccountsListRoute(defineRoute, contracts)];
}
