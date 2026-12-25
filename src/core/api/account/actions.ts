import {
  type AccountContracts,
  activateContract,
  blockContract,
  deactivateContract,
  deleteAccountContract,
  reinviteContract,
  resetLinkContract,
  revokeInvitationContract,
  unblockContract,
} from '../../shared/account/contracts.ts';
import type { DefineAccountRoute } from './me.ts';

// The actions on accounts (spec accountbeheer), one factory per route.

function notBuilt(): never {
  throw new Error('not built');
}

export function createInviteRoute(defineRoute: DefineAccountRoute, contracts: AccountContracts) {
  return defineRoute(contracts.inviteContract, notBuilt);
}

export function createReinviteRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(reinviteContract, notBuilt);
}

export function createRevokeInvitationRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(revokeInvitationContract, notBuilt);
}

export function createResetLinkRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(resetLinkContract, notBuilt);
}

export function createBlockRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(blockContract, notBuilt);
}

export function createUnblockRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(unblockContract, notBuilt);
}

export function createDeactivateRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(deactivateContract, notBuilt);
}

export function createActivateRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(activateContract, notBuilt);
}

export function createDeleteAccountRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(deleteAccountContract, notBuilt);
}
