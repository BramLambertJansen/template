import {
  confirmEmailContract,
  exportContract,
  renameContract,
  revokeOtherSessionsContract,
  revokeSessionContract,
  sessionsListContract,
} from '../../shared/account/contracts.ts';
import type { DefineAccountRoute } from './me.ts';

// The own account routes (spec account-module, PR 5). Stub: not built, and createAccountApi does not return them yet.
const notBuilt = (): Promise<never> => Promise.reject(new Error('not built'));

export function createRenameRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(renameContract, notBuilt);
}

export function createSessionsListRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(sessionsListContract, notBuilt);
}

export function createRevokeSessionRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(revokeSessionContract, notBuilt);
}

export function createRevokeOtherSessionsRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(revokeOtherSessionsContract, notBuilt);
}

export function createConfirmEmailRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(confirmEmailContract, notBuilt);
}

export function createExportRoute(defineRoute: DefineAccountRoute) {
  return defineRoute(exportContract, notBuilt);
}
