import type { AccountContracts } from '../../shared/account/contracts.ts';
import { defineAuditActions } from '../../shared/audit.ts';
import type { KitPermission, PermissionCheck } from '../../shared/can.ts';
import type { Contract } from '../../shared/contract.ts';
import { createRouteKit, type RouteDef } from '../route/kit.ts';
import { createAccountsListRoute } from './accounts.ts';
import {
  createActivateRoute,
  createBlockRoute,
  createDeactivateRoute,
  createDeleteAccountRoute,
  createInviteRoute,
  createReinviteRoute,
  createResetLinkRoute,
  createRevokeInvitationRoute,
  createUnblockRoute,
} from './actions.ts';
import { createMeRoute } from './me.ts';
import {
  createConfirmEmailRoute,
  createExportRoute,
  createRenameRoute,
  createRevokeOtherSessionsRoute,
  createRevokeSessionRoute,
  createSessionsListRoute,
} from './own-account.ts';
import type { AccountServices } from './services.ts';

// The API side of the account module (ADR 0124): the /me routes, GET /accounts and the actions on accounts, as routes
// the app puts next to its own. Import only the type of the services: a value import would load Better Auth and pg for a list of
// routes (feiten.mjs routes).
export function createAccountApi(config: {
  readonly permissions: PermissionCheck<KitPermission>;
  readonly contracts: AccountContracts;
}): readonly RouteDef<Contract, AccountServices>[] {
  const { permissions, contracts } = config;
  if (contracts.roles !== permissions.roles) {
    throw new Error('createAccountApi: contracts and permissions are made with different role registries');
  }
  // The module has no audit actions of its own: the audit rows come from the database functions that the handlers call.
  const { defineRoute } = createRouteKit<KitPermission, AccountServices>({
    permissions,
    audit: defineAuditActions({}),
  });
  return [
    createMeRoute(defineRoute, contracts),
    createAccountsListRoute(defineRoute, contracts),
    createInviteRoute(defineRoute, contracts),
    createReinviteRoute(defineRoute),
    createRevokeInvitationRoute(defineRoute),
    createResetLinkRoute(defineRoute),
    createBlockRoute(defineRoute),
    createUnblockRoute(defineRoute),
    createDeactivateRoute(defineRoute),
    createActivateRoute(defineRoute),
    createDeleteAccountRoute(defineRoute),
    createRenameRoute(defineRoute, contracts),
    createSessionsListRoute(defineRoute),
    createRevokeSessionRoute(defineRoute),
    createRevokeOtherSessionsRoute(defineRoute),
    createConfirmEmailRoute(defineRoute),
    createExportRoute(defineRoute),
  ];
}
