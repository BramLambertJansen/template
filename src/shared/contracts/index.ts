import {
  accountsListContract,
  activateContract,
  blockContract,
  deactivateContract,
  deleteAccountContract,
  inviteContract,
  reinviteContract,
  resetLinkContract,
  revokeInvitationContract,
  unblockContract,
} from './accounts.ts';
import {
  completeFileContract,
  deleteFileContract,
  downloadFileContract,
  filesListContract,
  startFileContract,
} from './files.ts';
import {
  confirmEmailContract,
  exportContract,
  meContract,
  renameContract,
  revokeOtherSessionsContract,
  revokeSessionContract,
  sessionsListContract,
} from './me.ts';
import {
  customersListContract,
  customersCreateContract,
  customersUpdateContract,
  customersDeleteContract,
} from './customers.ts';

// All route contracts of the app; the web client is typed on them (src/web/lib/api.ts).
export const contracts = [
  meContract,
  renameContract,
  sessionsListContract,
  revokeSessionContract,
  revokeOtherSessionsContract,
  confirmEmailContract,
  exportContract,
  accountsListContract,
  inviteContract,
  reinviteContract,
  revokeInvitationContract,
  resetLinkContract,
  blockContract,
  unblockContract,
  deactivateContract,
  activateContract,
  deleteAccountContract,
  startFileContract,
  completeFileContract,
  filesListContract,
  downloadFileContract,
  deleteFileContract,
  customersListContract,
  customersCreateContract,
  customersUpdateContract,
  customersDeleteContract,
] as const;
export type Contracts = typeof contracts;
